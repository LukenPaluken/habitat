// ROUTING only: maps this URL to a controller action. No logic lives here.
import * as jobController from "@/controllers/job.controller";

export const POST = jobController.runListingExpiration;
