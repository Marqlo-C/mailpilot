import type { gmail_v1 } from "googleapis";

import { cleanEmailPayload } from "@/lib/ai/email-cleaner";
import {
  extractMessageBody,
  isOllamaCircuitTripped,
  shouldClassifyEmail,
  type LlmProvider,
} from "@/lib/ai";
import {
  classifyJobEmailWithOutcome,
  type ClassifyEmailOutcome,
  type JobClassification,
  extractMessageHtml,
  isValidEmployerName,
  isValidRoleTitle,
  sanitizeRoleTitle,
} from "@/lib/ai/classification";
import { resolveApplicationType } from "@/lib/opportunities/application-method";
import {
  isJobLeadsEmail,
  parseJobLeadsDigest,
  recoverJobLeadsCompany,
} from "./jobleads";
import {
  isGlassdoorEmail,
  parseGlassdoorDigest,
} from "./glassdoor";
import {
  isLinkedInEmail,
  parseLinkedInDigest,
} from "./linkedin";
import {
  isIndeedEmail,
  parseIndeedDigest,
} from "./indeed";
import type { Deferred423Queue } from "./deferred-423-queue";
import {
  extractSalaryFromText,
  normalizeSalaryDisplay,
  parseSalaryMax,
  sanitizeCompanyName,
  type CandidateProfileSummary,
} from "@/lib/ai/classifier";
import {
  initSyncBatchTelemetry,
  logCompactSyncCard,
  logStory,
  syncLog,
} from "@/lib/logging";
import {
  buildSynthesizedJobOverview,
  extractCleanSnippet,
  isQualificationsOnlyDescription,
  isSynthesizedJobOverviewEcho,
  isUnspecifiedPostedAt,
  normalizePostedAt,
  relativeTimeToIso,
  resolveJobOpportunity,
  sanitizeJobDescription,
  scrapeJobPostingJsonLd,
  unwrapTrackingUrl,
} from "@/lib/opportunities/context";
import {
  extractMatchCandidateLens,
  evaluateOpportunityMatch,
  resolveOpportunityMatch,
  resolveEffectiveScoringEngine,
} from "@/lib/matching";
import { JOB_BOARD_KEYWORDS } from "@/lib/constants/job-sources";
import { prisma } from "@/lib/core/prisma";
import { parseFromHeader, type ClassifiableAccount } from "@/lib/gmail/sync";
import type { parseAccountRules } from "@/lib/validations/rules.schema";
import { withRateLimitRetry } from "./candidates";
import { persistSyncOpportunity } from "./dedupe";

/**
 * Shared per-domain schedule to space requests to the exact same host
 * across concurrent messages and digest loops, avoiding bursts or 429 rate limits.
 */
const nextAvailableByDomain = new Map<string, number>();
const SAME_DOMAIN_DELAY_MS = 250;
const LINK_HYDRATION_CONCURRENCY = 3;

function scheduleDomainSlot(
  domain: string,
  delayMs: number = SAME_DOMAIN_DELAY_MS
): number {
  const now = Date.now();
  if (nextAvailableByDomain.size > 200) {
    for (const [d, time] of nextAvailableByDomain.entries()) {
      if (time < now - 60000) {
        nextAvailableByDomain.delete(d);
      }
    }
  }
  const nextSlot = Math.max(now, nextAvailableByDomain.get(domain) ?? 0);
  nextAvailableByDomain.set(domain, nextSlot + delayMs);
  return nextSlot - now;
}

function normalizeProvider(value: string | null | undefined): LlmProvider {
  return value === "LOCAL_OLLAMA" ? "LOCAL_OLLAMA" : "OPENROUTER";
}

function getHeader(
  headers: gmail_v1.Schema$MessagePartHeader[] | undefined,
  name: string
): string | undefined {
  return (
    headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ??
    undefined
  );
}

export type ProcessSyncMessageInput = {
  gmail: gmail_v1.Gmail;
  account: ClassifiableAccount;
  messageId: string;
  index: number;
  total: number;
  rules: ReturnType<typeof parseAccountRules>;
  candidateProfile: CandidateProfileSummary | null;
  ollamaDownForSync: boolean;
  syncStartedAt?: number;
  deferred423Queue?: Deferred423Queue;
};

