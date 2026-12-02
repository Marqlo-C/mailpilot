"use client";

import { useState, type ComponentType, type ReactNode } from "react";
import { Building2, type LucideIcon } from "lucide-react";

import { AppIcon, type AppIconSize } from "@/components/ui/app-icon";
import { cn } from "@/lib/utils";
import { logoInitials } from "@/lib/utils/company-logo";

export { logoInitials } from "@/lib/utils/company-logo";

/**
 * Global squircle mark frame — single place to tune outer/inner chrome.
 * Inner radius = outer radius − padding (even concentric gutter).
 *
 * - xs → 32px (`size-8`)
 * - sm → 36px (`size-9`) — subscription cards
 * - md → 40px (`size-10`) — settings feature marks
 * - lg → 48px (`size-12`) — job cards + dialog identity marks
 * - xl → 56px (`size-14`) — large modal marks
 */
const SIZE_CONFIG = {
  xs: {
    outer: "size-8 rounded-lg p-[1px]",
    inner: "rounded-[7px]",
    text: "text-xs",
    icon: "size-3.5",
  },
  sm: {
    outer: "size-9 rounded-xl p-[1px]",
    inner: "rounded-[11px]",
    text: "text-sm",
    icon: "size-4",
  },
  md: {
    outer: "size-10 rounded-xl p-[1px]",
    inner: "rounded-[11px]",
    text: "text-base",
    icon: "size-5",
  },
  lg: {
    outer: "size-12 rounded-xl p-[1px]",
    inner: "rounded-[11px]",
    text: "text-[19px]",
    icon: "size-5",
  },
  xl: {
    outer: "size-14 rounded-2xl p-[1px]",
    inner: "rounded-[15px]",
    text: "text-2xl",
    icon: "size-6",
  },
} as const;

export type LogoFrameSize = keyof typeof SIZE_CONFIG;

const FRAME_SHADOW =
  "shadow-[0_1px_2px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.04)]";

export type LogoFrameProps = {
  size?: LogoFrameSize;
  className?: string;
  children: ReactNode;
};

/** Shared outer/inner squircle chrome. Put image, initials, or an icon inside. */
export function LogoFrame({
  size = "sm",
  className,
  children,
}: LogoFrameProps) {
  const { outer, inner } = SIZE_CONFIG[size];
  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center border border-border/50 bg-background/80",
        FRAME_SHADOW,
        outer,
        className
      )}
      aria-hidden
    >
      <div
        className={cn(
          "relative flex size-full items-center justify-center overflow-hidden bg-muted/30",
          inner
        )}
      >
        {children}
      </div>
    </div>
  );
}

export type LogoFrameIconProps = {
  icon: LucideIcon | ComponentType<{ className?: string }>;
  size?: LogoFrameSize;
  className?: string;
  iconClassName?: string;
};

const LOGO_FRAME_ICON_SIZE: Record<LogoFrameSize, AppIconSize> = {
  xs: "sm",
  sm: "md",
  md: "lg",
  lg: "lg",
  xl: "xl",
};

/** Lucide / custom icon inside {@link LogoFrame} — settings feature marks, etc. */
export function LogoFrameIcon({
  icon: Icon,
  size = "md",
  className,
  iconClassName,
}: LogoFrameIconProps) {
  return (
    <LogoFrame size={size} className={className}>
      <AppIcon
        icon={Icon}
        size={LOGO_FRAME_ICON_SIZE[size]}
        className={cn("text-muted-foreground", iconClassName)}
      />
    </LogoFrame>
  );
}

