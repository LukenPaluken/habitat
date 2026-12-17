import { timingSafeEqual } from "node:crypto";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import * as expirationService from "@/services/listing-expiration.service";
import { handler, ok } from "./http";

// CONTROLLER layer: the expiry job, on demand. The app already runs it on a
// timer (src/instrumentation.ts); this endpoint lets an external scheduler (a
// cron, Vercel Cron) or the demo trigger one cycle. It is not for sellers: it
// needs the `CRON_SECRET` of the server in the `x-cron-secret` header.

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// POST /api/jobs/listing-expiration
export const runListingExpiration = handler(async (request) => {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    throw new ForbiddenError(
      "El job manual está deshabilitado: configurá CRON_SECRET en el servidor."
    );
  }
  const given = request.headers.get("x-cron-secret");
  if (!given) throw new UnauthorizedError("Falta el header x-cron-secret.");
  if (!sameSecret(given, expected)) {
    throw new ForbiddenError("El secreto del job no es válido.");
  }

  return ok(await expirationService.runCycle());
});
