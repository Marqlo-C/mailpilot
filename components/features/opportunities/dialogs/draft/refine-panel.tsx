"use client";

import { AiRefineBar } from "@/components/ui/composites/ai-refine-bar";
import { AceRegenIcon } from "@/components/ui/icons/ace-regen-icon";
import { SegmentedControl } from "@/components/ui/tactile/segmented-tabs";

const ACE_TARGET_OPTIONS = [
  { value: "email" as const, label: "Email" },
  { value: "resume" as const, label: "Resume" },
];

export function RefinePanel({
  attachResume,
  effectiveRefineTarget,
  setRefineTarget,
  aceBusy,
  refinePlaceholder,
  refinePrompt,
  setRefinePrompt,
  handleUnifiedRefine,
  handleUnifiedRegenerate,
  regeneratingTarget,
  refiningTarget,
  primaryActionLabel,
  primaryActionTitle,
  showGenerateResume,
  refineDisabled,
  onCancelRegenerate,
  onCancelRefine,
}: {
  attachResume: boolean;
  effectiveRefineTarget: "email" | "resume";
  setRefineTarget: (target: "email" | "resume") => void;
  /** True while any Ace email/resume generation is running. */
  aceBusy: boolean;
  refinePlaceholder: string;
  refinePrompt: string;
  setRefinePrompt: (val: string) => void;
  handleUnifiedRefine: () => void;
  handleUnifiedRegenerate: () => void;
  regeneratingTarget: boolean;
  refiningTarget: boolean;
  primaryActionLabel: string;
  primaryActionTitle?: string;
  showGenerateResume: boolean;
  refineDisabled: boolean;
  onCancelRegenerate: () => void;
  onCancelRefine: () => void;
}) {
  return (
    <AiRefineBar
      inputId="opp-ace-refine"
      leadingControl={
        attachResume ? (
          <SegmentedControl
            size="xs"
            label="Ace AI target"
            value={effectiveRefineTarget}
            onChange={setRefineTarget}
            options={ACE_TARGET_OPTIONS}
            disabled={aceBusy}
            className="shrink-0"
          />
        ) : null
      }
      placeholder={refinePlaceholder}
      value={refinePrompt}
      onChange={setRefinePrompt}
      busy={aceBusy}
      refining={refiningTarget}
      refineDisabled={refineDisabled}
      onRefine={handleUnifiedRefine}
      onCancelRefine={onCancelRefine}
      regenerating={regeneratingTarget}
      onRegenerate={handleUnifiedRegenerate}
      onCancelRegenerate={onCancelRegenerate}
      regenerateIcon={
        <AceRegenIcon
          target={effectiveRefineTarget}
          create={showGenerateResume}
        />
      }
      regenerateLabel={primaryActionLabel}
      regenerateTitle={primaryActionTitle ?? primaryActionLabel}
      stopRegenerateLabel={
        showGenerateResume ? "Stop Creating" : "Stop Rewriting"
      }
    />
  );
}
