import { ZodError } from "zod";
import { logClassificationRejected } from "@/lib/logging";
import {
  buildClassifierUserPrompt,
  buildProfileAwareClassifierSystemPrompt,
  ensureCandidateProfileForScoring,
  type CandidateProfileSummary,
} from "./classifier";
import { shouldClassifyEmail } from "./prefilter";
import { cleanEmailPayload } from "./email-cleaner";
import { type AccountRules } from "@/lib/validations/rules.schema";
import { callLLMWithFallback, MissingLlmKeyError } from "./dispatcher";
import type { OllamaTaskPriority } from "./ollama-scheduler";
import { type LlmProvider } from "./provider.schema";
import {
  DEFAULT_OLLAMA_NUM_CTX,
  OllamaUnreachableError,
  OllamaInvalidJsonError,
} from "./local-ollama";
import { CloudLlmRateLimitError } from "./client";
import { resolveProviderScopedCloudModel } from "./vault";
import {
  extractedJobSchema,
  type ExtractedJob,
  jobClassificationSchema,
  type JobClassification,
} from "@/lib/validations/classification.schema";
import {
  isValidEmployerName,
  isValidRoleTitle,
  sanitizeRoleTitle,
  loadCandidateProfileSummary,
  coerceClassificationPayload,
  normalizeClassification,
} from "./classification-helpers";
import {
  extractMessageBody,
  extractMessageHtml,
} from "@/lib/gmail/message-parser";

export {
  extractedJobSchema,
  type ExtractedJob,
  jobClassificationSchema,
  type JobClassification,
  isValidEmployerName,
  isValidRoleTitle,
  sanitizeRoleTitle,
  loadCandidateProfileSummary,
  coerceClassificationPayload,
  normalizeClassification,
  extractMessageBody,
  extractMessageHtml,
};

export type ClassifyOptions = {
  subject: string;
  body: string;
  fromEmail?: string | null;
  fromName?: string | null;
  candidateProfile?: CandidateProfileSummary | null;
  llmProvider?: LlmProvider;
  localOllamaUrl?: string | null;
  ollamaModel?: string | null;
  devModelOverride?: string | null;
  /** Account rule: allow cloud when local Ollama fails. */
  allowCloudFallback?: boolean;
  accountId?: string | null;
  accountRules?: Partial<AccountRules> | null;
  cloudModel?: string | null;
  receivedAt?: Date | string | null;
  /** Scheduling priority for local Ollama (`"low"` for background sync, `"high"` for interactive). */
  priority?: OllamaTaskPriority;
  /** @deprecated Cloud inference targets explicitly configured model directly */
  openRouterModels?: string[];
};

export type ClassifyEmailOutcome =
  | { status: "ok"; classification: JobClassification }
  | { status: "prefiltered" }
  | { status: "transient_failure"; reason: string }
  | { status: "parse_failure"; reason: string };

function hasClassificationSignal(payload: Record<string, unknown>): boolean {
  return (
    payload.is_job_related !== undefined ||
    payload.email_category !== undefined ||
    Array.isArray(payload.jobs) ||
    (typeof payload.company_name === "string" &&
      payload.company_name.trim().length > 0) ||
    (typeof payload.role_title === "string" &&
      payload.role_title.trim().length > 0)
  );
}

/**
 * Strips HTML/tracking while preserving link destinations for applyUrl extraction.
 * Delegates to cleanEmailPayload for a single minification path.
 */
export function sanitizeEmailBody(raw: string): string {
  return cleanEmailPayload(raw);
}

/**
 * Classifies a job-related email and returns a structured outcome distinguishing
 * prefiltered mail, transient provider failures, and malformed AI output.
 */
