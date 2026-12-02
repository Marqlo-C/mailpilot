import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  account: {
    upsert: vi.fn(),
    findFirst: vi.fn(),
  },
  accountSettings: {
    upsert: vi.fn(),
  },
  jobOpportunity: {
    count: vi.fn(),
    createMany: vi.fn(),
  },
  subscription: {
    count: vi.fn(),
    createMany: vi.fn(),
  },
}));

const mockEnsurePersistentProfile = vi.hoisted(() => vi.fn());

vi.mock("@/lib/core/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/profile/persistent-profile", () => ({
  ensurePersistentProfile: mockEnsurePersistentProfile,
}));

import { authenticateDevLogin } from "../dev-auth.service";
import { isDevLoginConfigured } from "@/lib/validations/dev-auth.schema";

describe("dev-auth.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.account.upsert.mockResolvedValue({ id: "acc-sandbox-1" });
    mockPrisma.accountSettings.upsert.mockResolvedValue({ id: "set-1" });
    mockEnsurePersistentProfile.mockResolvedValue({ id: "prof-1" });
    mockPrisma.jobOpportunity.count.mockResolvedValue(0);
    mockPrisma.subscription.count.mockResolvedValue(0);
    mockPrisma.jobOpportunity.createMany.mockResolvedValue({ count: 4 });
    mockPrisma.subscription.createMany.mockResolvedValue({ count: 3 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stays disabled outside development even when env vars are set", () => {
    const prodEnv = {
      NODE_ENV: "production",
      DEV_LOGIN_EMAIL: "dev@mailpilot.local",
      DEV_LOGIN_PASSWORD: "local-password",
    } as unknown as NodeJS.ProcessEnv;

    expect(isDevLoginConfigured(prodEnv)).toBe(false);
  });

  it("rejects login outside development", async () => {
    const prodEnv = {
      NODE_ENV: "production",
      DEV_LOGIN_EMAIL: "dev@mailpilot.local",
      DEV_LOGIN_PASSWORD: "local-password",
    } as unknown as NodeJS.ProcessEnv;

    const result = await authenticateDevLogin(
      { email: "dev@mailpilot.local", password: "local-password" },
      prodEnv
    );

    expect(result).toEqual({
      success: false,
      error: "Development login is disabled.",
    });
    expect(mockPrisma.account.upsert).not.toHaveBeenCalled();
  });

  it("authenticates sandbox credentials, clears OAuth tokens, and seeds sample data", async () => {
    const devEnv = {
      NODE_ENV: "development",
      DEV_LOGIN_EMAIL: "dev@mailpilot.local",
      DEV_LOGIN_PASSWORD: "local-password",
    } as unknown as NodeJS.ProcessEnv;

    const result = await authenticateDevLogin(
      { email: "DEV@mailpilot.local", password: "local-password" },
      devEnv
    );

    expect(result).toEqual({
      success: true,
      accountId: "acc-sandbox-1",
      mode: "sandbox",
    });

    expect(mockPrisma.account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "dev@mailpilot.local" },
        update: expect.objectContaining({
          encryptedAccess: null,
          encryptedRefresh: null,
          tokenExpiry: null,
        }),
      })
    );
    expect(mockPrisma.jobOpportunity.createMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.subscription.createMany).toHaveBeenCalledTimes(1);
  });

  it("does not duplicate seed rows when sandbox data already exists", async () => {
    mockPrisma.jobOpportunity.count.mockResolvedValue(4);
    mockPrisma.subscription.count.mockResolvedValue(3);

    const devEnv = {
      NODE_ENV: "development",
      DEV_LOGIN_EMAIL: "dev@mailpilot.local",
      DEV_LOGIN_PASSWORD: "local-password",
    } as unknown as NodeJS.ProcessEnv;

    const result = await authenticateDevLogin(
      { email: "dev@mailpilot.local", password: "local-password" },
      devEnv
    );

    expect(result.success).toBe(true);
    expect(mockPrisma.jobOpportunity.createMany).not.toHaveBeenCalled();
    expect(mockPrisma.subscription.createMany).not.toHaveBeenCalled();
  });

  it("rejects invalid passwords", async () => {
    const devEnv = {
      NODE_ENV: "development",
      DEV_LOGIN_EMAIL: "dev@mailpilot.local",
      DEV_LOGIN_PASSWORD: "local-password",
    } as unknown as NodeJS.ProcessEnv;

    const result = await authenticateDevLogin(
      { email: "dev@mailpilot.local", password: "wrong-password" },
      devEnv
    );

    expect(result).toEqual({
      success: false,
      error: "Invalid development credentials.",
    });
  });

  it("supports optional live test-account credentials when configured", async () => {
    mockPrisma.account.findFirst.mockResolvedValue({ id: "acc-live-test-1" });

    const devEnv = {
      NODE_ENV: "development",
      DEV_LOGIN_EMAIL: "dev@mailpilot.local",
      DEV_LOGIN_PASSWORD: "local-password",
      DEV_LIVE_LOGIN_EMAIL: "sandbox.test@gmail.com",
      DEV_LIVE_LOGIN_PASSWORD: "live-test-password",
    } as unknown as NodeJS.ProcessEnv;

    const result = await authenticateDevLogin(
      { email: "sandbox.test@gmail.com", password: "live-test-password" },
      devEnv
    );

    expect(result).toEqual({
      success: true,
      accountId: "acc-live-test-1",
      mode: "live",
    });
    expect(mockPrisma.account.upsert).not.toHaveBeenCalled();
  });
});
