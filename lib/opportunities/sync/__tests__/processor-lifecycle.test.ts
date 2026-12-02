import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { gmail_v1 } from "googleapis";
import type { JobOpportunity } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/core/prisma";
import * as classificationModule from "@/lib/ai/classification";
import * as dedupeModule from "../dedupe";
import * as lifecycleModule from "@/lib/gmail/application-lifecycle";
import * as shadowModule from "@/lib/services/shadow-evaluation.service";
import { parseAccountRules } from "@/lib/validations/rules.schema";
import { processSyncMessage } from "../processor";
import { persistClassifiedEmail } from "@/lib/gmail/ingestion-pipeline";

function buildMockGmail(input: {
  messageId: string;
  threadId: string;
  subject: string;
  from: string;
  bodyText: string;
}): gmail_v1.Gmail {
  const encodedBody = Buffer.from(input.bodyText, "utf-8").toString("base64");
  const mockGet = vi.fn().mockResolvedValue({
    data: {
      id: input.messageId,
      threadId: input.threadId,
      internalDate: String(Date.now()),
      snippet: input.bodyText.slice(0, 140),
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "Subject", value: input.subject },
          { name: "From", value: input.from },
        ],
        body: { data: encodedBody },
      },
    },
  });

  return {
    users: {
      messages: {
        get: mockGet,
      },
    },
  } as unknown as gmail_v1.Gmail;
}

const baseAccount = {
  id: "acc_wave2a",
  email: "candidate@example.com",
  persistentProfileId: "prof_wave2a",
  settings: {
    llmProvider: "OPENROUTER",
    localOllamaUrl: null,
    ollamaModel: null,
    rules: {},
  },
};

const defaultRules = parseAccountRules({
  allowCloudFallback: true,
});

