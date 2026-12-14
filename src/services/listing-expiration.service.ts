import { daysUntil, EXPIRY_WARNING_DAYS } from "@/lib/plan-rules";
import * as activityRepository from "@/repositories/activity.repository";
import { withTransaction, type DbExecutor } from "@/repositories/executor";
import * as propertyRepository from "@/repositories/property.repository";
import * as stateHistoryRepository from "@/repositories/property-state-history.repository";

// SERVICE layer: what happens to a listing when its term runs out. It is run
// by the periodic job (src/jobs/expiration-scheduler.ts), by the protected
// endpoint POST /api/jobs/listing-expiration and, for ONE agency, at the start
// of every operation that needs an exact count of its active listings.
//
// Everything here is idempotent: the queries only pick what is still pending
// (a PUBLICADA past its date, a notice not sent for THIS date), so running it
// twice, or two processes at once, never pauses or warns twice.

const formatDate = (date: Date) =>
  date.toLocaleDateString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/**
 * PUBLICADA -> PAUSADA (VENCIMIENTO) for every listing past its date: status,
 * audit log (actor SISTEMA) and one activity per listing, together. Same
 * transition and same effects as a manual pause; only the reason differs.
 */
export async function expireOverdue(
  options: { agencyId?: string } = {},
  executor?: DbExecutor
) {
  const work = async (tx: DbExecutor) => {
    const expired = await propertyRepository.expireOverdue(
      options.agencyId,
      tx
    );

    await stateHistoryRepository.createMany(
      expired.map((listing) => ({
        propertyId: listing.id,
        previousState: "PUBLICADA" as const,
        newState: "PAUSADA" as const,
        actor: "SISTEMA" as const,
        reason: "VENCIMIENTO" as const,
      })),
      tx
    );

    await activityRepository.createMany(
      expired.map((listing) => ({
        agencyId: listing.agencyId,
        type: "listing_expired" as const,
        propertyId: listing.id,
        referenceId: listing.id,
        content: `El aviso "${listing.title}" venció el ${formatDate(listing.expiredAt)} y se pausó. Republicalo para que vuelva al listado.`,
      })),
      tx
    );

    return expired;
  };

  return executor ? work(executor) : withTransaction(work);
}

/** "Your listing expires in N days": once per listing and expiry date. */
export async function sendExpiryNotices() {
  return withTransaction(async (tx) => {
    const claimed = await propertyRepository.claimExpiryNotices(
      EXPIRY_WARNING_DAYS,
      tx
    );

    await activityRepository.createMany(
      claimed.map((listing) => {
        const days = daysUntil(listing.expiresAt!);
        return {
          agencyId: listing.agencyId,
          type: "listing_expiring" as const,
          propertyId: listing.id,
          referenceId: listing.id,
          content: `El aviso "${listing.title}" vence en ${days} ${
            days === 1 ? "día" : "días"
          } (${formatDate(listing.expiresAt!)}). Renovalo para que siga publicado.`,
        };
      }),
      tx
    );

    return claimed;
  });
}

/** One full cycle of the job. */
export async function runCycle() {
  const expired = await expireOverdue();
  const warned = await sendExpiryNotices();
  return {
    expired: expired.length,
    warned: warned.length,
    expiredIds: expired.map((listing) => listing.id),
    warnedIds: warned.map((listing) => listing.id),
    ranAt: new Date().toISOString(),
  };
}
