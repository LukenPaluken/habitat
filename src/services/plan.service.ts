import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/lib/errors";
import type { PaginationParams } from "@/lib/pagination";
import {
  addDays,
  daysUntil,
  defaultKeepIds,
  directionOf,
  DOWNGRADE_COOLDOWN_DAYS,
  EXPIRY_WARNING_DAYS,
  type PlanChangeDirection,
} from "@/lib/plan-rules";
import type { ChangePlanInput } from "@/lib/validations/plan";
import type { Plan, PlanCode } from "@/models";
import * as activityRepository from "@/repositories/activity.repository";
import * as agencyRepository from "@/repositories/agency.repository";
import { withTransaction, type DbExecutor } from "@/repositories/executor";
import * as planChangeRepository from "@/repositories/plan-change.repository";
import * as planRepository from "@/repositories/plan.repository";
import * as propertyRepository from "@/repositories/property.repository";
import * as stateHistoryRepository from "@/repositories/property-state-history.repository";
import * as expirationService from "./listing-expiration.service";

// SERVICE layer: plans, quota and plan changes.
//
// The quota is guarded by ONE lock: the agency row (`lockWithPlan`, SELECT ...
// FOR UPDATE). Publishing, republishing and changing plan all take it first,
// so for one agency they are serialised and each one counts the active
// listings AFTER the previous one committed.

// --- DTOs (what leaves this service) -----------------------------------------------

export function toPlanDto(plan: Plan) {
  return {
    code: plan.code,
    name: plan.name,
    listingQuota: plan.listingQuota,
    listingDurationDays: plan.listingDurationDays,
    monthlyPrice: Number(plan.monthlyPrice),
    currency: plan.currency,
  };
}
export type PlanDto = ReturnType<typeof toPlanDto>;

type ActiveListing = Awaited<
  ReturnType<typeof propertyRepository.listActive>
>[number];

const toListingDto = (listing: ActiveListing) => ({
  id: listing.id,
  title: listing.title,
  status: listing.status,
  neighborhood: listing.neighborhood,
  publishedAt: listing.publishedAt,
  expiresAt: listing.expiresAt,
});

// --- the catalogue (public) --------------------------------------------------------

export async function listPlans() {
  return (await planRepository.listAll()).map(toPlanDto);
}

async function getPlan(code: PlanCode, executor?: DbExecutor): Promise<Plan> {
  const plan = await planRepository.findByCode(code, executor);
  if (!plan) throw new NotFoundError(`No existe el plan ${code}.`);
  return plan;
}

// --- quota ---------------------------------------------------------------------------

/**
 * Inside a transaction: locks the agency, pauses whatever already expired
 * (so the count is exact) and returns the plan and the active listings.
 */
export async function lockQuota(agencyId: string, tx: DbExecutor) {
  const locked = await agencyRepository.lockWithPlan(agencyId, tx);
  if (!locked) throw new NotFoundError("No encontramos la inmobiliaria.");

  await expirationService.expireOverdue({ agencyId }, tx);
  const active = await propertyRepository.countActive(agencyId, tx);
  return { ...locked, active };
}

/** 422 QUOTA_EXCEEDED unless there is room for one more active listing. */
export function assertRoomForOneMore(plan: Plan, active: number): void {
  if (active < plan.listingQuota) return;
  throw new BusinessRuleError(
    "QUOTA_EXCEEDED",
    `Tu plan ${plan.name} permite ${plan.listingQuota} avisos activos y ya tenés ${active}. ` +
      `Pausá o cerrá alguno, o pasate a un plan con más cupo.`,
    { planCode: plan.code, quota: plan.listingQuota, active }
  );
}

// --- usage ("Mi plan") ------------------------------------------------------------

export async function getUsage(agencyId: string) {
  const found = await agencyRepository.findWithPlan(agencyId);
  if (!found) throw new NotFoundError("No encontramos la inmobiliaria.");

  const [active, expiring] = await Promise.all([
    propertyRepository.listActive(agencyId),
    propertyRepository.listExpiringSoon(agencyId, EXPIRY_WARNING_DAYS),
  ]);

  const published = active.filter((l) => l.status === "PUBLICADA").length;
  const reserved = active.length - published;
  const quota = found.plan.listingQuota;

  return {
    plan: toPlanDto(found.plan),
    planSince: found.agency.planSince,
    activeCount: active.length,
    published,
    reserved,
    quota,
    available: Math.max(0, quota - active.length),
    canPublish: active.length < quota,
    /** Above its quota (an agency that came like that from the migration). */
    overQuota: active.length > quota,
    expiringSoon: expiring.map((listing) => ({
      id: listing.id,
      title: listing.title,
      expiresAt: listing.expiresAt,
      daysLeft: daysUntil(listing.expiresAt!),
    })),
  };
}

// --- plan change: one analysis for the preview and for the change --------------------

