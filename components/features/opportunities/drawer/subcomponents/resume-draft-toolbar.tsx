"use client";

import type { Ref, RefObject } from "react";
import {
  BotMessageSquare,
  CircleArrowDown,
  Gauge,
  Maximize,
  PencilSparkles,
  Redo2,
  Summary,
  Undo2,
} from "lucide-react";

import {
  appMenuClassNames,
  AppMenuContent,
  AppMenuItem,
} from "@/components/ui/app-menu";
import { Button } from "@/components/ui/button";
import { AceNotesButton } from "@/components/ui/composites/ace-notes-button";
import {
  PaneToolbarDivider,
  PaneToolbarStrip,
  ToolbarClusterIconButton,
  ToolbarToolCluster,
} from "@/components/ui/composites/toolbar-tool-cluster";
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Loader } from "@/components/ui/loader";
import { BRAND_SELECTION_TOGGLE_ACTIVE_CLASSNAME } from "@/components/ui/styles/brand-selection";
import { FieldTrailingButton } from "@/components/ui/tactile/text-field";
import { NumericField } from "@/components/ui/tactile/numeric-field";
import { SegmentedControl } from "@/components/ui/tactile/segmented-tabs";
import { LabelTooltip } from "@/components/ui/tooltip";
import type {
  ResumeDraftZoomChoice,
  ResumeDraftZoomPreset,
} from "@/hooks/use-resume-draft-sheet";
import {
  RESUME_ZOOM_MAX,
  RESUME_ZOOM_MIN,
  RESUME_ZOOM_PERCENT_STEP,
} from "@/lib/resume-draft/edit-presentation";
import type { StrategyRationale } from "@/lib/validations/resume-draft.schema";
import { cn } from "@/lib/utils";

import type { ResumeDraftInsights } from "./resume-draft-insights";
import { ResumeStrategyPanel } from "./resume-strategy-panel";

const ZOOM_OPTIONS = [
  {
    value: "fit" as const,
    label: (
      <>
        <Maximize className="size-3.5" aria-hidden />
        <span className="sr-only">Fit</span>
      </>
    ),
  },
  { value: "1" as const, label: "100%" },
  { value: "1.25" as const, label: "125%" },
];

export type ResumeDraftToolbarProps = {
  disabled?: boolean;
  exporting?: boolean;
  zoomChoice: ResumeDraftZoomChoice;
  onZoomChange: (value: ResumeDraftZoomPreset) => void;
  /** Live zoom as whole percent — tracks Fit / presets / pinch / typed. */
  zoomPercent: number;
  onZoomPercentChange: (percent: number) => void;
  includeSummary?: boolean;
  onIncludeSummaryChange?: (include: boolean) => void;
  draftInsights: ResumeDraftInsights;
  strategyRationale?: StrategyRationale | null;
  notesOpen: boolean;
  onToggleNotes: () => void;
  notesTriggerRef: RefObject<HTMLButtonElement | null>;
  notesPanelRef: RefObject<HTMLDivElement | null>;
  onExport: (format: "pdf" | "docx") => void;
  refineFor: string | null;
  instruction: string;
  onInstructionChange: (value: string) => void;
  refinePanelRef: RefObject<HTMLFormElement | null>;
  onSubmitRefine: () => void;
  onDismissRefine: () => void;
  /** Root strip — used to measure intrinsic min width for the draft split. */
  toolbarRef?: Ref<HTMLDivElement>;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
};

