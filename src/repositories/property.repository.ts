import {
  and,
  arrayContains,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  properties,
  type Currency,
  type NewProperty,
  type OperationType,
  type PauseReason,
  type Property,
  type PropertySort,
  type PropertyStatus,
  type PropertyType,
} from "@/models";
import {
  offsetOf,
  type Paginated,
  type PaginationParams,
} from "@/lib/pagination";
import { db, type DbExecutor } from "./executor";

// REPOSITORY layer: reads and writes properties. No business rules here.
//
// All the listing endpoints (one per filter, plus the combos) funnel into the
// single `search` function below: each endpoint just fills in the filters it
// cares about.

export interface PropertyFilters {
  statuses?: PropertyStatus[];
  agencyId?: string;
  propertyType?: PropertyType;
  operationType?: OperationType;
  /** Case-insensitive "contains" match. */
  neighborhood?: string;
  currency?: Currency;
  minPrice?: number;
  maxPrice?: number;
  minRooms?: number;
  minBedrooms?: number;
  minBathrooms?: number;
  /** The property must have ALL of these tags. */
  tags?: string[];
  /** Case-insensitive "contains" match on title or description. */
  text?: string;
  /**
   * Only what the public may see: PUBLICADA and not expired. An expired
   * listing disappears at once, even before the expiry job pauses it.
   */
  visibleOnly?: boolean;
  /** PUBLICADA listings that expire within N days ("Por vencer"). */
  expiringWithinDays?: number;
}

// --- expiry, as SQL -----------------------------------------------------------
// The clock is the database's `now()`, the same for every process that reads
// or writes (app servers, the expiry job).

/** PUBLICADA and still inside its term. */
const isLive = sql`(${properties.status} = 'PUBLICADA' AND ${properties.expiresAt} > now())`;

/** What uses quota: RESERVADA, or PUBLICADA and not expired. */
const usesQuota = sql`(${properties.status} = 'RESERVADA' OR ${isLive})`;

// `%` and `_` typed by a user must be matched literally, not as wildcards.
function containsPattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

function buildWhere(filters: PropertyFilters): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];

  if (filters.statuses?.length)
    conditions.push(inArray(properties.status, filters.statuses));
  if (filters.visibleOnly) conditions.push(isLive);
  if (filters.expiringWithinDays !== undefined)
    conditions.push(
      // Still live: one already past its date is expired, not "about to".
      and(
        isLive,
        sql`${properties.expiresAt} <= now() + make_interval(days => ${filters.expiringWithinDays})`
      )
    );
  if (filters.agencyId)
    conditions.push(eq(properties.agencyId, filters.agencyId));
  if (filters.propertyType)
    conditions.push(eq(properties.propertyType, filters.propertyType));
  if (filters.operationType)
    conditions.push(eq(properties.operationType, filters.operationType));
  if (filters.neighborhood)
    conditions.push(
      ilike(properties.neighborhood, containsPattern(filters.neighborhood))
    );
  if (filters.currency)
    conditions.push(eq(properties.currency, filters.currency));
  if (filters.minPrice !== undefined)
    conditions.push(gte(properties.price, String(filters.minPrice)));
  if (filters.maxPrice !== undefined)
    conditions.push(lte(properties.price, String(filters.maxPrice)));
  if (filters.minRooms !== undefined)
    conditions.push(gte(properties.rooms, filters.minRooms));
  if (filters.minBedrooms !== undefined)
    conditions.push(gte(properties.bedrooms, filters.minBedrooms));
  if (filters.minBathrooms !== undefined)
    conditions.push(gte(properties.bathrooms, filters.minBathrooms));
  if (filters.tags?.length)
    conditions.push(arrayContains(properties.tags, filters.tags));
  if (filters.text)
    conditions.push(
      or(
        ilike(properties.title, containsPattern(filters.text)),
        ilike(properties.description, containsPattern(filters.text))
      )
    );

  return and(...conditions);
}

// Properties without area always go last, whatever the direction. `id` is the
// tie-breaker so pages never overlap.
const ORDER_BY: Record<PropertySort, SQL[]> = {
  date_desc: [desc(properties.createdAt), asc(properties.id)],
  date_asc: [asc(properties.createdAt), asc(properties.id)],
  price_asc: [asc(properties.price), asc(properties.id)],
  price_desc: [desc(properties.price), asc(properties.id)],
  area_desc: [sql`${properties.totalArea} DESC NULLS LAST`, asc(properties.id)],
  area_asc: [sql`${properties.totalArea} ASC NULLS LAST`, asc(properties.id)],
};

