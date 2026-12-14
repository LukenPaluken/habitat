import { InsufficientCreditsError, NotFoundError } from "@/lib/errors";
import { isCreditPack } from "@/lib/featured-config";
import type { PaginationParams } from "@/lib/pagination";
import type { CreditMovement, CreditMovementType } from "@/models";
import * as agencyRepository from "@/repositories/agency.repository";
import * as creditMovementRepository from "@/repositories/credit-movement.repository";
import { withTransaction, type DbExecutor } from "@/repositories/executor";
import { ValidationError } from "@/lib/errors";

// SERVICE layer: the credits of an agency. It is a ledger: the balance of the
// agency always equals the sum of its movements because there is exactly ONE
// way to change it, `applyCreditChange`, which writes both at once.

// The only door to the balance. It must run inside the transaction of the
// operation that causes the change, so the balance, the movement and that
// operation (the featured listing, the cancellation...) commit or fail together.
export async function applyCreditChange(
  tx: DbExecutor,
  agencyId: string,
  delta: number,
  type: CreditMovementType,
  description: string,
  featuredId?: string
): Promise<CreditMovement> {
  const balance = await agencyRepository.applyCreditDelta(agencyId, delta, tx);
  if (balance === undefined) {
    // The UPDATE found no row to change: the agency doesn't exist or the debit
    // would leave a negative balance.
    throw new InsufficientCreditsError(Math.abs(delta));
  }

  return creditMovementRepository.create(
    {
      agencyId,
      type,
      amount: delta,
      resultingBalance: balance,
      featuredId: featuredId ?? null,
      description,
    },
    tx
  );
}

export async function getBalance(agencyId: string) {
  const balance = await agencyRepository.getCreditBalance(agencyId);
  if (balance === undefined) {
    throw new NotFoundError("No encontramos la inmobiliaria.");
  }
  return { balance };
}

// "Cargar créditos": the (simulated) purchase of a pack.
export async function topUp(agencyId: string, credits: number) {
  if (!isCreditPack(credits)) {
    throw new ValidationError("Elegí uno de los packs disponibles.", {
      field: "credits",
    });
  }

  return withTransaction(async (tx) => {
    const movement = await applyCreditChange(
      tx,
      agencyId,
      credits,
      "CARGA",
      `Carga de un pack de ${credits} créditos`
    );
    return { balance: movement.resultingBalance, movement };
  });
}

export async function listMovements(
  agencyId: string,
  filters: { type?: CreditMovementType },
  pagination: PaginationParams
) {
  const [page, { balance }] = await Promise.all([
    creditMovementRepository.listByAgency(agencyId, filters, pagination),
    getBalance(agencyId),
  ]);
  return { page, balance };
}
