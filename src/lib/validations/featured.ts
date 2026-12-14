import { z } from "zod";
import { featuredStatusEnum } from "@/models";
import { IMPRESSION_PACKS, isImpressionPack } from "@/lib/featured-config";
import { paginationQuerySchema } from "./common";

// The client only chooses the number of impressions: the cost is calculated by
// the server.
export const createFeaturedSchema = z.object({
  impressions: z
    .number()
    .int()
    .refine(isImpressionPack, {
      message: `Tiene que ser una de: ${IMPRESSION_PACKS.join(", ")}.`,
    }),
});

export const featuredListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(featuredStatusEnum.enumValues).optional(),
});

export const updateFeaturedStatusSchema = z.object({
  status: z.enum(featuredStatusEnum.enumValues),
});

export type CreateFeaturedInput = z.infer<typeof createFeaturedSchema>;
