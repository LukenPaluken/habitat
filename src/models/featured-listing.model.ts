import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { featuredStatusEnum } from "./enums";
import { properties } from "./property.model";

// MODEL layer: a property promoted with credits. The seller buys a pack of
// "impressions" (appearances in the featured block of the listing); each time
// the property is shown there, one impression is consumed.
export const featuredListings = pgTable(
  "featured_listings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, {
        onDelete: "cascade",
        onUpdate: "no action",
      }),
    purchasedImpressions: integer("purchased_impressions").notNull(),
    remainingImpressions: integer("remaining_impressions").notNull(),
    chargedCredits: integer("charged_credits").notNull(),
    clicks: integer("clicks").default(0).notNull(),
    status: featuredStatusEnum("status").default("ACTIVO").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    check(
      "featured_purchased_impressions_pack",
      sql`${table.purchasedImpressions} IN (100, 250, 500)`
    ),
    check(
      "featured_remaining_impressions_range",
      sql`${table.remainingImpressions} >= 0 AND ${table.remainingImpressions} <= ${table.purchasedImpressions}`
    ),
    check(
      "featured_charged_credits_positive",
      sql`${table.chargedCredits} > 0`
    ),
    check("featured_clicks_non_negative", sql`${table.clicks} >= 0`),
    // A property has at most ONE open (ACTIVO or SUSPENDIDO) featured listing,
    // even if two requests race: the database refuses the second one.
    uniqueIndex("uq_featured_open_per_property")
      .on(table.propertyId)
      .where(sql`${table.status} IN ('ACTIVO', 'SUSPENDIDO')`),
    // Serves the "pick the featured listings of a search" query.
    index("idx_featured_selection").on(
      table.status,
      table.remainingImpressions,
      table.createdAt
    ),
  ]
);

export type FeaturedListing = typeof featuredListings.$inferSelect;
export type NewFeaturedListing = typeof featuredListings.$inferInsert;
