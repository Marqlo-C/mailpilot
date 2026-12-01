"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { BRAND_SELECTION_EDGE_BEFORE_CLASSNAME } from "@/components/ui/styles/brand-selection";
import { LIGHT_RAIL_SURFACE_BG_CLASSNAME } from "@/components/ui/styles/rail-surface";
import {
  persistTabRail,
  readTabRail,
  type TabRailVariant,
} from "@/lib/utils/ui/tab-rail-preference";
import { cn } from "@/lib/utils";

/** Shared segmented tab rail used on Job Radar and Subscriptions. */

/** Full shell column — matches filter toolbar; listing/meta stay on `max-w-6xl`. */
export const tabRailRowClassName =
  "mb-4 flex w-full flex-wrap items-center justify-between gap-3";

/**
 * Sticky command deck. On tablet portrait (and mobile) it sticks under the
 * h-14 (3.5rem) top bar at `top-14` (or `top-11` on short landscape viewports). On desktop (`lg:`)
 * the top bar is hidden and the command deck sticks at `top-0`.
 */
export const commandDeckClassName =
  "scroll-edge-out sticky flow-root top-14 [@media(max-height:520px)]:top-11 z-30 -mx-4 -mt-4 rounded-b-2xl bg-canvas-fixed px-4 pt-4 min-[744px]:-mx-6 min-[744px]:px-6 lg:top-0 lg:-mt-[9px] lg:pt-1";

/** Rail, Sync, toolbar, and full-deck bodies share this outer column. */
export const commandDeckColumnClassName =
  "mx-auto w-[calc(100%-16px)] sm:w-[calc(100%-24px)] md:w-[calc(100%-32px)]";

/**
 * Listing under the sticky deck. Stays below `.scroll-edge-out`’s fade
 * padding so cards aren’t masked at rest. Strictly inset vs the wider rail/toolbar column across all viewports.
 */
export const commandDeckBodyClassName =
  "relative z-0 mx-auto w-[calc(100%-36px)] sm:w-[calc(100%-48px)] md:w-[calc(100%-56px)] max-w-6xl";

/** Body aligned to the rail + action / toolbar column (Settings). */
export const commandDeckWideBodyClassName = cn(
  "relative z-0",
  commandDeckColumnClassName
);

/** Rail → toolbar gap when the rail row uses `mb-0` (matches `.scroll-edge-out` fade). */
const COMMAND_DECK_STACK_GAP = "space-y-2.5";

export function CommandDeckFrame({
  rail,
  toolbar = null,
  bodyWidth = "listing",
  children,
}: {
  rail: ReactNode;
  /** Filter toolbar rendered with the rail so it is in the first paint. */
  toolbar?: ReactNode;
  /**
   * `listing` — max-w-6xl (Job Radar / Subscriptions cards).
   * `deck` — same width as the tab rail + top actions column (Settings).
   */
  bodyWidth?: "listing" | "deck";
  children: ReactNode;
}) {
  return (
    <>
      <header className={commandDeckClassName}>
        <div
          className={cn(commandDeckColumnClassName, COMMAND_DECK_STACK_GAP)}
        >
          {rail}
          {toolbar}
        </div>
      </header>
      <div
        className={
          bodyWidth === "deck"
            ? commandDeckWideBodyClassName
            : commandDeckBodyClassName
        }
      >
        {children}
      </div>
      <CommandDeckBottomCutoff bodyWidth={bodyWidth} />
    </>
  );
}

/**
 * Bottom scroll cutoff that lifts the card stream entry threshold off the
 * bottom of the screen and curves upward at the edges mirroring the
 * rounded-2xl (16px) corners of the cards, without drawing a hard visible
 * container or solid box around the area.
 */
export function CommandDeckBottomCutoff({
  bodyWidth = "listing",
}: {
  bodyWidth?: "listing" | "deck";
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none sticky bottom-0 z-20 -mx-4 -mb-6 flex flex-col select-none min-[744px]:-mx-6 min-[744px]:-mb-8"
    >
      {/* 16px corner row: curves up at the outer edges of the card column */}
      <div className="flex w-full items-end h-4">
        {/* Left canvas wing outside card column */}
        <div className="flex-1 h-full bg-canvas-fixed" />

        {/* Center column aligned exactly to the cards */}
        <div
          className={cn(
            "relative flex items-end h-full shrink-0",
            bodyWidth === "deck"
              ? "w-[calc(100%-16px)] sm:w-[calc(100%-24px)] md:w-[calc(100%-32px)]"
              : "w-[calc(100%-36px)] sm:w-[calc(100%-48px)] md:w-[calc(100%-56px)] max-w-6xl"
          )}
        >
          {/* Bottom-left curve: curves UP into the card column mirroring card corner */}
          <div
            className="size-4 shrink-0 bg-canvas-fixed"
            style={{
              maskImage:
                "radial-gradient(circle 16px at 16px 0, transparent 0, transparent 15.5px, black 16.5px)",
              WebkitMaskImage:
                "radial-gradient(circle 16px at 16px 0, transparent 0, transparent 15.5px, black 16.5px)",
            }}
          />

          {/* Open center where cards show through */}
          <div className="flex-1 h-full" />

          {/* Bottom-right curve: curves UP into the card column mirroring card corner */}
          <div
            className="size-4 shrink-0 bg-canvas-fixed"
            style={{
              maskImage:
                "radial-gradient(circle 16px at 0 0, transparent 0, transparent 15.5px, black 16.5px)",
              WebkitMaskImage:
                "radial-gradient(circle 16px at 0 0, transparent 0, transparent 15.5px, black 16.5px)",
            }}
          />
        </div>

        {/* Right canvas wing outside card column */}
        <div className="flex-1 h-full bg-canvas-fixed" />
      </div>

      {/* Base cutoff band lifting the scroll area 8px off the bottom of the viewport */}
      <div className="h-2 w-full bg-canvas-fixed" />
    </div>
  );
}

