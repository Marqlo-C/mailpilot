import type { Subscription } from "@/lib/generated/prisma/client";
import { ACTION_CTA_CLUSTER_GAP_CLASSNAME } from "@/components/ui/styles/action-button-styles";
import {
  SURFACE_CARD_CLASSNAME,
  SURFACE_CARD_INTERACTIVE_CLASSNAME,
} from "@/components/ui/styles/surface-card";
import { faviconUrlForDomain, getCleanDomain } from "@/lib/utils/domain";
import {
  effectiveSubscriptionClutterScore,
  subscriptionClutterScore,
  type ClutterScoreTier,
} from "@/lib/subscriptions/filters";

export type MetricColumnWidths = {
  clutter: string;
  emails: string;
  received: string;
};

/**
 * Clutter tier tints — same red / warm / teal roles, shaded to page tokens
 * (#c21f10 destructive, chart-2 warm, brand #1ab5af).
 */
export const CLUTTER_VALUE_CLASSES: Record<ClutterScoreTier, string> = {
  high: "bg-[#c21f10]/10 text-[#c21f10] dark:bg-[#fb6230]/18 dark:text-[#fb6230]",
  mid: "bg-[hsl(28_70%_48%/0.14)] text-[hsl(28_62%_36%)] dark:bg-[hsl(28_70%_48%/0.2)] dark:text-[hsl(28_75%_68%)]",
  low: "bg-[hsl(174_22%_92%)] text-[#147a76] dark:bg-[hsl(174_28%_22%/0.55)] dark:text-[#5eead4]",
};

/** Gray mute for metric pills when the parent row/card is selected. */
export const SELECT_MUTED_PILL_VALUE_CLASSNAME =
  "bg-muted/50 text-muted-foreground";

/** Same gap as Send Snapshot ↔ Unsubscribe (CTA cluster SSOT). */
export const METRICS_GAP_CLASS = ACTION_CTA_CLUSTER_GAP_CLASSNAME;

/** Desktop row height — was `h-16` (64px); +2px. Class literal for Tailwind. */
export const SUBSCRIPTION_ROW_HEIGHT_PX = 66;
export const SUBSCRIPTION_ROW_HEIGHT_CLASS = "h-[66px]";

/**
 * Mobile card shell — 1px border matches Job Radar / settings / selection
 * highlight so multiselect only recolors the edge (no size jump).
 */
export const SUBSCRIPTION_CARD_SHELL_CLASS = `${SURFACE_CARD_CLASSNAME} p-4`;

/** Job Radar card hover — border lift + shadow (mobile cards). */
export const SUBSCRIPTION_CARD_SURFACE_CLASS = `${SURFACE_CARD_INTERACTIVE_CLASSNAME} p-4`;

/** Desktop table row hover + subtle press — tint instead of container shadow. */
export const SUBSCRIPTION_ROW_HOVER_CLASS =
  "transition-colors duration-150 ease-apple-snappy hover:bg-muted/30 motion-safe:active:bg-muted/45";

/** 1px perforated vertical divider matching horizontal `bg-border/60` row rules. */
export const SUBSCRIPTION_ROW_PERFORATED_DIVIDER_CLASS =
  "h-full w-px bg-[repeating-linear-gradient(to_bottom,hsl(var(--border)/0.6)_0_4px,transparent_4px_9px)]";

export function senderLogoSrc(email: string): string | null {
  const domain = getCleanDomain(email);
  return domain ? faviconUrlForDomain(domain) : null;
}

export type ArchiveEntry = {
  key: string;
  senderEmail: string;
  senderName: string | null;
  emailCount: number | null;
  lastReceivedAt: Date | null;
  subscriptionId: string | null;
  source: "subscription" | "history";
};

export type LatestBriefingProp = {
  id: string;
  subject?: string | null;
  htmlPreview: string;
  generatedAt: string;
  senderEmails: string[];
  subscriptionIds: string[];
};

export type ResolvedBriefing = LatestBriefingProp & {
  subscriptionId: string;
  source: "db" | "local";
};

/** Width each badge type to the widest value on the current page for vertical alignment. */
export function computeMetricColumnWidths(
  items: { emailCount: number }[]
): MetricColumnWidths {
  let maxEmailChars = 1;
  for (const item of items) {
    maxEmailChars = Math.max(maxEmailChars, String(item.emailCount).length);
  }
  // Duplet Rounded figures run wider than Geist; keep "100%" on one line.
  const clutterCh = 4.75;
  const emailsCh = Math.max(5.25, maxEmailChars + 2.75);
  const receivedCh = 6.25;
  return {
    clutter: `${clutterCh}ch`,
    emails: `${emailsCh}ch`,
    received: `${receivedCh}ch`,
  };
}

export function clutterForSub(sub: Subscription): number {
  return effectiveSubscriptionClutterScore(sub);
}

export function clutterForArchiveEntry(entry: ArchiveEntry): number {
  return subscriptionClutterScore({
    emailCount: entry.emailCount ?? 0,
    lastReceivedAt: entry.lastReceivedAt,
  });
}


