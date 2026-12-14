import { afterAll, describe, expect, it } from "bun:test";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  ConflictError,
  ForbiddenError,
  InsufficientCreditsError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { costOf, refundOf } from "@/lib/featured-config";
import { FEATURED_TRANSITIONS } from "@/lib/featured-lifecycle";
import { activities, creditMovements, featuredListings } from "@/models";
import * as creditService from "@/services/credit.service";
import * as featuredService from "@/services/featured.service";
import * as propertyService from "@/services/property.service";
import { cleanUp, createSeller, expectError } from "./helpers";
import {
  createFundedSeller,
  createPublished,
  expectBalanceMatchesMovements,
  getFeatured,
  setRemaining,
  unreadCount,
} from "./featured-helpers";

afterAll(cleanUp);

const balanceOf = async (agencyId: string) =>
  (await creditService.getBalance(agencyId)).balance;

describe("what featuring costs", () => {
  it("is 1 credit every 10 impressions, and the refund rounds down", () => {
    expect([100, 250, 500].map(costOf)).toEqual([10, 25, 50]);
    expect([100, 99, 10, 9, 0].map(refundOf)).toEqual([10, 9, 1, 0, 0]);
  });

  it("has a lifecycle where FINALIZADO and CANCELADO are final", () => {
    expect(FEATURED_TRANSITIONS.FINALIZADO).toEqual([]);
    expect(FEATURED_TRANSITIONS.CANCELADO).toEqual([]);
    expect(FEATURED_TRANSITIONS.SUSPENDIDO).not.toContain("FINALIZADO");
  });
});

describe("featuring a property", () => {
  it("charges the credits, logs a CONSUMO and creates an ACTIVO listing", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);

    const featured = await featuredService.create(agency.id, property.id, 250);

    expect(featured.status).toBe("ACTIVO");
    expect(featured.purchasedImpressions).toBe(250);
    expect(featured.remainingImpressions).toBe(250);
    expect(featured.chargedCredits).toBe(25);
    expect(featured.clicks).toBe(0);
    expect(await balanceOf(agency.id)).toBe(25);

    const [movement] = await db
      .select()
      .from(creditMovements)
      .where(eq(creditMovements.featuredId, featured.id));
    expect(movement.type).toBe("CONSUMO");
    expect(movement.amount).toBe(-25);
    expect(movement.resultingBalance).toBe(25);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("only accepts 100, 250 or 500 impressions", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);

    await expectError(
      featuredService.create(agency.id, property.id, 120),
      ValidationError
    );
    expect(await balanceOf(agency.id)).toBe(50);
  });

  it("with not enough credits fails with nothing applied (no listing, no charge, no movement)", async () => {
    const { agency } = await createFundedSeller(9);
    const property = await createPublished(agency.id);

    await expectError(
      featuredService.create(agency.id, property.id, 100),
      InsufficientCreditsError
    );

    expect(await balanceOf(agency.id)).toBe(9);
    const listings = await db
      .select()
      .from(featuredListings)
      .where(eq(featuredListings.propertyId, property.id));
    expect(listings).toHaveLength(0);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("works with exactly the credits it costs", async () => {
    const { agency } = await createFundedSeller(10);
    const property = await createPublished(agency.id);

    await featuredService.create(agency.id, property.id, 100);

    expect(await balanceOf(agency.id)).toBe(0);
  });

  it("only features a PUBLICADA property of the seller's own agency", async () => {
    const owner = await createFundedSeller(50);
    const stranger = await createFundedSeller(50);
    const draft = await createPublished(owner.agency.id, {
      status: "BORRADOR",
    });
    const published = await createPublished(owner.agency.id);

    await expectError(
      featuredService.create(owner.agency.id, draft.id, 100),
      ConflictError
    );
    await expectError(
      featuredService.create(stranger.agency.id, published.id, 100),
      ForbiddenError
    );
    await expectError(
      featuredService.create(
        owner.agency.id,
        "00000000-0000-4000-8000-000000000000",
        100
      ),
      NotFoundError
    );
    expect(await balanceOf(owner.agency.id)).toBe(50);
  });

  it("allows ONE open listing per property", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);
    await featuredService.create(agency.id, property.id, 100);

    await expectError(
      featuredService.create(agency.id, property.id, 100),
      ConflictError
    );
    expect(await balanceOf(agency.id)).toBe(40);
  });

  it("can be featured again once the previous listing is over", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);
    const first = await featuredService.create(agency.id, property.id, 100);
    await featuredService.changeStatus(agency.id, first.id, "CANCELADO");

    const second = await featuredService.create(agency.id, property.id, 100);

    expect(second.id).not.toBe(first.id);
    expect(second.status).toBe("ACTIVO");
  });
});

