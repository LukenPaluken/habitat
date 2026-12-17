import { check, integer, numeric, pgTable, text } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { currencyEnum, planCodeEnum } from "./enums";

// MODEL layer: the catalogue of plans. Three fixed rows (BASICO, ESTANDAR,
// PREMIUM), written by migration 0004 and kept up to date by the seed. The
// code is the primary key, so an agency can point at it with a plain
// `plan_code` column that has a database default (new agencies start on
// BASICO without the application having to remember it).
export const plans = pgTable(
  "plans",
  {
    code: planCodeEnum("code").primaryKey(),
    name: text("name").notNull(),
    /** How many PUBLICADA + RESERVADA properties the agency may have at once. */
    listingQuota: integer("listing_quota").notNull(),
    /** How many days a listing stays PUBLICADA before it expires. */
    listingDurationDays: integer("listing_duration_days").notNull(),
    /** Informative only: there is no payment gateway. */
    monthlyPrice: numeric("monthly_price", { precision: 12, scale: 2 })
      .default("0")
      .notNull(),
    currency: currencyEnum("currency").default("ARS").notNull(),
  },
  (table) => [
    check("plan_quota_positive", sql`${table.listingQuota} > 0`),
    check("plan_duration_positive", sql`${table.listingDurationDays} > 0`),
    check("plan_price_not_negative", sql`${table.monthlyPrice} >= 0`),
  ]
);

export type Plan = typeof plans.$inferSelect;
export type NewPlan = typeof plans.$inferInsert;
