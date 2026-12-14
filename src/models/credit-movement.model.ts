import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { agencies } from "./agency.model";
import { creditMovementTypeEnum } from "./enums";
import { featuredListings } from "./featured-listing.model";

// MODEL layer: the ledger of an agency's credits. Rows are only ever inserted:
// nothing in the app updates or deletes them (see credit.service.ts).
export const creditMovements = pgTable(
  "credit_movements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => agencies.id, {
        onDelete: "cascade",
        onUpdate: "no action",
      }),
    type: creditMovementTypeEnum("type").notNull(),
    // Positive for CARGA / REINTEGRO, negative for CONSUMO.
    amount: integer("amount").notNull(),
    resultingBalance: integer("resulting_balance").notNull(),
    featuredId: uuid("featured_id").references(() => featuredListings.id, {
      onDelete: "set null",
      onUpdate: "no action",
    }),
    description: text("description").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    check(
      "credit_movement_amount_matches_type",
      sql`(${table.type} = 'CONSUMO' AND ${table.amount} < 0) OR (${table.type} IN ('CARGA', 'REINTEGRO') AND ${table.amount} > 0)`
    ),
    check(
      "credit_movement_resulting_balance_non_negative",
      sql`${table.resultingBalance} >= 0`
    ),
    index("idx_credit_movements_agency_created").on(
      table.agencyId,
      table.createdAt
    ),
  ]
);

export type CreditMovement = typeof creditMovements.$inferSelect;
export type NewCreditMovement = typeof creditMovements.$inferInsert;