/** Inactive tab label. Unselected sidebar pages use the same ink. */
export const tabRailInactiveTextClassName = {
  light: "text-foreground/60",
  dark: "text-[#e4f7f3]/60",
} as const;

/** Light rail — near-white plate above the page, white selected chip, same teal edge. */
export const lightRailListClassName = cn(
  "inline-flex h-auto w-auto max-w-full items-center justify-start gap-2.5 self-start overflow-x-auto overscroll-x-contain no-scrollbar scroll-smooth [-webkit-overflow-scrolling:touch] rounded-xl border border-border p-1 pr-3 text-foreground/60 shadow-md",
  LIGHT_RAIL_SURFACE_BG_CLASSNAME
);

export const lightRailTriggerClassName = cn(
  "group relative inline-flex shrink-0 whitespace-nowrap items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium shadow-none transition-all duration-150 ease-apple-snappy motion-safe:active:scale-[0.98] data-[state=active]:bg-[hsl(var(--tab-rail-light-highlight))] data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-sm data-[state=inactive]:hover:bg-foreground/[0.06] data-[state=inactive]:hover:text-foreground",
  BRAND_SELECTION_EDGE_BEFORE_CLASSNAME,
  tabRailInactiveTextClassName.light
);

/** Solid navy plate shared by the sidebar and the dark tab rail. */
export const darkPlateClassName =
  "border border-white/10 bg-[hsl(var(--sidebar-panel))] shadow-md";

/** Dark rail — same solid plate as the sidebar, with mint labels. */
export const darkRailListClassName = cn(
  "inline-flex h-auto w-auto max-w-full items-center justify-start gap-2.5 self-start overflow-x-auto overscroll-x-contain no-scrollbar scroll-smooth [-webkit-overflow-scrolling:touch] rounded-xl p-1 pr-3 text-[#e4f7f3]",
  darkPlateClassName
);

export const darkRailTriggerClassName = cn(
  "group relative inline-flex shrink-0 whitespace-nowrap items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium shadow-none transition-all duration-150 ease-apple-snappy motion-safe:active:scale-[0.98] data-[state=active]:bg-[hsl(var(--sidebar-highlight))] data-[state=active]:font-semibold data-[state=active]:text-[#e4f7f3] data-[state=inactive]:hover:bg-white/10 data-[state=inactive]:hover:text-[#e4f7f3]",
  BRAND_SELECTION_EDGE_BEFORE_CLASSNAME,
  tabRailInactiveTextClassName.dark
);

const TabRailContext = createContext<{
  variant: TabRailVariant;
  setVariant: (next: TabRailVariant) => void;
  accountId: string | null;
} | null>(null);

const useClientLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

function applyTabRailDataset(variant: TabRailVariant) {
  if (typeof document === "undefined") return;
  if (variant === "dark") {
    document.documentElement.dataset.mpTabRail = "dark";
  } else {
    document.documentElement.removeAttribute("data-mp-tab-rail");
  }
}

export function TabRailProvider({
  accountId,
  initialVariant,
  children,
}: {
  accountId: string | null;
  initialVariant?: TabRailVariant;
  children: ReactNode;
}) {
  const [variant, setVariantState] = useState<TabRailVariant>(
    () => initialVariant ?? (accountId ? readTabRail(accountId) : "light")
  );

  useClientLayoutEffect(() => {
    if (!accountId) {
      setVariantState("light");
      applyTabRailDataset("light");
      return;
    }
    const current = readTabRail(accountId);
    setVariantState((prev) => (prev === current ? prev : current));
    applyTabRailDataset(current);
  }, [accountId]);

  const setVariant = useCallback(
    (next: TabRailVariant) => {
      setVariantState(next);
      applyTabRailDataset(next);
      if (accountId) persistTabRail(accountId, next);
    },
    [accountId]
  );

  const value = useMemo(
    () => ({ variant, setVariant, accountId }),
    [variant, setVariant, accountId]
  );

  return (
    <TabRailContext.Provider value={value}>{children}</TabRailContext.Provider>
  );
}

export function useTabRail() {
  const context = useContext(TabRailContext);
  if (!context) {
    throw new Error("useTabRail must be used within TabRailProvider");
  }
  return context;
}

