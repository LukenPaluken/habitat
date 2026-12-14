// ROUTING only: maps this URL to a controller action. No logic lives here.
import * as planController from "@/controllers/plan.controller";

export const GET = planController.history;
export const POST = planController.change;
