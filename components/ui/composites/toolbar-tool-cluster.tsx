"use client";

import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from "react";

import { LabelTooltip } from "@/components/ui/tooltip";
import {
  LIGHT_RAIL_SURFACE_BG_CLASSNAME,
  LIGHT_RAIL_SURFACE_HIGHLIGHT_BG_CLASSNAME,
} from "@/components/ui/styles/rail-surface";
import { cn } from "@/lib/utils";

/** Shared top strip chrome for composer pane toolbars (Email / Resume). */
export const PANE_TOOLBAR_STRIP_CLASSNAME =
  "relative z-20 flex w-full max-w-full shrink-0 items-center gap-2 overflow-visible rounded-t-lg border-b border-border/60 bg-card/80 px-3 py-3 text-xs backdrop-blur-sm";

/** Vertical 1px hairline separator between tool clusters inside a pane toolbar. */
export function PaneToolbarDivider({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("mx-0.5 h-4 w-px shrink-0 self-center bg-border/70", className)}
    />
  );
}

/** Shared top toolbar strip inside a {@link ComposerPlate}. */
export function PaneToolbarStrip({
  stripRef,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  stripRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={stripRef}
      className={cn(PANE_TOOLBAR_STRIP_CLASSNAME, className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Same plate language as compact {@link SegmentedControl} / light tab rail —
 * inset chips, not full-bleed icon buttons.
 */
export const TOOLBAR_TOOL_CLUSTER_CLASSNAME = cn(
  "inline-flex h-8 shrink-0 items-center gap-1 self-center overflow-visible",
  "rounded-lg border border-border p-0.5 shadow-sm",
  LIGHT_RAIL_SURFACE_BG_CLASSNAME
);

/** Compact tab-rail chip shapes (hover/active fill only — no teal edge). */
export const TOOLBAR_TOOL_CLUSTER_BTN_CLASSNAME = cn(
  "inline-flex size-6 shrink-0 items-center justify-center rounded-md",
  "text-xs font-medium text-foreground/60 shadow-none",
  "transition-all duration-150 ease-apple-snappy motion-safe:active:scale-[0.98]",
  "hover:bg-foreground/[0.06] hover:text-foreground",
  "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
  "disabled:pointer-events-none disabled:opacity-40",
  "[&_svg]:size-3.5"
);

export const TOOLBAR_TOOL_CLUSTER_BTN_ACTIVE_CLASSNAME = cn(
  LIGHT_RAIL_SURFACE_HIGHLIGHT_BG_CLASSNAME,
  "font-semibold text-foreground shadow-sm",
  "hover:bg-[hsl(var(--tab-rail-light-highlight))] hover:text-foreground"
);

export function ToolbarToolCluster({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(TOOLBAR_TOOL_CLUSTER_CLASSNAME, className)}
    >
      {children}
    </div>
  );
}

type ToolbarClusterIconButtonProps = {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  onMouseDown?: ButtonHTMLAttributes<HTMLButtonElement>["onMouseDown"];
  children: ReactNode;
  className?: string;
};

export function ToolbarClusterIconButton({
  label,
  pressed,
  disabled,
  onClick,
  onMouseDown,
  children,
  className,
}: ToolbarClusterIconButtonProps) {
  return (
    <LabelTooltip label={label} side="bottom">
      {/*
        Span wrapper: TooltipTrigger asChild must not own the button — it
        overwrites data-state / can fight pressed styles (same as tab rail).
      */}
      <span className="inline-flex">
        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          aria-pressed={pressed === true}
          className={cn(
            TOOLBAR_TOOL_CLUSTER_BTN_CLASSNAME,
            pressed === true && TOOLBAR_TOOL_CLUSTER_BTN_ACTIVE_CLASSNAME,
            className
          )}
          // Keep the editor selection/focus so mark isActive() stays correct.
          onMouseDown={(event) => {
            event.preventDefault();
            onMouseDown?.(event);
          }}
          onClick={onClick}
        >
          {children}
        </button>
      </span>
    </LabelTooltip>
  );
}