export function useTabRailClasses() {
  const { variant } = useTabRail();
  return variant === "dark"
    ? {
        listClassName: darkRailListClassName,
        triggerClassName: darkRailTriggerClassName,
      }
    : {
        listClassName: lightRailListClassName,
        triggerClassName: lightRailTriggerClassName,
      };
}

/** Base pill chrome for tab counts and toolbar number fields. */
export const TAB_COUNT_BADGE_CLASSNAME =
  "font-wordmark rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums bg-[hsl(var(--tab-rail-chip))] text-foreground/80";

type TabCountBadgeProps = {
  count: number;
  className?: string;
  /** Optional suffix (e.g. "%" for Fit Score threshold). */
  suffix?: string;
};

/** Compact count chip. Selected and unselected tabs share this color. */
export function TabCountBadge({
  count,
  className,
  suffix,
}: TabCountBadgeProps) {
  return (
    <span className={cn(TAB_COUNT_BADGE_CLASSNAME, className)}>
      {count}
      {suffix}
    </span>
  );
}

export type SegmentedControlOption<T extends string> = {
  value: T;
  label: ReactNode;
};

type SegmentedControlSize = "xs" | "sm" | "md";

type SegmentedControlSharedProps<T extends string> = {
  options: readonly SegmentedControlOption<T>[];
  /** Accessible name for the group. */
  label: string;
  disabled?: boolean;
  /**
   * `xs` — same h-8 shell as `sm`, tighter label padding.
   * `sm` — dense toolbar chips (Ace Email/Resume).
   * `md` — full tab-rail language (settings appearance, etc.).
   */
  size?: SegmentedControlSize;
  className?: string;
};

type SegmentedControlSingleProps<T extends string> =
  SegmentedControlSharedProps<T> & {
    /** Exclusive selection (default). */
    multiple?: false;
    value: T;
    onChange: (next: T) => void;
  };

type SegmentedControlMultipleProps<T extends string> =
  SegmentedControlSharedProps<T> & {
    /** Independent chip presses — any subset may be active (bold+italic, …). */
    multiple: true;
    value: readonly T[];
    onChange: (next: T[]) => void;
  };

export type SegmentedControlProps<T extends string> =
  | SegmentedControlSingleProps<T>
  | SegmentedControlMultipleProps<T>;

/**
 * Compact control that reuses the light/dark tab-rail chip language so
 * toolbars match Jobs/Settings rails instead of ad-hoc border pills.
 *
 * Single mode is a radiogroup; `multiple` is a toggle group (aria-pressed).
 */
export function SegmentedControl<T extends string>(
  props: SegmentedControlProps<T>
) {
  const {
    options,
    label,
    disabled = false,
    size = "md",
    className,
    multiple = false,
    value,
    onChange,
  } = props;
  const tabRail = useTabRailClasses();
  // Compact controls sit on light dialog/toolbar chrome — always match the
  // light zoom/rail language, never the dark Jobs/Settings page rail.
  const isCompact = size === "xs" || size === "sm";
  const listClassName = isCompact
    ? lightRailListClassName
    : tabRail.listClassName;
  const triggerClassName = isCompact
    ? lightRailTriggerClassName
    : tabRail.triggerClassName;

  const isActive = (optionValue: T) =>
    multiple
      ? (value as readonly T[]).includes(optionValue)
      : (value as T) === optionValue;

  return (
    <div
      className={cn(
        listClassName,
        // Dense rails: same h-8 shell; xs only tightens trigger label padding.
        isCompact &&
          "h-8 max-w-none gap-2 overflow-visible rounded-lg p-0.5 pr-2.5 shadow-sm",
        className
      )}
      // Compact dialog controls must stay light — omit data-mp-tab-rail so
      // html[data-mp-tab-rail=dark] CSS does not force the navy page rail.
      {...(!isCompact ? { "data-mp-tab-rail": "" } : {})}
      role={multiple ? "group" : "radiogroup"}
      aria-label={label}
    >
      {options.map((option) => {
        const active = isActive(option.value);
        return (
          <button
            key={option.value}
            type="button"
            role={multiple ? "button" : "radio"}
            aria-checked={multiple ? undefined : active}
            aria-pressed={multiple ? active : undefined}
            data-state={active ? "active" : "inactive"}
            className={cn(
              triggerClassName,
              "disabled:pointer-events-none disabled:opacity-50",
              isCompact &&
                "py-1 text-xs data-[state=active]:before:-right-1.5",
              size === "xs" && "px-1.5",
              size === "sm" && "px-2"
            )}
            disabled={disabled}
            // Keep contenteditable / TipTap selection when used in draft toolbars.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (disabled) return;
              if (multiple) {
                const selected = value as readonly T[];
                const next = selected.includes(option.value)
                  ? selected.filter((entry) => entry !== option.value)
                  : [...selected, option.value];
                (onChange as (next: T[]) => void)(next);
                return;
              }
              (onChange as (next: T) => void)(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
