import type { ReactNode } from "react";

import { Loader } from "@/components/ui/loader";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { cn } from "@/lib/utils";

/** Wave + shimmer status chip — floats over template skeletons. */
export function BusyStatusChip({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "pointer-events-none inline-flex items-center gap-2 rounded-md border border-border/60",
        "bg-card/95 px-3 py-1.5 text-xs shadow-md backdrop-blur-sm",
        className
      )}
    >
      <Loader size="sm" />
      <TextShimmer>{label}</TextShimmer>
    </div>
  );
}

/**
 * Full-pane busy skeleton paired with a centered floating {@link BusyStatusChip}.
 * Shared across Email editor, Resume sheet, and first-generate pane overlays.
 */
export function BusySkeletonOverlay({
  skeleton,
  label,
  className,
}: {
  skeleton: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative flex min-h-0 flex-1 flex-col overflow-hidden",
        className
      )}
    >
      {skeleton}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-3">
        <BusyStatusChip label={label} />
      </div>
    </div>
  );
}
