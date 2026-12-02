"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cog, MailCheck, Radar, SquareKanban } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { SyncTelemetry } from "@/components/features/opportunities/sync-telemetry";
import { useSyncStatus } from "@/components/layout/sync-status-provider";
import {
  SIDEBAR_TELEMETRY_OPEN_DELAY_MS,
  useSidebarFlyout,
} from "@/components/layout/sidebar-flyout-provider";
import {
  clearSidebarPageTab,
  rememberSidebarPageTab,
  sidebarTabsForHref,
  type SidebarPageTab,
} from "@/lib/utils/navigation/page-tabs";
import { BRAND_SELECTION_EDGE_CLASSNAME } from "@/components/ui/styles/brand-selection";
import {
  darkPlateClassName,
  TabCountBadge,
  tabRailInactiveTextClassName,
} from "@/components/ui/tactile/segmented-tabs";
import { LabelTooltip } from "@/components/ui/tooltip";
import type { SidebarTabCounts } from "@/lib/data";
import { cn } from "@/lib/utils";

export const SIDEBAR_NAV = [
  { href: "/", label: "Console", icon: SquareKanban },
  { href: "/subscriptions", label: "Subscriptions", icon: MailCheck },
  { href: "/jobs", label: "Job Radar", icon: Radar },
  { href: "/settings", label: "Settings", icon: Cog },
] as const;

type SidebarNavItem = (typeof SIDEBAR_NAV)[number];

export const SIDEBAR_PRIMARY_NAV = SIDEBAR_NAV.filter(
  (item) => item.href !== "/settings"
);

export const SIDEBAR_SETTINGS_NAV = SIDEBAR_NAV.filter(
  (item) => item.href === "/settings"
);

export const SECTION_TITLE_CLASS =
  "select-none pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-stone-500";

/** Compact gap under the brand row before Navigation (`px-2.5` = 10px, aligned with brand & footer). */
const SHELL_NAV_CLASS =
  "relative z-10 flex shrink-0 flex-col gap-1 px-2.5 pb-2 pt-1";

/** Same right-edge capsule as the active page mark. */
const NAV_EDGE_MARK_CLASS =
  "pointer-events-none absolute bottom-1 top-1 w-[3px] rounded-r-full";
/** `px-2.5` (10px) + `-right-[7px]` → 4px gap from highlight to 3px bar, 3px padding to sidebar edge (mirrors tab rail's 5px / 4px). */
const NAV_EDGE_MARK_EXPANDED = "-right-[7px]";
const NAV_EDGE_MARK_COLLAPSED = "-right-[7px]";

function telemetryEdgeClass(
  connected: boolean,
  syncing: boolean,
  pendingCount: number
): string {
  if (!connected) {
    return "bg-white/70 shadow-[2px_0_6px_rgba(255,255,255,0.35)]";
  }
  if (syncing) {
    return "bg-sky-300 shadow-[2px_0_6px_rgba(125,211,252,0.35)]";
  }
  if (pendingCount > 0) {
    return "bg-[#c21f10] shadow-[2px_0_6px_rgba(194,31,16,0.35)]";
  }
  return "bg-emerald-300 shadow-[2px_0_6px_rgba(110,231,183,0.35)]";
}
/** `px-2.5` on the nav. Expanded rows end this far inside the sidebar edge. */
const NAV_EDGE_PAD_PX = 10;
/** Collapsed `size-8` row, centered in the `w-[52px]` rail (`10 + 32 + 10 = 52`). */
const COLLAPSED_ICON_TO_EDGE_PX = 10;
/** Space between the sidebar edge and the popout. */
const FLYOUT_GAP_PX = 8;

/** Shared with the phone tab bar so both mark the same route active. */
export function isNavActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** True when the pointer is on (or heading to) another sidebar nav row. */
function isSidebarNavRow(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("[data-nav-href]"));
}

function pointerNavDestination(
  relatedTarget: EventTarget | null,
  clientX: number,
  clientY: number
): Element | null {
  if (relatedTarget instanceof Element) return relatedTarget;
  return document.elementFromPoint(clientX, clientY);
}

function tabCount(
  counts: SidebarTabCounts,
  href: string,
  value: string
): number | null {
  if (href === "/jobs") {
    if (
      value === "leads" ||
      value === "applied" ||
      value === "action" ||
      value === "history"
    ) {
      return counts.jobs[value];
    }
  }
  if (href === "/subscriptions") {
    if (value === "active" || value === "archive") {
      return counts.subscriptions[value];
    }
  }
  return null;
}

