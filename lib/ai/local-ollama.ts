/**
 * ============================================================================
 * LOCAL OLLAMA DOMAIN MODULE
 *
 * Encapsulates the 2-second health check pings, adaptive inference timeouts,
 * stream recovery, and JSON parsing for local Ollama instances.
 * ============================================================================
 */

import { logEngineExecutionTable, logOllamaParseFailure } from "@/lib/logging";
import {
  scheduleOllamaTask,
  type OllamaTaskPriority,
} from "./ollama-scheduler";

export const DEFAULT_OLLAMA_MODEL = "llama3.1:8b";

/**
 * Default context window for local Ollama inference.
 * Kept at 16,384 across classification, tailoring, and resume parsing so
 * token-dense emails (URL/HTML-heavy ~13k char payloads) never silently truncate
 * the system prompt and Ollama never reloads the model between tasks.
 */
export const DEFAULT_OLLAMA_NUM_CTX = 16384;

interface CircuitBreakerEntry {
  trippedAt: number;
  reason?: string;
  ttlMs?: number;
}

export const CIRCUIT_BREAKER_TTL_MS = 60_000;
export const DEV_CIRCUIT_BREAKER_TTL_MS = 5_000;
export const OLLAMA_HEALTH_CACHE_TTL_MS = 20_000;

/**
 * Returns the effective circuit breaker TTL.
 * Uses 5s in development mode to prevent long lockouts during iterative local testing.
 */
export function getCircuitBreakerTtlMs(): number {
  return process.env.NODE_ENV === "development"
    ? DEV_CIRCUIT_BREAKER_TTL_MS
    : CIRCUIT_BREAKER_TTL_MS;
}

const trippedCircuits = new Map<string, CircuitBreakerEntry>();
const healthyHosts = new Map<string, number>();

/**
 * Checks whether the circuit breaker is currently open for a given Ollama endpoint.
 */
export function isOllamaCircuitTripped(baseUrl: string): boolean {
  const key = normalizeOllamaBaseUrl(baseUrl);
  const entry = trippedCircuits.get(key);
  if (!entry) return false;
  const ttl = entry.ttlMs ?? getCircuitBreakerTtlMs();
  if (Date.now() - entry.trippedAt > ttl) {
    trippedCircuits.delete(key);
    return false;
  }
  return true;
}

/**
 * Trips the circuit breaker for a given Ollama endpoint.
 * In development mode, backoff defaults to 5 seconds instead of 60 seconds.
 */
export function tripOllamaCircuit(
  baseUrl: string,
  reason?: string,
  customTtlMs?: number
): void {
  const key = normalizeOllamaBaseUrl(baseUrl);
  healthyHosts.delete(key);
  trippedCircuits.set(key, {
    trippedAt: Date.now(),
    reason,
    ttlMs: customTtlMs ?? getCircuitBreakerTtlMs(),
  });
}

/**
 * Resets the circuit breaker for a given endpoint, or all endpoints if none is provided.
 */
export function resetOllamaCircuit(baseUrl?: string): void {
  if (baseUrl) {
    const key = normalizeOllamaBaseUrl(baseUrl);
    trippedCircuits.delete(key);
    healthyHosts.delete(key);
  } else {
    trippedCircuits.clear();
    healthyHosts.clear();
  }
}

/**
 * Thrown when LOCAL_OLLAMA returns empty or malformed JSON that fails parsing
 * after local retries, without connection/daemon downtime.
 */
export class OllamaInvalidJsonError extends Error {
  constructor(message: string = "Ollama returned empty or malformed JSON") {
    super(message);
    this.name = "OllamaInvalidJsonError";
  }
}

/**
 * Thrown when LOCAL_OLLAMA is selected but the instance cannot be reached
 * or fails health checks.
 */
export class OllamaUnreachableError extends Error {
  readonly url: string;

  constructor(url: string, detail?: string) {
    const suffix = detail?.trim() ? `: ${detail.trim()}` : "";
    super(`Local Ollama instance unreachable at ${url}${suffix}`);
    this.name = "OllamaUnreachableError";
    this.url = url;
  }
}

