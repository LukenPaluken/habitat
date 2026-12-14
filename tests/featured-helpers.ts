import { eq } from "drizzle-orm";
import { expect } from "bun:test";
import { db } from "@/db";
import { featuredListings, type PropertyStatus } from "@/models";
import * as agencyRepository from "@/repositories/agency.repository";
import * as creditMovementRepository from "@/repositories/credit-movement.repository";
import * as activityRepository from "@/repositories/activity.repository";
import * as creditService from "@/services/credit.service";
import { createProperty, createSeller, unique } from "./helpers";

// Helpers of the featured listings tests (kept apart from helpers.ts).

/** The invariant of the ledger: the balance is ALWAYS the sum of the movements. */
export async function expectBalanceMatchesMovements(agencyId: string) {
  const balance = await agencyRepository.getCreditBalance(agencyId);
  const sum = await creditMovementRepository.sumByAgency(agencyId);
  expect(balance).toBe(sum);
}

/** Gives an exact number of credits (the public top-up only sells packs). */
export async function giveCredits(agencyId: string, credits: number) {
  await creditService.applyCreditChange(
    db,
    agencyId,
    credits,
    "CARGA",
    `Test: ${credits} credits`
  );
}

export async function createFundedSeller(credits: number) {
  const seller = await createSeller();
  if (credits > 0) await giveCredits(seller.agency.id, credits);
  return seller;
}

export const createPublished = (
  agencyId: string,
  overrides: Parameters<typeof createProperty>[1] = {}
) => createProperty(agencyId, { status: "PUBLICADA", ...overrides });

/** A zone name nobody else uses: the featured block is filtered by zone. */
export const uniqueZone = () => unique("zona");

export async function getFeatured(id: string) {
  const [row] = await db
    .select()
    .from(featuredListings)
    .where(eq(featuredListings.id, id));
  return row;
}

export async function setRemaining(id: string, remaining: number) {
  await db
    .update(featuredListings)
    .set({ remainingImpressions: remaining })
    .where(eq(featuredListings.id, id));
}

export const unreadCount = (agencyId: string) =>
  activityRepository.countUnread(agencyId);

export const listing = { page: 1, limit: 10, sort: "date_desc" } as const;

export type { PropertyStatus };
