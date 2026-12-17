import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import {
  planChangePausedProperties,
  planChanges,
  plans,
  type NewPlanChange,
  type PlanChange,
} from "@/models";
import {
  offsetOf,
  type Paginated,
  type PaginationParams,
} from "@/lib/pagination";
import { db, type DbExecutor } from "./executor";

// REPOSITORY layer: the history of plan changes ("CambioPlan").

export async function create(
  values: NewPlanChange,
  pausedPropertyIds: string[],
  executor: DbExecutor = db
): Promise<PlanChange> {
  const [created] = await executor
    .insert(planChanges)
    .values({ ...values, pausedCount: pausedPropertyIds.length })
    .returning();

  if (pausedPropertyIds.length > 0) {
    await executor.insert(planChangePausedProperties).values(
      pausedPropertyIds.map((propertyId) => ({
        planChangeId: created.id,
        propertyId,
      }))
    );
  }
  return created;
}

/**
 * The latest DOWNGRADE of an agency since `since` (a change to a plan with a
 * smaller quota), or undefined. Read inside the plan-change transaction.
 */
export async function findLastDowngradeSince(
  agencyId: string,
  since: Date,
  executor: DbExecutor = db
): Promise<PlanChange | undefined> {
  const [row] = await executor
    .select({ change: planChanges })
    .from(planChanges)
    .where(
      and(
        eq(planChanges.agencyId, agencyId),
        gte(planChanges.createdAt, since),
        sql`(SELECT ${plans.listingQuota} FROM ${plans} WHERE ${plans.code} = ${planChanges.newPlanCode})
          < (SELECT ${plans.listingQuota} FROM ${plans} WHERE ${plans.code} = ${planChanges.previousPlanCode})`
      )
    )
    .orderBy(desc(planChanges.createdAt))
    .limit(1);
  return row?.change;
}

// What a plan change is read with: both plans and the listings it paused.
const withDetails = {
  previousPlan: { columns: { code: true, name: true } },
  newPlan: { columns: { code: true, name: true } },
  pausedProperties: {
    with: { property: { columns: { id: true, title: true } } },
  },
} as const;

/** One plan change with its details, whatever agency it belongs to. */
export async function findById(id: string, executor: DbExecutor = db) {
  return executor.query.planChanges.findFirst({
    where: eq(planChanges.id, id),
    with: withDetails,
  });
}

/** Newest first, each one with the listings it paused (id + title). */
export async function listByAgency(
  agencyId: string,
  pagination: PaginationParams,
  executor: DbExecutor = db
) {
  const where = eq(planChanges.agencyId, agencyId);

  const [items, [{ total }]] = await Promise.all([
    executor.query.planChanges.findMany({
      where,
      orderBy: [desc(planChanges.createdAt), desc(planChanges.id)],
      limit: pagination.limit,
      offset: offsetOf(pagination),
      with: withDetails,
    }),
    executor.select({ total: count() }).from(planChanges).where(where),
  ]);

  const result: Paginated<(typeof items)[number]> = {
    items,
    page: pagination.page,
    limit: pagination.limit,
    total,
  };
  return result;
}
