import { and, eq, sql } from "drizzle-orm";
import { agencies, type Agency, type NewAgency } from "@/models";
import { db, type DbExecutor } from "./executor";

// REPOSITORY layer: reads and writes agencies. No business rules here.

export async function findById(
  id: string,
  executor: DbExecutor = db
): Promise<Agency | undefined> {
  return executor.query.agencies.findFirst({ where: eq(agencies.id, id) });
}

export async function findByUserId(
  userId: string,
  executor: DbExecutor = db
): Promise<Agency | undefined> {
  return executor.query.agencies.findFirst({
    where: eq(agencies.userId, userId),
  });
}

// Case-insensitive lookup used to keep fantasy names unique.
export async function findByFantasyName(
  fantasyName: string,
  executor: DbExecutor = db
): Promise<Agency | undefined> {
  return executor.query.agencies.findFirst({
    where: sql`LOWER(${agencies.fantasyName}) = LOWER(${fantasyName.trim()})`,
  });
}

export async function create(
  values: NewAgency,
  executor: DbExecutor = db
): Promise<Agency> {
  const [created] = await executor.insert(agencies).values(values).returning();
  return created;
}

export async function update(
  id: string,
  values: Partial<NewAgency>,
  executor: DbExecutor = db
): Promise<Agency | undefined> {
  const [updated] = await executor
    .update(agencies)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(agencies.id, id))
    .returning();
  return updated;
}

export async function deleteById(
  id: string,
  executor: DbExecutor = db
): Promise<void> {
  await executor.delete(agencies).where(eq(agencies.id, id));
}

export async function getCreditBalance(
  id: string,
  executor: DbExecutor = db
): Promise<number | undefined> {
  const [row] = await executor
    .select({ creditBalance: agencies.creditBalance })
    .from(agencies)
    .where(eq(agencies.id, id));
  return row?.creditBalance;
}

// The ONLY write to `credit_balance`. Check and change happen in one statement:
// the WHERE refuses a change that would leave the balance negative, and
// PostgreSQL re-evaluates it if another transaction touched the row first, so
// two simultaneous debits can never both pass. Returns the new balance, or
// undefined when the agency doesn't exist or the balance is not enough.
export async function applyCreditDelta(
  id: string,
  delta: number,
  executor: DbExecutor = db
): Promise<number | undefined> {
  const [row] = await executor
    .update(agencies)
    .set({ creditBalance: sql`${agencies.creditBalance} + ${delta}` })
    .where(
      and(eq(agencies.id, id), sql`${agencies.creditBalance} + ${delta} >= 0`)
    )
    .returning({ creditBalance: agencies.creditBalance });
  return row?.creditBalance;
}
