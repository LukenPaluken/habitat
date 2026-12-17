import { afterAll, describe, expect, it } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { errorResponse } from "@/controllers/http";
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/lib/errors";
import { changePlanSchema } from "@/lib/validations/plan";
import {
  activities,
  agencies,
  planChanges,
  properties,
  propertyStateHistory,
  type PlanCode,
} from "@/models";
import * as expirationService from "@/services/listing-expiration.service";
import * as planService from "@/services/plan.service";
import * as propertyService from "@/services/property.service";
import * as searchService from "@/services/property-search.service";
import { cleanUp, createProperty, createSeller, expectError } from "./helpers";

afterAll(cleanUp);

const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

async function sellerOn(plan: PlanCode) {
  const seller = await createSeller();
  await db
    .update(agencies)
    .set({ planCode: plan })
    .where(eq(agencies.id, seller.agency.id));
  return seller;
}

const publish = (agencyId: string, overrides = {}) =>
  createProperty(agencyId, { status: "PUBLICADA", ...overrides });

async function setExpiry(propertyId: string, date: Date) {
  await db
    .update(properties)
    .set({ expiresAt: date })
    .where(eq(properties.id, propertyId));
}

const reload = async (id: string) =>
  (await db.query.properties.findFirst({ where: eq(properties.id, id) }))!;