export type OllamaGenerationOptions = {
  num_ctx?: number;
  num_predict?: number;
  temperature?: number;
  repeat_penalty?: number;
  authToken?: string | null;
  /** Priority lane for the per-host scheduler (`"high"` for interactive UI, `"low"` for background sync). */
  priority?: OllamaTaskPriority;
  /** User-configured concurrent generation slot cap (1–4, default 1). */
  concurrency?: number | null;
  /** Optional short label (e.g. email subject) shown in engine log headers. */
  contextLabel?: string;
};

/**
 * Resolves the Ollama model for inference.
 * Dev runtime override takes precedence, then DB-configured model, then default.
 */
export function resolveOllamaModel(
  configured?: string | null,
  devOverride?: string | null
): string {
  const isDev = process.env.NODE_ENV === "development";
  const isTest = process.env.NODE_ENV === "test";
  const devTrimmed = devOverride?.trim();
  if ((isDev || isTest) && devTrimmed) {
    return devTrimmed;
  }

  const configuredTrimmed = configured?.trim();
  if (configuredTrimmed) {
    return configuredTrimmed;
  }

  const envModel = process.env.OLLAMA_MODEL?.trim();
  if (envModel) {
    return envModel;
  }

  return DEFAULT_OLLAMA_MODEL;
}

/**
 * Normalizes an Ollama URL so calls to /api/tags or /api/generate always
 * resolve against the Ollama root (not an OpenAI-compat base path).
 */
export function normalizeOllamaBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "http://localhost:11434";
  }

  // Strip trailing slashes and common OpenAI path suffixes
  const stripped = trimmed
    .replace(/\/+$/, "")
    .replace(/\/v1(?:\/chat(?:\/completions)?)?$/, "");

  return stripped || "http://localhost:11434";
}

export function ollamaBaseUrlFromEnv(): string {
  return normalizeOllamaBaseUrl(
    process.env.OLLAMA_BASE_URL ?? "http://localhost:11434"
  );
}

export function resolveOllamaBaseUrl(configured?: string | null): string {
  if (configured?.trim()) {
    return normalizeOllamaBaseUrl(configured);
  }
  return ollamaBaseUrlFromEnv();
}

/**
 * Verifies that `targetUrl` strictly matches the account's registered `localOllamaUrl`
 * (preventing prefix-spoofed hostnames or arbitrary URL overrides from leaking `tunnelToken`).
 */
export function isSameRegisteredOllamaUrl(
  targetUrl?: string | null,
  registeredUrl?: string | null
): boolean {
  const targetTrimmed = targetUrl?.trim();
  const registeredTrimmed = registeredUrl?.trim();
  if (!targetTrimmed || !registeredTrimmed) {
    return false;
  }
  try {
    const a = new URL(normalizeOllamaBaseUrl(targetTrimmed));
    const b = new URL(normalizeOllamaBaseUrl(registeredTrimmed));
    return (
      a.protocol === b.protocol &&
      a.hostname.toLowerCase() === b.hostname.toLowerCase() &&
      a.port === b.port &&
      a.pathname.replace(/\/+$/, "") === b.pathname.replace(/\/+$/, "")
    );
  } catch {
    return false;
  }
}

/**
 * Pings /api/tags with a timeout and validates that the response
 * contains a valid Ollama models array.
 */
