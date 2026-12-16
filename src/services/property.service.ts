import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import type { PaginationParams } from "@/lib/pagination";
import type {
  CreatePropertyInput,
  UpdatePropertyInput,
} from "@/lib/validations/property";
import { allowedTransitions, FROZEN_STATUSES } from "@/lib/property-lifecycle";
import {
  addDays,
  daysUntil,
  EXPIRY_WARNING_DAYS,
  isExpired,
  isRenewable,
  renewableFrom,
} from "@/lib/plan-rules";
import type {
  PauseReason,
  Property,
  PropertySort,
  PropertyStatus,
} from "@/models";
import * as agencyRepository from "@/repositories/agency.repository";
import * as activityRepository from "@/repositories/activity.repository";
import { withTransaction } from "@/repositories/executor";
import * as propertyRepository from "@/repositories/property.repository";
import * as stateHistoryRepository from "@/repositories/property-state-history.repository";
import * as visitRepository from "@/repositories/visit-request.repository";
import * as expirationService from "./listing-expiration.service";
import * as planService from "./plan.service";

// SERVICE layer: business rules for the lifecycle of a property. It knows
// nothing about HTTP (no Request/Response) and nothing about SQL (it only talks
// to repositories).

type PhysicalAttributes = Pick<Property, "propertyType"> &
  Partial<
    Pick<
      Property,
      "totalArea" | "coveredArea" | "rooms" | "bedrooms" | "bathrooms"
    >
  >;

const LAND_FIELD_LABELS = {
  rooms: "ambientes",
  bedrooms: "dormitorios",
  bathrooms: "baños",
  coveredArea: "superficie cubierta",
} as const;

// Rules that involve several fields at once, so they can't live in a Zod
// field schema (and must also hold after merging a partial update).
function assertPropertyRules(property: PhysicalAttributes): void {
  if (property.propertyType === "Terreno") {
    for (const [field, label] of Object.entries(LAND_FIELD_LABELS)) {
      if (property[field as keyof typeof LAND_FIELD_LABELS] != null) {
        throw new ValidationError(`Un terreno no puede tener ${label}.`, {
          field,
        });
      }
    }
  }

  if (
    property.coveredArea != null &&
    property.totalArea != null &&
    property.coveredArea > property.totalArea
  ) {
    throw new ValidationError(
      "La superficie cubierta no puede ser mayor que la superficie total.",
      { field: "coveredArea" }
    );
  }
}

// The seller identity always comes from the session, never from the URL: this
// is the check that makes `/properties/:id` safe to expose.
export async function getOwnedProperty(
  agencyId: string,
  propertyId: string
): Promise<Property> {
  const property = await propertyRepository.findById(propertyId);
  if (!property) throw new NotFoundError("No encontramos la propiedad.");
  if (property.agencyId !== agencyId) {
    throw new ForbiddenError("Esta propiedad no es de tu inmobiliaria.");
  }
  return property;
}

// --- what the seller sees of a listing ----------------------------------------------

/**
 * A property as its OWNER sees it: everything, plus the expiry worked out
 * ("vence en N días", whether it can be renewed now). An expired listing the
 * job hasn't paused yet is shown as what it already is for everybody else:
 * paused by expiry (`pendingExpiry` says the job hasn't written it yet).
 */
export function toSellerView<
  T extends Pick<Property, "status" | "expiresAt" | "pauseReason">,
>(property: T) {
  const pendingExpiry =
    property.status === "PUBLICADA" && isExpired(property.expiresAt);
  return {
    ...property,
    effectiveStatus: pendingExpiry
      ? ("PAUSADA" as const)
      : (property.status as PropertyStatus),
    effectivePauseReason: pendingExpiry
      ? ("VENCIMIENTO" as PauseReason)
      : property.pauseReason,
    pendingExpiry,
    daysToExpire:
      property.status === "PUBLICADA" && property.expiresAt
        ? daysUntil(property.expiresAt)
        : null,
    renewable: isRenewable(property),
    renewableFrom:
      property.status === "PUBLICADA" && property.expiresAt
        ? renewableFrom(property.expiresAt)
        : null,
  };
}

// The columns only the owner may see (the public listing stays minimal).
const PRIVATE_COLUMNS = [
  "expiresAt",
  "pauseReason",
  "publishedAt",
  "expiryNoticeFor",
] as const;

