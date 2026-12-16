import { ImageOff } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { RemoteImage } from "@/components/ui/RemoteImage";
import { formatDateTime, formatPrice } from "@/lib/format";
import { coverImageOf } from "@/lib/property-images";
import { STATUS_LABELS, STATUS_TONES } from "@/lib/property-options";
import type { OwnProperty } from "@/types/api";
import { MotivoPausaBadge } from "./MotivoPausaBadge";
import { VencimientoBadge } from "./VencimientoBadge";

/** What a row of "Mis propiedades" shows about a property: cover, status, expiry and price. */
export function OwnPropertySummary({ property }: { property: OwnProperty }) {
  // An expired listing the job hasn't paused yet is shown as paused.
  const status = property.effectiveStatus;
  const cover = coverImageOf(property.images);

  return (
    <div className="flex gap-3">
      <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-slate-100 sm:size-24">
        {cover ? (
          <RemoteImage
            src={cover.imageUrl}
            alt=""
            sizes="96px"
            className="object-cover"
          />
        ) : (
          <ImageOff
            aria-hidden
            className="absolute inset-0 m-auto size-6 text-slate-400"
          />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 break-words font-semibold text-slate-900">
            {property.title}
          </h2>
          <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>
          {status === "PUBLICADA" && property.daysToExpire !== null && (
            <VencimientoBadge daysToExpire={property.daysToExpire} />
          )}
          {status === "PAUSADA" && property.effectivePauseReason && (
            <MotivoPausaBadge reason={property.effectivePauseReason} />
          )}
        </div>
        <p className="text-sm text-slate-600">
          {property.operationType} · {property.propertyType} ·{" "}
          {property.neighborhood}
        </p>
        <p className="font-medium text-slate-900">
          {formatPrice(
            property.price,
            property.currency,
            property.operationType
          )}
        </p>
        {property.pendingExpiry && property.expiresAt && (
          <p className="text-xs text-slate-500">
            Venció el {formatDateTime(property.expiresAt)} y ya no se ve en el
            listado. El sistema la pausa en el próximo ciclo.
          </p>
        )}
      </div>
    </div>
  );
}
