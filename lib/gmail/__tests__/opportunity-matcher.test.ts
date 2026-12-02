import { afterEach, describe, expect, it, vi } from "vitest";
import type { gmail_v1 } from "googleapis";
import type {
  JobApplication,
  JobOpportunity,
} from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/core/prisma";
import * as persistentProfileModule from "@/lib/profile/persistent-profile";
import { parseAccountRules } from "@/lib/validations/rules.schema";
import type { JobClassification } from "@/lib/validations/classification.schema";
import { parseApplicationEmail } from "../application-parser";
import { handleJobApplicationLifecycle } from "../application-lifecycle";
import {
  applyUrlsMatch,
  canonicalizeApplyUrl,
  canTransitionApplicationStatus,
  extractApplyUrlSearchFragment,
  findMatchingOpportunity,
  isSpecificJobApplyUrl,
  mapClassificationStatus,
} from "../opportunity-matcher";

function makeOpportunity(
  overrides: Partial<JobOpportunity> = {}
): JobOpportunity {
  return {
    id: "opp_1",
    accountId: "acc_1",
    emailMessageId: "email_1",
    company: "Northwind Health",
    title: "Operations Specialist",
    location: "Austin, TX",
    salary: null,
    salaryMax: null,
    postedAt: null,
    receivedAt: new Date("2026-10-01T12:00:00Z"),
    description: null,
    applyUrl: "https://jobs.northwind.example/postings/48291",
    applicationType: "EXTERNAL_LINK",
    recipientEmail: null,
    recipientName: null,
    companyDomain: "northwind.example",
    logoUrl: null,
    matchScore: 75,
    matchReason: null,
    status: "DISCOVERED",
    appliedAt: null,
    isArchived: false,
    previousStatus: null,
    dismissedAt: null,
    classificationMethod: "AI",
    createdAt: new Date("2026-10-01T12:00:00Z"),
    updatedAt: new Date("2026-10-01T12:00:00Z"),
    ...overrides,
  } as JobOpportunity;
}

describe("opportunity-matcher applyUrl helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("canonicalizes and matches URLs ignoring tracking params, www, and trailing slashes", () => {
    expect(
      applyUrlsMatch(
        "https://www.linkedin.com/jobs/view/4123456789/?utm_source=email&trk=alert",
        "https://linkedin.com/jobs/view/4123456789"
      )
    ).toBe(true);

    expect(
      applyUrlsMatch(
        "https://job-boards.greenhouse.io/northwind/jobs/5277764007?gh_src=abc123",
        "https://job-boards.greenhouse.io/northwind/jobs/5277764007"
      )
    ).toBe(true);

    expect(
      canonicalizeApplyUrl(
        "https://www.indeed.com/viewjob?jk=abc123&from=alert&utm_medium=email"
      )
    ).toBe("indeed.com/viewjob?jk=abc123");
  });

  it("distinguishes different jobs that share a path but have different job-ID query params", () => {
    expect(
      applyUrlsMatch(
        "https://www.indeed.com/viewjob?jk=abc123",
        "https://www.indeed.com/viewjob?jk=xyz999"
      )
    ).toBe(false);

    expect(
      applyUrlsMatch(
        "https://www.glassdoor.com/job-listing/?jl=11111",
        "https://www.glassdoor.com/job-listing/?jl=22222"
      )
    ).toBe(false);

    expect(
      applyUrlsMatch(
        "https://boards.greenhouse.io/northwind?gh_jid=100",
        "https://boards.greenhouse.io/northwind?gh_jid=200"
      )
    ).toBe(false);
  });

  it("identifies specific job apply URLs vs generic careers/homepages", () => {
    expect(isSpecificJobApplyUrl("https://northwind.example/")).toBe(false);
    expect(isSpecificJobApplyUrl("https://northwind.example/careers")).toBe(
      false
    );
    expect(isSpecificJobApplyUrl("https://northwind.example/jobs/")).toBe(
      false
    );
    expect(isSpecificJobApplyUrl("https://www.indeed.com/viewjob")).toBe(false);

    expect(
      isSpecificJobApplyUrl("https://www.indeed.com/viewjob?jk=abc123")
    ).toBe(true);
    expect(
      isSpecificJobApplyUrl("https://northwind.example/careers/roles/48291")
    ).toBe(true);
    expect(
      extractApplyUrlSearchFragment(
        "https://WWW.LinkedIn.com/jobs/view/4123456789/?utm_source=x"
      )
    ).toBe("linkedin.com/jobs/view/4123456789");
  });
});

