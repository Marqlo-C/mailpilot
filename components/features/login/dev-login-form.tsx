"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { KeyRound, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader } from "@/components/ui/loader";

function resolveSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

/**
 * Local development credential form rendered on `/login` only when
 * `NODE_ENV === "development"` and dev-login env vars are configured.
 */
export function DevLoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/dev-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!response.ok || !payload?.ok) {
        setError(payload?.error ?? "Unable to sign in.");
        setSubmitting(false);
        return;
      }

      const nextPath = resolveSafeNextPath(searchParams.get("next"));
      window.location.assign(nextPath);
    } catch {
      setError("Network error while signing in.");
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-border/60 pt-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Dev Sign In
        </span>
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          Local only
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5" noValidate>
        <Input
          id="dev-login-email"
          name="email"
          type="email"
          autoComplete="username"
          leadingIcon={Mail}
          placeholder="dev@mailpilot.local"
          aria-label="Email"
          value={email}
          disabled={submitting}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Input
          id="dev-login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          leadingIcon={KeyRound}
          placeholder="Password"
          aria-label="Password"
          value={password}
          disabled={submitting}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}

        <Button
          type="submit"
          variant="secondary"
          className="h-9 w-full gap-2 text-xs font-medium"
          disabled={submitting || !email.trim() || !password}
        >
          {submitting ? <Loader size="sm" /> : null}
          <span>{submitting ? "Signing in…" : "Sign in with credentials"}</span>
        </Button>
      </form>
    </div>
  );
}
