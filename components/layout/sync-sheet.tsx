"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  MailX,
  RefreshCw,
  Sparkles,
  Square,
  type LucideIcon,
} from "lucide-react";

import { Logo } from "@/components/brand/logo";
import { useSyncStatus } from "@/components/layout/sync-status-provider";
import {
  SYNC_RESCAN_OPTIONS,
  useSyncActions,
} from "@/components/layout/use-sync-actions";
import { ConfirmActionDialog } from "@/components/ui/composites/confirm-action-dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { PRIMARY_ACTION_BTN_CLASSNAME } from "@/components/ui/styles/primary-action-btn";
import { SECONDARY_ACTION_BTN_CLASSNAME } from "@/components/ui/styles/secondary-action-btn";
import { SURFACE_CARD_CLASSNAME } from "@/components/ui/styles/surface-card";
import {
  getSyncDisplayState,
  type SyncDisplayTone,
} from "@/lib/opportunities/sync/sync-display-state";
import { cn } from "@/lib/utils";

/** Status dot color per tone — same semantic roles as the desktop telemetry. */
const TONE_DOT: Record<SyncDisplayTone, string> = {
  idle: "bg-emerald-400",
  backlog: "bg-amber-400",
  active: "bg-[hsl(var(--brand))]",
  attention: "bg-rose-500",
  offline: "bg-white/40",
};

const TONE_ICON: Record<
  SyncDisplayTone,
  { icon: LucideIcon; box: string }