describe("cancelling a featured listing as the seller", () => {
  it("refunds 1 credit per 10 UNUSED impressions and logs a REINTEGRO", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);
    const featured = await featuredService.create(agency.id, property.id, 100);
    await setRemaining(featured.id, 64); // 36 were consumed

    const result = await featuredService.changeStatus(
      agency.id,
      featured.id,
      "CANCELADO"
    );

    expect(result.status).toBe("CANCELADO");
    expect(result.refundedCredits).toBe(6);
    expect(await balanceOf(agency.id)).toBe(40 + 6);
    const [last] = await db
      .select()
      .from(creditMovements)
      .where(eq(creditMovements.featuredId, featured.id))
      .orderBy(desc(creditMovements.createdAt));
    expect(last.type).toBe("REINTEGRO");
    expect(last.amount).toBe(6);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("cancels without a movement when less than 10 impressions are left", async () => {
    const { agency } = await createFundedSeller(10);
    const property = await createPublished(agency.id);
    const featured = await featuredService.create(agency.id, property.id, 100);
    await setRemaining(featured.id, 9);

    const result = await featuredService.changeStatus(
      agency.id,
      featured.id,
      "CANCELADO"
    );

    expect(result.refundedCredits).toBe(0);
    expect(await balanceOf(agency.id)).toBe(0);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("cannot cancel twice, cancel a finished one, or move it to anything else (400)", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);
    const featured = await featuredService.create(agency.id, property.id, 100);

    await expectError(
      featuredService.changeStatus(agency.id, featured.id, "FINALIZADO"),
      ValidationError
    );
    await expectError(
      featuredService.changeStatus(agency.id, featured.id, "SUSPENDIDO"),
      ValidationError
    );

    await featuredService.changeStatus(agency.id, featured.id, "CANCELADO");
    await expectError(
      featuredService.changeStatus(agency.id, featured.id, "CANCELADO"),
      ValidationError
    );
    // The refund was given once.
    expect(await balanceOf(agency.id)).toBe(50);
  });

  it("can only be done by the owner agency", async () => {
    const owner = await createFundedSeller(50);
    const stranger = await createSeller();
    const property = await createPublished(owner.agency.id);
    const featured = await featuredService.create(
      owner.agency.id,
      property.id,
      100
    );

    await expectError(
      featuredService.changeStatus(
        stranger.agency.id,
        featured.id,
        "CANCELADO"
      ),
      ForbiddenError
    );
    await expectError(
      featuredService.changeStatus(
        owner.agency.id,
        "00000000-0000-4000-8000-000000000000",
        "CANCELADO"
      ),
      NotFoundError
    );
  });
});

