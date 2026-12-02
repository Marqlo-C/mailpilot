import { describe, expect, it } from "vitest";

import {
  getSyncDisplayState,
  type SyncDisplayInput,
} from "../sync-display-state";

const base: SyncDisplayInput = {
  connected: true,
  isSyncing: false,
  syncKind: null,
  pendingCount: 0,
  lastSyncProcessed: null,
  totalToProcess: null,
  lastSyncPendingProcessed: null,
  syncPendingTotal: null,
  showForceReset: false,
};

describe("getSyncDisplayState", () => {
  it("is offline without a connected inbox, even with a backlog", () => {
    const s = getSyncDisplayState({ ...base, connected: false, pendingCount: 9 });
    expect(s.tone).toBe("offline");
  });

  it("is idle when nothing is waiting or running", () => {
    const s = getSyncDisplayState(base);
    expect(s.tone).toBe("idle");
    expect(s.chipLabel).toBe("Up to date");
  });

  it("surfaces the Ace backlog with a count", () => {
    const s = getSyncDisplayState({ ...base, pendingCount: 12 });
    expect(s.tone).toBe("backlog");
    expect(s.chipLabel).toBe("12 awaiting Ace");
    expect(s.title).toBe("12 emails waiting for Ace");
  });

  it("uses singular copy for one waiting email", () => {
    expect(getSyncDisplayState({ ...base, pendingCount: 1 }).title).toBe(
      "1 email waiting for Ace"
    );
  });

  it("reports Ace review progress", () => {
    const s = getSyncDisplayState({
      ...base,
      isSyncing: true,
      syncKind: "queued",
      lastSyncPendingProcessed: 4,
      syncPendingTotal: 10,
    });
    expect(s.tone).toBe("active");
    expect(s.activity).toBe("review");
    expect(s.chipLabel).toBe("Ace 4/10");
    expect(s.progress).toEqual({ processed: 4, total: 10 });
  });

  it("treats an inbox sync still draining the queue as a review", () => {
    const s = getSyncDisplayState({
      ...base,
      isSyncing: true,
      syncKind: "inbox",
      lastSyncPendingProcessed: 2,
      syncPendingTotal: 5,
    });
    expect(s.activity).toBe("review");
  });

  it("reports a plain mail check", () => {
    const s = getSyncDisplayState({
      ...base,
      isSyncing: true,
      syncKind: "inbox",
      lastSyncProcessed: 30,
      totalToProcess: 120,
    });
    expect(s.activity).toBe("check");
    expect(s.detail).toBe("30 of 120 emails scanned");
  });

  it("asks for attention when a running sync stalls", () => {
    const s = getSyncDisplayState({
      ...base,
      isSyncing: true,
      syncKind: "queued",
      showForceReset: true,
    });
    expect(s.tone).toBe("attention");
  });
});
