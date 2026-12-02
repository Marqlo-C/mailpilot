import { describe, it, expect } from "vitest";
import {
  coerceClassificationPayload,
  normalizeClassification,
  isValidEmployerName,
  isValidRoleTitle,
  sanitizeRoleTitle,
} from "../classification";
import {
  buildProfileAwareClassifierSystemPrompt,
  sanitizeCompanyName,
} from "@/lib/ai/classifier";
import { resolveApplicationType } from "@/lib/opportunities/application-method";
import { extractGlassdoorSemanticDom } from "@/lib/opportunities/context/extractors/glassdoor";
import { extractIndeedSemanticDom } from "@/lib/opportunities/context/extractors/indeed";

describe("Classification Normalizer De-biasing & Location Fallback", () => {
  it("resolves the real hiring employer when the model assigned an aggregator company", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "JobLeads",
      role_title: "Staff Engineer",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "JobLeads",
          companyDomain: null,
          title: "Staff Engineer at Datadog",
          location: "Remote",
          salary: "$180k - $220k",
          salaryMax: 220000,
          postedAt: "Just posted",
          description: "Help scale real-time monitoring infrastructure.",
          applyUrl: "https://jobleads.com/apply/123",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 85,
          matchReason: "Strong fit",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "New Job Recommendations from JobLeads",
      emailBody: "Here are jobs for you.",
      fromEmail: "alerts@jobleads.com",
    });

    expect(normalized.jobs[0].company).toBe("Datadog");
  });

  it("universally de-biases hiring company matching sender domain stem or display name", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "StaffingPortal",
      role_title: "Head Nurse",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "StaffingPortal",
          companyDomain: null,
          title: "Head Nurse with Johns Hopkins Medicine",
          location: "Baltimore, MD",
          salary: "$120k - $145k",
          salaryMax: 145000,
          postedAt: "1 day ago",
          description: "Oversee acute care units across inpatient departments.",
          applyUrl: "https://staffingportal.org/jobs/456",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 90,
          matchReason: "Strong fit",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Healthcare Openings Near You",
      emailBody: "Here are roles matching your preferences.",
      fromEmail: "StaffingPortal Alerts <notifications@staffingportal.org>",
    });

    expect(normalized.jobs[0].company).toBe("Johns Hopkins Medicine");
  });

  it("extracts physical location from description when location is unspecified", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "Acme",
      role_title: "Frontend Developer",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Acme Corp",
          companyDomain: null,
          title: "Frontend Developer",
          location: "Unspecified",
          salary: null,
          salaryMax: null,
          postedAt: null,
          description: "Join our team in Sacramento, CA building modern web apps.",
          applyUrl: null,
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 70,
          matchReason: "Good fit",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Job Opportunity",
      emailBody: "Join our team in Sacramento, CA building modern web apps.",
      fromEmail: "hr@acme.com",
    });

    expect(normalized.jobs[0].location).toBe("Sacramento, CA");
  });

  it("normalizes thousand-separated and hourly salaries to consistent formats", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "Acme",
      role_title: "Developer",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Acme Corp",
          companyDomain: null,
          title: "Developer",
          location: "Remote",
          salary: "$150,000 - $190,000",
          salaryMax: null,
          postedAt: null,
          description: "Great role",
          applyUrl: null,
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 80,
          matchReason: "Fit",
        },
        {
          company: "Beta Corp",
          companyDomain: null,
          title: "Contractor",
          location: "Remote",
          salary: "From $38 an hour",
          salaryMax: null,
          postedAt: null,
          description: "Contract role",
          applyUrl: null,
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 70,
          matchReason: "Fit",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Jobs",
      emailBody: "Jobs",
    });

    expect(normalized.jobs[0].salary).toBe("$150K-$190K");
    expect(normalized.jobs[0].salaryMax).toBe(190000);
    expect(normalized.jobs[1].salary).toBe("$38/Hr");
  });

  it("preserves hiring company on DIRECT_RECRUITER emails even if sender domain stem matches", () => {
    const raw = {
      is_job_related: true,
      email_category: "DIRECT_RECRUITER" as const,
      classificationMethod: "AI" as const,
      company_name: "Acme Corp",
      role_title: "Lead Architect",
      status: "LEAD" as const,
      action_required: true,
      action_summary: "Reply to schedule interview",
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Acme",
          companyDomain: null,
          title: "Lead Architect",
          location: "Remote",
          salary: "$180k - $210k",
          salaryMax: 210000,
          postedAt: "Just now",
          description: "We at Acme are hiring a Lead Architect for our platform team.",
          applyUrl: null,
          applicationType: "DIRECT_EMAIL" as const,
          recipientEmail: "talent@acme.com",
          recipientName: "Acme Talent Team",
          isAlreadyApplied: false,
          matchScore: 92,
          matchReason: "Direct outreach",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Opportunity at Acme",
      emailBody: "Hi, I am reaching out from Acme regarding a Lead Architect position.",
      fromEmail: "talent@acme.com",
      fromName: "Acme Recruiting",
    });

    expect(normalized.jobs[0].company).toBe("Acme");
  });

  it("retains company as-is for internal hiring digest when no third-party client exists in card block", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "TechCorp",
      role_title: "Systems Engineer",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "TechCorp",
          companyDomain: null,
          title: "Systems Engineer",
          location: "Austin, TX",
          salary: "$140k - $160k",
          salaryMax: 160000,
          postedAt: "Today",
          description: "Join our core systems infrastructure team building next-gen tooling.",
          applyUrl: null,
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 85,
          matchReason: "Internal listing",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "TechCorp Internal Openings",
      emailBody: "Here are current open roles inside TechCorp.\n\nSystems Engineer\nAustin, TX\nJoin our core systems infrastructure team building next-gen tooling.\n[View Role](https://careers.techcorp.com/jobs/101)",
      fromEmail: "careers@techcorp.com",
      fromName: "TechCorp Careers",
    });

    expect(normalized.jobs[0].company).toBe("TechCorp");
  });

  it("anchors apply URLs strictly to each job's containing card block in multi-card digests", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "Aggregator Hub",
      role_title: "Senior Reliability Specialist",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Alpha Innovations",
          companyDomain: null,
          title: "Senior Reliability Specialist",
          location: "New York, NY",
          salary: null,
          salaryMax: null,
          postedAt: null,
          description: "Support core operations at Alpha Innovations.",
          applyUrl: null,
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 80,
          matchReason: "Match",
        },
        {
          company: "Beta Systems",
          companyDomain: null,
          title: "Platform Coordinator",
          location: "Chicago, IL",
          salary: null,
          salaryMax: null,
          postedAt: null,
          description: "Coordinate enterprise workflows at Beta Systems.",
          applyUrl: null,
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 78,
          matchReason: "Match",
        },
      ],
    };

    const digestEmailBody = `
### Senior Reliability Specialist
Alpha Innovations - New York, NY
Support core operations at Alpha Innovations.
[Apply Now](https://aggregator.test/track?dest=https%3A%2F%2Falpha.test%2Fapply%2F1)

---

### Platform Coordinator
Beta Systems - Chicago, IL
Coordinate enterprise workflows at Beta Systems.
[Apply Now](https://aggregator.test/track?dest=https%3A%2F%2Fbeta.test%2Fapply%2F2)

---
[Opt-out of job alerts](https://aggregator.test/opt-out)
`;

    const normalized = normalizeClassification(raw, {
      subject: "Curated Openings for You",
      emailBody: digestEmailBody,
      fromEmail: "alerts@aggregator.test",
    });

    expect(normalized.jobs[0].applyUrl).toBe("https://aggregator.test/track?dest=https%3A%2F%2Falpha.test%2Fapply%2F1");
    expect(normalized.jobs[1].applyUrl).toBe("https://aggregator.test/track?dest=https%3A%2F%2Fbeta.test%2Fapply%2F2");
  });

  describe("isValidEmployerName", () => {
    it("rejects date headers, timestamps, and alert prefixes", () => {
      expect(isValidEmployerName("October 13Based on your sa")).toBe(false);
      expect(isValidEmployerName("Based on your saved search")).toBe(false);
      expect(isValidEmployerName("Jobs matching your preferences")).toBe(false);
      expect(isValidEmployerName("New jobs in Engineering")).toBe(false);
      expect(isValidEmployerName("Job alert: 5 new roles")).toBe(false);
      expect(isValidEmployerName("Top picks for you")).toBe(false);
      expect(isValidEmployerName("Today")).toBe(false);
      expect(isValidEmployerName("Yesterday")).toBe(false);
      expect(isValidEmployerName("Just posted")).toBe(false);
      expect(isValidEmployerName("2d ago")).toBe(false);
      expect(isValidEmployerName("10/13/2026")).toBe(false);
      expect(isValidEmployerName("A")).toBe(false);
      expect(isValidEmployerName("")).toBe(false);
    });

    it("accepts authentic organization and employer names across disciplines", () => {
      expect(isValidEmployerName("Datadog")).toBe(true);
      expect(isValidEmployerName("Johns Hopkins Medicine")).toBe(true);
      expect(isValidEmployerName("Acme Corp")).toBe(true);
      expect(isValidEmployerName("Department of Transportation")).toBe(true);
      expect(isValidEmployerName("St. Jude Children's Research Hospital")).toBe(true);
    });
  });

  describe("sanitizeCompanyName", () => {
    it("strips Glassdoor and review star ratings from company names", () => {
      expect(sanitizeCompanyName("Laser Land 5.0 ★")).toBe("Laser Land");
      expect(sanitizeCompanyName("Inceed 4.0 ★")).toBe("Inceed");
      expect(sanitizeCompanyName("Apple 4.2 ★")).toBe("Apple");
      expect(sanitizeCompanyName("NVIDIA 4.4 ★")).toBe("NVIDIA");
      expect(sanitizeCompanyName("HII 3.5 ★")).toBe("HII");
      expect(sanitizeCompanyName("Amazon 3.6 ★")).toBe("Amazon");
      expect(sanitizeCompanyName("avatar Apple 4.2 ★")).toBe("Apple");
      expect(sanitizeCompanyName("Acme Corp - 4.5*")).toBe("Acme Corp");
      expect(sanitizeCompanyName("Datadog 4.8 / 5")).toBe("Datadog");
      expect(sanitizeCompanyName("Company 4.2 out of 5")).toBe("Company");
    });

    it("preserves authentic company names containing numbers and punctuation", () => {
      expect(sanitizeCompanyName("Cultivated Technology Group, Inc")).toBe(
        "Cultivated Technology Group, Inc"
      );
      expect(sanitizeCompanyName("7-Eleven")).toBe("7-Eleven");
      expect(sanitizeCompanyName("3M")).toBe("3M");
      expect(sanitizeCompanyName("Studio 54")).toBe("Studio 54");
      expect(sanitizeCompanyName("23andMe")).toBe("23andMe");
      expect(sanitizeCompanyName("Level 3 Communications")).toBe("Level 3 Communications");
    });
  });

  it("normalizes Glassdoor star ratings out of company names during classification", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: null,
      role_title: null,
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Laser Land 5.0 ★",
          title: "Laser Tag Game Design Assistant / Playtester",
          location: "Mission Viejo, CA",
          salary: "$16 - $17/hr",
          postedAt: "1d",
          isAlreadyApplied: false,
        },
        {
          company: "Apple 4.2 ★",
          title: "Software Development Engineer",
          location: "Cupertino, CA",
          salary: "$129K - $195K",
          postedAt: "3d",
          isAlreadyApplied: false,
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Glassdoor Job alert: Software Engineer",
      emailBody: "Your job listings for October 11, 2026\nLaser Land 5.0 ★\nApple 4.2 ★",
    });

    expect(normalized.jobs[0].company).toBe("Laser Land");
    expect(normalized.jobs[1].company).toBe("Apple");
  });

  it("prevents date headers and email alert metadata from bleeding into company names during de-biasing", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "JobLeads",
      role_title: "Operations Director",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "JobLeads",
          companyDomain: null,
          title: "Operations Director",
          location: "Dallas, TX",
          salary: null,
          salaryMax: null,
          postedAt: "Just now",
          description: "October 13Based on your saved search, here are roles.",
          applyUrl: "https://jobleads.com/apply/789",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 82,
          matchReason: "Match",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Job Recommendations from JobLeads",
      emailBody: `
        Operations Director
        October 13Based on your sa
        Dallas, TX
        [Apply Now](https://jobleads.com/apply/789)
      `,
      fromEmail: "alerts@jobleads.com",
    });

    // "October 13Based on your sa" must NOT be assigned as company name
    expect(normalized.jobs[0].company).not.toContain("October");
    expect(normalized.jobs[0].company).not.toContain("Based on");
    expect(normalized.jobs[0].company).toBe("JobLeads");
  });

  it("de-biases StudySmarter (Vaia) alerts and extracts company from parenthetical title", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "StudySmarter GmbH",
      role_title: "Junior Consultant (Siemens)",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "StudySmarter GmbH",
          companyDomain: null,
          title: "Junior Consultant (Siemens)",
          location: "Munich, Germany",
          salary: null,
          salaryMax: null,
          postedAt: "1d ago",
          description: "Support digital transformation consulting at Siemens.",
          applyUrl: "https://studysmarter.de/jobs/123",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 88,
          matchReason: "Match",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Neue Jobs für Dich auf StudySmarter",
      emailBody: "Junior Consultant (Siemens) in Munich.",
      fromEmail: "notifications@studysmarter.de",
      fromName: "StudySmarter Team",
    });

    expect(normalized.jobs[0].company).toBe("Siemens");
  });

  it("discards OCTOBER 13BASED ON YOUR SAVED SEARCH headers when assigned as company name", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "OCTOBER 13BASED ON YOUR SAVED SEARCHMOST",
      role_title: "Senior Cloud Engineer",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "OCTOBER 13BASED ON YOUR SAVED SEARCHMOST",
          companyDomain: null,
          title: "Senior Cloud Engineer",
          location: "Remote",
          salary: null,
          salaryMax: null,
          postedAt: "Today",
          description: "Lead cloud infrastructure.",
          applyUrl: "https://jobleads.com/job/456",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 80,
          matchReason: "Match",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "JobLeads Recommendations",
      emailBody: "Senior Cloud Engineer at IBM in Armonk, NY.",
      fromEmail: "alerts@jobleads.com",
    });

    expect(normalized.jobs[0].company).not.toContain("OCTOBER");
    expect(normalized.jobs[0].company).not.toContain("SAVED SEARCH");
    expect(normalized.jobs[0].company).toBe("IBM");
  });

  it("validates role titles and discards aggregator saved-search headers", () => {
    expect(isValidRoleTitle("Software Engineer")).toBe(true);
    expect(isValidRoleTitle("Senior Cloud Architect")).toBe(true);
    expect(isValidRoleTitle("OCTOBER 13BASED ON YOUR SAVED SEARCHMOST")).toBe(false);
    expect(isValidRoleTitle("October 13 Based on your saved search")).toBe(false);
    expect(isValidRoleTitle("Based on your saved search")).toBe(false);
    expect(isValidRoleTitle("Job alert: Senior Analyst")).toBe(false);

    expect(sanitizeRoleTitle("Job alert: Software Engineer")).toBe("Software Engineer");
    expect(sanitizeRoleTitle("October 13 - Staff Accountant")).toBe("Staff Accountant");
    expect(sanitizeRoleTitle("OCTOBER 13BASED ON YOUR SAVED SEARCHMOST")).toBe("Role");
  });

  it("discards OCTOBER 13BASED ON YOUR SAVED SEARCH when assigned as title and recovers real title from card", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "Enexus Global Inc.",
      role_title: "OCTOBER 13BASED ON YOUR SAVED SEARCHMOST",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Enexus Global Inc.",
          companyDomain: null,
          title: "OCTOBER 13BASED ON YOUR SAVED SEARCHMOST",
          location: "Sacramento, CA",
          salary: "$140k - $160k",
          salaryMax: 160000,
          postedAt: "1 day ago",
          description: "Develop scalable applications.",
          applyUrl: "https://www.jobleads.com/job/123",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 85,
          matchReason: "Match",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Job Recommendations from JobLeads",
      emailBody: `OCTOBER 13BASED ON YOUR SAVED SEARCHMOST RELEVANT JOBS FOR YOU\n\n[Full Stack Engineer](https://www.jobleads.com/job/123)\nEnexus Global Inc.\nSacramento, CA\n$140k - $160k\n[Apply now](https://www.jobleads.com/job/123)`,
      fromEmail: "alerts@jobleads.com",
    });

    expect(normalized.jobs[0].title).not.toContain("OCTOBER");
    expect(normalized.jobs[0].title).not.toContain("SAVED SEARCH");
    expect(normalized.jobs[0].title).toBe("Full Stack Engineer");
  });

  it("rejects broken relative and plain-text apply URLs", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "Acme Corp",
      role_title: "Technology Specialist",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Acme Corp",
          companyDomain: null,
          title: "Technology Specialist",
          location: "Longview, TX",
          salary: null,
          salaryMax: null,
          postedAt: "Just posted",
          description: "Role overview",
          applyUrl: "Confidential Technology Specialist Longview, TX Easy Apply Just posted",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 75,
          matchReason: "Match",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Jobs",
      emailBody: "Jobs text without valid url",
    });

    expect(normalized.jobs[0].applyUrl).toBeNull();
  });

  it("synthesizes clean overview fallback when description is a Job alert banner", () => {
    const raw = {
      is_job_related: true,
      email_category: "JOB_BOARD_DIGEST" as const,
      classificationMethod: "AI" as const,
      company_name: "Glassdoor",
      role_title: "Software Engineer",
      status: "LEAD" as const,
      action_required: false,
      action_summary: null,
      action_url: null,
      deadline_iso: null,
      jobs: [
        {
          company: "Glassdoor",
          companyDomain: null,
          title: "Software Engineer",
          location: "San Francisco, CA",
          salary: "$140K - $180K",
          salaryMax: 180000,
          postedAt: "Today",
          description: "Job alert: Software Engineer",
          applyUrl: "https://glassdoor.com/job/123",
          applicationType: "EXTERNAL_LINK" as const,
          recipientEmail: null,
          recipientName: null,
          isAlreadyApplied: false,
          matchScore: 85,
          matchReason: "Match",
        },
      ],
    };

    const normalized = normalizeClassification(raw, {
      subject: "Glassdoor Job Alert",
      emailBody: "Job alert: Software Engineer",
      fromEmail: "noreply@glassdoor.com",
    });

    expect(normalized.jobs[0].description).toBe(
      "Opportunity for Software Engineer at Glassdoor. Located in San Francisco, CA. Compensated at $140K-$180K."
    );
  });

  describe("Token Diet: Streamlined System Prompt & Deterministic Backfilling", () => {
    it("system prompt omits derived fields (salaryMax, applicationType, matchScore, matchReason) to save tokens", () => {
      const prompt = buildProfileAwareClassifierSystemPrompt({
        educationSummary: "BS Computer Science",
        skills: ["TypeScript", "React", "Node.js"],
        experienceSummary: "Senior Engineer at Acme",
        targetTitles: ["Senior Software Engineer"],
      });

      // Verifies derived fields are removed from the JSON schema in the prompt
      expect(prompt).not.toContain('"salaryMax"');
      expect(prompt).not.toContain('"applicationType"');
      expect(prompt).not.toContain('"matchScore"');
      expect(prompt).not.toContain('"matchReason"');
      expect(prompt).not.not.toContain("Match Score (0-100)");

      // Verifies essential core extraction fields remain
      expect(prompt).toContain('"company"');
      expect(prompt).toContain('"title"');
      expect(prompt).toContain('"location"');
      expect(prompt).toContain('"salary"');
      expect(prompt).toContain('"description"');
      expect(prompt).toContain('"applyUrl"');
      expect(prompt).toContain('"isAlreadyApplied"');
    });

    it("deterministically backfills salaryMax, applicationType, matchScore, and matchReason when omitted by the model", () => {
      const raw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: "Tech Corp",
        role_title: "Full Stack Engineer",
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Tech Corp",
            companyDomain: "techcorp.io",
            title: "Full Stack Engineer",
            location: "Remote",
            salary: "$140,000 - $180,000",
            // salaryMax, applicationType, matchScore, matchReason omitted by LLM
            postedAt: "Just posted",
            description: "Looking for an engineer experienced with TypeScript and React to build cloud services.",
            applyUrl: "https://techcorp.io/careers/123",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const normalized = normalizeClassification(raw, {
        subject: "New Engineering Roles",
        emailBody: "Here are roles matching your preferences.",
        candidateProfile: {
          educationSummary: "BS Computer Science",
          skills: ["TypeScript", "React", "Node.js"],
          experienceSummary: "Full Stack Engineer at Previous Co",
          targetTitles: ["Full Stack Engineer", "Software Engineer"],
        },
      });

      const job = normalized.jobs[0];
      // salaryMax derived deterministically
      expect(job.salaryMax).toBe(180000);
      expect(job.salary).toBe("$140K-$180K");

      // applicationType derived deterministically
      expect(job.applicationType).toBe("EXTERNAL_LINK");

      // matchScore and matchReason computed by evaluateOpportunityMatch
      expect(job.matchScore).toBeGreaterThanOrEqual(70);
      expect(job.matchReason).toBeDefined();
      expect(job.matchReason?.length).toBeGreaterThan(10);
    });

    it("falls back to heuristic match scoring when candidateProfile is null", () => {
      const raw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: "Acme Corp",
        role_title: "Nurse Practitioner",
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Acme Health",
            companyDomain: null,
            title: "Nurse Practitioner",
            location: "Denver, CO",
            salary: "$110k - $130k",
            postedAt: "Today",
            description: "Provide primary care in inpatient clinics.",
            applyUrl: "https://acmehealth.com/jobs/np",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const normalized = normalizeClassification(raw, {
        subject: "Healthcare Jobs",
        emailBody: "Jobs",
        candidateProfile: null,
      });

      const job = normalized.jobs[0];
      expect(job.salaryMax).toBe(130000);
      expect(job.matchScore).toBeGreaterThan(0);
      expect(job.matchReason).toBeDefined();
    });

    it("preserves direct logoUrl extracted from job link when present", () => {
      const raw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: "Figma",
        role_title: "Software Engineer",
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Figma",
            companyDomain: "figma.com",
            title: "Software Engineer - Growth and Monetization",
            location: "San Francisco, CA",
            salary: "$169K-$303K",
            logoUrl: "https://images.ctfassets.net/figma-logo.png",
            postedAt: "Today",
            description: "Build billing infrastructure.",
            applyUrl: "https://job-boards.greenhouse.io/figma/jobs/123",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const normalized = normalizeClassification(raw, {
        subject: "Figma Opportunity",
        emailBody: "Jobs at Figma",
        candidateProfile: null,
      });

      expect(normalized.jobs[0].logoUrl).toBe("https://images.ctfassets.net/figma-logo.png");
    });

    it("rejects standalone zip code as location and resolves City, ST from description", () => {
      const raw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: "Hewlett Packard Enterprise",
        role_title: "Hardware Engineer",
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Hewlett Packard Enterprise",
            companyDomain: "hpe.com",
            title: "Hardware Design Engineer",
            location: "95747",
            salary: "$140k",
            postedAt: "Today",
            description: "Join our networking hardware group in Roseville, CA to design high-speed digital boards.",
            applyUrl: "https://careers.hpe.com/job/123",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const normalized = normalizeClassification(raw, {
        subject: "HPE Opportunity",
        emailBody: "Jobs at HPE",
        candidateProfile: null,
      });

      expect(normalized.jobs[0].location).toBe("Roseville, CA");
    });
  });

  describe("Easy Apply & Channel Classification", () => {
    it("resolves Glassdoor URL without Easy Apply text to EXTERNAL_LINK instead of QUICK_APPLY", () => {
      expect(
        resolveApplicationType({
          applyUrl: "https://www.glassdoor.com/job-listing/staff-accountant-jl-123456.htm",
          recipientEmail: null,
        })
      ).toBe("EXTERNAL_LINK");

      const raw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: null,
        role_title: null,
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Northstar Logistics",
            companyDomain: "northstarlogistics.com",
            title: "Operations Coordinator",
            location: "Portland, OR",
            salary: "$65K - $75K",
            postedAt: "1d",
            description: "Manage regional freight dispatch and carrier scheduling.",
            applyUrl: "https://www.glassdoor.com/job-listing/operations-coordinator-jl-987654.htm",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const normalized = normalizeClassification(raw, {
        subject: "Glassdoor Job Alert",
        emailBody:
          "Operations Coordinator\nNorthstar Logistics - Portland, OR\n[Apply on employer site](https://www.glassdoor.com/job-listing/operations-coordinator-jl-987654.htm)",
        fromEmail: "noreply@glassdoor.com",
      });

      expect(normalized.jobs[0].isEasyApply).toBe(false);
      expect(normalized.jobs[0].applicationType).toBe("EXTERNAL_LINK");
    });

    it("resolves LinkedIn /comm/jobs/view and Indeed Easy Apply listings to QUICK_APPLY even after Easy Apply chrome is stripped", () => {
      const linkedInRaw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: null,
        role_title: null,
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Harbor Health",
            companyDomain: "harborhealth.org",
            title: "Clinical Data Analyst",
            location: "Seattle, WA",
            salary: "$95K - $115K",
            postedAt: "Today",
            description:
              "Easy Apply. Analyze patient outcomes and quality metrics across outpatient clinics.",
            applyUrl: "https://www.linkedin.com/comm/jobs/view/4012345678",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const linkedInNormalized = normalizeClassification(linkedInRaw, {
        subject: "LinkedIn Job Alert",
        emailBody:
          "Clinical Data Analyst\nHarbor Health · Seattle, WA\nEasy Apply\n[View job](https://www.linkedin.com/comm/jobs/view/4012345678)",
        fromEmail: "jobs-noreply@linkedin.com",
      });

      expect(linkedInNormalized.jobs[0].description).not.toMatch(/easy apply/i);
      expect(linkedInNormalized.jobs[0].isEasyApply).toBe(true);
      expect(linkedInNormalized.jobs[0].applicationType).toBe("QUICK_APPLY");

      const indeedRaw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: null,
        role_title: null,
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Summit Financial",
            companyDomain: "summitfinancial.com",
            title: "Portfolio Associate",
            location: "Denver, CO",
            salary: "$80K - $95K",
            postedAt: "2d",
            description: "Support client onboarding and portfolio reporting.",
            applyUrl: "https://www.indeed.com/viewjob?jk=abc123def456",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const indeedNormalized = normalizeClassification(indeedRaw, {
        subject: "Indeed Job Alert",
        emailBody:
          "Portfolio Associate\nSummit Financial - Denver, CO\nEasily apply\n[Apply now](https://www.indeed.com/viewjob?jk=abc123def456)",
        fromEmail: "alert@indeed.com",
      });

      expect(indeedNormalized.jobs[0].isEasyApply).toBe(true);
      expect(indeedNormalized.jobs[0].applicationType).toBe("QUICK_APPLY");
    });

    it("does not bleed QUICK_APPLY across sibling cards in a multi-job digest", () => {
      const raw = {
        is_job_related: true,
        email_category: "JOB_BOARD_DIGEST" as const,
        classificationMethod: "AI" as const,
        company_name: null,
        role_title: null,
        status: "LEAD" as const,
        action_required: false,
        action_summary: null,
        action_url: null,
        deadline_iso: null,
        jobs: [
          {
            company: "Alpha Studio",
            companyDomain: "alphastudio.com",
            title: "Brand Designer",
            location: "Austin, TX",
            salary: null,
            postedAt: "1d",
            description: "Lead visual identity systems for campaign launches.",
            applyUrl: "https://www.linkedin.com/comm/jobs/view/1111111111",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
          {
            company: "Beta Manufacturing",
            companyDomain: "betamfg.com",
            title: "Supply Chain Planner",
            location: "Columbus, OH",
            salary: null,
            postedAt: "2d",
            description: "Coordinate supplier schedules and inventory forecasting.",
            applyUrl: "https://www.linkedin.com/comm/jobs/view/2222222222",
            recipientEmail: null,
            recipientName: null,
            isAlreadyApplied: false,
          },
        ],
      };

      const digestEmailBody = `
Your Daily Job Digest

---

### Brand Designer
Alpha Studio - Austin, TX
Easy Apply
[Apply now](https://www.linkedin.com/comm/jobs/view/1111111111)

---

### Supply Chain Planner
Beta Manufacturing - Columbus, OH
[Apply on company website](https://www.linkedin.com/comm/jobs/view/2222222222)

---
[Unsubscribe](https://www.linkedin.com/comm/unsubscribe)
`;

      const normalized = normalizeClassification(raw, {
        subject: "2 new jobs for you",
        emailBody: digestEmailBody,
        fromEmail: "jobs-noreply@linkedin.com",
      });

      expect(normalized.jobs[0].isEasyApply).toBe(true);
      expect(normalized.jobs[0].applicationType).toBe("QUICK_APPLY");
      expect(normalized.jobs[1].isEasyApply).toBe(false);
      expect(normalized.jobs[1].applicationType).toBe("EXTERNAL_LINK");
    });

    it("coerces string booleans for isEasyApply and includes isEasyApply in the classifier prompt", () => {
      const coerced = coerceClassificationPayload({
        is_job_related: true,
        jobs: [
          { company: "Acme", title: "Analyst", isEasyApply: "true" },
          { company: "Beta", title: "Planner", isEasyApply: "false" },
        ],
      });

      const jobs = coerced.jobs as Array<Record<string, unknown>>;
      expect(jobs[0].isEasyApply).toBe(true);
      expect(jobs[1].isEasyApply).toBe(false);

      const prompt = buildProfileAwareClassifierSystemPrompt(null);
      expect(prompt).toContain('"isEasyApply": boolean');
    });

    it("extracts explicit isEasyApply flags from Glassdoor and Indeed HTML while leaving ambiguous pages undefined", () => {
      const sharedDescription =
        "<div class=\"JobDetails_jobDescription__test\">" +
        "<p>Lead cross-functional initiatives, analyze operational workflows, coordinate stakeholder reviews, and deliver measurable outcomes across teams.</p>" +
        "<ul><li>3+ years of relevant domain experience</li><li>Strong written and verbal communication</li></ul>" +
        "</div>Show more";

      const gdEasy = extractGlassdoorSemanticDom(
        `<div data-test="job-details-header"><h1>Operations Specialist</h1><h4>Acme Logistics</h4><div data-test="location">Chicago, IL</div><button data-test="easy-apply-button">Easy Apply</button></div>${sharedDescription}`,
        "https://www.glassdoor.com/job-listing/?jl=1234567890"
      );
      expect(gdEasy?.isEasyApply).toBe(true);

      const gdExternal = extractGlassdoorSemanticDom(
        `<div data-test="job-details-header"><h1>Operations Specialist</h1><h4>Acme Logistics</h4><div data-test="location">Chicago, IL</div><a href="https://acmelogistics.com/apply">Apply on employer site</a></div>${sharedDescription}`,
        "https://www.glassdoor.com/job-listing/?jl=1234567890"
      );
      expect(gdExternal?.isEasyApply).toBe(false);

      const gdAmbiguous = extractGlassdoorSemanticDom(
        `<div data-test="job-details-header"><h1>Operations Specialist</h1><h4>Acme Logistics</h4><div data-test="location">Chicago, IL</div></div>${sharedDescription}`,
        "https://www.glassdoor.com/job-listing/?jl=1234567890"
      );
      expect(gdAmbiguous?.isEasyApply).toBeUndefined();

      const indeedDesc =
        '<div id="jobDescriptionText"><p>Coordinate regional schedules, oversee vendor deliverables, and maintain accurate reporting documentation.</p></div>';

      const indEasy = extractIndeedSemanticDom(
        `<div id="jobsearch-ViewjobPaneWrapper"><h2 data-testid="vj-job-title">Program Coordinator</h2><div data-testid="inlineHeader-companyName">Harbor Health</div><button data-testid="indeedApplyButton">Apply now</button>${indeedDesc}</div>`,
        "https://www.indeed.com/viewjob?jk=123456"
      );
      expect(indEasy?.isEasyApply).toBe(true);

      const indExternal = extractIndeedSemanticDom(
        `<div id="jobsearch-ViewjobPaneWrapper"><h2 data-testid="vj-job-title">Program Coordinator</h2><div data-testid="inlineHeader-companyName">Harbor Health</div><a href="https://harborhealth.org/careers/1">Apply on company site</a>${indeedDesc}</div>`,
        "https://www.indeed.com/viewjob?jk=123456"
      );
      expect(indExternal?.isEasyApply).toBe(false);

      const indAmbiguous = extractIndeedSemanticDom(
        `<div id="jobsearch-ViewjobPaneWrapper"><h2 data-testid="vj-job-title">Program Coordinator</h2><div data-testid="inlineHeader-companyName">Harbor Health</div>${indeedDesc}</div>`,
        "https://www.indeed.com/viewjob?jk=123456"
      );
      expect(indAmbiguous?.isEasyApply).toBeUndefined();
    });
  });
});