/** A property as the PUBLIC sees it: no expiry or pause data. */
export function toPublicView<T extends Partial<Property>>(property: T) {
  const pub: Partial<T> = { ...property };
  for (const column of PRIVATE_COLUMNS) delete pub[column];
  // Expired but not paused yet: for the public it is not available any more.
  if (
    property.status === "PUBLICADA" &&
    property.expiresAt !== undefined &&
    isExpired(property.expiresAt ?? null)
  ) {
    pub.status = "PAUSADA";
  }
  return pub as Omit<T, (typeof PRIVATE_COLUMNS)[number]>;
}

// The columns that go with each status (the CHECKs of the model require it):
// `expiresAt` only while PUBLICADA, `pauseReason` only while PAUSADA.
function sideEffectsOf(
  target: PropertyStatus,
  durationDays: number | null,
  reason: PauseReason = "MANUAL"
) {
  const now = new Date();
  return {
    expiresAt:
      target === "PUBLICADA" && durationDays !== null
        ? addDays(now, durationDays)
        : null,
    pauseReason: target === "PAUSADA" ? reason : null,
    ...(target === "PUBLICADA"
      ? { publishedAt: now, expiryNoticeFor: null }
      : {}),
  };
}

export async function create(agencyId: string, input: CreatePropertyInput) {
  assertPropertyRules(input);

  return withTransaction(async (tx) => {
    // Created already PUBLICADA: it takes a slot, so the quota rules apply.
    let expiry = {};
    if (input.status === "PUBLICADA") {
      const { plan, active } = await planService.lockQuota(agencyId, tx);
      planService.assertRoomForOneMore(plan, active);
      expiry = sideEffectsOf("PUBLICADA", plan.listingDurationDays);
    }

    const property = await propertyRepository.create(
      { ...input, ...expiry, agencyId },
      tx
    );
    // First entry of the audit log (no previous state). The reports need it to
    // know when a property was published.
    await stateHistoryRepository.create(
      {
        propertyId: property.id,
        previousState: null,
        newState: property.status,
      },
      tx
    );
    return property;
  });
}

// Drafts are private: only their agency can open them. Only the owner sees
// the expiry and pause data.
export async function getDetail(propertyId: string, viewerAgencyId?: string) {
  const property = await propertyRepository.findDetailById(propertyId);
  const isOwner = property?.agencyId === viewerAgencyId;
  const hidden = property?.status === "BORRADOR" && !isOwner;

  if (!property || hidden)
    throw new NotFoundError("No encontramos la propiedad.");
  return isOwner ? toSellerView(property) : toPublicView(property);
}

// "Mis propiedades": every status, optionally narrowed to one, or only the
// listings about to expire ("Por vencer").
export async function listOwn(
  agencyId: string,
  filters: { status?: PropertyStatus; expiring?: boolean },
  pagination: PaginationParams & { sort: PropertySort }
) {
  const page = await propertyRepository.search(
    {
      agencyId,
      statuses: filters.status ? [filters.status] : undefined,
      expiringWithinDays: filters.expiring ? EXPIRY_WARNING_DAYS : undefined,
    },
    pagination
  );
  return { ...page, items: page.items.map(toSellerView) };
}

// The audit log of a property, oldest first. Only its agency can read it.
export async function getStatusHistory(agencyId: string, propertyId: string) {
  await getOwnedProperty(agencyId, propertyId);
  return stateHistoryRepository.listByProperty(propertyId);
}

export async function update(
  agencyId: string,
  propertyId: string,
  patch: UpdatePropertyInput
) {
  const property = await getOwnedProperty(agencyId, propertyId);

  if (FROZEN_STATUSES.includes(property.status)) {
    throw new ConflictError(
      `Una propiedad ${property.status.toLowerCase()} ya no se puede editar.`
    );
  }

  const hasConfirmedVisits = await visitRepository.existsWithStatusForProperty(
    propertyId,
    "Confirmada"
  );
  if (hasConfirmedVisits) {
    throw new ConflictError(
      "No se puede editar una propiedad que tiene visitas confirmadas pendientes."
    );
  }

  assertPropertyRules({ ...property, ...patch });

  const updated = await propertyRepository.update(propertyId, patch);
  if (!updated) throw new NotFoundError("No encontramos la propiedad.");
  return updated;
}

