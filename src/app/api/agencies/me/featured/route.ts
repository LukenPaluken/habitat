// ROUTING only: maps this URL to a controller action. No logic lives here.
import * as featuredController from "@/controllers/featured.controller";

export const GET = featuredController.listOwn;
