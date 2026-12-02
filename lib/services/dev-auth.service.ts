import crypto from "crypto";
import { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/core/prisma";
import { ensurePersistentProfile } from "@/lib/profile/persistent-profile";
import {
  isDevLoginConfigured,
  type DevLoginInput,
} from "@/lib/validations/dev-auth.schema";
import { DEFAULT_ACCOUNT_RULES } from "@/lib/validations/rules.schema";

export type DevLoginMode = "sandbox" | "live";

export type DevLoginResult =
  | { success: true; accountId: string; mode: DevLoginMode }
  | { success: false; error: string };

const SANDBOX_ACCOUNT_NAME = "Sandbox Dev User";

function constantTimeMatch(actual: string, expected: string): boolean {
  const actualHash = crypto.createHash("sha256").update(actual).digest();
  const expectedHash = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

/**
 * Seeds a small, career-agnostic set of sample opportunities and subscriptions
 * when the sandbox account is empty so every dashboard surface is testable.
 */
async function ensureSandboxSeedData(accountId: string): Promise<void> {
  const [existingJobs, existingSubs] = await Promise.all([
    prisma.jobOpportunity.count({ where: { accountId } }),
    prisma.subscription.count({ where: { accountId } }),
  ]);

  const now = Date.now();
  const hoursAgo = (hours: number) => new Date(now - hours * 60 * 60 * 1000);

  if (existingJobs === 0) {
    await prisma.jobOpportunity.createMany({
      data: [
        {
          accountId,
          company: "Northstar Logistics",
          companyDomain: "northstar.example",
          title: "Regional Operations Coordinator",
          location: "Chicago, IL (Hybrid)",
          salary: "$82,000 - $96,000/yr",
          salaryMax: 96000,
          postedAt: "1d ago",
          receivedAt: hoursAgo(4),
          description:
            "Coordinate multi-site fulfillment schedules, partner with warehouse leads to streamline vendor handoffs, and maintain weekly service-level dashboards across regional distribution hubs.",
          applyUrl: "https://northstar.example/careers/ops-coordinator",
          applicationType: "DIRECT_EMAIL",
          recipientEmail: "recruiting@northstar.example",
          recipientName: "Jordan Ellis",
          status: "REVIEW_READY",
          matchScore: 91,
          matchReason:
            "Strong alignment with cross-functional scheduling, vendor coordination, and operational reporting.",
          classificationMethod: "HYBRID",
        },
        {
          accountId,
          company: "Harborview Health",
          companyDomain: "harborview.example",
          title: "Clinical Research Associate",
          location: "Boston, MA",
          salary: "$95,000 - $112,000/yr",
          salaryMax: 112000,
          postedAt: "2d ago",
          receivedAt: hoursAgo(18),
          description:
            "Oversee protocol adherence across participating study sites, audit trial documentation for regulatory readiness, and collaborate with principal investigators on enrollment milestones.",
          applyUrl: "https://harborview.example/jobs/clinical-research-associate",
          applicationType: "EXTERNAL_LINK",
          status: "DISCOVERED",
          matchScore: 86,
          matchReason:
            "Matches documented experience with compliance audits, site coordination, and structured reporting.",
          classificationMethod: "AI",
        },
        {
          accountId,
          company: "Alder & Pine Studio",
          companyDomain: "alderpine.example",
          title: "Senior Brand Designer",
          location: "Remote (US)",
          salary: "$118,000 - $135,000/yr",
          salaryMax: 135000,
          postedAt: "3d ago",
          receivedAt: hoursAgo(30),
          description:
            "Lead visual identity systems across editorial campaigns, packaging, and digital touchpoints while mentoring junior designers and presenting creative direction to stakeholders.",
          applyUrl: "https://alderpine.example/careers/senior-brand-designer",
          applicationType: "QUICK_APPLY",
          status: "DISCOVERED",
          matchScore: 84,
          matchReason:
            "Well-aligned with brand systems leadership and cross-channel campaign delivery.",
          classificationMethod: "AI",
        },
        {
          accountId,
          company: "Summit Advisory Group",
          companyDomain: "summitadvisory.example",
          title: "Financial Planning Analyst",
          location: "Denver, CO (Hybrid)",
          salary: "$90,000 - $108,000/yr",
          salaryMax: 108000,
          postedAt: "5d ago",
          receivedAt: hoursAgo(72),
          description:
            "Build quarterly budget forecasts, evaluate variance drivers with department heads, and prepare executive briefing decks supporting annual strategic planning.",
          applyUrl: "https://summitadvisory.example/careers/fp-analyst",
          applicationType: "EXTERNAL_LINK",
          status: "APPLIED",
          appliedAt: hoursAgo(24),
          matchScore: 88,
          matchReason:
            "Direct fit for forecasting models, variance analysis, and executive reporting.",
          classificationMethod: "HYBRID",
        },
      ],
    });
  }

  if (existingSubs === 0) {
    await prisma.subscription.createMany({
      data: [
        {
          accountId,
          senderName: "Morning Industry Brief",
          senderEmail: "briefing@morningbrief.example",
          status: "ACTIVE",
          emailCount: 24,
          clutterScore: 78,
          lastReceivedAt: hoursAgo(6),
        },
        {
          accountId,
          senderName: "Civic Weekly Digest",
          senderEmail: "editor@civicweekly.example",
          status: "ACTIVE",
          emailCount: 9,
          clutterScore: 42,
          lastReceivedAt: hoursAgo(40),
        },
        {
          accountId,
          senderName: "Retail Deals Roundup",
          senderEmail: "promos@retaildeals.example",
          status: "ACTIVE",
          emailCount: 41,
          clutterScore: 93,
          lastReceivedAt: hoursAgo(2),
        },
      ],
    });
  }
}

/**
 * Ensures an isolated local sandbox Account exists with zero Gmail OAuth tokens.
 */
async function ensureSandboxAccount(email: string): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();
  const defaultRules = DEFAULT_ACCOUNT_RULES as unknown as Prisma.InputJsonValue;

  const account = await prisma.account.upsert({
    where: { email: normalizedEmail },
    update: {
      isActive: true,
      // Explicitly guarantee sandbox account never carries Gmail tokens.
      encryptedAccess: null,
      encryptedRefresh: null,
      tokenExpiry: null,
    },
    create: {
      email: normalizedEmail,
      name: SANDBOX_ACCOUNT_NAME,
      encryptedAccess: null,
      encryptedRefresh: null,
      tokenExpiry: null,
      isActive: true,
      settings: {
        create: {
          llmProvider: "OPENROUTER",
          rules: defaultRules,
        },
      },
    },
    select: { id: true },
  });

  await prisma.accountSettings.upsert({
    where: { accountId: account.id },
    update: {},
    create: {
      accountId: account.id,
      llmProvider: "OPENROUTER",
      rules: defaultRules,
    },
  });

  await ensurePersistentProfile({
    email: normalizedEmail,
    accountId: account.id,
    seedRules: DEFAULT_ACCOUNT_RULES,
  });

  await ensureSandboxSeedData(account.id);
  return account.id;
}

/**
 * Authenticates a development-only credential login.
 *
 * Supports two dev-only modes configured via `.env.local`:
 * 1. `DEV_LOGIN_EMAIL` + `DEV_LOGIN_PASSWORD` → isolated sandbox account with
 *    no Gmail tokens and seeded sample data.
 * 2. Optional `DEV_LIVE_LOGIN_EMAIL` + `DEV_LIVE_LOGIN_PASSWORD` → existing
 *    active Account row (intended for a dedicated test Gmail account).
 *
 * Always fails closed outside `NODE_ENV === "development"`.
 */
export async function authenticateDevLogin(
  input: DevLoginInput,
  env: NodeJS.ProcessEnv = process.env
): Promise<DevLoginResult> {
  if (!isDevLoginConfigured(env)) {
    return { success: false, error: "Development login is disabled." };
  }

  const submittedEmail = input.email.trim().toLowerCase();
  const sandboxEmail = env.DEV_LOGIN_EMAIL!.trim().toLowerCase();
  const sandboxPassword = env.DEV_LOGIN_PASSWORD!;

  if (
    constantTimeMatch(submittedEmail, sandboxEmail) &&
    constantTimeMatch(input.password, sandboxPassword)
  ) {
    const accountId = await ensureSandboxAccount(sandboxEmail);
    return { success: true, accountId, mode: "sandbox" };
  }

  const liveEmail = env.DEV_LIVE_LOGIN_EMAIL?.trim().toLowerCase();
  const livePassword = env.DEV_LIVE_LOGIN_PASSWORD;

  if (
    liveEmail &&
    livePassword &&
    livePassword.length > 0 &&
    constantTimeMatch(submittedEmail, liveEmail) &&
    constantTimeMatch(input.password, livePassword)
  ) {
    const existing = await prisma.account.findFirst({
      where: { email: liveEmail, isActive: true },
      select: { id: true },
    });
    if (!existing) {
      return {
        success: false,
        error: "Configured test account not found. Connect it once via Google OAuth first.",
      };
    }
    return { success: true, accountId: existing.id, mode: "live" };
  }

  return { success: false, error: "Invalid development credentials." };
}
