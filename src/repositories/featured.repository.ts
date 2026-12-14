import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  featuredListings,
  properties,
  type FeaturedListing,
  type FeaturedStatus,
  type NewFeaturedListing,
  type OperationType,
  type PropertyType,
} from "@/models";
import {
  offsetOf,
  type Paginated,
  type PaginationParams,
} from "@/lib/pagination";
import { OPEN_FEATURED_STATUSES } from "@/lib/featured-lifecycle";
import { db, type DbExecutor } from "./executor";
import { buildWhere } from "./property.repository";

// REPOSITORY layer: reads and writes featured listings. No business rules.
//
// The writes that touch a counter or a status are written as ONE conditional
// UPDATE (the WHERE says what has to be true), so two simultaneous requests
// can't both win: PostgreSQL re-checks the WHERE when another transaction
// changed the row first.

export async function create(
  values: NewFeaturedListing,
  executor: DbExecutor = db
): Promise<FeaturedListing> {
  const [created] = await executor
    .insert(featuredListings)
    .values(values)
    .returning();
  return created;
}

// With the few columns of its property that the ownership check needs.
export async function findByIdWithProperty(
  id: string,
  executor: DbExecutor = db
) {
  return executor.query.featuredListings.findFirst({
    where: eq(featuredListings.id, id),
    with: {
      property: { columns: { id: true, agencyId: true, title: true } },
    },
  });
}

export async function findOpenByProperty(
  propertyId: string,
  executor: DbExecutor = db
): Promise<FeaturedListing | undefined> {
  return executor.query.featuredListings.findFirst({
    where: and(
      eq(featuredListings.propertyId, propertyId),
      inArray(featuredListings.status, OPEN_FEATURED_STATUSES)
    ),
  });
}

export async function findOpenByPropertyIds(
  propertyIds: string[],
  executor: DbExecutor = db
): Promise<FeaturedListing[]> {
  if (propertyIds.length === 0) return [];
  return executor
    .select()
    .from(featuredListings)
    .where(
      and(
        inArray(featuredListings.propertyId, propertyIds),
        inArray(featuredListings.status, OPEN_FEATURED_STATUSES)
      )
    );
}

// "Mis destacados": the featured listings of an agency, newest first, with the
// few fields of the property the screen shows.
export async function listByAgency(
  agencyId: string,
  filters: { status?: FeaturedStatus },
  pagination: PaginationParams,
  executor: DbExecutor = db
) {
  const where = and(
    eq(properties.agencyId, agencyId),
    filters.status ? eq(featuredListings.status, filters.status) : undefined
  );

  const [rows, [{ total }]] = await Promise.all([
    executor
      .select({
        featured: featuredListings,
        property: {
          id: properties.id,
          title: properties.title,
          status: properties.status,
        },
      })
      .from(featuredListings)
      .innerJoin(properties, eq(featuredListings.propertyId, properties.id))
      .where(where)
      .orderBy(desc(featuredListings.createdAt), asc(featuredListings.id))
      .limit(pagination.limit)
      .offset(offsetOf(pagination)),
    executor
      .select({ total: count() })
      .from(featuredListings)
      .innerJoin(properties, eq(featuredListings.propertyId, properties.id))
      .where(where),
  ]);

  const result: Paginated<
    FeaturedListing & { property: (typeof rows)[number]["property"] }
  > = {
    items: rows.map((row) => ({ ...row.featured, property: row.property })),
    page: pagination.page,
    limit: pagination.limit,
    total,
  };
  return result;
}

// Compare-and-set on the status: only moves it if it is still one of `from`.
// Returns undefined when someone else moved it first.
export async function transition(
  id: string,
  from: FeaturedStatus[],
  to: FeaturedStatus,
  executor: DbExecutor = db
): Promise<FeaturedListing | undefined> {
  const [updated] = await executor
    .update(featuredListings)
    .set({ status: to, updatedAt: new Date() })
    .where(
      and(eq(featuredListings.id, id), inArray(featuredListings.status, from))
    )
    .returning();
  return updated;
}

// Consumes ONE impression. The WHERE makes it impossible to go below zero or to
// consume from a listing that is no longer ACTIVO, and the CASE finalizes it in
// the very same statement when this was the last impression. Returns undefined
// when the impression could not be taken (someone else took the last one, or
// the listing was cancelled in the meantime).
export async function consumeImpression(
  id: string,
  executor: DbExecutor = db
): Promise<FeaturedListing | undefined> {
  const [updated] = await executor
    .update(featuredListings)
    .set({
      remainingImpressions: sql`${featuredListings.remainingImpressions} - 1`,
      status: sql`CASE WHEN ${featuredListings.remainingImpressions} = 1 THEN 'FINALIZADO'::featured_status ELSE ${featuredListings.status} END`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(featuredListings.id, id),
        eq(featuredListings.status, "ACTIVO"),
        gt(featuredListings.remainingImpressions, 0)
      )
    )
    .returning();
  return updated;
}

// `clicks = clicks + 1` in SQL (never read, add, write back): correct even with
// many simultaneous openings. Returns false when the listing doesn't exist.
export async function incrementClicks(
  id: string,
  executor: DbExecutor = db
): Promise<boolean> {
  const updated = await executor
    .update(featuredListings)
    .set({ clicks: sql`${featuredListings.clicks} + 1` })
    .where(eq(featuredListings.id, id))
    .returning({ id: featuredListings.id });
  return updated.length > 0;
}

export interface FeaturedMainFilters {
  propertyType?: PropertyType;
  operationType?: OperationType;
  /** Case-insensitive "contains", exactly like the listing filter. */
  neighborhood?: string;
}

export interface FeaturedCandidate {
  featuredId: string;
  propertyId: string;
  title: string;
}

// Who can appear in the featured block: ACTIVO, with impressions left, on a
// PUBLICADA property that matches the MAIN filters (operation, type and zone;
// price, rooms, amenities and text are ignored). The ones with the most
// impressions left go first; a tie goes to the oldest.
export async function findCandidates(
  filters: FeaturedMainFilters,
  limit: number,
  executor: DbExecutor = db
): Promise<FeaturedCandidate[]> {
  return executor
    .select({
      featuredId: featuredListings.id,
      propertyId: properties.id,
      title: properties.title,
    })
    .from(featuredListings)
    .innerJoin(properties, eq(featuredListings.propertyId, properties.id))
    .where(
      and(
        eq(featuredListings.status, "ACTIVO"),
        gt(featuredListings.remainingImpressions, 0),
        buildWhere({ ...filters, statuses: ["PUBLICADA"] })
      )
    )
    .orderBy(
      desc(featuredListings.remainingImpressions),
      asc(featuredListings.createdAt),
      asc(featuredListings.id)
    )
    .limit(limit);
}
