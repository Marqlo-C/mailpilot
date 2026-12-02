#!/usr/bin/env node

/**
 * Cross-platform Ollama ↔ MailPilot bridge via Cloudflare Quick Tunnel
 * protected by an authenticating local streaming reverse proxy.
 *
 * Usage:
 *   npm run ollama:bridge -- you@gmail.com <bridge-secret>
 *
 * Keep this process running while using the production dashboard with LOCAL_OLLAMA.
 * Ctrl+C tears down the tunnel and resets the account to OPENROUTER.
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { startTunnel } from "untun";

export const DEFAULT_PROD_API =
  "https://mailpilot-prod.vercel.app/api/settings/ollama-bridge";
export const DEFAULT_DEV_API =
  "http://localhost:3000/api/settings/ollama-bridge";
export const DEFAULT_LOCAL_OLLAMA = "http://127.0.0.1:11434";
const BRIDGE_CONFIG_PATH = path.join(os.homedir(), ".mailpilot-bridge.json");
const WAKE_CHECK_INTERVAL_MS = 5_000;
const WAKE_JUMP_THRESHOLD_MS = 15_000;
const TUNNEL_HEALTH_INTERVAL_MS = 45_000;

/**
 * Strict allowlist of safe read/inference Ollama endpoints exposed across the tunnel.
 * Administrative/destructive endpoints (/api/pull, /api/delete, /api/push, /api/create)
 * are blocked at the local proxy boundary.
 */
export const DEFAULT_ALLOWED_ROUTES = new Map([
  ["/api/tags", new Set(["GET"])],
  ["/api/version", new Set(["GET"])],
  ["/api/generate", new Set(["POST"])],
  ["/api/embeddings", new Set(["POST"])],
  ["/api/chat", new Set(["POST"])],
]);

const STRIPPED_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "x-mailpilot-bridge-token",
  "cookie",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
]);

/**
 * Extracts a candidate bearer/bridge token from incoming HTTP headers.
 */
export function extractBridgeTokenFromHeaders(headers = {}) {
  const authHeader = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization;

  if (typeof authHeader === "string") {
    const trimmed = authHeader.trim();
    const match = trimmed.match(/^Bearer\s+([^\s]+)$/i);
    if (!match || !match[1]) {
      return null;
    }
    return match[1];
  }

  const customHeader = Array.isArray(headers["x-mailpilot-bridge-token"])
    ? headers["x-mailpilot-bridge-token"][0]
    : headers["x-mailpilot-bridge-token"];

  if (typeof customHeader === "string") {
    const trimmed = customHeader.trim();
    if (trimmed.length > 0 && !/\s/.test(trimmed)) {
      return trimmed;
    }
    return null;
  }

  return null;
}

/**
 * Constant-time token verification using SHA-256 digests so token length
 * differences never leak timing information.
 */
