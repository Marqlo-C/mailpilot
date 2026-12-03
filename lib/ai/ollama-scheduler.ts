import {
  DEFAULT_OLLAMA_CONCURRENCY,
  OLLAMA_CONCURRENCY_MAX,
  OLLAMA_CONCURRENCY_MIN,
} from "@/lib/validations/rules.schema";

export type OllamaTaskPriority = "high" | "low";

/** Duration after any high-priority task during which low-priority work leaves 1 lane open when concurrency >= 2. */
export const OLLAMA_INTERACTIVE_COOLDOWN_MS = 60_000;

/** Maximum consecutive high-priority dispatches while low-priority work is waiting before yielding 1 turn. */
export const OLLAMA_MAX_CONSECUTIVE_HIGH = 5;

type QueueWaiter = {
  priority: OllamaTaskPriority;
  grant: () => void;
};

type HostQueueState = {
  active: number;
  activeLow: number;
  concurrency: number;
  highQueue: QueueWaiter[];
  lowQueue: QueueWaiter[];
  interactiveUntil: number;
  cooldownTimer: ReturnType<typeof setTimeout> | null;
  consecutiveHighWhileLowWaiting: number;
};

const globalForOllamaScheduler = globalThis as unknown as {
  __mailpilotOllamaHostQueues?: Map<string, HostQueueState>;
};

const hostQueues: Map<string, HostQueueState> =
  globalForOllamaScheduler.__mailpilotOllamaHostQueues ??
  (globalForOllamaScheduler.__mailpilotOllamaHostQueues = new Map<
    string,
    HostQueueState
  >());

/**
 * Clamps a user-configured concurrency limit into the supported [1, 4] range.
 */
export function clampOllamaConcurrency(value?: number | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_OLLAMA_CONCURRENCY;
  }
  const rounded = Math.trunc(value);
  return Math.max(
    OLLAMA_CONCURRENCY_MIN,
    Math.min(OLLAMA_CONCURRENCY_MAX, rounded)
  );
}

function normalizeHostKey(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "").toLowerCase() || "http://localhost:11434";
}

function getOrCreateHostState(
  hostKey: string,
  concurrency: number
): HostQueueState {
  let state = hostQueues.get(hostKey);
  if (!state) {
    state = {
      active: 0,
      activeLow: 0,
      concurrency,
      highQueue: [],
      lowQueue: [],
      interactiveUntil: 0,
      cooldownTimer: null,
      consecutiveHighWhileLowWaiting: 0,
    };
    hostQueues.set(hostKey, state);
  } else {
    state.concurrency = concurrency;
  }
  return state;
}

function clearCooldownTimer(state: HostQueueState): void {
  if (state.cooldownTimer !== null) {
    clearTimeout(state.cooldownTimer);
    state.cooldownTimer = null;
  }
}

function scheduleCooldownDrain(hostKey: string, state: HostQueueState): void {
  clearCooldownTimer(state);
  const remainingMs = state.interactiveUntil - Date.now();
  if (remainingMs <= 0) return;

  state.cooldownTimer = setTimeout(() => {
    state.cooldownTimer = null;
    drainHostQueue(hostKey, state);
  }, remainingMs);

  // Never keep a Node process alive solely for an idle cooldown timer.
  if (typeof state.cooldownTimer === "object" && "unref" in state.cooldownTimer) {
    state.cooldownTimer.unref();
  }
}

function drainHostQueue(hostKey: string, state: HostQueueState): void {
  while (state.active < state.concurrency) {
    const hasHigh = state.highQueue.length > 0;
    const hasLow = state.lowQueue.length > 0;
    if (!hasHigh && !hasLow) break;

    const now = Date.now();
    const inInteractiveWindow = now < state.interactiveUntil;
    const lowCap =
      inInteractiveWindow && state.concurrency >= 2
        ? state.concurrency - 1
        : state.concurrency;

    const shouldYieldToLow =
      hasHigh &&
      hasLow &&
      state.consecutiveHighWhileLowWaiting >= OLLAMA_MAX_CONSECUTIVE_HIGH &&
      state.activeLow < lowCap;

    if (hasHigh && !shouldYieldToLow) {
      const next = state.highQueue.shift()!;
      state.active += 1;
      state.interactiveUntil = Math.max(
        state.interactiveUntil,
        now + OLLAMA_INTERACTIVE_COOLDOWN_MS
      );
      if (hasLow) {
        state.consecutiveHighWhileLowWaiting += 1;
      } else {
        state.consecutiveHighWhileLowWaiting = 0;
      }
      next.grant();
      continue;
    }

    if (hasLow) {
      if (state.activeLow < lowCap) {
        const next = state.lowQueue.shift()!;
        state.active += 1;
        state.activeLow += 1;
        state.consecutiveHighWhileLowWaiting = 0;
        next.grant();
        continue;
      }
      // Low work is parked only because the interactive cooldown window is active.
      scheduleCooldownDrain(hostKey, state);
    }

    break;
  }

  // Clean up idle host entries once all queues, active slots, and cooldowns clear.
  if (
    state.active === 0 &&
    state.highQueue.length === 0 &&
    state.lowQueue.length === 0 &&
    Date.now() >= state.interactiveUntil
  ) {
    clearCooldownTimer(state);
    hostQueues.delete(hostKey);
  }
}

/**
 * Schedules an Ollama generation call through the per-host two-queue priority
 * scheduler (work-conserving with a 60s interactive cooldown window).
 *
 * - `high` (interactive drafts, refines, tailoring, resume upload) can use up to
 *   all `concurrency` slots in FIFO order and jumps ahead of queued `low` work.
 * - `low` (background sync / queue drain) uses all `concurrency` slots when idle,
 *   and throttles to `concurrency - 1` for 60s after any `high` task so follow-up
 *   interactive clicks start immediately when `concurrency >= 2`.
 *
 * @param baseUrl - Normalized or raw Ollama host base URL.
 * @param priority - Task priority lane (`"high"` or `"low"`).
 * @param concurrency - User-configured max concurrent Ollama slots (1–4).
 * @param task - Async function executing the Ollama request.
 */
export async function scheduleOllamaTask<T>(
  baseUrl: string,
  priority: OllamaTaskPriority,
  concurrency: number | null | undefined,
  task: () => Promise<T>
): Promise<T> {
  const hostKey = normalizeHostKey(baseUrl);
  const limit = clampOllamaConcurrency(concurrency);
  const state = getOrCreateHostState(hostKey, limit);

  if (priority === "high") {
    state.interactiveUntil = Math.max(
      state.interactiveUntil,
      Date.now() + OLLAMA_INTERACTIVE_COOLDOWN_MS
    );
  }

  await new Promise<void>((resolve) => {
    const waiter: QueueWaiter = { priority, grant: resolve };
    if (priority === "high") {
      state.highQueue.push(waiter);
    } else {
      state.lowQueue.push(waiter);
    }
    drainHostQueue(hostKey, state);
  });

  try {
    return await task();
  } finally {
    state.active = Math.max(0, state.active - 1);
    if (priority === "low") {
      state.activeLow = Math.max(0, state.activeLow - 1);
    } else {
      state.interactiveUntil = Math.max(
        state.interactiveUntil,
        Date.now() + OLLAMA_INTERACTIVE_COOLDOWN_MS
      );
    }
    drainHostQueue(hostKey, state);
  }
}

/**
 * Clears all scheduler queues and timers. Intended for hermetic unit tests.
 */
export function resetOllamaScheduler(): void {
  for (const state of hostQueues.values()) {
    clearCooldownTimer(state);
  }
  hostQueues.clear();
}
