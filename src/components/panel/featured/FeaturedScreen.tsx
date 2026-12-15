"use client";

import { Megaphone } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { buttonStyles } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/Fields";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useFetch } from "@/hooks/useFetch";
import { usePolling } from "@/hooks/usePolling";
import { featuredUrl, type FeaturedListResponse } from "@/lib/api/featured";
import { FEATURED_STATUS_LABELS } from "@/lib/featured-options";
import type { FeaturedStatus } from "@/types/api";
import { PageHeader } from "../PageHeader";
import { usePanel } from "../PanelContext";
import { FeaturedCard } from "./FeaturedCard";

const PAGE_SIZE = 10;
// Impressions are consumed by other people's searches: look again every so often
// so the numbers move without reloading the page. It stops when the screen closes.
const REFRESH_MS = 10_000;

/** "Destacados": every featured listing of the agency, with its progress and clicks. */
export function FeaturedScreen() {
  const { refreshCredits, refreshUnread } = usePanel();
  const [status, setStatus] = useState<FeaturedStatus | "">("");
  const [page, setPage] = useState(1);
  const { data, error, reload } = useFetch<FeaturedListResponse>(
    featuredUrl(status, page, PAGE_SIZE)
  );

  usePolling(reload, REFRESH_MS);

  // A cancellation refunds credits (and the system may have notified us).
  function changed() {
    reload();
    refreshCredits();
    refreshUnread();
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Destacados"
        description="Tus propiedades promocionadas y cuánto rinde cada una."
      />

      <SelectField
        label="Filtrar por estado"
        className="w-full sm:w-56"
        value={status}
        onChange={(event) => {
          setStatus(event.target.value as FeaturedStatus | "");
          setPage(1);
        }}
      >
        <option value="">Todos</option>
        {(Object.keys(FEATURED_STATUS_LABELS) as FeaturedStatus[]).map(
          (value) => (
            <option key={value} value={value}>
              {FEATURED_STATUS_LABELS[value]}
            </option>
          )
        )}
      </SelectField>

      {error && !data ? (
        <ErrorState
          title="No pudimos cargar tus destacados"
          message={error.message}
          onRetry={reload}
        />
      ) : !data ? (
        <LoadingState label="Cargando destacados…" />
      ) : data.data.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title={
            status
              ? "No hay destacados en ese estado"
              : "Todavía no destacaste ninguna propiedad"
          }
          description={
            status
              ? "Probá con otro estado."
              : "Destacá una propiedad publicada para que aparezca arriba de los resultados."
          }
          action={
            !status && (
              <Link href="/panel/propiedades" className={buttonStyles()}>
                Ir a Mis propiedades
              </Link>
            )
          }
        />
      ) : (
        <div className="space-y-5">
          <ul className="space-y-3">
            {data.data.map((featured) => (
              <FeaturedCard
                key={featured.id}
                featured={featured}
                onChanged={changed}
              />
            ))}
          </ul>
          <Pagination
            page={data.meta.page}
            totalPages={data.meta.totalPages}
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
