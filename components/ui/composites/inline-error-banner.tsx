import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Shared inline destructive/error banner for dialogs and forms.
 * Keeps error surfaces consistent across all ActionDialogShell consumers.
 */
export function InlineErrorBanner({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role="alert"
      className={cn(
        "rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive",
        className
      )}
    >
      {children}
    </p>
  );
}