describe("plans and quota", () => {
  it("new agencies start on BASICO", async () => {
    const { agency } = await createSeller();
    const usage = await planService.getUsage(agency.id);
    expect(usage.plan.code).toBe("BASICO");
    expect(usage.quota).toBe(5);
  });

  it("the catalogue has the three plans, smallest first", async () => {
    const plans = await planService.listPlans();
    expect(
      plans.map((p) => [p.code, p.listingQuota, p.listingDurationDays])
    ).toEqual([
      ["BASICO", 5, 30],
      ["ESTANDAR", 20, 60],
      ["PREMIUM", 50, 90],
    ]);
  });

  it("refuses the 6th publication of a BASICO with 422 QUOTA_EXCEEDED, telling quota and usage", async () => {
    const { agency } = await sellerOn("BASICO");
    for (let i = 0; i < 5; i++) await publish(agency.id);
    const draft = await createProperty(agency.id);

    const error = await expectError(
      propertyService.changeStatus(agency.id, draft.id, "PUBLICADA"),
      BusinessRuleError
    );
    expect(error.code).toBe("QUOTA_EXCEEDED");
    expect(error.details).toMatchObject({ quota: 5, active: 5 });
    expect(errorResponse(error).status).toBe(422);
    expect(error.message).toContain("5");
  });

  it("RESERVADA keeps its slot; PAUSADA frees it", async () => {
    const { agency } = await sellerOn("BASICO");
    const listings = [];
    for (let i = 0; i < 5; i++) listings.push(await publish(agency.id));
    await propertyService.changeStatus(agency.id, listings[0].id, "RESERVADA");
    const draft = await createProperty(agency.id);

    await expectError(
      propertyService.changeStatus(agency.id, draft.id, "PUBLICADA"),
      BusinessRuleError
    );

    await propertyService.changeStatus(agency.id, listings[1].id, "PAUSADA");
    const published = await propertyService.changeStatus(
      agency.id,
      draft.id,
      "PUBLICADA"
    );
    expect(published.status).toBe("PUBLICADA");
  });

  it("only ONE of two simultaneous publications gets the last slot", async () => {
    const { agency } = await sellerOn("BASICO");
    for (let i = 0; i < 4; i++) await publish(agency.id);
    const a = await createProperty(agency.id);
    const b = await createProperty(agency.id);

    const results = await Promise.allSettled([
      propertyService.changeStatus(agency.id, a.id, "PUBLICADA"),
      propertyService.changeStatus(agency.id, b.id, "PUBLICADA"),
    ]);

    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toBeInstanceOf(BusinessRuleError);
    expect((await planService.getUsage(agency.id)).activeCount).toBe(5);
  });

  it("an agency above its quota (from the migration) keeps its listings but can't publish", async () => {
    const { agency } = await sellerOn("PREMIUM");
    for (let i = 0; i < 7; i++) await publish(agency.id);
    await db
      .update(agencies)
      .set({ planCode: "BASICO" })
      .where(eq(agencies.id, agency.id));
    const draft = await createProperty(agency.id);

    const usage = await planService.getUsage(agency.id);
    expect(usage.overQuota).toBe(true);
    expect(usage.activeCount).toBe(7);
    await expectError(
      propertyService.changeStatus(agency.id, draft.id, "PUBLICADA"),
      BusinessRuleError
    );
  });

  it("publishing sets expiresAt = now + the plan's duration", async () => {
    const { agency } = await sellerOn("ESTANDAR");
    const listing = await publish(agency.id);
    const days = (listing.expiresAt!.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(59.9);
    expect(days).toBeLessThanOrEqual(60);
  });
});

describe("expiry", () => {
  it("an expired listing leaves the public listing at once, before the job runs", async () => {
    const { agency } = await sellerOn("BASICO");
    const zone = `Zona-exp-${Date.now()}`;
    const listing = await publish(agency.id, { neighborhood: zone });
    await setExpiry(listing.id, new Date(Date.now() - 60_000));

    const page = await searchService.searchPublished(
      { neighborhood: zone },
      { page: 1, limit: 10, sort: "date_desc" }
    );
    expect(page.items).toHaveLength(0);
    expect((await reload(listing.id)).status).toBe("PUBLICADA");
  });

  it("the public listing never exposes expiresAt nor pauseReason", async () => {
    const { agency } = await sellerOn("BASICO");
    const zone = `Zona-pub-${Date.now()}`;
    await publish(agency.id, { neighborhood: zone });
    const [item] = (
      await searchService.searchPublished(
        { neighborhood: zone },
        { page: 1, limit: 10, sort: "date_desc" }
      )
    ).items;
    expect(item).not.toHaveProperty("expiresAt");
    expect(item).not.toHaveProperty("pauseReason");
  });

  it("the job pauses it (VENCIMIENTO, actor SISTEMA), notifies once and is idempotent", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, new Date(Date.now() - 60_000));

    await expirationService.runCycle();
    await expirationService.runCycle();

    const after = await reload(listing.id);
    expect(after.status).toBe("PAUSADA");
    expect(after.pauseReason).toBe("VENCIMIENTO");
    expect(after.expiresAt).toBeNull();

    const history = await db
      .select()
      .from(propertyStateHistory)
      .where(eq(propertyStateHistory.propertyId, listing.id));
    const pauses = history.filter((h) => h.newState === "PAUSADA");
    expect(pauses).toHaveLength(1);
    expect(pauses[0]).toMatchObject({
      actor: "SISTEMA",
      reason: "VENCIMIENTO",
    });

    const events = await db
      .select()
      .from(activities)
      .where(
        and(
          eq(activities.propertyId, listing.id),
          eq(activities.type, "listing_expired")
        )
      );
    expect(events).toHaveLength(1);
    expect(events[0].isRead).toBe(false);
  });

  it("sends 'expires in 7 days' once per expiry date, however many times it runs", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, inDays(3));

    await expirationService.sendExpiryNotices();
    await expirationService.sendExpiryNotices();
    await Promise.all([
      expirationService.sendExpiryNotices(),
      expirationService.sendExpiryNotices(),
    ]);

    const notices = await db
      .select()
      .from(activities)
      .where(
        and(
          eq(activities.propertyId, listing.id),
          eq(activities.type, "listing_expiring")
        )
      );
    expect(notices).toHaveLength(1);
  });

  it("two job runs at the same time pause each listing once", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, new Date(Date.now() - 1000));

    await Promise.all([
      expirationService.expireOverdue(),
      expirationService.expireOverdue(),
    ]);

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(propertyStateHistory)
      .where(
        and(
          eq(propertyStateHistory.propertyId, listing.id),
          eq(propertyStateHistory.newState, "PAUSADA")
        )
      );
    expect(total).toBe(1);
  });

  it("an expired listing is republished (quota rules) with a fresh date", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, new Date(Date.now() - 1000));
    await expirationService.expireOverdue();

    const again = await propertyService.changeStatus(
      agency.id,
      listing.id,
      "PUBLICADA"
    );
    expect(again.status).toBe("PUBLICADA");
    expect(again.pauseReason).toBeNull();
    expect(again.expiresAt!.getTime()).toBeGreaterThan(inDays(29).getTime());
  });

  it("an expired listing that the job hasn't paused yet can be republished directly", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, new Date(Date.now() - 1000));

    const again = await propertyService.changeStatus(
      agency.id,
      listing.id,
      "PUBLICADA"
    );
    expect(again.status).toBe("PUBLICADA");
    expect(again.daysToExpire).toBe(30);
  });

  it("visits can't be requested on an expired listing", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, new Date(Date.now() - 1000));
    const { request } = await import("@/services/visit.service");

    await expectError(
      request(listing.id, {
        requesterName: "Ana",
        requesterPhone: "011-4444-4444",
        proposedDate: inDays(2),
      }),
      ConflictError
    );
  });
});

