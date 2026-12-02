"use client";

import { cn } from "@/lib/utils";

export type LogoVariant = "full" | "icon" | "inverted";
export type LogoSize = "xs" | "sm" | "md" | "lg";

type LogoProps = {
  variant?: LogoVariant;
  size?: LogoSize;
  className?: string;
  /** When true, show wordmark text beside the mark for "full". */
  showWordmark?: boolean;
  priority?: boolean;
};

const SIZE_PX: Record<LogoSize, number> = {
  xs: 14,
  sm: 28,
  md: 36,
  lg: 48,
};

const SRC: Record<LogoVariant, string> = {
  full: "/logos/colored-logo-only.png",
  icon: "/logos/transparent-logo-only.png",
  inverted: "/logos/colored-logo-only.png",
};

export const WHITE_WORDMARK_SRC =
  "/logos/transparent-white-wordmark-inline.png";
export const COLORED_WORDMARK_SRC =
  "/logos/colored-logo-plus-wordmark-inline.png";

/**
 * MailPilot brand mark. Use `full` for colored mark + optional text,
 * `icon` for compact mark, `inverted` for dark surfaces / PDF headers.
 */
export function Logo({
  variant = "full",
  size = "md",
  className,
  showWordmark = variant === "full",
  priority = false,
}: LogoProps) {
  const px = SIZE_PX[size];
  const src = SRC[variant];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-2",
        variant === "inverted" && "text-white",
        className
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="MailPilot"
        width={px}
        height={px}
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        className="shrink-0 rounded-[22%] object-contain"
      />
      {showWordmark ? (
        <span
          className={cn(
            "truncate font-semibold tracking-tight",
            size === "xs" && "text-xs",
            size === "sm" && "text-sm",
            size === "md" && "text-lg",
            size === "lg" && "text-xl"
          )}
        >
          MailPilot
        </span>
      ) : null}
    </span>
  );
}

type WordmarkProps = {
  src: string;
  className?: string;
  imgClassName?: string;
  height?: number;
  priority?: boolean;
};

/**
 * Inline logo + wordmark image (wide asset, not a square mark).
 */
export function Wordmark({
  src,
  className,
  imgClassName,
  height = 32,
  priority = false,
}: WordmarkProps) {
  return (
    <span className={cn("inline-flex items-center", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="MailPilot"
        height={height}
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        className={cn("h-auto w-auto object-contain", imgClassName)}
        style={{ height }}
      />
    </span>
  );
}

/**
 * Sidebar brand: icon-only when collapsed; plane + white wordmark when expanded.
 * Heights are optically matched — each asset has different canvas padding, so the
 * plane is scaled up in a fixed squircle tile and the wordmark is rendered oversized
 * inside a clipped h-8 band so letter cap-height aligns with the plane.
 */
export function NavLogo({
  collapsed = false,
  wordmark = "desktop",
  className,
}: {
  collapsed?: boolean;
  /**
   * `desktop` — icon only below lg (sidebar drawer default).
   * `always` — plane + white wordmark at every width (phone/tablet top bar).
   */
  wordmark?: "desktop" | "always";
  className?: string;
}) {
  const planeTile = (
    <span className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={SRC.inverted}
        alt=""
        width={32}
        height={32}
        decoding="async"
        fetchPriority="high"
        aria-hidden
        className="h-full w-full scale-125 object-contain"
      />
    </span>
  );

  if (collapsed) {
    return (
      <span className={cn("inline-flex", className)} aria-label="MailPilot">
        {planeTile}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center overflow-hidden",
        className
      )}
      aria-label="Mail Pilot"
    >
      {/* Mobile / narrow: icon only (unless the wordmark is always shown) */}
      {wordmark === "desktop" ? (
        <span className="lg:hidden">{planeTile}</span>
      ) : null}

      {/* Plane + Duplet wordmark — gap-2.5 aligns with bottom account name */}
      <span
        className={cn(
          "items-center gap-2.5",
          wordmark === "always" ? "inline-flex" : "hidden lg:inline-flex"
        )}
      >
        {planeTile}

        <span className="flex h-8 shrink-0 items-center whitespace-nowrap font-wordmark text-[1.35rem] font-bold leading-none tracking-[0.01em] text-white [word-spacing:-0.06em]">
          Mail Pilot
        </span>
      </span>
    </span>
  );
}
