import type React from "react";
import type { JobOpportunity } from "@/lib/generated/prisma/client";

import {
  OpportunityCard,
  type OpportunityCardProps,
  type OpportunityCardVariant,
} from "@/components/features/opportunities/cards/opportunity-card";
import { EmptyState } from "@/components/ui/composites/empty-state";
import { isApplicationBackedId } from "@/lib/opportunities/pipeline-filters";

export type OpportunitiesGridProps = {
  opportunities: JobOpportunity[];
  paginatedJobs: JobOpportunity[];
  emptyText: string;
  variant: OpportunityCardVariant;
  matchThreshold: number;
  busy: boolean;
  retentionDays: number;
  selectedIds: string[];
  lastClickedId: string | null;
  isEmbeddedAiEnabled?: boolean;
  isAutoDispatchEnabled?: boolean;
  onToggleSelect: (id: string) => void;
  bindItem: (id: string) => OpportunityCardProps["itemProps"];
  marker: { insertBeforeId: string | null; insertAfterLast: boolean };
  previewFullIds?: string[] | null;
  onReviewDraft?: (opp: JobOpportunity) => void;
  onSendNow?: (opp: JobOpportunity) => void;
  onMarkApplied?: (opp: JobOpportunity) => void;
  onUnmarkApplied?: (opp: JobOpportunity) => void;
  onDismiss?: (opp: JobOpportunity) => void;
  onRestore?: (opp: JobOpportunity) => void;
  onViewOriginalEmail?: (opp: JobOpportunity) => void;
  onLessLikeThis?: (opp: JobOpportunity) => void;
};

/**
 * Responsive card grid displaying current page of job opportunities or empty placeholder.
 * Synchronizes reason-box heights across 2-column cards on desktop screens.
 */
export function OpportunitiesGrid({
  opportunities,
  paginatedJobs,
  emptyText,
  variant,
  matchThreshold,
  busy,
  retentionDays,
  selectedIds,
  lastClickedId,
  isEmbeddedAiEnabled,
  isAutoDispatchEnabled,
  onToggleSelect,
  bindItem,
  marker,
  previewFullIds,
  onReviewDraft,
  onSendNow,
  onMarkApplied,
  onUnmarkApplied,
  onDismiss,
  onRestore,
  onViewOriginalEmail,
  onLessLikeThis,
}: OpportunitiesGridProps) {
  if (opportunities.length === 0) {
    return <EmptyState title={emptyText} />;
  }

  const isMultiSelect = selectedIds.length > 0;

  return (
    <div
      className="relative z-0 grid min-w-0 gap-3.5 min-[780px]:grid-cols-2 min-[1360px]:grid-cols-3"
      data-dnd-list
      data-dnd-previewing={previewFullIds ? "true" : undefined}
    >
      {paginatedJobs.map((opp) => {
        const isAppCard = isApplicationBackedId(opp.id);
        return (
          <OpportunityCard
            key={opp.id}
            opportunity={opp}
            matchThreshold={matchThreshold}
            variant={variant}
            pending={busy}
            retentionDays={retentionDays}
            isSelected={selectedIds.includes(opp.id)}
            isLastClicked={lastClickedId === opp.id}
            isMultiSelect={isMultiSelect}
            isEmbeddedAiEnabled={isEmbeddedAiEnabled}
            isAutoDispatchEnabled={isAutoDispatchEnabled}
            onToggleSelect={isAppCard ? undefined : onToggleSelect}
            itemProps={isAppCard ? undefined : bindItem(opp.id)}
            showInsertBefore={marker.insertBeforeId === opp.id}
            onReviewDraft={() => onReviewDraft?.(opp)}
            onSendNow={() => onSendNow?.(opp)}
            onMarkApplied={() => onMarkApplied?.(opp)}
            onUnmarkApplied={() => onUnmarkApplied?.(opp)}
            onDismiss={
              onDismiss && isAppCard ? () => onDismiss(opp) : undefined
            }
            onRestore={
              onRestore && isAppCard ? () => onRestore(opp) : undefined
            }
            onViewOriginalEmail={
              !isAppCard && onViewOriginalEmail
                ? () => onViewOriginalEmail(opp)
                : undefined
            }
            onLessLikeThis={
              variant === "history" || isAppCard || !onLessLikeThis
                ? undefined
                : () => onLessLikeThis(opp)
            }
          />
        );
      })}
      {marker.insertAfterLast ? (
        <div
          className="pointer-events-none col-span-full h-0.5 bg-brand"
          aria-hidden
        />
      ) : null}
    </div>
  );
}