describe('the "Por vencer" filter', () => {
  it("shows only live listings expiring within 7 days, not the ones already expired", async () => {
    const { agency } = await sellerOn("ESTANDAR");
    const soon = await publish(agency.id);
    const later = await publish(agency.id);
    const expired = await publish(agency.id);
    await setExpiry(soon.id, inDays(3));
    await setExpiry(later.id, inDays(20));
    await setExpiry(expired.id, inDays(-1));

    const page = await propertyService.listOwn(
      agency.id,
      { expiring: true },
      { page: 1, limit: 10, sort: "date_desc" }
    );
    expect(page.items.map((p) => p.id)).toEqual([soon.id]);
  });
});

describe("renewal", () => {
  it("is refused (422 RENEWAL_OUT_OF_WINDOW) with more than 7 days left", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);

    const error = await expectError(
      propertyService.renew(agency.id, listing.id),
      BusinessRuleError
    );
    expect(error.code).toBe("RENEWAL_OUT_OF_WINDOW");
    expect(errorResponse(error).status).toBe(422);
  });

  it("adds the plan's duration to the CURRENT date (no day is lost)", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    const current = inDays(5);
    current.setMilliseconds(0);
    await setExpiry(listing.id, current);

    const renewed = await propertyService.renew(agency.id, listing.id);
    expect(renewed.expiresAt!.getTime()).toBe(current.getTime() + 30 * DAY);
  });

  it("two clicks at the same time renew once", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, inDays(2));

    const results = await Promise.allSettled([
      propertyService.renew(agency.id, listing.id),
      propertyService.renew(agency.id, listing.id),
    ]);
    const after = await reload(listing.id);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(Math.round((after.expiresAt!.getTime() - Date.now()) / DAY)).toBe(
      32
    );
  });

  it("an expired listing can't be renewed: it has to be republished", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);
    await setExpiry(listing.id, new Date(Date.now() - 1000));

    const error = await expectError(
      propertyService.renew(agency.id, listing.id),
      BusinessRuleError
    );
    expect(error.code).toBe("LISTING_EXPIRED");
  });

  it("someone else's listing: 403", async () => {
    const owner = await sellerOn("BASICO");
    const other = await sellerOn("BASICO");
    const listing = await publish(owner.agency.id);
    await expectError(
      propertyService.renew(other.agency.id, listing.id),
      ForbiddenError
    );
  });
});

