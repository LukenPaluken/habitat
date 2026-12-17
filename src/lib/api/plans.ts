import type {
  ApiResponse,
  PaginatedResponse,
  Plan,
  PlanChangePreview,
  PlanChangeRecord,
  PlanCode,
  PlanUsage,
} from "@/types/api";
import { post } from "./client";

// Plans: the public catalogue and the seller's own plan.

export type PlansResponse = ApiResponse<Plan[]>;
export type PlanUsageResponse = ApiResponse<PlanUsage>;
export type PlanChangePreviewResponse = ApiResponse<PlanChangePreview>;
export type PlanChangesResponse = PaginatedResponse<PlanChangeRecord>;

export const PLANS_URL = "/api/plans";
export const PLAN_USAGE_URL = "/api/agencies/me/plan";

export const planChangesUrl = (page: number, limit: number) =>
  `/api/agencies/me/plan-changes?page=${page}&limit=${limit}`;

export const planPreviewUrl = (plan: PlanCode) =>
  `/api/agencies/me/plan-changes/preview?plan=${plan}`;

/** The client only names the plan: quota, duration and price come from the server. */
export const changePlan = (plan: PlanCode, keepPropertyIds?: string[]) =>
  post<{ planChange: PlanChangeRecord; usage: PlanUsage }>(
    "/api/agencies/me/plan-changes",
    keepPropertyIds ? { plan, keepPropertyIds } : { plan }
  );
