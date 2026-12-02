"use client";

import type { ComponentType } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

import { cn } from "@/lib/utils";

const ICON_SIZE_CLASS = {
  xs: "size-3",
  sm: "size-3.5",
  md: "size-4",
  lg: "size-5",
  xl: "size-6",
} as const;

export type AppIconSize = keyof typeof ICON_SIZE_CLASS;

/**
 * Optical scale overrides keyed by Lucide displayName so icons with wider or
 * tighter viewBox bounds read at consistent visual weight across all sizes.
 */
export const ICON_OPTICAL_SCALE: Record<string, string> = {
  CircleArrowUpRightExit: "scale-[0.86]",
  CircleArrowOutUpRight: "scale-[0.86]",
  ArrowUpRight: "scale-105",
  Square: "scale-95",
};

export type AppIconComponent = LucideIcon | ComponentType<{ className?: string }>;

export type AppIconProps = Omit<LucideProps, "size"> & {
  icon: AppIconComponent;
  size?: AppIconSize;
  optical?: boolean;
};

/**
 * Shared icon wrapper applying standardized sizing and per-icon optical scale
 * adjustments while preserving Lucide tree-shaking.
 */
export function AppIcon({
  icon: Icon,
  size = "sm",
  optical = true,
  className,
  ...props
}: AppIconProps) {
  const iconMeta = Icon as { displayName?: string; name?: string };
  const key = iconMeta.displayName ?? iconMeta.name;
  const opticalClass =
    optical && key ? ICON_OPTICAL_SCALE[key] : undefined;

  return (
    <Icon
      className={cn(
        "shrink-0",
        ICON_SIZE_CLASS[size],
        opticalClass,
        className
      )}
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    />
  );
}
