"use client";

import { useEffect, useState, useTransition } from "react";
import type { JobApplication } from "@/lib/generated/prisma/client";
import { AlignLeft, UserRound } from "lucide-react";
import { Loader } from "@/components/ui/loader";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { toast } from "sonner";
import { formatToastError } from "@/lib/utils/ui/toast-format";

import {
  prepareDraftForReview,
  regenerateApplicationDraftAction,
  refineApplicationDraftAction,
  saveDraftEdits,
  sendSingleApplication,
} from "@/app/actions/dispatch";
import { ActionDialogShell } from "@/components/ui/composites/action-dialog-shell";
import { AiRefineBar } from "@/components/ui/composites/ai-refine-bar";
import { InlineErrorBanner } from "@/components/ui/composites/inline-error-banner";
import { Input } from "@/components/ui/input";
import { RevertFieldButton } from "@/components/ui/tactile/text-field";
import { useScopedFieldUndo } from "@/hooks/use-scoped-field-undo";
import { getCompanyLogoUrl } from "@/lib/utils/company-logo";
import { OpportunityDraftFooterActions } from "./opportunity-draft-footer-actions";

type DraftReviewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  application: JobApplication | null;
  onCompleted?: () => void;
};

/**
 * In-app review/edit of a generated application email before Gmail draft or send.
 */
