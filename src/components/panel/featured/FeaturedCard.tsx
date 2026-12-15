import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useAction } from "@/hooks/useAction";
import { cancelFeatured } from "@/lib/api/featured";
import { formatDateTime } from "@/lib/format";
import { refundOf } from "@/lib/featured-config";
import { FEATURED_STATUS_HINTS } from "@/lib/featured-options";
import { sellerCanCancel } from "@/lib/featured-lifecycle";
import type { FeaturedListing } from "@/types/api";
import { FeaturedStatusBadge } from "./FeaturedStatusBadge";
import { ImpressionsProgress } from "./ImpressionsProgress";

/** % of the shown impressions that ended in a click (0 while nothing was shown). */
function clickRate(clicks: number, consumed: number): string {
  if (consumed <= 0) return "0 %";
  return `${((clicks / consumed) * 100).toLocaleString("es-AR", {
    maximumFractionDigits: 1,
  })} %`;
}

/** One featured listing: its progress, its clicks and, while open, the way to cancel it. */
export function FeaturedCard({
  featured,
  onChanged,
}: {
  featured: FeaturedListing;
  /** Something changed (cancelled, or the server said it already had): reload. */
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const cancel = useAction(
    () => cancelFeatured(featured.id),
    // A 400/409 means it was no longer what the screen showed: show the truth.
    (error) => {
      if (error.status === 400 || error.status === 409) onChanged();
    }
  );

  const consumed =
    featured.purchasedImpressions - featured.remainingImpressions;
  const refund = refundOf(featured.remainingImpressions);
  const hint = FEATURED_STATUS_HINTS[featured.status];

  async function confirmCancel() {
    if (await cancel.run(undefined)) {
      setAsking(false);
      onChanged();
    }
  }

  function closeDialog() {
    setAsking(false);
    cancel.reset();
  }

  return (
    <li className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/propiedades/${featured.property.id}`}
          className="min-w-0 break-words font-semibold text-slate-900 hover:underline"
        >
          {featured.property.title}
        </Link>
        <FeaturedStatusBadge status={featured.status} />
      </div>

      <ImpressionsProgress
        purchased={featured.purchasedImpressions}
        remaining={featured.remainingImpressions}
      />

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-slate-500">Clics</dt>
          <dd className="font-semibold text-slate-900">{featured.clicks}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Clics sobre apariciones</dt>
          <dd className="font-semibold text-slate-900">
            {clickRate(featured.clicks, consumed)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Créditos pagados</dt>
          <dd className="font-semibold text-slate-900">
            {featured.chargedCredits}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Desde</dt>
          <dd className="font-semibold text-slate-900">
            {formatDateTime(featured.createdAt)}
          </dd>
        </div>
      </dl>

      {hint && <p className="text-sm text-amber-800">{hint}</p>}

      {sellerCanCancel(featured.status) && (
        <div>
          <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
            Cancelar destacado
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={asking}
        title="Cancelar destacado"
        message={`¿Cancelar el destacado de "${featured.property.title}"? ${
          refund > 0
            ? `Se reintegrarán ${refund} ${refund === 1 ? "crédito" : "créditos"} por las ${featured.remainingImpressions} apariciones sin usar.`
            : "Le quedan menos de 10 apariciones, así que no se reintegran créditos."
        } No se puede deshacer.`}
        confirmLabel="Cancelar destacado"
        isLoading={cancel.isPending}
        error={cancel.error?.message}
        onConfirm={() => void confirmCancel()}
        onCancel={closeDialog}
      />
    </li>
  );
}