interface Blocker {
  code:
    "PLAN_UNCHANGED" | "DOWNGRADE_TOO_SOON" | "DOWNGRADE_RESERVED_EXCEED_QUOTA";
  message: string;
  details?: Record<string, unknown>;
}

async function analyse(
  agencyId: string,
  current: Plan,
  target: Plan,
  executor?: DbExecutor
) {
  const direction: PlanChangeDirection = directionOf(current, target);
  const active = await propertyRepository.listActive(agencyId, executor);
  const reserved = active.filter((l) => l.status === "RESERVADA");
  const published = active.filter((l) => l.status === "PUBLICADA");

  // RESERVADA listings are always kept: what is left is for the published.
  const slotsForPublished = Math.max(0, target.listingQuota - reserved.length);
  const mustPause =
    direction === "DOWNGRADE"
      ? Math.max(0, published.length - slotsForPublished)
      : 0;
  const keepByDefault = defaultKeepIds(published, slotsForPublished);

  let blocker: Blocker | undefined;
  if (direction === "SAME") {
    blocker = {
      code: "PLAN_UNCHANGED",
      message: `Ya estás en el plan ${current.name}.`,
    };
  } else if (direction === "DOWNGRADE") {
    const since = addDays(new Date(), -DOWNGRADE_COOLDOWN_DAYS);
    const last = await planChangeRepository.findLastDowngradeSince(
      agencyId,
      since,
      executor
    );
    if (last) {
      const nextAllowedAt = addDays(last.createdAt, DOWNGRADE_COOLDOWN_DAYS);
      blocker = {
        code: "DOWNGRADE_TOO_SOON",
        message:
          `Solo se puede bajar de plan una vez cada ${DOWNGRADE_COOLDOWN_DAYS} días. ` +
          `Bajaste el ${last.createdAt.toLocaleDateString("es-AR")}; vas a poder hacerlo de nuevo desde el ${nextAllowedAt.toLocaleDateString("es-AR")}.`,
        details: { lastDowngradeAt: last.createdAt, nextAllowedAt },
      };
    } else if (reserved.length > target.listingQuota) {
      blocker = {
        code: "DOWNGRADE_RESERVED_EXCEED_QUOTA",
        message:
          `Tenés ${reserved.length} propiedades reservadas y el plan ${target.name} permite ${target.listingQuota} avisos activos. ` +
          `Las reservadas no se pueden pausar: cerrá alguna antes de bajar de plan.`,
        details: { reserved: reserved.length, quota: target.listingQuota },
      };
    }
  }

  return {
    direction,
    active,
    reserved,
    published,
    slotsForPublished,
    mustPause,
    keepByDefault,
    blocker,
  };
}

/**
 * Checks the listings the seller chose to keep: they must exist (404), be of
 * the agency (403), be PUBLICADA (422) and fit in the new quota (422).
 */
async function resolveKeepList(
  agencyId: string,
  keepIds: string[],
  slots: number,
  executor: DbExecutor
): Promise<Set<string>> {
  const found = await propertyRepository.findManyByIds(keepIds, executor);

  const missing = keepIds.filter((id) => !found.some((p) => p.id === id));
  if (missing.length > 0) {
    throw new NotFoundError(
      `No encontramos ${missing.length === 1 ? "el aviso" : "los avisos"} ${missing.join(", ")}.`
    );
  }
  if (found.some((p) => p.agencyId !== agencyId)) {
    throw new ForbiddenError(
      "Solo podés elegir avisos de tu propia inmobiliaria."
    );
  }
  const notPublished = found.filter(
    (p) => p.status !== "PUBLICADA" || !p.expiresAt || p.expiresAt <= new Date()
  );
  if (notPublished.length > 0) {
    throw new BusinessRuleError(
      "KEEP_LIST_INVALID",
      `Solo se pueden conservar avisos publicados y vigentes. No lo ${
        notPublished.length === 1 ? "está" : "están"
      }: ${notPublished.map((p) => `"${p.title}"`).join(", ")}.`,
      { propertyIds: notPublished.map((p) => p.id) }
    );
  }
  if (keepIds.length > slots) {
    throw new BusinessRuleError(
      "KEEP_LIST_INVALID",
      `Elegiste ${keepIds.length} avisos para conservar y el plan nuevo deja lugar para ${slots} publicados (además de las reservadas).`,
      { chosen: keepIds.length, slots }
    );
  }
  return new Set(keepIds);
}

async function currentPlanOf(agencyId: string) {
  const found = await agencyRepository.findWithPlan(agencyId);
  if (!found) throw new NotFoundError("No encontramos la inmobiliaria.");
  return found;
}