export type ProcessSyncMessageResult = {
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  opportunitiesUpserted: number;
  tier: "OLLAMA" | "CLOUD" | "PARSER" | "NONE";
  ollamaDownForSync: boolean;
  usedScrapingAnt?: boolean;
  parsedCount?: number;
};

export async function processSyncMessage(
  params: ProcessSyncMessageInput
): Promise<ProcessSyncMessageResult> {
  const {
    gmail,
    account,
    messageId,
    index,
    total,
    rules,
    candidateProfile,
    syncStartedAt,
    deferred423Queue,
  } = params;

  const effectiveSyncStartedAt = syncStartedAt ?? Date.now();
  if (index === 1 && !deferred423Queue) {
    initSyncBatchTelemetry({ startTime: effectiveSyncStartedAt });
  }

  let ollamaDownForSync = params.ollamaDownForSync;
  const accountId = account.id;

  let message: gmail_v1.Schema$Message;
  try {
    const res = await withRateLimitRetry(() =>
      gmail.users.messages.get({
        userId: "me",
        id: messageId,
        format: "full",
      })
    );
    message = res.data;
  } catch (fetchErr: unknown) {
    const is404 =
      (typeof fetchErr === "object" &&
        fetchErr !== null &&
        (("status" in fetchErr &&
          (fetchErr as { status?: number }).status === 404) ||
          ("code" in fetchErr &&
            (fetchErr as { code?: number }).code === 404))) ||
      (fetchErr instanceof Error &&
        fetchErr.message.toLowerCase().includes("notfound"));

    if (is404) {
      await prisma.emailMessage.updateMany({
        where: { accountId, messageId },
        data: {
          emailCategory: "IRRELEVANT",
          rawBody: null,
        },
      });

      logCompactSyncCard({
        index,
        total,
        subject: "(Message deleted or moved)",
        messageId,
        isJob: false,
        routing: [],
        skipReason: "Message not found in Gmail (404)",
        syncStartedAt: effectiveSyncStartedAt,
      });

      return {
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 1,
        opportunitiesUpserted: 0,
        tier: "NONE",
        ollamaDownForSync,
      };
    }
    throw fetchErr;
  }

  const headers = message.payload?.headers;
  const subject = getHeader(headers, "Subject") ?? "";
  const from = getHeader(headers, "From");
  const sender = from ? parseFromHeader(from) : null;
  const isJobLeads = isJobLeadsEmail(sender?.email, sender?.name, from);
  const isGlassdoor = isGlassdoorEmail(sender?.email, sender?.name, from);
  const isLinkedIn = isLinkedInEmail(sender?.email, sender?.name, from);
  const isIndeed = isIndeedEmail(sender?.email, sender?.name, from);
  const needsRawHtml = isJobLeads || isGlassdoor || isLinkedIn || isIndeed;
  const fullRawBody = extractMessageBody(message.payload, needsRawHtml);
  const rawHtml = needsRawHtml ? extractMessageHtml(message.payload) : null;
  const cleanedText = cleanEmailPayload(
    (rawHtml || fullRawBody).trim().length > 0
      ? (rawHtml || fullRawBody)
      : message.snippet ?? subject
  );

  // Fast-path: Filter out promotional & marketing emails without LLM invocation
  if (
    !shouldClassifyEmail({
      subject,
      body: cleanedText,
      fromEmail: sender?.email ?? null,
    })
  ) {
    await prisma.emailMessage.updateMany({
      where: { accountId, messageId },
      data: {
        emailCategory: "IRRELEVANT",
        rawBody: null,
      },
    });

    logCompactSyncCard({
      index,
      total,
      subject,
      messageId,
      isJob: false,
      routing: [],
      skipReason: "Non-Job / Marketing or Newsletter",
      syncStartedAt: effectiveSyncStartedAt,
    });

    return {
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 1,
      opportunitiesUpserted: 0,
      tier: "NONE",
      ollamaDownForSync,
    };
  }

  const llmProvider = normalizeProvider(account.settings?.llmProvider);
  const configuredOllamaUrl = account.settings?.localOllamaUrl ?? "";

  let classification: JobClassification | null = null;
  let classificationOutcome: ClassifyEmailOutcome | null = null;

  // Direct Deterministic Parsers (JobLeads / Glassdoor / LinkedIn / Indeed): bypass LLM
  // when the email matches a structured digest schema; return null to fall back to the LLM otherwise.
  if (isJobLeads && rawHtml) {
    const jobleadsResult = parseJobLeadsDigest(rawHtml, {
      subject,
      receivedAt: message.internalDate
        ? new Date(Number(message.internalDate))
        : new Date(),
    });
    if (jobleadsResult && jobleadsResult.jobs.length > 0) {
      classification = jobleadsResult;
    }
  } else if (isGlassdoor && rawHtml) {
    const glassdoorResult = parseGlassdoorDigest(rawHtml, {
      subject,
      receivedAt: message.internalDate
        ? new Date(Number(message.internalDate))
        : new Date(),
    });
    if (glassdoorResult && glassdoorResult.jobs.length > 0) {
      classification = glassdoorResult;
    }
  } else if (isLinkedIn && rawHtml) {
    const linkedInResult = parseLinkedInDigest(rawHtml);
    if (linkedInResult && linkedInResult.jobs.length > 0) {
      classification = linkedInResult;
    }
  } else if (isIndeed && rawHtml) {
    const indeedResult = parseIndeedDigest(rawHtml);
    if (indeedResult && indeedResult.jobs.length > 0) {
      classification = indeedResult;
    }
  }

  const shouldFastFailLocalOllama =
    !classification &&
    llmProvider === "LOCAL_OLLAMA" &&
    !rules.allowCloudFallback &&
    (ollamaDownForSync || isOllamaCircuitTripped(configuredOllamaUrl));

  if (!classification && !shouldFastFailLocalOllama) {
    try {
      classificationOutcome = await classifyJobEmailWithOutcome({
        llmProvider,
        localOllamaUrl: account.settings?.localOllamaUrl,
        ollamaModel: account.settings?.ollamaModel,
        subject,
        body: cleanedText,
        fromEmail: sender?.email ?? null,
        fromName: sender?.name ?? null,
        candidateProfile,
        allowCloudFallback: rules.allowCloudFallback,
        accountId: account.id,
        accountRules: rules,
        priority: "low",
        receivedAt: message.internalDate
          ? new Date(Number(message.internalDate))
          : new Date(),
      });
      if (classificationOutcome.status === "ok") {
        classification = classificationOutcome.classification;
      }
    } catch (err) {
      syncLog.warn(
        { err, messageId },
        "AI classification failed — checking fallback options"
      );
      classificationOutcome = {
        status: "transient_failure",
        reason: err instanceof Error ? err.message : String(err),
      };
      classification = null;
    }

    if (
      llmProvider === "LOCAL_OLLAMA" &&
      !rules.allowCloudFallback &&
      isOllamaCircuitTripped(configuredOllamaUrl) &&
      !ollamaDownForSync
    ) {
      ollamaDownForSync = true;
      logStory(
        syncLog,
        "Local Ollama detected offline during sync pass. Fast-parking remaining messages as PENDING_AI.",
        { url: configuredOllamaUrl },
        "warn"
      );
    }
  }

  const routingLines =
    classification?.routingLines && classification.routingLines.length > 0
      ? classification.routingLines
      : [
          llmProvider === "LOCAL_OLLAMA"
            ? shouldFastFailLocalOllama
              ? "Tier 1: LOCAL_OLLAMA -> BYPASSED (Circuit Open) [0ms]"
              : "Tier 1: LOCAL_OLLAMA -> FAILED"
            : "Tier 1: LOCAL_OLLAMA -> NOT CONFIGURED",
          rules.allowCloudFallback
            ? "Tier 2: CLOUD_BYOK   -> FAILED / SKIPPED"
            : "Tier 2: CLOUD_BYOK   -> DISABLED (allowCloudFallback=false)",
        ];

  let tier: "OLLAMA" | "CLOUD" | "PARSER" | "NONE" = "NONE";
  if (classification?.sourceTier === "TIER 1 (OLLAMA)") {
    tier = "OLLAMA";
  } else if (classification?.sourceTier === "TIER 2 (CLOUD)") {
    tier = "CLOUD";
  } else if (
    classification?.classificationMethod === "HEURISTIC" ||
    routingLines.some((r) => /Tier 3:\s*[A-Z0-9_]+_PARSER/i.test(r))
  ) {
    tier = "PARSER";
  } else if (classification) {
    tier = llmProvider === "LOCAL_OLLAMA" ? "OLLAMA" : "CLOUD";
  }

  const hasNoActionablePayload =
    (!classification?.jobs || classification.jobs.length === 0) &&
    classification?.email_category !== "APPLICATION_STATUS";

  if (
    !classification ||
    !classification.is_job_related ||
    hasNoActionablePayload ||
    classification.email_category === "IRRELEVANT"
  ) {
    let skipReason = "Non-Job / Marketing or Newsletter";
    const threadId = message.threadId ?? messageId;
    const emailDate = message.internalDate
      ? new Date(Number(message.internalDate))
      : new Date();

    if (classification) {
      // Evaluated and confirmed not a job -> clear from PENDING_AI
      await prisma.emailMessage.updateMany({
        where: { accountId, messageId },
        data: {
          emailCategory: "IRRELEVANT",
          rawBody: null,
        },
      });
      skipReason = "Confirmed Non-Job / IRRELEVANT";
    } else if (
      classificationOutcome?.status === "parse_failure" ||
      classificationOutcome?.status === "prefiltered"
    ) {
      await prisma.emailMessage.upsert({
        where: {
          accountId_messageId: {
            accountId,
            messageId,
          },
        },
        create: {
          accountId,
          messageId,
          threadId,
          subject,
          fromEmail: sender?.email ?? null,
          fromName: sender?.name ?? null,
          emailCategory: "IRRELEVANT",
          emailDate,
          snippet: extractCleanSnippet(cleanedText, 500, 1500, {
            roleTitle: subject,
            company: sender?.name ?? undefined,
          }),
          rawBody: null,
        },
        update: {
          emailCategory: "IRRELEVANT",
          rawBody: null,
        },
      });
      skipReason =
        classificationOutcome.status === "parse_failure"
          ? "Marked IRRELEVANT (Malformed AI Output)"
          : "Non-Job / Marketing or Newsletter";
    } else {
      // Both Ollama and Cloud were unavailable or rate-limited -> park as PENDING_AI
      await prisma.emailMessage.upsert({
        where: {
          accountId_messageId: {
            accountId,
            messageId,
          },
        },
        create: {
          accountId,
          messageId,
          threadId,
          subject,
          fromEmail: sender?.email ?? null,
          fromName: sender?.name ?? null,
          emailCategory: "PENDING_AI",
          emailDate,
          snippet: extractCleanSnippet(cleanedText, 500, 1500, {
            roleTitle: subject,
            company: sender?.name ?? undefined,
          }),
          rawBody: null,
        },
        update: {
          emailCategory: "PENDING_AI",
          snippet: extractCleanSnippet(cleanedText, 500, 1500, {
            roleTitle: subject,
            company: sender?.name ?? undefined,
          }),
          rawBody: null,
        },
      });
      skipReason = "Parked as PENDING_AI (Model Unavailable)";
    }

    logCompactSyncCard({
      index,
      total,
      subject,
      messageId,
      isJob: false,
      routing: routingLines,
      skipReason,
      syncStartedAt: effectiveSyncStartedAt,
    });

    return {
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 1,
      opportunitiesUpserted: 0,
      tier,
      ollamaDownForSync,
    };
  }

  const threadId = message.threadId ?? messageId;
  const emailDate = message.internalDate
    ? new Date(Number(message.internalDate))
    : new Date();

  // Root level aggregator debiasing (Prevents StudySmarter/Vaia bleed)
  if (/studysmarter|vaia|jobleads/i.test(classification.company_name || "")) {
    classification.company_name = "Unknown Company";
  }

  for (const job of classification.jobs) {
    // 1. Validate and unwrap URLs (Fixes Localhost 404s)
    if (job.applyUrl) {
      const unwrapped = unwrapTrackingUrl(job.applyUrl);
      job.applyUrl = unwrapped && /^https?:\/\//i.test(unwrapped) ? unwrapped : null;
    }
    job.applicationType = resolveApplicationType({
      applyUrl: job.applyUrl,
      recipientEmail: job.recipientEmail,
      isEasyApply: job.isEasyApply,
    });

    // 2. JobLeads & Aggregator Garbage Scrubbing
    const companyNoSpace = (job.company || "").replace(/\s+/g, "").toLowerCase();
    if (
      companyNoSpace.includes("basedonyour") ||
      companyNoSpace.includes("savedsearch") ||
      companyNoSpace.includes("jobalert") ||
      companyNoSpace.includes("toppicks") ||
      companyNoSpace === "jobleads" ||
      companyNoSpace === "jobleadsgmbh"
    ) {
      const recovered =
        rawHtml && job.title ? recoverJobLeadsCompany(job.title, rawHtml) : null;
      job.company = recovered || "Unknown Company";
    }

    if (job.title) {
      job.title = sanitizeRoleTitle(job.title);
    }

    // 3. StudySmarter / Vaia Aggregator De-biasing
    if (/studysmarter|vaia/i.test(job.company || "")) {
      const match = job.title?.match(/\(([^)]+)\)$/);
      if (match && match[1] && !/m\/f\/d|remote|hybrid|part.?time|full.?time/i.test(match[1])) {
        job.company = match[1].trim();
        job.title = job.title!.replace(/\([^)]+\)$/, "").trim();
      } else {
        job.company = sender?.name || "StudySmarter";
      }
    }

    job.company = sanitizeCompanyName(job.company);

    if (job.salary) {
      job.salary = normalizeSalaryDisplay(job.salary);
      if (job.salary && typeof job.salaryMax !== "number") {
        job.salaryMax = parseSalaryMax(job.salary);
      }
    }

    if (job.postedAt) {
      job.postedAt =
        relativeTimeToIso(job.postedAt, emailDate) ??
        normalizePostedAt(job.postedAt, null, emailDate);
    }

    // 4. Pre-scrub descriptions BEFORE database persistence
    const fallbackContext = {
      roleTitle: job.title,
      company: job.company,
      location: job.location,
      salary: job.salary,
    };
    const scrubbed = sanitizeJobDescription(job.description || "", 4000, fallbackContext);
    
    // Force DB to hold the clean synthesized string if it was just an alert banner
    job.description = scrubbed || buildSynthesizedJobOverview(fallbackContext);
  }

  // Evaluate inbound jobs (both rich specs and minimal leads via deterministic matching)
  if (candidateProfile) {
    const candidateLens = extractMatchCandidateLens(
      candidateProfile,
      candidateProfile.persona
    );
    const effectiveEngine = resolveEffectiveScoringEngine(rules);
    const forceReevaluate = effectiveEngine === "embedded" || effectiveEngine === "hybrid";

    for (const job of classification.jobs) {
      if (
        forceReevaluate ||
        !job.matchScore ||
        job.matchScore === 0 ||
        /company are not directly related/i.test(job.matchReason || "") ||
        /digest recommendation/i.test(job.matchReason || "")
      ) {
        const normalized = resolveJobOpportunity({
          company: job.company,
          title: job.title,
          description: job.description,
          location: job.location,
          salary: job.salary,
          postedAt: job.postedAt,
          applyUrl: job.applyUrl,
        });
        const evaluated = await resolveOpportunityMatch({
          opportunity: normalized,
          candidate: candidateLens,
          rules,
          profile: candidateProfile,
          accountId: account.id,
        });
        job.matchScore = evaluated.score;
        job.heuristicScore = evaluated.heuristicResult.score;
        job.matchReason = evaluated.reason;
        job.scoringEngineUsed = evaluated.scoringEngineUsed;
        job.scoringDetails = evaluated.reason;
        job.classificationMethod =
          evaluated.scoringEngineUsed === "heuristic"
            ? "HEURISTIC"
            : evaluated.scoringEngineUsed === "hybrid"
              ? "HYBRID"
              : "AI";
      }
    }
  } else {
    for (const job of classification.jobs) {
      if (!job.matchScore || job.matchScore === 0) {
        job.matchScore = 75;
        job.matchReason = "Lead identified from inbox.";
      }
    }
  }

  // Link Parser Enrichment: hydrate thin or quals-only jobs via public JSON-LD in parallel pools
  const thinJobs = classification.jobs.filter(
    (job) =>
      (!job.description ||
        job.description.length < 300 ||
        isQualificationsOnlyDescription(job.description)) &&
      Boolean(job.applyUrl && /^https?:\/\//i.test(job.applyUrl))
  );

  const enrichedUrls = new Set<string>();
  const deferred423Jobs: typeof thinJobs = [];
  const linkParserEntries: string[] = [];
  let usedScrapingAnt = false;
  let parsedCount = 0;

  if (thinJobs.length > 0) {
    // 1. Deduplicate by applyUrl so identical cards in multi-job digests don't bleed into each other
    const uniqueThinJobs: typeof thinJobs = [];
    for (const job of thinJobs) {
      if (!job.applyUrl || enrichedUrls.has(job.applyUrl)) {
        continue;
      }
      enrichedUrls.add(job.applyUrl);
      uniqueThinJobs.push(job);
    }

    const defer423ToTail = Boolean(deferred423Queue) || uniqueThinJobs.length > 1;

    // 2. Per-domain rate limit tracking: space requests to the exact same domain by 250ms
    async function enrichJob(
      job: (typeof thinJobs)[number],
      scrapingAntOpts?: { escalateOn423?: boolean; forceBrowser?: boolean }
    ) {
      let domain = "default";
      try {
        domain = new URL(job.applyUrl!).hostname.toLowerCase();
      } catch {
        domain = "default";
      }

      // Schedule next available slot for this domain across concurrent workers
      const waitMs = scheduleDomainSlot(domain, SAME_DOMAIN_DELAY_MS);
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }

      try {
        const { data: enriched, telemetry } = await scrapeJobPostingJsonLd(
          job.applyUrl!,
          rules,
          undefined,
          scrapingAntOpts
        );
        if (telemetry.includes("ScrapingAnt")) {
          usedScrapingAnt = true;
        }

        // Pass 1: defer HTTP 423 bot-wall hits so all fast 1-credit jobs finish
        // cleanly before any headless browser=true escalation runs at the tail.
        if (
          !enriched &&
          scrapingAntOpts?.escalateOn423 === false &&
          !scrapingAntOpts.forceBrowser &&
          telemetry.includes("423")
        ) {
          deferred423Jobs.push(job);
          return;
        }

        if (enriched) {
          if (enriched.logoUrl && /^https?:\/\//i.test(enriched.logoUrl)) {
            job.logoUrl = enriched.logoUrl;
          }
          if (!enriched.salary && enriched.description) {
            const extracted = extractSalaryFromText(enriched.description);
            if (extracted) {
              enriched.salary = extracted;
            }
          }
          if (enriched.salary && (!job.salary || !normalizeSalaryDisplay(job.salary))) {
            job.salary = normalizeSalaryDisplay(enriched.salary);
          }
          if (job.salary && typeof job.salaryMax !== "number") {
            job.salaryMax = parseSalaryMax(job.salary);
          }

          // Prefer structured scrape markdown (preserves headings / lists for the card modal).
          // overviewSnippet is card-teaser-only and is derived at read time — no dual-write.
          // Also replace quals-only residue left by the old Qualifications splice bug.
          const shouldReplaceDescription =
            Boolean(enriched.description) &&
            (enriched.description!.length > (job.description?.length ?? 0) ||
              isQualificationsOnlyDescription(job.description) ||
              ((job.description?.length ?? 0) < 300 &&
                Boolean(enriched.overviewSnippet)));
          if (shouldReplaceDescription && enriched.description) {
            const fallbackContext = {
              roleTitle: job.title,
              company: job.company,
              location: job.location,
              salary: job.salary,
            };
            const scrubbed = sanitizeJobDescription(enriched.description, 4000, fallbackContext);
            const scrubbedIsSynthesized =
              !scrubbed || isSynthesizedJobOverviewEcho(scrubbed, fallbackContext);
            const existingIsReal =
              Boolean(job.description?.trim()) &&
              !isSynthesizedJobOverviewEcho(job.description, fallbackContext);
            if (!scrubbedIsSynthesized || !existingIsReal) {
              job.description = scrubbed || buildSynthesizedJobOverview(fallbackContext);
            }
          }
          if (enriched.applyUrl && /^https?:\/\//i.test(enriched.applyUrl)) {
            job.applyUrl = enriched.applyUrl;
          }
          if (typeof enriched.isEasyApply === "boolean") {
            job.isEasyApply = enriched.isEasyApply;
          }
          job.applicationType = resolveApplicationType({
            applyUrl: job.applyUrl,
            recipientEmail: job.recipientEmail,
            isEasyApply: job.isEasyApply,
          });
          const isGarbageCompany =
            !job.company ||
            job.company === "Unknown Company" ||
            !isValidEmployerName(job.company) ||
            JOB_BOARD_KEYWORDS.some((kw) => (job.company || "").toLowerCase().includes(kw));

          // In digests, ALWAYS OVERWRITE aggregator names with the real scraped company
          if (
            enriched.company &&
            isValidEmployerName(enriched.company) &&
            isGarbageCompany
          ) {
            job.company = sanitizeCompanyName(enriched.company);
          }

          const isGarbageTitle =
            !job.title ||
            job.title === "Role" ||
            !isValidRoleTitle(job.title);

          if (
            enriched.title &&
            isValidRoleTitle(enriched.title) &&
            isGarbageTitle
          ) {
            job.title = sanitizeRoleTitle(enriched.title);
          }

          if (
            enriched.location &&
            (!job.location ||
             /unspecified/i.test(job.location) ||
             /^\d{5}(?:-\d{4})?$/.test(job.location.trim()))
          ) {
            job.location = enriched.location;
          }
          if ((!job.salary || !normalizeSalaryDisplay(job.salary)) && job.description) {
            const extracted = extractSalaryFromText(job.description);
            if (extracted) {
              job.salary = extracted;
            }
          }
          if (job.salary && typeof job.salaryMax !== "number") {
            job.salaryMax = parseSalaryMax(job.salary);
          }

          if (isUnspecifiedPostedAt(job.postedAt)) {
            const backfilledPostedAt =
              relativeTimeToIso(enriched.datePosted, emailDate) ??
              normalizePostedAt(
                enriched.datePosted,
                enriched.description || job.description,
                emailDate
              );
            if (backfilledPostedAt) {
              job.postedAt = backfilledPostedAt;
            } else {
              job.postedAt = null;
            }
          } else {
            job.postedAt =
              relativeTimeToIso(job.postedAt, emailDate) ??
              normalizePostedAt(job.postedAt, null, emailDate);
          }

          // Recalculate matchScore and matchReason with the newly hydrated rich spec
          if (candidateProfile && job.description && job.description.length >= 300) {
            const candidateLens = extractMatchCandidateLens(
              candidateProfile,
              candidateProfile.persona
            );
            const normalized = resolveJobOpportunity({
              company: job.company,
              title: job.title,
              description: job.description,
              location: job.location,
              salary: job.salary,
              postedAt: job.postedAt,
              applyUrl: job.applyUrl,
            });
            const evaluated = await resolveOpportunityMatch({
              opportunity: normalized,
              candidate: candidateLens,
              rules,
              profile: candidateProfile,
              accountId: account.id,
            });
            job.matchScore = evaluated.score;
            job.heuristicScore = evaluated.heuristicResult.score;
            job.matchReason = evaluated.reason;
            job.scoringEngineUsed = evaluated.scoringEngineUsed;
            job.scoringDetails = evaluated.reason;
            job.classificationMethod =
              evaluated.scoringEngineUsed === "heuristic"
                ? "HEURISTIC"
                : evaluated.scoringEngineUsed === "hybrid"
                  ? "HYBRID"
                  : "AI";
          }
        }

        const targetLabel = (
          job.company && job.company !== "Unknown Company"
            ? job.company
            : job.title || "Job"
        ).slice(0, 28);

        let outcome = telemetry;
        if (outcome.includes("423") || outcome.includes("Bot wall")) {
          outcome = "Skipped (ScrapingAnt: Bot Wall Detected)";
        } else if (outcome.includes("409") || outcome.includes("concurrency") || outcome.includes("Concurrency")) {
          outcome = "Skipped (ScrapingAnt: Concurrency Limit)";
        } else if (outcome.includes("ScrapingAnt (BYOK Key)")) {
          const chars = Math.min(enriched?.description?.length ?? 0, 4000);
          outcome = `ScrapingAnt (${(chars / 1000).toFixed(1)}k)`;
        } else if (outcome.includes("LinkedIn Guest API")) {
          const chars = Math.min(enriched?.description?.length ?? 0, 4000);
          outcome = `LinkedIn Guest API (${(chars / 1000).toFixed(1)}k)`;
        } else if (outcome.includes("Direct HTML")) {
          const chars = Math.min(enriched?.description?.length ?? 0, 4000);
          outcome = `Direct HTML (${(chars / 1000).toFixed(1)}k)`;
        } else if (outcome.includes("Nuxt SSR State")) {
          const chars = Math.min(enriched?.description?.length ?? 0, 4000);
          outcome = `Nuxt SSR State (${(chars / 1000).toFixed(1)}k)`;
        } else if (outcome.includes("JSON-LD")) {
          const chars = Math.min(enriched?.description?.length ?? 0, 4000);
          outcome = `JSON-LD (${(chars / 1000).toFixed(1)}k)`;
        } else if (outcome.includes("Glassdoor")) {
          outcome = "Deferred (Glassdoor On-Demand)";
        } else if (outcome.includes("Indeed")) {
          outcome = "Deferred (Indeed On-Demand)";
        }

        if (
          enriched?.description &&
          enriched.description.length >= 300 &&
          !outcome.includes("Deferred") &&
          !outcome.includes("Skipped")
        ) {
          parsedCount += 1;
        }

        linkParserEntries.push(`[LinkParser] ${targetLabel} -> ${outcome}`);
      } catch {
        const targetLabel = (
          job.company && job.company !== "Unknown Company"
            ? job.company
            : job.title || "Job"
        ).slice(0, 28);
        linkParserEntries.push(`[LinkParser] ${targetLabel} -> Skipped (Network Error)`);
      }
    }

    // 3. Pass 1: Run bounded concurrency pool (deferring 423 bot walls to tail on multi-job digests)
    const pass1Opts = defer423ToTail ? { escalateOn423: false } : undefined;
    const executing = new Set<Promise<void>>();
    for (const job of uniqueThinJobs) {
      const p: Promise<void> = enrichJob(job, pass1Opts).finally(() => {
        executing.delete(p);
      });
      executing.add(p);
      if (executing.size >= LINK_HYDRATION_CONCURRENCY) {
        await Promise.race(executing);
      }
    }
    await Promise.all(executing);

    // 4. Pass 2: If no batch-level queue was provided (single-email reprocess),
    // drain deferred 423 jobs sequentially right here at the tail of this email.
    if (!deferred423Queue) {
      for (const job of deferred423Jobs) {
        await enrichJob(job, { forceBrowser: true, escalateOn423: false });
      }
    }
  }

  const dedupeResult = await persistSyncOpportunity({
    gmail,
    account,
    messageId,
    threadId,
    subject,
    cleanedText,
    sender,
    emailDate,
    classification: {
      ...classification,
      routingLines: classification.routingLines ?? routingLines,
    },
    rules,
    classificationMethod: (classification.classificationMethod as "AI" | "HEURISTIC" | "HYBRID") ?? "AI",
    index,
    total,
    syncStartedAt: effectiveSyncStartedAt,
  });

  if (linkParserEntries.length > 0) {
    linkParserEntries.forEach((entry, idx) => {
      const branch = idx === linkParserEntries.length - 1 ? "└─" : "├─";
      const logLine = `  ${branch} ${entry}`;
      console.log(logLine.length > 98 ? `${logLine.slice(0, 95)}...` : logLine);
    });
  }

  // Hand off 423-deferred jobs to the cross-email background drainer AFTER rows are
  // persisted so this worker immediately moves on to the next email while browser=true
  // calls weave cleanly between remaining emails with adaptive spacing.
  if (deferred423Queue && deferred423Jobs.length > 0) {
    for (const job of deferred423Jobs) {
      if (!job.applyUrl) continue;
      deferred423Queue.enqueue({
        accountId,
        applyUrl: job.applyUrl,
        company: job.company,
        title: job.title,
        location: job.location,
        salary: job.salary,
        rules,
      });
    }
  }

  return {
    createdCount: dedupeResult.createdCount,
    updatedCount: dedupeResult.updatedCount,
    skippedCount: 0,
    opportunitiesUpserted: dedupeResult.opportunitiesUpserted,
    tier,
    ollamaDownForSync,
    usedScrapingAnt,
    parsedCount,
  };
}
