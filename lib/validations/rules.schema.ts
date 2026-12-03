import { z } from "zod";
import { CLOUD_LLM_PROVIDERS } from "@/lib/ai/provider.schema";
import { featureFlagsMapSchema } from "./feature-flags.schema";

export const DISMISSED_RETENTION_OPTIONS = [7, 14, 30] as const;

export const rulesResumePageBudgetSchema = z.union([
  z.literal("auto"),
  z.literal(1),
  z.literal(2),
  z.literal("1"),
  z.literal("2"),
]);

export const resumePreferencesSchema = z.object({
  /** When false, tailored resumes omit the professional summary by default. */
  includeSummary: z.boolean().default(true),
  /**
   * When true, outbound opportunity drafts/sends attach the tailored resume PDF
   * unless the reviewer toggles it off for that send.
   */
  attachPdfByDefault: z.boolean().default(true),
  /** Soft page target for resume layout (`auto` leaves budgeting to the tailor). */
  maxPages: rulesResumePageBudgetSchema.default("auto"),
  /** Canonical section order for resume layout. */
  sectionOrder: z
    .array(z.string())
    .default([
      "summary",
      "skills",
      "experience",
      "projects",
      "education",
      "certifications",
    ]),
  /** Sections omitted from the resume layout by default. */
  disabledSections: z.array(z.string()).default([]),
  /** Whether section order is determined manually or optimized for candidate career profile. */
  orderingMode: z.enum(["MANUAL", "AI_OPTIMAL"]).default("AI_OPTIMAL"),
  /** Whether content inclusion is determined manually or optimized by AI. */
  inclusionMode: z.enum(["MANUAL", "AI_OPTIMAL"]).default("AI_OPTIMAL"),
  /** Whether the tailor is permitted to synthesize realistic metrics when none exist in source. */
  inventMetrics: z.boolean().default(false),
});

export type ResumePreferences = z.infer<typeof resumePreferencesSchema>;

export const DEFAULT_RESUME_PREFERENCES: ResumePreferences = {
  includeSummary: true,
  attachPdfByDefault: true,
  maxPages: "auto",
  sectionOrder: [
    "summary",
    "skills",
    "experience",
    "projects",
    "education",
    "certifications",
  ],
  disabledSections: [],
  orderingMode: "AI_OPTIMAL",
  inclusionMode: "AI_OPTIMAL",
  inventMetrics: false,
};

/** @deprecated Heuristic classification modes are decommissioned. */
export const CLASSIFICATION_MODES = ["AI_ONLY"] as const;
export type ClassificationMode = (typeof CLASSIFICATION_MODES)[number];

export const EMBEDDING_PROVIDERS = [
  "disabled",
  "local_ollama",
  "openai",
  "gemini",
  "jina",
] as const;

export type EmbeddingProviderType = (typeof EMBEDDING_PROVIDERS)[number];

export const embeddingProviderSchema = z.enum(EMBEDDING_PROVIDERS);

export const SCORING_ENGINES = ["heuristic", "embedded", "hybrid"] as const;
export type ScoringEngine = (typeof SCORING_ENGINES)[number];
export const scoringEngineSchema = z.enum(SCORING_ENGINES);