const GRADIENT_PALETTES = [
  "bg-gradient-to-b from-sky-200/90 via-[#faf9f6] to-orange-100/70 text-slate-900 dark:from-sky-900/55 dark:via-slate-900/90 dark:to-amber-950/45 dark:text-slate-100",
  "bg-gradient-to-b from-indigo-200/85 via-[#faf9f6] to-rose-100/65 text-indigo-950 dark:from-indigo-900/55 dark:via-slate-900/90 dark:to-rose-950/40 dark:text-indigo-100",
  "bg-gradient-to-b from-teal-200/85 via-[#faf9f6] to-amber-100/65 text-teal-950 dark:from-teal-900/55 dark:via-slate-900/90 dark:to-amber-950/40 dark:text-teal-100",
  "bg-gradient-to-b from-blue-200/85 via-[#faf9f6] to-violet-100/70 text-slate-900 dark:from-blue-900/55 dark:via-slate-900/90 dark:to-violet-950/45 dark:text-blue-100",
  "bg-gradient-to-b from-emerald-200/85 via-[#faf9f6] to-sky-100/70 text-emerald-950 dark:from-emerald-900/55 dark:via-slate-900/90 dark:to-sky-950/45 dark:text-emerald-100",
  "bg-gradient-to-b from-violet-200/85 via-[#faf9f6] to-amber-100/65 text-violet-950 dark:from-violet-900/55 dark:via-slate-900/90 dark:to-amber-950/40 dark:text-violet-100",
  "bg-gradient-to-b from-cyan-200/85 via-[#faf9f6] to-orange-100/65 text-cyan-950 dark:from-cyan-900/55 dark:via-slate-900/90 dark:to-orange-950/40 dark:text-cyan-100",
  "bg-gradient-to-b from-rose-200/80 via-[#faf9f6] to-sky-100/70 text-rose-950 dark:from-rose-900/50 dark:via-slate-900/90 dark:to-sky-950/45 dark:text-rose-100",
];

function getGradientClass(name: string): string {
  const clean = (name || "").trim().toLowerCase();
  let hash = 0;
  const str = clean || "company";
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % GRADIENT_PALETTES.length;
  return GRADIENT_PALETTES[index];
}

export type CompanyLogoProps = {
  src?: string | null;
  fallbackSrc?: string | null;
  name: string;
  size?: LogoFrameSize;
  className?: string;
  imageClassName?: string;
};

/**
 * Company / sender mark on {@link LogoFrame}.
 * Cascades Direct CDN → Google Favicon → gradient initials.
 * Intercepts Google's 16×16 default globe.
 */
export function CompanyLogo({
  src,
  fallbackSrc,
  name,
  size = "sm",
  className,
  imageClassName,
}: CompanyLogoProps) {
  const targetSrc = src || fallbackSrc || null;
  const [prevProps, setPrevProps] = useState({ src, fallbackSrc, name });
  const [currentSrc, setCurrentSrc] = useState<string | null>(targetSrc);
  const [failed, setFailed] = useState(false);
  const [attemptedFallback, setAttemptedFallback] = useState(false);

  if (
    prevProps.src !== src ||
    prevProps.fallbackSrc !== fallbackSrc ||
    prevProps.name !== name
  ) {
    setPrevProps({ src, fallbackSrc, name });
    setCurrentSrc(targetSrc);
    setFailed(false);
    setAttemptedFallback(false);
  }

  const handleImageError = () => {
    if (!attemptedFallback && fallbackSrc && fallbackSrc !== currentSrc) {
      setAttemptedFallback(true);
      setCurrentSrc(fallbackSrc);
    } else {
      setFailed(true);
    }
  };

  const initials = logoInitials(name);
  const { text } = SIZE_CONFIG[size];
  const gradientClass = getGradientClass(name);
  const showImage = Boolean(currentSrc) && !failed;

  return (
    <LogoFrame size={size} className={className}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={currentSrc!}
          alt=""
          className={cn("size-full bg-[#faf9f6] object-cover", imageClassName)}
          loading="lazy"
          ref={(img) => {
            // A cached image can finish loading (or failing) before hydration
            // attaches onLoad/onError, so those never fire and Google's 16×16
            // default globe sticks. Check the already-finished image directly.
            if (!img || !img.complete) return;
            if (
              img.naturalWidth === 0 ||
              (img.naturalWidth <= 16 && img.naturalHeight <= 16)
            ) {
              handleImageError();
            }
          }}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth <= 16 && img.naturalHeight <= 16) {
              handleImageError();
            }
          }}
          onError={handleImageError}
        />
      ) : initials ? (
        <span
          className={cn(
            "font-wordmark flex size-full items-center justify-center font-extrabold uppercase leading-none tracking-[-0.06em] select-none",
            text,
            gradientClass
          )}
        >
          <span className="drop-shadow-[0_1px_0_rgba(255,255,255,0.6)] dark:drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)]">
            {initials}
          </span>
        </span>
      ) : (
        <span
          className={cn(
            "flex size-full items-center justify-center select-none",
            gradientClass
          )}
        >
          <Building2 className="size-3.5 text-current opacity-85" />
        </span>
      )}
    </LogoFrame>
  );
}
