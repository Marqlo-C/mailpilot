"use client";

import type { ReactNode } from "react";

import {
  COMPOSER_SPLIT_PLATE_CLASSNAME,
  COMPOSER_SPLIT_PLATE_FOCUS_CLASSNAME,
} from "@/components/ui/styles/field-chrome";
import { cn } from "@/lib/utils";

export type ComposerPlateProps = {
  /** Applies elevated border + shadow lift when the pane's editor is focused. */
  focused?: boolean;
  /** Optional settle key to trigger a subtle fade-in after busy skeletons clear. */
  settleKey?: number | string;
  className?: string;
  innerClassName?: string;
  children: ReactNode;
};

/**
 * Elevated split-composer plate with an outer shadow-preserving shell and an
 * inner `overflow-hidden rounded-lg` clip layer. Shared across Email and Resume
 * panes (and future multi-pane editors).
 */
export function ComposerPlate({
  focused = false,
  settleKey,
  className,
  innerClassName,
  children,
}: ComposerPlateProps) {
  return (
    <div
      className={cn(
        "relative flex h-full min-h-0 min-w-0 w-full max-w-full flex-col lg:min-h-0",
        COMPOSER_SPLIT_PLATE_CLASSNAME,
        focused && COMPOSER_SPLIT_PLATE_FOCUS_CLASSNAME,
        className
      )}
    >
      <div
        key={settleKey}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg",
          settleKey !== undefined &&
            "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-300",
          innerClassName
        )}
      >
        {children}
      </div>
    </div>
  );
}
