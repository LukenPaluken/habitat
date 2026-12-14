// ROUTING only: maps this URL to a controller action. No logic lives here.
import * as creditController from "@/controllers/credit.controller";

export const GET = creditController.listMovements;
