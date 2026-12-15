/** How many of the purchased impressions were already shown, as a bar and as text. */
export function ImpressionsProgress({
  purchased,
  remaining,
}: {
  purchased: number;
  remaining: number;
}) {
  const consumed = purchased - remaining;
  const percent = purchased > 0 ? Math.round((consumed / purchased) * 100) : 0;

  return (
    <div className="space-y-1.5">
      <div
        role="progressbar"
        aria-label="Apariciones consumidas"
        aria-valuemin={0}
        aria-valuemax={purchased}
        aria-valuenow={consumed}
        className="h-2.5 overflow-hidden rounded-full bg-slate-200"
      >
        <div
          className="h-full rounded-full bg-brand-600 transition-all"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-sm text-slate-600">
        {consumed} de {purchased} apariciones consumidas · quedan {remaining}
      </p>
    </div>
  );
}
