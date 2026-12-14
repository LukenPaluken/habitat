import { requireAgency } from "@/lib/auth-helper";
import { movementsQuerySchema, topUpSchema } from "@/lib/validations/credit";
import * as creditService from "@/services/credit.service";
import { created, handler, ok, paginated, queryOf, readJson } from "./http";

// CONTROLLER layer: HTTP for the credits of the logged seller's agency.
//
//   GET  /api/agencies/me/credits               the balance
//   GET  /api/agencies/me/credits/movements     the ledger (?type=&page=&limit=)
//   POST /api/agencies/me/credits/top-ups       { credits: 20 | 50 | 100 }

export const getBalance = handler(async () => {
  const { agency } = await requireAgency();
  return ok(await creditService.getBalance(agency.id));
});

export const listMovements = handler(async (request) => {
  const { agency } = await requireAgency();
  const { type, ...pagination } = movementsQuerySchema.parse(queryOf(request));

  const { page, balance } = await creditService.listMovements(
    agency.id,
    { type },
    pagination
  );
  return paginated(page, { balance });
});

export const topUp = handler(async (request) => {
  const { agency } = await requireAgency();
  const { credits } = topUpSchema.parse(await readJson(request));

  return created(await creditService.topUp(agency.id, credits));
});
