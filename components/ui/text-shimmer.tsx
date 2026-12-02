"use client";

import type {
  ElementType,
  HTMLAttributes,
  ReactNode,
} from "react";

import {
  TEXT_SHIMMER_CYCLE_MS,
  WAVE_LOADER_HANDOFF_MS,
} from "@/lib/constants/wave-geometry";
import { cn } from "@/lib/utils";

export type TextShimmerProps = {
  as?: ElementType;
  /** Loop duration in seconds. */
  duration?: number;
  /** Gradient band width (clamped 5–45). */
  spread?: number;
  /** `"dark"` uses mint-white ink stops for dark graphite pills and sidebar flyouts. */
  surface?: "light" | "dark";
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "children">;

/**
 * prompt-kit text shimmer — gradient band sweeps loading / AI wait labels.
 *
 * MailPilot theme tokens are HSL channels (`--foreground: 210 24% 12%`), so
 * gradients must use `hsl(var(--token))` — bare `var(--token)` makes
 * `text-transparent` + `bg-clip-text` render invisible.
 */
export function TextShimmer({
  as: Component = "span",
  className,
  duration = TEXT_SHIMMER_CYCLE_MS / 1000,
  spread = 20,
  surface = "light",
  style,
  children,
  ...props
}: TextShimmerProps) {
  const dynamicSpread = Math.min(Math.max(spread, 5), 45);
  const baseStop =
    surface === "dark"
      ? "rgba(228, 247, 243, 0.52)"
      : "hsl(var(--muted-foreground))";
  const peakStop =
    surface === "dark" ? "#e4f7f3" : "hsl(var(--foreground))";
  // Peak enters letter 1 at t = 25% of `shimmer` (backgroundPosition 100%).
  // Phase-shift so arrival lands right as WaveLoader's 5th bar crests on a 2:1 cadence.
  const handoffDelaySec = WAVE_LOADER_HANDOFF_MS / 1000 - duration * 0.25;

  return (
    <Component
      className={cn(
        "inline-block bg-[length:200%_auto] bg-clip-text font-medium text-transparent motion-safe:animate-shimmer",
        className
      )}
      style={{
        backgroundImage: `linear-gradient(to right, ${baseStop} ${50 - dynamicSpread}%, ${peakStop} 50%, ${baseStop} ${50 + dynamicSpread}%)`,
        animationDuration: `${duration}s`,
        animationDelay: `${handoffDelaySec}s`,
        ...style,
      }}
      {...props}
    >
      {children}
    </Component>
  );
}
