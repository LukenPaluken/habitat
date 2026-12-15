import { AlertTriangle, ArrowRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { useAction } from "@/hooks/useAction";
import { useFetch } from "@/hooks/useFetch";
import { isStaleStateError } from "@/lib/api/client";
import {
  changePlan,
  planPreviewUrl,
  type PlanChangePreviewResponse,
} from "@/lib/api/plans";
import type { Plan, PlanChangePreview } from "@/types/api";
import { SelectorAvisosConservar } from "./SelectorAvisosConservar";

function PreviewSkeleton() {
  return (
    <div role="status" aria-label="Calculando el cambio…" className="space-y-3">
      {[70, 90, 55, 80].map((width) => (
        <div
          key={width}
          className="h-4 animate-pulse rounded-sm bg-slate-200"
          style={{ width: `${width}%` }}
        />
      ))}
      <div className="h-32 animate-pulse rounded-md bg-slate-100" />
    </div>
  );
}

function Summary({ preview }: { preview: PlanChangePreview }) {
  const { currentPlan: from, targetPlan: to } = preview;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <span className="font-medium">{from.name}</span>
      <span className="text-slate-500">
        ({from.listingQuota} avisos · {from.listingDurationDays} días)
      </span>
      <ArrowRight aria-hidden className="size-4 text-slate-400" />
      <span className="font-medium">{to.name}</span>
      <span className="text-slate-500">
        ({to.listingQuota} avisos · {to.listingDurationDays} días)
      </span>
    </div>
  );
}

function Body({
  preview,
  notice,
  onDone,
  onStale,
  onCancel,
}: {
  preview: PlanChangePreview;
  /** Why the preview was recalculated (the last attempt hit a stale state). */
  notice: string | null;
  onDone: () => void;
  onStale: (message: string) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const defaults = useMemo(
    () =>
      new Set(
        preview.published.filter((p) => p.keptByDefault).map((p) => p.id)
      ),
    [preview]
  );
  const [keep, setKeep] = useState<Set<string>>(defaults);
  const [step, setStep] = useState<"choose" | "confirm">("choose");
  useEffect(() => {
    setKeep(defaults);
    setStep("choose");
  }, [defaults]);

  const submit = useAction(
    () =>
      changePlan(
        preview.targetPlan.code,
        preview.needsSelection ? [...keep] : undefined
      ),
    (error) => {
      toast.error(error.message, "No se pudo cambiar el plan");
      // Someone took a slot, a listing expired...: show what is true now.
      if (isStaleStateError(error)) onStale(error.message);
    }
  );

  const toPause = preview.needsSelection
    ? preview.published.filter((p) => !keep.has(p.id))
    : [];

  async function confirm() {
    const result = await submit.run(undefined);
    if (!result) return;
    const paused = result.planChange.pausedCount;
    toast.success(
      paused > 0
        ? `Se pausaron ${paused} ${paused === 1 ? "aviso" : "avisos"}.`
        : "No se pausó ningún aviso.",
      `Ahora estás en el plan ${result.planChange.newPlan.name}`
    );
    onDone();
  }

  const noticeBox = notice && (
    <p
      role="alert"
      className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
    >
      {notice} Actualizamos la información con el estado actual.
    </p>
  );

  if (!preview.allowed) {
    return (
      <div className="space-y-5">
        {noticeBox}
        <Summary preview={preview} />
        <div
          role="alert"
          className="flex gap-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
          <p>{preview.blocker?.message}</p>
        </div>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onCancel}>
            Entendido
          </Button>
        </div>
      </div>
    );
  }

  if (preview.needsSelection && step === "choose") {
    return (
      <div className="space-y-5">
        {noticeBox}
        <Summary preview={preview} />
        <p className="text-sm text-slate-700">
          Tenés {preview.activeCount} avisos activos y el plan{" "}
          {preview.targetPlan.name} permite {preview.targetPlan.listingQuota}.
          Las reservadas se conservan siempre; de los publicados entran{" "}
          {preview.slotsForPublished}. Te marcamos los publicados más
          recientemente.
        </p>
        <SelectorAvisosConservar
          reserved={preview.reserved}
          published={preview.published}
          slots={preview.slotsForPublished}
          selected={keep}
          onChange={setKeep}
        />
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
          <Button onClick={() => setStep("confirm")}>Continuar</Button>
        </div>
      </div>
    );
  }

  const pauseCount = toPause.length;
  return (
    <div className="space-y-5">
      {noticeBox}
      <Summary preview={preview} />
      {pauseCount > 0 ? (
        <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">
            Se pausarán {pauseCount} {pauseCount === 1 ? "aviso" : "avisos"}
          </p>
          <ul className="list-inside list-disc text-amber-900/90">
            {toPause.map((listing) => (
              <li key={listing.id} className="truncate">
                {listing.title}
              </li>
            ))}
          </ul>
          <p className="text-amber-900/80">
            Dejan de verse en el listado. Podés republicarlos cuando tengas
            cupo.
          </p>
        </div>
      ) : (
        <p className="text-sm text-slate-700">
          {preview.direction === "UPGRADE"
            ? "Se aplica en el momento. Tus avisos publicados conservan su fecha de vencimiento."
            : "Tus avisos activos entran en el cupo del plan nuevo: no se pausa ninguno."}
        </p>
      )}
      {submit.error && (
        <p
          role="alert"
          className="rounded-md bg-red-50 p-3 text-sm text-red-700"
        >
          {submit.error.message}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          onClick={() =>
            preview.needsSelection ? setStep("choose") : onCancel()
          }
          disabled={submit.isPending}
        >
          {preview.needsSelection ? "Volver" : "Cancelar"}
        </Button>
        <Button
          onClick={() => void confirm()}
          isLoading={submit.isPending}
          className={
            pauseCount > 0
              ? "bg-amber-600 hover:bg-amber-700 disabled:bg-amber-600/50"
              : undefined
          }
        >
          {pauseCount > 0
            ? `Cambiar y pausar ${pauseCount}`
            : `Cambiar a ${preview.targetPlan.name}`}
        </Button>
      </div>
    </div>
  );
}

function PreviewLoader({
  target,
  onDone,
  onClose,
}: {
  target: Plan;
  onDone: () => void;
  onClose: () => void;
}) {
  const { data, error, isLoading, reload } =
    useFetch<PlanChangePreviewResponse>(planPreviewUrl(target.code));
  const [notice, setNotice] = useState<string | null>(null);

  if (error)
    return (
      <ErrorState
        title="No pudimos calcular el cambio"
        message={error.message}
        onRetry={reload}
        className="py-6"
      />
    );
  if (!data || isLoading) return <PreviewSkeleton />;
  return (
    <Body
      preview={data.data}
      notice={notice}
      onDone={onDone}
      onStale={(message) => {
        setNotice(message);
        reload();
      }}
      onCancel={onClose}
    />
  );
}

/** Choose a plan → see what it does → (choose what to keep) → confirm. */
export function CambioPlanModal({
  target,
  onClose,
  onChanged,
}: {
  target: Plan | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      title={target ? `Cambiar al plan ${target.name}` : ""}
    >
      {target && (
        <PreviewLoader
          key={target.code}
          target={target}
          onDone={() => {
            onChanged();
            onClose();
          }}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}
