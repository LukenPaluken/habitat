"use client";

import { Building2, CalendarClock, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { buttonStyles } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/Fields";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useFetch } from "@/hooks/useFetch";
import {
  ownPropertiesUrl,
  type OwnPropertyListResponse,
} from "@/lib/api/properties";
import { STATUS_LABELS } from "@/lib/property-options";
import { cn } from "@/lib/utils";
import type { PropertyStatus } from "@/types/api";
import { PageHeader } from "../PageHeader";
import { usePanel } from "../PanelContext";
import { OwnPropertyRow } from "./OwnPropertyRow";

const PAGE_SIZE = 10;

type Filter = PropertyStatus | "" | "POR_VENCER";

/** "Mis propiedades": every listing of the agency, whatever its state. */
export function OwnPropertiesScreen({
  expiringOnly = false,
}: {
  /** `/panel/propiedades?filtro=por-vencer` opens with "Por vencer" chosen. */
  expiringOnly?: boolean;
}) {
  const [status, setStatus] = useState<Filter>(
    expiringOnly ? "POR_VENCER" : ""
  );
  const [page, setPage] = useState(1);
  const { data, error, isLoading, reload } = useFetch<OwnPropertyListResponse>(
    ownPropertiesUrl(status, page, PAGE_SIZE)
  );
  const { usage } = usePanel();
  const expiringSoon = usage?.expiringSoon.length ?? 0;

  const newProperty = (
    <Link href="/panel/propiedades/nueva" className={buttonStyles()}>
      <Plus aria-hidden className="size-4" />
      Nueva propiedad
    </Link>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Mis propiedades" action={newProperty} />

      <div className="flex flex-wrap items-end gap-3">
        <SelectField
          label="Filtrar por estado"
          className="w-full sm:w-56"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as Filter);
            setPage(1);
          }}
        >
          <option value="">Todos</option>
          <option value="POR_VENCER">Por vencer (7 días)</option>
          {(Object.keys(STATUS_LABELS) as PropertyStatus[]).map((value) => (
            <option key={value} value={value}>
              {STATUS_LABELS[value]}
            </option>
          ))}
        </SelectField>
        <button
          type="button"
          aria-pressed={status === "POR_VENCER"}
          onClick={() => {
            setStatus(status === "POR_VENCER" ? "" : "POR_VENCER");
            setPage(1);
          }}
          className={cn(
            "inline-flex h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium",
            status === "POR_VENCER"
              ? "border-amber-400 bg-amber-50 text-amber-900"
              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          )}
        >
          <CalendarClock aria-hidden className="size-4" />
          Por vencer
          {expiringSoon > 0 && (
            <span className="rounded-sm bg-amber-500 px-1.5 text-xs font-bold text-white">
              {expiringSoon}
            </span>
          )}
        </button>
      </div>

      {error ? (
        <ErrorState
          title="No pudimos cargar tus propiedades"
          message={error.message}
          onRetry={reload}
        />
      ) : !data ? (
        <LoadingState label="Cargando propiedades…" />
      ) : data.data.length === 0 && status === "POR_VENCER" ? (
        <EmptyState
          icon={CalendarClock}
          title="No tenés avisos por vencer"
          description="Acá aparecen los publicados que vencen en los próximos 7 días, que son los que se pueden renovar."
        />
      ) : data.data.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={
            status
              ? "No hay propiedades en ese estado"
              : "Todavía no cargaste propiedades"
          }
          description={
            status
              ? "Probá con otro estado."
              : "Publicá la primera para que aparezca en el listado."
          }
          action={!status && newProperty}
        />
      ) : (
        <div
          aria-busy={isLoading}
          className={cn("space-y-5", isLoading && "opacity-60")}
        >
          <ul className="space-y-3">
            {data.data.map((property) => (
              <OwnPropertyRow
                key={property.id}
                property={property}
                onChanged={reload}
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