describe("findMatchingOpportunity cross-email applyUrl dedupe", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("updates an existing opportunity across emails when applyUrl matches, even if company or title differs", async () => {
    const existing = makeOpportunity({
      id: "opp_existing",
      emailMessageId: "email_old",
      company: "Northwind Health",
      title: "Operations Specialist",
      applyUrl: "https://jobs.northwind.example/postings/48291?utm_source=a",
      status: "DISCOVERED",
    });

    const match = await findMatchingOpportunity({
      accountId: "acc_1",
      emailMessageId: "email_new",
      company: "Northwind Health Inc.",
      title: "Regional Operations Coordinator",
      location: "Remote",
      applyUrl: "https://jobs.northwind.example/postings/48291?utm_source=b",
      isAlreadyApplied: false,
      cachedSameEmailRows: [],
      cachedApplyUrlRows: [existing],
      cachedCompanyRows: [],
    });

    expect(match).toEqual({
      kind: "update",
      row: existing,
      upgradingPlaceholder: false,
    });
  });

  it("suppresses cross-email applyUrl matches when the existing opportunity was dismissed", async () => {
    const dismissed = makeOpportunity({
      id: "opp_dismissed",
      emailMessageId: "email_old",
      applyUrl: "https://www.indeed.com/viewjob?jk=abc123",
      status: "DISMISSED",
    });

    const match = await findMatchingOpportunity({
      accountId: "acc_1",
      emailMessageId: "email_new",
      company: "Unknown Company",
      title: "Any Role",
      location: null,
      applyUrl: "https://indeed.com/viewjob?jk=abc123&from=digest",
      isAlreadyApplied: false,
      cachedSameEmailRows: [],
      cachedApplyUrlRows: [dismissed],
      cachedCompanyRows: [],
    });

    expect(match).toEqual({ kind: "suppress", row: dismissed });
  });

  it("queries Prisma by search fragment when cachedApplyUrlRows is omitted", async () => {
    const existing = makeOpportunity({
      id: "opp_db",
      emailMessageId: "email_old",
      applyUrl: "https://jobs.northwind.example/postings/999",
    });
    const findManySpy = vi
      .spyOn(prisma.jobOpportunity, "findMany")
      .mockResolvedValueOnce([existing]);

    const match = await findMatchingOpportunity({
      accountId: "acc_1",
      emailMessageId: "email_new",
      company: "Different Name",
      title: "Different Title",
      location: null,
      applyUrl: "https://jobs.northwind.example/postings/999?ref=email",
      isAlreadyApplied: false,
      cachedSameEmailRows: [],
      cachedCompanyRows: [],
    });

    expect(findManySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          accountId: "acc_1",
          applyUrl: {
            contains: "jobs.northwind.example/postings/999",
            mode: "insensitive",
          },
        },
      })
    );
    expect(match).toEqual({
      kind: "update",
      row: existing,
      upgradingPlaceholder: false,
    });
  });

  it("does not cross-email dedupe two different roles that share a generic /careers link", async () => {
    const existing = makeOpportunity({
      id: "opp_generic",
      emailMessageId: "email_old",
      company: "Northwind Health",
      title: "Operations Specialist",
      applyUrl: "https://northwind.example/careers",
    });

    const match = await findMatchingOpportunity({
      accountId: "acc_1",
      emailMessageId: "email_new",
      company: "Northwind Health",
      title: "Financial Analyst",
      location: "Austin, TX",
      applyUrl: "https://northwind.example/careers",
      isAlreadyApplied: false,
      cachedSameEmailRows: [],
      cachedApplyUrlRows: [existing],
      cachedCompanyRows: [existing],
    });

    expect(match).toEqual({ kind: "none" });
  });
});

