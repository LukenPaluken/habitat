import { check, index, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { properties } from "./property.model";
import {
  pauseReasonEnum,
  propertyStatusEnum,
  stateChangeActorEnum,
} from "./enums";

export const propertyStateHistory = pgTable(
  "property_state_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, {
        onDelete: "cascade",
        onUpdate: "no action",
      }),
    previousState: propertyStatusEnum("previous_state"),
    newState: propertyStatusEnum("new_state").notNull(),
    /** The seller from the panel, or the platform (expiry job, plan downgrade). */
    actor: stateChangeActorEnum("actor").default("VENDEDOR").notNull(),
    /** Why it was paused: tells a manual pause from an automatic one. */
    reason: pauseReasonEnum("reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    check(
      "state_actually_changes",
      sql`${table.previousState} IS NULL OR ${table.previousState} != ${table.newState}`
    ),
    check(
      "reason_only_for_pauses",
      sql`(${table.newState} = 'PAUSADA') = (${table.reason} IS NOT NULL)`
    ),
    index("idx_property_state_history_property_id").on(table.propertyId),
  ]
);

export type PropertyStateHistory = typeof propertyStateHistory.$inferSelect;
export type NewPropertyStateHistory = typeof propertyStateHistory.$inferInsert;
