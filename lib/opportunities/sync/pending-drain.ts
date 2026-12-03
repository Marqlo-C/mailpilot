/**
 * Thin PENDING_AI-only classify path for the "awaiting Ace" chip.
 * Intentionally separate from gatherSyncCandidates / delta / job search so the
 * full Sync Inbox pipeline stays untouched aside from shared processSyncMessage.
 */

import {
  getGmailClientForAccount,
  InsufficientScopeError,
  REAUTH_REQUIRED_MESSAGE,
  isInsufficientScopeError,
} from "@/lib/gmail/google";
import {
  clampOllamaConcurrency,
  isOllamaCircuitTripped,
  loadCandidateProfileSummary,
  type LlmProvider,
} from "@/lib/ai";
import { prisma } from "@/lib/core/prisma";
import {
  flushSyncBatchSummary,
  initSyncBatchTelemetry,
  logStory,
  syncLog,
} from "@/lib/logging";
import { resolveIngestionRules } from "@/lib/gmail/sync";
import { parseAccountRules } from "@/lib/validations/rules.schema";
import { isRateLimited, sleep, RATE_LIMIT_BASE_MS } from "./candidates";
import { SYNC_KIND_QUEUED } from "./kinds";
import {
  clampPendingAiDrain,
  DEFAULT_PENDING_AI_DRAIN,
} from "./limits";
import { processSyncMessage } from "./processor";
import { Deferred423Queue } from "./deferred-423-queue";

function normalizeProvider(value: string | null | undefined): LlmProvider {
  return value === "LOCAL_OLLAMA" ? "LOCAL_OLLAMA" : "OPENROUTER";
}

export type PendingAiDrainResult = {
  processed: number;
  opportunitiesUpserted: number;
  createdCount: number;
  updatedCount: number;
};

/**
 * Classify up to `pendingAiDrainLimit` oldest PENDING_AI rows.
 * Does not run delta/search and does not advance `lastSyncedAt`.
 */
