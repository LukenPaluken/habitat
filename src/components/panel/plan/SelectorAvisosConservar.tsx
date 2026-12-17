import { Lock } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ListingRef } from "@/types/api";

/**
 * On a downgrade that doesn't fit: which published listings stay. Reserved
 * ones are listed first, checked and locked (they are never paused); no more
 * published ones than the new plan leaves room for can be checked.
 */
export function SelectorAvisosConservar({
  reserved,
  published,
  slots,
  selected,
  onChange,
  disabled,
}: {
  reserved: ListingRef[];
  published: ListingRef[];
  /** How many PUBLICADA fit next to the reserved ones. */
  slots: number;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  disabled?: boolean;
}) {
  const full = selected.size >= slots;

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else if (!full) next.add(id);
    onChange(next);
  }

  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="flex w-full flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-slate-900">
          Elegí qué avisos publicados conservar
        </span>
        <span
          className={cn(
            "tabular-nums",
            full ? "font-semibold text-amber-700" : "text-slate-600"
          )}
          aria-live="polite"
        >
          {selected.size} de {slots}
        </span>
      </legend>

      <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
        {reserved.map((listing) => (
          <li
            key={listing.id}
            className="flex items-center gap-3 bg-slate-50 px-3 py-2 text-sm"
          >
            <input
              type="checkbox"
              checked
              disabled
              aria-describedby={`reserved-${listing.id}`}
              className="size-4 accent-slate-400"
            />
            <span className="min-w-0 flex-1 truncate text-slate-700">
              {listing.title}
            </span>
            <span
              id={`reserved-${listing.id}`}
              className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-500"
            >
              <Lock aria-hidden className="size-3" />
              Reservada · se conserva
            </span>
          </li>
        ))}
        {published.map((listing) => {
          const checked = selected.has(listing.id);
          const blocked = !checked && full;
          return (
            <li key={listing.id}>
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-3 px-3 py-2 text-sm",
                  blocked && "cursor-not-allowed opacity-50",
                  !checked && !blocked && "hover:bg-slate-50"
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={blocked}
                  onChange={() => toggle(listing.id)}
                  className="size-4 accent-brand-600"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-slate-900">
                    {listing.title}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {listing.neighborhood}
                    {listing.publishedAt &&
                      ` · publicada ${formatDateTime(listing.publishedAt)}`}
                  </span>
                </span>
                {!checked && (
                  <span className="shrink-0 text-xs font-medium text-amber-700">
                    Se pausa
                  </span>
                )}
              </label>
            </li>
          );
        })}
      </ul>
      {full && (
        <p className="text-xs text-slate-500">
          Llegaste al máximo que permite el plan nuevo. Desmarcá uno para elegir
          otro.
        </p>
      )}
    </fieldset>
  );
}
