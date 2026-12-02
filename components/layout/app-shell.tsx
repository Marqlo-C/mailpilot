"use client";

import Link from "next/link";
import {
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useEffect } from "react";

import { Logo, NavLogo } from "@/components/brand/logo";
import { AccountSwitcher } from "@/components/layout/account-switcher";
import { AuroraBackground } from "@/components/layout/aurora-background";
import { GlobalSyncTracker } from "@/components/layout/global-sync-tracker";
import { SidebarNav, SIDEBAR_PRIMARY_NAV, SIDEBAR_SETTINGS_NAV } from "@/components/layout/sidebar-nav";
import {
  SidebarCollapseProvider,
  useSidebarCollapse,
} from "@/components/layout/sidebar-collapse-provider";
import { SidebarFlyoutProvider } from "@/components/layout/sidebar-flyout-provider";
import { SidebarQuickActions } from "@/components/layout/sidebar-quick-actions";
import { TabletNavDrawer } from "@/components/layout/tablet-nav-drawer";
import { SyncStatusProvider } from "@/components/layout/sync-status-provider";
import { BulkActionsOpenProvider } from "@/components/ui/composites/bulk-actions-flyout";
import { TabRailProvider, darkPlateClassName } from "@/components/ui/tactile/segmented-tabs";
import { RailActionProvider } from "@/components/ui/rail-action";
import { ToolbarThemeProvider } from "@/components/ui/toolbar-theme";
import { SyncTelemetry } from "@/components/features/opportunities/sync-telemetry";
import { AppToaster } from "@/components/ui/app-toaster";
import { cn } from "@/lib/utils";
import type { AccountSummary, SidebarTabCounts } from "@/lib/data";
import type { ServerUiPreferences } from "@/lib/utils/ui/ui-preferences-server";

/** Mobile and portrait tablet top bar. Desktop pages no longer share this band. Compacts to h-11 on short landscape viewports. */
const SHELL_TOP_BAND_CLASS =
  "flex h-14 [@media(max-height:520px)]:h-11 shrink-0 items-center";

/**
 * Brand row at the top of the sidebar (`p-2.5` = 10px inset with `size-8` logo frame).
 */
const SHELL_BRAND_ROW_CLASS = "flex items-center p-2.5";

const SHELL_HAIRLINE_CLASS = "mx-3 border-b border-white/[0.06]";

/**
 * Desktop top padding is canceled by the command deck. The deck then
 * drops the tab rail 4px under the sidebar's top.
 */
/** Wider than listing `max-w-[76rem]` so tab rail, Sync, and filter toolbar share one outer column. */
const SHELL_MAIN_CLASS =
  "mp-shell-main mx-auto w-full max-w-[83.2rem] flex-1 px-4 pt-4 pb-6 min-[744px]:px-6 min-[744px]:pb-8 lg:pt-[9px]";

import {
  parkExtensionNodesOutsideBodyBeforeHydration,
  restoreParkedExtensionNodesToBody,
} from "@/instrumentation-client";

const APP_SHELL_ROOT_ID = "mailpilot-app-shell";

/**
 * Rendered inside `<head>` in `RootLayout` so React hydrates and executes this
 * client component while the hydration cursor is still in `<head>`, BEFORE React
 * steps into `<body>` and latches `document.body.firstChild`.
 */
export function PreHydrationExtensionGuard() {
  if (typeof document !== "undefined") {
    parkExtensionNodesOutsideBodyBeforeHydration();
  }
  return null;
}

type AppShellProps = {
  accounts: AccountSummary[];
  activeAccountId: string | null;
  activeEmail: string | null;
  initialIsSyncing?: boolean;
  initialPendingClassificationCount?: number;
  initialUiPreferences?: ServerUiPreferences;
  tabCounts: SidebarTabCounts;
  isDev?: boolean;
  children: React.ReactNode;
};

export function AppShell(props: AppShellProps) {
  if (typeof document !== "undefined") {
    parkExtensionNodesOutsideBodyBeforeHydration();
  }
  return (
    <SidebarCollapseProvider>
      <AppShellInner {...props} />
    </SidebarCollapseProvider>
  );
}

