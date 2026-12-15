import { Coins } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useAction } from "@/hooks/useAction";
import { featureProperty } from "@/lib/api/featured";
import { costOf, IMPRESSION_PACKS } from "@/lib/featured-config";
import { cn } from "@/lib/utils";
import type { PropertySummary } from "@/types/api";
import { usePanel } from "../PanelContext";

/**
 * "Destacar": the seller picks a pack of impressions and sees what it costs and
 * what is left. The cost shown is only informative: the server charges what it
 * calculates, and refuses (422) if the balance doesn't reach.
 */
export function FeatureDialog({
  property,
  open,
  onClose,
  onFeatured,
}: {
  property: PropertySummary;
  open: boolean;
  onClose: () => void;
  onFeatured: () => void;
}) {
  const { creditBalance, refreshCredits } = usePanel();
  const [impressions, setImpressions] = useState<number>(IMPRESSION_PACKS[0]);
  const feature = useAction((amount: number) =>
    featureProperty(property.id, amount)
  );

  const cost = costOf(impressions);
  const balance = creditBalance ?? 0;
  const canAfford = creditBalance !== null && balance >= cost;

  function close() {
    feature.reset();
    onClose();
  }

  async function confirm() {
    if (await feature.run(impressions)) {
      refreshCredits();
      onFeatured();
      close();
    }
  }

  return (
    <Dialog open={open} onClose={close} title="Destacar propiedad">
      <div className="space-y-5">
        <p className="text-slate-700">
          «{property.title}» va a aparecer arriba de los resultados. Cada vez
          que se muestra consume una aparición.
        </p>

        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-slate-700">
            Cantidad de apariciones
          </legend>
          {IMPRESSION_PACKS.map((pack) => (
            <label
              key={pack}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3",
                impressions === pack
                  ? "border-brand-600 bg-brand-50"
                  : "border-slate-200 hover:bg-slate-50"
              )}
            >
              <span className="flex items-center gap-3">
                <input
                  type="radio"
                  name="impressions"
                  value={pack}
                  checked={impressions === pack}
                  onChange={() => setImpressions(pack)}
                  className="size-4 accent-brand-600"
                />
                <span className="font-medium text-slate-900">
                  {pack} apariciones
                </span>
              </span>
              <span className="text-sm font-semibold text-amber-800">
                {costOf(pack)} créditos
              </span>
            </label>
          ))}
        </fieldset>

        <p className="flex items-center gap-2 text-sm text-slate-700">
          <Coins aria-hidden className="size-4 text-amber-600" />
          Tu saldo: {creditBalance === null ? "…" : creditBalance} créditos
        </p>

        {creditBalance !== null && !canAfford && (
          <p
            role="alert"
            className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
          >
            No te alcanzan los créditos: necesitás {cost}. Cargá más o elegí un
            pack más chico.{" "}
            <Link
              href="/panel/creditos"
              className="font-medium underline"
              onClick={close}
            >
              Cargar créditos
            </Link>
          </p>
        )}

        {feature.error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
          >
            {feature.error.message}
          </p>
        )}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            onClick={close}
            disabled={feature.isPending}
          >
            Cancelar
          </Button>
          {creditBalance !== null && !canAfford ? (
            <Link href="/panel/creditos" className={buttonStyles()}>
              Cargar créditos
            </Link>
          ) : (
            <Button
              onClick={() => void confirm()}
              isLoading={feature.isPending}
              disabled={!canAfford}
            >
              Destacar por {cost} créditos
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
