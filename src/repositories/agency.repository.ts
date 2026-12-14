import { eq, sql } from "drizzle-orm";
import {
  agencies,
  plans,
  type Agency,
  type NewAgency,
  type Plan,
  type PlanCode,
} from "@/models";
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

// --- plans ---------------------------------------------------------------------

/** How long a quota operation waits for another one of the same agency. */
const LOCK_TIMEOUT = "5s";

/**
 * Locks the agency row until the end of the transaction (SELECT ... FOR
 * UPDATE) and returns it with its plan. Every operation that can ADD to the
 * active listings (publish, republish, create as PUBLICADA) or change the
 * quota (plan change) takes this lock first, so for one agency they run one
 * after the other: two publications racing for the last slot, or a
 * publication racing a downgrade, can never both see "there is room".
 * If the lock isn't free within LOCK_TIMEOUT, Postgres raises 55P03 (409).
 */
export async function lockWithPlan(
  agencyId: string,
  executor: DbExecutor
): Promise<{ agency: Agency; plan: Plan } | undefined> {
  await executor.execute(sql.raw(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`));
  // The row is locked ALONE, and the plan read afterwards. With a JOIN in
  // the locking query, a transaction that waited for the lock would re-check
  // the join against the plan row of its old snapshot: after a concurrent
  // plan change it would find no row at all.
  const [agency] = await executor
    .select()
    .from(agencies)
    .where(eq(agencies.id, agencyId))
    .for("update");
  if (!agency) return undefined;

  // A new statement: it sees the plan committed by whoever held the lock.
  const [plan] = await executor
    .select()
    .from(plans)
    .where(eq(plans.code, agency.planCode));
  return { agency, plan };
}

/** The agency with its plan, without locking (reads). */
export async function findWithPlan(
  agencyId: string,
  executor: DbExecutor = db
): Promise<{ agency: Agency; plan: Plan } | undefined> {
  const [row] = await executor
    .select({ agency: agencies, plan: plans })
    .from(agencies)
    .innerJoin(plans, eq(plans.code, agencies.planCode))
    .where(eq(agencies.id, agencyId));
  return row;
}

export async function updatePlan(
  agencyId: string,
  planCode: PlanCode,
  executor: DbExecutor = db
): Promise<Agency | undefined> {
  const now = new Date();
  const [updated] = await executor
    .update(agencies)
    .set({ planCode, planSince: now, updatedAt: now })
    .where(eq(agencies.id, agencyId))
    .returning();
  return updated;
}
