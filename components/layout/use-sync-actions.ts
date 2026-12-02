"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  drainPendingAiQueue,
  syncInboxOpportunities,
} from "@/app/actions/email";
import {
  SYNC_STARTED_EVENT,
  useSyncStatus,
  type SyncStartedDetail,
} from "@/components/layout/sync-status-provider";
import type { SyncKind } from "@/lib/opportunities/sync/kinds";
import { formatToastError } from "@/lib/utils/ui/toast-format";

/** Past-mail rescan windows — same set as the desktop Sync Inbox menu. */
export const SYNC_RESCAN_OPTIONS = [
  { days: 1, label: "Today", hint: "Last 24 hours" },
  { days: 5, label: "Past 5 days", hint: "Catch recent misses" },
  { days: 10, label: "Past 10 days", hint: "Broader check" },
  { days: 14, label: "Past 14 days", hint: "Full recent window" },
] as const;

/**
 * Sync commands over the existing server actions. Starting a run only
 * dispatches SYNC_STARTED_EVENT — the SyncStatusProvider listens for it, flips
 * to syncing, and owns progress polling, exactly like the desktop controls.
 */
export function useSyncActions() {
  const router = useRouter();
  const {
    accountId,
    isSyncing,
    markSyncFailed,
    forceReset,
    flushPendingClassification,
  } = useSyncStatus();
  const [starting, startRun] = useTransition();
  const [clearing, startClear] = useTransition();

  const busy = isSyncing || starting;

  function announce(kind: SyncKind) {
    window.dispatchEvent(
      new CustomEvent<SyncStartedDetail>(SYNC_STARTED_EVENT, {
        detail: { kind },
      })
    );
  }

  /** Have Ace sort the emails already waiting in the queue (no mail fetch). */
  function reviewBacklog() {
    if (!accountId || busy) return;
    announce("queued");
    startRun(async () => {
      const result = await drainPendingAiQueue({ accountId });
      if (!result.ok) {
        toast.error(formatToastError(result.error));
        markSyncFailed();
        return;
      }
      router.refresh();
    });
  }

  /** Check for new mail, or re-check the past `lookbackDays` days. */
  function checkMail(lookbackDays?: number) {
    if (!accountId) {
      toast.error("Connect an account first");
      return;
    }
    if (busy) return;
    announce("inbox");
    startRun(async () => {
      const result = await syncInboxOpportunities({
        accountId,
        forceRescan: lookbackDays != null,
        lookbackDays: lookbackDays ?? 14,
      });
      if (!result.ok) {
        toast.error(formatToastError(result.error));
        markSyncFailed();
        return;
      }
      router.refresh();
    });
  }

  function stop() {
    void forceReset();
  }

  /** Drop everything waiting for Ace. Resolves true when cleared. */
  function clearBacklog(onCleared?: () => void) {
    startClear(async () => {
      const cleared = await flushPendingClassification();
      if (cleared) onCleared?.();
    });
  }

  return {
    canSync: Boolean(accountId),
    busy,
    starting,
    clearing,
    reviewBacklog,
    checkMail,
    stop,
    clearBacklog,
  };
}
