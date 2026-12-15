import { Badge } from "@/components/ui/Badge";
import { formatDateTime } from "@/lib/format";
import { MOVEMENT_LABELS, MOVEMENT_TONES } from "@/lib/featured-options";
import { cn } from "@/lib/utils";
import type { CreditMovement } from "@/types/api";

/** The credits ledger: what moved, how much, and what was left after it. */
export function MovementsTable({ movements }: { movements: CreditMovement[] }) {
  return (
    // Its own scroll container: a wide table never makes the page scroll sideways.
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <caption className="sr-only">Movimientos de créditos</caption>
        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              Fecha
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Tipo
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Detalle
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium">
              Créditos
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium">
              Saldo
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {movements.map((movement) => (
            <tr key={movement.id}>
              <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                {formatDateTime(movement.createdAt)}
              </td>
              <td className="px-4 py-3">
                <Badge tone={MOVEMENT_TONES[movement.type]}>
                  {MOVEMENT_LABELS[movement.type]}
                </Badge>
              </td>
              <td className="px-4 py-3 text-slate-700">
                {movement.description}
              </td>
              <td
                className={cn(
                  "whitespace-nowrap px-4 py-3 text-right font-semibold",
                  movement.amount > 0 ? "text-emerald-700" : "text-red-700"
                )}
              >
                {movement.amount > 0 ? "+" : ""}
                {movement.amount}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-right text-slate-700">
                {movement.resultingBalance}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
