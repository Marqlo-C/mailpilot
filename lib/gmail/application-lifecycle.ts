import type { gmail_v1 } from "googleapis";

import { prisma } from "@/lib/core/prisma";
import type { JobApplication } from "@/lib/generated/prisma/client";
import { ensurePersistentProfileForAccount } from "@/lib/profile/persistent-profile";
import type { parseAccountRules } from "@/lib/validations/rules.schema";
import type { JobClassification } from "@/lib/validations/classification.schema";
import { isGenericTitle } from "./application-parser";
import {
  applyRejectionAction,
  canTransitionApplicationStatus,
  opportunityTitlesMatch,
  parseDeadline,
} from "./opportunity-matcher";

export type ApplicationLifecycleAccount = {
  id: string;
  email: string;
  persistentProfileId: string | null;
};

type ApplicationStatus =
  | "LEAD"
  | "APPLIED"
  | "OA"
  | "INTERVIEW"
  | "OFFER"
  | "REJECTION"
  | "ARCHIVED";

type BridgeOpportunityStatus = "REJECTION" | "INTERVIEW" | "OA" | "OFFER";

function isBridgeOpportunityStatus(
  status: ApplicationStatus
): status is BridgeOpportunityStatus {
  return (
    status === "REJECTION" ||
    status === "INTERVIEW" ||
    status === "OA" ||
    status === "OFFER"
  );
}

/**
 * Matches an existing JobApplication by threadId first, then by companyName (up to 10
 * active candidates ordered by updatedAt desc), preferring roleTitle matches via
 * opportunityTitlesMatch before falling back to a single-candidate match.
 */