describe("Wave 2A Processor & Ingestion Lifecycle", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(shadowModule, "dispatchShadowEvaluation").mockResolvedValue(null);
    vi.spyOn(prisma.account, "update").mockResolvedValue({} as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not drop APPLICATION_STATUS (REJECTION) with empty jobs[] as IRRELEVANT", async () => {
    const gmail = buildMockGmail({
      messageId: "msg_rej_empty",
      threadId: "th_rej_empty",
      subject: "Update on your application for Operations Coordinator at Horizon Logistics",
      from: "Recruiting <recruiting@horizonlogistics.example>",
      bodyText:
        "Thank you for applying for the Operations Coordinator position at Horizon Logistics. Unfortunately, we will not be moving forward.",
    });

    vi.spyOn(classificationModule, "classifyJobEmailWithOutcome").mockResolvedValue({
      status: "ok",
      classification: {
        is_job_related: true,
        email_category: "APPLICATION_STATUS",
        company_name: "Horizon Logistics",
        role_title: "Operations Coordinator",
        status: "REJECTION",
        action_required: false,
        action_summary: "Application rejected",
        action_url: null,
        deadline_iso: null,
        jobs: [],
        classificationMethod: "AI",
      },
    });

    const persistSpy = vi
      .spyOn(dedupeModule, "persistSyncOpportunity")
      .mockResolvedValue({
        opportunitiesUpserted: 1,
        createdCount: 0,
        updatedCount: 1,
      });

    const updateManySpy = vi.spyOn(prisma.emailMessage, "updateMany");
    const upsertSpy = vi.spyOn(prisma.emailMessage, "upsert");

    const result = await processSyncMessage({
      gmail,
      account: baseAccount,
      messageId: "msg_rej_empty",
      index: 1,
      total: 1,
      rules: defaultRules,
      candidateProfile: null,
      ollamaDownForSync: false,
    });

    expect(result.skippedCount).toBe(0);
    expect(result.updatedCount).toBe(1);
    expect(persistSpy).toHaveBeenCalledTimes(1);
    expect(updateManySpy).not.toHaveBeenCalled();
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it("marks parse_failure as IRRELEVANT immediately instead of parking in PENDING_AI", async () => {
    const gmail = buildMockGmail({
      messageId: "msg_poison_pill",
      threadId: "th_poison_pill",
      subject: "Job opportunity: Regional Account Manager",
      from: "Alerts <alerts@careerportal.example>",
      bodyText: "We found a new Regional Account Manager role matching your job search.",
    });

    vi.spyOn(classificationModule, "classifyJobEmailWithOutcome").mockResolvedValue({
      status: "parse_failure",
      reason: "Invalid JSON schema",
    });

    const upsertSpy = vi
      .spyOn(prisma.emailMessage, "upsert")
      .mockResolvedValue({ id: "em_poison" } as never);

    const result = await processSyncMessage({
      gmail,
      account: baseAccount,
      messageId: "msg_poison_pill",
      index: 1,
      total: 1,
      rules: defaultRules,
      candidateProfile: null,
      ollamaDownForSync: false,
    });

    expect(result.skippedCount).toBe(1);
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ emailCategory: "IRRELEVANT" }),
        update: expect.objectContaining({ emailCategory: "IRRELEVANT" }),
      })
    );
  });

  it("parks transient_failure in PENDING_AI for later retry", async () => {
    const gmail = buildMockGmail({
      messageId: "msg_transient",
      threadId: "th_transient",
      subject: "Job opportunity: Supply Chain Planner",
      from: "Alerts <alerts@careerportal.example>",
      bodyText: "We found a new Supply Chain Planner role matching your job search.",
    });

    vi.spyOn(classificationModule, "classifyJobEmailWithOutcome").mockResolvedValue({
      status: "transient_failure",
      reason: "429 Too Many Requests",
    });

    const upsertSpy = vi
      .spyOn(prisma.emailMessage, "upsert")
      .mockResolvedValue({ id: "em_transient" } as never);

    const result = await processSyncMessage({
      gmail,
      account: baseAccount,
      messageId: "msg_transient",
      index: 1,
      total: 1,
      rules: defaultRules,
      candidateProfile: null,
      ollamaDownForSync: false,
    });

    expect(result.skippedCount).toBe(1);
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ emailCategory: "PENDING_AI" }),
        update: expect.objectContaining({ emailCategory: "PENDING_AI" }),
      })
    );
  });

  it("preserves richer existing JobOpportunity.description when an APPLIED confirmation arrives", async () => {
    const richDescription =
      "Lead cross-functional supply chain planning across three regional distribution hubs. Manage vendor scorecards, inventory forecasting, and quarterly capacity reviews with senior leadership.";

    vi.spyOn(prisma.emailMessage, "upsert").mockResolvedValue({
      id: "em_applied_1",
      accountId: baseAccount.id,
      messageId: "msg_applied_1",
      threadId: "th_applied_1",
      subject: "Thank you for applying to Meridian Supply",
      fromEmail: "careers@meridiansupply.example",
      fromName: "Meridian Supply",
      emailCategory: "APPLICATION_STATUS",
      emailDate: new Date(),
      snippet: "Application received",
      rawBody: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    vi.spyOn(prisma.jobApplication, "deleteMany").mockResolvedValue({ count: 0 });

    const existingOpp = {
      id: "opp_rich_1",
      accountId: baseAccount.id,
      emailMessageId: "em_original",
      company: "Meridian Supply",
      title: "Operations Planner",
      location: "Austin, TX",
      salary: "$95,000",
      salaryMax: 95000,
      postedAt: null,
      receivedAt: new Date(Date.now() - 86_400_000),
      description: richDescription,
      applyUrl: "https://meridiansupply.example/jobs/101",
      applicationType: "EXTERNAL_LINK",
      recipientEmail: null,
      recipientName: null,
      companyDomain: "meridiansupply.example",
      logoUrl: null,
      matchScore: 84,
      matchReason: "Strong fit",
      status: "DISCOVERED",
      appliedAt: null,
      isArchived: false,
      previousStatus: null,
      dismissedAt: null,
      classificationMethod: "AI",
      createdAt: new Date(Date.now() - 86_400_000),
      updatedAt: new Date(Date.now() - 86_400_000),
    } as JobOpportunity;

    vi.spyOn(prisma.jobOpportunity, "findMany")
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([existingOpp]);

    const updateSpy = vi
      .spyOn(prisma.jobOpportunity, "update")
      .mockResolvedValue({
        ...existingOpp,
        status: "APPLIED",
      });

    const result = await persistClassifiedEmail({
      gmail: {} as gmail_v1.Gmail,
      account: baseAccount,
      messageId: "msg_applied_1",
      threadId: "th_applied_1",
      subject: "Application Confirmation - Operations Planner",
      body: "Thank you for submitting your profile for Operations Planner with Meridian Supply.",
      sender: { name: "Meridian Supply", email: "careers@meridiansupply.example" },
      emailDate: new Date(),
      classification: {
        is_job_related: true,
        email_category: "APPLICATION_STATUS",
        company_name: "Meridian Supply",
        role_title: "Operations Planner",
        status: "APPLIED",
        action_required: false,
        action_summary: "Application received",
        action_url: null,
        deadline_iso: null,
        jobs: [],
        classificationMethod: "AI",
      },
      rules: defaultRules,
    });

    expect(result.updatedCount).toBe(1);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    const updatedData = updateSpy.mock.calls[0]?.[0]?.data;
    expect(updatedData?.status).toBe("APPLIED");
    expect(typeof updatedData?.description).toBe("string");
    expect(String(updatedData?.description)).toContain(
      "Lead cross-functional supply chain planning"
    );
  });

  it("handles REJECTION with populated jobs[] via JobApplication lifecycle without creating a DISCOVERED JobOpportunity", async () => {
    vi.spyOn(prisma.emailMessage, "upsert").mockResolvedValue({
      id: "em_rej_jobs",
      accountId: baseAccount.id,
      messageId: "msg_rej_jobs",
      threadId: "th_rej_jobs",
      subject: "Update regarding your application at Northstar Retail",
      fromEmail: "talent@northstar.example",
      fromName: "Northstar Talent",
      emailCategory: "APPLICATION_STATUS",
      emailDate: new Date(),
      snippet: "We have decided not to proceed.",
      rawBody: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const lifecycleSpy = vi
      .spyOn(lifecycleModule, "handleJobApplicationLifecycle")
      .mockResolvedValue({
        createdCount: 0,
        updatedCount: 1,
        lastAction: "JobApplication: Updated status to REJECTION (app_1)",
      });

    const oppCreateSpy = vi.spyOn(prisma.jobOpportunity, "create");
    const oppUpdateSpy = vi.spyOn(prisma.jobOpportunity, "update");

    const result = await persistClassifiedEmail({
      gmail: {} as gmail_v1.Gmail,
      account: baseAccount,
      messageId: "msg_rej_jobs",
      threadId: "th_rej_jobs",
      subject: "Update regarding your application at Northstar Retail",
      body: "Thank you for applying for Store Operations Lead at Northstar Retail. Unfortunately we will not move forward.",
      sender: { name: "Northstar Talent", email: "talent@northstar.example" },
      emailDate: new Date(),
      classification: {
        is_job_related: true,
        email_category: "APPLICATION_STATUS",
        company_name: "Northstar Retail",
        role_title: "Store Operations Lead",
        status: "REJECTION",
        action_required: false,
        action_summary: "Application rejected",
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Northstar Retail",
            title: "Store Operations Lead",
            location: "Chicago, IL",
            salary: null,
            salaryMax: null,
            postedAt: null,
            description: "Store operations leadership role.",
            applyUrl: "https://northstar.example/jobs/55",
            applicationType: "EXTERNAL_LINK",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
            matchScore: 70,
            matchReason: null,
          },
        ],
        classificationMethod: "AI",
      },
      rules: defaultRules,
    });

    expect(lifecycleSpy).toHaveBeenCalledTimes(1);
    expect(lifecycleSpy).toHaveBeenCalledWith(
      expect.objectContaining({ mappedStatus: "REJECTION" })
    );
    expect(oppCreateSpy).not.toHaveBeenCalled();
    expect(oppUpdateSpy).not.toHaveBeenCalled();
    expect(result.opportunitiesUpserted).toBe(0);
    expect(result.applicationTouched).toBe(true);
    expect(result.updatedCount).toBe(1);
  });
});
