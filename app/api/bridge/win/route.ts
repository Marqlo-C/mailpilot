import { NextResponse } from "next/server";

import { clampOllamaConcurrency } from "@/lib/ai/ollama-scheduler";
import {
  buildWinBridgeScript,
  resolveBridgeApiBase,
} from "@/lib/utils/bridge-scripts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const email = searchParams.get("email")?.trim() ?? "";
  const secret = searchParams.get("secret")?.trim() ?? "";
  const parallelParam = Number(searchParams.get("parallel"));
  const ollamaConcurrency = clampOllamaConcurrency(
    Number.isFinite(parallelParam) ? parallelParam : undefined
  );
  const apiBase = resolveBridgeApiBase(request);

  const script = buildWinBridgeScript({
    email,
    secret,
    apiBase,
    ollamaConcurrency,
  });

  return new NextResponse(script, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
