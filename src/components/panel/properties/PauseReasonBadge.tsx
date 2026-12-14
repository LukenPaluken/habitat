import { PAUSE_REASON_LABELS } from "@/lib/plan-rules";
import { cn } from "@/lib/utils";
import type { PauseReason } from "@/types/api";

/** Why a listing is paused: by the seller, by expiry or by a plan change. */
export function PauseReasonBadge({
  reason,
  className,
}: {
  reason: PauseReason;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm px-1.5 py-0.5 text-xs font-medium",
        reason === "MANUAL"
          ? "bg-slate-100 text-slate-600"
          : "bg-amber-100 text-amber-900",
        className
      )}
    >
      {PAUSE_REASON_LABELS[reason]}
    </span>
  );
}
