import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { agencies } from "./agency.model";
import { planCodeEnum } from "./enums";
import { plans } from "./plan.model";
import { properties } from "./property.model";

// MODEL layer: the history of plan changes of an agency ("CambioPlan"). One
// row per change, written in the same transaction that changes the plan and
// pauses the listings that no longer fit, so the three can never disagree.
export const planChanges = pgTable(
  "plan_changes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => agencies.id, {
        onDelete: "cascade",
        onUpdate: "no action",
      }),
    previousPlanCode: planCodeEnum("previous_plan_code")
      .notNull()
      .references(() => plans.code, { onDelete: "restrict" }),
    newPlanCode: planCodeEnum("new_plan_code")
      .notNull()
      .references(() => plans.code, { onDelete: "restrict" }),
    /** Denormalised count of the rows in `plan_change_paused_properties`. */
    pausedCount: integer("paused_count").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    check(
      "plan_actually_changes",
      sql`${table.previousPlanCode} <> ${table.newPlanCode}`
    ),
    check("paused_count_not_negative", sql`${table.pausedCount} >= 0`),
    // "Only one downgrade every 30 days" and the history screen both read the
    // latest changes of one agency.
    index("idx_plan_changes_agency_created").on(
      table.agencyId,
      table.createdAt
    ),
  ]
);

// Which listings a plan change paused (N-to-N, with real foreign keys instead
// of an array of ids).
export const planChangePausedProperties = pgTable(
  "plan_change_paused_properties",
  {
    planChangeId: uuid("plan_change_id")
      .notNull()
      .references(() => planChanges.id, { onDelete: "cascade" }),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.planChangeId, table.propertyId] })]
);

export type PlanChange = typeof planChanges.$inferSelect;
export type NewPlanChange = typeof planChanges.$inferInsert;
