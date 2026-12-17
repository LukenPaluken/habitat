import { z } from "zod";
import { planCodeEnum } from "@/models";
import { caseInsensitiveEnum, paginationQuerySchema } from "./common";

// Input DTOs of the plan endpoints. The client only NAMES a plan (its code):
// the quota, the duration and the price are always read from the catalogue on
// the server. `.strict()` turns an attempt to send them into a 400.

export const planCodeSchema = caseInsensitiveEnum(planCodeEnum.enumValues);

// POST /api/agencies/me/plan-changes
export const changePlanSchema = z
  .object({
    plan: planCodeSchema,
    /**
     * Only for a downgrade that doesn't fit: the PUBLICADA listings to keep.
     * Left out, the most recently published ones are kept.
     */
    keepPropertyIds: z
      .array(z.string().uuid("Identificador de aviso inválido."))
      .max(50)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "Hay avisos repetidos en la lista.",
      })
      .optional(),
  })
  .strict();

// GET /api/agencies/me/plan-changes/preview?plan=BASICO
export const previewPlanQuerySchema = z.object({ plan: planCodeSchema });

// GET /api/agencies/me/plan-changes?page=&limit=
export const planChangesQuerySchema = paginationQuerySchema;

export type ChangePlanInput = z.infer<typeof changePlanSchema>;
