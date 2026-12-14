import type { Metadata } from "next";
import { PlanScreen } from "@/components/panel/plan/PlanScreen";

export const metadata: Metadata = { title: "Mi plan" };

// `/plan` (rewrite in next.config.ts) and `/panel/plan`.
export default function PlanPage() {
  return <PlanScreen />;
}
