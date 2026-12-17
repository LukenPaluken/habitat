import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { usePanel } from "./PanelContext";

const LINKS = [
  { href: "/panel/propiedades", label: "Mis propiedades" },
  { href: "/plan", label: "Mi plan" },
  { href: "/panel/visitas", label: "Visitas" },
  { href: "/panel/consultas", label: "Consultas" },
  { href: "/panel/actividad", label: "Actividad", showsBadge: true },
  { href: "/panel/reportes", label: "Reportes" },
  { href: "/panel/inmobiliaria", label: "Mi inmobiliaria" },
];

/** "Avisos 18/20": how much of the plan is in use, always in sight. */
function PlanUsageIndicator() {
  const { usage } = usePanel();
  if (!usage) return null;

  const full = usage.activeCount >= usage.quota;
  return (
    <Link
      href="/plan"
      title={`Plan ${usage.plan.name}: ${usage.activeCount} avisos activos de ${usage.quota}`}
      className={cn(
        "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-2.5 py-1 text-sm tabular-nums",
        full
          ? "border-amber-300 bg-amber-50 text-amber-900"
          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
      )}
    >
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {usage.plan.name}
      </span>
      <span>
        Avisos{" "}
        <strong className="font-semibold">
          {usage.activeCount}/{usage.quota}
        </strong>
      </span>
    </Link>
  );
}

/** The panel's navigation: marks the section you are in and counts what is unread. */
export function PanelNav() {
  const pathname = usePathname();
  const { unreadCount } = usePanel();

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
      {/* Its own scroll container: eight links never make the page scroll sideways. */}
      <nav
        aria-label="Panel del vendedor"
        className="-mx-4 min-w-0 overflow-x-auto px-4 sm:mx-0 sm:px-0"
      >
        <ul className="flex min-w-max gap-1 border-b border-slate-200">
          {LINKS.map(({ href, label, showsBadge }) => {
            const isActive =
              pathname === href ||
              pathname.startsWith(`${href}/`) ||
              (href === "/plan" && pathname === "/panel/plan");
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors",
                    isActive
                      ? "border-brand-600 text-brand-800"
                      : "border-transparent text-slate-600 hover:text-slate-900"
                  )}
                >
                  {label}
                  {showsBadge && unreadCount > 0 && (
                    <span
                      aria-label={`${unreadCount} sin leer`}
                      className="inline-flex min-w-5 items-center justify-center gap-0.5 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white"
                    >
                      <Bell aria-hidden className="size-3" />
                      {unreadCount}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="sm:pb-2">
        <PlanUsageIndicator />
      </div>
    </div>
  );
}
