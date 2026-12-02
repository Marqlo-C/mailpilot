"use client";

import { AttachmentChip } from "@/components/ui/composites/attachment-chip";
import type { OpportunityResumePreview } from "@/app/actions/opportunities";
import { cn } from "@/lib/utils";

/**
 * Bottom-row resume filename chip (toggle lives on EmailDraftToolbar).
 */
export function DraftAttachResumeChip({
  attachResume,
  onAttachChange,
  locked,
  resume,
  resumeSizeLabel,
  className,
}: {
  attachResume: boolean;
  onAttachChange: (attach: boolean) => void;
  locked: boolean;
  resume: OpportunityResumePreview | null;
  resumeSizeLabel: string | null;
  className?: string;
}) {
  if (!attachResume || !resume) return null;

  return (
    <AttachmentChip
      label={
        resumeSizeLabel
          ? `${resume.filename} (${resumeSizeLabel})`
          : resume.filename
      }
      disabled={locked}
      removeLabel="Remove resume attachment"
      onRemove={() => onAttachChange(false)}
      className={cn("max-w-[160px]", className)}
    />
  );
}
