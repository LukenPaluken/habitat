import { Clock } from "lucide-react";
import { EXPIRY_WARNING_DAYS } from "@/lib/plan-rules";
import { cn } from "@/lib/utils";

/**
 * "Vence en N días" for a published listing; highlighted in its last 7 days
 * (when it can be renewed), and "Venció" once the date has passed.
 */
export function VencimientoBadge({
  daysToExpire,
  className,
}: {
  daysToExpire: number;
  className?: string;
}) {
  const expired = daysToExpire <= 0;
  const soon = !expired && daysToExpire <= EXPIRY_WARNING_DAYS;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-xs font-medium tabular-nums",
        expired
          ? "border-red-200 bg-red-50 text-red-700"
          : soon
            ? "border-amber-300 bg-amber-50 text-amber-800"
            : "border-slate-200 bg-white text-slate-600",
        className
      )}
    >
      <Clock aria-hidden className="size-3" />
      {expired
        ? "Venció"
        : daysToExpire === 1
          ? "Vence mañana"
          : `Vence en ${daysToExpire} días`}
    </span>
  );
}