export const accountRulesSchema = z.object({
  rejectionMode: z.enum(["LABEL_ONLY", "AUTO_TRASH"]).default("LABEL_ONLY"),
  rejectionLabelName: z.string().default("Job Search/Rejections"),
  rejectionLabelId: z.string().nullable().default(null),
  autoCleanAfterUnsub: z.enum(["NONE", "TRASH", "ARCHIVE"]).default("NONE"),
  applicationMode: z
    .enum(["MANUAL_REVIEW", "AUTO_SEND"])
    .default("MANUAL_REVIEW"),
  /**
   * @deprecated Heuristic fallback decommissioned. Pure 2-tier AI pipeline (Ollama -> Cloud BYOK).
   * Kept optional so legacy JSON blobs do not fail validation.
   */
  classificationMode: z.string().optional(),
  /**
   * @deprecated Threshold lives on PermanentSettings / UserProfile.
   * Stripped on parse; kept optional so legacy JSON blobs do not fail validation.
   */
  matchScoreThreshold: z.number().int().min(0).max(100).optional(),
  maxAutoSendsPerDay: z.number().min(1).max(20).default(5),
  /**
   * Max Gmail job-search hits per Sync Inbox run (not historical scan).
   * Cron still applies its own lower safety ceiling.
   */
  syncMaxMessages: z.number().int().min(1).max(100).default(50),
  /**
   * Max PENDING_AI backlog rows drained into each opportunity sync.
   */
  pendingAiDrainLimit: z.number().int().min(0).max(50).default(10),
  /** Days before DISMISSED History items are permanently purged. */
  dismissedRetentionDays: z.preprocess((value) => {
    if (value === 7 || value === 14 || value === 30) return value;
    return 30;
  }, z.union([z.literal(7), z.literal(14), z.literal(30)])),
  /** Role titles / patterns banned via "Less like this". */
  excludedTitles: z.array(z.string()).default([]),
  /**
   * AES-256-GCM encrypted secret required by the Ollama terminal bridge.
   */
  encryptedBridgeSecret: z.string().nullable().default(null),
  /**
   * AES-256-GCM encrypted ephemeral bearer token required by the local Ollama
   * authenticating reverse proxy tunnel (`scripts/ollama-bridge.mjs`).
   */
  encryptedTunnelToken: z.string().nullable().default(null),
  /**
   * Optional secret required by the Ollama terminal bridge when registering a
   * Cloudflare Quick Tunnel URL against this account (legacy fallback).
   */
  bridgeSecret: z
    .string()
    .nullish()
    .default(null)
    .transform((val) => {
      const trimmed = val?.trim() ?? "";
      return trimmed.length > 0 ? trimmed : null;
    }),
  /** Last known model tags returned from a successful Ollama /api/tags ping. */
  availableModels: z.array(z.string()).default([]),
  /** Optional Local Ollama base URL override stored in rules JSON */
  localOllamaUrl: z.string().nullable().optional(),
  /** Whether the last verify ping reached Ollama successfully. */
  bridgeConnected: z.boolean().default(false),
  /**
   * Max parallel Ollama generation slots to dispatch concurrently (1–4).
   * Defaults to 1 for VRAM safety; power users with 16–24GB+ GPUs can raise it.
   */
  ollamaConcurrency: z.number().int().min(1).max(4).default(1),
  /**
   * When true and llmProvider is LOCAL_OLLAMA, failed/unreachable local calls
   * may fall back to OpenRouter. Active by default for seamless 2-tier failover.
   */
  allowCloudFallback: z.boolean().default(true),
  /** Account-scoped customer BYOK cloud provider */
  cloudProvider: z.enum(CLOUD_LLM_PROVIDERS).default("OPENROUTER"),
  /** Custom cloud model override for customer's BYOK provider */
  cloudModel: z.string().nullable().default(null),
  /** Cloud provider that `cloudModel` was explicitly configured for */
  cloudModelProvider: z.enum(CLOUD_LLM_PROVIDERS).nullable().default(null),
  /** AES-256-GCM encrypted API key (never sent to client) */
  encryptedApiKey: z.string().nullable().default(null),
  /** Safe display mask (e.g. sk-...1234) for Settings UI */
  maskedApiKey: z.string().nullable().default(null),
  /** Selected embedding provider for semantic crossover and shadow evaluation. */
  embeddingProvider: embeddingProviderSchema.default("disabled"),
  /** Model name or tag to use for generating vector embeddings. */
  embeddingModel: z.string().default("nomic-embed-text"),
  /**
   * Master shadow mode toggle to run vector embedding evaluation concurrently in background.
   * @deprecated Use `featureFlags.shadow_evaluation` as Single Source of Truth instead. Maintained purely for backwards-compatible DB JSON hydration.
   */
  enableShadowEmbeddings: z.boolean().default(true),
  /** Minimum crossover match score (0-100) required to consider candidate skills transferable. */
  crossoverScoreThreshold: z.number().int().min(0).max(100).default(60),
  /**
   * Active scoring engine cutover switch:
   * - "heuristic": Legacy deterministic profile-matching engine (default resilient fallback).
   * - "embedded": Primary match scoring driven by vector semantic crossover.
   * - "hybrid": 50/50 blend of heuristic keyword alignment and semantic crossover.
   */
  scoringEngine: scoringEngineSchema.default("heuristic"),
  /** Master toggle for Bot Bypass & Web Scraping proxies (ScrapingAnt / HasData) */
  enableWebScrapingProxies: z.boolean().default(true),
  /** AES-256-GCM encrypted Jina API key for web scraping (deprecated; kept for backward compatibility) */
  encryptedJinaApiKey: z.string().nullable().default(null),
  /** Safe display mask (e.g. jina_...1234) for Settings UI (deprecated) */
  maskedJinaApiKey: z.string().nullable().default(null),
  /** AES-256-GCM encrypted ScrapingAnt API key for web scraping (never sent to client) */
  encryptedScrapingAntApiKey: z.string().nullable().default(null),
  /** Safe display mask (e.g. ant-...39aF) for Settings UI */
  maskedScrapingAntApiKey: z.string().nullable().default(null),
  /** Cached ScrapingAnt API subscription & usage overview */
  scrapingAntUsage: z
    .object({
      planName: z.string(),
      startDate: z.string(),
      endDate: z.string(),
      planTotalCredits: z.number(),
      remainedCredits: z.number(),
      concurrencyLimit: z.number().nullable().default(null),
      fetchedAt: z.string(),
    })
    .nullable()
    .default(null),
  /** AES-256-GCM encrypted HasData API key for Glassdoor/Indeed on-demand scraping (never sent to client) */
  encryptedHasDataApiKey: z.string().nullable().default(null),
  /** Safe display mask (e.g. hd-...1234) for Settings UI */
  maskedHasDataApiKey: z.string().nullable().default(null),
  /** Cached HasData API subscription & credit usage overview */
  hasDataUsage: z
    .object({
      planName: z.string().default("Active"),
      totalCredits: z.number(),
      availableCredits: z.number(),
      concurrentRequests: z.number().default(0),
      availableConcurrency: z.number().nullable().default(null),
      startDate: z.string().nullable().default(null),
      endDate: z.string().nullable().default(null),
      fetchedAt: z.string(),
    })
    .nullable()
    .default(null),
  /** Defaults for on-demand tailored resume generation. */
  resumePreferences: resumePreferencesSchema.default(DEFAULT_RESUME_PREFERENCES),
  /**
   * Master autonomous switch for outbound resume tailoring.
   * When true, automatically forces AI Dynamic Section Ordering, AI Adaptive Content
   * Selection, and Mode B Metric Synthesis across all tailored drafts, disabling
   * manual configuration overrides. When false, permits per-card manual customization.
   */
  enableAiTailoringDefaults: z.boolean().default(true),
  targetPageBudget: z.enum(["auto", "1", "2"]).default("auto"),
  sectionOrderingMode: z.enum(["AI_OPTIMAL", "MANUAL"]).default("AI_OPTIMAL"),
  contentInclusionMode: z.enum(["AI_OPTIMAL", "MANUAL"]).default("AI_OPTIMAL"),
  inventMetrics: z.boolean().default(false),
  canonicalSectionOrder: z
    .array(z.string())
    .default([
      "summary",
      "skills",
      "experience",
      "projects",
      "education",
      "certifications",
      "awards",
      "interests",
    ]),
  canonicalSectionVisibility: z
    .record(z.string(), z.boolean())
    .default({
      summary: true,
      skills: true,
      experience: true,
      projects: true,
      education: true,
      certifications: true,
      awards: true,
      interests: true,
    }),
  /**
   * Extensible Project Metadata (origins, bulletOrigins, companion variants)
   * Keyed by normalized project name.
   */
  projectMeta: z
    .record(
      z.string(),
      z.object({
        origin: z.string().optional(),
        bulletOrigins: z.record(z.string(), z.string()).optional(),
        variants: z.array(z.any()).optional(),
      })
    )
    .default({}),
  /** Total new opportunities created/added during the most recent sync pass. */
  lastSyncCreatedCount: z.number().int().nonnegative().nullable().optional(),
  /**
   * Account-scoped feature flag overrides.
   * Single Source of Truth managed via featureFlagsMapSchema.
   */
  featureFlags: featureFlagsMapSchema.default({}),
});

