import { requireAgency } from "@/lib/auth-helper";
import {
  changePlanSchema,
  planChangesQuerySchema,
  previewPlanQuerySchema,
} from "@/lib/validations/plan";
import * as planService from "@/services/plan.service";
import {
  created,
  handler,
  ok,
  paginated,
  queryOf,
  readJson,
  uuidParam,
} from "./http";

// CONTROLLER layer: HTTP for plans and plan changes.

// GET /api/plans  (public: the catalogue)
export const list = handler(async () => ok(await planService.listPlans()));

// GET /api/agencies/me/plan  (plan in force + usage + listings expiring soon)
export const usage = handler(async () => {
  const { agency } = await requireAgency();
  return ok(await planService.getUsage(agency.id));
});

// GET /api/agencies/me/plan-changes/preview?plan=BASICO  (nothing is written)
export const preview = handler(async (request) => {
  const { agency } = await requireAgency();
  const { plan } = previewPlanQuerySchema.parse(queryOf(request));

  return ok(await planService.previewChange(agency.id, plan));
});

// POST /api/agencies/me/plan-changes  { plan, keepPropertyIds? }  ->  201
export const change = handler(async (request) => {
  const { agency } = await requireAgency();
  const input = changePlanSchema.parse(await readJson(request));

  const result = await planService.changePlan(agency.id, input);
  return created(
    result,
    `/api/agencies/me/plan-changes/${result.planChange.id}`
  );
});

// GET /api/agencies/me/plan-changes/:id  (one change of the history)
export const detail = handler<{ id: string }>(async (_request, { params }) => {
  const id = uuidParam((await params).id);
  const { agency } = await requireAgency();

  return ok(await planService.getChange(agency.id, id));
});

// GET /api/agencies/me/plan-changes  (history, newest first)
export const history = handler(async (request) => {
  const { agency } = await requireAgency();
  const pagination = planChangesQuerySchema.parse(queryOf(request));

  return paginated(await planService.listChanges(agency.id, pagination));
});
