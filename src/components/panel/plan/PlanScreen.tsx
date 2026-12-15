"use client";

import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useFetch } from "@/hooks/useFetch";
import {
  PLANS_URL,
  PLAN_USAGE_URL,
  type PlansResponse,
  type PlanUsageResponse,
} from "@/lib/api/plans";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Plan, PlanUsage } from "@/types/api";
import { PageHeader } from "../PageHeader";
import { usePanel } from "../PanelContext";
import { VencimientoBadge } from "../properties/VencimientoBadge";
import { PlanCard } from "./PlanCard";
import { CambioPlanModal } from "./CambioPlanModal";
import { PlanHistory } from "./PlanHistory";
import { UsoPlanBar } from "./UsoPlanBar";

function PlanSkeleton() {
  return (
    <div role="status" aria-label="Cargando tu plan…" className="space-y-6">
      <div className="h-36 animate-pulse rounded-lg bg-slate-100" />
      <div className="grid gap-4 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-56 animate-pulse rounded-lg bg-slate-100" />
        ))}
      </div>
    </div>
  );
}

function CurrentPlan({ usage }: { usage: PlanUsage }) {
  return (
    <section
      aria-labelledby="current-plan"
      className="grid gap-5 rounded-lg border border-slate-200 bg-white p-5 md:grid-cols-[1fr_1.4fr]"
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Plan actual
        </p>
        <h2 id="current-plan" className="text-2xl font-semibold text-slate-900">
          {usage.plan.name}
        </h2>
        <p className="text-sm text-slate-600">
          Vigente desde el {formatDateTime(usage.planSince)}
        </p>
        <p className="text-sm text-slate-600">
          Cada aviso dura {usage.plan.listingDurationDays} días.
        </p>
      </div>
      <div className="space-y-3">
        <UsoPlanBar active={usage.activeCount} quota={usage.quota} />
        <p className="text-sm text-slate-600">
          {usage.published} {usage.published === 1 ? "publicado" : "publicados"}{" "}
          · {usage.reserved} {usage.reserved === 1 ? "reservado" : "reservados"}{" "}
          ·{" "}
          <span
            className={cn(
              usage.available === 0 && "font-semibold text-amber-700"
            )}
          >
            {usage.available}{" "}
            {usage.available === 1 ? "lugar libre" : "lugares libres"}
          </span>
        </p>
        {usage.overQuota && (
          <p
            role="alert"
            className="rounded-md bg-red-50 p-3 text-sm text-red-700"
          >
            Tenés más avisos activos que los que permite tu plan. No se pausa
            ninguno, pero no vas a poder publicar ni republicar hasta quedar por
            debajo de {usage.quota}.
          </p>
        )}
      </div>
    </section>
  );
}

function ExpiringSoon({ usage }: { usage: PlanUsage }) {
  return (
    <section aria-labelledby="expiring" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="expiring" className="text-lg font-semibold text-slate-900">
          Vencen en los próximos 7 días
        </h2>
        {usage.expiringSoon.length > 0 && (
          <Link
            href="/panel/propiedades?filtro=por-vencer"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            Ver y renovar
          </Link>
        )}
      </div>
      {usage.expiringSoon.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No tenés avisos por vencer"
          description="Te avisamos en Actividad 7 días antes de que venza cada uno."
          className="py-8"
        />
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {usage.expiringSoon.map((listing) => (
            <li
              key={listing.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
            >
              <span className="min-w-0 truncate text-slate-900">
                {listing.title}
              </span>
              <VencimientoBadge daysToExpire={listing.daysLeft} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Mi plan": the plan in force, how much of it is used, the others and the history. */
export function PlanScreen() {
  const { refreshUsage } = usePanel();
  const plans = useFetch<PlansResponse>(PLANS_URL);
  const usage = useFetch<PlanUsageResponse>(PLAN_USAGE_URL);
  const [target, setTarget] = useState<Plan | null>(null);
  const [historyKey, setHistoryKey] = useState(0);

  function afterChange() {
    usage.reload();
    refreshUsage();
    setHistoryKey((key) => key + 1);
  }

  const error = plans.error ?? usage.error;
  if (error)
    return (
      <ErrorState
        title="No pudimos cargar tu plan"
        message={error.message}
        onRetry={() => {
          plans.reload();
          usage.reload();
        }}
      />
    );

  const current = usage.data?.data;
  const catalogue = plans.data?.data;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Mi plan"
        description="Cuántos avisos podés tener activos (publicados o reservados) y cuánto dura cada uno."
      />

      {!current || !catalogue ? (
        <PlanSkeleton />
      ) : (
        <>
          <CurrentPlan usage={current} />

          <section aria-labelledby="plans" className="space-y-3">
            <h2 id="plans" className="text-lg font-semibold text-slate-900">
              Planes
            </h2>
            <div className="grid gap-4 md:grid-cols-3">
              {catalogue.map((plan) => (
                <PlanCard
                  key={plan.code}
                  plan={plan}
                  isCurrent={plan.code === current.plan.code}
                  direction={
                    plan.listingQuota > current.plan.listingQuota
                      ? "UPGRADE"
                      : "DOWNGRADE"
                  }
                  onChoose={() => setTarget(plan)}
                />
              ))}
            </div>
            <p className="text-xs text-slate-500">
              El cobro es simulado: no se pide ningún medio de pago. Podés subir
              de plan cuando quieras; bajar, una vez cada 30 días.
            </p>
          </section>

          <ExpiringSoon usage={current} />
        </>
      )}

      <section aria-labelledby="history" className="space-y-3">
        <h2 id="history" className="text-lg font-semibold text-slate-900">
          Historial de cambios
        </h2>
        {/* A new key after a change: it loads again from the first page. */}
        <PlanHistory key={historyKey} />
      </section>

      <CambioPlanModal
        target={target}
        onClose={() => setTarget(null)}
        onChanged={afterChange}
      />
    </div>
  );
}