export const OLLAMA_CONCURRENCY_MIN = 1;
export const OLLAMA_CONCURRENCY_MAX = 4;
export const DEFAULT_OLLAMA_CONCURRENCY = 1;

/** SSOT validator for user-configured local Ollama concurrent request slots. */
export const ollamaConcurrencySchema = z
  .number()
  .int()
  .min(OLLAMA_CONCURRENCY_MIN)
  .max(OLLAMA_CONCURRENCY_MAX);

export type ScrapingAntUsage = z.infer<
  typeof accountRulesSchema
>["scrapingAntUsage"];

export type HasDataUsage = z.infer<
  typeof accountRulesSchema
>["hasDataUsage"];

export type AccountRules = Omit<
  z.infer<typeof accountRulesSchema>,
  "matchScoreThreshold"
>;

export const DEFAULT_ACCOUNT_RULES: AccountRules = (() => {
  const parsed = accountRulesSchema.parse({});
  const { matchScoreThreshold: _deprecated, ...rest } = parsed;
  return rest;
})();

/**
 * Parses and validates the Json `rules` field from AccountSettings.
 * Unknown or partial payloads are filled with schema defaults.
 * Legacy `matchScoreThreshold` is dropped — use PermanentSettings / UserProfile.
 */
export function parseAccountRules(rules: unknown): AccountRules {
  const parsed = accountRulesSchema.parse(rules ?? {});
  const { matchScoreThreshold: _deprecated, ...rest } = parsed;

  const raw =
    typeof rules === "object" && rules !== null
      ? (rules as Record<string, unknown>)
      : {};

  // If allowCloudFallback is not explicitly set in the raw payload,
  // but a key is already configured, default to true so existing configured keys stay active.
  if (
    raw.allowCloudFallback === undefined &&
    Boolean(rest.maskedApiKey || rest.encryptedApiKey)
  ) {
    return { ...rest, allowCloudFallback: true };
  }

  return rest;
}

/** Case-insensitive exact or substring match against excluded title patterns. */
export function titleMatchesExcluded(
  title: string,
  excludedTitles: string[] | null | undefined
): boolean {
  const t = title.toLowerCase().trim();
  if (!t || !excludedTitles?.length) return false;
  return excludedTitles.some((ex) => {
    const e = ex.toLowerCase().trim();
    return e.length > 0 && (t === e || t.includes(e));
  });
}
