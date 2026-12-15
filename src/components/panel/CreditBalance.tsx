import { Coins } from "lucide-react";
import Link from "next/link";
import { usePanel } from "./PanelContext";

/** The agency's credits, always visible in the navigation; opens the credits screen. */
export function CreditBalance() {
  const { creditBalance } = usePanel();
  const text = creditBalance === null ? "…" : creditBalance;

  return (
    <Link
      href="/panel/creditos"
      aria-label={`Saldo: ${text} créditos`}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-800 hover:bg-amber-100"
    >
      <Coins aria-hidden className="size-4" />
      {text} créditos
    </Link>
  );
}
