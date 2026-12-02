"use client";

import {
  CheckCircle2,
  CircleArrowOutUpRight,
  FilePenLine,
  Mail,
  RotateCcw,
  Send,
  Undo2,
} from "lucide-react";
import { AppIcon } from "@/components/ui/app-icon";
import { ACTION_CTA_CLUSTER_GAP_CLASSNAME } from "@/components/ui/styles/action-button-styles";
import type { OpportunityCardVariant } from "./opportunity-card-menu";
import { cn } from "@/lib/utils";

export type OpportunityCardActionsProps = {
  variant: OpportunityCardVariant;
  actionsLocked: boolean;
  canEmail?: boolean;
  validApplyUrl?: string | null;
  actionLinkLabel?: string;
  restoreLabel: string;
  primaryBtnClass: string;
  secondaryBtnClass: string;
  onMarkApplied?: () => void;
  onUnmarkApplied?: () => void;
  onReviewDraft?: () => void;
  onSendNow?: () => void;
  onRestore: () => void;
};

/**
 * Touch target ergonomics:
 * Maintains dense, crisp UI footprint across both mouse and touch devices.
 * 44px touch target is achieved via an invisible pseudo-element expansion.
 */
const TOUCH_TARGET_ACTION_CLASSNAME =
  "relative touch-manipulation before:absolute before:inset-0 before:top-1/2 before:min-h-[44px] before:w-full before:min-w-full before:-translate-y-1/2 before:content-['']";

function renderApplyLabel(label: string) {
  if (label !== "Apply") return label;
  return (
    <>
      Apply<span className="hidden lg:inline"> Now</span>
    </>
  );
}

export function OpportunityCardActions({
  variant,
  actionsLocked,
  canEmail,
  validApplyUrl,
  actionLinkLabel = "Apply",
  restoreLabel,
  primaryBtnClass,
  secondaryBtnClass,
  onMarkApplied,
  onUnmarkApplied,
  onReviewDraft,
  onSendNow,
  onRestore,
}: OpportunityCardActionsProps) {
  const primaryClass = cn(primaryBtnClass, TOUCH_TARGET_ACTION_CLASSNAME);
  const secondaryClass = cn(secondaryBtnClass, TOUCH_TARGET_ACTION_CLASSNAME);

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end",
        ACTION_CTA_CLUSTER_GAP_CLASSNAME
      )}
    >
      {/* Secondary (left of primary) */}
      {variant === "leads" ? (
        <button
          type="button"
          disabled={actionsLocked}
          onClick={onMarkApplied}
          // Phones: lives in the ⋮ menu so Apply gets the room.
          className={cn(secondaryClass, "max-[743px]:hidden")}
        >
          <AppIcon icon={CheckCircle2} size="sm" />
          <span>Mark Applied</span>
        </button>
      ) : null}

      {variant === "action" && canEmail ? (
        <button
          type="button"
          disabled={actionsLocked}
          onClick={onReviewDraft}
          // Phones: lives in the ⋮ menu so Send gets the room.
          className={cn(secondaryClass, "max-[743px]:hidden")}
        >
          <AppIcon icon={FilePenLine} size="sm" />
          <span>Edit Draft</span>
        </button>
      ) : null}

      {variant === "history" && validApplyUrl ? (
        actionsLocked ? (
          <span className={secondaryClass} aria-disabled>
            <span>Open Link</span>
            <AppIcon icon={CircleArrowOutUpRight} size="sm" />
          </span>
        ) : (
          <a
            href={validApplyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={secondaryClass}
          >
            <span>Open Link</span>
            <AppIcon icon={CircleArrowOutUpRight} size="sm" />
          </a>
        )
      ) : null}

      {/* Primary (just left of ⋮) */}
      {variant === "leads" ? (
        canEmail ? (
          <button
            type="button"
            disabled={actionsLocked}
            onClick={onReviewDraft}
            className={primaryClass}
          >
            <AppIcon icon={Mail} size="sm" />
            <span>Reply</span>
          </button>
        ) : validApplyUrl ? (
          actionsLocked ? (
            <span className={primaryClass} aria-disabled>
              <span>{renderApplyLabel("Apply")}</span>
              <AppIcon icon={CircleArrowOutUpRight} size="sm" />
            </span>
          ) : (
            <a
              href={validApplyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={primaryClass}
            >
              <span>{renderApplyLabel("Apply")}</span>
              <AppIcon icon={CircleArrowOutUpRight} size="sm" />
            </a>
          )
        ) : (
          <span className="inline-flex items-center rounded-lg border border-border/40 bg-muted/20 px-3 py-1.5 text-xs text-muted-foreground/60">
            No link detected
          </span>
        )
      ) : null}

      {variant === "applied" ? (
        <button
          type="button"
          disabled={actionsLocked}
          onClick={onUnmarkApplied}
          className={primaryClass}
        >
          <AppIcon icon={Undo2} size="sm" />
          <span>Move to Leads</span>
        </button>
      ) : null}

      {variant === "action" ? (
        canEmail ? (
          <button
            type="button"
            disabled={actionsLocked}
            onClick={onSendNow}
            className={cn(primaryClass, "cursor-paper-plane")}
          >
            <AppIcon icon={Send} size="sm" />
            <span>Send</span>
          </button>
        ) : validApplyUrl ? (
          actionsLocked ? (
            <span className={primaryClass} aria-disabled>
              <span>{renderApplyLabel(actionLinkLabel)}</span>
              <AppIcon icon={CircleArrowOutUpRight} size="sm" />
            </span>
          ) : (
            <a
              href={validApplyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={primaryClass}
            >
              <span>{renderApplyLabel(actionLinkLabel)}</span>
              <AppIcon icon={CircleArrowOutUpRight} size="sm" />
            </a>
          )
        ) : null
      ) : null}

      {variant === "history" ? (
        <button
          type="button"
          disabled={actionsLocked}
          onClick={onRestore}
          className={primaryClass}
        >
          <AppIcon icon={RotateCcw} size="sm" />
          <span>{restoreLabel}</span>
        </button>
      ) : null}
    </div>
  );
}
