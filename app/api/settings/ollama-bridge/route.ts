import { NextResponse } from "next/server";
import { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";
import crypto from "crypto";

import { probeOllamaTagsWithRetry } from "@/lib/ai";
import { prisma } from "@/lib/core/prisma";
import {
  accountRulesSchema,
  parseAccountRules,
} from "@/lib/validations/rules.schema";
import { bridgeBodySchema } from "@/lib/validations/settings.schema";
import { decryptToken, encryptToken } from "@/lib/core/crypto";

/** Strictly validate Cloudflare Quick Tunnel hostnames (SSRF guard for production). */
const CLOUDFLARE_TUNNEL_REGEX =
  /^https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com\/?$/;

/** Private LAN / localhost hostnames permitted only when running in local development mode. */
const DEV_LOCAL_HOST_REGEX =
  /^(localhost|127\.0\.0\.1|[a-zA-Z0-9-]+\.local|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/;

function isAllowedBridgeUrl(rawUrl: string): boolean {
  if (CLOUDFLARE_TUNNEL_REGEX.test(rawUrl)) return true;
  if (process.env.NODE_ENV !== "development") return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      DEV_LOCAL_HOST_REGEX.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export const dynamic = "force-dynamic";

function normalizeModelList(models: string[] | undefined): string[] {
  if (!models?.length) return [];
  return [...new Set(models.map((m) => m.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
}

export async function POST(request: Request) {
  try {
    const raw: unknown = await request.json().catch(() => null);
    if (!raw || typeof raw !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid JSON body" },
        { status: 400 }
      );
    }

    const parsed = bridgeBodySchema.safeParse({
      ...raw,
      email:
        typeof (raw as { email?: unknown }).email === "string"
          ? (raw as { email: string }).email.trim().toLowerCase()
          : (raw as { email?: unknown }).email,
      bridgeSecret:
        typeof (raw as { bridgeSecret?: unknown }).bridgeSecret === "string"
          ? (raw as { bridgeSecret: string }).bridgeSecret.trim()
          : (raw as { bridgeSecret?: unknown }).bridgeSecret,
      ollamaUrl:
        typeof (raw as { ollamaUrl?: unknown }).ollamaUrl === "string"
          ? (raw as { ollamaUrl: string }).ollamaUrl.trim()
          : (raw as { ollamaUrl?: unknown }).ollamaUrl,
      tunnelToken:
        typeof (raw as { tunnelToken?: unknown }).tunnelToken === "string"
          ? (raw as { tunnelToken: string }).tunnelToken.trim()
          : (raw as { tunnelToken?: unknown }).tunnelToken,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            parsed.error.issues[0]?.message ??
            "Invalid or missing bridge secret",
        },
        { status: 400 }
      );
    }

    const {
      email,
      ollamaUrl,
      action,
      bridgeSecret,
      tunnelToken,
      models: clientModels,
      ollamaConcurrency,
    } = parsed.data;

    // Case-insensitive lookup — terminal email casing must match the same Account
    // the Settings UI session uses via accountId.
    const account = await prisma.account.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      include: { settings: true },
    });

    if (!account) {
      return NextResponse.json(
        {
          success: false,
          error: `No account found for ${email}`,
        },
        { status: 404 }
      );
    }

    const currentRules = parseAccountRules(account.settings?.rules);

    let expectedSecret: string | null = null;
    if (currentRules.encryptedBridgeSecret) {
      try {
        expectedSecret = decryptToken(currentRules.encryptedBridgeSecret).trim();
      } catch {
        expectedSecret = null;
      }
    } else if (currentRules.bridgeSecret) {
      expectedSecret = currentRules.bridgeSecret.trim();
    }

    if (!expectedSecret) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid or missing bridge CLI secret",
        },
        { status: 403 }
      );
    }

    const cleanIncoming = (bridgeSecret ?? "").trim();
    const expectedBuf = Buffer.from(expectedSecret);
    const incomingBuf = Buffer.from(cleanIncoming);

    const isValid =
      expectedBuf.length === incomingBuf.length &&
      crypto.timingSafeEqual(expectedBuf, incomingBuf);

    if (!isValid) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid bridge secret",
        },
        { status: 403 }
      );
    }

    const rules = currentRules;

    if (action === "disconnect") {
      if (account.settings) {
        const validated = accountRulesSchema.parse({
          ...rules,
          availableModels: [],
          bridgeConnected: false,
          encryptedTunnelToken: null,
        });

        await prisma.accountSettings.update({
          where: { accountId: account.id },
          data: {
            localOllamaUrl: null,
            rules: validated as Prisma.InputJsonValue,
          },
        });
      }
      return NextResponse.json({
        success: true,
        message: "Bridge disconnected",
        accountId: account.id,
      });
    }

    if (!ollamaUrl || !isAllowedBridgeUrl(ollamaUrl)) {
      return NextResponse.json(
        {
          success: false,
          error:
            process.env.NODE_ENV === "development"
              ? "Invalid bridge URL. Use a *.trycloudflare.com tunnel or a local/LAN address."
              : "Invalid tunnel URL. Only *.trycloudflare.com domains are allowed.",
        },
        { status: 400 }
      );
    }

    const normalizedUrl = ollamaUrl.replace(/\/+$/, "");
    const fromCli = normalizeModelList(clientModels);

    // Prefer CLI-local proof of Ollama (secret-authenticated). Vercel often cannot
    // reliably reach trycloudflare.com, so do not require a cloud-side tunnel probe.
    let models = fromCli;
    let connected = fromCli.length > 0;
    let connectedVia: "cli" | "tunnel" | "none" = connected ? "cli" : "none";

    if (!connected) {
      try {
        const probe = await probeOllamaTagsWithRetry(normalizedUrl, {
          timeoutMs: 12_000,
          attempts: 3,
          authToken: tunnelToken,
        });
        models = probe.models;
        connected = true;
        connectedVia = "tunnel";
      } catch (probeErr) {
        console.warn("[Ollama:Bridge] Tunnel registered but probes failed", {
          url: normalizedUrl,
          error:
            probeErr instanceof Error ? probeErr.message : String(probeErr),
        });
      }
    }

    const nextRules = accountRulesSchema.parse({
      ...rules,
      availableModels: models,
      bridgeConnected: connected,
      encryptedTunnelToken: tunnelToken ? encryptToken(tunnelToken) : null,
      embeddingProvider:
        connected && rules.embeddingProvider === "disabled"
          ? "local_ollama"
          : rules.embeddingProvider,
      embeddingModel: rules.embeddingModel || "nomic-embed-text",
      ...(ollamaConcurrency !== undefined ? { ollamaConcurrency } : {}),
    });

    await prisma.accountSettings.upsert({
      where: { accountId: account.id },
      update: {
        llmProvider: "LOCAL_OLLAMA",
        localOllamaUrl: normalizedUrl,
        rules: nextRules as Prisma.InputJsonValue,
      },
      create: {
        accountId: account.id,
        llmProvider: "LOCAL_OLLAMA",
        localOllamaUrl: normalizedUrl,
        rules: nextRules as Prisma.InputJsonValue,
      },
    });

    if (connected) {
      console.info("[Ollama:Bridge]", {
        connected: true,
        connectedVia,
        url: normalizedUrl,
        modelsCount: models.length,
        ollamaConcurrency: nextRules.ollamaConcurrency,
        accountId: account.id,
      });
    }

    return NextResponse.json({
      success: true,
      activeUrl: normalizedUrl,
      url: normalizedUrl,
      accountId: account.id,
      connected,
      connectedVia,
      models,
      ollamaConcurrency: nextRules.ollamaConcurrency,
    });
  } catch (error) {
    console.error("[OLLAMA_BRIDGE_ERROR]", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal error",
      },
      { status: 500 }
    );
  }
}
