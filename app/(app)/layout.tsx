import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/layout/app-shell";
import { SESSION_COOKIE } from "@/lib/core/constants";
import {
  getActiveAccount,
  getSidebarTabCounts,
  listAccounts,
  type SidebarTabCounts,
} from "@/lib/data";
import { readServerUiPreferences } from "@/lib/utils/ui/ui-preferences-server";

/**
 * Authenticated app chrome. Isolated from `/login` so `await cookies()` here
 * cannot inject a Suspense boundary into the login page slot.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const hasSession = Boolean(cookieStore.get(SESSION_COOKIE)?.value?.trim());
  if (!hasSession) {
    redirect("/login");
  }

  const [accounts, active] = await Promise.all([
    listAccounts(),
    getActiveAccount(),
  ]);
  const [tabCounts, initialUiPreferences] = await Promise.all([
    active
      ? getSidebarTabCounts(active.id, active.persistentProfileId)
      : Promise.resolve<SidebarTabCounts>({
          jobs: { leads: 0, applied: 0, action: 0, history: 0 },
          subscriptions: { active: 0, archive: 0 },
        }),
    readServerUiPreferences(active?.id ?? null),
  ]);

  return (
    <AppShell
      accounts={accounts}
      activeAccountId={active?.id ?? null}
      activeEmail={active?.email ?? null}
      initialIsSyncing={Boolean(active?.isSyncing)}
      initialPendingClassificationCount={
        active?.pendingClassificationCount ?? 0
      }
      tabCounts={tabCounts}
      initialUiPreferences={initialUiPreferences}
      isDev={process.env.NODE_ENV === "development"}
    >
      {children}
    </AppShell>
  );
}
