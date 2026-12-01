"use client";

import type { ReactNode } from "react";

import { LabelTooltip } from "@/components/ui/tooltip";
import { LIGHT_RAIL_SURFACE_BG_CLASSNAME } from "@/components/ui/styles/rail-surface";
import { SCORE_PERCENT_CLASSNAME } from "@/components/ui/styles/score-percent";
import { cn } from "@/lib/utils";

/** Shared shell for job meta chips + subscription metric pills. */
export const META_CHIP_SHELL_CLASSNAME =
  "font-wordmark inline-flex h-6 shrink-0 cursor-default items-stretch overflow-hidden rounded-md border border-border/40 shadow-xs";

/** Lucide sizes for the icon rail — pass with {@link MetaChipProps.iconSize}. */
export const META_CHIP_ICON_CLASSNAME = {
  sm: "size-3 shrink-0",
  md: "size-3.5 shrink-0",
} as const;

const META_CHIP_ICON_RAIL_CLASSNAME = {
  sm: "flex w-5 shrink-0 items-center justify-center",
  md: "flex w-6 shrink-0 items-center justify-center",
} as const;

const META_CHIP_TONE_SHELL_CLASSNAME = {
  default: "",
  success: cn(
    "border-border/40 text-emerald-700 dark:border-border/40 dark:text-emerald-400",
    LIGHT_RAIL_SURFACE_BG_CLASSNAME
  ),
} as const;

export type MetaChipIconSize = keyof typeof META_CHIP_ICON_CLASSNAME;
export type MetaChipTone = keyof typeof META_CHIP_TONE_SHELL_CLASSNAME;
export type MetaChipDivider = "none" | "pipe" | "rail";

export type MetaChipProps = {
  icon?: ReactNode;
  iconClassName?: string;
  /** Place the icon rail on the leading (`"start"`) or trailing (`"end"`) edge. */
  iconPosition?: "start" | "end";
  value: ReactNode;
  valueClassName?: string;
  className?: string;
  /** Fixed width so the same badge type aligns across rows. */
  width?: string;
  /** Ellipsis when the value exceeds the pill width. */
  truncateValue?: boolean;
  title?: ReactNode;
  /** Soften fills when the parent card/row is selected. */
  selected?: boolean;
  /**
   * Icon + rail footprint. `sm` (12px) for dense subscription metrics;
   * `md` (14px) for Job Radar cards.
   */
  iconSize?: MetaChipIconSize;
  /**
   * Shell + icon hue. `success` tints the value and icon emerald.
   */
  tone?: MetaChipTone;
  /**
   * `rail` / `pipe` — tinted outer shell with a rounded white (`bg-card`) icon
   * cap curving into the value half along a hairline seam.
   * `none` — value-only (or icon without a seam).
   */
  divider?: MetaChipDivider;
};

/**
 * Compact icon+value meta chip used by Job Radar cards, draft headers, and
 * Subscriptions metrics. Prefer this over one-off pill markup so the rounded
 * icon cap, hairline seam, and shadow stay in lockstep across the app.
 */
export function MetaChip({
  icon,
  iconClassName,
  iconPosition = "start",
  value,
  valueClassName,
  className,
  width,
  truncateValue = false,
  title,
  selected = false,
  iconSize = "sm",
  tone = "default",
  divider = "none",
}: MetaChipProps) {
  const splitCap = Boolean(icon) && (divider === "rail" || divider === "pipe");
  const trailingIcon = iconPosition === "end";
  const success = tone === "success" && !selected;

  const iconEl = icon ? (
    <div
      className={cn(
        META_CHIP_ICON_RAIL_CLASSNAME[iconSize],
        splitCap
          ? cn(
              "rounded-md border-border/40",
              trailingIcon ? "border-l" : "border-r",
              selected
                ? "bg-muted/50 text-muted-foreground"
                : cn(
                    "bg-card",
                    success
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-muted-foreground/80"
                  )
            )
          : "text-current opacity-80",
        iconClassName
      )}
    >
      {icon}
    </div>
  ) : null;

  const badge = (
    <div
      className={cn(
        META_CHIP_SHELL_CLASSNAME,
        splitCap &&
          !success &&
          (selected
            ? "bg-muted/50 text-muted-foreground"
            : cn(LIGHT_RAIL_SURFACE_BG_CLASSNAME, "text-muted-foreground")),
        success && META_CHIP_TONE_SHELL_CLASSNAME.success,
        // Fixed `ch` widths must win over flex `min-width: auto` so subscription
        // metrics stay aligned to their column size.
        width ? "min-w-0" : "min-w-[44px]",
        className
      )}
      style={width ? { width, minWidth: width } : undefined}
    >
      {!trailingIcon ? iconEl : null}
      <div
        className={cn(
          "relative flex min-w-0 flex-1 items-center",
          splitCap
            ? cn("justify-center", trailingIcon ? "pl-1.5 pr-1" : "pl-1 pr-1.5")
            : cn("px-1", icon ? "justify-start" : "justify-center"),
          SCORE_PERCENT_CLASSNAME,
          "text-[11px] tracking-normal",
          !splitCap && !valueClassName && "bg-card text-foreground",
          valueClassName,
          selected &&
            (splitCap
              ? "bg-transparent text-muted-foreground"
              : "bg-muted/50 text-muted-foreground")
        )}
      >
        <span
          className={cn(
            "max-w-full min-w-0 whitespace-nowrap text-center",
            truncateValue && "truncate"
          )}
        >
          {value}
        </span>
      </div>
      {trailingIcon ? iconEl : null}
    </div>
  );

  return (
    <LabelTooltip label={title} side="top" delayDuration={200}>
      {badge}
    </LabelTooltip>
  );
}