/** Zoom + summary/gauge/notes/export controls and refine / notes popovers. */
export function ResumeDraftToolbar({
  disabled,
  exporting,
  zoomChoice,
  onZoomChange,
  zoomPercent,
  onZoomPercentChange,
  includeSummary,
  onIncludeSummaryChange,
  draftInsights,
  strategyRationale,
  notesOpen,
  onToggleNotes,
  notesTriggerRef,
  notesPanelRef,
  onExport,
  refineFor,
  instruction,
  onInstructionChange,
  refinePanelRef,
  onSubmitRefine,
  onDismissRefine,
  toolbarRef,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
}: ResumeDraftToolbarProps) {
  const showSummaryToggle =
    typeof includeSummary === "boolean" && Boolean(onIncludeSummaryChange);
  const showHistory = typeof onUndo === "function" && typeof onRedo === "function";

  return (
    <PaneToolbarStrip stripRef={toolbarRef} data-resume-toolbar="">
      <div className="flex shrink-0 items-center gap-1.5">
        {showHistory ? (
          <>
            <ToolbarToolCluster label="History">
              <ToolbarClusterIconButton
                label="Undo"
                disabled={disabled || !canUndo}
                // Keep contenteditable focus so native undo still works.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onUndo?.()}
              >
                <Undo2 aria-hidden />
              </ToolbarClusterIconButton>
              <ToolbarClusterIconButton
                label="Redo"
                disabled={disabled || !canRedo}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onRedo?.()}
              >
                <Redo2 aria-hidden />
              </ToolbarClusterIconButton>
            </ToolbarToolCluster>
            <PaneToolbarDivider />
          </>
        ) : null}
        <div
          data-resume-zoom-control=""
          className="flex items-center gap-1.5"
        >
          <div
            data-resume-toolbar-control=""
            onMouseDown={(event) => {
              // Keep contenteditable focus — chips must not steal caret / enter edit.
              event.preventDefault();
            }}
          >
            <SegmentedControl
              size="xs"
              label="Resume zoom"
              // Freeform (pinch / typed) uses a non-option value → no chip active.
              value={
                zoomChoice === "custom"
                  ? ("__custom__" as ResumeDraftZoomPreset)
                  : zoomChoice
              }
              onChange={onZoomChange}
              options={ZOOM_OPTIONS}
              disabled={disabled}
              className={cn("shrink-0", disabled && "pointer-events-none")}
            />
          </div>
          <div
            data-resume-toolbar-control=""
            tabIndex={-1}
            className="outline-none"
            onKeyDown={(event) => {
              // NumericField blurs its <input> on Enter; hold focus on this
              // resume-local wrapper so committing a custom zoom never exits edit mode.
              if (event.key === "Enter") {
                event.currentTarget.focus({ preventScroll: true });
              }
            }}
          >
            <NumericField
              value={zoomPercent}
              onChange={onZoomPercentChange}
              min={Math.round(RESUME_ZOOM_MIN * 100)}
              max={Math.round(RESUME_ZOOM_MAX * 100)}
              step={RESUME_ZOOM_PERCENT_STEP}
              percent
              steppers
              disabled={disabled}
              aria-label="Resume zoom percent"
              className="shrink-0"
            />
          </div>
        </div>
      </div>

      <div
        className={cn(
          "ml-auto flex shrink-0 items-center gap-1.5 overflow-visible",
          disabled && "pointer-events-none"
        )}
      >
        {showSummaryToggle ? (
          <>
            <PaneToolbarDivider />
            <LabelTooltip
              label={
                includeSummary
                  ? "Hide summary section"
                  : "Show summary section"
              }
              side="bottom"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                aria-pressed={includeSummary}
                aria-label={
                  includeSummary
                    ? "Hide summary section"
                    : "Show summary section"
                }
                className={cn(
                  "size-8 shrink-0 px-0 [&_svg]:size-3.5",
                  includeSummary && BRAND_SELECTION_TOGGLE_ACTIVE_CLASSNAME
                )}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onIncludeSummaryChange?.(!includeSummary)}
              >
                <Summary aria-hidden />
              </Button>
            </LabelTooltip>
            <PaneToolbarDivider />
          </>
        ) : null}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              aria-label={`Draft details: ${draftInsights.lengthLabel}`}
              title="Draft details"
              onMouseDown={(event) => event.preventDefault()}
              className={cn(
                "h-8 w-8 px-0 [&_svg]:size-3.5",
                // Skip spill chrome while locked — remasure after regen can flash amber.
                !disabled &&
                  draftInsights.spilled &&
                  "border-amber-600/40 text-amber-700 hover:text-amber-800"
              )}
            >
              <Gauge aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <AppMenuContent
            data-resume-toolbar-portal=""
            align="end"
            className="w-[15.5rem]"
          >
            <div className="space-y-2.5 px-2.5 py-1.5">
              <div>
                <p className="text-xs font-semibold tabular-nums text-foreground">
                  {draftInsights.lengthLabel}
                </p>
                <p className="mt-0.5 text-xs font-normal leading-snug text-muted-foreground">
                  {draftInsights.lengthDetail}
                </p>
              </div>
              <dl className="space-y-1.5 border-t border-border/50 pt-2">
                {draftInsights.rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-baseline justify-between gap-3 text-xs"
                  >
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="shrink-0 tabular-nums font-medium text-foreground">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </AppMenuContent>
        </DropdownMenu>
        {strategyRationale ? (
          <AceNotesButton
            ref={notesTriggerRef}
            active={notesOpen}
            disabled={disabled}
            label="Tailoring notes"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onToggleNotes}
          />
        ) : null}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || exporting}
              onMouseDown={(event) => event.preventDefault()}
              className="h-8 w-8 px-0 [&_svg]:size-4"
              aria-label={
                exporting ? "Preparing resume file" : "Download resume"
              }
              title={exporting ? "Preparing…" : "Download"}
            >
              {exporting ? (
                <Loader size="sm" />
              ) : (
                <CircleArrowDown strokeWidth={1.5} aria-hidden />
              )}
            </Button>
          </DropdownMenuTrigger>
          <AppMenuContent
            data-resume-toolbar-portal=""
            align="end"
            className="min-w-0 w-max"
          >
            <AppMenuItem
              disabled={disabled || exporting}
              onClick={() => onExport("pdf")}
            >
              PDF
            </AppMenuItem>
            <AppMenuItem
              disabled={disabled || exporting}
              onClick={() => onExport("docx")}
            >
              DOCX
            </AppMenuItem>
          </AppMenuContent>
        </DropdownMenu>
      </div>

      {notesOpen && strategyRationale ? (
        <div
          ref={notesPanelRef}
          role="dialog"
          aria-label="Tailoring notes"
          className={cn(
            appMenuClassNames.light.content,
            "absolute left-3 right-3 top-full z-30 mt-1.5 max-h-[min(24rem,70vh)] overflow-hidden bg-card p-0 backdrop-blur-none"
          )}
        >
          <ResumeStrategyPanel
            mode="popover"
            strategyRationale={strategyRationale}
          />
        </div>
      ) : null}

      {refineFor ? (
        <form
          ref={refinePanelRef}
          data-resume-ace-refine=""
          role="dialog"
          aria-label="Ask Ace to refine this line"
          className={cn(
            appMenuClassNames.light.content,
            "absolute left-3 right-3 top-full z-30 mt-1.5 flex items-center gap-1.5 bg-card p-2 backdrop-blur-none"
          )}
          onSubmit={(event) => {
            event.preventDefault();
            onSubmitRefine();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onDismissRefine();
            }
          }}
        >
          <Input
            leadingIcon={BotMessageSquare}
            leadingIconClassName="size-[18px]"
            placeholder="Ask Ace to refine this line (e.g., tighter, stronger verb, more impact)…"
            value={instruction}
            onChange={(event) => onInstructionChange(event.target.value)}
            disabled={disabled}
            autoFocus
            clearable
            onClear={() => onInstructionChange("")}
            className="min-w-0 flex-1"
            aria-label="Ask Ace to refine this line"
            trailing={
              <FieldTrailingButton
                type="submit"
                aria-label="Refine line"
                disabled={disabled || !instruction.trim()}
              >
                <PencilSparkles className="size-3.5" aria-hidden />
              </FieldTrailingButton>
            }
          />
        </form>
      ) : null}
    </PaneToolbarStrip>
  );
}