export async function search(
  filters: PropertyFilters,
  pagination: PaginationParams & { sort: PropertySort },
  executor: DbExecutor = db
) {
  const where = buildWhere(filters);

  const [items, [{ total }]] = await Promise.all([
    executor.query.properties.findMany({
      where,
      orderBy: ORDER_BY[pagination.sort],
      limit: pagination.limit,
      offset: offsetOf(pagination),
      with: {
        agency: { columns: { id: true, fantasyName: true, logoUrl: true } },
        images: { orderBy: (images, { asc }) => [asc(images.order)] },
      },
    }),
    executor.select({ total: count() }).from(properties).where(where),
  ]);

  const result: Paginated<(typeof items)[number]> = {
    items,
    page: pagination.page,
    limit: pagination.limit,
    total,
  };
  return result;
}

export async function findById(
  id: string,
  executor: DbExecutor = db
): Promise<Property | undefined> {
  return executor.query.properties.findFirst({ where: eq(properties.id, id) });
}

export async function findManyByIds(
  ids: string[],
  executor: DbExecutor = db
): Promise<Property[]> {
  if (ids.length === 0) return [];
  return executor.select().from(properties).where(inArray(properties.id, ids));
}

// Full detail page: gallery, agency contact data and the Q&A thread.
export async function findDetailById(id: string, executor: DbExecutor = db) {
  return executor.query.properties.findFirst({
    where: eq(properties.id, id),
    with: {
      agency: {
        columns: {
          id: true,
          fantasyName: true,
          logoUrl: true,
          phone: true,
          email: true,
          description: true,
          createdAt: true,
        },
      },
      images: { orderBy: (images, { asc }) => [asc(images.order)] },
      comments: { orderBy: (comments, { desc }) => [desc(comments.createdAt)] },
    },
  });
}

export async function create(
  values: NewProperty,
  executor: DbExecutor = db
): Promise<Property> {
  const [created] = await executor
    .insert(properties)
    .values(values)
    .returning();
  return created;
}

export async function update(
  id: string,
  values: Partial<NewProperty>,
  executor: DbExecutor = db
): Promise<Property | undefined> {
  const [updated] = await executor
    .update(properties)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(properties.id, id))
    .returning();
  return updated;
}

/** Columns that travel with a status change (see the CHECKs of the model). */
export type StatusSideEffects = Partial<
  Pick<
    NewProperty,
    "expiresAt" | "pauseReason" | "publishedAt" | "expiryNoticeFor"
  >
>;

// Compare-and-set: only changes the status if it is still `from`. Returns
// undefined when someone else changed it first, so the caller can answer 409.
export async function updateStatus(
  id: string,
  from: PropertyStatus,
  to: PropertyStatus,
  sideEffects: StatusSideEffects = {},
  executor: DbExecutor = db
): Promise<Property | undefined> {
  const [updated] = await executor
    .update(properties)
    .set({ ...sideEffects, status: to, updatedAt: new Date() })
    .where(and(eq(properties.id, id), eq(properties.status, from)))
    .returning();
  return updated;
}

// --- plans and expiry -----------------------------------------------------------

/** PUBLICADA (not expired) + RESERVADA of an agency: what counts against its quota. */
export async function countActive(
  agencyId: string,
  executor: DbExecutor = db
): Promise<number> {
  const [{ total }] = await executor
    .select({ total: count() })
    .from(properties)
    .where(and(eq(properties.agencyId, agencyId), usesQuota));
  return total;
}

/** The active listings themselves, most recently published first. */
export async function listActive(agencyId: string, executor: DbExecutor = db) {
  return executor
    .select({
      id: properties.id,
      title: properties.title,
      status: properties.status,
      neighborhood: properties.neighborhood,
      publishedAt: properties.publishedAt,
      expiresAt: properties.expiresAt,
    })
    .from(properties)
    .where(and(eq(properties.agencyId, agencyId), usesQuota))
    .orderBy(
      sql`${properties.publishedAt} DESC NULLS LAST`,
      asc(properties.id)
    );
}

/** The agency's PUBLICADA listings that expire within `days` (not yet expired). */
export async function listExpiringSoon(
  agencyId: string,
  days: number,
  executor: DbExecutor = db
) {
  return executor
    .select({
      id: properties.id,
      title: properties.title,
      expiresAt: properties.expiresAt,
    })
    .from(properties)
    .where(
      and(
        eq(properties.agencyId, agencyId),
        isLive,
        sql`${properties.expiresAt} <= now() + make_interval(days => ${days})`
      )
    )
    .orderBy(asc(properties.expiresAt));
}