export async function classifyJobEmailWithOutcome(
  options: ClassifyOptions
): Promise<ClassifyEmailOutcome> {
  if (
    !shouldClassifyEmail({
      subject: options.subject,
      body: options.body,
      fromEmail: options.fromEmail,
    })
  ) {
    return { status: "prefiltered" };
  }

  const sanitizedBody = sanitizeEmailBody(options.body).slice(0, 8000);
  const systemPrompt = buildProfileAwareClassifierSystemPrompt(
    ensureCandidateProfileForScoring(options.candidateProfile ?? null)
  );
  const userPrompt = buildClassifierUserPrompt({
    subject: options.subject,
    body: sanitizedBody,
    fromEmail: options.fromEmail,
  });

  const effectiveModel =
    options.cloudModel?.trim() ||
    resolveProviderScopedCloudModel(options.accountRules) ||
    null;

  let result: Record<string, unknown> | null = null;
  let capturedRoutingLines: string[] | undefined;
  let capturedSourceTier:
    | "TIER 1 (OLLAMA)"
    | "TIER 2 (CLOUD)"
    | undefined;

  try {
    result = await callLLMWithFallback({
      systemPrompt,
      userPrompt,
      llmProvider: options.llmProvider,
      localOllamaUrl: options.localOllamaUrl,
      ollamaModel: options.ollamaModel,
      devModelOverride: options.devModelOverride,
      allowCloudFallback: options.allowCloudFallback,
      accountId: options.accountId,
      accountRules: options.accountRules,
      cloudModel: effectiveModel,
      temperature: 0.1,
      ollamaOptions: {
        num_ctx: DEFAULT_OLLAMA_NUM_CTX,
        num_predict: 1536,
        repeat_penalty: 1.1,
      },
      priority: options.priority,
      contextLabel: options.subject,
    });
    if (result && typeof result === "object") {
      capturedRoutingLines = (result as Record<string, unknown>)
        ._routingLines as string[] | undefined;
      capturedSourceTier = (result as Record<string, unknown>)._sourceTier as
        | "TIER 1 (OLLAMA)"
        | "TIER 2 (CLOUD)"
        | undefined;
    }
  } catch (error) {
    if (error instanceof CloudLlmRateLimitError) {
      if (process.env.DEBUG_VERBOSE) {
        console.warn(
          `[classify] Rate limit encountered on cloud provider: ${error.message}`
        );
      }
      return {
        status: "transient_failure",
        reason: error.message || "Cloud LLM rate limited",
      };
    }
    if (error instanceof OllamaInvalidJsonError) {
      if (process.env.DEBUG_VERBOSE) {
        console.debug(
          `[classify] Ollama returned invalid JSON: ${error.message}`
        );
      }
      return {
        status: "parse_failure",
        reason: error.message || "Ollama returned invalid JSON",
      };
    }
    if (error instanceof OllamaUnreachableError) {
      if (process.env.DEBUG_VERBOSE) {
        console.debug(
          `[classify] Ollama unreachable at ${error.url} (${error.message})`
        );
      }
      return {
        status: "transient_failure",
        reason: error.message || "Ollama unreachable",
      };
    }
    if (error instanceof MissingLlmKeyError) {
      if (process.env.DEBUG_VERBOSE) {
        console.debug(
          `[classify] No cloud API key configured for ${error.provider}`
        );
      }
      return {
        status: "transient_failure",
        reason: `No cloud API key configured for ${error.provider}`,
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    if (process.env.DEBUG_VERBOSE === "1") {
      console.warn(`[classify] AI pass failed: ${msg}`);
    }
    return { status: "transient_failure", reason: msg };
  }

  if (!result) {
    return { status: "transient_failure", reason: "LLM returned empty response" };
  }

  try {
    const normalizedPayload = coerceClassificationPayload(result);
    if (!hasClassificationSignal(normalizedPayload)) {
      const reason =
        "Model returned a JSON object without any classification fields";
      logClassificationRejected({ fallbackReason: reason });
      return { status: "parse_failure", reason };
    }
    const parsed = jobClassificationSchema.parse(normalizedPayload);
    const classification = normalizeClassification(parsed, {
      subject: options.subject,
      fromEmail: options.fromEmail,
      fromName: options.fromName,
      emailBody: sanitizedBody,
      candidateProfile: options.candidateProfile,
      routingLines: capturedRoutingLines,
      sourceTier: capturedSourceTier,
      receivedAt: options.receivedAt,
    });
    return { status: "ok", classification };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (error instanceof ZodError && error.issues.length > 0) {
      const firstIssue = error.issues[0];
      const field = firstIssue.path.map(String).join(".") || undefined;
      let invalidValue: unknown;
      if (field && result && typeof result === "object") {
        let cursor: unknown = result;
        for (const key of firstIssue.path) {
          if (cursor && typeof cursor === "object" && String(key) in cursor) {
            cursor = (cursor as Record<string, unknown>)[String(key)];
          } else {
            cursor = undefined;
            break;
          }
        }
        invalidValue = cursor;
      }
      logClassificationRejected({
        field,
        invalidValue,
        fallbackReason: firstIssue.message,
      });
    } else {
      logClassificationRejected({ fallbackReason: reason });
    }
    if (process.env.DEBUG_VERBOSE === "1") {
      console.warn(
        "Failed to parse job classification JSON",
        reason,
        JSON.stringify(result).slice(0, 300)
      );
    }
    return { status: "parse_failure", reason };
  }
}

/**
 * Classifies a job-related email with optional profile-aware match scoring.
 */
export async function classifyJobEmail(
  options: ClassifyOptions
): Promise<JobClassification | null> {
  const outcome = await classifyJobEmailWithOutcome(options);
  return outcome.status === "ok" ? outcome.classification : null;
}

/** Spec alias used by historical scan. */
export const classifyEmail = classifyJobEmail;