export async function runPendingAiQueueDrain(
  accountId: string,
  options?: { syncStartedAt?: number }
): Promise<PendingAiDrainResult> {
  const drainStartedAt = options?.syncStartedAt ?? Date.now();
  let didFinalizeSyncState = false;
  initSyncBatchTelemetry({
    startTime: drainStartedAt,
    deferAutoSummary: true,
  });
  try {
    const account = await prisma.account.findUnique({
      where: { id: accountId },
      include: {
        settings: true,
        profile: {
          include: {
            experiences: { orderBy: { displayOrder: "asc" }, take: 4 },
            education: true,
            projects: { take: 4 },
          },
        },
      },
    });

    if (!account || !account.isActive) {
      throw new Error("Account not found or inactive");
    }

    const accountRules = parseAccountRules(account.settings?.rules);
    const pendingAiDrainLimit = clampPendingAiDrain(
      accountRules.pendingAiDrainLimit ?? DEFAULT_PENDING_AI_DRAIN
    );

    const pendingRows =
      pendingAiDrainLimit > 0
        ? await prisma.emailMessage.findMany({
            where: {
              accountId: account.id,
              emailCategory: "PENDING_AI",
            },
            select: { messageId: true },
            orderBy: { createdAt: "asc" },
            take: pendingAiDrainLimit,
          })
        : [];
    const targetIds = pendingRows.map((row) => row.messageId);

    logStory(syncLog, "Ace queue drain starting", {
      mailbox: account.email,
      "queued to review": targetIds.length,
      "drain cap": pendingAiDrainLimit,
    });

    if (targetIds.length === 0) {
      await prisma.account.update({
        where: { id: accountId },
        data: {
          isSyncing: false,
          syncError: null,
          syncKind: null,
          syncTotal: null,
          lastSyncProcessed: 0,
          syncPendingTotal: null,
          lastSyncPendingProcessed: null,
        },
      });
      didFinalizeSyncState = true;

      try {
        const settings = await prisma.accountSettings.findUnique({
          where: { accountId },
          select: { rules: true },
        });
        const currentRules = parseAccountRules(settings?.rules);
        const rulesPayload = JSON.parse(
          JSON.stringify({ ...currentRules, lastSyncCreatedCount: 0 })
        );
        await prisma.accountSettings.upsert({
          where: { accountId },
          create: {
            accountId,
            rules: rulesPayload,
          },
          update: {
            rules: rulesPayload,
          },
        });
      } catch {
        // Non-fatal settings update
      }

      return {
        processed: 0,
        opportunitiesUpserted: 0,
        createdCount: 0,
        updatedCount: 0,
      };
    }

    const gmail = await getGmailClientForAccount(account);
    const rules = await resolveIngestionRules(
      accountId,
      account.settings?.rules
    );
    const llmProvider = normalizeProvider(account.settings?.llmProvider);
    const candidateProfile = await loadCandidateProfileSummary(accountId);

    const configuredOllamaUrl = account.settings?.localOllamaUrl ?? "";
    let ollamaDownForSync = false;
    if (
      llmProvider === "LOCAL_OLLAMA" &&
      !rules.allowCloudFallback &&
      isOllamaCircuitTripped(configuredOllamaUrl)
    ) {
      ollamaDownForSync = true;
      logStory(
        syncLog,
        "Local Ollama offline — Ace queue will re-park as PENDING_AI.",
        { url: configuredOllamaUrl },
        "warn"
      );
    }

    await prisma.account.update({
      where: { id: accountId },
      data: {
        syncKind: SYNC_KIND_QUEUED,
        syncTotal: targetIds.length,
        lastSyncProcessed: 0,
        syncPendingTotal: targetIds.length,
        lastSyncPendingProcessed: 0,
        syncHeartbeatAt: new Date(),
      },
    });

    let opportunitiesUpserted = 0;
    let createdCount = 0;
    let updatedCount = 0;
    let nextIndex = 0;
    let completedCount = 0;
    let isCancelled = false;

    const PROGRESS_THROTTLE_MS = 1_500;
    let lastProgressFlushAt = 0;
    let progressFlushInFlight: Promise<void> | null = null;

    const flushDrainProgress = async (force = false): Promise<void> => {
      const now = Date.now();
      if (!force && (progressFlushInFlight || now - lastProgressFlushAt < PROGRESS_THROTTLE_MS)) {
        return;
      }
      if (progressFlushInFlight) {
        await progressFlushInFlight;
        if (!force && Date.now() - lastProgressFlushAt < PROGRESS_THROTTLE_MS) {
          return;
        }
      }
      const runFlush = async () => {
        lastProgressFlushAt = Date.now();
        try {
          const updatedState = await prisma.account.update({
            where: { id: accountId },
            data: {
              syncHeartbeatAt: new Date(),
              lastSyncProcessed: completedCount,
              lastSyncPendingProcessed: completedCount,
            },
            select: { isSyncing: true, syncError: true },
          });
          if (!updatedState.isSyncing) {
            if (updatedState.syncError?.includes("Auto-reset")) {
              await prisma.account.update({
                where: { id: accountId },
                data: {
                  isSyncing: true,
                  syncError: null,
                  syncHeartbeatAt: new Date(),
                },
              });
            } else {
              isCancelled = true;
              logStory(
                syncLog,
                "Ace queue drain cancelled early.",
                { "reviewed so far": `${completedCount} / ${targetIds.length}` },
                "warn"
              );
            }
          }
        } catch {
          // Non-fatal progress update
        } finally {
          progressFlushInFlight = null;
        }
      };
      progressFlushInFlight = runFlush();
      await progressFlushInFlight;
    };

    const deferred423Queue = new Deferred423Queue();
    let parsedCount = 0;

    const concurrencyLimit =
      llmProvider === "LOCAL_OLLAMA"
        ? clampOllamaConcurrency(rules.ollamaConcurrency)
        : 3;

    async function worker(): Promise<void> {
      while (nextIndex < targetIds.length && !isCancelled) {
        const currentIndex = nextIndex++;
        if (currentIndex >= targetIds.length) break;

        const messageId = targetIds[currentIndex];

        try {
          const processResult = await processSyncMessage({
            gmail,
            account: activeAccount,
            messageId,
            index: currentIndex + 1,
            total: targetIds.length,
            rules,
            candidateProfile,
            ollamaDownForSync,
            syncStartedAt: drainStartedAt,
            deferred423Queue,
          });
          opportunitiesUpserted += processResult.opportunitiesUpserted;
          createdCount += processResult.createdCount;
          updatedCount += processResult.updatedCount;
          parsedCount += processResult.parsedCount ?? 0;
          ollamaDownForSync = processResult.ollamaDownForSync;
        } catch (error) {
          syncLog.error(
            { err: error, messageId },
            "Ace queue drain failed for message"
          );
          if (isRateLimited(error)) {
            await sleep(RATE_LIMIT_BASE_MS * 2);
          }
        }

        completedCount++;
        await flushDrainProgress(completedCount >= targetIds.length);
        if (isCancelled) break;
      }
    }

    const activeAccount = account;
    const workerCount = Math.min(concurrencyLimit, targetIds.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    const deferredHydrated = await deferred423Queue.waitUntilIdle();
    parsedCount += deferredHydrated;
    flushSyncBatchSummary({ parsedCount });

    await prisma.account.update({
      where: { id: accountId },
      data: {
        isSyncing: false,
        syncError: null,
        syncKind: null,
        lastSyncProcessed: createdCount,
        syncTotal: null,
        syncPendingTotal: null,
        lastSyncPendingProcessed: null,
      },
    });
    didFinalizeSyncState = true;

    try {
      const settings = await prisma.accountSettings.findUnique({
        where: { accountId },
        select: { rules: true },
      });
      const currentRules = parseAccountRules(settings?.rules);
      const rulesPayload = JSON.parse(
        JSON.stringify({ ...currentRules, lastSyncCreatedCount: createdCount })
      );
      await prisma.accountSettings.upsert({
        where: { accountId },
        create: {
          accountId,
          rules: rulesPayload,
        },
        update: {
          rules: rulesPayload,
        },
      });
    } catch {
      // Non-fatal settings update
    }

    logStory(syncLog, "Ace queue drain finished", {
      "messages attempted": targetIds.length,
      "opportunities touched": opportunitiesUpserted,
      "opportunities created": createdCount,
    });

    return {
      processed: targetIds.length,
      opportunitiesUpserted,
      createdCount,
      updatedCount,
    };
  } catch (error) {
    if (
      error instanceof InsufficientScopeError ||
      isInsufficientScopeError(error)
    ) {
      throw new InsufficientScopeError(REAUTH_REQUIRED_MESSAGE);
    }
    throw error;
  } finally {
    if (!didFinalizeSyncState) {
      try {
        await prisma.account.update({
          where: { id: accountId },
          data: {
            isSyncing: false,
            syncKind: null,
            syncTotal: null,
            syncPendingTotal: null,
            lastSyncPendingProcessed: null,
          },
        });
      } catch {
        // Non-fatal finalize
      }
    }
  }
}
