import { cn } from "@/lib/utils";

/**
 * Active listings over quota. Turns amber when full and red when above it
 * (an agency that came like that from the migration).
 */
export function PlanUsageBar({
  active,
  quota,
  className,
}: {
  active: number;
  quota: number;
  className?: string;
}) {
  const ratio = quota > 0 ? active / quota : 0;
  const tone =
    active > quota
      ? "bg-red-600"
      : active === quota
        ? "bg-amber-500"
        : "bg-brand-600";

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-slate-600">Avisos activos</span>
        <span className="tabular-nums text-slate-900">
          <strong className="text-lg font-semibold">{active}</strong> / {quota}
        </span>
      </div>
      <div
        role="meter"
        aria-label="Uso del plan"
        aria-valuemin={0}
        aria-valuemax={quota}
        aria-valuenow={active}
        className="h-2.5 overflow-hidden rounded-sm bg-slate-200"
      >
        <div
          className={cn("h-full transition-[width] duration-300", tone)}
          style={{ width: `${Math.min(100, ratio * 100)}%` }}
        />
      </div>
    </div>
  );
}