/** What a change to `targetCode` would do, without doing it. */
export async function previewChange(agencyId: string, targetCode: PlanCode) {
  const [{ plan: current }, target] = await Promise.all([
    currentPlanOf(agencyId),
    getPlan(targetCode),
  ]);
  const a = await analyse(agencyId, current, target);
  const keep = new Set(a.keepByDefault);

  return {
    currentPlan: toPlanDto(current),
    targetPlan: toPlanDto(target),
    direction: a.direction,
    allowed: !a.blocker,
    blocker: a.blocker ?? null,
    activeCount: a.active.length,
    /** Always kept, can't be unchecked. */
    reserved: a.reserved.map(toListingDto),
    /** The published listings, with the ones kept by default marked. */
    published: a.published.map((listing) => ({
      ...toListingDto(listing),
      keptByDefault: a.mustPause === 0 || keep.has(listing.id),
    })),
    slotsForPublished: a.slotsForPublished,
    /** The seller has to choose which ones to keep. */
    needsSelection: a.mustPause > 0,
    pauseCount: a.mustPause,
    wouldPause:
      a.mustPause > 0
        ? a.published.filter((l) => !keep.has(l.id)).map(toListingDto)
        : [],
  };
}

/**
 * Changes the plan as ONE operation: the new plan, the paused listings (with
 * their audit log), the plan-change record and the activity are committed
 * together or not at all.
 */
export async function changePlan(agencyId: string, input: ChangePlanInput) {
  const result = await withTransaction(async (tx) => {
    // The same lock as a publication: a downgrade and a publish of the same
    // agency can't interleave, so the agency never ends above its new quota.
    const { plan: current } = await lockQuota(agencyId, tx);
    const target = await getPlan(input.plan, tx);
    const a = await analyse(agencyId, current, target, tx);

    if (a.blocker) {
      throw new BusinessRuleError(
        a.blocker.code,
        a.blocker.message,
        a.blocker.details
      );
    }

    const keep = input.keepPropertyIds
      ? await resolveKeepList(
          agencyId,
          input.keepPropertyIds,
          a.slotsForPublished,
          tx
        )
      : new Set(a.keepByDefault);

    const toPause =
      a.mustPause > 0
        ? a.published.filter((listing) => !keep.has(listing.id))
        : [];

    const paused = await propertyRepository.pauseMany(
      toPause.map((listing) => listing.id),
      "CAMBIO_DE_PLAN",
      tx
    );
    // One of them changed state in the meantime (reserved, paused by hand...):
    // undo everything rather than leave the agency above its quota.
    if (paused.length !== toPause.length) {
      throw new ConflictError(
        "Alguno de tus avisos cambió de estado mientras se procesaba el cambio de plan. Revisá y volvé a intentar.",
        undefined,
        "CONCURRENT_OPERATION"
      );
    }

    await stateHistoryRepository.createMany(
      paused.map((listing) => ({
        propertyId: listing.id,
        previousState: "PUBLICADA" as const,
        newState: "PAUSADA" as const,
        actor: "SISTEMA" as const,
        reason: "CAMBIO_DE_PLAN" as const,
      })),
      tx
    );

    const change = await planChangeRepository.create(
      {
        agencyId,
        previousPlanCode: current.code,
        newPlanCode: target.code,
      },
      paused.map((listing) => listing.id),
      tx
    );

    await agencyRepository.updatePlan(agencyId, target.code, tx);

    if (paused.length > 0) {
      await activityRepository.create(
        {
          agencyId,
          type: "plan_change_paused",
          referenceId: change.id,
          content:
            `El cambio al plan ${target.name} pausó ${paused.length} ${
              paused.length === 1 ? "aviso" : "avisos"
            }: ` + paused.map((listing) => `"${listing.title}"`).join(", "),
        },
        tx
      );
    }

    return {
      planChange: {
        id: change.id,
        previousPlan: toPlanDto(current),
        newPlan: toPlanDto(target),
        direction: a.direction,
        pausedCount: paused.length,
        pausedProperties: paused.map(({ id, title }) => ({ id, title })),
        createdAt: change.createdAt,
      },
    };
  });

  return { ...result, usage: await getUsage(agencyId) };
}

type PlanChangeWithDetails = NonNullable<
  Awaited<ReturnType<typeof planChangeRepository.findById>>
>;

// An item of the history ("CambioPlan"): both plans and the listings it paused.
const toChangeDto = (change: PlanChangeWithDetails) => ({
  id: change.id,
  previousPlan: change.previousPlan,
  newPlan: change.newPlan,
  pausedCount: change.pausedCount,
  pausedProperties: change.pausedProperties.map(({ property }) => ({
    id: property.id,
    title: property.title,
  })),
  createdAt: change.createdAt,
});

export async function listChanges(
  agencyId: string,
  pagination: PaginationParams
) {
  const page = await planChangeRepository.listByAgency(agencyId, pagination);
  return { ...page, items: page.items.map(toChangeDto) };
}

/** One plan change of the agency (the `Location` of a new change). */
export async function getChange(agencyId: string, changeId: string) {
  const change = await planChangeRepository.findById(changeId);
  if (!change) throw new NotFoundError("No encontramos ese cambio de plan.");
  if (change.agencyId !== agencyId) {
    throw new ForbiddenError("Ese cambio de plan es de otra inmobiliaria.");
  }
  return toChangeDto(change);
}
