import { prisma } from "@/lib/core/prisma";
import {
  isSynthesizedJobOverviewEcho,
  sanitizeJobDescription,
  scrapeJobPostingJsonLd,
} from "@/lib/opportunities/context";
import type { AccountRules } from "@/lib/validations/rules.schema";

/** Adaptive spacing between background `browser=true` retries (resets to 2s on 200 OK). */
export const DEFERRED_423_GAP_STEPS_MS = [2_000, 6_000, 10_000, 15_000] as const;

export type Deferred423Item = {
  accountId: string;
  applyUrl: string;
  company: string;
  title: string;
  location?: string | null;
  salary?: string | null;
  rules: Partial<AccountRules> | null;
};

export type Deferred423QueueOptions = {
  gapStepsMs?: readonly number[];
  sleepFn?: (ms: number) => Promise<void>;
  scrapeFn?: typeof scrapeJobPostingJsonLd;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Cross-email background drainer for ScrapingAnt HTTP 423 bot-wall deferrals.
 *
 * Weaves `browser=true` retries in between other sync emails so ScrapingAnt's
 * 1-concurrency headless browser slot has time to release without blocking the
 * JobLeads email worker or triggering HTTP 409 cascades.
 */
export class Deferred423Queue {
  private readonly queue: Deferred423Item[] = [];
  private readonly seenUrls = new Set<string>();
  private readonly gapStepsMs: readonly number[];
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly scrapeFn: typeof scrapeJobPostingJsonLd;

  private draining: Promise<void> | null = null;
  private gapStepIndex = 0;
  private processedAny = false;
  private hydratedCount = 0;

  constructor(options: Deferred423QueueOptions = {}) {
    this.gapStepsMs = options.gapStepsMs ?? DEFERRED_423_GAP_STEPS_MS;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.scrapeFn = options.scrapeFn ?? scrapeJobPostingJsonLd;
  }

  /** Current adaptive gap in milliseconds before the next `browser=true` call. */
  get currentGapMs(): number {
    return this.gapStepsMs[this.gapStepIndex] ?? 15_000;
  }

  /** Total items successfully hydrated by this queue during the batch. */
  get hydrated(): number {
    return this.hydratedCount;
  }

  /** Enqueues a 423-deferred job and starts the background drainer if idle. */
  enqueue(item: Deferred423Item): void {
    const urlKey = item.applyUrl.trim();
    if (!urlKey || this.seenUrls.has(urlKey)) return;
    this.seenUrls.add(urlKey);
    this.queue.push(item);

    if (!this.draining) {
      this.draining = this.drainLoop().finally(() => {
        this.draining = null;
      });
    }
  }

  /** Waits for all queued 423 items to finish draining before sync finalizes. */
  async waitUntilIdle(): Promise<number> {
    while (this.draining) {
      await this.draining;
    }
    return this.hydratedCount;
  }

  private async drainLoop(): Promise<void> {
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;

      if (this.processedAny) {
        const waitMs = this.currentGapMs;
        if (waitMs > 0) {
          await this.sleepFn(waitMs);
        }
      }
      this.processedAny = true;

      const label = (
        item.company && item.company !== "Unknown Company"
          ? item.company
          : item.title || "Job"
      ).slice(0, 28);

      try {
        const { data: enriched, telemetry } = await this.scrapeFn(
          item.applyUrl,
          item.rules,
          undefined,
          { forceBrowser: true, escalateOn423: false }
        );

        if (enriched?.description && enriched.description.length >= 200) {
          // Clean 200 OK: slot is free immediately — reset spacing back to baseline.
          this.gapStepIndex = 0;

          const fallbackContext = {
            roleTitle: item.title,
            company: item.company,
            location: item.location ?? null,
            salary: item.salary ?? null,
          };
          const scrubbed = sanitizeJobDescription(
            enriched.description,
            4000,
            fallbackContext
          );
          const hasRealDescription =
            Boolean(scrubbed?.trim()) &&
            !isSynthesizedJobOverviewEcho(scrubbed, fallbackContext);

          if (!hasRealDescription) {
            console.log(
              `  ├─ [LinkParser: 423-Queue] ${label} -> Skipped (No usable job description)`
            );
            continue;
          }

          await prisma.jobOpportunity.updateMany({
            where: {
              accountId: item.accountId,
              applyUrl: item.applyUrl,
            },
            data: {
              description: scrubbed,
              ...(enriched.logoUrl && /^https?:\/\//i.test(enriched.logoUrl)
                ? { logoUrl: enriched.logoUrl }
                : {}),
            },
          });

          this.hydratedCount += 1;
          const kb = (Math.min(scrubbed.length, 4000) / 1000).toFixed(1);
          console.log(
            `  ├─ [LinkParser: 423-Queue] ${label} -> ScrapingAnt (${kb}k)`
          );
        } else {
          const hitContentionOrTimeout =
            /409|timeout|concurrency/i.test(telemetry);
          if (hitContentionOrTimeout) {
            this.gapStepIndex = Math.min(
              this.gapStepIndex + 1,
              this.gapStepsMs.length - 1
            );
          }
          const outcome = telemetry.includes("423")
            ? "Skipped (ScrapingAnt: Bot Wall Detected)"
            : telemetry.includes("409")
              ? "Skipped (ScrapingAnt: Concurrency Limit)"
              : telemetry;
          console.log(`  ├─ [LinkParser: 423-Queue] ${label} -> ${outcome}`);
        }
      } catch {
        this.gapStepIndex = Math.min(
          this.gapStepIndex + 1,
          this.gapStepsMs.length - 1
        );
        console.log(
          `  ├─ [LinkParser: 423-Queue] ${label} -> Skipped (Network Error)`
        );
      }
    }
  }
}
