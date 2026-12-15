import type { CreditMovementType, FeaturedStatus } from "@/types/api";

// How the states of a featured listing and the types of a credit movement read
// on screen, and the badge colour that goes with each.

type Tone = "brand" | "neutral" | "warning" | "dark";

export const FEATURED_STATUS_LABELS: Record<FeaturedStatus, string> = {
  ACTIVO: "Activo",
  SUSPENDIDO: "En pausa",
  FINALIZADO: "Finalizado",
  CANCELADO: "Cancelado",
};

export const FEATURED_STATUS_TONES: Record<FeaturedStatus, Tone> = {
  ACTIVO: "brand",
  SUSPENDIDO: "warning",
  FINALIZADO: "neutral",
  CANCELADO: "dark",
};

export const FEATURED_STATUS_HINTS: Partial<Record<FeaturedStatus, string>> = {
  SUSPENDIDO:
    "La propiedad está pausada: conserva sus apariciones y se reactiva cuando la republiques.",
};

export const MOVEMENT_LABELS: Record<CreditMovementType, string> = {
  CARGA: "Carga",
  CONSUMO: "Consumo",
  REINTEGRO: "Reintegro",
};

export const MOVEMENT_TONES: Record<CreditMovementType, Tone> = {
  CARGA: "brand",
  CONSUMO: "neutral",
  REINTEGRO: "warning",
};