export async function probeOllamaTags(
  baseUrl: string,
  timeoutMs: number = 5000,
  opts?: {
    skipCircuitBreaker?: boolean;
    authToken?: string | null;
    useHealthCache?: boolean;
  }
): Promise<{ models: string[] }> {
  const base = normalizeOllamaBaseUrl(baseUrl);

  if (!opts?.skipCircuitBreaker && isOllamaCircuitTripped(base)) {
    throw new OllamaUnreachableError(
      base,
      "circuit breaker open (instance was recently detected offline)"
    );
  }

  if (opts?.useHealthCache) {
    const lastHealthyAt = healthyHosts.get(base);
    if (
      lastHealthyAt !== undefined &&
      Date.now() - lastHealthyAt < OLLAMA_HEALTH_CACHE_TTL_MS
    ) {
      return { models: [] };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const cleanAuthToken = opts?.authToken?.trim();

  let res: Response;
  try {
    res = await fetch(`${base}/api/tags`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "User-Agent": "MailPilot-OllamaProbe/1.0",
        ...(cleanAuthToken ? { Authorization: `Bearer ${cleanAuthToken}` } : {}),
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    tripOllamaCircuit(base, detail);
    throw new OllamaUnreachableError(base, detail);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const detail = `health check HTTP ${res.status}`;
    tripOllamaCircuit(base, detail);
    throw new OllamaUnreachableError(base, detail);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    const detail =
      "health check returned non-JSON (not a valid Ollama /api/tags response)";
    tripOllamaCircuit(base, detail);
    throw new OllamaUnreachableError(base, detail);
  }

  if (
    !data ||
    typeof data !== "object" ||
    !("models" in data) ||
    !Array.isArray((data as { models: unknown }).models)
  ) {
    const detail =
      "health check JSON missing models[] (not a valid Ollama daemon)";
    tripOllamaCircuit(base, detail);
    throw new OllamaUnreachableError(base, detail);
  }

  resetOllamaCircuit(base);
  healthyHosts.set(base, Date.now());

  const models = (data as { models: Array<{ name?: string }> }).models;
  const list = models
    .map((m) => (typeof m.name === "string" ? m.name : ""))
    .filter(Boolean);
  return { models: list };
}

/**
 * Probes /api/tags with retries for transient connection startup delays.
 */
export async function probeOllamaTagsWithRetry(
  baseUrl: string,
  opts?: {
    timeoutMs?: number;
    attempts?: number;
    gapMs?: number;
    authToken?: string | null;
  }
): Promise<{ models: string[] }> {
  resetOllamaCircuit(baseUrl);
  const timeoutMs = opts?.timeoutMs ?? 12_000;
  const attempts = opts?.attempts ?? 3;
  const gapMs = opts?.gapMs ?? 750;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await probeOllamaTags(baseUrl, timeoutMs, {
        skipCircuitBreaker: true,
        authToken: opts?.authToken,
      });
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, gapMs * attempt));
      }
    }
  }

  throw lastError instanceof OllamaUnreachableError
    ? lastError
    : new OllamaUnreachableError(baseUrl, String(lastError));
}

/** Adaptive idle / hard-cap timeouts from prompt payload size. */
export function computeOllamaTimeouts(payloadChars: number): {
  idleTimeoutMs: number;
  hardCapMs: number;
} {
  const idleTimeoutMs = Math.min(
    180_000,
    Math.max(45_000, 30_000 + Math.ceil(payloadChars / 40) * 800)
  );
  const hardCapMs = Math.min(
    600_000,
    Math.max(120_000, idleTimeoutMs * 2 + Math.ceil(payloadChars / 25) * 1000)
  );
  return { idleTimeoutMs, hardCapMs };
}

/**
 * Normalize local Ollama failures into a descriptive Error suitable to throw
 * or pass into the failover path.
 */
export function toLocalOllamaError(baseUrl: string, error: unknown): Error {
  if (error instanceof OllamaInvalidJsonError) {
    return error;
  }
  if (error instanceof OllamaUnreachableError) {
    tripOllamaCircuit(baseUrl, error.message);
    return error;
  }
  if (error instanceof Error) {
    const msg = error.message;
    if (
      /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|timeout|AbortError|aborted|hard.?cap|idle/i.test(
        msg
      ) ||
      error.name === "AbortError" ||
      error.name === "TimeoutError"
    ) {
      tripOllamaCircuit(baseUrl, msg);
      return new OllamaUnreachableError(baseUrl, msg);
    }
    return error;
  }
  return new Error(String(error));
}

/**
 * Generates structured JSON from local Ollama with a strict initial health check probe
 * and single retry on transient failures.
 */
