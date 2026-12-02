"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { isNavActive, SIDEBAR_NAV } from "@/components/layout/sidebar-nav";
import { darkPlateClassName } from "@/components/ui/tactile/segmented-tabs";
import type { SidebarTabCounts } from "@/lib/data";
import { cn } from "@/lib/utils";

/** Badge per destination: what's waiting on you there (0 hides it). */
function badgeFor(href: string, counts: SidebarTabCounts): number {
  if (href === "/jobs") return counts.jobs.action;
  return 0;
}

/**
 * Phone navigation (<744px). Replaces the sidebar drawer with a thumb-reach
 * bottom bar — same destinations and active rule as the desktop sidebar.
 * Flat, Material-style: icon + label, brand indicator on the active item.
 */
export function MobileTabBar({ tabCounts }: { tabCounts: SidebarTabCounts }) {
  const pathname = usePathname() ?? "/";

  return (
    <nav
      aria-label="Primary"
      className={cn(
        "relative z-30 shrink-0 rounded-none border-x-0 border-b-0 pb-[env(safe-area-inset-bottom)] min-[744px]:hidden",
        darkPlateClassName
      )}
    >
      <ul className="grid grid-cols-4">
        {SIDEBAR_NAV.map((item) => {
          const active = isNavActive(pathname, item.href);
          const badge = badgeFor(item.href, tabCounts);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring active:bg-white/[0.06]",
                  active ? "text-[#e4f7f3]" : "text-white/55"
                )}
              >
                {/* Active indicator: brand bar on the top edge */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-x-6 top-0 h-0.5 rounded-b-full transition-opacity",
                    active
                      ? "bg-[hsl(var(--brand))] opacity-100"
                      : "opacity-0"
                  )}
                />
                <span className="relative">
                  <Icon
                    className={cn(
                      "size-5",
                      active && "text-[hsl(var(--brand))]"
                    )}
                  />
                  {badge > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold leading-none text-[#181e26] tabular-nums">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full truncate px-1">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
