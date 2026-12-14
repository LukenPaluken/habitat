import { pgEnum } from "drizzle-orm/pg-core";

// MODEL layer: PostgreSQL enums shared by several entities.
// Each `*Enum.enumValues` tuple is also the single source of truth for the Zod
// schemas (controllers) and the TypeScript unions (services / repositories).

export const propertyTypeEnum = pgEnum("property_type", [
  "Casa",
  "Departamento",
  "Terreno",
  "Local",
]);

export const operationTypeEnum = pgEnum("operation_type", [
  "Venta",
  "Alquiler",
]);

export const currencyEnum = pgEnum("currency", ["ARS", "USD"]);

export const propertyStatusEnum = pgEnum("property_status", [
  "BORRADOR",
  "PUBLICADA",
  "RESERVADA",
  "VENDIDA",
  "ALQUILADA",
  "PAUSADA",
  "CANCELADA",
]);

export const visitRequestStatusEnum = pgEnum("visit_request_status", [
  "Pendiente",
  "Confirmada",
  "Realizada",
  "Cancelada",
  "Rechazada",
]);

export const activityTypeEnum = pgEnum("activity_type", [
  "new_comment",
  "new_visit",
  "property_state_change",
  "new_review",
  // Plans and listing expiry (see plan.model.ts).
  "listing_expiring",
  "listing_expired",
  "plan_change_paused",
]);

// The plans an agency can be on. The code is also the primary key of `plans`:
// the client always names a plan by its code, and the quota, duration and
// price are read from that row, never from the request.
export const planCodeEnum = pgEnum("plan_code", [
  "BASICO",
  "ESTANDAR",
  "PREMIUM",
]);

// Why a property is PAUSADA. The state machine is the same for all three: they
// are the one PUBLICADA -> PAUSADA move, started by someone different.
export const pauseReasonEnum = pgEnum("pause_reason", [
  "MANUAL",
  "VENCIMIENTO",
  "CAMBIO_DE_PLAN",
]);

// Who made a status change: the seller from the panel, or the platform itself
// (the expiry job, a plan downgrade).
export const stateChangeActorEnum = pgEnum("state_change_actor", [
  "VENDEDOR",
  "SISTEMA",
]);

export type PropertyType = (typeof propertyTypeEnum.enumValues)[number];
export type OperationType = (typeof operationTypeEnum.enumValues)[number];
export type Currency = (typeof currencyEnum.enumValues)[number];
export type PropertyStatus = (typeof propertyStatusEnum.enumValues)[number];
export type VisitRequestStatus =
  (typeof visitRequestStatusEnum.enumValues)[number];
export type ActivityType = (typeof activityTypeEnum.enumValues)[number];
export type PlanCode = (typeof planCodeEnum.enumValues)[number];
export type PauseReason = (typeof pauseReasonEnum.enumValues)[number];
export type StateChangeActor = (typeof stateChangeActorEnum.enumValues)[number];
