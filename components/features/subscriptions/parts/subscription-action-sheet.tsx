"use client";

import type { Subscription } from "@/lib/generated/prisma/client";
import { ChevronRight, Eye, Mail, UserRoundMinus, type LucideIcon } from "lucide-react";

import { CompanyLogo } from "@/components/ui/logo-frame";
import { SnapshotIcon } from "@/components/ui/icons/snapshot-icon";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { PRIMARY_ACTION_BTN_CLASSNAME } from "@/components/ui/styles/primary-action-btn";
import { SURFACE_CARD_CLASSNAME } from "@/components/ui/styles/surface-card";
import { clutterScoreTier } from "@/lib/subscriptions/filters";
import { cn } from "@/lib/utils";
import { formatLastReceivedValue } from "./subscriptions-metrics-bar";
import {
  CLUTTER_VALUE_CLASSES,
  clutterForSub,
  senderLogoSrc,
  type ResolvedBriefing,
} from "./types";

/**
 * Phone triage: everything you can do to one sender, opened by tapping its
 * row. Rows stay button-free so the list stays dense and scannable; this
 * sheet holds the same actions as the desktop row (same handlers).
 */
export function SubscriptionActionSheet({
  sub,
  briefing,
  onOpenChange,
  onUnsubscribe,
  onBriefing,
  onViewLastBriefing,
  onViewLastEmail,
}: {
  /** The sender to act on; null closes the sheet. */
  sub: Subscription | null;
  briefing: ResolvedBriefing | null;
  onOpenChange: (open: boolean) => void;
  onUnsubscribe: (sub: Subscription) => void;
  onBriefing: (sub: Subscription) => void;
  onViewLastBriefing: (briefing: ResolvedBriefing) => void;
  onViewLastEmail: (sub: Subscription) => void;
}) {
  // Close first, then hand off — each action opens its own dialog.
  function run(action: () => void) {
    onOpenChange(false);
    action();
  }

  return (
    <Sheet open={sub != null} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="gap-4 overflow-y-auto">
        {sub ? (
          <>
            <div
              aria-hidden="true"
              className="mx-auto h-1 w-10 shrink-0 rounded-full bg-border"
            />

            {/* Identity */}
            <div className="flex items-center gap-3 pr-8">
              <CompanyLogo
                src={senderLogoSrc(sub.senderEmail)}
                name={sub.senderName ?? sub.senderEmail}
                size="lg"
              />
              <div className="min-w-0">
                <SheetTitle className="truncate text-base font-semibold leading-snug">
                  {sub.senderName ?? sub.senderEmail}
                </SheetTitle>
                <SheetDescription className="truncate text-xs">
                  {sub.senderEmail}
                </SheetDescription>
              </div>
            </div>

            <SenderStats sub={sub} />

            <button
              type="button"
              onClick={() => run(() => onUnsubscribe(sub))}
              className={cn(PRIMARY_ACTION_BTN_CLASSNAME, "h-11 w-full text-sm")}
            >
              <UserRoundMinus className="size-4" />
              Unsubscribe
            </button>

            <ul
              className={cn(
                SURFACE_CARD_CLASSNAME,
                "divide-y divide-border/60 overflow-hidden"
              )}
            >
              <ActionRow
                icon={SnapshotIcon}
                label="Send Snapshot"
                hint="Digest of recent mail"
                onSelect={() => run(() => onBriefing(sub))}
              />
              {briefing ? (
                <ActionRow
                  icon={Eye}
                  label="View Snapshot"
                  hint={briefing.source === "db" ? "Cloud" : "This device"}
                  onSelect={() => run(() => onViewLastBriefing(briefing))}
                />
              ) : null}
              <ActionRow
                icon={Mail}
                label="View Original Email"
                hint="Latest message"
                onSelect={() => run(() => onViewLastEmail(sub))}
              />
            </ul>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function SenderStats({ sub }: { sub: Subscription }) {
  const clutter = clutterForSub(sub);
  const tier = clutterScoreTier(clutter);
  const last = sub.lastReceivedAt
    ? formatLastReceivedValue(sub.lastReceivedAt)
    : "—";

  const stats: { label: string; value: string; valueClass?: string }[] = [
    { label: "Static", value: `${clutter}%`, valueClass: CLUTTER_VALUE_CLASSES[tier] },
    { label: "Emails", value: String(sub.emailCount) },
    { label: "Last sent", value: last },
  ];

  return (
    <dl
      className={cn(
        SURFACE_CARD_CLASSNAME,
        "grid grid-cols-3 divide-x divide-border/60"
      )}
    >
      {stats.map((stat) => (
        <div key={stat.label} className="flex flex-col items-center gap-1 px-2 py-3">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {stat.label}
          </dt>
          <dd
            className={cn(
              "rounded-md px-1.5 text-base font-semibold tabular-nums text-foreground",
              stat.valueClass
            )}
          >
            {stat.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ActionRow({
  icon: Icon,
  label,
  hint,
  onSelect,
}: {
  icon: LucideIcon | typeof SnapshotIcon;
  label: string;
  hint: string;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="flex min-h-12 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-muted/40 active:bg-muted/60"
      >
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex-1 text-sm font-medium text-foreground">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
      </button>
    </li>
  );
}
