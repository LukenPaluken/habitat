import type { PauseReason, PlanCode, PropertyStatus } from "@/models";

// Plans and listing expiry: the numbers and the pure rules, in ONE place. The
// service enforces them and the seller's screens read them to show only what
// the API would accept (same idea as `property-lifecycle.ts`). Pure data and
// functions: safe to import from the browser.

export const DAY_MS = 24 * 60 * 60 * 1000;

/** A PUBLICADA listing can be renewed only in its last N days. */
export const RENEWAL_WINDOW_DAYS = 7;
/** "Expires in N days" notice, and the "Por vencer" filter. */
export const EXPIRY_WARNING_DAYS = 7;
/** A downgrade is allowed once every N days. */
export const DOWNGRADE_COOLDOWN_DAYS = 30;

/** What uses quota: published and reserved listings. */
export const ACTIVE_STATUSES: PropertyStatus[] = ["PUBLICADA", "RESERVADA"];

/** Display order of the catalogue (smallest first). */
export const PLAN_ORDER: PlanCode[] = ["BASICO", "ESTANDAR", "PREMIUM"];

export const PAUSE_REASON_LABELS: Record<PauseReason, string> = {
  MANUAL: "Pausada por vos",
  VENCIMIENTO: "Pausada por vencimiento",
  CAMBIO_DE_PLAN: "Pausada por cambio de plan",
};

const toTime = (date: Date | string) =>
  typeof date === "string" ? new Date(date).getTime() : date.getTime();

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/**
 * Whole days left until `expiresAt`, rounded up: 0.2 days left is "1 día",
 * and anything already past is 0 or less.
 */
export function daysUntil(
  expiresAt: Date | string,
  now: Date = new Date()
): number {
  return Math.ceil((toTime(expiresAt) - now.getTime()) / DAY_MS);
}

export function isExpired(
  expiresAt: Date | string | null,
  now: Date = new Date()
): boolean {
  return expiresAt !== null && toTime(expiresAt) <= now.getTime();
}

/** Inside the last 7 days and not expired yet. */
export function isRenewable(
  listing: { status: PropertyStatus; expiresAt: Date | string | null },
  now: Date = new Date()
): boolean {
  if (listing.status !== "PUBLICADA" || listing.expiresAt === null)
    return false;
  const left = toTime(listing.expiresAt) - now.getTime();
  return left > 0 && left <= RENEWAL_WINDOW_DAYS * DAY_MS;
}

export function renewableFrom(expiresAt: Date): Date {
  return addDays(expiresAt, -RENEWAL_WINDOW_DAYS);
}

export type PlanChangeDirection = "UPGRADE" | "DOWNGRADE" | "SAME";

export function directionOf(
  current: { code: PlanCode; listingQuota: number },
  target: { code: PlanCode; listingQuota: number }
): PlanChangeDirection {
  if (current.code === target.code) return "SAME";
  return target.listingQuota > current.listingQuota ? "UPGRADE" : "DOWNGRADE";
}

/**
 * On a downgrade that doesn't fit, which PUBLICADA listings are kept when the
 * seller doesn't choose: the most recently published ones, as many as the
 * new quota leaves after the reserved ones (which are always kept).
 */
export function defaultKeepIds(
  published: { id: string; publishedAt: Date | string | null }[],
  slots: number
): string[] {
  return [...published]
    .sort(
      (a, b) =>
        (b.publishedAt ? toTime(b.publishedAt) : 0) -
          (a.publishedAt ? toTime(a.publishedAt) : 0) ||
        a.id.localeCompare(b.id)
    )
    .slice(0, Math.max(0, slots))
    .map((listing) => listing.id);
}
