import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/core/prisma";
import {
  DEFERRED_423_GAP_STEPS_MS,
  Deferred423Queue,
} from "../deferred-423-queue";

describe("Deferred423Queue Adaptive Background Drainer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("edges gap up (2s -> 6s -> 10s -> 15s) on timeouts/409s and resets to 2s on 200 OK", async () => {
    const observedWaits: number[] = [];
    const updateSpy = vi
      .spyOn(prisma.jobOpportunity, "updateMany")
      .mockResolvedValue({ count: 1 });

    const longDesc =
      "Responsibilities include leading cross-functional projects, building reliable workflows, and partnering with stakeholders across the organization to deliver measurable outcomes. ".repeat(
        3
      );

    const scrapeMock = vi
      .fn()
      // Item 1: timeout -> step up from 2s to 6s
      .mockResolvedValueOnce({
        data: null,
        telemetry: "Skipped (Timeout > 5s - Likely offline)",
      })
      // Item 2: HTTP 409 -> step up from 6s to 10s
      .mockResolvedValueOnce({
        data: null,
        telemetry: "Skipped (ScrapingAnt: HTTP 409)",
      })
      // Item 3: 200 OK -> hydrate DB and reset back to 2s
      .mockResolvedValueOnce({
        data: { description: longDesc, applyUrl: "https://example.com/job/3" },
        telemetry: "Hydrated 500 chars via ScrapingAnt (BYOK Key)",
      })
      // Item 4: 200 OK -> runs after reset 2s gap
      .mockResolvedValueOnce({
        data: { description: longDesc, applyUrl: "https://example.com/job/4" },
        telemetry: "Hydrated 500 chars via ScrapingAnt (BYOK Key)",
      });

    const queue = new Deferred423Queue({
      gapStepsMs: DEFERRED_423_GAP_STEPS_MS,
      sleepFn: async (ms) => {
        observedWaits.push(ms);
      },
      scrapeFn: scrapeMock,
    });

    for (const n of [1, 2, 3, 4]) {
      queue.enqueue({
        accountId: "acc_1",
        applyUrl: `https://example.com/job/${n}`,
        company: `Employer ${n}`,
        title: `Role ${n}`,
        rules: {},
      });
    }

    const hydrated = await queue.waitUntilIdle();

    expect(hydrated).toBe(2);
    // First item runs immediately; waits happen before items 2, 3, and 4:
    // After item 1 timeout -> 6s; after item 2 409 -> 10s; after item 3 OK -> reset to 2s.
    expect(observedWaits).toEqual([6_000, 10_000, 2_000]);
    expect(queue.currentGapMs).toBe(2_000);
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(scrapeMock).toHaveBeenCalledWith(
      "https://example.com/job/1",
      {},
      undefined,
      { forceBrowser: true, escalateOn423: false }
    );
  });

  it("deduplicates identical applyUrls within a sync batch", async () => {
    const scrapeMock = vi.fn().mockResolvedValue({
      data: null,
      telemetry: "Skipped (ScrapingAnt: Bot wall HTTP 423)",
    });

    const queue = new Deferred423Queue({
      sleepFn: async () => {},
      scrapeFn: scrapeMock,
    });

    queue.enqueue({
      accountId: "acc_1",
      applyUrl: "https://example.com/job/dup",
      company: "Employer",
      title: "Role",
      rules: {},
    });
    queue.enqueue({
      accountId: "acc_1",
      applyUrl: "https://example.com/job/dup",
      company: "Employer",
      title: "Role",
      rules: {},
    });

    await queue.waitUntilIdle();
    expect(scrapeMock).toHaveBeenCalledTimes(1);
  });
});