function makeApplication(
  overrides: Partial<JobApplication> = {}
): JobApplication {
  return {
    id: "app_1",
    accountId: "acc_1",
    persistentProfileId: "prof_1",
    messageId: "msg_1",
    threadId: "thread_1",
    companyName: "Acme Corp",
    roleTitle: "Analyst",
    status: "APPLIED",
    dispatchType: "EMAIL",
    dispatchStatus: "PENDING_REVIEW",
    opportunityStatus: "DETECTED",
    applicationMethod: "DIRECT_EMAIL",
    applyUrl: null,
    draftSubject: null,
    draftBody: null,
    gmailDraftId: null,
    gmailMessageId: null,
    appliedAt: null,
    sentAt: null,
    matchScore: null,
    matchRationale: null,
    tailoredData: null,
    actionRequired: false,
    actionSummary: null,
    actionUrl: null,
    deadlineAt: null,
    emailDate: new Date("2026-10-01T12:00:00Z"),
    isTrashed: false,
    isArchived: false,
    createdAt: new Date("2026-10-01T12:00:00Z"),
    updatedAt: new Date("2026-10-01T12:00:00Z"),
    ...overrides,
  } as JobApplication;
}

function makeClassification(
  overrides: Partial<JobClassification> = {}
): JobClassification {
  return {
    is_job_related: true,
    email_category: "APPLICATION_STATUS",
    company_name: "Acme Corp",
    role_title: "Analyst",
    status: "INTERVIEW",
    action_required: false,
    action_summary: null,
    action_url: null,
    deadline_iso: null,
    jobs: [],
    classificationMethod: "AI",
    ...overrides,
  };
}

describe("parseApplicationEmail lifecycle guards", () => {
  it("returns null for 'Your application for Analyst at Acme' when body contains rejection language", () => {
    const result = parseApplicationEmail(
      "Your application for Analyst at Acme",
      "Thank you for your interest. Unfortunately, we have decided to move forward with other candidates."
    );
    expect(result).toBeNull();
  });

  it("returns null when subject carries non-confirmation lifecycle terms such as interview, assessment, or offer", () => {
    expect(
      parseApplicationEmail(
        "Interview invitation: Your application for Analyst at Acme",
        "Please pick a time for your interview."
      )
    ).toBeNull();

    expect(
      parseApplicationEmail(
        "Online assessment for your application for Analyst at Acme",
        "Complete this coding or skills check within 48 hours."
      )
    ).toBeNull();

    expect(
      parseApplicationEmail(
        "Offer letter: Your application for Analyst at Acme",
        "We are excited to extend an offer."
      )
    ).toBeNull();
  });

  it("still parses authentic confirmation emails", () => {
    const result = parseApplicationEmail(
      "Thank you for applying to Analyst at Acme",
      "We have received your application and our team will review it shortly."
    );
    expect(result).toMatchObject({
      company: "Acme",
      title: "Analyst",
    });
  });
});

describe("canTransitionApplicationStatus and mapClassificationStatus", () => {
  it("enforces monotonic progression and blocks backward transitions", () => {
    expect(canTransitionApplicationStatus("INTERVIEW", "APPLIED")).toBe(false);
    expect(canTransitionApplicationStatus("OFFER", "APPLIED")).toBe(false);
    expect(canTransitionApplicationStatus("REJECTION", "APPLIED")).toBe(false);
    expect(canTransitionApplicationStatus("REJECTION", "LEAD")).toBe(false);
    expect(canTransitionApplicationStatus("APPLIED", "LEAD")).toBe(false);
    expect(canTransitionApplicationStatus("ARCHIVED", "APPLIED")).toBe(false);

    expect(canTransitionApplicationStatus("LEAD", "APPLIED")).toBe(true);
    expect(canTransitionApplicationStatus("APPLIED", "OA")).toBe(true);
    expect(canTransitionApplicationStatus("APPLIED", "INTERVIEW")).toBe(true);
    expect(canTransitionApplicationStatus("OA", "INTERVIEW")).toBe(true);
    expect(canTransitionApplicationStatus("INTERVIEW", "OFFER")).toBe(true);
    expect(canTransitionApplicationStatus("INTERVIEW", "REJECTION")).toBe(true);
    expect(canTransitionApplicationStatus("OFFER", "REJECTION")).toBe(true);
    expect(canTransitionApplicationStatus("APPLIED", "ARCHIVED")).toBe(true);
    expect(canTransitionApplicationStatus("INTERVIEW", "INTERVIEW")).toBe(true);
  });

  it("preserves LEAD in mapClassificationStatus while mapping RECEIVED and OTHER to APPLIED", () => {
    expect(mapClassificationStatus("LEAD")).toBe("LEAD");
    expect(mapClassificationStatus("RECEIVED")).toBe("APPLIED");
    expect(mapClassificationStatus("OTHER")).toBe("APPLIED");
    expect(mapClassificationStatus("OA")).toBe("OA");
    expect(mapClassificationStatus("INTERVIEW")).toBe("INTERVIEW");
    expect(mapClassificationStatus("OFFER")).toBe("OFFER");
    expect(mapClassificationStatus("REJECTION")).toBe("REJECTION");
    expect(mapClassificationStatus("APPLIED")).toBe("APPLIED");
    expect(mapClassificationStatus("ARCHIVED")).toBe("ARCHIVED");
  });
});

