import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type { Plan } from "@/types/api";

const money = (plan: Plan) =>
  plan.monthlyPrice === 0
    ? "Gratis"
    : `${plan.currency} ${plan.monthlyPrice.toLocaleString("es-AR")}`;

/** One plan of the catalogue: what it gives, and the way to switch to it. */
export function PlanCard({
  plan,
  isCurrent,
  direction,
  onChoose,
  disabled,
}: {
  plan: Plan;
  isCurrent: boolean;
  /** Relative to the current plan: decides the label of the button. */
  direction: "UPGRADE" | "DOWNGRADE";
  onChoose: () => void;
  disabled?: boolean;
}) {
  return (
    <article
      aria-current={isCurrent ? "true" : undefined}
      className={cn(
        "flex flex-col gap-4 rounded-lg border bg-white p-5",
        isCurrent
          ? "border-brand-600 ring-1 ring-brand-600"
          : "border-slate-200"
      )}
    >
      <header className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{plan.name}</h3>
          <p className="text-sm text-slate-500">
            {money(plan)}
            {plan.monthlyPrice > 0 && " / mes"}
          </p>
        </div>
        {isCurrent && (
          <span className="inline-flex items-center gap-1 rounded-sm bg-brand-600 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">
            <Check aria-hidden className="size-3.5" />
            Tu plan
          </span>
        )}
      </header>

      <dl className="grid grid-cols-2 gap-3 border-y border-slate-100 py-3 text-sm">
        <div>
          <dt className="text-slate-500">Avisos activos</dt>
          <dd className="text-2xl font-semibold tabular-nums text-slate-900">
            {plan.listingQuota}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Cada aviso dura</dt>
          <dd className="text-2xl font-semibold tabular-nums text-slate-900">
            {plan.listingDurationDays}
            <span className="ml-1 text-sm font-normal text-slate-500">
              días
            </span>
          </dd>
        </div>
      </dl>

      <div className="mt-auto">
        {isCurrent ? (
          <p className="text-sm text-slate-500">Es el plan que tenés ahora.</p>
        ) : (
          <Button
            variant={direction === "UPGRADE" ? "primary" : "secondary"}
            className="w-full"
            onClick={onChoose}
            disabled={disabled}
          >
            {direction === "UPGRADE" ? "Subir a" : "Bajar a"} {plan.name}
          </Button>
        )}
      </div>
    </article>
  );
}
