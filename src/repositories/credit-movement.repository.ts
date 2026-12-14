import { and, count, desc, eq, sql } from "drizzle-orm";
import {
  creditMovements,
  type CreditMovement,
  type CreditMovementType,
  type NewCreditMovement,
} from "@/models";
import {
  offsetOf,
  type Paginated,
  type PaginationParams,
} from "@/lib/pagination";
import { db, type DbExecutor } from "./executor";

// REPOSITORY layer: the ledger of credits. It only has `create` and reads: a
// movement is never edited or deleted.

export async function create(
  values: NewCreditMovement,
  executor: DbExecutor = db
): Promise<CreditMovement> {
  const [created] = await executor
    .insert(creditMovements)
    .values(values)
    .returning();
  return created;
}

export async function listByAgency(
  agencyId: string,
  filters: { type?: CreditMovementType },
  pagination: PaginationParams,
  executor: DbExecutor = db
): Promise<Paginated<CreditMovement>> {
  const where = and(
    eq(creditMovements.agencyId, agencyId),
    filters.type ? eq(creditMovements.type, filters.type) : undefined
  );

  const [items, [{ total }]] = await Promise.all([
    executor
      .select()
      .from(creditMovements)
      .where(where)
      .orderBy(desc(creditMovements.createdAt), desc(creditMovements.id))
      .limit(pagination.limit)
      .offset(offsetOf(pagination)),
    executor.select({ total: count() }).from(creditMovements).where(where),
  ]);

  return { items, page: pagination.page, limit: pagination.limit, total };
}

// The balance has to equal this number, always (used by the tests and the seed
// to check the ledger).
export async function sumByAgency(
  agencyId: string,
  executor: DbExecutor = db
): Promise<number> {
  const [row] = await executor
    .select({
      total: sql<number>`COALESCE(SUM(${creditMovements.amount}), 0)::int`,
    })
    .from(creditMovements)
    .where(eq(creditMovements.agencyId, agencyId));
  return row.total;
}
