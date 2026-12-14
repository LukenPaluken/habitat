import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { isUniqueViolation } from "@/lib/db-errors";
import {
  costOf,
  isImpressionPack,
  MAX_FEATURED_PER_SEARCH,
  refundOf,
} from "@/lib/featured-config";
import {
  FEATURED_TRANSITIONS,
  OPEN_FEATURED_STATUSES,
  sellerCanCancel,
} from "@/lib/featured-lifecycle";
import type { PaginationParams } from "@/lib/pagination";
import type {
  FeaturedListing,
  FeaturedStatus,
  OperationType,
  Property,
  PropertyStatus,
  PropertyType,
} from "@/models";
import * as activityRepository from "@/repositories/activity.repository";
import { withTransaction, type DbExecutor } from "@/repositories/executor";
import * as featuredRepository from "@/repositories/featured.repository";
import * as propertyRepository from "@/repositories/property.repository";
import { applyCreditChange } from "./credit.service";

// SERVICE layer: featured listings. A seller spends credits to promote a
// PUBLICADA property in the block above the results of a search. It knows
// nothing about HTTP or SQL.

type PropertyRef = Pick<Property, "id" | "agencyId" | "title">;

// --- create -------------------------------------------------------------------

// Charge + movement + the new ACTIVO listing: ONE transaction, so if any step
// fails none of them stays. The listing is inserted FIRST on purpose: when two
// requests race to feature the same property, the loser hits the unique index
// (one open listing per property) before it has touched the balance.
export async function create(
  agencyId: string,
  propertyId: string,
  impressions: number
): Promise<FeaturedListing> {
  if (!isImpressionPack(impressions)) {
    throw new ValidationError("Elegí una cantidad de apariciones válida.", {
      field: "impressions",
    });
  }
  const cost = costOf(impressions);

  try {
    return await withTransaction(async (tx) => {
      const property = await propertyRepository.findById(propertyId, tx);
      if (!property) throw new NotFoundError("No encontramos la propiedad.");
      if (property.agencyId !== agencyId) {
        throw new ForbiddenError("Esta propiedad no es de tu inmobiliaria.");
      }
      if (property.status !== "PUBLICADA") {
        throw new ConflictError(
          "Solo se puede destacar una propiedad publicada."
        );
      }
      if (await featuredRepository.findOpenByProperty(propertyId, tx)) {
        throw new ConflictError(
          "Esta propiedad ya tiene un destacado activo o suspendido."
        );
      }

      const featured = await featuredRepository.create(
        {
          propertyId,
          purchasedImpressions: impressions,
          remainingImpressions: impressions,
          chargedCredits: cost,
        },
        tx
      );

      await applyCreditChange(
        tx,
        agencyId,
        -cost,
        "CONSUMO",
        `Destacado de "${property.title}" (${impressions} apariciones)`,
        featured.id
      );

      return featured;
    });
  } catch (error) {
    // Someone else featured this same property at the very same time.
    if (isUniqueViolation(error)) {
      throw new ConflictError(
        "Esta propiedad ya tiene un destacado activo o suspendido."
      );
    }
    throw error;
  }
}

// --- read ---------------------------------------------------------------------

export async function listOwn(
  agencyId: string,
  filters: { status?: FeaturedStatus },
  pagination: PaginationParams
) {
  return featuredRepository.listByAgency(agencyId, filters, pagination);
}

// For "Mis propiedades": which of these properties have an open featured
// listing and how many impressions it has left.
export async function summarizeOpenByProperty(propertyIds: string[]) {
  const open = await featuredRepository.findOpenByPropertyIds(propertyIds);
  return new Map(
    open.map((featured) => [
      featured.propertyId,
      {
        id: featured.id,
        status: featured.status,
        remainingImpressions: featured.remainingImpressions,
      },
    ])
  );
}

// --- cancel -------------------------------------------------------------------

// Closes an open listing and gives back 1 credit per 10 UNUSED impressions
// (rounded down). Status change, refund and movement are one operation: the
// caller's transaction. Returns undefined when someone else moved the listing
// first (e.g. its last impression was just consumed).
async function closeOpenListing(
  tx: DbExecutor,
  featured: Pick<FeaturedListing, "id">,
  property: PropertyRef
) {
  const cancelled = await featuredRepository.transition(
    featured.id,
    OPEN_FEATURED_STATUSES,
    "CANCELADO",
    tx
  );
  if (!cancelled) return undefined;

  // The refund is calculated from the impressions the UPDATE just left, so a
  // search that consumed one a moment earlier is already counted.
  const refundedCredits = refundOf(cancelled.remainingImpressions);
  if (refundedCredits > 0) {
    await applyCreditChange(
      tx,
      property.agencyId,
      refundedCredits,
      "REINTEGRO",
      `Reintegro del destacado de "${property.title}" (${cancelled.remainingImpressions} apariciones sin usar)`,
      cancelled.id
    );
  }
  return { featured: cancelled, refundedCredits };
}

