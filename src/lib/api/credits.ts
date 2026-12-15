import type {
  ApiResponse,
  CreditMovement,
  CreditMovementType,
  PageMeta,
  PaginatedResponse,
} from "@/types/api";
import { post } from "./client";

// The credits of the seller's agency: the balance, the ledger and the top-up.

export type CreditBalanceResponse = ApiResponse<{ balance: number }>;
/** The ledger page plus the current balance, in `meta`. */
export type MovementsResponse = PaginatedResponse<CreditMovement> & {
  meta: PageMeta & { balance: number };
};
export interface TopUpResult {
  balance: number;
  movement: CreditMovement;
}

export const CREDITS_URL = "/api/agencies/me/credits";

export const movementsUrl = (
  type: CreditMovementType | "",
  page: number,
  limit: number
) =>
  `${CREDITS_URL}/movements?page=${page}&limit=${limit}${
    type ? `&type=${type}` : ""
  }`;

/** Buys a pack of credits (20, 50 or 100): the server decides the amount. */
export const topUpCredits = (credits: number) =>
  post<TopUpResult>(`${CREDITS_URL}/top-ups`, { credits });
