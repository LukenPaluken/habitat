// Rules of the featured listings that are plain numbers, in ONE place. The
// server uses them to charge and refund; the screens use them only to SHOW the
// cost (the server always recalculates it: the client never decides an amount).
// Pure data and functions: safe to import from the browser.

/** Featuring costs 1 credit every 10 impressions. */
export const IMPRESSIONS_PER_CREDIT = 10;

/** Packs of impressions a seller can buy for one featured listing. */
export const IMPRESSION_PACKS = [100, 250, 500] as const;

/** Packs of credits a seller can top up. */
export const CREDIT_PACKS = [20, 50, 100] as const;

/** Featured listings shown above the results of a search. */
export const MAX_FEATURED_PER_SEARCH = 2;

export function isImpressionPack(value: number): boolean {
  return (IMPRESSION_PACKS as readonly number[]).includes(value);
}

export function isCreditPack(value: number): boolean {
  return (CREDIT_PACKS as readonly number[]).includes(value);
}

/** Credits charged up front for a pack of impressions. */
export function costOf(impressions: number): number {
  return impressions / IMPRESSIONS_PER_CREDIT;
}

/** Credits given back for the impressions that were not used (rounded down). */
export function refundOf(remainingImpressions: number): number {
  return Math.floor(remainingImpressions / IMPRESSIONS_PER_CREDIT);
}
