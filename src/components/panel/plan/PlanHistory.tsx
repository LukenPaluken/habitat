import { ArrowDownRight, ArrowUpRight, History } from "lucide-react";
import { useState } from "react";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { useFetch } from "@/hooks/useFetch";
import { planChangesUrl, type PlanChangesResponse } from "@/lib/api/plans";
import { formatDateTime } from "@/lib/format";
import { PLAN_ORDER } from "@/lib/plan-rules";

const PAGE_SIZE = 5;

function HistorySkeleton() {
  return (
    <ul role="status" aria-label="Cargando historial…" className="space-y-2">
      {[0, 1, 2].map((i) => (
        <li key={i} className="h-12 animate-pulse rounded-md bg-slate-100" />
      ))}
    </ul>
  );
}

/** Every plan change of the agency, newest first, with what each one paused. */
export function PlanHistory() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useFetch<PlanChangesResponse>(
    planChangesUrl(page, PAGE_SIZE)
  );

  if (error)
    return (
      <ErrorState
        title="No pudimos cargar el historial"
        message={error.message}
        onRetry={reload}
      />
    );
  if (!data) return <HistorySkeleton />;
  if (data.data.length === 0)
    return (
      <EmptyState
        icon={History}
        title="Todavía no cambiaste de plan"
        description="Cuando lo hagas, cada cambio queda registrado acá."
        className="py-8"
      />
    );

  return (
    <div className="space-y-4">
      <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {data.data.map((change) => {
          const up =
            PLAN_ORDER.indexOf(change.newPlan.code) >
            PLAN_ORDER.indexOf(change.previousPlan.code);
          const Icon = up ? ArrowUpRight : ArrowDownRight;
          return (
            <li key={change.id} className="space-y-1 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Icon
                  aria-label={up ? "Subida" : "Bajada"}
                  className={
                    up ? "size-4 text-brand-600" : "size-4 text-amber-600"
                  }
                />
                <span className="font-medium text-slate-900">
                  {change.previousPlan.name} → {change.newPlan.name}
                </span>
                <time
                  dateTime={change.createdAt}
                  className="text-slate-500 sm:ml-auto"
                >
                  {formatDateTime(change.createdAt)}
                </time>
              </div>
              {change.pausedCount > 0 ? (
                <p className="pl-7 text-slate-600">
                  Pausó {change.pausedCount}{" "}
                  {change.pausedCount === 1 ? "aviso" : "avisos"}:{" "}
                  {change.pausedProperties.map((p) => p.title).join(", ")}
                </p>
              ) : (
                <p className="pl-7 text-slate-500">No pausó avisos.</p>
              )}
            </li>
          );
        })}
      </ol>
      <Pagination
        page={data.meta.page}
        totalPages={data.meta.totalPages}
        onPageChange={setPage}
      />
    </div>
  );
}
