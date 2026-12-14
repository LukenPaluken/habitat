/**
 * One cycle of the listing-expiry job, from the command line (the same code
 * the server runs on its timer): `bun run jobs:expire`. Idempotent.
 */
import { runCycle } from "@/services/listing-expiration.service";

const result = await runCycle();
console.log(
  `Vencidos pausados: ${result.expired} · Avisos "vence en 7 días": ${result.warned}`
);
process.exit(0);
