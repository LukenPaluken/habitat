// Domain errors. Services (and auth helpers) throw these; they know nothing about
// HTTP. The controller layer (`src/controllers/http.ts`) is the only place that
// maps them to status codes:
//   ValidationError 400 · UnauthorizedError 401 · ForbiddenError 403
//   NotFoundError 404 · ConflictError 409 · BusinessRuleError 422
//   (INVALID_TRANSITION: 400)
//
// Every error may carry a stable `code` (e.g. "QUOTA_EXCEEDED"): the message is
// for people, the code is for a client that needs to tell two cases apart
// without parsing Spanish.

export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

export class UnauthorizedError extends Error {
  constructor(message = "Tenés que iniciar sesión.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "No tenés permiso para hacer esto.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends Error {
  constructor(message = "No encontramos lo que buscás.") {
    super(message);
    this.name = "NotFoundError";
  }
}

// 409: the request was fine, but it clashed with the current state of the
// resource or with another operation running at the same time.
export class ConflictError extends Error {
  constructor(
    message: string,
    /** Optional, e.g. `{ field: "email" }`, so a form can mark the culprit. */
    public readonly details?: unknown,
    public readonly code: string = "CONFLICT"
  ) {
    super(message);
    this.name = "ConflictError";
  }
}

/** Stable codes of the business-rule errors (422, except INVALID_TRANSITION: 400). */
export type BusinessRuleCode =
  | "INVALID_TRANSITION"
  | "QUOTA_EXCEEDED"
  | "RENEWAL_OUT_OF_WINDOW"
  | "LISTING_EXPIRED"
  | "PLAN_UNCHANGED"
  | "DOWNGRADE_TOO_SOON"
  | "DOWNGRADE_RESERVED_EXCEED_QUOTA"
  | "KEEP_LIST_INVALID";

// 422: the request is well formed (it passed validation) but a business rule
// says no: no quota left, a renewal outside its window... A move the state
// machine does not allow is a 400 INVALID_TRANSITION, as in the rest of the TPO.
export class BusinessRuleError extends Error {
  constructor(
    public readonly code: BusinessRuleCode,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "BusinessRuleError";
  }
}
