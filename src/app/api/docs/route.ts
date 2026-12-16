// ROUTING only: maps this URL to a controller action. No logic lives here.
import * as docsController from "@/controllers/docs.controller";

export const GET = docsController.swaggerUi;
