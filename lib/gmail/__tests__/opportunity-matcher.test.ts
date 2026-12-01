import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobOpportunity } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/core/prisma";
import {
  applyUrlsMatch,
  canonicalizeApplyUrl,
  extractApplyUrlSearchFragment,
  findMatchingOpportunity,
  isSpecificJobApplyUrl,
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
