import { afterAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ConflictError, InsufficientCreditsError } from "@/lib/errors";
import { activities, creditMovements, featuredListings } from "@/models";
import * as creditService from "@/services/credit.service";
import * as featuredService from "@/services/featured.service";
import * as searchService from "@/services/property-search.service";
import { cleanUp } from "./helpers";
import {
  createFundedSeller,
  createPublished,
  expectBalanceMatchesMovements,
  getFeatured,
  listing,
  uniqueZone,
} from "./featured-helpers";

afterAll(cleanUp);

// Simultaneous requests: these are the cases where "read, check, write" code
// breaks and a single conditional UPDATE does not.

const balanceOf = async (agencyId: string) =>
  (await creditService.getBalance(agencyId)).balance;

describe("two simultaneous requests to feature", () => {
  it("with credits for ONE: one wins, the other gets 'not enough credits', the balance never goes negative", async () => {
    // 10 credits = exactly one pack of 100 impressions.
    const { agency } = await createFundedSeller(10);
    const a = await createPublished(agency.id);
    const b = await createPublished(agency.id);

    const results = await Promise.allSettled([
      featuredService.create(agency.id, a.id, 100),
      featuredService.create(agency.id, b.id, 100),
    ]);

    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r) => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((lost[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      InsufficientCreditsError
    );
    expect(await balanceOf(agency.id)).toBe(0);
    const spent = await db
      .select()
      .from(creditMovements)
      .where(eq(creditMovements.type, "CONSUMO"))
      .then((rows) => rows.filter((r) => r.agencyId === agency.id));
    expect(spent).toHaveLength(1);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("on the SAME property: one wins, the other gets a conflict, and only one is charged", async () => {
    const { agency } = await createFundedSeller(100);
    const property = await createPublished(agency.id);

    const results = await Promise.allSettled([
      featuredService.create(agency.id, property.id, 100),
      featuredService.create(agency.id, property.id, 100),
      featuredService.create(agency.id, property.id, 100),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((r) => r.status === "rejected")) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    }
    expect(await balanceOf(agency.id)).toBe(90);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("many at once against a balance that fits only some: never negative, ledger intact", async () => {
    const { agency } = await createFundedSeller(35); // fits 3 packs of 10
    const properties = await Promise.all(
      Array.from({ length: 8 }, () => createPublished(agency.id))
    );

    const results = await Promise.allSettled(
      properties.map((p) => featuredService.create(agency.id, p.id, 100))
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await balanceOf(agency.id)).toBe(5);
    await expectBalanceMatchesMovements(agency.id);
  });
});

describe("many simultaneous searches", () => {
  it("never consume more impressions than the ones left, and finalize exactly once", async () => {
    const { agency } = await createFundedSeller(10);
    const zone = uniqueZone();
    const property = await createPublished(agency.id, { neighborhood: zone });
    const featured = await featuredService.create(agency.id, property.id, 100);
    await db
      .update(featuredListings)
      .set({ remainingImpressions: 5 })
      .where(eq(featuredListings.id, featured.id));

    const results = await Promise.all(
      Array.from({ length: 30 }, () =>
        searchService.searchPublished({ neighborhood: zone }, listing)
      )
    );

    const timesShown = results.reduce((sum, r) => sum + r.featured.length, 0);
    expect(timesShown).toBe(5); // exactly the 5 that were left
    const row = await getFeatured(featured.id);
    expect(row.remainingImpressions).toBe(0);
    expect(row.status).toBe("FINALIZADO");
    const events = await db
      .select()
      .from(activities)
      .where(eq(activities.referenceId, featured.id));
    expect(events).toHaveLength(1);
  });

  it("while the seller cancels: every impression shown was consumed, none after the cancellation, and the refund matches", async () => {
    const { agency } = await createFundedSeller(10);
    const zone = uniqueZone();
    const property = await createPublished(agency.id, { neighborhood: zone });
    const featured = await featuredService.create(agency.id, property.id, 100);

    const [cancelled, ...searches] = await Promise.all([
      featuredService.changeStatus(agency.id, featured.id, "CANCELADO"),
      ...Array.from({ length: 40 }, () =>
        searchService.searchPublished({ neighborhood: zone }, listing)
      ),
    ]);

    const timesShown = searches.reduce((sum, r) => sum + r.featured.length, 0);
    const row = await getFeatured(featured.id);
    expect(row.status).toBe("CANCELADO");
    expect(timesShown + row.remainingImpressions).toBe(100);
    expect(cancelled.refundedCredits).toBe(
      Math.floor(row.remainingImpressions / 10)
    );
    expect(await balanceOf(agency.id)).toBe(cancelled.refundedCredits);
    await expectBalanceMatchesMovements(agency.id);
  });
});

describe("many simultaneous clicks", () => {
  it("are all counted", async () => {
    const { agency } = await createFundedSeller(10);
    const property = await createPublished(agency.id);
    const featured = await featuredService.create(agency.id, property.id, 100);

    await Promise.all(
      Array.from({ length: 50 }, () =>
        featuredService.registerClick(featured.id)
      )
    );

    expect((await getFeatured(featured.id)).clicks).toBe(50);
  });
});