export async function changeStatus(
  agencyId: string,
  propertyId: string,
  newStatus: PropertyStatus
) {
  // A listing past its date is paused first (same as the job would), so the
  // rules below see the state it really is in: an expired listing is
  // republished, not "paused again".
  await getOwnedProperty(agencyId, propertyId);
  await expirationService.expireOverdue({ agencyId });
  const property = await getOwnedProperty(agencyId, propertyId);

  const allowed = allowedTransitions(property);
  // A move the state machine doesn't allow (e.g. BORRADOR -> VENDIDA) is a
  // 400 INVALID_TRANSITION. Only the race below, where someone else changed
  // the status first, is a 409.
  if (!allowed.includes(newStatus)) {
    throw new BusinessRuleError(
      "INVALID_TRANSITION",
      `No se puede pasar de ${property.status.toLowerCase()} a ${newStatus.toLowerCase()}. ` +
        `Opciones válidas: ${allowed.join(", ").toLowerCase() || "ninguna (es un estado final)"}.`,
      { from: property.status, to: newStatus, allowed }
    );
  }

  // Status + audit log + notification succeed or fail together.
  return withTransaction(async (tx) => {
    // Publishing (from BORRADOR) or republishing (from PAUSADA) takes a slot:
    // lock the agency and check the quota of its CURRENT plan.
    let durationDays: number | null = null;
    if (newStatus === "PUBLICADA") {
      const { plan, active } = await planService.lockQuota(agencyId, tx);
      planService.assertRoomForOneMore(plan, active);
      durationDays = plan.listingDurationDays;
    }

    const updated = await propertyRepository.updateStatus(
      propertyId,
      property.status,
      newStatus,
      sideEffectsOf(newStatus, durationDays),
      tx
    );
    if (!updated) {
      throw new ConflictError(
        "El estado de la propiedad cambió mientras tanto. Recargá e intentá de nuevo.",
        undefined,
        "CONCURRENT_OPERATION"
      );
    }

    await stateHistoryRepository.create(
      {
        propertyId,
        previousState: property.status,
        newState: newStatus,
        actor: "VENDEDOR",
        reason: newStatus === "PAUSADA" ? "MANUAL" : null,
      },
      tx
    );

    await activityRepository.create(
      {
        agencyId,
        type: "property_state_change",
        propertyId,
        referenceId: propertyId,
        content: `La propiedad "${property.title}" cambió su estado a ${newStatus}.`,
      },
      tx
    );

    return toSellerView(updated);
  });
}

/**
 * "Renovar": only a PUBLICADA listing in its last 7 days. The new date is the
 * CURRENT date plus the plan's duration, so no day already paid for is lost.
 */
export async function renew(agencyId: string, propertyId: string) {
  await getOwnedProperty(agencyId, propertyId);
  await expirationService.expireOverdue({ agencyId });
  const property = await getOwnedProperty(agencyId, propertyId);

  if (property.status === "PAUSADA" && property.pauseReason === "VENCIMIENTO") {
    throw new BusinessRuleError(
      "LISTING_EXPIRED",
      "Este aviso ya venció y se pausó: para que vuelva al listado, republicalo."
    );
  }
  if (property.status !== "PUBLICADA" || !property.expiresAt) {
    throw new BusinessRuleError(
      "INVALID_TRANSITION",
      `Solo se pueden renovar avisos publicados, y este está ${property.status.toLowerCase()}.`
    );
  }
  if (!isRenewable(property)) {
    const from = renewableFrom(property.expiresAt);
    throw new BusinessRuleError(
      "RENEWAL_OUT_OF_WINDOW",
      `Todavía no se puede renovar: vence en ${daysUntil(property.expiresAt)} días. ` +
        `Se puede renovar desde el ${from.toLocaleDateString("es-AR")} (los últimos 7 días).`,
      { expiresAt: property.expiresAt, renewableFrom: from }
    );
  }

  const found = await agencyRepository.findWithPlan(agencyId);
  if (!found) throw new NotFoundError("No encontramos la inmobiliaria.");

  const renewed = await propertyRepository.renew(
    propertyId,
    property.expiresAt,
    addDays(property.expiresAt, found.plan.listingDurationDays)
  );
  if (!renewed) {
    throw new ConflictError(
      "El aviso cambió mientras tanto (ya se renovó, venció o cambió de estado). Recargá e intentá de nuevo.",
      undefined,
      "CONCURRENT_OPERATION"
    );
  }
  return toSellerView(renewed);
}

// A draft was never public, so it can simply be deleted (its photos and audit
// log go with it). Anything that has been published keeps its history and is
// closed with CANCELADA instead.
export async function removeDraft(agencyId: string, propertyId: string) {
  const property = await getOwnedProperty(agencyId, propertyId);

  if (property.status !== "BORRADOR") {
    throw new ConflictError(
      "Solo se pueden eliminar los borradores. Las demás propiedades se dan de baja."
    );
  }

  await propertyRepository.deleteById(propertyId);
}
