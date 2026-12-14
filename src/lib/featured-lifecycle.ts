import type { FeaturedStatus } from "@/models";

// The lifecycle of a featured listing, in ONE place (same idea as
// property-lifecycle.ts): the service enforces it and the seller's screen reads
// it to offer only valid buttons. Pure data: safe to import from the browser.
//
//   ACTIVO -> FINALIZADO   (system: every impression was consumed)
//   ACTIVO -> CANCELADO    (seller, or system when the property is no longer available)
//   ACTIVO -> SUSPENDIDO   (system: the property was paused)
//   SUSPENDIDO -> ACTIVO   (system: the property was published again)
//   SUSPENDIDO -> CANCELADO
export const FEATURED_TRANSITIONS: Record<FeaturedStatus, FeaturedStatus[]> = {
  ACTIVO: ["FINALIZADO", "CANCELADO", "SUSPENDIDO"],
  SUSPENDIDO: ["ACTIVO", "CANCELADO"],
  FINALIZADO: [],
  CANCELADO: [],
};

/** ACTIVO and SUSPENDIDO: the statuses that still hold impressions. */
export const OPEN_FEATURED_STATUSES: FeaturedStatus[] = [
  "ACTIVO",
  "SUSPENDIDO",
];

export function isOpen(status: FeaturedStatus): boolean {
  return OPEN_FEATURED_STATUSES.includes(status);
}

/** The seller can only cancel; every other move belongs to the system. */
export function sellerCanCancel(status: FeaturedStatus): boolean {
  return FEATURED_TRANSITIONS[status].includes("CANCELADO");
}
