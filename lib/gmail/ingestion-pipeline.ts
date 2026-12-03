import type { gmail_v1 } from "googleapis";
import type { JobOpportunity, Prisma } from "@/lib/generated/prisma/client";
import { type classifyJobEmail } from "@/lib/ai";
import { resolveApplicationType } from "@/lib/opportunities/application-method";
import {
  normalizeSalaryDisplay,
  parseSalaryMax,
} from "@/lib/ai/classifier";
import {
  normalizePostedAt,
  relativeTimeToIso,
  sanitizeCompanyName,
  extractCleanSnippet,
  sanitizeJobDescription,
  isSynthesizedJobOverviewEcho,
} from "@/lib/opportunities/context";
import {
  getCompanyLogoUrl,
  inferDomainFromUrl,
} from "@/lib/utils/company-logo";
import { isKnownJobDomain } from "@/lib/constants/job-sources";
import {
  genericRoleTitle,
  isGenericTitle,
  parseApplicationEmail,
} from "./application-parser";
import { prisma } from "@/lib/core/prisma";
import {
  parseAccountRules,
  titleMatchesExcluded,
} from "@/lib/validations/rules.schema";
import { dispatchShadowEvaluation } from "@/lib/services/shadow-evaluation.service";
import type { SenderInfo } from "./subscription-pipeline";
import {
  normalizeOpportunityTitle,
  opportunityTitlesMatch,
  applyUrlsMatch,
  extractApplyUrlSearchFragment,
  isSpecificJobApplyUrl,
  isSuppressedOpportunity,
  isActiveOpportunityStatus,
  findMatchingOpportunity,
  mapClassificationStatus,
  applyRejectionAction,
} from "./opportunity-matcher";
import { handleJobApplicationLifecycle } from "./application-lifecycle";

export type { SenderInfo };
export {
  normalizeOpportunityTitle,
  opportunityTitlesMatch,
  applyUrlsMatch,
  isSuppressedOpportunity,
  isActiveOpportunityStatus,
  findMatchingOpportunity,
  mapClassificationStatus,
  applyRejectionAction,
};

export type ClassifiableAccount = {
  id: string;
  email: string;
  persistentProfileId: string | null;
  settings: {
    llmProvider: string;
    localOllamaUrl: string | null;
    ollamaModel: string | null;
    rules: unknown;
  } | null;
};

const accountWriteLocks = new Map<string, Promise<void>>();

/**
 * Serializes opportunity dedupe-preload + batch-write sections per account so
 * concurrent sync workers (`ollamaConcurrency > 1`) cannot race on duplicate inserts.
 */
async function withAccountOpportunityLock<T>(
  accountId: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = accountWriteLocks.get(accountId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => next);
  accountWriteLocks.set(accountId, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (accountWriteLocks.get(accountId) === chained) {
      accountWriteLocks.delete(accountId);
    }
  }
}

/**
 * Persists LLM classification: APPLICATION_STATUS → JobApplication;
 * DIRECT_RECRUITER / JOB_BOARD_DIGEST → EmailMessage + JobOpportunity rows.
 */
