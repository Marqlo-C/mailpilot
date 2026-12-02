"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { Loader } from "@/components/ui/loader";
import {
  PRIMARY_ACTION_BTN_CLASSNAME,
  PRIMARY_DESTRUCTIVE_ACTION_BTN_CLASSNAME,
} from "@/components/ui/styles/primary-action-btn";
import {
  SECONDARY_ACTION_BTN_CLASSNAME,
  SECONDARY_DESTRUCTIVE_ACTION_BTN_CLASSNAME,
} from "@/components/ui/styles/secondary-action-btn";
import { LabelTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type ActionButtonTone =
  | "primary"
  | "secondary"
  | "destructive"
  | "secondary-destructive";

const TONE_CLASSNAME: Record<ActionButtonTone, string> = {
  primary: PRIMARY_ACTION_BTN_CLASSNAME,
  secondary: SECONDARY_ACTION_BTN_CLASSNAME,
  destructive: PRIMARY_DESTRUCTIVE_ACTION_BTN_CLASSNAME,
  "secondary-destructive": SECONDARY_DESTRUCTIVE_ACTION_BTN_CLASSNAME,
};

export type ActionButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children"
> & {
  /** Visual role matching MailPilot's dialog CTA hierarchy. */
  tone?: ActionButtonTone;
  /** Replaces the leading icon with MailPilot's wave loader while in flight. */
  loading?: boolean;
  /** Optional leading Lucide icon (`h-3.5 w-3.5`). */
  icon?: LucideIcon;
  /** Optional tooltip explaining why the button is disabled (or extra context). */
  disabledReason?: string | null;
  tooltipSide?: "top" | "bottom" | "left" | "right";
  children: ReactNode;
};

/**
 * Standardized dialog/toolbar CTA button with consistent MailPilot chrome,
 * wave loading indicator, and optional disabled-reason tooltip wrapper.
 */
export function ActionButton({
  tone = "primary",
  loading = false,
  icon: Icon,
  disabledReason,
  tooltipSide = "top",
  disabled,
  className,
  type = "button",
  children,
  ...props
}: ActionButtonProps) {
  const button = (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(TONE_CLASSNAME[tone], className)}
      {...props}
    >
      {loading ? (
        <Loader size="sm" />
      ) : Icon ? (
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      ) : null}
      <span>{children}</span>
    </button>
  );

  if (disabledReason !== undefined) {
    return (
      <LabelTooltip label={disabledReason} side={tooltipSide}>
        <span className="inline-flex">{button}</span>
      </LabelTooltip>
    );
  }

  return button;
}