describe("the property lifecycle moves its featured listing", () => {
  it("suspends it when the property is paused (keeping its impressions) and reactivates it when republished", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);
    const featured = await featuredService.create(agency.id, property.id, 100);
    await setRemaining(featured.id, 80);

    await propertyService.changeStatus(agency.id, property.id, "PAUSADA");
    const paused = await getFeatured(featured.id);
    expect(paused.status).toBe("SUSPENDIDO");
    expect(paused.remainingImpressions).toBe(80);

    await propertyService.changeStatus(agency.id, property.id, "PUBLICADA");
    const republished = await getFeatured(featured.id);
    expect(republished.status).toBe("ACTIVO");
    expect(republished.remainingImpressions).toBe(80);
  });

  it("cancels it, refunds it and notifies the seller when the property stops being available", async () => {
    const closing = [
      { operationType: "Venta", steps: ["RESERVADA"] },
      { operationType: "Alquiler", steps: ["RESERVADA", "ALQUILADA"] },
      { operationType: "Venta", steps: ["CANCELADA"] },
    ] as const;

    for (const { operationType, steps } of closing) {
      const { agency } = await createFundedSeller(50);
      const property = await createPublished(agency.id, { operationType });
      const featured = await featuredService.create(
        agency.id,
        property.id,
        100
      );
      await setRemaining(featured.id, 70);
      const unreadBefore = await unreadCount(agency.id);

      await propertyService.changeStatus(agency.id, property.id, steps[0]);

      const row = await getFeatured(featured.id);
      expect(row.status).toBe("CANCELADO");
      expect(await balanceOf(agency.id)).toBe(40 + 7);
      // One notification for the property change and one for the featured one.
      expect(await unreadCount(agency.id)).toBe(unreadBefore + 2);
      const [event] = await db
        .select()
        .from(activities)
        .where(eq(activities.referenceId, featured.id));
      expect(event.type).toBe("featured_cancelled");
      expect(event.content).toContain("7 créditos");
      await expectBalanceMatchesMovements(agency.id);
    }
  });

  it("cancels a SUSPENDIDO listing when the paused property is cancelled", async () => {
    const { agency } = await createFundedSeller(50);
    const property = await createPublished(agency.id);
    const featured = await featuredService.create(agency.id, property.id, 100);
    await propertyService.changeStatus(agency.id, property.id, "PAUSADA");

    await propertyService.changeStatus(agency.id, property.id, "CANCELADA");

    expect((await getFeatured(featured.id)).status).toBe("CANCELADO");
    expect(await balanceOf(agency.id)).toBe(50);
  });

  it("does nothing to a property without featured listing", async () => {
    const { agency } = await createFundedSeller(10);
    const property = await createPublished(agency.id);

    await propertyService.changeStatus(agency.id, property.id, "PAUSADA");
    await propertyService.changeStatus(agency.id, property.id, "PUBLICADA");

    expect(await balanceOf(agency.id)).toBe(10);
  });
});

describe("what the seller sees", () => {
  it("lists the listings filtered by status, newest first", async () => {
    const { agency } = await createFundedSeller(100);
    const a = await createPublished(agency.id);
    const b = await createPublished(agency.id);
    const first = await featuredService.create(agency.id, a.id, 100);
    await featuredService.create(agency.id, b.id, 100);
    await featuredService.changeStatus(agency.id, first.id, "CANCELADO");

    const all = await featuredService.listOwn(
      agency.id,
      {},
      { page: 1, limit: 10 }
    );
    expect(all.total).toBe(2);
    expect(all.items[0].property.id).toBe(b.id);

    const cancelled = await featuredService.listOwn(
      agency.id,
      { status: "CANCELADO" },
      { page: 1, limit: 10 }
    );
    expect(cancelled.total).toBe(1);
    expect(cancelled.items[0].id).toBe(first.id);
  });

  it("shows on 'Mis propiedades' whether each property has an open listing and how many impressions are left", async () => {
    const { agency } = await createFundedSeller(50);
    const featuredProperty = await createPublished(agency.id);
    const plainProperty = await createPublished(agency.id);
    const featured = await featuredService.create(
      agency.id,
      featuredProperty.id,
      100
    );
    await setRemaining(featured.id, 77);

    const { items } = await propertyService.listOwn(
      agency.id,
      {},
      { page: 1, limit: 10, sort: "date_desc" }
    );

    const withFeatured = items.find((i) => i.id === featuredProperty.id);
    const without = items.find((i) => i.id === plainProperty.id);
    expect(withFeatured?.featured).toEqual({
      id: featured.id,
      status: "ACTIVO",
      remainingImpressions: 77,
    });
    expect(without?.featured).toBeNull();
  });
});