export async function persistClassifiedEmail(input: {
  gmail: gmail_v1.Gmail;
  account: ClassifiableAccount;
  messageId: string;
  threadId: string;
  subject: string;
  /** Cleaned body used for parsing / snippet preview / already-classified LLM text. */
  body: string;
  /** Full extracted Gmail body preserved for drafting. */
  rawBody?: string | null;
  sender: SenderInfo | null;
  emailDate: Date;
  classification: NonNullable<
    Awaited<ReturnType<typeof classifyJobEmail>>
  >;
  rules: ReturnType<typeof parseAccountRules>;
  classificationMethod?: "AI" | "HEURISTIC" | "HYBRID";
}): Promise<{
  opportunitiesUpserted: number;
  applicationTouched: boolean;
  createdCount: number;
  updatedCount: number;
  lastAction?: string;
  emailMessageId?: string;
}> {
  const {
    gmail,
    account,
    messageId,
    threadId,
    subject,
    body,
    sender,
    emailDate,
    classification,
    rules,
    classificationMethod,
  } = input;

  let createdCount = 0;
  let updatedCount = 0;
  let lastAction = "";

  const snippetPreview = extractCleanSnippet(body, 500, 1500);

  const emailMessage = await prisma.emailMessage.upsert({
    where: {
      accountId_messageId: {
        accountId: account.id,
        messageId,
      },
    },
    create: {
      accountId: account.id,
      messageId,
      threadId,
      subject,
      fromEmail: sender?.email ?? null,
      fromName: sender?.name ?? null,
      emailCategory: classification.email_category,
      emailDate,
      snippet: snippetPreview,
      rawBody: null,
    },
    update: {
      threadId,
      subject,
      fromEmail: sender?.email ?? null,
      fromName: sender?.name ?? null,
      emailCategory: classification.email_category,
      emailDate,
      snippet: snippetPreview,
      rawBody: null,
    },
  });

  if (classification.email_category === "APPLICATION_STATUS") {
    let mappedStatus = mapClassificationStatus(classification.status);

    const parsedApp = parseApplicationEmail(subject, body);
    if (parsedApp) {
      classification.company_name = parsedApp.company;
      classification.role_title = parsedApp.title;
      if (mappedStatus === "APPLIED" || mappedStatus === "LEAD") {
        mappedStatus = "APPLIED";
      }
      if (classification.jobs.length > 0) {
        const job0 = classification.jobs[0];
        job0.company = parsedApp.company;
        if (!isGenericTitle(parsedApp.title, parsedApp.company)) {
          job0.title = parsedApp.title;
        }
        if (parsedApp.location) {
          job0.location = parsedApp.location;
        }
        if (mappedStatus === "APPLIED") {
          job0.isAlreadyApplied = true;
        }
      }
    }

    if (classification.jobs.length === 0) {
      if (
        mappedStatus === "APPLIED" &&
        (classification.company_name?.trim() ||
          classification.role_title?.trim())
      ) {
        classification.jobs.push({
          company: classification.company_name?.trim() || "Unknown Company",
          companyDomain: null,
          title:
            classification.role_title?.trim() ||
            genericRoleTitle(
              classification.company_name?.trim() || "Unknown Company"
            ),
          location: parsedApp?.location ?? null,
          salary: null,
          salaryMax: null,
          postedAt: null,
          description: classification.action_summary ?? null,
          applyUrl: classification.action_url,
          applicationType: "EXTERNAL_LINK",
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: true,
          matchScore: 80,
          matchReason: "Application confirmed via email receipt.",
        });
      }
    }

    const preferOpportunityPipeline =
      mappedStatus === "APPLIED" && classification.jobs.length > 0;

    if (preferOpportunityPipeline) {
      const companyName = classification.company_name?.trim();
      await prisma.jobApplication.deleteMany({
        where: {
          accountId: account.id,
          OR: [
            { messageId },
            ...(companyName
              ? [
                  {
                    companyName: {
                      equals: companyName,
                      mode: "insensitive" as const,
                    },
                    status: "APPLIED" as const,
                  },
                ]
              : []),
          ],
        },
      });
    } else {
      const appResult = await handleJobApplicationLifecycle({
        gmail,
        account,
        messageId,
        threadId,
        emailDate,
        classification,
        rules,
        mappedStatus,
      });

      createdCount += appResult.createdCount;
      updatedCount += appResult.updatedCount;
      lastAction = appResult.lastAction;

      if (
        mappedStatus === "REJECTION" ||
        mappedStatus === "INTERVIEW" ||
        mappedStatus === "OA" ||
        mappedStatus === "OFFER" ||
        classification.jobs.length === 0
      ) {
        return {
          opportunitiesUpserted: 0,
          applicationTouched: true,
          createdCount,
          updatedCount,
          lastAction:
            lastAction ||
            `JobApplication: Recorded application status (${mappedStatus})`,
          emailMessageId: emailMessage.id,
        };
      }
    }
  }

  const excludedTitles = rules.excludedTitles ?? [];
  let opportunitiesUpserted = 0;

  const uniqueCompanies = Array.from(
    new Set(
      classification.jobs
        .map((j) => sanitizeCompanyName(j.company))
        .filter(
          (c): c is string =>
            Boolean(c && c.toLowerCase() !== "unknown company")
        )
    )
  );

  const uniqueUrlFragments = Array.from(
    new Set(
      classification.jobs
        .map((j) =>
          isSpecificJobApplyUrl(j.applyUrl)
            ? extractApplyUrlSearchFragment(j.applyUrl)
            : null
        )
        .filter((frag): frag is string => Boolean(frag))
    )
  );

  const shadowDispatches: Array<{
    accountId: string;
    opportunity: {
      id: string;
      title: string;
      company: string;
      description: string | null;
      matchScore: number | null;
      heuristicScore?: number;
    };
    rules: ReturnType<typeof parseAccountRules>;
  }> = [];

  await withAccountOpportunityLock(account.id, async () => {
    const [sameEmailRows, preloadedCompanyRows, preloadedApplyUrlRows] =
      await Promise.all([
        prisma.jobOpportunity.findMany({
          where: { accountId: account.id, emailMessageId: emailMessage.id },
        }),
        uniqueCompanies.length > 0
          ? prisma.jobOpportunity.findMany({
              where: {
                accountId: account.id,
                company: { in: uniqueCompanies, mode: "insensitive" },
              },
              orderBy: { receivedAt: "desc" },
            })
          : Promise.resolve([]),
        uniqueUrlFragments.length > 0
          ? prisma.jobOpportunity.findMany({
              where: {
                accountId: account.id,
                OR: uniqueUrlFragments.map((frag) => ({
                  applyUrl: { contains: frag, mode: "insensitive" as const },
                })),
              },
              orderBy: { receivedAt: "desc" },
            })
          : Promise.resolve([] as JobOpportunity[]),
      ]);

    const companyRowsByCompany = new Map<string, JobOpportunity[]>();
    for (const row of preloadedCompanyRows) {
      const key = row.company.trim().toLowerCase();
      const existing = companyRowsByCompany.get(key);
      if (existing) {
        existing.push(row);
      } else {
        companyRowsByCompany.set(key, [row]);
      }
    }

    type PendingCreate = {
      tempId: string;
      data: Prisma.JobOpportunityUncheckedCreateInput;
      heuristicScore?: number;
    };
    type PendingUpdate = {
      id: string;
      data: Prisma.JobOpportunityUncheckedUpdateInput;
      heuristicScore?: number;
    };

    const pendingCreates: PendingCreate[] = [];
    const pendingCreateByTempId = new Map<string, PendingCreate>();
    const pendingUpdatesById = new Map<string, PendingUpdate>();

    const upsertRowInCaches = (compKey: string, row: JobOpportunity) => {
      const existingIdx = sameEmailRows.findIndex((r) => r.id === row.id);
      if (existingIdx >= 0) {
        sameEmailRows[existingIdx] = row;
      } else {
        sameEmailRows.push(row);
      }

      const uIdx = preloadedApplyUrlRows.findIndex((r) => r.id === row.id);
      if (uIdx >= 0) {
        preloadedApplyUrlRows[uIdx] = row;
      } else if (row.applyUrl) {
        preloadedApplyUrlRows.push(row);
      }

      const rows = companyRowsByCompany.get(compKey);
      if (rows) {
        const cIdx = rows.findIndex((r) => r.id === row.id);
        if (cIdx >= 0) {
          rows[cIdx] = row;
        } else {
          rows.push(row);
        }
      } else {
        companyRowsByCompany.set(compKey, [row]);
      }
    };

    for (const job of classification.jobs) {
      const cleanCompany = sanitizeCompanyName(job.company);
      const cleanTitle = job.title
        .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u00AD]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!cleanCompany || !cleanTitle) continue;

      const isDirectEmail =
        job.applicationType === "DIRECT_EMAIL" ||
        classification.email_category === "DIRECT_RECRUITER" ||
        Boolean(
          job.recipientEmail &&
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(job.recipientEmail)
        );

      const resolvedRecipientEmail =
        job.recipientEmail ??
        (classification.email_category === "DIRECT_RECRUITER" && sender?.email
          ? sender.email
          : null);

      const resolvedRecipientName = job.recipientName ?? sender?.name ?? null;

      const validApplyUrl =
        job.applyUrl && /^https?:\/\//i.test(job.applyUrl.trim())
          ? job.applyUrl.trim()
          : null;

      const applicationType = isDirectEmail
        ? "DIRECT_EMAIL"
        : resolveApplicationType({
            applyUrl: validApplyUrl,
            recipientEmail: resolvedRecipientEmail,
            isEasyApply: job.isEasyApply,
          });

      const recipientEmail =
        applicationType === "DIRECT_EMAIL" ? resolvedRecipientEmail : null;

      const isAggregatorRef = (val?: string | null): boolean => {
        if (!val) return false;
        const lower = val.toLowerCase();
        return lower.includes("jobleads") || isKnownJobDomain(lower);
      };

      let companyDomain = job.companyDomain;
      if (isAggregatorRef(companyDomain)) {
        companyDomain = null;
      }
      if (!companyDomain) {
        const inferred = inferDomainFromUrl(validApplyUrl);
        if (inferred && !isAggregatorRef(inferred)) {
          companyDomain = inferred;
        }
      }
      const logoUrl =
        job.logoUrl && /^https?:\/\//i.test(job.logoUrl) && !isAggregatorRef(job.logoUrl)
          ? job.logoUrl
          : getCompanyLogoUrl(cleanCompany, companyDomain, validApplyUrl);
      let matchScore =
        typeof job.matchScore === "number" ? job.matchScore : 0;
      if (matchScore > 0 && matchScore <= 1) {
        matchScore = Math.round(matchScore * 100);
      }
      let matchReason = job.matchReason ?? null;
      const excluded = titleMatchesExcluded(cleanTitle, excludedTitles);
      if (excluded) {
        matchScore = Math.min(matchScore, 20);
        if (!matchReason?.trim()) {
          matchReason = "Title matches an excluded role pattern.";
        }
      }
      const isAlreadyApplied = Boolean(job.isAlreadyApplied);

      const compKey = cleanCompany.toLowerCase();

      const match = await findMatchingOpportunity({
        accountId: account.id,
        emailMessageId: emailMessage.id,
        company: cleanCompany,
        title: cleanTitle,
        location: job.location,
        applyUrl: validApplyUrl,
        isAlreadyApplied,
        cachedSameEmailRows: sameEmailRows,
        cachedApplyUrlRows: preloadedApplyUrlRows,
        cachedCompanyRows: companyRowsByCompany.get(compKey) ?? [],
      });

      if (match.kind === "suppress") {
        continue;
      }

      if (match.kind === "update") {
        const existing = match.row;

        let resolvedStatus = existing.status;
        if (
          isAlreadyApplied &&
          existing.status !== "APPLIED" &&
          existing.status !== "DISMISSED"
        ) {
          resolvedStatus = "APPLIED";
        }

        const preserveLifecycle =
          existing.status === "APPLIED" ||
          existing.status === "DISMISSED" ||
          existing.status === "REVIEW_READY" ||
          resolvedStatus === "APPLIED";

        const appliedAt =
          resolvedStatus === "APPLIED"
            ? existing.appliedAt ?? emailDate ?? new Date()
            : existing.appliedAt;

        const safeExistingUrl =
          existing.applyUrl && /^https?:\/\//i.test(existing.applyUrl.trim())
            ? existing.applyUrl.trim()
            : null;

        const existingFallbackContext = {
          roleTitle: existing.title,
          company: existing.company,
          location: existing.location,
          salary: existing.salary,
        };
        const incomingFallbackContext = {
          roleTitle: job.title || cleanTitle,
          company: job.company || cleanCompany,
          location: job.location,
          salary: job.salary,
        };
        const mergedFallbackContext = {
          roleTitle: cleanTitle,
          company: cleanCompany,
          location: job.location ?? existing.location,
          salary: job.salary ?? existing.salary,
        };

        const sanitizedExistingDescription = existing.description
          ? sanitizeJobDescription(existing.description, 4000, mergedFallbackContext)
          : null;

        const existingHasRealDescription =
          Boolean(existing.description?.trim()) &&
          !isSynthesizedJobOverviewEcho(existing.description, existingFallbackContext) &&
          !isSynthesizedJobOverviewEcho(existing.description, mergedFallbackContext);

        const incomingHasRealDescription =
          Boolean(job.description?.trim()) &&
          !isSynthesizedJobOverviewEcho(job.description, incomingFallbackContext) &&
          !isSynthesizedJobOverviewEcho(job.description, mergedFallbackContext);

        // Preserve an already-scraped/parsed description on dedupe unless the
        // incoming email carries a real parsed description — never replace it
        // with a synthesized "Opportunity for..." fallback.
        const preferExistingDescription =
          Boolean(existing.description) &&
          (!job.description ||
            (existingHasRealDescription && !incomingHasRealDescription) ||
            (isAlreadyApplied &&
              existing.description!.length > job.description.length));

        const resolvedDescription = preferExistingDescription
          ? sanitizedExistingDescription ?? existing.description
          : job.description ?? sanitizedExistingDescription;

        const existingHasAggregatorDomain = isAggregatorRef(existing.companyDomain);
        const existingHasAggregatorLogo = isAggregatorRef(existing.logoUrl);

        const resolvedCompanyDomain =
          existing.company.toLowerCase() === cleanCompany.toLowerCase() &&
          existing.companyDomain &&
          !existingHasAggregatorDomain
            ? existing.companyDomain
            : companyDomain && !isAggregatorRef(companyDomain)
              ? companyDomain
              : null;

        const resolvedLogoUrl =
          job.logoUrl && /^https?:\/\//i.test(job.logoUrl) && !isAggregatorRef(job.logoUrl)
            ? job.logoUrl
            : existing.company.toLowerCase() === cleanCompany.toLowerCase() &&
              existing.logoUrl &&
              !existingHasAggregatorLogo &&
              !existing.logoUrl.includes("ui-avatars") &&
              !existing.logoUrl.includes("unavatar.io") &&
              !existing.logoUrl.includes("google.com/s2/favicons")
              ? existing.logoUrl
              : logoUrl;

        const resolvedSalary =
          normalizeSalaryDisplay(job.salary) ?? normalizeSalaryDisplay(existing.salary);
        const resolvedSalaryMax =
          typeof job.salaryMax === "number"
            ? job.salaryMax
            : resolvedSalary
              ? parseSalaryMax(resolvedSalary)
              : existing.salaryMax;

        const resolvedPostedAt =
          relativeTimeToIso(job.postedAt, emailDate) ??
          relativeTimeToIso(existing.postedAt, existing.receivedAt) ??
          normalizePostedAt(job.postedAt, null, emailDate) ??
          normalizePostedAt(existing.postedAt, null, existing.receivedAt);

        const jobClassificationMethod =
          job.classificationMethod ?? classificationMethod ?? "AI";

        const resolvedReceivedAt =
          emailDate > existing.receivedAt ? emailDate : existing.receivedAt;
        const resolvedApplyUrl = validApplyUrl ?? safeExistingUrl;
        const resolvedLocation = job.location ?? existing.location;
        const resolvedMatchReason = matchReason ?? existing.matchReason;
        const resolvedIsArchived = preserveLifecycle
          ? resolvedStatus === "APPLIED"
            ? false
            : existing.isArchived
          : false;

        const pendingCreate = pendingCreateByTempId.get(existing.id);
        if (pendingCreate) {
          // Intra-digest duplicate of an unpersisted row: merge in-place into the batch insert.
          pendingCreate.data = {
            ...pendingCreate.data,
            company: cleanCompany,
            title: cleanTitle,
            location: resolvedLocation,
            salary: resolvedSalary,
            salaryMax: resolvedSalaryMax,
            postedAt: resolvedPostedAt,
            receivedAt: resolvedReceivedAt,
            description: resolvedDescription,
            applyUrl: resolvedApplyUrl,
            applicationType,
            recipientEmail: recipientEmail ?? existing.recipientEmail,
            recipientName: resolvedRecipientName ?? existing.recipientName,
            companyDomain: resolvedCompanyDomain,
            logoUrl: resolvedLogoUrl,
            matchScore,
            matchReason: resolvedMatchReason,
            status: resolvedStatus,
            appliedAt,
            isArchived: resolvedIsArchived,
            ...(jobClassificationMethod
              ? { classificationMethod: jobClassificationMethod }
              : {}),
          };
          pendingCreate.heuristicScore = job.heuristicScore;
        } else {
          const updateData: Prisma.JobOpportunityUncheckedUpdateInput = {
            company: cleanCompany,
            title: cleanTitle,
            location: resolvedLocation,
            salary: resolvedSalary,
            salaryMax: resolvedSalaryMax,
            postedAt: resolvedPostedAt,
            receivedAt: resolvedReceivedAt,
            description: resolvedDescription,
            applyUrl: resolvedApplyUrl,
            applicationType,
            recipientEmail: recipientEmail ?? existing.recipientEmail,
            recipientName: resolvedRecipientName ?? existing.recipientName,
            companyDomain: resolvedCompanyDomain,
            logoUrl: resolvedLogoUrl,
            matchScore,
            matchReason: resolvedMatchReason,
            status: resolvedStatus,
            appliedAt,
            emailMessageId: emailMessage.id,
            isArchived: resolvedIsArchived,
            ...(resolvedStatus === "APPLIED"
              ? { previousStatus: null, dismissedAt: null }
              : {}),
            ...(jobClassificationMethod
              ? { classificationMethod: jobClassificationMethod }
              : {}),
          };
          pendingUpdatesById.set(existing.id, {
            id: existing.id,
            data: updateData,
            heuristicScore: job.heuristicScore,
          });
        }

        const mergedRow: JobOpportunity = {
          ...existing,
          company: cleanCompany,
          title: cleanTitle,
          location: resolvedLocation,
          salary: resolvedSalary,
          salaryMax: resolvedSalaryMax,
          postedAt: resolvedPostedAt,
          receivedAt: resolvedReceivedAt,
          description: resolvedDescription,
          applyUrl: resolvedApplyUrl,
          applicationType,
          recipientEmail: recipientEmail ?? existing.recipientEmail,
          recipientName: resolvedRecipientName ?? existing.recipientName,
          companyDomain: resolvedCompanyDomain,
          logoUrl: resolvedLogoUrl,
          matchScore,
          matchReason: resolvedMatchReason,
          status: resolvedStatus,
          appliedAt,
          emailMessageId: emailMessage.id,
          isArchived: resolvedIsArchived,
          ...(resolvedStatus === "APPLIED"
            ? { previousStatus: null, dismissedAt: null }
            : {}),
          classificationMethod:
            jobClassificationMethod ?? existing.classificationMethod,
        };
        upsertRowInCaches(compKey, mergedRow);

        opportunitiesUpserted += 1;
        updatedCount += 1;
        lastAction = `Tier 2 Dedupe: Updated existing record (${existing.id.slice(-8)})`;
        continue;
      }

      // ── Tier 3: queue insert for batched persistence ──────────────────────
      const initialStatus = isAlreadyApplied ? "APPLIED" : "DISCOVERED";
      const initialSalary = normalizeSalaryDisplay(job.salary);
      const initialSalaryMax =
        typeof job.salaryMax === "number"
          ? job.salaryMax
          : initialSalary
            ? parseSalaryMax(initialSalary)
            : null;
      const initialPostedAt =
        relativeTimeToIso(job.postedAt, emailDate) ??
        normalizePostedAt(job.postedAt, null, emailDate);
      const jobClassificationMethod =
        job.classificationMethod ?? classificationMethod ?? "AI";
      const initialAppliedAt = isAlreadyApplied ? emailDate ?? new Date() : null;

      const createData: Prisma.JobOpportunityUncheckedCreateInput = {
        accountId: account.id,
        emailMessageId: emailMessage.id,
        company: cleanCompany,
        title: cleanTitle,
        location: job.location ?? null,
        salary: initialSalary,
        salaryMax: initialSalaryMax,
        postedAt: initialPostedAt,
        receivedAt: emailDate,
        description: job.description ?? null,
        applyUrl: validApplyUrl,
        applicationType,
        recipientEmail,
        recipientName: resolvedRecipientName,
        companyDomain,
        logoUrl,
        matchScore,
        matchReason,
        status: initialStatus,
        appliedAt: initialAppliedAt,
        isArchived: false,
        classificationMethod: jobClassificationMethod,
      };

      const tempId = `__pending_${pendingCreates.length}`;
      const pendingEntry: PendingCreate = {
        tempId,
        data: createData,
        heuristicScore: job.heuristicScore,
      };
      pendingCreates.push(pendingEntry);
      pendingCreateByTempId.set(tempId, pendingEntry);

      const now = new Date();
      const syntheticRow: JobOpportunity = {
        id: tempId,
        accountId: account.id,
        emailMessageId: emailMessage.id,
        company: cleanCompany,
        title: cleanTitle,
        location: job.location ?? null,
        salary: initialSalary,
        salaryMax: initialSalaryMax,
        postedAt: initialPostedAt,
        receivedAt: emailDate,
        description: job.description ?? null,
        applyUrl: validApplyUrl,
        applicationType,
        recipientEmail,
        recipientName: resolvedRecipientName,
        draftSubject: null,
        draftBody: null,
        companyDomain: companyDomain ?? null,
        logoUrl,
        matchScore,
        matchReason,
        status: initialStatus,
        previousStatus: null,
        appliedAt: initialAppliedAt,
        dismissedAt: null,
        isArchived: false,
        classificationMethod: jobClassificationMethod,
        tailoredResumePdf: null,
        tailoredResumeData: null,
        tailoredAt: null,
        tailorConfig: null,
        createdAt: now,
        updatedAt: now,
      };
      upsertRowInCaches(compKey, syntheticRow);

      opportunitiesUpserted += 1;
      createdCount += 1;
      lastAction = `Tier 3 Dedupe: Inserted new opportunity record`;
    }

    // Flush batched updates and inserts (1 RTT for creates + 1 batched transaction for updates).
    const updatesList = Array.from(pendingUpdatesById.values());
    let persistedUpdates: JobOpportunity[] = [];
    if (updatesList.length === 1) {
      persistedUpdates = [
        await prisma.jobOpportunity.update({
          where: { id: updatesList[0].id },
          data: updatesList[0].data,
        }),
      ];
    } else if (updatesList.length > 1) {
      const updateOps = updatesList.map((u) =>
        prisma.jobOpportunity.update({ where: { id: u.id }, data: u.data })
      );
      persistedUpdates =
        typeof prisma.$transaction === "function"
          ? await prisma.$transaction(updateOps)
          : await Promise.all(updateOps);
    }

    let persistedCreates: JobOpportunity[] = [];
    if (pendingCreates.length === 1) {
      persistedCreates = [
        await prisma.jobOpportunity.create({ data: pendingCreates[0].data }),
      ];
    } else if (pendingCreates.length > 1) {
      if (typeof prisma.jobOpportunity.createManyAndReturn === "function") {
        persistedCreates = await prisma.jobOpportunity.createManyAndReturn({
          data: pendingCreates.map((c) => c.data),
        });
      } else {
        persistedCreates = await Promise.all(
          pendingCreates.map((c) =>
            prisma.jobOpportunity.create({ data: c.data })
          )
        );
      }
    }

    persistedUpdates.forEach((updated, idx) => {
      shadowDispatches.push({
        accountId: account.id,
        opportunity: {
          id: updated.id,
          title: updated.title,
          company: updated.company,
          description: updated.description,
          matchScore: updated.matchScore,
          heuristicScore: updatesList[idx]?.heuristicScore,
        },
        rules,
      });
    });

    persistedCreates.forEach((created, idx) => {
      shadowDispatches.push({
        accountId: account.id,
        opportunity: {
          id: created.id,
          title: created.title,
          company: created.company,
          description: created.description,
          matchScore: created.matchScore,
          heuristicScore: pendingCreates[idx]?.heuristicScore,
        },
        rules,
      });
    });
  });

  if (shadowDispatches.length > 0) {
    const shadowWork = Promise.allSettled(
      shadowDispatches.map((params) => dispatchShadowEvaluation(params))
    );
    if (process.env.NODE_ENV === "development") {
      await shadowWork;
    } else {
      void shadowWork;
    }
  }

  const finalAction =
    opportunitiesUpserted > 1
      ? `Digest Ingestion: ${opportunitiesUpserted} opportunities processed (${createdCount} Added, ${updatedCount} Deduped)`
      : lastAction ||
        (opportunitiesUpserted > 0
          ? `Saved ${opportunitiesUpserted} opportunity record(s)`
          : "Processed");

  return {
    opportunitiesUpserted,
    applicationTouched: classification.email_category === "APPLICATION_STATUS",
    createdCount,
    updatedCount,
    lastAction: finalAction,
    emailMessageId: emailMessage.id,
  };
}
