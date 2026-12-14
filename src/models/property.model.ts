import {
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { agencies } from "./agency.model";
import {
  currencyEnum,
  operationTypeEnum,
  pauseReasonEnum,
  propertyStatusEnum,
  propertyTypeEnum,
} from "./enums";

export const properties = pgTable(
  "properties",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => agencies.id, {
        onDelete: "cascade",
        onUpdate: "no action",
      }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    propertyType: propertyTypeEnum("property_type").notNull(),
    operationType: operationTypeEnum("operation_type").notNull(),
    status: propertyStatusEnum("status").default("BORRADOR").notNull(),

    price: numeric("price", { precision: 12, scale: 2 }).notNull(),
    currency: currencyEnum("currency").default("USD").notNull(),

    totalArea: integer("total_area"),
    coveredArea: integer("covered_area"),
    rooms: integer("rooms"),
    bedrooms: integer("bedrooms"),
    bathrooms: integer("bathrooms"),
    age: integer("age"),

    address: text("address").notNull(),
    neighborhood: text("neighborhood").notNull(),

    tags: text("tags").array(),

    // --- plans and expiry ----------------------------------------------------
    /** When the listing expires ("venceEl"). Set while, and only while, PUBLICADA. */
    expiresAt: timestamp("expires_at"),
    /** Why it is paused ("motivoPausa"). Set while, and only while, PAUSADA. */
    pauseReason: pauseReasonEnum("pause_reason"),
    /** Last time it went to PUBLICADA: "the most recently published" ones are kept on a downgrade. */
    publishedAt: timestamp("published_at"),
    /**
     * The `expiresAt` the "expires in 7 days" notice was already sent for. The
     * notice goes out once per expiry date: the job can run any number of
     * times, and a renewal (a new date) earns a new notice.
     */
    expiryNoticeFor: timestamp("expiry_notice_for"),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    check("price_positive", sql`${table.price} > 0`),
    check(
      "total_area_positive",
      sql`${table.totalArea} IS NULL OR ${table.totalArea} > 0`
    ),
    check(
      "covered_area_positive",
      sql`${table.coveredArea} IS NULL OR ${table.coveredArea} > 0`
    ),
    // The two columns only make sense in their own state, and the database
    // keeps them honest whatever path writes the row.
    check(
      "expires_at_only_when_published",
      sql`(${table.status} = 'PUBLICADA') = (${table.expiresAt} IS NOT NULL)`
    ),
    check(
      "pause_reason_only_when_paused",
      sql`(${table.status} = 'PAUSADA') = (${table.pauseReason} IS NOT NULL)`
    ),
    // The expiry job and the public listing both look for PUBLICADA by date.
    index("idx_properties_status_expires_at").on(table.status, table.expiresAt),
    index("idx_properties_agency_status").on(table.agencyId, table.status),
    index("idx_properties_operation_type").on(table.operationType),
    index("idx_properties_status").on(table.status),
    index("idx_properties_price").on(table.price),
    index("idx_properties_search").on(
      table.propertyType,
      table.operationType,
      table.neighborhood
    ),
  ]
);

export type Property = typeof properties.$inferSelect;
export type NewProperty = typeof properties.$inferInsert;

// Ways a property listing can be ordered (domain vocabulary, not a column).
export const PROPERTY_SORTS = [
  "date_desc",
  "date_asc",
  "price_asc",
  "price_desc",
  "area_desc",
  "area_asc",
] as const;
export type PropertySort = (typeof PROPERTY_SORTS)[number];