export async function callOllamaJson(
  baseUrl: string,
  systemPrompt: string,
  userPrompt: string,
  model?: string | null,
  options?: OllamaGenerationOptions,
  devModelOverride?: string | null,
  authToken?: string | null
): Promise<Record<string, unknown> | null> {
  const resolvedModel = resolveOllamaModel(model, devModelOverride);
  const payloadChars = systemPrompt.length + userPrompt.length;
  const timeouts = computeOllamaTimeouts(payloadChars);
  const effectiveAuthToken = authToken ?? options?.authToken ?? null;

  // Strict probe: HTTP 200 alone is not enough — must look like Ollama /api/tags.
  // Reuse recent healthy probes (20s TTL) so parallel sync + embed bursts do not
  // false-trip the circuit breaker on redundant /api/tags pings.
  await probeOllamaTags(baseUrl, 5000, {
    authToken: effectiveAuthToken,
    useHealthCache: true,
  });

  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (attempt > 1) {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }

      // Attempt 1 uses Ollama's JSON grammar; retry omits `format: "json"` to
      // bypass llama.cpp's empty-grammar-stack bug and rely on parseJsonObject().
      const result = await scheduleOllamaTask(
        baseUrl,
        options?.priority ?? "high",
        options?.concurrency,
        () =>
          callOllamaGenerateOnce(
            baseUrl,
            resolvedModel,
            systemPrompt,
            userPrompt,
            timeouts,
            options,
            effectiveAuthToken,
            attempt === 1
          )
      );

      if (result) {
        return result;
      }
    } catch (error) {
      lastError = error;

      if (error instanceof OllamaUnreachableError) {
        tripOllamaCircuit(baseUrl, error.message);
        throw error;
      }
    }
  }

  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new OllamaInvalidJsonError("empty or invalid JSON after local retries");
}

