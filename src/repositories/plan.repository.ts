import { asc, eq } from "drizzle-orm";
import { plans, type Plan, type PlanCode } from "@/models";
import { db, type DbExecutor } from "./executor";

// REPOSITORY layer: the plan catalogue (read only for the app; the migration
// and the seed write it).

export async function listAll(executor: DbExecutor = db): Promise<Plan[]> {
  return executor.select().from(plans).orderBy(asc(plans.listingQuota));
}

export async function findByCode(
  code: PlanCode,
  executor: DbExecutor = db
): Promise<Plan | undefined> {
  return executor.query.plans.findFirst({ where: eq(plans.code, code) });
}