export function verifyBridgeTokenConstantTime(candidateToken, expectedToken) {
  if (
    typeof candidateToken !== "string" ||
    candidateToken.length === 0 ||
    typeof expectedToken !== "string" ||
    expectedToken.length === 0
  ) {
    return false;
  }

  const candidateDigest = crypto
    .createHash("sha256")
    .update(Buffer.from(candidateToken, "utf8"))
    .digest();
  const expectedDigest = crypto
    .createHash("sha256")
    .update(Buffer.from(expectedToken, "utf8"))
    .digest();

  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

/**
 * Creates an authenticating HTTP streaming reverse proxy in front of local Ollama.
 */
export function createOllamaAuthProxy({
  targetUrl = DEFAULT_LOCAL_OLLAMA,
  authToken,
  allowedRoutes = DEFAULT_ALLOWED_ROUTES,
} = {}) {
  if (typeof authToken !== "string" || authToken.trim().length === 0) {
    throw new Error("createOllamaAuthProxy requires a non-empty authToken");
  }
  const cleanExpectedToken = authToken.trim();
  const target = new URL(targetUrl);

  return http.createServer((req, res) => {
    const candidateToken = extractBridgeTokenFromHeaders(req.headers);
    if (!verifyBridgeTokenConstantTime(candidateToken, cleanExpectedToken)) {
      res.writeHead(401, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "WWW-Authenticate": 'Bearer realm="mailpilot-ollama-bridge"',
      });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    const rawUrl = req.url ?? "/";
    if (
      rawUrl.includes("..") ||
      rawUrl.includes("\\") ||
      /%2e/i.test(rawUrl) ||
      /%2f/i.test(rawUrl) ||
      /%5c/i.test(rawUrl)
    ) {
      res.writeHead(403, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ error: "Forbidden path" }));
      return;
    }

    let parsedUrl;
    let decodedPathname;
    try {
      parsedUrl = new URL(rawUrl, "http://127.0.0.1");
      decodedPathname = decodeURIComponent(parsedUrl.pathname);
    } catch {
      res.writeHead(403, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ error: "Forbidden malformed URL" }));
      return;
    }

    const normalizedPath = path.posix
      .normalize(decodedPathname)
      .replace(/\/+$/, "") || "/";
    const method = (req.method ?? "GET").toUpperCase();
    const allowedMethods = allowedRoutes.get(normalizedPath);

    if (!allowedMethods || !allowedMethods.has(method)) {
      res.writeHead(403, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ error: "Forbidden endpoint" }));
      return;
    }

    const upstreamHeaders = {};
    for (const [key, value] of Object.entries(req.headers)) {
      const lowerKey = key.toLowerCase();
      if (STRIPPED_HEADERS.has(lowerKey) || value === undefined) {
        continue;
      }
      upstreamHeaders[key] = value;
    }
    upstreamHeaders.host = target.host;

    const proxyReq = http.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 80,
        method,
        path: normalizedPath,
        headers: upstreamHeaders,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );

    proxyReq.on("error", () => {
      if (!res.headersSent) {
        res.writeHead(502, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
      }
      if (!res.writableEnded) {
        res.end(
          JSON.stringify({
            error: "Bad Gateway: local Ollama instance unreachable",
          })
        );
      }
    });

    req.on("aborted", () => {
      proxyReq.destroy();
    });

    req.pipe(proxyReq);
  });
}

/**
 * Normalizes a user-entered dev server address (e.g. `192.168.1.50:3000`,
 * `http://192.168.1.50:3000`, or `my-mac.local:3000`) to its bridge API URL.
 */
export function normalizeDevBridgeApiUrl(rawInput) {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed) return DEFAULT_DEV_API;
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  const parsed = new URL(withScheme);
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  if (cleanPath.endsWith("/api/settings/ollama-bridge")) {
    return `${parsed.origin}${cleanPath}`;
  }
  return `${parsed.origin}/api/settings/ollama-bridge`;
}

/**
 * Picks the primary non-internal IPv4 address on this machine for LAN mode.
 */
export function detectLanIpv4() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      if (entry.address.startsWith("169.254.")) continue;
      candidates.push(entry.address);
    }
  }
  // Prefer common home/office LAN ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  return (
    candidates.find((ip) => ip.startsWith("192.168.")) ??
    candidates.find((ip) => ip.startsWith("10.")) ??
    candidates[0] ??
    null
  );
}

