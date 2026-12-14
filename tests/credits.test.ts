import { afterAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { errorResponse } from "@/controllers/http";
import { db } from "@/db";
import { InsufficientCreditsError, ValidationError } from "@/lib/errors";
import { topUpSchema } from "@/lib/validations/credit";
import { agencies } from "@/models";
import * as creditService from "@/services/credit.service";
import { cleanUp, createSeller, expectError } from "./helpers";
import { expectBalanceMatchesMovements, giveCredits } from "./featured-helpers";

afterAll(cleanUp);

describe("topping up credits", () => {
  it("starts at 0, and a pack adds its credits and logs a CARGA", async () => {
    const { agency } = await createSeller();
    expect(agency.creditBalance).toBe(0);

    const { balance, movement } = await creditService.topUp(agency.id, 50);

    expect(balance).toBe(50);
    expect(movement.type).toBe("CARGA");
    expect(movement.amount).toBe(50);
    expect(movement.resultingBalance).toBe(50);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("only sells the packs of 20, 50 and 100 (the server decides the amount)", async () => {
    const { agency } = await createSeller();

    await expectError(creditService.topUp(agency.id, 30), ValidationError);
    expect(topUpSchema.safeParse({ credits: 30 }).success).toBe(false);
    expect(topUpSchema.safeParse({ credits: "20" }).success).toBe(false);
    expect(topUpSchema.safeParse({ credits: 100 }).success).toBe(true);
    expect((await creditService.getBalance(agency.id)).balance).toBe(0);
  });

  it("lists the movements paginated and filtered by type, newest first", async () => {
    const { agency } = await createSeller();
    await creditService.topUp(agency.id, 20);
    await creditService.topUp(agency.id, 50);
    await creditService.applyCreditChange(
      db,
      agency.id,
      -10,
      "CONSUMO",
      "Test spend"
    );

    const all = await creditService.listMovements(
      agency.id,
      {},
      { page: 1, limit: 2 }
    );
    expect(all.page.total).toBe(3);
    expect(all.page.items).toHaveLength(2);
    expect(all.page.items[0].type).toBe("CONSUMO"); // the newest
    expect(all.balance).toBe(60);

    const onlyLoads = await creditService.listMovements(
      agency.id,
      { type: "CARGA" },
      { page: 1, limit: 10 }
    );
    expect(onlyLoads.page.total).toBe(2);
    expect(onlyLoads.page.items.every((m) => m.type === "CARGA")).toBe(true);
    await expectBalanceMatchesMovements(agency.id);
  });
});

describe("the balance can never be negative", () => {
  it("refuses a debit that does not fit (422) and leaves everything as it was", async () => {
    const { agency } = await createSeller();
    await giveCredits(agency.id, 5);

    const error = await expectError(
      creditService.applyCreditChange(db, agency.id, -6, "CONSUMO", "Too much"),
      InsufficientCreditsError
    );

    expect(errorResponse(error).status).toBe(422);
    expect((await creditService.getBalance(agency.id)).balance).toBe(5);
    await expectBalanceMatchesMovements(agency.id);
  });

  it("is also guaranteed by the database, not only by the code", async () => {
    const { agency } = await createSeller();

    let refused = false;
    try {
      await db
        .update(agencies)
        .set({ creditBalance: -1 })
        .where(eq(agencies.id, agency.id));
    } catch {
      refused = true;
    }
    expect(refused).toBe(true);
  });
});
