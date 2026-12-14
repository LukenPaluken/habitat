import { OwnPropertiesScreen } from "@/components/panel/properties/OwnPropertiesScreen";

// Served at `/panel/propiedades` (see the rewrites in next.config.ts).
// `?filtro=por-vencer` (a link from "Mi plan") opens the "Por vencer" filter.
export default async function OwnPropertiesPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string }>;
}) {
  const { filtro } = await searchParams;
  return (
    <OwnPropertiesScreen key={filtro} expiringOnly={filtro === "por-vencer"} />
  );
}