// PATCH /featured/:id/status. The seller can only cancel; every other move is
// made by the system, so anything else is refused.
export async function changeStatus(
  agencyId: string,
  featuredId: string,
  newStatus: FeaturedStatus
) {
  return withTransaction(async (tx) => {
    const featured = await featuredRepository.findByIdWithProperty(
      featuredId,
      tx
    );
    if (!featured) throw new NotFoundError("No encontramos el destacado.");
    if (featured.property.agencyId !== agencyId) {
      throw new ForbiddenError("Este destacado no es de tu inmobiliaria.");
    }

    const allowed = FEATURED_TRANSITIONS[featured.status];
    if (newStatus !== "CANCELADO" || !sellerCanCancel(featured.status)) {
      throw new ValidationError(
        `No se puede pasar de ${featured.status.toLowerCase()} a ${newStatus.toLowerCase()}. ` +
          (newStatus === "CANCELADO"
            ? "Opciones válidas: ninguna (es un estado final)."
            : `Solo podés cancelar el destacado; opciones válidas del sistema: ${allowed.join(", ").toLowerCase() || "ninguna"}.`)
      );
    }

    const result = await closeOpenListing(tx, featured, featured.property);
    if (!result) {
      throw new ConflictError(
        "El destacado cambió mientras tanto. Recargá e intentá de nuevo."
      );
    }
    return { ...result.featured, refundedCredits: result.refundedCredits };
  });
}

// --- the property lifecycle -> the featured listing ---------------------------

// Called by the property service INSIDE the transaction that changes the status
// of the property, so a property and its featured listing never disagree:
//   PAUSADA                                  ACTIVO -> SUSPENDIDO (keeps its impressions)
//   PUBLICADA (republished)                  SUSPENDIDO -> ACTIVO
//   RESERVADA / VENDIDA / ALQUILADA / CANCELADA   cancelled by the system, with refund
export async function syncWithProperty(
  tx: DbExecutor,
  property: PropertyRef,
  newStatus: PropertyStatus
): Promise<void> {
  const open = await featuredRepository.findOpenByProperty(property.id, tx);
  if (!open) return;

  if (newStatus === "PAUSADA") {
    await featuredRepository.transition(open.id, ["ACTIVO"], "SUSPENDIDO", tx);
    return;
  }

  if (newStatus === "PUBLICADA") {
    await featuredRepository.transition(open.id, ["SUSPENDIDO"], "ACTIVO", tx);
    return;
  }

  // The property is not available any more. If the listing was finalized by a
  // search a moment ago there is nothing left to cancel (and nothing to fail).
  const result = await closeOpenListing(tx, open, property);
  if (!result) return;

  await activityRepository.create(
    {
      agencyId: property.agencyId,
      type: "featured_cancelled",
      propertyId: property.id,
      referenceId: result.featured.id,
      content:
        `El destacado de "${property.title}" se canceló porque la propiedad pasó a ${newStatus}. ` +
        `Se reintegraron ${result.refundedCredits} ${result.refundedCredits === 1 ? "crédito" : "créditos"}.`,
    },
    tx
  );
}

// --- the featured block of the listing -----------------------------------------

export interface FeaturedBlockFilters {
  propertyType?: PropertyType;
  operationType?: OperationType;
  neighborhood?: string;
}

// Builds the block "Destacadas" of ONE search: at most 2 listings that match the
// main filters, the ones with most impressions left first. Every property shown
// consumes ONE impression. Each consumption is a single conditional UPDATE, so
// with many simultaneous searches no listing can go below zero; a property whose
// impression could not be taken (someone took the last one) is simply not shown.
// The impression that takes a listing to 0 finalizes it and, in the same
// transaction, creates the notification for the seller (exactly once, because
// only one search can see the move to 0).
export async function pickForListing(filters: FeaturedBlockFilters) {
  const candidates = await featuredRepository.findCandidates(
    filters,
    MAX_FEATURED_PER_SEARCH
  );

  const shown: string[] = [];
  const featuredIdByProperty = new Map<string, string>();

  for (const candidate of candidates) {
    const consumed = await withTransaction(async (tx) => {
      const featured = await featuredRepository.consumeImpression(
        candidate.featuredId,
        tx
      );
      if (!featured) return false;

      if (featured.status === "FINALIZADO") {
        const owner = await propertyRepository.findById(
          candidate.propertyId,
          tx
        );
        if (owner) {
          await activityRepository.create(
            {
              agencyId: owner.agencyId,
              type: "featured_finished",
              propertyId: owner.id,
              referenceId: featured.id,
              content:
                `El destacado de "${candidate.title}" finalizó: se consumieron todas sus apariciones ` +
                `y obtuvo ${featured.clicks} ${featured.clicks === 1 ? "clic" : "clics"}.`,
            },
            tx
          );
        }
      }
      return true;
    });

    if (consumed) {
      shown.push(candidate.propertyId);
      featuredIdByProperty.set(candidate.propertyId, candidate.featuredId);
    }
  }

  const cards = await propertyRepository.findCardsByIds(shown);
  // Public item: the card of the property + the id needed to register a click.
  // Nothing internal of the listing (credits, impressions left, clicks) leaves
  // the server.
  return shown.flatMap((propertyId) => {
    const card = cards.find((item) => item.id === propertyId);
    return card
      ? [{ ...card, featuredId: featuredIdByProperty.get(propertyId)! }]
      : [];
  });
}

// --- clicks -------------------------------------------------------------------

export async function registerClick(featuredId: string): Promise<void> {
  const found = await featuredRepository.incrementClicks(featuredId);
  if (!found) throw new NotFoundError("No encontramos el destacado.");
}