/**
 * Pushes the expiry date, only if it is still the one the caller saw (a
 * compare-and-set on `expiresAt`): two clicks on "Renovar" renew once.
 */
export async function renew(
  id: string,
  currentExpiresAt: Date,
  newExpiresAt: Date,
  executor: DbExecutor = db
): Promise<Property | undefined> {
  const [updated] = await executor
    .update(properties)
    .set({ expiresAt: newExpiresAt, updatedAt: new Date() })
    .where(
      and(
        eq(properties.id, id),
        eq(properties.status, "PUBLICADA"),
        // Compared at millisecond precision: that is all a JS Date carries.
        sql`date_trunc('milliseconds', ${properties.expiresAt}) = ${currentExpiresAt.toISOString()}::timestamp`,
        sql`${properties.expiresAt} > now()`
      )
    )
    .returning();
  return updated;
}

/** PUBLICADA -> PAUSADA for several listings at once (plan downgrade). */
export async function pauseMany(
  ids: string[],
  reason: PauseReason,
  executor: DbExecutor = db
) {
  if (ids.length === 0) return [];
  return executor
    .update(properties)
    .set({
      status: "PAUSADA",
      pauseReason: reason,
      expiresAt: null,
      updatedAt: new Date(),
    })
    .where(and(inArray(properties.id, ids), eq(properties.status, "PUBLICADA")))
    .returning({
      id: properties.id,
      agencyId: properties.agencyId,
      title: properties.title,
    });
}

// A raw query hands `timestamp` columns over as "2026-12-14 10:00:00.123":
// they are stored in UTC (see src/db/index.ts), so read them as UTC.
function utcTimestamp(value: string | Date): Date {
  return value instanceof Date
    ? value
    : new Date(`${value.replace(" ", "T")}Z`);
}

export interface ExpiredListing {
  id: string;
  agencyId: string;
  title: string;
  expiredAt: Date;
}

/**
 * Pauses every PUBLICADA listing whose term is over (optionally of one agency)
 * and returns them with the date they expired on. Idempotent: a second run
 * finds nothing left to do. `SKIP LOCKED` lets two runs at the same time split
 * the work instead of waiting for (or repeating) each other.
 */
export async function expireOverdue(
  agencyId: string | undefined,
  executor: DbExecutor = db
): Promise<ExpiredListing[]> {
  const rows = await executor.execute<{
    id: string;
    agency_id: string;
    title: string;
    expired_at: string | Date;
  }>(sql`
    UPDATE ${properties} AS p
    SET status = 'PAUSADA', pause_reason = 'VENCIMIENTO', expires_at = NULL, updated_at = now()
    FROM (
      SELECT id, expires_at FROM ${properties}
      WHERE status = 'PUBLICADA' AND expires_at <= now()
        ${agencyId ? sql`AND agency_id = ${agencyId}` : sql``}
      FOR UPDATE SKIP LOCKED
    ) AS due
    WHERE p.id = due.id AND p.status = 'PUBLICADA'
    RETURNING p.id, p.agency_id, p.title, due.expires_at AS expired_at
  `);
  return Array.from(rows).map((row) => ({
    id: row.id,
    agencyId: row.agency_id,
    title: row.title,
    expiredAt: utcTimestamp(row.expired_at),
  }));
}

/**
 * Marks the listings that expire within `days` and were not warned for THIS
 * expiry date yet, and returns them: each one gets its notice exactly once,
 * however many times the job runs.
 */
export async function claimExpiryNotices(
  days: number,
  executor: DbExecutor = db
) {
  return executor
    .update(properties)
    .set({ expiryNoticeFor: sql`${properties.expiresAt}` })
    .where(
      and(
        isLive,
        sql`${properties.expiresAt} <= now() + make_interval(days => ${days})`,
        sql`${properties.expiryNoticeFor} IS DISTINCT FROM ${properties.expiresAt}`
      )
    )
    .returning({
      id: properties.id,
      agencyId: properties.agencyId,
      title: properties.title,
      expiresAt: properties.expiresAt,
    });
}

export async function countByAgencyAndStatuses(
  agencyId: string,
  statuses: PropertyStatus[],
  executor: DbExecutor = db
): Promise<number> {
  const [{ total }] = await executor
    .select({ total: count() })
    .from(properties)
    .where(
      and(
        eq(properties.agencyId, agencyId),
        inArray(properties.status, statuses)
      )
    );
  return total;
}

export async function deleteById(
  id: string,
  executor: DbExecutor = db
): Promise<void> {
  await executor.delete(properties).where(eq(properties.id, id));
}
