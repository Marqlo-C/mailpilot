import { NextRequest, NextResponse } from "next/server";

import { authCookieOptions } from "@/lib/core/auth";
import {
  ACTIVE_ACCOUNT_COOKIE,
  LEGACY_ACTIVE_ACCOUNT_COOKIE,
  LEGACY_LOGGED_OUT_COOKIE,
  SESSION_COOKIE,
} from "@/lib/core/constants";
import { authenticateDevLogin } from "@/lib/services/dev-auth.service";
import {
  devLoginSchema,
  isDevLoginConfigured,
} from "@/lib/validations/dev-auth.schema";

export const runtime = "nodejs";

/**
 * Development-only credential sign-in endpoint.
 * Always returns 404 outside `NODE_ENV === "development"` or when dev login
 * environment variables are not configured.
 */
export async function POST(req: NextRequest) {
  if (!isDevLoginConfigured()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 }
    );
  }

  const parsed = devLoginSchema.safeParse(body);
  if (!parsed.success) {
    const message =
      parsed.error.issues[0]?.message ?? "Invalid email or password.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const result = await authenticateDevLogin(parsed.data);
  if (!result.success) {
    return NextResponse.json({ error: result.error }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true, mode: result.mode });
  const cookieOpts = authCookieOptions();
  const clearOpts = { ...authCookieOptions(0), maxAge: 0 };

  response.cookies.set(SESSION_COOKIE, result.accountId, cookieOpts);
  response.cookies.set(ACTIVE_ACCOUNT_COOKIE, result.accountId, cookieOpts);
  response.cookies.set(LEGACY_ACTIVE_ACCOUNT_COOKIE, "", clearOpts);
  response.cookies.set(LEGACY_LOGGED_OUT_COOKIE, "", clearOpts);

  return response;
}
