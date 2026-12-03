import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOG_LINE_WIDTH,
  capLogLine,
  truncate,
  isAsciiTableLoggingEnabled,
  logEngineExecutionTable,
  logOllamaParseFailure,
  logClassificationRejected,
  logCompactSyncCard,
  logSyncSummaryBanner,
  logStory,
} from "../index";

describe("Compact 66-Col ASCII Terminal Telemetry", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  describe("truncate utility", () => {
    it("shortens strings exceeding length with ellipsis and removes zero-width characters", () => {
      expect(truncate("Short string", 20)).toBe("Short string");
      expect(truncate("Very long string that needs truncation", 15)).toBe("Very long st...");
      expect(truncate("clean\u200B string", 20)).toBe("clean string");
    });
  });

  describe("isAsciiTableLoggingEnabled", () => {
    it("respects LOG_ASCII_TABLES override", () => {
      process.env.LOG_ASCII_TABLES = "1";
      expect(isAsciiTableLoggingEnabled()).toBe(true);

      process.env.LOG_ASCII_TABLES = "0";
      expect(isAsciiTableLoggingEnabled()).toBe(false);
    });

    it("defaults to true in development and false in production", () => {
      delete process.env.LOG_ASCII_TABLES;

      (process.env as Record<string, string | undefined>).NODE_ENV = "development";
      expect(isAsciiTableLoggingEnabled()).toBe(true);

      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      expect(isAsciiTableLoggingEnabled()).toBe(false);
    });
  });

  describe("logEngineExecutionTable", () => {
    it("renders OLLAMA ENGINE start and complete cards in dev mode", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logEngineExecutionTable({
        engineType: "LOCAL_OLLAMA",
        provider: "LOCAL_OLLAMA",
        model: "llama3.1:8b",
        phase: "START",
        promptChars: 3200,
        idleTimeoutMs: 45000,
        hardCapMs: 120000,
      });

      expect(consoleSpy).toHaveBeenCalled();
      const startCalls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(startCalls.some((c) => typeof c === "string" && c.includes("OLLAMA ENGINE [llama3.1:8b]"))).toBe(true);
      expect(startCalls.some((c) => typeof c === "string" && c.includes("Payload : 3,200 chars"))).toBe(true);

      consoleSpy.mockClear();

      logEngineExecutionTable({
        engineType: "LOCAL_OLLAMA",
        provider: "LOCAL_OLLAMA",
        model: "llama3.1:8b",
        phase: "COMPLETE",
        promptChars: 3200,
        outputChars: 450,
        durationMs: 1850,
        chunks: 24,
      });

      const completeCalls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(completeCalls.some((c) => typeof c === "string" && c.includes("24 chunks"))).toBe(true);
    });

    it("renders CLOUD ENGINE cards for rate limits and errors", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logEngineExecutionTable({
        engineType: "CLOUD_BYOK",
        provider: "OPENROUTER",
        model: "meta-llama/llama-3.3-70b-instruct",
        phase: "RATE_LIMIT",
        promptChars: 2500,
        rotationNote: "HTTP 429 Rate Limit - Rotating to candidate model",
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => typeof c === "string" && c.includes("CLOUD ENGINE"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("HTTP 429 Rate Limit"))).toBe(true);

      consoleSpy.mockClear();

      logEngineExecutionTable({
        engineType: "CLOUD_BYOK",
        provider: "OPENROUTER",
        model: "openai/gpt-4o",
        phase: "ERROR",
        promptChars: 1200,
        errorDetail: "OPENROUTER HTTP 403: Key limit exceeded\nwith multi-line json details",
      });

      const errCalls = consoleSpy.mock.calls.map((c) => c[0]);
      const errRow = errCalls.find((c) => typeof c === "string" && c.startsWith("│ Error   :"));
      expect(errRow).toBeDefined();
      expect(errRow).not.toContain("\n");
      expect((errRow as string).length).toBe(100);
      expect(errRow).toContain("Key limit exceeded");
    });

    it("emits single-line JSON in production mode", () => {
      process.env.LOG_ASCII_TABLES = "0";
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

      logEngineExecutionTable({
        engineType: "CLOUD_BYOK",
        provider: "OPENAI",
        model: "gpt-4o-mini",
        phase: "COMPLETE",
        promptChars: 1500,
        outputChars: 300,
        durationMs: 820,
      });

      expect(infoSpy).toHaveBeenCalled();
      const logged = JSON.parse(infoSpy.mock.calls[0][0]);
      expect(logged.scope).toBe("EngineTelemetry");
      expect(logged.engine).toBe("CLOUD_BYOK");
      expect(logged.provider).toBe("OPENAI");
      expect(logged.durationMs).toBe(820);
    });
  });

  describe("logCompactSyncCard", () => {
    it("renders clean single-line SKIPPED for non-job emails in dev mode", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logCompactSyncCard({
        index: 2,
        total: 10,
        subject: "50% off pizza this Friday!",
        messageId: "msg-pizza123",
        isJob: false,
        routing: [],
        skipReason: "Non-Job / Marketing or Newsletter",
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => typeof c === "string" && c.includes("[SYNC 02/10] \"50% off pizza this Friday!\""))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("SKIPPED: Non-Job / Marketing or Newsletter"))).toBe(true);
    });

    it("renders compact 100-col card for job emails without rationale bloat", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logCompactSyncCard({
        index: 1,
        total: 10,
        subject: "Founding Engineer at Warp",
        messageId: "msg-warp12345",
        isJob: true,
        routing: [
          "Tier 1: LOCAL_OLLAMA -> SUCCESS [1.2s]",
        ],
        company: "Warp",
        role: "Founding Engineer",
        location: "San Francisco, CA",
        salary: "$180K - $220K",
        status: "LEAD",
        matchScore: 88,
        matchTier: "HIGH",
        matchSource: "AI",
        databaseAction: "Created new opportunity record",
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => typeof c === "string" && c.includes("[SYNC 01/10]"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("Company : Warp"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("Match Fit: 88% (HIGH) [AI]"))).toBe(true);
      // Verify strict 100-column boundaries for all box lines
      const boxLines = calls
        .map((c) => (typeof c === "string" ? c.trim() : ""))
        .filter(
          (c) =>
            c.startsWith("┌") ||
            c.startsWith("│") ||
            c.startsWith("├") ||
            c.startsWith("└")
        );
      expect(boxLines.length).toBe(9);
      for (const line of boxLines) {
        expect(line.length).toBe(100);
      }

      // Verify no paragraph text or rationale narrative was printed
      for (const call of calls) {
        if (typeof call === "string") {
          expect(call).not.toContain("Reason  :");
          expect(call).not.toContain("Candidate fit evaluated");
        }
      }
    });

    it("wraps long Saved actions into two lines with line 2 indented past Saved :", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logCompactSyncCard({
        index: 10,
        total: 10,
        subject: "KPG99 INC Python Developer: starting at $50/hour",
        messageId: "1a145c7a98765432",
        isJob: true,
        routing: ["Tier 1: LOCAL_OLLAMA"],
        company: "KPG99 INC",
        role: "Python Developer",
        location: "Los Angeles, CA",
        salary: "$50/Hr",
        status: "LEAD",
        matchScore: 51,
        matchTier: "MID",
        matchSource: "AI",
        databaseAction: "Digest Ingestion: Saved 6 opportunities (Lead: KPG99 INC Python Developer in Los Angeles, CA with match score 51%)",
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => typeof c === "string" && c.includes("Saved   : Digest Ingestion:"))).toBe(true);
      // Verify second line is indented with 10 spaces
      expect(calls.some((c) => typeof c === "string" && c.startsWith("│           ") && c.endsWith("│"))).toBe(true);

      const boxLines = calls
        .map((c) => (typeof c === "string" ? c.trim() : ""))
        .filter(
          (c) =>
            c.startsWith("┌") ||
            c.startsWith("│") ||
            c.startsWith("├") ||
            c.startsWith("└")
        );
      expect(boxLines.length).toBe(10);
      for (const line of boxLines) {
        expect(line.length).toBe(100);
      }
    });

    it("condenses Tier 2 cloud failover into a single clean line", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logCompactSyncCard({
        index: 2,
        total: 10,
        subject: "Staff Engineer at Stripe",
        messageId: "msg-stripe12345",
        isJob: true,
        routing: [
          "Tier 1: LOCAL_OLLAMA -> FAILED (ECONNREFUSED)",
          "Tier 2: CLOUD_BYOK   -> SUCCESS [1.1s]",
        ],
        company: "Stripe",
        role: "Staff Engineer",
        status: "LEAD",
        matchScore: 75,
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(
        calls.some(
          (c) =>
            typeof c === "string" &&
            c.includes("Tier 2: CLOUD_BYOK (Ollama failover)")
        )
      ).toBe(true);

      const boxLines = calls
        .map((c) => (typeof c === "string" ? c.trim() : ""))
        .filter(
          (c) =>
            c.startsWith("┌") ||
            c.startsWith("│") ||
            c.startsWith("├") ||
            c.startsWith("└")
        );
      expect(boxLines.length).toBe(9);
      for (const line of boxLines) {
        expect(line.length).toBe(100);
      }
    });

    it("renders clean Tier 1 LOCAL_OLLAMA routing line", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logCompactSyncCard({
        index: 3,
        total: 10,
        subject: "Senior Frontend Engineer at Vercel",
        messageId: "msg-vercel12345",
        isJob: true,
        routing: ["Tier 1: LOCAL_OLLAMA -> SUCCESS [0.8s]"],
        company: "Vercel",
        role: "Senior Frontend Engineer",
        status: "LEAD",
        matchScore: 82,
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(
        calls.some(
          (c) =>
            typeof c === "string" &&
            c.includes("Tier 1: LOCAL_OLLAMA")
        )
      ).toBe(true);
    });

    it("renders PARKED notice when email is parked as PENDING_AI", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logCompactSyncCard({
        index: 4,
        total: 10,
        subject: "Staff DevOps Engineer at Linear",
        messageId: "msg-linear12345",
        isJob: false,
        routing: [],
        skipReason: "PENDING_AI (Ollama offline, Cloud disabled)",
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(
        calls.some(
          (c) =>
            typeof c === "string" &&
            c.includes("└─ PARKED: PENDING_AI (Model Unavailable - Will retry next sync)")
        )
      ).toBe(true);
    });

    it("silences logStory debug logs unless DEBUG_VERBOSE is set", () => {
      delete process.env.DEBUG_VERBOSE;
      const debugFn = vi.fn();
      const mockLog = {
        isLevelEnabled: vi.fn().mockReturnValue(true),
        debug: debugFn,
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      } as any;

      logStory(mockLog, "Step 2/4 — Job search", { key: "val" }, "debug");
      expect(debugFn).not.toHaveBeenCalled();

      process.env.DEBUG_VERBOSE = "1";
      logStory(mockLog, "Step 2/4 — Job search", { key: "val" }, "debug");
      expect(debugFn).toHaveBeenCalledWith(expect.stringContaining("Step 2/4"));
    });

    it("emits single-line JSON in production mode", () => {
      process.env.LOG_ASCII_TABLES = "0";
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

      logCompactSyncCard({
        index: 1,
        total: 10,
        subject: "Founding Engineer at Warp",
        messageId: "msg-warp12345",
        isJob: true,
        routing: [],
        company: "Warp",
        role: "Founding Engineer",
        status: "LEAD",
        matchScore: 88,
        matchTier: "HIGH",
        databaseAction: "Created new opportunity record",
      });

      expect(infoSpy).toHaveBeenCalled();
      const logged = JSON.parse(infoSpy.mock.calls[0][0]);
      expect(logged.scope).toBe("Sync");
      expect(logged.company).toBe("Warp");
      expect(logged.score).toBe(88);
    });
  });

  describe("logSyncSummaryBanner", () => {
    it("renders formatted summary banner in dev mode with skippedCount", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logSyncSummaryBanner({
        total: 15,
        durationMs: 3500,
        ollamaCount: 5,
        cloudCount: 5,
        createdCount: 4,
        updatedCount: 3,
        skippedCount: 8,
        watermark: "2026-10-12T09:00:00.000Z",
      });

      expect(consoleSpy).toHaveBeenCalled();
      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => typeof c === "string" && c.includes("[SYNC COMPLETE] 15 Messages Processed in 3.5s"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("Opportunities: 7 Touched (4 Added, 3 Deduped)"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("Avg Pace : 0.5s / opportunity (0.2s / message)"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("Providers: 5 Ollama │ 5 Cloud BYOK"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("4 Created │ 3 Updated │ 8 Skipped"))).toBe(true);
      const bannerLines = calls
        .map((c) => (typeof c === "string" ? c.trim() : ""))
        .filter(
          (c) =>
            c.startsWith("┌") || c.startsWith("│") || c.startsWith("└")
        );
      expect(bannerLines.length).toBe(8);
      for (const line of bannerLines) {
        expect(line.length).toBe(100);
      }
    });

    it("renders formatted summary banner with parsedCount when link parsing occurred", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logSyncSummaryBanner({
        total: 10,
        durationMs: 56000,
        ollamaCount: 10,
        cloudCount: 0,
        createdCount: 15,
        updatedCount: 5,
        skippedCount: 2,
        parsedCount: 4,
        opportunitiesTouched: 20,
        watermark: "2026-11-08T04:45:00.000Z",
      });

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(calls.some((c) => typeof c === "string" && c.includes("Opportunities: 20 Touched (15 Added, 5 Deduped, 4 Parsed)"))).toBe(true);
      expect(calls.some((c) => typeof c === "string" && c.includes("Avg Pace : 2.8s / opportunity (5.6s / message)"))).toBe(true);
    });

    it("renders dedicated parser count in Providers line", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logSyncSummaryBanner({
        total: 20,
        durationMs: 40000,
        ollamaCount: 15,
        cloudCount: 1,
        parserCount: 4,
        createdCount: 8,
        updatedCount: 6,
        skippedCount: 15,
        watermark: "2026-12-03T03:36:27.431Z",
      });

      const calls = consoleSpy.mock.calls.map((c) => c[0]);
      expect(
        calls.some(
          (c) =>
            typeof c === "string" &&
            c.includes("Providers: 15 Ollama │ 1 Cloud BYOK │ 4 Dedicated Parsers")
        )
      ).toBe(true);
      const bannerLines = calls
        .map((c) => (typeof c === "string" ? c.trim() : ""))
        .filter(
          (c) =>
            c.startsWith("┌") || c.startsWith("│") || c.startsWith("└")
        );
      for (const line of bannerLines) {
        expect(line.length).toBe(100);
      }
    });

    it("emits single-line JSON in production mode", () => {
      process.env.LOG_ASCII_TABLES = "0";
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

      logSyncSummaryBanner({
        total: 15,
        durationMs: 3500,
        ollamaCount: 5,
        cloudCount: 5,
        createdCount: 4,
        updatedCount: 3,
        skippedCount: 8,
        watermark: "2026-10-12T09:00:00.000Z",
      });

      expect(infoSpy).toHaveBeenCalled();
      const logged = JSON.parse(infoSpy.mock.calls[0][0]);
      expect(logged.event).toBe("sync_summary");
      expect(logged.skippedCount).toBe(8);
    });

    it("auto-renders summary banner when final card completes in dev mode", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const originalVitest = process.env.VITEST;
      delete process.env.VITEST;

      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        logCompactSyncCard({
          index: 1,
          total: 2,
          subject: "Skip me",
          messageId: "msg-1",
          isJob: false,
          routing: ["Tier 1: LOCAL_OLLAMA"],
          skipReason: "Confirmed Non-Job / IRRELEVANT",
        });

        logCompactSyncCard({
          index: 2,
          total: 2,
          subject: "Lead job",
          messageId: "msg-2",
          isJob: true,
          routing: ["Tier 1: LOCAL_OLLAMA"],
          company: "Acme",
          role: "Engineer",
          status: "LEAD",
          databaseAction: "Digest Ingestion: 5 opportunities processed (5 Added, 0 Deduped)",
        });

        const calls = consoleSpy.mock.calls.map((c) => c[0]);
        expect(calls.some((c) => typeof c === "string" && c.includes("[SYNC 01/02]"))).toBe(true);
        expect(calls.some((c) => typeof c === "string" && c.includes("[SYNC 02/02]"))).toBe(true);
        expect(calls.some((c) => typeof c === "string" && c.includes("[SYNC COMPLETE] 2 Messages Processed in"))).toBe(true);
        expect(calls.some((c) => typeof c === "string" && c.includes("Opportunities: 5 Touched (5 Added, 0 Deduped)"))).toBe(true);
      } finally {
        process.env.VITEST = originalVitest;
      }
    });

    it("measures duration starting from syncStartedAt across cards", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const originalVitest = process.env.VITEST;
      delete process.env.VITEST;

      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        const syncStartedAt = Date.now() - 25000;
        logCompactSyncCard({
          index: 1,
          total: 1,
          subject: "Test job",
          messageId: "msg-1",
          isJob: true,
          routing: ["Tier 1: LOCAL_OLLAMA"],
          company: "Acme",
          role: "Engineer",
          status: "LEAD",
          databaseAction: "Created new opportunity record",
          syncStartedAt,
        });

        const calls = consoleSpy.mock.calls.map((c) => c[0]);
        const summaryCall = calls.find(
          (c) => typeof c === "string" && c.includes("[SYNC COMPLETE] 1 Messages Processed in")
        );
        expect(summaryCall).toBeDefined();
        const durationSec = parseFloat(summaryCall!.match(/Processed in ([\d.]+)s/)![1]);
        expect(durationSec).toBeGreaterThanOrEqual(25);
      } finally {
        process.env.VITEST = originalVitest;
      }
    });
  });

  describe("plain-English 100-column diagnostics", () => {
    it("caps lines to 100 chars while preserving tree indent and collapsing whitespace", () => {
      const longLine = `  └─ Sample: ${"abc\t\ndef ".repeat(30)}`;
      const capped = capLogLine(longLine);
      expect(capped.startsWith("  └─ Sample: ")).toBe(true);
      expect(capped.length).toBeLessThanOrEqual(LOG_LINE_WIDTH);
      expect(capped).not.toContain("\n");
      expect(capped).not.toContain("\t");
    });

    it("keeps engine header and 401 plain-English error strictly at 100 columns with contextLabel", () => {
      process.env.LOG_ASCII_TABLES = "1";
      const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      logEngineExecutionTable({
        engineType: "CLOUD_BYOK",
        provider: "OPENROUTER",
        model: "google/gemini-2.5-flash",
        contextLabel:
          "Very Long Email Subject That Would Overflow Without Careful Header Truncation In Parallel Sync",
        phase: "ERROR",
        promptChars: 12930,
        durationMs: 420,
        errorDetail: "OPENROUTER HTTP 401: User not found.",
      });

      const lines = consoleSpy.mock.calls
        .map((c) => String(c[0]).replace(/^\n/, ""))
        .filter(Boolean);
      expect(lines.length).toBe(3);
      for (const line of lines) {
        expect(line.length).toBe(LOG_LINE_WIDTH);
      }
      expect(lines[0]).toContain('· "Very Long Email Subject');
      expect(lines[1]).toContain(
        "OpenRouter rejected API key (HTTP 401: User not found)"
      );
    });

    it("formats Ollama parse failure and schema rejection in plain English under 100 columns", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      logOllamaParseFailure({
        useJsonFormat: true,
        doneReason: "length",
        rawOutput: `{"W-Dear-well-known,\t\n${"comparative ".repeat(40)}`,
      });
      logClassificationRejected({
        field: "email_category",
        invalidValue: "DIRECT_RECRUDESCOUNT",
      });

      const lines = warnSpy.mock.calls.map((c) => String(c[0]));
      expect(lines).toHaveLength(3);
      expect(lines[0]).toContain("hit output limit (garbled/truncated)");
      expect(lines[0]).toContain("retrying without strict JSON");
      expect(lines[1]).toMatch(/^  └─ Sample: /);
      expect(lines[2]).toBe(
        '  └─ AI output rejected: invalid email_category ("DIRECT_RECRUDESCOUNT")'
      );
      for (const line of lines) {
        expect(line.length).toBeLessThanOrEqual(LOG_LINE_WIDTH);
      }
    });
  });
});
