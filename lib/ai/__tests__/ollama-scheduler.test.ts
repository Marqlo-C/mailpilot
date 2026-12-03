import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  OLLAMA_INTERACTIVE_COOLDOWN_MS,
  OLLAMA_MAX_CONSECUTIVE_HIGH,
  clampOllamaConcurrency,
  resetOllamaScheduler,
  scheduleOllamaTask,
} from "../ollama-scheduler";

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("ollama-scheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    resetOllamaScheduler();
  });

  afterEach(() => {
    resetOllamaScheduler();
    vi.useRealTimers();
  });

  it("clamps concurrency cleanly to [1, 4] with default 1", () => {
    expect(clampOllamaConcurrency(undefined)).toBe(1);
    expect(clampOllamaConcurrency(null)).toBe(1);
    expect(clampOllamaConcurrency(0)).toBe(1);
    expect(clampOllamaConcurrency(-3)).toBe(1);
    expect(clampOllamaConcurrency(2)).toBe(2);
    expect(clampOllamaConcurrency(4)).toBe(4);
    expect(clampOllamaConcurrency(99)).toBe(4);
  });

  it("lets high-priority interactive work jump ahead of queued low-priority sync work on concurrency 1", async () => {
    const order: string[] = [];
    const low1Gate = createDeferred();
    const low2Gate = createDeferred();
    const highGate = createDeferred();

    const pLow1 = scheduleOllamaTask("http://192.168.1.50:11434", "low", 1, async () => {
      order.push("low-1:start");
      await low1Gate.promise;
      order.push("low-1:end");
      return "low-1";
    });
    const pLow2 = scheduleOllamaTask("http://192.168.1.50:11434", "low", 1, async () => {
      order.push("low-2:start");
      await low2Gate.promise;
      order.push("low-2:end");
      return "low-2";
    });
    const pHigh = scheduleOllamaTask("http://192.168.1.50:11434", "high", 1, async () => {
      order.push("high-1:start");
      await highGate.promise;
      order.push("high-1:end");
      return "high-1";
    });

    await Promise.resolve();
    expect(order).toEqual(["low-1:start"]);

    low1Gate.resolve();
    await pLow1;
    await Promise.resolve();
    expect(order).toEqual(["low-1:start", "low-1:end", "high-1:start"]);

    highGate.resolve();
    await pHigh;
    await Promise.resolve();
    expect(order).toEqual([
      "low-1:start",
      "low-1:end",
      "high-1:start",
      "high-1:end",
      "low-2:start",
    ]);

    low2Gate.resolve();
    await pLow2;
  });

  it("is work-conserving on concurrency 2 when idle, then throttles low to 1 during the 60s interactive cooldown", async () => {
    const started: string[] = [];
    const gates = {
      low1: createDeferred(),
      low2: createDeferred(),
      high1: createDeferred(),
      low3: createDeferred(),
      low4: createDeferred(),
    };

    // Idle sync fills both slots (work-conserving).
    const pLow1 = scheduleOllamaTask("http://192.168.1.50:11434", "low", 2, async () => {
      started.push("low-1");
      await gates.low1.promise;
    });
    const pLow2 = scheduleOllamaTask("http://192.168.1.50:11434", "low", 2, async () => {
      started.push("low-2");
      await gates.low2.promise;
    });

    await Promise.resolve();
    expect(started).toEqual(["low-1", "low-2"]);

    // High arrives -> claims whichever slot finishes first.
    const pHigh1 = scheduleOllamaTask("http://192.168.1.50:11434", "high", 2, async () => {
      started.push("high-1");
      await gates.high1.promise;
    });
    gates.low1.resolve();
    await pLow1;
    await Promise.resolve();
    expect(started).toEqual(["low-1", "low-2", "high-1"]);

    // Finish both high1 and low2, then queue two low tasks during the 60s cooldown.
    gates.high1.resolve();
    gates.low2.resolve();
    await Promise.all([pHigh1, pLow2]);

    const pLow3 = scheduleOllamaTask("http://192.168.1.50:11434", "low", 2, async () => {
      started.push("low-3");
      await gates.low3.promise;
    });
    const pLow4 = scheduleOllamaTask("http://192.168.1.50:11434", "low", 2, async () => {
      started.push("low-4");
      await gates.low4.promise;
    });

    await Promise.resolve();
    // Only 1 low task runs during the cooldown so slot 2 stays open for follow-up high clicks.
    expect(started).toEqual(["low-1", "low-2", "high-1", "low-3"]);

    // Once the 60s cooldown expires, low-4 automatically wakes and reclaims slot 2.
    await vi.advanceTimersByTimeAsync(OLLAMA_INTERACTIVE_COOLDOWN_MS + 10);
    expect(started).toEqual(["low-1", "low-2", "high-1", "low-3", "low-4"]);

    gates.low3.resolve();
    gates.low4.resolve();
    await Promise.all([pLow3, pLow4]);
  });

  it("allows two concurrent high-priority tasks to use both slots on concurrency 2", async () => {
    const started: string[] = [];
    const h1 = createDeferred();
    const h2 = createDeferred();

    const p1 = scheduleOllamaTask("http://192.168.1.50:11434", "high", 2, async () => {
      started.push("high-1");
      await h1.promise;
    });
    const p2 = scheduleOllamaTask("http://192.168.1.50:11434", "high", 2, async () => {
      started.push("high-2");
      await h2.promise;
    });

    await Promise.resolve();
    expect(started).toEqual(["high-1", "high-2"]);

    h1.resolve();
    h2.resolve();
    await Promise.all([p1, p2]);
  });

  it("yields 1 turn to waiting low-priority work after OLLAMA_MAX_CONSECUTIVE_HIGH turns to prevent starvation", async () => {
    const order: string[] = [];
    const blocker = createDeferred();
    const pBlocker = scheduleOllamaTask("http://localhost:11434", "low", 1, async () => {
      order.push("low-0");
      await blocker.promise;
    });

    const highPromises: Promise<void>[] = [];
    for (let i = 1; i <= OLLAMA_MAX_CONSECUTIVE_HIGH + 1; i++) {
      highPromises.push(
        scheduleOllamaTask("http://localhost:11434", "high", 1, async () => {
          order.push(`high-${i}`);
        })
      );
    }
    const pWaitingLow = scheduleOllamaTask("http://localhost:11434", "low", 1, async () => {
      order.push("low-aged");
    });

    blocker.resolve();
    await Promise.all([pBlocker, ...highPromises, pWaitingLow]);

    const agedIndex = order.indexOf("low-aged");
    const lastHighIndex = order.indexOf(`high-${OLLAMA_MAX_CONSECUTIVE_HIGH + 1}`);
    expect(agedIndex).toBeGreaterThan(0);
    expect(agedIndex).toBeLessThan(lastHighIndex);
  });

  it("releases the slot cleanly when a scheduled task throws", async () => {
    await expect(
      scheduleOllamaTask("http://localhost:11434", "high", 1, async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    const next = await scheduleOllamaTask("http://localhost:11434", "low", 1, async () => "ok");
    expect(next).toBe("ok");
  });
});