function readSavedBridgeConfig() {
  try {
    const raw = fs.readFileSync(BRIDGE_CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedBridgeConfig(config) {
  try {
    fs.writeFileSync(
      BRIDGE_CONFIG_PATH,
      `${JSON.stringify(config, null, 2)}\n`,
      "utf8"
    );
  } catch {
    // Non-fatal if home directory isn't writable
  }
}

function parseCliArgs(argv) {
  const positional = [];
  let flagMode = null;
  let flagDevUrl = null;
  let resetSaved = false;

  for (const arg of argv) {
    if (arg === "--website" || arg === "--prod") {
      flagMode = "website";
    } else if (arg === "--local") {
      flagMode = "local-same";
    } else if (arg === "--wifi" || arg === "--lan") {
      flagMode = "local-wifi";
    } else if (arg.startsWith("--wifi=") || arg.startsWith("--lan=")) {
      flagMode = "local-wifi";
      flagDevUrl = arg.slice(arg.indexOf("=") + 1).trim();
    } else if (arg === "--reconfigure" || arg === "--reset") {
      resetSaved = true;
    } else if (!arg.startsWith("--")) {
      positional.push(arg);
    }
  }

  return {
    email: positional[0] ?? "",
    secret: positional[1] ?? "",
    flagMode,
    flagDevUrl,
    resetSaved,
  };
}

function describeSetup(mode, apiUrl) {
  if (mode === "website") return "Internet (Mail Pilot website / remote dev)";
  if (mode === "local-same") return `Local app on this computer (${new URL(apiUrl).origin})`;
  return `Local app on Wi-Fi (${new URL(apiUrl).origin})`;
}

async function resolveConnectionMode({ flagMode, flagDevUrl, resetSaved }) {
  if (process.env.MAILPILOT_BRIDGE_API_URL?.trim()) {
    const apiUrl = process.env.MAILPILOT_BRIDGE_API_URL.trim();
    const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)\b/i.test(apiUrl);
    return {
      mode: flagMode ?? (isLocal ? "local-same" : "website"),
      apiUrl,
    };
  }

  if (flagMode === "website") {
    return { mode: "website", apiUrl: DEFAULT_PROD_API };
  }
  if (flagMode === "local-same") {
    return { mode: "local-same", apiUrl: DEFAULT_DEV_API };
  }
  if (flagMode === "local-wifi" && flagDevUrl) {
    return {
      mode: "local-wifi",
      apiUrl: normalizeDevBridgeApiUrl(flagDevUrl),
    };
  }

  if (!process.stdin.isTTY) {
    return { mode: "website", apiUrl: DEFAULT_PROD_API };
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const saved = resetSaved ? null : readSavedBridgeConfig();
    if (
      saved &&
      (saved.mode === "website" ||
        saved.mode === "local-same" ||
        saved.mode === "local-wifi") &&
      typeof saved.apiUrl === "string"
    ) {
      const answer = (
        await rl.question(
          `\nUse saved setup — ${describeSetup(saved.mode, saved.apiUrl)}? [Y/n]: `
        )
      )
        .trim()
        .toLowerCase();
      if (answer === "" || answer === "y" || answer === "yes") {
        return { mode: saved.mode, apiUrl: saved.apiUrl };
      }
    }

    console.log("\nHow are you running Mail Pilot?");
    console.log("  1) Over the internet — Mail Pilot website or remote dev  (default)");
    console.log("  2) Locally on this computer or Wi-Fi (developer)");
    const q1 = (await rl.question("Choose [1/2]: ")).trim();

    if (q1 !== "2") {
      const result = { mode: "website", apiUrl: DEFAULT_PROD_API };
      writeSavedBridgeConfig(result);
      return result;
    }

    console.log("\nWhere is your local Mail Pilot server running?");
    console.log("  1) On this computer (http://localhost:3000)  (default)");
    console.log("  2) On another computer on my Wi-Fi");
    const q2 = (await rl.question("Choose [1/2]: ")).trim();

    if (q2 !== "2") {
      const result = { mode: "local-same", apiUrl: DEFAULT_DEV_API };
      writeSavedBridgeConfig(result);
      return result;
    }

    console.log("\nEnter your dev server's Network address:");
    console.log(
      '  (Copy the "Network:" URL shown when you run `npm run dev`, e.g. http://192.168.1.50:3000,'
    );
    console.log("   or use your Mac's .local name like my-mac.local:3000)");
    const rawDevHost = await rl.question("> ");
    const apiUrl = normalizeDevBridgeApiUrl(rawDevHost);
    const result = { mode: "local-wifi", apiUrl };
    writeSavedBridgeConfig(result);
    return result;
  } finally {
    rl.close();
  }
}

async function detectLocalOllamaModels(localOllamaUrl) {
  const check = await fetch(`${localOllamaUrl}/api/tags`);
  if (!check.ok) throw new Error(`HTTP ${check.status}`);
  const payload = await check.json().catch(() => ({}));
  if (!Array.isArray(payload?.models)) return [];
  return payload.models
    .map((m) => (typeof m?.name === "string" ? m.name.trim() : ""))
    .filter(Boolean);
}

async function runBridgeCli() {
  const cli = parseCliArgs(process.argv.slice(2));
  const { email, secret } = cli;
  const LOCAL_OLLAMA =
    process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_LOCAL_OLLAMA;

  if (!email || !secret) {
    console.error("Missing email or bridge secret.");
    console.log(
      "Usage: npm run ollama:bridge -- <your-email@gmail.com> <bridge-secret>"
    );
    console.log(
      "Generate the secret in Settings → AI & Models → Automated Bridge."
    );
    process.exit(1);
  }

  const { mode, apiUrl } = await resolveConnectionMode(cli);

  // Non-interactive cloudflared install consent for CI / first run
  process.env.UNTUN_ACCEPT_CLOUDFLARE_NOTICE ??= "true";

  /** @type {string[]} */
  let detectedModels = [];
  try {
    detectedModels = await detectLocalOllamaModels(LOCAL_OLLAMA);
  } catch {
    console.error(`\nCannot connect to local Ollama at ${LOCAL_OLLAMA}`);
    console.error(
      "  Make sure Ollama is open or run 'ollama serve' in another terminal.\n"
    );
    process.exit(1);
  }

  console.log(`\nLocal Ollama detected (${detectedModels.length} model${detectedModels.length === 1 ? "" : "s"}).`);
  console.log("Ollama stays bound to localhost only; Mail Pilot connects via a temporary authenticated proxy.");

  const tunnelToken =
    process.env.OLLAMA_BRIDGE_TOKEN?.trim() ||
    crypto.randomBytes(32).toString("hex");

  /** @type {import("node:http").Server | undefined} */
  let proxyServer;
  /** @type {{ getURL: () => Promise<string>; close: () => Promise<void> } | undefined} */
  let tunnel;
  /** @type {NodeJS.Timeout | undefined} */
  let watchdogTimer;
  let isShuttingDown = false;
  let isReconnecting = false;
  let activePublicUrl = "";
  let proxyPort = 0;

  async function registerBridgeUrl(url, models) {
    const res = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        ollamaUrl: url,
        bridgeSecret: secret,
        tunnelToken,
        ...(models.length > 0 ? { models } : {}),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof data.error === "string" ? data.error : "Failed to link profile"
      );
    }
    return data;
  }

  async function openAndRegisterCloudflareTunnel() {
    if (tunnel) {
      try {
        await tunnel.close();
      } catch {
        // Ignore stale tunnel close errors
      }
      tunnel = undefined;
    }

    tunnel = await startTunnel({
      port: proxyPort,
      hostname: "127.0.0.1",
      acceptCloudflareNotice: true,
    });

    if (!tunnel) {
      throw new Error(
        "Tunnel failed to start (cloudflared binary missing or notice declined)"
      );
    }

    const tunnelUrl = await tunnel.getURL();
    if (!tunnelUrl || typeof tunnelUrl !== "string") {
      throw new Error("Tunnel started but no public URL was returned");
    }

    const normalizedUrl = tunnelUrl.replace(/\/+$/, "");
    const models = await detectLocalOllamaModels(LOCAL_OLLAMA).catch(
      () => detectedModels
    );
    await registerBridgeUrl(normalizedUrl, models);
    activePublicUrl = normalizedUrl;
    return normalizedUrl;
  }

  async function cleanup() {
    if (isShuttingDown) return;
    isShuttingDown = true;

    if (watchdogTimer) {
      clearInterval(watchdogTimer);
      watchdogTimer = undefined;
    }

    console.log("\nClosing bridge and reverting to localhost-only access...");
    try {
      await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          action: "disconnect",
          bridgeSecret: secret,
        }),
      });
    } catch {
      // Best-effort disconnect
    }

    if (tunnel) {
      try {
        await tunnel.close();
      } catch {
        // Tunnel may already be stopped by untun signal handlers
      }
    }

    if (proxyServer) {
      await new Promise((resolve) => proxyServer.close(() => resolve()));
    }

    console.log("Bridge disconnected. Port closed and Mail Pilot reset.\n");
    process.exit(0);
  }

  process.on("SIGINT", () => {
    void cleanup();
  });
  process.on("SIGTERM", () => {
    void cleanup();
  });
  process.on("SIGHUP", () => {
    void cleanup();
  });

  try {
    proxyServer = createOllamaAuthProxy({
      targetUrl: LOCAL_OLLAMA,
      authToken: tunnelToken,
    });

    const bindHost = mode === "local-wifi" ? "0.0.0.0" : "127.0.0.1";
    await new Promise((resolve, reject) => {
      proxyServer.once("error", reject);
      proxyServer.listen(0, bindHost, resolve);
    });

    const address = proxyServer.address();
    proxyPort = typeof address === "object" && address ? address.port : 0;
    if (!proxyPort) {
      throw new Error("Failed to bind local authenticating proxy port");
    }

    if (mode === "website") {
      console.log("Starting secure tunnel to Mail Pilot website...");
      const url = await openAndRegisterCloudflareTunnel();
      console.log("\n=======================================================");
      console.log("OLLAMA BRIDGE ACTIVE (Mail Pilot Website)");
      console.log(`Tunnel URL: ${url}`);
      console.log("Auto-reconnect enabled if this computer sleeps.");
      console.log("=======================================================\n");
    } else if (mode === "local-same") {
      const localUrl = `http://127.0.0.1:${proxyPort}`;
      await registerBridgeUrl(localUrl, detectedModels);
      activePublicUrl = localUrl;
      console.log("\n=======================================================");
      console.log("OLLAMA BRIDGE ACTIVE (Local Computer — No Internet)");
      console.log(`Local Proxy: ${localUrl}`);
      console.log("=======================================================\n");
    } else {
      const lanIp = detectLanIpv4();
      if (!lanIp) {
        throw new Error(
          "Could not detect a local Wi-Fi/LAN IPv4 address on this computer."
        );
      }
      const lanUrl = `http://${lanIp}:${proxyPort}`;
      await registerBridgeUrl(lanUrl, detectedModels);
      activePublicUrl = lanUrl;
      console.log("\n=======================================================");
      console.log("OLLAMA BRIDGE ACTIVE (Local Wi-Fi — No Internet)");
      console.log(`Wi-Fi Proxy: ${lanUrl}`);
      console.log(`Linked to:   ${new URL(apiUrl).origin}`);
      console.log("=======================================================\n");
    }

    console.log(`Linked to account: ${email}`);
    console.log("Keep this terminal window open while using Mail Pilot.");
    console.log("  Press Ctrl+C when finished to close the port and disconnect.\n");

    // Sleep/wake & tunnel health watchdog
    let lastTick = Date.now();
    let lastHealthCheck = Date.now();
    watchdogTimer = setInterval(() => {
      if (isShuttingDown || isReconnecting) return;
      const now = Date.now();
      const wokeFromSleep = now - lastTick > WAKE_JUMP_THRESHOLD_MS;
      lastTick = now;

      if (mode === "website") {
        const needsHealthProbe = now - lastHealthCheck >= TUNNEL_HEALTH_INTERVAL_MS;
        if (!wokeFromSleep && !needsHealthProbe) return;
        lastHealthCheck = now;

        void (async () => {
          if (!wokeFromSleep && activePublicUrl) {
            try {
              const probe = await fetch(`${activePublicUrl}/api/version`, {
                headers: { Authorization: `Bearer ${tunnelToken}` },
                signal: AbortSignal.timeout(8_000),
              });
              if (probe.ok) return;
            } catch {
              // Fall through to reconnect
            }
          }
          isReconnecting = true;
          console.log(
            wokeFromSleep
              ? "\n[Wake] Computer resumed from sleep — reconnecting bridge..."
              : "\n[Health] Tunnel dropped — reconnecting bridge..."
          );
          try {
            const freshUrl = await openAndRegisterCloudflareTunnel();
            console.log(`[Reconnected] New Tunnel URL: ${freshUrl}\n`);
          } catch (reconnectErr) {
            console.error(
              "[Reconnect failed]",
              reconnectErr instanceof Error
                ? reconnectErr.message
                : String(reconnectErr)
            );
          } finally {
            isReconnecting = false;
            lastTick = Date.now();
            lastHealthCheck = Date.now();
          }
        })();
      } else if (mode === "local-wifi" && wokeFromSleep) {
        void (async () => {
          const freshIp = detectLanIpv4();
          if (!freshIp) return;
          const nextUrl = `http://${freshIp}:${proxyPort}`;
          if (nextUrl === activePublicUrl) return;
          isReconnecting = true;
          console.log(
            `\n[Wake] Wi-Fi IP changed — updating dev server to ${nextUrl}...`
          );
          try {
            const models = await detectLocalOllamaModels(LOCAL_OLLAMA).catch(
              () => detectedModels
            );
            await registerBridgeUrl(nextUrl, models);
            activePublicUrl = nextUrl;
            console.log("[Updated] Dev server re-linked.\n");
          } catch (err) {
            console.error(
              "[Update failed]",
              err instanceof Error ? err.message : String(err)
            );
          } finally {
            isReconnecting = false;
            lastTick = Date.now();
          }
        })();
      }
    }, WAKE_CHECK_INTERVAL_MS);

    // Keep process alive until signal
    await new Promise(() => {});
  } catch (err) {
    console.error(
      "Bridge error:",
      err instanceof Error ? err.message : String(err)
    );
    await cleanup();
  }
}

const isMainModule =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  void runBridgeCli();
}