describe("plan changes", () => {
  it("an upgrade applies at once and keeps every expiry date", async () => {
    const { agency } = await sellerOn("BASICO");
    const listing = await publish(agency.id);

    const { planChange, usage } = await planService.changePlan(agency.id, {
      plan: "PREMIUM",
    });
    expect(planChange.direction).toBe("UPGRADE");
    expect(planChange.pausedCount).toBe(0);
    expect(usage.quota).toBe(50);
    expect((await reload(listing.id)).expiresAt).toEqual(listing.expiresAt);
  });

  it("a downgrade that doesn't fit keeps the most recent ones by default and pauses the rest atomically", async () => {
    const { agency } = await sellerOn("ESTANDAR");
    const listings = [];
    for (let i = 0; i < 8; i++) {
      const listing = await publish(agency.id);
      await db
        .update(properties)
        .set({ publishedAt: new Date(Date.now() - (8 - i) * DAY) })
        .where(eq(properties.id, listing.id));
      listings.push(listing);
    }

    const preview = await planService.previewChange(agency.id, "BASICO");
    expect(preview.needsSelection).toBe(true);
    expect(preview.pauseCount).toBe(3);

    const { planChange } = await planService.changePlan(agency.id, {
      plan: "BASICO",
    });
    expect(planChange.pausedCount).toBe(3);
    const pausedIds = planChange.pausedProperties.map((p) => p.id).sort();
    expect(pausedIds).toEqual(
      listings
        .slice(0, 3)
        .map((l) => l.id)
        .sort()
    );

    for (const id of pausedIds) {
      const p = await reload(id);
      expect(p.status).toBe("PAUSADA");
      expect(p.pauseReason).toBe("CAMBIO_DE_PLAN");
    }
    const usage = await planService.getUsage(agency.id);
    expect(usage.activeCount).toBe(5);

    const event = await db.query.activities.findFirst({
      where: and(
        eq(activities.agencyId, agency.id),
        eq(activities.type, "plan_change_paused")
      ),
    });
    expect(event?.content).toContain("3 avisos");
  });

  it("the seller can choose which listings to keep", async () => {
    const { agency } = await sellerOn("ESTANDAR");
    const listings = [];
    for (let i = 0; i < 7; i++) listings.push(await publish(agency.id));
    const keep = listings.slice(0, 5).map((l) => l.id);

    const { planChange } = await planService.changePlan(agency.id, {
      plan: "BASICO",
      keepPropertyIds: keep,
    });
    expect(planChange.pausedProperties.map((p) => p.id).sort()).toEqual(
      listings
        .slice(5)
        .map((l) => l.id)
        .sort()
    );
  });

  it("rejects a keep list that exceeds the quota, includes a non-PUBLICADA, or someone else's", async () => {
    const { agency } = await sellerOn("ESTANDAR");
    const listings = [];
    for (let i = 0; i < 7; i++) listings.push(await publish(agency.id));
    const draft = await createProperty(agency.id);
    const stranger = await sellerOn("BASICO");
    const foreign = await publish(stranger.agency.id);

    const tooMany = await expectError(
      planService.changePlan(agency.id, {
        plan: "BASICO",
        keepPropertyIds: listings.slice(0, 6).map((l) => l.id),
      }),
      BusinessRuleError
    );
    expect(tooMany.code).toBe("KEEP_LIST_INVALID");

    const notPublished = await expectError(
      planService.changePlan(agency.id, {
        plan: "BASICO",
        keepPropertyIds: [draft.id],
      }),
      BusinessRuleError
    );
    expect(notPublished.code).toBe("KEEP_LIST_INVALID");

    await expectError(
      planService.changePlan(agency.id, {
        plan: "BASICO",
        keepPropertyIds: [foreign.id],
      }),
      ForbiddenError
    );

    await expectError(
      planService.changePlan(agency.id, {
        plan: "BASICO",
        keepPropertyIds: [crypto.randomUUID()],
      }),
      NotFoundError
    );

    // Nothing of the failed attempts stayed.
    const usage = await planService.getUsage(agency.id);
    expect(usage.plan.code).toBe("ESTANDAR");
    expect(usage.activeCount).toBe(7);
  });

  it("rejects a downgrade when the RESERVADA alone exceed the new quota", async () => {
    const { agency } = await sellerOn("ESTANDAR");
    for (let i = 0; i < 6; i++) {
      const listing = await publish(agency.id);
      await propertyService.changeStatus(agency.id, listing.id, "RESERVADA");
    }

    const preview = await planService.previewChange(agency.id, "BASICO");
    expect(preview.allowed).toBe(false);
    expect(preview.blocker?.code).toBe("DOWNGRADE_RESERVED_EXCEED_QUOTA");

    const error = await expectError(
      planService.changePlan(agency.id, { plan: "BASICO" }),
      BusinessRuleError
    );
    expect(error.code).toBe("DOWNGRADE_RESERVED_EXCEED_QUOTA");
  });

  it("allows only one downgrade every 30 days (upgrades are free)", async () => {
    const { agency } = await sellerOn("PREMIUM");
    await planService.changePlan(agency.id, { plan: "ESTANDAR" });
    const error = await expectError(
      planService.changePlan(agency.id, { plan: "BASICO" }),
      BusinessRuleError
    );
    expect(error.code).toBe("DOWNGRADE_TOO_SOON");

    await planService.changePlan(agency.id, { plan: "PREMIUM" });

    // 31 days later it's allowed again.
    await db
      .update(planChanges)
      .set({ createdAt: new Date(Date.now() - 31 * DAY) })
      .where(eq(planChanges.agencyId, agency.id));
    const { planChange } = await planService.changePlan(agency.id, {
      plan: "BASICO",
    });
    expect(planChange.direction).toBe("DOWNGRADE");
  });

  it("refuses changing to the same plan", async () => {
    const { agency } = await sellerOn("BASICO");
    const error = await expectError(
      planService.changePlan(agency.id, { plan: "BASICO" }),
      BusinessRuleError
    );
    expect(error.code).toBe("PLAN_UNCHANGED");
  });

  it("a downgrade and a publication at the same time never leave the agency above its new quota", async () => {
    const { agency } = await sellerOn("ESTANDAR");
    for (let i = 0; i < 5; i++) await publish(agency.id);
    const draft = await createProperty(agency.id);

    const results = await Promise.allSettled([
      planService.changePlan(agency.id, { plan: "BASICO" }),
      propertyService.changeStatus(agency.id, draft.id, "PUBLICADA"),
    ]);

    // The one that waited for the lock fails because of the QUOTA (422),
    // never because it lost sight of the agency (the JOIN + FOR UPDATE bug).
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toBeInstanceOf(BusinessRuleError);
      }
    }
    const usage = await planService.getUsage(agency.id);
    expect(usage.activeCount).toBeLessThanOrEqual(usage.quota);
  });

  it("the client can't set quota or price: unknown keys are a 400", () => {
    const parsed = changePlanSchema.safeParse({
      plan: "PREMIUM",
      listingQuota: 999,
    });
    expect(parsed.success).toBe(false);
    expect(changePlanSchema.safeParse({ plan: "ORO" }).success).toBe(false);
  });

  it("keeps a history of changes, newest first, with what each one paused", async () => {
    const { agency } = await sellerOn("BASICO");
    await planService.changePlan(agency.id, { plan: "ESTANDAR" });
    await planService.changePlan(agency.id, { plan: "PREMIUM" });

    const history = await planService.listChanges(agency.id, {
      page: 1,
      limit: 10,
    });
    expect(history.total).toBe(2);
    expect(history.items[0].newPlan.code).toBe("PREMIUM");
    expect(history.items[1].previousPlan.code).toBe("BASICO");
  });

  it("reads one change of the history: 404 if it doesn't exist, 403 if it is another agency's", async () => {
    const { agency } = await sellerOn("BASICO");
    const { planChange } = await planService.changePlan(agency.id, {
      plan: "ESTANDAR",
    });

    const one = await planService.getChange(agency.id, planChange.id);
    expect(one.newPlan.code).toBe("ESTANDAR");

    const other = await createSeller();
    await expectError(
      planService.getChange(other.agency.id, planChange.id),
      ForbiddenError
    );
    await expectError(
      planService.getChange(agency.id, "00000000-0000-4000-8000-000000000000"),
      NotFoundError
    );
  });
});
