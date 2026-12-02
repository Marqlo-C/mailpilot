"use client";

import * as React from "react";
import { Bot, MessageSquare, MessageSquareMore } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DASHED_BORDER_RING_PARENT_SVG_CLASSNAME,
  DASHED_OUTLINE_STROKE_CLASSNAME,
  DashedBorderRing,
} from "@/components/ui/tactile/dashed-border-ring";
import { cn } from "@/lib/utils";

export type AceNotesButtonSize = "xs" | "sm";

export type AceNotesButtonProps = Omit<
  React.ComponentPropsWithoutRef<typeof Button>,
  "size" | "variant" | "children"
> & {
  /** Whether the associated Ace notes / rationale popover is open. */
  active?: boolean;
  /** `"sm"` = `h-8 w-8` (toolbar); `"xs"` = `h-6 w-6` (card header chips). */
  size?: AceNotesButtonSize;
  label: string;
};

/**
 * Ace bot + speech-bubble trigger button with active dashed border ring.
 * Shared across ResumeDraftToolbar ("Tailoring notes") and OpportunityCard ("Why it fits").
 */
export const AceNotesButton = React.forwardRef<
  HTMLButtonElement,
  AceNotesButtonProps
>(({ active = false, size = "sm", label, className, ...props }, ref) => {
  const isCompact = size === "xs";
  const bubblePos = isCompact
    ? "-right-0.5 -top-0.5 !size-[10px]"
    : "-right-1 -top-1 !size-[14px]";

  return (
    <Button
      ref={ref}
      type="button"
      variant={active ? "secondary" : "outline"}
      size="sm"
      aria-expanded={active}
      aria-label={label}
      title={label}
      className={cn(
        "group relative overflow-visible border border-input px-0 motion-safe:active:scale-100",
        isCompact
          ? "h-6 w-6 rounded-md border-border/40 bg-card shadow-xs [&_svg]:size-[14px] [&_svg.notes-msg]:!size-[10px]"
          : "h-8 w-8 [&_svg]:size-[19px] [&_svg.notes-msg]:!size-[14px]",
        DASHED_BORDER_RING_PARENT_SVG_CLASSNAME,
        active && "border-transparent",
        className
      )}
      {...props}
    >
      <Bot strokeWidth={isCompact ? 1.65 : 1.5} aria-hidden />
      <MessageSquare
        strokeWidth={1.9}
        aria-hidden
        className={cn(
          "notes-msg pointer-events-none absolute transition-[fill] duration-150 ease-apple-snappy",
          bubblePos,
          active
            ? cn(
                "fill-secondary group-hover:fill-secondary/80",
                DASHED_OUTLINE_STROKE_CLASSNAME
              )
            : "fill-card text-foreground/40 group-hover:fill-accent"
        )}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_top_right,#000_70%,transparent_92%)] [-webkit-mask-image:linear-gradient(to_top_right,#000_70%,transparent_92%)]"
      >
        <MessageSquare
          strokeWidth={1.9}
          className={cn(
            "notes-msg absolute transition-[fill] duration-150 ease-apple-snappy",
            bubblePos,
            active
              ? cn(
                  "fill-secondary group-hover:fill-secondary/80",
                  DASHED_OUTLINE_STROKE_CLASSNAME
                )
              : "fill-card text-foreground group-hover:fill-accent"
          )}
        />
      </span>
      <MessageSquareMore
        strokeWidth={1.9}
        aria-hidden
        className={cn(
          "notes-msg pointer-events-none absolute text-foreground [&_path:first-child]:opacity-0",
          bubblePos
        )}
      />
      {active ? <DashedBorderRing cutout="top-right" /> : null}
    </Button>
  );
});

AceNotesButton.displayName = "AceNotesButton";
