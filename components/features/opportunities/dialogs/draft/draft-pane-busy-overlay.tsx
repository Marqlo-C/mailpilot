import type { ReactNode } from "react";

import { ResumeDraftBusySkeleton } from "@/components/features/opportunities/drawer/subcomponents/resume-draft-busy-skeleton";
import { BusySkeletonOverlay } from "@/components/ui/composites/busy-status-chip";

/**
 * Full-pane resume wait when no sheet chrome exists yet (first create).
 * With a draft, {@link ResumeDraftSheet} keeps the real toolbar and skeletons
 * the page only.
 */
export function DraftPaneBusyOverlay({
  label,
}: {
  label: string;
}): ReactNode {
  return (
    <BusySkeletonOverlay
      className="absolute inset-0 z-10"
      skeleton={<ResumeDraftBusySkeleton className="h-full" />}
      label={label}
    />
  );
}