describe("handleJobApplicationLifecycle matching, guards, and opportunity bridge", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockProfile() {
    vi.spyOn(
      persistentProfileModule,
      "ensurePersistentProfileForAccount"
    ).mockResolvedValue({
      id: "prof_1",
      googleSub: "sub_1",
      email: "user@example.com",
      createdAt: new Date(),
      updatedAt: new Date(),
      permanentSettings: null,
    });
  }

  it("avoids cross-role collisions at the same company when two distinct roles exist", async () => {
    mockProfile();
    const roleA = makeApplication({
      id: "app_a",
      threadId: "th_a",
      companyName: "Acme Corp",
      roleTitle: "Operations Manager",
      status: "APPLIED",
    });
    const roleB = makeApplication({
      id: "app_b",
      threadId: "th_b",
      companyName: "Acme Corp",
      roleTitle: "Financial Analyst",
      status: "APPLIED",
    });

    vi.spyOn(prisma.jobApplication, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.jobApplication, "findMany").mockResolvedValue([
      roleA,
      roleB,
    ]);
    const updateSpy = vi
      .spyOn(prisma.jobApplication, "update")
      .mockResolvedValue({ ...roleB, status: "INTERVIEW" });
    const upsertSpy = vi
      .spyOn(prisma.jobApplication, "upsert")
      .mockResolvedValue(roleA);
    vi.spyOn(prisma.jobOpportunity, "findMany").mockResolvedValue([]);

    await handleJobApplicationLifecycle({
      gmail: {} as gmail_v1.Gmail,
      account: {
        id: "acc_1",
        email: "user@example.com",
        persistentProfileId: "prof_1",
      },
      messageId: "msg_interview_b",
      threadId: "th_new_b",
      emailDate: new Date("2026-10-05T12:00:00Z"),
      classification: makeClassification({
        company_name: "Acme Corp",
        role_title: "Financial Analyst",
        status: "INTERVIEW",
      }),
      rules: parseAccountRules({}),
      mappedStatus: "INTERVIEW",
    });

    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app_b" },
        data: expect.objectContaining({ status: "INTERVIEW" }),
      })
    );
    expect(upsertSpy).not.toHaveBeenCalled();

    updateSpy.mockClear();
    await handleJobApplicationLifecycle({
      gmail: {} as gmail_v1.Gmail,
      account: {
        id: "acc_1",
        email: "user@example.com",
        persistentProfileId: "prof_1",
      },
      messageId: "msg_c",
      threadId: "th_new_c",
      emailDate: new Date("2026-10-06T12:00:00Z"),
      classification: makeClassification({
        company_name: "Acme Corp",
        role_title: "Supply Chain Coordinator",
        status: "INTERVIEW",
      }),
      rules: parseAccountRules({}),
      mappedStatus: "INTERVIEW",
    });

    expect(updateSpy).not.toHaveBeenCalled();
    expect(upsertSpy).toHaveBeenCalledTimes(1);
  });

  it("preserves existing status and avoids regression or trashing when transition is blocked", async () => {
    mockProfile();
    const rejected = makeApplication({
      id: "app_rej",
      threadId: "th_rej",
      status: "REJECTION",
      isTrashed: true,
      isArchived: false,
      emailDate: new Date("2026-10-02T12:00:00Z"),
    });

    vi.spyOn(prisma.jobApplication, "findFirst").mockResolvedValue(rejected);
    const updateSpy = vi
      .spyOn(prisma.jobApplication, "update")
      .mockResolvedValue(rejected);
    const trashMock = vi.fn();

    const result = await handleJobApplicationLifecycle({
      gmail: {
        users: { messages: { trash: trashMock, modify: vi.fn() } },
      } as unknown as gmail_v1.Gmail,
      account: {
        id: "acc_1",
        email: "user@example.com",
        persistentProfileId: "prof_1",
      },
      messageId: "msg_late_applied",
      threadId: "th_rej",
      emailDate: new Date("2026-10-04T12:00:00Z"),
      classification: makeClassification({
        status: "RECEIVED",
      }),
      rules: parseAccountRules({}),
      mappedStatus: "APPLIED",
    });

    expect(trashMock).not.toHaveBeenCalled();
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app_rej" },
        data: expect.objectContaining({
          status: "REJECTION",
          isTrashed: true,
          isArchived: false,
          emailDate: new Date("2026-10-04T12:00:00Z"),
        }),
      })
    );
    expect(result.updatedCount).toBe(1);
  });

  it("bridges REJECTION to archive matching active JobOpportunity and INTERVIEW/OA/OFFER to promote DISCOVERED to APPLIED", async () => {
    mockProfile();
    const activeAppliedOpp = makeOpportunity({
      id: "opp_applied",
      company: "Acme Corp",
      title: "Financial Analyst",
      status: "APPLIED",
      isArchived: false,
    });
    const discoveredOpp = makeOpportunity({
      id: "opp_discovered",
      company: "Acme Corp",
      title: "Operations Coordinator",
      status: "DISCOVERED",
      isArchived: false,
      appliedAt: null,
    });

    vi.spyOn(prisma.jobApplication, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.jobApplication, "findMany").mockResolvedValue([]);
    vi.spyOn(prisma.jobApplication, "upsert").mockResolvedValue(
      makeApplication()
    );
    vi.spyOn(prisma.jobOpportunity, "findMany")
      .mockResolvedValueOnce([activeAppliedOpp, discoveredOpp])
      .mockResolvedValueOnce([discoveredOpp]);
    const oppUpdateSpy = vi
      .spyOn(prisma.jobOpportunity, "update")
      .mockResolvedValue(activeAppliedOpp);

    const modifyMock = vi.fn().mockResolvedValue({});
    const gmailMock = {
      users: { messages: { modify: modifyMock, trash: vi.fn() } },
    } as unknown as gmail_v1.Gmail;

    await handleJobApplicationLifecycle({
      gmail: gmailMock,
      account: {
        id: "acc_1",
        email: "user@example.com",
        persistentProfileId: "prof_1",
      },
      messageId: "msg_rej",
      threadId: "th_rej_opp",
      emailDate: new Date("2026-10-07T12:00:00Z"),
      classification: makeClassification({
        company_name: "Acme Corp",
        role_title: "Financial Analyst",
        status: "REJECTION",
      }),
      rules: parseAccountRules({ rejectionMode: "LABEL_ONLY" }),
      mappedStatus: "REJECTION",
    });

    expect(oppUpdateSpy).toHaveBeenCalledTimes(1);
    expect(oppUpdateSpy).toHaveBeenCalledWith({
      where: { id: "opp_applied" },
      data: {
        isArchived: true,
        previousStatus: "APPLIED",
        dismissedAt: null,
      },
    });

    oppUpdateSpy.mockClear();
    const interviewDate = new Date("2026-10-08T12:00:00Z");

    await handleJobApplicationLifecycle({
      gmail: gmailMock,
      account: {
        id: "acc_1",
        email: "user@example.com",
        persistentProfileId: "prof_1",
      },
      messageId: "msg_int",
      threadId: "th_int_opp",
      emailDate: interviewDate,
      classification: makeClassification({
        company_name: "Acme Corp",
        role_title: "Operations Coordinator",
        status: "INTERVIEW",
      }),
      rules: parseAccountRules({}),
      mappedStatus: "INTERVIEW",
    });

    expect(oppUpdateSpy).toHaveBeenCalledTimes(1);
    expect(oppUpdateSpy).toHaveBeenCalledWith({
      where: { id: "opp_discovered" },
      data: {
        status: "APPLIED",
        appliedAt: interviewDate,
      },
    });
  });
});
