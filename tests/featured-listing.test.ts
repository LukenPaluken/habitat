import { afterAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { NotFoundError } from "@/lib/errors";
import { activities, featuredListings } from "@/models";
import * as featuredService from "@/services/featured.service";
import * as propertyService from "@/services/property.service";
import * as searchService from "@/services/property-search.service";
import { cleanUp, expectError } from "./helpers";
import {
  createFundedSeller,
  createPublished,
  getFeatured,
  listing,
  setRemaining,
  uniqueZone,
} from "./featured-helpers";

afterAll(cleanUp);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A seller with enough credits and a helper that publishes a property in a zone
// and features it with a given number of impressions LEFT.
async function setup() {
  const seller = await createFundedSeller(1000);
  const zone = uniqueZone();
  const feature = async (
    overrides: Parameters<typeof createPublished>[1] = {},
    remaining = 100
  ) => {
    const property = await createPublished(seller.agency.id, {
      neighborhood: zone,
      ...overrides,
    });
    const featured = await featuredService.create(
      seller.agency.id,
      property.id,
      100
    );
    if (remaining !== 100) await setRemaining(featured.id, remaining);
    return { property, featured };
  };
  const search = (
    filters: Parameters<typeof searchService.searchPublished>[0] = {}
  ) =>
    searchService.searchPublished({ neighborhood: zone, ...filters }, listing);
  return { seller, zone, feature, search };
}

describe("the featured block of the listing", () => {
  it("shows at most 2 listings, the ones with MORE impressions left first", async () => {
    const { feature, search } = await setup();
    const low = await feature({}, 40);
    const high = await feature({}, 90);
    const mid = await feature({}, 60);

    const { featured } = await search();

    expect(featured.map((f) => f.id)).toEqual([
      high.property.id,
      mid.property.id,
    ]);
    expect(featured.map((f) => f.id)).not.toContain(low.property.id);
  });

  it("breaks a tie with the oldest listing", async () => {
    const { feature, search } = await setup();
    const oldest = await feature({}, 50);
    await sleep(15);
    const newer = await feature({}, 50);
    await sleep(15);
    const newest = await feature({}, 50);

    const { featured } = await search();

    expect(featured.map((f) => f.id)).toEqual([
      oldest.property.id,
      newer.property.id,
    ]);
    expect(featured.map((f) => f.id)).not.toContain(newest.property.id);
  });

  it("each property shown consumes exactly ONE impression", async () => {
    const { feature, search } = await setup();
    const a = await feature({}, 90);
    const b = await feature({}, 60);

    await search();
    await search();

    expect((await getFeatured(a.featured.id)).remainingImpressions).toBe(88);
    expect((await getFeatured(b.featured.id)).remainingImpressions).toBe(58);
  });

  it("only looks at operation, type and zone: price, rooms and text do not remove it", async () => {
    const { feature, search } = await setup();
    const expensive = await feature({ price: "900000", rooms: 6 });

    const { featured, items } = await search({
      currency: "USD",
      minPrice: 1,
      maxPrice: 1000,
      minRooms: 2,
      tags: ["pileta"],
      text: "nada que ver",
    });

    // The normal results honour every filter (none matches)...
    expect(items).toHaveLength(0);
    // ...but the block only honours operation, type and zone.
    expect(featured.map((f) => f.id)).toEqual([expensive.property.id]);
  });

  it("respects the operation, the type and the zone chosen by the visitor", async () => {
    const { feature, search } = await setup();
    const rental = await feature({ operationType: "Alquiler" });
    const house = await feature({
      propertyType: "Casa",
      operationType: "Venta",
    });

    const rentals = await search({ operationType: "Alquiler" });
    expect(rentals.featured.map((f) => f.id)).toEqual([rental.property.id]);

    const houses = await search({ propertyType: "Casa" });
    expect(houses.featured.map((f) => f.id)).toEqual([house.property.id]);

    const lands = await search({ propertyType: "Terreno" });
    expect(lands.featured).toEqual([]);

    // The zone is compared like the listing does: contains, case-insensitive.
    const byPartOfZone = await searchService.searchPublished(
      { neighborhood: house.property.neighborhood.slice(1, -1).toUpperCase() },
      listing
    );
    expect(byPartOfZone.featured.map((f) => f.id)).toContain(house.property.id);
  });

  it("does not show suspended, finished, cancelled or unpublished ones", async () => {
    const { seller, feature, search } = await setup();
    const paused = await feature({}, 80);
    const finished = await feature({}, 70);
    await db
      .update(featuredListings)
      .set({ status: "FINALIZADO", remainingImpressions: 0 })
      .where(eq(featuredListings.id, finished.featured.id));
    const cancelled = await feature({}, 60);
    await featuredService.changeStatus(
      seller.agency.id,
      cancelled.featured.id,
      "CANCELADO"
    );
    await propertyService.changeStatus(
      seller.agency.id,
      paused.property.id,
      "PAUSADA"
    );

    const { featured } = await search();

    expect(featured).toEqual([]);
  });

  it("is on every page and does not change the results, the total or the pagination", async () => {
    const { seller, feature } = await setup();
    const zone = (await feature({}, 90)).property.neighborhood;
    for (let i = 0; i < 4; i++) {
      await createPublished(seller.agency.id, { neighborhood: zone });
    }

    const page = (n: number) =>
      searchService.searchPublished(
        { neighborhood: zone },
        { page: n, limit: 2, sort: "date_desc" }
      );
    const [p1, p2, p3] = [await page(1), await page(2), await page(3)];

    for (const p of [p1, p2, p3]) expect(p.featured).toHaveLength(1);
    expect(p1.total).toBe(5);
    expect(p2.total).toBe(5);
    expect([p1, p2, p3].map((p) => p.items.length)).toEqual([2, 2, 1]);
    // The featured property may also appear among the normal results.
    const ids = [p1, p2, p3].flatMap((p) => p.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(5);
  });

  it("shows nothing internal of the listing", async () => {
    const { feature, search } = await setup();
    await feature({}, 90);

    const [item] = (await search()).featured;

    expect(typeof item.featuredId).toBe("string");
    expect(typeof item.agency.fantasyName).toBe("string");
    for (const secret of [
      "chargedCredits",
      "remainingImpressions",
      "purchasedImpressions",
      "clicks",
      "creditBalance",
    ]) {
      expect(Object.keys(item)).not.toContain(secret);
    }
    expect(Object.keys(item.agency)).not.toContain("creditBalance");
  });

  it("builds an empty block when nothing matches", async () => {
    const { search } = await setup();
    expect((await search()).featured).toEqual([]);
  });
});

describe("finishing by consumption", () => {
  it("finalizes the listing on its last impression and notifies the seller with the clicks", async () => {
    const { feature, search } = await setup();
    const { featured, property } = await feature({}, 2);
    await featuredService.registerClick(featured.id);
    await featuredService.registerClick(featured.id);

    expect((await search()).featured).toHaveLength(1); // 2 -> 1
    expect((await getFeatured(featured.id)).status).toBe("ACTIVO");
    expect((await search()).featured).toHaveLength(1); // 1 -> 0

    const row = await getFeatured(featured.id);
    expect(row.status).toBe("FINALIZADO");
    expect(row.remainingImpressions).toBe(0);
    expect((await search()).featured).toEqual([]);

    const events = await db
      .select()
      .from(activities)
      .where(eq(activities.referenceId, featured.id));
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("featured_finished");
    expect(events[0].propertyId).toBe(property.id);
    expect(events[0].content).toContain("2 clics");
    expect(events[0].isRead).toBe(false);
  });
});

describe("clicks", () => {
  it("adds one click per opening, and a missing listing is a 404", async () => {
    const { feature } = await setup();
    const { featured } = await feature();

    await featuredService.registerClick(featured.id);
    await featuredService.registerClick(featured.id);

    expect((await getFeatured(featured.id)).clicks).toBe(2);
    await expectError(
      featuredService.registerClick("00000000-0000-4000-8000-000000000000"),
      NotFoundError
    );
  });
});
