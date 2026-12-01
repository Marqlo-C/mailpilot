import { Suspense } from "react";

import { LoginView } from "@/components/features/login/login-view";
import { isDevLoginConfigured } from "@/lib/validations/dev-auth.schema";

/**
 * Explicit Suspense root keeps the page slot stable under Next 16.4.
 * Login UI is sync; auth query params are read client-side in LoginAuthControls.
 */
export default function LoginPage() {
  const devLoginEnabled = isDevLoginConfigured();

  return (
    <Suspense fallback={null}>
      <LoginView devLoginEnabled={devLoginEnabled} />
    </Suspense>
  );
}