async function findExistingApplication(input: {
  accountId: string;
  persistentProfileId: string;
  threadId: string;
  companyName: string | null;
  roleTitle: string | null;
}): Promise<JobApplication | null> {
  const { accountId, persistentProfileId, threadId, companyName, roleTitle } =
    input;

  const byThread = await prisma.jobApplication.findFirst({
    where: {
      OR: [
        { accountId, threadId },
        { persistentProfileId, threadId },
      ],
    },
  });
  if (byThread) {
    return byThread;
  }

  const trimmedCompany = companyName?.trim();
  if (!trimmedCompany) {
    return null;
  }

  const candidates = await prisma.jobApplication.findMany({
    where: {
      OR: [{ accountId }, { persistentProfileId }],
      companyName: {
        contains: trimmedCompany,
        mode: "insensitive",
      },
      status: {
        in: ["LEAD", "APPLIED", "OA", "INTERVIEW", "OFFER"],
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });

  const incomingRole = roleTitle?.trim();
  if (incomingRole) {
    const roleMatch = candidates.find(
      (candidate) =>
        Boolean(candidate.roleTitle?.trim()) &&
        opportunityTitlesMatch(incomingRole, candidate.roleTitle ?? "")
    );
    if (roleMatch) {
      return roleMatch;
    }
  }

  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * Syncs matching active JobOpportunity rows after a JobApplication reaches
 * REJECTION, INTERVIEW, OA, or OFFER so rejected roles leave active tabs and
 * discovered roles advance to APPLIED.
 */
async function syncOpportunityFromApplicationStatus(input: {
  accountId: string;
  companyName: string | null | undefined;
  roleTitle: string | null | undefined;
  mappedStatus: BridgeOpportunityStatus;
  emailDate: Date;
}): Promise<void> {
  const company = input.companyName?.trim();
  if (!company || company.toLowerCase() === "unknown company") {
    return;
  }

  const activeOpportunities = await prisma.jobOpportunity.findMany({
    where: {
      accountId: input.accountId,
      isArchived: false,
      status: {
        in: ["DISCOVERED", "REVIEW_READY", "APPLIED", "LEAD"],
      },
      company: {
        equals: company,
        mode: "insensitive",
      },
    },
  });

  const role = input.roleTitle?.trim();
  const hasSpecificRole = Boolean(role && !isGenericTitle(role, company));
  const matchedOpportunities = hasSpecificRole
    ? activeOpportunities.filter((row) =>
        opportunityTitlesMatch(role ?? "", row.title)
      )
    : activeOpportunities;

  for (const row of matchedOpportunities) {
    if (input.mappedStatus === "REJECTION") {
      await prisma.jobOpportunity.update({
        where: { id: row.id },
        data: {
          isArchived: true,
          previousStatus: row.status,
          dismissedAt: null,
        },
      });
    } else if (row.status === "DISCOVERED") {
      await prisma.jobOpportunity.update({
        where: { id: row.id },
        data: {
          status: "APPLIED",
          appliedAt: row.appliedAt ?? input.emailDate,
        },
      });
    }
  }
}

/**
 * Handles JobApplication database records for APPLICATION_STATUS emails:
 * checks existing thread/company rows, guards monotonic status transitions,
 * performs rejections (trash/label), updates or creates JobApplication entries,
 * and bridges status updates to matching active JobOpportunity records.
 */
export async function handleJobApplicationLifecycle(input: {
  gmail: gmail_v1.Gmail;
  account: ApplicationLifecycleAccount;
  messageId: string;
  threadId: string;
  emailDate: Date;
  classification: JobClassification;
  rules: ReturnType<typeof parseAccountRules>;
  mappedStatus: ApplicationStatus;
}): Promise<{
  createdCount: number;
  updatedCount: number;
  lastAction: string;
}> {
  const {
    gmail,
    account,
    messageId,
    threadId,
    emailDate,
    classification,
    rules,
    mappedStatus,
  } = input;

  const actionRequired =
    mappedStatus === "INTERVIEW" || mappedStatus === "OA"
      ? true
      : classification.action_required;

  const deadlineAt = parseDeadline(classification.deadline_iso);
  const companyName = classification.company_name;
  const durable = await ensurePersistentProfileForAccount(account);
  let updatedCount = 0;
  let createdCount = 0;
  let lastAction = "";

  const existing = await findExistingApplication({
    accountId: account.id,
    persistentProfileId: durable.id,
    threadId,
    companyName,
    roleTitle: classification.role_title,
  });

  const canTransition = existing
    ? canTransitionApplicationStatus(existing.status, mappedStatus)
    : true;

  let isTrashed = false;
  let isArchived = false;

  if (mappedStatus === "REJECTION" && canTransition) {
    const action = await applyRejectionAction(gmail, messageId, rules);
    isTrashed = action.isTrashed;
    isArchived = action.isArchived;
  }

  if (existing) {
    const nextEmailDate =
      existing.emailDate && existing.emailDate > emailDate
        ? existing.emailDate
        : emailDate;

    if (canTransition) {
      await prisma.jobApplication.update({
        where: { id: existing.id },
        data: {
          messageId,
          threadId,
          accountId: account.id,
          persistentProfileId: durable.id,
          status: mappedStatus,
          companyName: companyName ?? existing.companyName,
          roleTitle: classification.role_title ?? existing.roleTitle,
          actionRequired,
          actionSummary: classification.action_summary,
          actionUrl: classification.action_url,
          deadlineAt,
          emailDate: nextEmailDate,
          isTrashed:
            mappedStatus === "REJECTION" ? isTrashed : existing.isTrashed,
          isArchived:
            mappedStatus === "REJECTION" ? isArchived : existing.isArchived,
        },
      });
      updatedCount += 1;
      lastAction = `JobApplication: Updated status to ${mappedStatus} (${existing.id})`;
    } else {
      await prisma.jobApplication.update({
        where: { id: existing.id },
        data: {
          accountId: account.id,
          persistentProfileId: durable.id,
          status: existing.status,
          companyName: existing.companyName ?? companyName,
          roleTitle: existing.roleTitle ?? classification.role_title,
          emailDate: nextEmailDate,
          isTrashed: existing.isTrashed,
          isArchived: existing.isArchived,
        },
      });
      updatedCount += 1;
      lastAction = `JobApplication: Preserved status ${existing.status} (${existing.id})`;
    }
  } else {
    await prisma.jobApplication.upsert({
      where: {
        accountId_messageId: {
          accountId: account.id,
          messageId,
        },
      },
      create: {
        accountId: account.id,
        persistentProfileId: durable.id,
        messageId,
        threadId,
        companyName,
        roleTitle: classification.role_title,
        status: mappedStatus,
        dispatchType: "EMAIL",
        applicationMethod: "DIRECT_EMAIL",
        opportunityStatus: "DETECTED",
        dispatchStatus: "PENDING_REVIEW",
        actionRequired,
        actionSummary: classification.action_summary,
        actionUrl: classification.action_url,
        deadlineAt,
        emailDate,
        isTrashed,
        isArchived,
      },
      update: {
        persistentProfileId: durable.id,
        companyName,
        roleTitle: classification.role_title,
        status: mappedStatus,
        actionRequired,
        actionSummary: classification.action_summary,
        actionUrl: classification.action_url,
        deadlineAt,
        emailDate,
        isTrashed,
        isArchived,
      },
    });
    createdCount += 1;
    lastAction = `JobApplication: Recorded application status (${mappedStatus})`;
  }

  if (canTransition && isBridgeOpportunityStatus(mappedStatus)) {
    await syncOpportunityFromApplicationStatus({
      accountId: account.id,
      companyName: companyName ?? existing?.companyName,
      roleTitle: classification.role_title ?? existing?.roleTitle,
      mappedStatus,
      emailDate,
    });
  }

  return { createdCount, updatedCount, lastAction };
}
