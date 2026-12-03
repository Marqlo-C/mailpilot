import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { gmail_v1 } from "googleapis";
import { persistClassifiedEmail } from "../ingestion-pipeline";
import * as shadowModule from "@/lib/services/shadow-evaluation.service";
import { prisma } from "@/lib/core/prisma";
import { parseAccountRules, type AccountRules } from "@/lib/validations/rules.schema";
import { buildSynthesizedJobOverview } from "@/lib/opportunities/context";
import type { JobOpportunity } from "@/lib/generated/prisma/client";

describe("Ingestion Pipeline Dedupe Description Preservation", () => {
  const defaultRules: AccountRules = parseAccountRules({
    embeddingProvider: "local_ollama",
    embeddingModel: "nomic-embed-text",
    enableShadowEmbeddings: false,
    crossoverScoreThreshold: 60,
  });

  const scrapedDescription =
    "Lead regional supply chain coordination, negotiate vendor contracts, and oversee quarterly inventory forecasts across distribution centers.";

  const baseExistingRow = (description: string | null): JobOpportunity =>
    ({
      id: "opp_existing_1",
      accountId: "acc_dedupe_1",
      emailMessageId: "email_msg_prev",
      company: "Northstar Logistics",
      title: "Operations Manager",
      location: "Denver, CO",
      salary: "$110K-$135K",
      salaryMax: 135000,
      postedAt: new Date("2026-12-01T00:00:00Z").toISOString(),
      receivedAt: new Date("2026-12-01T12:00:00Z"),
      description,
      applyUrl: "https://northstar.example/jobs/ops-manager",
      applicationType: "EXTERNAL_LINK",
      recipientEmail: null,
      recipientName: null,
      companyDomain: "northstar.example",
      logoUrl: null,
      matchScore: 72,
      matchReason: "Aligned background",
      status: "DISCOVERED",
      appliedAt: null,
      isArchived: false,
      previousStatus: null,
      dismissedAt: null,
      classificationMethod: "AI",
      createdAt: new Date("2026-12-01T12:00:00Z"),
      updatedAt: new Date("2026-12-01T12:00:00Z"),
    }) as JobOpportunity;

  const setupCommonMocks = (existingRow: JobOpportunity) => {
    vi.spyOn(shadowModule, "dispatchShadowEvaluation").mockResolvedValue(null);

    vi.spyOn(prisma.emailMessage, "upsert").mockResolvedValue({
      id: "email_msg_new",
      accountId: "acc_dedupe_1",
      messageId: "msg_dedupe_2",
      threadId: "th_dedupe_2",
      subject: "New job matches for today",
      fromEmail: "alerts@board.example",
      fromName: "Job Alerts",
      emailCategory: "JOB_BOARD_DIGEST",
      emailDate: new Date("2026-12-02T12:00:00Z"),
      snippet: "Operations Manager at Northstar Logistics",
      rawBody: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    vi.spyOn(prisma.jobOpportunity, "findMany").mockResolvedValue([existingRow]);

    const updateSpy = vi
      .spyOn(prisma.jobOpportunity, "update")
      .mockResolvedValue(existingRow);

    vi.spyOn(prisma, "$transaction").mockImplementation(async (arg: unknown) => {
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return [];
    });

    return { updateSpy };
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves an existing scraped description when the deduped incoming job only has a synthesized fallback", async () => {
    const existingRow = baseExistingRow(scrapedDescription);
    const { updateSpy } = setupCommonMocks(existingRow);

    const synthesizedIncoming = buildSynthesizedJobOverview({
      roleTitle: "Operations Manager",
      company: "Northstar Logistics",
      location: "Denver, CO",
      salary: "$110K-$135K",
    });

    const result = await persistClassifiedEmail({
      gmail: {} as unknown as gmail_v1.Gmail,
      account: {
        id: "acc_dedupe_1",
        email: "candidate@example.com",
        persistentProfileId: null,
        settings: null,
      },
      messageId: "msg_dedupe_2",
      threadId: "th_dedupe_2",
      subject: "New job matches for today",
      body: "Operations Manager at Northstar Logistics",
      sender: { name: "Job Alerts", email: "alerts@board.example" },
      emailDate: new Date("2026-12-02T12:00:00Z"),
      classification: {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST",
        company_name: "Northstar Logistics",
        role_title: "Operations Manager",
        status: "LEAD",
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        classificationMethod: "HEURISTIC",
        jobs: [
          {
            company: "Northstar Logistics",
            title: "Operations Manager",
            location: "Denver, CO",
            salary: "$110K-$135K",
            salaryMax: 135000,
            postedAt: null,
            description: synthesizedIncoming,
            applyUrl: "https://northstar.example/jobs/ops-manager",
            applicationType: "EXTERNAL_LINK",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
            matchScore: 72,
            matchReason: "Aligned background",
          },
        ],
      },
      rules: defaultRules,
    });

    expect(result.updatedCount).toBe(1);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    const updatedDescription = updateSpy.mock.calls[0][0].data.description;
    expect(updatedDescription).toBe(scrapedDescription);
  });

  it("replaces an existing scraped description when the deduped incoming job carries a real parsed description", async () => {
    const existingRow = baseExistingRow(scrapedDescription);
    const { updateSpy } = setupCommonMocks(existingRow);

    const fresherScrapedDescription =
      "Direct multi-site warehouse operations, mentor team leads, and drive continuous process improvements with measurable safety KPIs.";

    const result = await persistClassifiedEmail({
      gmail: {} as unknown as gmail_v1.Gmail,
      account: {
        id: "acc_dedupe_1",
        email: "candidate@example.com",
        persistentProfileId: null,
        settings: null,
      },
      messageId: "msg_dedupe_2",
      threadId: "th_dedupe_2",
      subject: "New job matches for today",
      body: "Operations Manager at Northstar Logistics",
      sender: { name: "Job Alerts", email: "alerts@board.example" },
      emailDate: new Date("2026-12-02T12:00:00Z"),
      classification: {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST",
        company_name: "Northstar Logistics",
        role_title: "Operations Manager",
        status: "LEAD",
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        classificationMethod: "HEURISTIC",
        jobs: [
          {
            company: "Northstar Logistics",
            title: "Operations Manager",
            location: "Denver, CO",
            salary: "$110K-$135K",
            salaryMax: 135000,
            postedAt: null,
            description: fresherScrapedDescription,
            applyUrl: "https://northstar.example/jobs/ops-manager",
            applicationType: "EXTERNAL_LINK",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
            matchScore: 72,
            matchReason: "Aligned background",
          },
        ],
      },
      rules: defaultRules,
    });

    expect(result.updatedCount).toBe(1);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    const updatedDescription = updateSpy.mock.calls[0][0].data.description;
    expect(updatedDescription).toBe(fresherScrapedDescription);
  });

  it("replaces an existing synthesized fallback when a real parsed description arrives on dedupe", async () => {
    const synthesizedExisting = buildSynthesizedJobOverview({
      roleTitle: "Operations Manager",
      company: "Northstar Logistics",
      location: "Denver, CO",
      salary: "$110K-$135K",
    });
    const existingRow = baseExistingRow(synthesizedExisting);
    const { updateSpy } = setupCommonMocks(existingRow);

    const result = await persistClassifiedEmail({
      gmail: {} as unknown as gmail_v1.Gmail,
      account: {
        id: "acc_dedupe_1",
        email: "candidate@example.com",
        persistentProfileId: null,
        settings: null,
      },
      messageId: "msg_dedupe_2",
      threadId: "th_dedupe_2",
      subject: "New job matches for today",
      body: "Operations Manager at Northstar Logistics",
      sender: { name: "Job Alerts", email: "alerts@board.example" },
      emailDate: new Date("2026-12-02T12:00:00Z"),
      classification: {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST",
        company_name: "Northstar Logistics",
        role_title: "Operations Manager",
        status: "LEAD",
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        classificationMethod: "HEURISTIC",
        jobs: [
          {
            company: "Northstar Logistics",
            title: "Operations Manager",
            location: "Denver, CO",
            salary: "$110K-$135K",
            salaryMax: 135000,
            postedAt: null,
            description: scrapedDescription,
            applyUrl: "https://northstar.example/jobs/ops-manager",
            applicationType: "EXTERNAL_LINK",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
            matchScore: 72,
            matchReason: "Aligned background",
          },
        ],
      },
      rules: defaultRules,
    });

    expect(result.updatedCount).toBe(1);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    const updatedDescription = updateSpy.mock.calls[0][0].data.description;
    expect(updatedDescription).toBe(scrapedDescription);
  });
});
