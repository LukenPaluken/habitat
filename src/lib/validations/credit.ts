import { z } from "zod";
import { creditMovementTypeEnum } from "@/models";
import { CREDIT_PACKS, isCreditPack } from "@/lib/featured-config";
import { paginationQuerySchema } from "./common";

// The client only chooses WHICH pack: the amount is always calculated by the
// server. Anything that isn't one of the packs is a 400.
export const topUpSchema = z.object({
  credits: z
    .number()
    .int()
    .refine(isCreditPack, {
      message: `Tiene que ser uno de los packs: ${CREDIT_PACKS.join(", ")}.`,
    }),
});

export const movementsQuerySchema = paginationQuerySchema.extend({
  type: z.enum(creditMovementTypeEnum.enumValues).optional(),
});

export type TopUpInput = z.infer<typeof topUpSchema>;
