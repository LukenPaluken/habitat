import type {
  FeaturedListing,
  FeaturedStatus,
  PaginatedResponse,
} from "@/types/api";
import { patch, post } from "./client";

// Featured listings: what the seller buys and what a visitor clicks.

export type FeaturedListResponse = PaginatedResponse<FeaturedListing>;
export type CancelledFeatured = FeaturedListing & { refundedCredits: number };

export const featuredUrl = (
  status: FeaturedStatus | "",
  page: number,
  limit: number
) =>
  `/api/agencies/me/featured?page=${page}&limit=${limit}${
    status ? `&status=${status}` : ""
  }`;

/** Features a PUBLICADA property with a pack of 100, 250 or 500 impressions. */
export const featureProperty = (propertyId: string, impressions: number) =>
  post<{ id: string }>(
    `/api/properties/${encodeURIComponent(propertyId)}/featured`,
    { impressions }
  );

/** The seller can only cancel; the server refunds the unused impressions. */
export const cancelFeatured = (featuredId: string) =>
  patch<CancelledFeatured>(
    `/api/featured/${encodeURIComponent(featuredId)}/status`,
    { status: "CANCELADO" }
  );

/**
 * A visitor opened a property from the featured block. Fire and forget: it never
 * waits (the navigation is not delayed) and never complains. `keepalive` lets
 * the request finish even if the page is being left.
 */
export function registerFeaturedClick(featuredId: string): void {
  void fetch(`/api/featured/${encodeURIComponent(featuredId)}/clicks`, {
    method: "POST",
    keepalive: true,
  }).catch(() => {});
}
