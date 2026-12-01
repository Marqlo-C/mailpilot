"use client";

import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";

import { ActionButton } from "@/components/ui/composites/action-button";
import { ActionDialogShell } from "@/components/ui/composites/action-dialog-shell";

type ConfirmActionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Short noun/imperative sheet title, e.g. "Delete", "Clear Queue".
   * See DialogIdentityHeader.
   */
  title: string;
  primary: string;
  secondary?: string | null;
  logoSrc?: string | null;
  logoName?: string;
  /** Replaces the company mark (for example the MailPilot logo). */
  logo?: ReactNode;
  /** Muted lead copy (unsubscribe-style info line). */
  description?: string;
  /** Emphasized follow-up under the lead. */
  emphasis?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  /** When true, filled red primary CTA + trash icon; otherwise dark primary. */
  destructive?: boolean;
  onConfirm: () => void;
};

/**
 * Shared confirm dialog for irreversible actions.
 * Built on ActionDialogShell; default body mirrors the unsubscribe info pattern.
 */
export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  primary,
  secondary = null,
  logoSrc = null,
  logoName,
  logo,
  description = "This action cannot be reversed.",
  emphasis = "Are you sure? This can't be undone.",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  pending = false,
  destructive = true,
  onConfirm,
}: ConfirmActionDialogProps) {
  return (
    <ActionDialogShell
      open={open}
      onOpenChange={onOpenChange}
      pending={pending}
      size="sm"
      identity={{
        title,
        primary,
        secondary,
        logoSrc,
        logoName: logoName ?? primary,
        logo,
        logoSize: "jobCard",
      }}
      cancelLabel={cancelLabel}
      primaryAction={
        <ActionButton
          tone={destructive ? "destructive" : "primary"}
          icon={destructive ? Trash2 : undefined}
          loading={pending}
          onClick={onConfirm}
        >
          {confirmLabel}
        </ActionButton>
      }
    >
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{description}</p>
        {emphasis ? (
          <p className="text-sm font-semibold text-foreground">{emphasis}</p>
        ) : null}
      </div>
    </ActionDialogShell>
  );
}
