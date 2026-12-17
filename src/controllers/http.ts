import { NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { totalPagesOf, type Paginated } from "@/lib/pagination";
import { uuidSchema } from "@/lib/validations/common";
// Importing it also installs the Spanish messages: every schema is parsed in a
// controller, and all of them import this file.
import { describeIssue } from "@/lib/validations/error-map";

// CONTROLLER layer plumbing: everything that is about HTTP lives here and in
// the `*.controller.ts` files. Services and repositories never see a Request,
// a Response or a status code.

export type RouteContext<TParams = Record<string, never>> = {
  params: Promise<TParams>;
};

type RouteHandler<TParams> = (
  request: Request,
  context: RouteContext<TParams>
) => Promise<Response>;

/**
 * Wraps a controller action with the one and only error handler of the API:
 * whatever a service throws becomes the right status code, in a single place.
 */
export function handler<TParams = Record<string, never>>(
  action: RouteHandler<TParams>
): RouteHandler<TParams> {
  return async (request, context) => {
    try {
      return await action(request, context);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

// "Revisá los datos: Precio: Tiene que ser mayor a 0. ..." (the first three).
function summarize(error: ZodError): string {
  const problems = error.issues.slice(0, 3).map(describeIssue);
  return `Revisá los datos: ${problems.join(" ")}`;
}

function pgCodeOf(error: unknown): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  const causeCode = (error as { cause?: { code?: unknown } } | null)?.cause
    ?.code;
  return code ?? causeCode;
}

// 23505 = PostgreSQL unique_violation (e.g. two sellers racing for one name).
function isUniqueViolation(error: unknown): boolean {
  return pgCodeOf(error) === "23505";
}

// Another operation held the lock for too long (55P03 lock_not_available) or
// the two transactions could not be ordered (40001 / 40P01): the request was
// fine, it just collided with a concurrent one.
function isConcurrencyFailure(error: unknown): boolean {
  return ["55P03", "40001", "40P01"].includes(String(pgCodeOf(error)));
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: summarize(error),
        code: "VALIDATION_ERROR",
        details: error.issues,
      },
      { status: 400 }
    );
  }
  if (error instanceof ValidationError) {
    return NextResponse.json(
      {
        error: error.message,
        code: "VALIDATION_ERROR",
        details: error.details,
      },
      { status: 400 }
    );
  }
  if (error instanceof BusinessRuleError) {
    // An invalid state-machine move keeps the 400 the TPO always answered
    // (e.g. BORRADOR -> VENDIDA); the code tells it apart from a malformed body.
    const status = error.code === "INVALID_TRANSITION" ? 400 : 422;
    return NextResponse.json(
      { error: error.message, code: error.code, details: error.details },
      { status }
    );
  }
  if (error instanceof UnauthorizedError) {
    return NextResponse.json(
      { error: error.message, code: "UNAUTHORIZED" },
      { status: 401 }
    );
  }
  if (error instanceof ForbiddenError) {
    return NextResponse.json(
      { error: error.message, code: "FORBIDDEN" },
      { status: 403 }
    );
  }
  if (error instanceof NotFoundError) {
    return NextResponse.json(
      { error: error.message, code: "NOT_FOUND" },
      { status: 404 }
    );
  }
  if (error instanceof ConflictError) {
    return NextResponse.json(
      { error: error.message, code: error.code, details: error.details },
      { status: 409 }
    );
  }
  if (isConcurrencyFailure(error)) {
    return NextResponse.json(
      {
        error:
          "Otra operación sobre tu inmobiliaria se estaba procesando al mismo tiempo. Intentá de nuevo.",
        code: "CONCURRENT_OPERATION",
      },
      { status: 409 }
    );
  }
  if (isUniqueViolation(error)) {
    return NextResponse.json(
      { error: "Ya existe un registro con esos datos." },
      { status: 409 }
    );
  }

  // Unknown failure: log it, but never leak internals to the client.
  console.error("Unhandled error:", error);
  return NextResponse.json(
    { error: "Error interno del servidor." },
    { status: 500 }
  );
}

// --- responses ----------------------------------------------------------------

export function ok<T>(data: T): NextResponse {
  return NextResponse.json({ data });
}

export function created<T>(data: T, location?: string): NextResponse {
  return NextResponse.json(
    { data },
    {
      status: 201,
      headers: location ? { Location: location } : undefined,
    }
  );
}

export function success(): NextResponse {
  return NextResponse.json({ success: true });
}

// `{ data: [...], meta: { total, page, limit, totalPages } }`
export function paginated<T>(
  result: Paginated<T>,
  extraMeta: Record<string, unknown> = {}
): NextResponse {
  return NextResponse.json({
    data: result.items,
    meta: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: totalPagesOf(result.total, result.limit),
      ...extraMeta,
    },
  });
}

// --- request parsing ----------------------------------------------------------

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ValidationError(
      "El cuerpo del pedido tiene que ser un JSON válido."
    );
  }
}

// First value of every query-string key: `?page=2&sort=price_asc`.
export function queryOf(request: Request): Record<string, string> {
  return Object.fromEntries(new URL(request.url).searchParams);
}

export function queryValuesOf(request: Request, key: string): string[] {
  return new URL(request.url).searchParams.getAll(key);
}

// A path segment that must be a UUID (anything else can't exist: 400).
export function uuidParam(value: string, name = "id"): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError("Identificador inválido.", { field: name });
  }
  return parsed.data;
}
