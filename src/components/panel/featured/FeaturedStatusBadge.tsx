import { Badge } from "@/components/ui/Badge";
import {
  FEATURED_STATUS_LABELS,
  FEATURED_STATUS_TONES,
} from "@/lib/featured-options";
import type { FeaturedStatus } from "@/types/api";

export function FeaturedStatusBadge({ status }: { status: FeaturedStatus }) {
  return (
    <Badge tone={FEATURED_STATUS_TONES[status]}>
      {FEATURED_STATUS_LABELS[status]}
    </Badge>
  );
}