function AppShellInner({
  accounts,
  activeAccountId,
  activeEmail,
  initialIsSyncing = false,
  initialPendingClassificationCount = 0,
  initialUiPreferences,
  tabCounts,
  isDev,
  children,
}: AppShellProps) {
  const { collapsed, setCollapsed, toggleSidebar, setTabletDrawerOpen } =
    useSidebarCollapse();
  /** Desktop sidebar widths: expanded w-64 (256px), collapsed w-[52px]. */
  const sidebarWidthPx = collapsed ? 52 : 256;
  /** Left float inset (ml equivalent). Content centering starts after this gap. */
  const sidebarOffsetPx = sidebarWidthPx + 6;

  useEffect(() => {
    restoreParkedExtensionNodesToBody();
    const root = document.documentElement;
    const sync = () => {
      const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
      root.style.setProperty(
        "--app-sidebar-width",
        isDesktop ? `${sidebarOffsetPx}px` : "0px"
      );
    };
    sync();
    const mqDesktop = window.matchMedia("(min-width: 1024px)");
    mqDesktop.addEventListener("change", sync);
    return () => {
      mqDesktop.removeEventListener("change", sync);
      root.style.removeProperty("--app-sidebar-width");
    };
  }, [sidebarOffsetPx]);

  return (
    <SyncStatusProvider
      accountId={activeAccountId}
      initialIsSyncing={initialIsSyncing}
      initialPendingClassificationCount={initialPendingClassificationCount}
    >
    <BulkActionsOpenProvider>
    <TabRailProvider
      accountId={activeAccountId}
      initialVariant={initialUiPreferences?.tabRail}
    >
    <RailActionProvider
      accountId={activeAccountId}
      initialVariant={initialUiPreferences?.railAction}
    >
    <ToolbarThemeProvider
      accountId={activeAccountId}
      initialVariant={initialUiPreferences?.toolbar}
    >
    <SidebarFlyoutProvider>
    <div
      id={APP_SHELL_ROOT_ID}
      className="flex h-dvh min-h-0 flex-col overflow-hidden min-[744px]:flex-row lg:p-1.5"
    >
      <AuroraBackground />
      <GlobalSyncTracker />
      <AppToaster />

      {/* Off-canvas sidebar drawer for tablet portrait (744px to 1023px) */}
      <TabletNavDrawer
        accounts={accounts}
        activeAccountId={activeAccountId}
        activeEmail={activeEmail}
        tabCounts={tabCounts}
        isDev={isDev}
      />

      {/* Desktop persistent sidebar (docked in landscape / desktop mode >=1024px) */}
      <aside
        className={cn(
          "sticky top-1.5 z-40 hidden h-[calc(100dvh-0.75rem)] shrink-0 cursor-pointer flex-col rounded-2xl text-[hsl(var(--sidebar-foreground))] transition-[width] duration-[420ms] ease-apple-sheet will-change-[width] lg:flex",
          darkPlateClassName,
          collapsed ? "w-[52px]" : "w-64"
        )}
        onClick={(event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (
            target.closest(
              "a, button, input, select, textarea, [role='menuitem'], [data-sync-pill], [data-sidebar-flyout], nav"
            )
          ) {
            return;
          }
          toggleSidebar();
        }}
      >
        <div className="relative z-10 shrink-0 overflow-hidden">
          <div className={cn(SHELL_BRAND_ROW_CLASS, "w-full justify-between gap-2")}>
            {collapsed ? (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="cursor-paper-plane group relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logos/colored-logo-only.png"
                  alt=""
                  width={32}
                  height={32}
                  className="h-full w-full scale-125 object-contain transition-opacity duration-150 group-hover:opacity-0"
                />
                <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-white/[0.10] opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                  <PanelLeftOpen className="size-4 text-white" />
                </span>
              </button>
            ) : (
              <Link
                href="/jobs"
                className="cursor-paper-plane inline-flex min-w-0 shrink-0 items-center rounded-lg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <NavLogo collapsed={false} />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              tabIndex={collapsed ? -1 : 0}
              aria-hidden={collapsed}
              className={cn(
                "group relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-white/55 transition-[opacity,transform,background-color,color] duration-300 ease-apple-sheet hover:bg-white/[0.08] hover:text-white",
                collapsed
                  ? "pointer-events-none -translate-x-2 opacity-0"
                  : "translate-x-0 opacity-100"
              )}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeft className="size-4 transition-opacity group-hover:opacity-0" />
              <PanelLeftClose className="absolute size-4 opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          </div>
        </div>

        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          <SidebarNav
            collapsed={collapsed}
            activeAccountId={activeAccountId}
            items={SIDEBAR_PRIMARY_NAV}
            title="Navigation"
            tabCounts={tabCounts}
            isDev={isDev}
          />
          <div className={SHELL_HAIRLINE_CLASS} aria-hidden="true" />
          <SidebarQuickActions
            collapsed={collapsed}
            accountId={activeAccountId}
          />
          <div className={SHELL_HAIRLINE_CLASS} aria-hidden="true" />
          <SidebarNav
            collapsed={collapsed}
            activeAccountId={activeAccountId}
            items={SIDEBAR_SETTINGS_NAV}
            tabCounts={tabCounts}
            className="pb-2 pt-2"
            isDev={isDev}
          />
          <div className="min-h-2 flex-1" />
        </div>

        <div className="relative z-10 border-t border-white/[0.06] p-2.5">
          <AccountSwitcher
            accounts={accounts}
            activeAccountId={activeAccountId}
            activeEmail={activeEmail}
            surface="sidebar"
            collapsed={collapsed}
          />
        </div>
      </aside>

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col lg:h-[calc(100dvh-0.75rem)]">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-contain scroll-smooth">
          {/* Top bar for mobile and portrait tablet. In desktop mode (>=1024px), sidebar is docked so top bar is hidden. Compacts on short viewports (<520px). */}
          <header
            className={cn(
              "sticky top-0 z-30 flex h-14 [@media(max-height:520px)]:h-11 shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 min-[744px]:px-6 lg:hidden",
              darkPlateClassName
            )}
          >
            {/* Left: Brand icon mark + wordmark link, with drawer toggle squircle button */}
            <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setTabletDrawerOpen(true)}
                className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/10 text-white shadow-xs transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring active:scale-95 before:absolute before:-inset-2 before:content-['']"
                title="Open navigation menu"
                aria-label="Open navigation menu"
              >
                <PanelLeftOpen className="size-4" />
              </button>
              <Link
                href="/jobs"
                className="inline-flex items-center gap-2 text-[#e4f7f3] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <Logo variant="icon" size="sm" showWordmark={false} priority />
                <span className="font-semibold tracking-tight text-[#e4f7f3]">
                  MailPilot
                </span>
              </Link>
            </div>

            {/* Right: Grouped telemetry capsule and compact account switcher */}
            <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
              <div className="inline-flex min-w-0 items-center rounded-full border border-teal-500/20 bg-teal-950/30 px-3 py-1 text-teal-200 shadow-sm backdrop-blur-xs transition-colors hover:border-teal-500/30">
                <SyncTelemetry
                  connected={Boolean(activeAccountId)}
                  surface="sidebar"
                  panel
                  className="shrink-0 text-teal-200"
                />
              </div>
              <AccountSwitcher
                accounts={accounts}
                activeAccountId={activeAccountId}
                activeEmail={activeEmail}
                compact
              />
            </div>
          </header>

          <main className={SHELL_MAIN_CLASS}>
            {children}
          </main>
        </div>
      </div>
    </div>
    </SidebarFlyoutProvider>
    </ToolbarThemeProvider>
    </RailActionProvider>
    </TabRailProvider>
    </BulkActionsOpenProvider>
    </SyncStatusProvider>
  );
}
