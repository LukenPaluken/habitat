import { requireAgency } from "@/lib/auth-helper";
import {
  createFeaturedSchema,
  featuredListQuerySchema,
  updateFeaturedStatusSchema,
} from "@/lib/validations/featured";
import * as featuredService from "@/services/featured.service";
import {
  created,
  handler,
  noContent,
  ok,
  paginated,
  queryOf,
  readJson,
  uuidParam,
} from "./http";

// CONTROLLER layer: HTTP for the featured listings.
//
//   POST  /api/properties/:id/featured        feature a property { impressions }
//   GET   /api/agencies/me/featured           "Mis destacados" (?status=&page=&limit=)
//   PATCH /api/featured/:id/status            the seller cancels { status: "CANCELADO" }
//   POST  /api/featured/:id/clicks            PUBLIC: a visitor opened the property from the block

type IdParams = { id: string };

export const create = handler<IdParams>(async (request, { params }) => {
  const propertyId = uuidParam((await params).id);
  const { agency } = await requireAgency();
  const { impressions } = createFeaturedSchema.parse(await readJson(request));

  const featured = await featuredService.create(
    agency.id,
    propertyId,
    impressions
  );
  return created(featured, `/api/agencies/me/featured`);
});

export const listOwn = handler(async (request) => {
  const { agency } = await requireAgency();
  const { status, ...pagination } = featuredListQuerySchema.parse(
    queryOf(request)
  );

  return paginated(
    await featuredService.listOwn(agency.id, { status }, pagination)
  );
});

export const changeStatus = handler<IdParams>(async (request, { params }) => {
  const id = uuidParam((await params).id);
  const { agency } = await requireAgency();
  const { status } = updateFeaturedStatusSchema.parse(await readJson(request));

  return ok(await featuredService.changeStatus(agency.id, id, status));
});

export const registerClick = handler<IdParams>(async (_request, { params }) => {
  const id = uuidParam((await params).id);

  await featuredService.registerClick(id);
  return noContent();
});
