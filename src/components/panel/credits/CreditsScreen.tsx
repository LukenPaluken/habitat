"use client";

import { CheckCircle2, Coins, Receipt } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { SelectField } from "@/components/ui/Fields";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useAction } from "@/hooks/useAction";
import { useFetch } from "@/hooks/useFetch";
import {
  movementsUrl,
  topUpCredits,
  type MovementsResponse,
} from "@/lib/api/credits";
import { CREDIT_PACKS, IMPRESSIONS_PER_CREDIT } from "@/lib/featured-config";
import { MOVEMENT_LABELS } from "@/lib/featured-options";
import { cn } from "@/lib/utils";
import type { CreditMovementType } from "@/types/api";
import { PageHeader } from "../PageHeader";
import { usePanel } from "../PanelContext";
import { MovementsTable } from "./MovementsTable";

const PAGE_SIZE = 10;

/** "Créditos": the balance, the packs to top it up and the ledger of movements. */
export function CreditsScreen() {
  const { creditBalance, refreshCredits } = usePanel();
  const [type, setType] = useState<CreditMovementType | "">("");
  const [page, setPage] = useState(1);
  const [pack, setPack] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<number | null>(null);

  const { data, error, isLoading, reload } = useFetch<MovementsResponse>(
    movementsUrl(type, page, PAGE_SIZE)
  );
  const topUp = useAction(topUpCredits);

  async function confirmTopUp() {
    if (pack === null) return;
    // Only a success touches the screen: if the API refuses, nothing changed.
    if (await topUp.run(pack)) {
      setLoaded(pack);
      setPack(null);
      setPage(1);
      refreshCredits();
      reload();
    }
  }

  function closeDialog() {
    setPack(null);
    topUp.reset();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Créditos"
        description={`Con los créditos destacás tus propiedades: 1 crédito cada ${IMPRESSIONS_PER_CREDIT} apariciones en el listado.`}
      />

      <section
        aria-label="Saldo"
        className="flex flex-wrap items-center gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5"
      >
        <Coins aria-hidden className="size-10 text-amber-600" />
        <div>
          <p className="text-sm text-amber-900">Tu saldo</p>
          <p className="text-3xl font-bold text-amber-900">
            {creditBalance === null ? "…" : creditBalance}{" "}
            <span className="text-lg font-semibold">créditos</span>
          </p>
        </div>
      </section>

      {loaded !== null && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          <CheckCircle2 aria-hidden className="size-5 shrink-0" />
          Cargaste {loaded} créditos. Ya están disponibles en tu saldo.
        </p>
      )}

      <section aria-labelledby="packs-title" className="space-y-3">
        <h2 id="packs-title" className="text-lg font-semibold text-slate-900">
          Cargar créditos
        </h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {CREDIT_PACKS.map((credits) => (
            <li
              key={credits}
              className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4"
            >
              <p className="text-2xl font-bold text-slate-900">
                {credits}{" "}
                <span className="text-base font-medium">créditos</span>
              </p>
              <p className="text-sm text-slate-600">
                Alcanzan para {credits * IMPRESSIONS_PER_CREDIT} apariciones.
              </p>
              <Button
                className="mt-auto"
                onClick={() => {
                  setLoaded(null);
                  setPack(credits);
                }}
              >
                Cargar pack
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="movements-title" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2
            id="movements-title"
            className="text-lg font-semibold text-slate-900"
          >
            Movimientos
          </h2>
          <SelectField
            label="Filtrar por tipo"
            className="w-full sm:w-52"
            value={type}
            onChange={(event) => {
              setType(event.target.value as CreditMovementType | "");
              setPage(1);
            }}
          >
            <option value="">Todos</option>
            {(Object.keys(MOVEMENT_LABELS) as CreditMovementType[]).map(
              (value) => (
                <option key={value} value={value}>
                  {MOVEMENT_LABELS[value]}
                </option>
              )
            )}
          </SelectField>
        </div>

        {error ? (
          <ErrorState
            title="No pudimos cargar los movimientos"
            message={error.message}
            onRetry={reload}
          />
        ) : !data ? (
          <LoadingState label="Cargando movimientos…" />
        ) : data.data.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title={
              type
                ? "No hay movimientos de ese tipo"
                : "Todavía no hay movimientos"
            }
            description={
              type
                ? "Probá con otro tipo."
                : "Cargá un pack de créditos para empezar a destacar propiedades."
            }
          />
        ) : (
          <div
            aria-busy={isLoading}
            className={cn("space-y-5", isLoading && "opacity-60")}
          >
            <MovementsTable movements={data.data} />
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              onPageChange={setPage}
            />
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pack !== null}
        title="Cargar créditos"
        message={`¿Querés cargar un pack de ${pack} créditos?`}
        confirmLabel="Cargar"
        tone="primary"
        isLoading={topUp.isPending}
        error={topUp.error?.message}
        onConfirm={() => void confirmTopUp()}
        onCancel={closeDialog}
      />
    </div>
  );
}
