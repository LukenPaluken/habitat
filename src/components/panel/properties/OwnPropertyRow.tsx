import { ExternalLink, History, Pencil, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonStyles } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { useAction } from "@/hooks/useAction";
import { isStaleStateError, type ApiError } from "@/lib/api/client";
import { changePropertyStatus, renewProperty } from "@/lib/api/properties";
import { formatDateTime } from "@/lib/format";
import { isEditable } from "@/lib/property-lifecycle";
import { statusActionsFor, type StatusAction } from "@/lib/property-actions";
import type { OwnProperty } from "@/types/api";
import { usePanel } from "../PanelContext";
import { OwnPropertySummary } from "./OwnPropertySummary";
import { StatusHistoryDialog } from "./StatusHistoryDialog";

/** One of the seller's properties: its data, and only the buttons that are valid now. */
export function OwnPropertyRow({
  property,
  onChanged,
}: {
  property: OwnProperty;
  onChanged: () => void;
}) {
  const toast = useToast();
  const { usage, refreshUsage } = usePanel();
  const [asking, setAsking] = useState<StatusAction | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  // Whatever failed because the screen was stale (the last slot was taken,
  // the listing expired, another tab changed it): say why and show what is
  // true now, without the seller having to reload.
  function onFailure(error: ApiError) {
    toast.error(error.message, "No se pudo completar");
    if (isStaleStateError(error)) {
      onChanged();
      refreshUsage();
    }
  }

  const change = useAction(
    (action: StatusAction) => changePropertyStatus(property.id, action.target),
    onFailure
  );
  const renew = useAction(() => renewProperty(property.id), onFailure);

  // An expired listing the job hasn't paused yet is already paused for
  // everybody else: it is shown, and handled, as such.
  const status = property.effectiveStatus;
  const actions = statusActionsFor({
    status,
    operationType: property.operationType,
  });
  const noRoom = usage !== null && !usage.canPublish;
  const busy = change.isPending || renew.isPending;

  async function apply(action: StatusAction) {
    // Only a success touches the screen: if the API refuses, the old state stays.
    if (await change.run(action)) {
      setAsking(null);
      toast.success(
        `"${property.title}": ${action.label.toLowerCase()} listo.`
      );
      onChanged();
      refreshUsage();
    }
  }

  async function doRenew() {
    const renewed = await renew.run(undefined);
    if (renewed?.expiresAt) {
      toast.success(
        `Ahora vence el ${formatDateTime(renewed.expiresAt)}.`,
        "Aviso renovado"
      );
      onChanged();
      refreshUsage();
    }
  }

  function choose(action: StatusAction) {
    if (action.needsConfirm) setAsking(action);
    else void apply(action);
  }

  function closeDialog() {
    setAsking(null);
    change.reset();
  }

  return (
    <li className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <OwnPropertySummary property={property} />

      <div className="flex flex-wrap gap-2">
        {isEditable(status) && (
          <Link
            href={`/panel/propiedades/${property.id}/editar`}
            className={buttonStyles("secondary", "sm")}
          >
            <Pencil aria-hidden className="size-4" />
            Editar
          </Link>
        )}
        {property.renewable && (
          <Button
            size="sm"
            onClick={() => void doRenew()}
            isLoading={renew.isPending}
            disabled={busy}
          >
            <RefreshCw aria-hidden className="size-4" />
            Renovar
          </Button>
        )}
        {actions.map((action) => {
          const takesSlot = action.target === "PUBLICADA";
          return (
            <Button
              key={action.target}
              size="sm"
              variant={takesSlot ? "primary" : "secondary"}
              isLoading={change.isPending && !action.needsConfirm}
              disabled={busy || (takesSlot && noRoom)}
              aria-describedby={
                takesSlot && noRoom ? `no-room-${property.id}` : undefined
              }
              onClick={() => choose(action)}
            >
              {action.label}
            </Button>
          );
        })}
        <Button size="sm" variant="ghost" onClick={() => setShowHistory(true)}>
          <History aria-hidden className="size-4" />
          Historial
        </Button>
        {status === "PUBLICADA" && (
          <Link
            href={`/propiedades/${property.id}`}
            className={buttonStyles("ghost", "sm")}
          >
            <ExternalLink aria-hidden className="size-4" />
            Ver publicación
          </Link>
        )}
      </div>

      {noRoom && actions.some((a) => a.target === "PUBLICADA") && usage && (
        <p id={`no-room-${property.id}`} className="text-sm text-slate-600">
          Sin cupo: tu plan {usage.plan.name} permite {usage.quota} avisos
          activos y tenés {usage.activeCount}.{" "}
          <Link
            href="/plan"
            className="font-medium text-brand-700 underline-offset-2 hover:underline"
          >
            Cambiar de plan
          </Link>
        </p>
      )}

      <ConfirmDialog
        open={asking !== null}
        title={asking?.label ?? ""}
        message={`¿${asking?.label} "${property.title}"? ${asking?.warning ?? ""}`}
        confirmLabel={asking?.label ?? ""}
        isLoading={change.isPending}
        error={change.error?.message}
        onConfirm={() => asking && void apply(asking)}
        onCancel={closeDialog}
      />
      <StatusHistoryDialog
        propertyId={property.id}
        title={property.title}
        open={showHistory}
        onClose={() => setShowHistory(false)}
      />
    </li>
  );
}
