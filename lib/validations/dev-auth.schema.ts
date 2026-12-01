import { z } from "zod";

/**
 * Payload schema for the development-only credential login route.
 */
export const devLoginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter a password."),
});

export type DevLoginInput = z.infer<typeof devLoginSchema>;

/**
 * Returns true only in local development when sandbox dev-login credentials
 * are explicitly configured via environment variables.
 */
export function isDevLoginConfigured(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (env.NODE_ENV !== "development") return false;
  const email = env.DEV_LOGIN_EMAIL?.trim();
  const password = env.DEV_LOGIN_PASSWORD;
  return Boolean(email && password && password.length > 0);
}
