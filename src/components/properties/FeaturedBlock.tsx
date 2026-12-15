import { Sparkles } from "lucide-react";
import { registerFeaturedClick } from "@/lib/api/featured";
import type { FeaturedPropertyItem } from "@/types/api";
import { PropertyCard } from "./PropertyCard";

/**
 * The properties promoted for this search (0 to 2), above the results. It comes
 * in the same answer as the list and is rebuilt on every page. Opening one
 * counts a click for its seller. Nothing is drawn when there are none.
 */
export function FeaturedBlock({ items }: { items: FeaturedPropertyItem[] }) {
  if (items.length === 0) return null;

  return (
    <section
      aria-label="Propiedades destacadas"
      className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
        <Sparkles aria-hidden className="size-4" />
        Propiedades destacadas
      </h2>
      <ul className="grid gap-5 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item.featuredId}>
            <PropertyCard
              property={item}
              priority
              featured
              onOpen={() => registerFeaturedClick(item.featuredId)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
