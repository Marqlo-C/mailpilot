import type {
  JobApplication,
  JobOpportunity,
} from "@/lib/generated/prisma/client";

import { isUserArchived } from "@/lib/opportunities/lifecycle";

export type SourceFilter = "all" | "easy_apply" | "external" | "email_lead";

export type HistoryStatusFilter = "all" | "archived" | "dismissed" | "rejected";

export type PipelineTab =
  | "leads"
  | "applied"
  | "action_required"
  | "history";

export function matchesSourceFilter(
  opportunity: JobOpportunity,
  sourceFilter: SourceFilter
): boolean {
  if (sourceFilter === "all") return true;
  if (sourceFilter === "easy_apply") {
    return opportunity.applicationType === "QUICK_APPLY";
  }
  if (sourceFilter === "external") {
    return opportunity.applicationType === "EXTERNAL_LINK";
  }
  return opportunity.applicationType === "DIRECT_EMAIL";
}

export function matchesSearchQuery(
  opportunity: JobOpportunity,
  searchQuery: string
): boolean {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    opportunity.title,
    opportunity.company,
    opportunity.location ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export const APPLICATION_CARD_ID_PREFIX = "app:";

export function isApplicationBackedId(id: string): boolean {
  return id.startsWith(APPLICATION_CARD_ID_PREFIX);
}

export function extractApplicationId(id: string): string {
  return isApplicationBackedId(id)
    ? id.slice(APPLICATION_CARD_ID_PREFIX.length)
    : id;
}

/**
 * Projects a JobApplication record into the JobOpportunity shape
 * consumed by the shared Job Radar card grid.
 */
export function jobApplicationToOpportunityCard(
  job: JobApplication,
  accountId: string
): JobOpportunity {
  const applicationType =
    job.applicationMethod === "DIRECT_EMAIL"
      ? "DIRECT_EMAIL"
      : job.applicationMethod === "PORTAL_QUICK_APPLY"
        ? "QUICK_APPLY"
        : "EXTERNAL_LINK";

  const deadlineLabel = job.deadlineAt
    ? `Deadline: ${new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
      }).format(new Date(job.deadlineAt))}`
    : null;
  const descriptionParts = [deadlineLabel, job.actionSummary?.trim() || null].filter(
    Boolean
  );
  const description =
    descriptionParts.length > 0 ? descriptionParts.join(" — ") : null;

  return {
    id: `${APPLICATION_CARD_ID_PREFIX}${job.id}`,
    accountId: job.accountId ?? accountId,
    emailMessageId: null,
    company: job.companyName?.trim() || "Company",
    companyDomain: null,
    logoUrl: null,
    title: job.roleTitle?.trim() || "Role",
    location: null,
    salary: null,
    salaryMax: null,
    postedAt: null,
    receivedAt: job.emailDate,
    description,
    applyUrl: job.applyUrl ?? job.actionUrl ?? null,
    applicationType,
    recipientEmail: null,
    recipientName: null,
    draftSubject: job.draftSubject ?? null,
    draftBody: job.draftBody ?? null,
    status: job.status,
    previousStatus: job.status === "REJECTION" ? "APPLIED" : "DISCOVERED",
    appliedAt: job.appliedAt ?? null,
    matchScore: job.matchScore ?? 0,
    matchReason: job.matchRationale ?? job.actionSummary ?? null,
    isArchived: job.status === "ARCHIVED",
    dismissedAt: null,
    classificationMethod: "AI",
    tailoredResumePdf: null,
    tailoredResumeData: null,
    tailoredAt: null,
    tailorConfig: null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

/**
 * Matches a historical card against the active History status filter.
 */
export function matchesHistoryStatusFilter(
  opportunity: JobOpportunity,
  statusFilter: HistoryStatusFilter
): boolean {
  if (statusFilter === "all") return true;
  if (statusFilter === "dismissed") {
    return opportunity.status === "DISMISSED";
  }
  if (statusFilter === "rejected") {
    return opportunity.status === "REJECTION";
  }
  return isUserArchived(opportunity) || opportunity.status === "ARCHIVED";
}