export function DraftReviewDialog({
  open,
  onOpenChange,
  application,
  onCompleted,
}: DraftReviewDialogProps) {
  const [pending, startTransition] = useTransition();
  const [refining, startRefine] = useTransition();
  const [retrying, startRetry] = useTransition();
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [subject, setSubject] = useState("");
  const [baselineSubject, setBaselineSubject] = useState("");
  const [body, setBody] = useState("");
  const [recipient, setRecipient] = useState("");
  const [baselineRecipient, setBaselineRecipient] = useState("");
  const [refineInstruction, setRefineInstruction] = useState("");
  const [error, setError] = useState<string | null>(null);

  const activeDraftKey = open && application ? application.id : null;
  const handleToKeyDown = useScopedFieldUndo(
    recipient,
    setRecipient,
    `${activeDraftKey ?? ""}|${baselineRecipient}`
  );
  const handleSubjectKeyDown = useScopedFieldUndo(
    subject,
    setSubject,
    `${activeDraftKey ?? ""}|${baselineSubject}`
  );
  const [prevActiveDraftKey, setPrevActiveDraftKey] = useState<string | null>(
    null
  );
  if (prevActiveDraftKey !== activeDraftKey) {
    setPrevActiveDraftKey(activeDraftKey);
    if (activeDraftKey) {
      setLoadingDraft(true);
      setError(null);
      setRefineInstruction("");
    }
  }

  useEffect(() => {
    if (!open || !application) return;

    let cancelled = false;

    void (async () => {
      const result = await prepareDraftForReview(application.id);
      if (cancelled) return;
      setLoadingDraft(false);
      if (!result.ok || !result.data) {
        setError(result.ok ? "Empty draft" : result.error);
        toast.error(formatToastError(result.error, "Draft creation failed"));
        return;
      }
      setSubject(result.data.subject);
      setBaselineSubject(result.data.subject);
      setBody(result.data.body);
      const nextRecipient = result.data.recipient ?? "";
      setRecipient(nextRecipient);
      setBaselineRecipient(nextRecipient);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, application]);

  const [submittingAction, setSubmittingAction] = useState<
    "gmail-draft" | "send" | null
  >(null);

  function persistThen(action: "gmail-draft" | "send") {
    if (!application) return;
    setSubmittingAction(action);
    startTransition(async () => {
      try {
        const saved = await saveDraftEdits(application.id, {
          subject,
          body,
          recipientEmail: recipient,
        });
        if (!saved.ok) {
          toast.error(formatToastError(saved.error, "Failed to save draft"));
          return;
        }

        const toastId = toast.loading(
          action === "gmail-draft"
            ? "Saving to Gmail…"
            : "Sending application…"
        );
        const result = await sendSingleApplication(
          application.id,
          action === "gmail-draft"
        );
        if (!result.ok) {
          toast.error(formatToastError(result.error, "Failed to send"), {
            id: toastId,
          });
          return;
        }
        toast.success(
          action === "gmail-draft"
            ? "Draft saved to Gmail"
            : "Application sent",
          { id: toastId }
        );
        onOpenChange(false);
        onCompleted?.();
      } finally {
        setSubmittingAction(null);
      }
    });
  }

  function handleRefine() {
    if (!application || !refineInstruction.trim()) return;
    startRefine(async () => {
      const result = await refineApplicationDraftAction(
        application.id,
        refineInstruction.trim()
      );
      if (!result.ok || !result.data) {
        toast.error(formatToastError(result.error, "Draft refine failed"));
        return;
      }
      setSubject(result.data.subject);
      setBody(result.data.body);
      setRefineInstruction("");
      toast.success("Draft refined");
    });
  }

  function handleRetry() {
    if (!application) return;
    startRetry(async () => {
      const result = await regenerateApplicationDraftAction(application.id);
      if (!result.ok || !result.data) {
        toast.error(formatToastError(result.error, "Draft creation failed"));
        return;
      }
      setSubject(result.data.subject);
      setBody(result.data.body);
      if (result.data.recipient) {
        setRecipient(result.data.recipient);
      }
      setError(null);
      toast.success("Draft rewritten");
    });
  }

  const busy = pending || refining || retrying || loadingDraft;
  const canPersist =
    !busy &&
    Boolean(subject.trim() && body.trim() && recipient.trim());
  const showComposerActions = !loadingDraft;

  const companyName = application?.companyName ?? "Company";
  const roleTitle = application?.roleTitle ?? "Draft";

  return (
    <ActionDialogShell
      open={open}
      onOpenChange={onOpenChange}
      pending={busy}
      size="lg"
      contentClassName="h-[88vh] max-h-[900px] w-full"
      bodyClassName="flex min-h-0 flex-col overflow-y-auto p-4"
      identity={{
        title: roleTitle,
        primary: companyName,
        inlinePrimary: true,
        logoSrc: getCompanyLogoUrl(companyName),
        logoName: companyName,
        logoSize: "jobCard",
      }}
      onCancel={() => onOpenChange(false)}
      secondaryAction={null}
      primaryAction={
        <OpportunityDraftFooterActions
          showComposerActions={showComposerActions}
          isSaveDraftDisabled={!canPersist}
          onSaveDraft={() => persistThen("gmail-draft")}
          isSavingDraft={pending && submittingAction === "gmail-draft"}
          isSendDisabled={!canPersist}
          onSend={() => persistThen("send")}
          isSending={pending && submittingAction === "send"}
        />
      }
    >
      {loadingDraft ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm">
          <Loader size="md" />
          <TextShimmer>Preparing draft…</TextShimmer>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-2">
            <Input
              id="draft-to"
              type="text"
              inputMode="email"
              autoComplete="email"
              leadingIcon={UserRound}
              clearable
              onClear={() => setRecipient("")}
              placeholder="Alex <alex@company.com>"
              aria-label="To"
              value={recipient}
              disabled={busy}
              onKeyDown={handleToKeyDown}
              onChange={(e) => setRecipient(e.target.value)}
              trailing={
                baselineRecipient && recipient !== baselineRecipient ? (
                  <RevertFieldButton
                    label="Revert recipient"
                    disabled={busy}
                    onRevert={() => setRecipient(baselineRecipient)}
                  />
                ) : null
              }
            />
            <Input
              id="draft-subject"
              leadingIcon={AlignLeft}
              clearable
              onClear={() => setSubject("")}
              placeholder="Subject"
              aria-label="Subject"
              value={subject}
              disabled={busy}
              onKeyDown={handleSubjectKeyDown}
              onChange={(e) => setSubject(e.target.value)}
              trailing={
                baselineSubject && subject !== baselineSubject ? (
                  <RevertFieldButton
                    label="Revert subject"
                    disabled={busy}
                    onRevert={() => setSubject(baselineSubject)}
                  />
                ) : null
              }
            />
            <Input
              id="draft-body"
              multiline
              rows={10}
              placeholder="Write your message…"
              aria-label="Message"
              value={body}
              disabled={busy}
              onChange={(e) => setBody(e.target.value)}
              inputClassName="min-h-56 resize-none text-sm leading-relaxed"
            />
            <p className="text-xs text-muted-foreground">
              Written as you (the applicant) to the hiring team. Keep it
              short, human, and grounded in your real skills.
            </p>
          </div>
          <AiRefineBar
            inputId="draft-refine"
            placeholder="Ask Ace to refine this draft (e.g., more concise, highlight relevant experience, sound warmer)…"
            value={refineInstruction}
            onChange={setRefineInstruction}
            busy={busy}
            refining={refining}
            onRefine={handleRefine}
            regenerating={retrying}
            onRegenerate={handleRetry}
            regenerateLabel="Rewrite"
            regenerateTitle="Rewrite this draft"
          />
          {error ? <InlineErrorBanner>{error}</InlineErrorBanner> : null}
        </div>
      )}
    </ActionDialogShell>
  );
}
