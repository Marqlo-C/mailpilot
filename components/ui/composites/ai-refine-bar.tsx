"use client";

import { useState, type ReactNode } from "react";
import { BotMessageSquare, PencilSparkles, RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CancelTaskButton } from "@/components/ui/composites/cancel-task-button";
import { Input } from "@/components/ui/input";
import { Loader } from "@/components/ui/loader";
import { FieldTrailingButton } from "@/components/ui/tactile/text-field";
import { cn } from "@/lib/utils";

export type AiRefineBarProps = {
  /** Input element id for accessibility. */
  inputId?: string;
  /** Optional leading control (e.g. Email | Resume segmented toggle). */
  leadingControl?: ReactNode;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** True while any AI operation is running. */
  busy: boolean;
  /** True while refine is specifically in flight. */
  refining: boolean;
  refineDisabled?: boolean;
  onRefine: () => void;
  /** Optional cancel handler while refining; shows CancelTaskButton when provided. */
  onCancelRefine?: () => void;
  /** True while regenerate/rewrite is specifically in flight. */
  regenerating?: boolean;
  onRegenerate?: () => void;
  /** Optional cancel handler while regenerating; shows stop button when provided. */
  onCancelRegenerate?: () => void;
  /** Custom icon for the square regenerate button (defaults to RotateCcw). */
  regenerateIcon?: ReactNode;
  regenerateLabel?: string;
  regenerateTitle?: string;
  stopRegenerateLabel?: string;
  className?: string;
};

/**
 * Unified Ace AI refine + regenerate bar shared across draft and review dialogs.
 * Pairs a leading BotMessageSquare prompt input (clearable, Enter-to-submit,
 * live CancelTaskButton) with a compact square regenerate/stop control.
 */
export function AiRefineBar({
  inputId = "ace-refine-input",
  leadingControl,
  placeholder,
  value,
  onChange,
  busy,
  refining,
  refineDisabled,
  onRefine,
  onCancelRefine,
  regenerating = false,
  onRegenerate,
  onCancelRegenerate,
  regenerateIcon,
  regenerateLabel = "Rewrite",
  regenerateTitle,
  stopRegenerateLabel = "Stop Rewriting",
  className,
}: AiRefineBarProps) {
  const [cancelSpinDeg, setCancelSpinDeg] = useState(0);
  const isRefineDisabled = refineDisabled ?? (busy || !value.trim());

  return (
    <div
      className={cn(
        "flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap",
        className
      )}
    >
      {leadingControl}

      <Input
        id={inputId}
        leadingIcon={BotMessageSquare}
        // Optical match to Search — glyph reads smaller in the same size-4 box.
        leadingIconClassName="size-[18px]"
        clearable={!refining}
        onClear={() => onChange("")}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={busy}
        className="min-w-[12rem] flex-1"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (!isRefineDisabled) onRefine();
          }
        }}
        trailing={
          refining && onCancelRefine ? (
            <CancelTaskButton
              tone="light"
              title="Cancel refine"
              onCancel={onCancelRefine}
            />
          ) : (
            <FieldTrailingButton
              aria-label="Refine"
              disabled={isRefineDisabled}
              onClick={onRefine}
            >
              {refining ? (
                <Loader size="sm" />
              ) : (
                <PencilSparkles className="size-3.5" aria-hidden />
              )}
            </FieldTrailingButton>
          )
        }
      />

      {onRegenerate ? (
        regenerating && onCancelRegenerate ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 w-8 shrink-0 px-0"
            onClick={() => {
              setCancelSpinDeg((deg) => deg - 360);
              onCancelRegenerate();
            }}
            aria-label={stopRegenerateLabel}
            title={stopRegenerateLabel}
          >
            <X
              className="size-4"
              aria-hidden
              style={{
                transform: `rotate(${cancelSpinDeg}deg)`,
                transition:
                  "transform 500ms cubic-bezier(0.33, 0.1, 0.2, 1)",
              }}
            />
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 w-8 shrink-0 overflow-visible px-0 [&_svg]:size-[17px] [&_svg]:overflow-visible"
            disabled={busy}
            onClick={onRegenerate}
            aria-label={regenerateLabel}
            title={regenerateTitle ?? regenerateLabel}
          >
            {regenerating ? (
              <Loader size="sm" />
            ) : (
              regenerateIcon ?? <RotateCcw className="size-4" aria-hidden />
            )}
          </Button>
        )
      ) : null}
    </div>
  );
}
