"use client";

import { SavePen, Send } from "lucide-react";

import { ActionButton } from "@/components/ui/composites/action-button";
import { ACTION_CTA_CLUSTER_GAP_CLASSNAME } from "@/components/ui/styles/action-button-styles";
import { cn } from "@/lib/utils";

export type OpportunityDraftFooterActionsProps = {
  showComposerActions: boolean;
  isSaveDraftDisabled: boolean;
  onSaveDraft: () => void;
  /** True only while Save Draft is the in-flight action. */
  isSavingDraft: boolean;
  isSendDisabled: boolean;
  onSend: () => void;
  /** True only while Send is the in-flight action. */
  isSending: boolean;
  sendDisabledReason?: string | null;
};

/**
 * Secondary and primary action buttons for saving or sending an opportunity application draft.
 */
export function OpportunityDraftFooterActions({
  showComposerActions,
  isSaveDraftDisabled,
  onSaveDraft,
  isSavingDraft,
  isSendDisabled,
  onSend,
  isSending,
  sendDisabledReason,
}: OpportunityDraftFooterActionsProps) {
  if (!showComposerActions) return null;

  return (
    <div className={cn("flex items-center", ACTION_CTA_CLUSTER_GAP_CLASSNAME)}>
      <ActionButton
        tone="secondary"
        icon={SavePen}
        loading={isSavingDraft}
        disabled={isSaveDraftDisabled}
        onClick={onSaveDraft}
      >
        Save Draft
      </ActionButton>

      <ActionButton
        tone="primary"
        icon={Send}
        loading={isSending}
        disabled={isSendDisabled}
        disabledReason={sendDisabledReason}
        onClick={onSend}
        className="cursor-paper-plane"
      >
        Send
      </ActionButton>
    </div>
  );
}
