import type { SyncKind } from "./kinds";

/**
 * One honest status for the inbox sync + Ace (AI) review queue, derived from
 * the raw SyncStatusProvider fields. Shared by the mobile status chip and the
 * Sync sheet so both always say the same thing.
 */
export type SyncDisplayTone =
  /** Nothing waiting, nothing running. */
  | "idle"
  /** Emails arrived but Ace hasn't sorted them yet. */
  | "backlog"
  /** A mail check or Ace review is running. */
  | "active"
  /** Running but stopped reporting progress — offer a reset. */
  | "attention"
  /** No inbox connected. */
  | "offline";

export type SyncDisplayState = {
  tone: SyncDisplayTone;
  /** Short label for the top-bar chip (fits a 390px phone bar). */
  chipLabel: string;
  title: string;
  detail: string;
  /** What is running, when tone is "active". */
  activity: "review" | "check" | null;
  progress: { processed: number; total: number | null } | null;
};

export type SyncDisplayInput = {
  connected: boolean;
  isSyncing: boolean;
  syncKind: SyncKind | null;
  pendingCount: number;
  lastSyncProcessed: number | null;
  totalToProcess: number | null;
  lastSyncPendingProcessed: number | null;
  syncPendingTotal: number | null;
  showForceReset: boolean;
};

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function getSyncDisplayState(input: SyncDisplayInput): SyncDisplayState {
  const {
    connected,
    isSyncing,
    syncKind,
    pendingCount,
    lastSyncProcessed,
    totalToProcess,
    lastSyncPendingProcessed,
    syncPendingTotal,
    showForceReset,
  } = input;

  if (!connected) {
    return {
      tone: "offline",
      chipLabel: "Offline",
      title: "No inbox connected",
      detail: "Connect a Gmail account in Settings to start syncing.",
      activity: null,
      progress: null,
    };
  }

  if (isSyncing && showForceReset) {
    return {
      tone: "attention",
      chipLabel: "Sync stalled",
      title: "Sync looks stuck",
      detail: "It hasn't reported progress in a while. Reset it and try again.",
      activity: null,
      progress: null,
    };
  }

  if (isSyncing) {
    const reviewing =
      syncKind === "queued" ||
      (syncPendingTotal != null &&
        syncPendingTotal > 0 &&
        (lastSyncPendingProcessed ?? 0) < syncPendingTotal);

    if (reviewing) {
      const processed = lastSyncPendingProcessed ?? 0;
      const total =
        syncPendingTotal != null && syncPendingTotal >= processed
          ? syncPendingTotal
          : null;
      return {
        tone: "active",
        chipLabel: total ? `Ace ${processed}/${total}` : "Ace reviewing",
        title: "Ace is reviewing your backlog",
        detail: total
          ? `${processed} of ${plural(total, "email", "emails")} sorted`
          : "Starting review…",
        activity: "review",
        progress: { processed, total },
      };
    }

    const processed = lastSyncProcessed ?? 0;
    const total =
      totalToProcess != null && totalToProcess >= processed
        ? totalToProcess
        : null;
    return {
      tone: "active",
      chipLabel: "Checking mail",
      title: "Checking for new mail",
      detail: total
        ? `${processed} of ${plural(total, "email", "emails")} scanned`
        : "Looking for new messages…",
      activity: "check",
      progress: total ? { processed, total } : null,
    };
  }

  if (pendingCount > 0) {
    return {
      tone: "backlog",
      chipLabel: `${pendingCount} awaiting Ace`,
      title: `${plural(pendingCount, "email", "emails")} waiting for Ace`,
      detail:
        "These arrived but haven't been sorted yet. Review them to update Job Radar and Subscriptions.",
      activity: null,
      progress: null,
    };
  }

  return {
    tone: "idle",
    chipLabel: "Up to date",
    title: "You're all caught up",
    detail: "Ace has sorted everything in your inbox.",
    activity: null,
    progress: null,
  };
}