async function callOllamaGenerateOnce(
  baseUrl: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  timeouts: { idleTimeoutMs: number; hardCapMs: number },
  options?: OllamaGenerationOptions,
  authToken?: string | null,
  useJsonFormat = true
): Promise<Record<string, unknown> | null> {
  const startTime = Date.now();
  const promptChars = systemPrompt.length + userPrompt.length;

  logEngineExecutionTable({
    engineType: "LOCAL_OLLAMA",
    provider: "LOCAL_OLLAMA",
    model,
    endpoint: baseUrl,
    contextLabel: options?.contextLabel,
    phase: "START",
    promptChars,
    idleTimeoutMs: timeouts.idleTimeoutMs,
    hardCapMs: timeouts.hardCapMs,
  });

  const controller = new AbortController();
  let idleTimer: NodeJS.Timeout | undefined;
  let abortedReason: "hard_cap" | "idle_timeout" | null = null;

  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      abortedReason = "idle_timeout";
      controller.abort();
    }, timeouts.idleTimeoutMs);
  };

  const hardCapTimer = setTimeout(() => {
    abortedReason = "hard_cap";
    controller.abort();
  }, timeouts.hardCapMs);

  resetIdleTimer();

  let chunkCount = 0;
  let accumulated = "";
  let doneReason: string | undefined;
  const cleanAuthToken = (authToken ?? options?.authToken)?.trim();

  try {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cleanAuthToken ? { Authorization: `Bearer ${cleanAuthToken}` } : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        ...(useJsonFormat ? { format: "json" } : {}),
        stream: true,
        options: {
          temperature:
            typeof options?.temperature === "number"
              ? options.temperature
              : 0.5,
          repeat_penalty:
            typeof options?.repeat_penalty === "number"
              ? options.repeat_penalty
              : 1.1,
          num_ctx: options?.num_ctx ?? DEFAULT_OLLAMA_NUM_CTX,
          num_predict: options?.num_predict ?? 4096,
        },
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Ollama HTTP ${response.status}: ${detail.slice(0, 200)}`);
    }

    if (!response.body) {
      throw new Error("Ollama response missing body stream");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let lineBuffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      chunkCount++;
      resetIdleTimer();

      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split("\n");
      // Keep any trailing fragment (which might be an incomplete JSON line) in lineBuffer
      lineBuffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as {
            message?: { content?: string };
            response?: string;
            done?: boolean;
            done_reason?: string;
          };
          const piece = parsed.message?.content ?? parsed.response;
          if (piece) {
            accumulated += piece;
          }
          if (parsed.done_reason) {
            doneReason = parsed.done_reason;
          }
        } catch {
          // Skip invalid stream chunks
        }
      }
    }

    // Flush any remaining characters in the stream
    lineBuffer += decoder.decode();
    if (lineBuffer.trim()) {
      try {
        const parsed = JSON.parse(lineBuffer.trim()) as {
          message?: { content?: string };
          response?: string;
          done?: boolean;
          done_reason?: string;
        };
        const piece = parsed.message?.content ?? parsed.response;
        if (piece) {
          accumulated += piece;
        }
        if (parsed.done_reason) {
          doneReason = parsed.done_reason;
        }
      } catch {
        // Skip
      }
    }

    const durationMs = Date.now() - startTime;
    healthyHosts.set(normalizeOllamaBaseUrl(baseUrl), Date.now());
    logEngineExecutionTable({
      engineType: "LOCAL_OLLAMA",
      provider: "LOCAL_OLLAMA",
      model,
      endpoint: baseUrl,
      contextLabel: options?.contextLabel,
      phase: "COMPLETE",
      promptChars,
      outputChars: accumulated.length,
      durationMs,
      chunks: chunkCount,
    });

    const parsedObject = parseJsonObject(accumulated);
    if (
      !parsedObject &&
      (process.env.NODE_ENV === "development" || process.env.DEBUG_VERBOSE)
    ) {
      logOllamaParseFailure({
        useJsonFormat,
        doneReason,
        rawOutput: accumulated,
      });
    }

    return parsedObject;
  } catch (error) {
    const durationMs = Date.now() - startTime;
    let errorDetail = error instanceof Error ? error.message : String(error);
    if (abortedReason === "hard_cap") {
      errorDetail = `hard cap timeout exceeded (${timeouts.hardCapMs}ms)`;
    } else if (abortedReason === "idle_timeout") {
      errorDetail = `stream idle timeout exceeded (${timeouts.idleTimeoutMs}ms)`;
    }

    logEngineExecutionTable({
      engineType: "LOCAL_OLLAMA",
      provider: "LOCAL_OLLAMA",
      model,
      endpoint: baseUrl,
      contextLabel: options?.contextLabel,
      phase: "ERROR",
      promptChars,
      durationMs,
      chunks: chunkCount,
      errorDetail,
    });

    if (abortedReason === "hard_cap") {
      throw new Error(
        `Ollama generate aborted: hard cap timeout exceeded (${timeouts.hardCapMs}ms)`
      );
    }
    if (abortedReason === "idle_timeout") {
      throw new Error(
        `Ollama generate aborted: stream idle timeout exceeded (${timeouts.idleTimeoutMs}ms)`
      );
    }
    throw error;
  } finally {
    clearTimeout(hardCapTimer);
    if (idleTimer) clearTimeout(idleTimer);
  }
}

function isNonEmptyPlainObject(
  value: unknown
): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length > 0
  );
}

export function parseJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  try {
    const parsed: unknown = JSON.parse(unfenced);
    if (Array.isArray(parsed)) {
      return { reframedBullets: parsed, items: parsed };
    }
    if (isNonEmptyPlainObject(parsed)) {
      return parsed;
    }
    // Reject empty `{}` or primitive JSON values so callers retry instead of
    // treating a grammar-constrained empty object as a valid LLM payload.
    return null;
  } catch {
    // Attempt best-effort brace extraction if output is surrounded by extra text
    const firstBrace = unfenced.indexOf("{");
    const lastBrace = unfenced.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sliced = unfenced.slice(firstBrace, lastBrace + 1);
        const parsedSliced: unknown = JSON.parse(sliced);
        if (isNonEmptyPlainObject(parsedSliced)) {
          return parsedSliced;
        }
      } catch {
        // Fall through to repair attempts
      }
    }

    const firstBracket = unfenced.indexOf("[");
    const lastBracket = unfenced.lastIndexOf("]");
    if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
      try {
        const sliced = unfenced.slice(firstBracket, lastBracket + 1);
        const parsedSliced: unknown = JSON.parse(sliced);
        if (Array.isArray(parsedSliced)) {
          return { reframedBullets: parsedSliced, items: parsedSliced };
        }
      } catch {
        // Fall through to repair attempts
      }
    }

    // Attempt repair for unclosed braces/brackets on truncated streams
    if (firstBrace !== -1) {
      const candidate = unfenced.slice(firstBrace).trim().replace(/,\s*$/, "");
      const closingRepairs = [
        "}",
        "]}",
        "}]}",
        "\"}",
        "\"]}",
        "\"}]}",
        "}\n}",
        "]\n}",
        "\": null}]}",
        ": null}]}",
      ];
      for (const repair of closingRepairs) {
        try {
          const repaired = candidate + repair;
          const parsedRepaired: unknown = JSON.parse(repaired);
          if (isNonEmptyPlainObject(parsedRepaired)) {
            return parsedRepaired;
          }
        } catch {
          // Continue trying repairs
        }
      }
    }
  }

  return null;
}