> = {
  idle: {
    icon: CheckCircle2,
    box: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  backlog: {
    icon: Sparkles,
    box: "bg-amber-500/12 text-amber-600 dark:text-amber-400",
  },
  active: {
    icon: RefreshCw,
    box: "bg-[hsl(var(--brand)/0.12)] text-[hsl(var(--brand))]",
  },
  attention: {
    icon: AlertTriangle,
    box: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  },
  offline: { icon: MailX, box: "bg-muted text-muted-foreground" },
};

/** Full-width 44px touch target on top of the shared CTA tokens. */
const SHEET_BTN = "h-11 w-full text-sm";

function useDisplayState() {
  const status = useSyncStatus();
  return useMemo(
    () =>
      getSyncDisplayState({
        connected: Boolean(status.accountId),
        isSyncing: status.isSyncing,
        syncKind: status.syncKind,
        pendingCount: status.pendingCount,
        lastSyncProcessed: status.lastSyncProcessed,
        totalToProcess: status.totalToProcess,
        lastSyncPendingProcessed: status.lastSyncPendingProcessed,
        syncPendingTotal: status.syncPendingTotal,
        showForceReset: status.showForceReset,
      }),
    [status]
  );
}

/**
 * Top-bar sync status for phones/tablets. Always says what the inbox + Ace
 * queue are doing; tap opens the Sync sheet to act on it.
 */
export function SyncStatusControl({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const state = useDisplayState();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Inbox sync: ${state.chipLabel}. Open sync options`}
        className={cn(
          "inline-flex h-8 min-w-0 max-w-[11.5rem] items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 text-[13px] font-medium text-[#e4f7f3] transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring active:scale-[0.97]",
          className
        )}
      >
        <span className="relative flex size-2 shrink-0">
          {state.tone === "active" || state.tone === "backlog" ? (
            <span
              className={cn(
                "absolute inline-flex size-full rounded-full opacity-60 motion-safe:animate-ping",
                TONE_DOT[state.tone]
              )}
            />
          ) : null}
          <span
            className={cn(
              "relative inline-flex size-2 rounded-full",
              TONE_DOT[state.tone]
            )}
          />
        </span>
        <span className="truncate tabular-nums">{state.chipLabel}</span>
      </button>
      <SyncSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

export function SyncSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const state = useDisplayState();
  const { pendingCount } = useSyncStatus();
  const actions = useSyncActions();
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearCount, setClearCount] = useState(0);
  const { icon: Icon, box } = TONE_ICON[state.tone];
  const pct =
    state.progress?.total != null && state.progress.total > 0
      ? Math.min(100, (state.progress.processed / state.progress.total) * 100)
      : null;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="gap-4 overflow-y-auto">
          <div
            aria-hidden="true"
            className="mx-auto h-1 w-10 shrink-0 rounded-full bg-border"
          />
          <div className="space-y-0.5 pr-8">
            <SheetTitle className="font-wordmark text-lg tracking-tight">
              Inbox sync
            </SheetTitle>
            <SheetDescription className="text-xs">
              Mail checks and Ace&apos;s review queue.
            </SheetDescription>
          </div>

          {/* Status card */}
          <section
            aria-live="polite"
            className={cn(SURFACE_CARD_CLASSNAME, "space-y-4 p-4")}
          >
            <div className="flex items-start gap-3">
              <span
                className={cn(
                  "flex size-10 shrink-0 items-center justify-center rounded-xl",
                  box
                )}
              >
                <Icon
                  className={cn(
                    "size-5",
                    state.tone === "active" && "motion-safe:animate-spin"
                  )}
                  style={
                    state.tone === "active"
                      ? { animationDuration: "1.6s" }
                      : undefined
                  }
                />
              </span>
              <div className="min-w-0 pt-0.5">
                <p className="font-semibold leading-snug text-foreground">
                  {state.title}
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  {state.detail}
                </p>
              </div>
            </div>

            {state.tone === "active" ? (
              <div
                className="h-1.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={state.title}
                aria-valuemin={0}
                aria-valuemax={state.progress?.total ?? undefined}
                aria-valuenow={state.progress?.processed ?? undefined}
              >
                <div
                  className={cn(
                    "h-full rounded-full bg-[hsl(var(--brand))] transition-[width] duration-500 ease-apple-out",
                    pct == null && "w-1/3 motion-safe:animate-pulse"
                  )}
                  style={pct != null ? { width: `${pct}%` } : undefined}
                />
              </div>
            ) : null}

            {/* One primary action for the current state */}
            {state.tone === "backlog" ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={actions.busy}
                  onClick={actions.reviewBacklog}
                  className={cn(PRIMARY_ACTION_BTN_CLASSNAME, SHEET_BTN, "flex-1")}
                >
                  <Sparkles className="size-4" />
                  Review Backlog
                </button>
                <button
                  type="button"
                  disabled={actions.busy || actions.clearing}
                  onClick={() => {
                    setClearCount(pendingCount);
                    setConfirmClear(true);
                  }}
                  className={cn(SECONDARY_ACTION_BTN_CLASSNAME, "h-11 px-4 text-sm")}
                >
                  Clear
                </button>
              </div>
            ) : state.tone === "active" ? (
              <button
                type="button"
                onClick={actions.stop}
                className={cn(SECONDARY_ACTION_BTN_CLASSNAME, SHEET_BTN)}
              >
                <Square className="size-3 fill-current" />
                Stop
              </button>
            ) : state.tone === "attention" ? (
              <button
                type="button"
                onClick={actions.stop}
                className={cn(PRIMARY_ACTION_BTN_CLASSNAME, SHEET_BTN)}
              >
                <RefreshCw className="size-4" />
                Reset Sync
              </button>
            ) : state.tone === "offline" ? (
              <Link
                href="/settings"
                onClick={() => onOpenChange(false)}
                className={cn(PRIMARY_ACTION_BTN_CLASSNAME, SHEET_BTN)}
              >
                Connect Gmail
              </Link>
            ) : (
              <button
                type="button"
                disabled={actions.busy}
                onClick={() => actions.checkMail()}
                className={cn(PRIMARY_ACTION_BTN_CLASSNAME, SHEET_BTN)}
              >
                <RefreshCw className="size-4" />
                Check Mail
              </button>
            )}
          </section>

          {/* Mail checks — always reachable unless offline */}
          {state.tone !== "offline" ? (
            <section className="space-y-2">
              <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Check mail
              </h3>
              <ul
                className={cn(
                  SURFACE_CARD_CLASSNAME,
                  "divide-y divide-border/60 overflow-hidden"
                )}
              >
                <SheetRow
                  label="New mail"
                  hint="Since last check"
                  disabled={actions.busy}
                  onSelect={() => actions.checkMail()}
                />
                {SYNC_RESCAN_OPTIONS.map((option) => (
                  <SheetRow
                    key={option.days}
                    label={option.label}
                    hint={option.hint}
                    disabled={actions.busy}
                    onSelect={() => actions.checkMail(option.days)}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </SheetContent>
      </Sheet>

      <ConfirmActionDialog
        open={confirmClear}
        onOpenChange={(next) => {
          if (!next && !actions.clearing) setConfirmClear(false);
        }}
        title="Clear Queue"
        primary={`${clearCount} ${clearCount === 1 ? "email" : "emails"}`}
        logo={<Logo variant="icon" size="md" showWordmark={false} />}
        description="We’ll skip Ace review for these emails and let them expire naturally. Don’t worry—any emails tied to your active jobs will stay right where they are."
        emphasis="Are you sure you want to proceed?"
        confirmLabel="Dismiss"
        pending={actions.clearing}
        onConfirm={() => actions.clearBacklog(() => setConfirmClear(false))}
      />
    </>
  );
}

function SheetRow({
  label,
  hint,
  disabled,
  onSelect,
}: {
  label: string;
  hint: string;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onSelect}
        className="flex min-h-12 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-muted/40 active:bg-muted/60 disabled:pointer-events-none disabled:opacity-50"
      >
        <span className="flex-1 text-sm font-medium text-foreground">
          {label}
        </span>
        <span className="text-xs text-muted-foreground">{hint}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
      </button>
    </li>
  );
}