export function SidebarNav({
  collapsed,
  activeAccountId,
  items,
  tabCounts,
  title,
  className,
  isDev,
}: {
  collapsed: boolean;
  activeAccountId: string | null;
  items: readonly SidebarNavItem[];
  tabCounts: SidebarTabCounts;
  title?: string;
  className?: string;
  isDev?: boolean;
}) {
  const isDevResolved = isDev ?? process.env.NODE_ENV === "development";
  const pathname = usePathname();
  const { isSyncing, pendingCount } = useSyncStatus();
  const {
    open: flyout,
    isOpen,
    openNow,
    scheduleOpen,
    scheduleClose,
    cancelScheduledOpen,
    cancelScheduledClose,
    closeNow,
  } = useSidebarFlyout();
  const telemetryTimerRef = useRef<number | null>(null);

  function cancelTelemetryOpen() {
    if (telemetryTimerRef.current === null) return;
    window.clearTimeout(telemetryTimerRef.current);
    telemetryTimerRef.current = null;
  }

  function scheduleTelemetryOpen() {
    cancelTelemetryOpen();
    telemetryTimerRef.current = window.setTimeout(() => {
      telemetryTimerRef.current = null;
      openNow({ kind: "telemetry" });
    }, SIDEBAR_TELEMETRY_OPEN_DELAY_MS);
  }

  useEffect(() => () => cancelTelemetryOpen(), []);

  function resumeTabFlyout(next: EventTarget | null, from: Element) {
    const row = from.closest("[data-sidebar-tab-menu]");
    if (!row || !(next instanceof Node) || !row.contains(next)) return;
    const href = row.getAttribute("data-nav-href");
    if (!href) return;
    // Snap back to tabs when leaving telemetry onto the Job Radar row.
    if (isOpen({ kind: "telemetry" })) {
      openNow({ kind: "nav", href });
      return;
    }
    scheduleOpen({ kind: "nav", href });
  }

  useEffect(() => {
    if (flyout?.kind !== "nav") return;
    if (isNavActive(pathname, flyout.href)) closeNow();
  }, [pathname, flyout, closeNow]);

  return (
    <nav
      className={cn(SHELL_NAV_CLASS, className)}
      onClick={(event) => event.stopPropagation()}
    >
      {title ? (
        <span
          aria-hidden={collapsed}
          className={cn(
            SECTION_TITLE_CLASS,
            "overflow-hidden whitespace-nowrap px-2 transition-[opacity,max-height,padding] duration-300 ease-apple-sheet",
            collapsed ? "max-h-0 py-0 opacity-0" : "max-h-7 opacity-100"
          )}
        >
          {title}
        </span>
      ) : null}
      {items.map((item) => {
        const active = isNavActive(pathname, item.href);
        const tabs = sidebarTabsForHref(item.href, isDevResolved);
        const showTabs = !active && tabs.length > 0;
        const open = showTabs && isOpen({ kind: "nav", href: item.href });
        const railOpen = isOpen({ kind: "telemetry" }) && item.href === "/jobs";
        const showJobRadarStatus = item.href === "/jobs";
        const Icon = item.icon;
        return (
          <div
            key={item.href}
            className="group/nav"
            data-sidebar-tab-menu={showTabs ? "" : undefined}
            data-nav-href={item.href}
            onPointerEnter={() => {
              // Always kill a neighbor's close — the 4px row gap used to let
              // leave→close win before this enter ran (or after, if order flipped).
              cancelScheduledClose();
              if (!showTabs) {
                cancelScheduledOpen();
                // Landed on a non-menu row (active page / Console) — grace dismiss.
                scheduleClose();
                return;
              }
              if (isOpen({ kind: "nav", href: item.href })) {
                cancelScheduledOpen();
                return;
              }
              // Telemetry → same-row tabs: open immediately so switching feels even.
              if (
                showJobRadarStatus &&
                isOpen({ kind: "telemetry" })
              ) {
                cancelScheduledOpen();
                openNow({ kind: "nav", href: item.href });
                return;
              }
              // Same short dwell as quick actions — skimming Subscriptions en
              // route to the Job Radar flyout must not steal the menu.
              scheduleOpen(
                { kind: "nav", href: item.href },
                SIDEBAR_TELEMETRY_OPEN_DELAY_MS
              );
            }}
            onPointerLeave={(event) => {
              const next = event.relatedTarget;
              if (
                next instanceof Node &&
                event.currentTarget.contains(next)
              ) {
                return;
              }
              const dest = pointerNavDestination(
                next,
                event.clientX,
                event.clientY
              );
              // Crossing to another row or an open flyout: abort this row's
              // pending open (don't steal) and don't arm close — destination owns it.
              if (
                dest &&
                !event.currentTarget.contains(dest) &&
                (isSidebarNavRow(dest) ||
                  dest.closest("[data-sidebar-flyout]"))
              ) {
                cancelScheduledOpen();
                return;
              }
              scheduleClose();
            }}
          >
            <div
              className={cn(
                "relative flex h-8 w-full items-center rounded-lg transition-colors duration-150",
                active
                  ? "bg-[hsl(var(--sidebar-highlight))] text-[#e4f7f3] hover:bg-[hsl(var(--sidebar-highlight))]"
                  : "hover:bg-white/10",
                open && "bg-white/10"
              )}
            >
              {active && !collapsed && item.href !== "/jobs" ? (
                <span
                  className={cn(
                    NAV_EDGE_MARK_CLASS,
                    NAV_EDGE_MARK_EXPANDED,
                    BRAND_SELECTION_EDGE_CLASSNAME
                  )}
                  aria-hidden="true"
                />
              ) : null}
              {showJobRadarStatus ? (
                <span
                  className={cn(
                    NAV_EDGE_MARK_CLASS,
                    collapsed
                      ? NAV_EDGE_MARK_COLLAPSED
                      : NAV_EDGE_MARK_EXPANDED,
                    telemetryEdgeClass(
                      Boolean(activeAccountId),
                      isSyncing,
                      pendingCount
                    )
                  )}
                  aria-hidden="true"
                />
              ) : null}
              <div className="absolute inset-0 flex items-center overflow-hidden rounded-lg">
                <LabelTooltip
                  label={collapsed && !showTabs ? item.label : null}
                  side="right"
                >
                  <Link
                    href={item.href}
                    onClick={() => {
                      clearSidebarPageTab();
                      closeNow();
                    }}
                    className="flex h-full w-full items-center gap-3 pl-2 pr-3"
                  >
                    <span className="relative grid size-4 shrink-0 place-items-center">
                      <Icon
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          active
                            ? "text-[#e4f7f3]"
                            : open
                              ? "text-[#e4f7f3]"
                              : "text-[#e4f7f3]/60 group-hover/nav:text-[#e4f7f3]"
                        )}
                      />
                    </span>
                    <span
                      aria-hidden={collapsed}
                      className={cn(
                        "whitespace-nowrap text-[13px] font-medium tracking-normal transition-[opacity,transform] duration-300 ease-apple-sheet",
                        collapsed
                          ? "pointer-events-none -translate-x-1.5 opacity-0"
                          : "translate-x-0 opacity-100",
                        active
                          ? "font-semibold text-[#e4f7f3]"
                          : cn(
                              tabRailInactiveTextClassName.dark,
                              "group-hover/nav:text-[#e4f7f3]"
                            )
                      )}
                    >
                      {item.label}
                    </span>
                  </Link>
                </LabelTooltip>
              </div>
              {showJobRadarStatus ? (
                <div
                  data-telemetry-edge=""
                  className={cn(
                    // Small target on the colored capsule only. z above the
                    // tab-flyout bridge (z-130) so menu → mark can hit it.
                    "absolute top-1 bottom-1 z-[140] -right-[10px] w-2.5"
                  )}
                  onPointerEnter={(event) => {
                    const from = event.relatedTarget;
                    const fromJobsButton =
                      from instanceof Element &&
                      Boolean(from.closest("[data-nav-href='/jobs']")) &&
                      !from.closest("[data-sidebar-flyout]");

                    // Row button → tab menu: ignore this band so tabs stay open.
                    if (
                      fromJobsButton &&
                      isOpen({ kind: "nav", href: item.href })
                    ) {
                      return;
                    }

                    cancelScheduledOpen();
                    cancelScheduledClose();
                    scheduleTelemetryOpen();
                  }}
                  onPointerLeave={(event) => {
                    cancelTelemetryOpen();
                    const next = event.relatedTarget;
                    if (
                      next instanceof Node &&
                      event.currentTarget.contains(next)
                    ) {
                      return;
                    }
                    if (
                      next instanceof Element &&
                      next.closest("[data-sidebar-flyout='telemetry']")
                    ) {
                      return;
                    }
                    // Crossing onward into the tab menu — leave tabs alone.
                    if (
                      next instanceof Element &&
                      next.closest("[data-sidebar-flyout='nav-tabs']")
                    ) {
                      return;
                    }
                    if (!isOpen({ kind: "telemetry" })) return;
                    scheduleClose();
                    resumeTabFlyout(next, event.currentTarget);
                  }}
                />
              ) : null}
              {open ? (
                <TabFlyout
                  href={item.href}
                  tabs={tabs}
                  tabCounts={tabCounts}
                  collapsed={collapsed}
                  onPick={() => closeNow()}
                />
              ) : null}
              {showJobRadarStatus && railOpen ? (
                <SidebarFlyout
                  collapsed={collapsed}
                  marker="telemetry"
                  onPointerLeave={(event) => {
                    const next = event.relatedTarget;
                    if (
                      next instanceof Element &&
                      next.closest("[data-telemetry-edge]")
                    ) {
                      return;
                    }
                    scheduleClose();
                    resumeTabFlyout(next, event.currentTarget);
                  }}
                >
                  <SyncTelemetry
                    connected={Boolean(activeAccountId)}
                    surface="sidebar"
                    panel
                    className="shrink-0"
                  />
                </SidebarFlyout>
              ) : null}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

export function SidebarFlyout({
  collapsed,
  children,
  marker,
  onPointerLeave,
  className,
}: {
  collapsed: boolean;
  children: ReactNode;
  marker?: string;
  onPointerLeave?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  const edge =
    (collapsed ? COLLAPSED_ICON_TO_EDGE_PX : NAV_EDGE_PAD_PX) + FLYOUT_GAP_PX;

  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const margin = 12;
    let next = 0;
    if (rect.bottom > window.innerHeight - margin) {
      next -= rect.bottom - (window.innerHeight - margin);
    }
    if (rect.top + next < margin) {
      next += margin - (rect.top + next);
    }
    if (next !== 0) setShift(next);
  }, [children]);

  return (
    <div
      ref={rootRef}
      data-sidebar-flyout={marker}
      className="absolute z-[130]"
      style={{
        left: `calc(100% + ${edge}px)`,
        top: "50%",
        transform: `translateY(calc(-50% + ${shift}px))`,
      }}
      onPointerLeave={onPointerLeave}
    >
      <div className="absolute inset-y-0 right-full" style={{ width: edge }} />
      <div
        className={cn(
          "flex w-max flex-col gap-1 rounded-2xl p-1.5",
          darkPlateClassName,
          className
        )}
      >
        {children}
      </div>
    </div>
  );
}

function TabFlyout({
  href,
  tabs,
  tabCounts,
  collapsed,
  onPick,
}: {
  href: string;
  tabs: readonly SidebarPageTab[];
  tabCounts: SidebarTabCounts;
  collapsed: boolean;
  onPick: () => void;
}) {
  const { cancelScheduledClose } = useSidebarFlyout();

  function keepOpenIfMovingToTelemetry(
    event: ReactPointerEvent<HTMLDivElement>
  ) {
    const next = event.relatedTarget;
    const onEdge =
      (next instanceof Element && next.closest("[data-telemetry-edge]")) ||
      document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest("[data-telemetry-edge]");
    // Hold the tab menu open while the status-capsule dwell runs.
    if (onEdge) cancelScheduledClose();
  }

  return (
    <SidebarFlyout
      collapsed={collapsed}
      marker="nav-tabs"
      onPointerLeave={keepOpenIfMovingToTelemetry}
    >
      {tabs.map((tab) => {
        const count = tabCount(tabCounts, href, tab.value);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.value}
            href={href}
            onClick={() => {
              rememberSidebarPageTab(href, tab.value);
              onPick();
            }}
            className="flex h-9 items-center justify-between gap-3 whitespace-nowrap rounded-xl px-3 text-[13px] font-medium tracking-normal text-[#e4f7f3]/60 transition-colors duration-150 hover:bg-white/10 hover:text-[#e4f7f3]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon className="size-3.5 shrink-0 opacity-80" aria-hidden />
              <span className="truncate">{tab.label}</span>
            </span>
            {count != null ? <TabCountBadge count={count} /> : null}
          </Link>
        );
      })}
    </SidebarFlyout>
  );
}
