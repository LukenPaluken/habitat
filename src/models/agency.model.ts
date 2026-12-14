import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth.model";
import { planCodeEnum } from "./enums";
import { plans } from "./plan.model";

// MODEL layer: the buyer/renter doesn't have their own account or table: they
// identify themselves with their name (or name + phone number) directly when
// commenting, requesting a visit, or leaving a review. Only the seller has an
// account, and that account resides in the `user` table managed by Better Auth
// (see auth.model.ts).
export const agencies = pgTable(
  "agencies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, {
        onDelete: "cascade",
        onUpdate: "no action",
      }),
    fantasyName: text("fantasy_name").notNull().unique(),
    description: text("description").notNull(),
    logoUrl: text("logo_url"),
    phone: text("phone").notNull(),
    email: text("email").notNull(),
    address: text("address"),
    // The plan in force. Every agency starts on BASICO (database default), and
    // a plan can't be deleted while an agency is on it.
    planCode: planCodeEnum("plan_code")
      .default("BASICO")
      .notNull()
      .references(() => plans.code, { onDelete: "restrict" }),
    /** When the current plan started (last plan change, or the sign-up). */
    planSince: timestamp("plan_since").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("idx_agencies_plan_code").on(table.planCode)]
);

export type Agency = typeof agencies.$inferSelect;
export type NewAgency = typeof agencies.$inferInsert;
