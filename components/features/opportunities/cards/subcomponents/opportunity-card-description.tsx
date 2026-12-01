"use client";

import {
  formatOpportunityCardTeaser,
  formatOpportunityModalBody,
} from "@/lib/opportunities/context/card-description";
import { LIGHT_RAIL_SURFACE_BG_CLASSNAME } from "@/components/ui/styles/rail-surface";
import { OpportunityDescriptionDialog } from "./opportunity-description-dialog";
import { cn } from "@/lib/utils";

export type OpportunityCardDescriptionProps = {
  title: string;
  company: string;
  location?: string | null;
  salary?: string | null;
  description?: string | null;
  logoSrc?: string | null;
  applyUrl?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMultiSelect?: boolean;
};

/**
 * Two-line card-face teaser plus controlled full-description dialog.
 * In multiselect mode, modal clicking is disabled so card selection is unimpeded.
 * Returns null when neither a teaser nor a modal body can be derived.
 */
export function OpportunityCardDescription({
  title,
  company,
  location,
  salary,
  description,
  logoSrc,
  applyUrl,
  open,
  onOpenChange,
  isMultiSelect = false,
}: OpportunityCardDescriptionProps) {
  const context = { roleTitle: title, company, location, salary };
  const teaser = formatOpportunityCardTeaser(description, context);
  const quotedTeaser = teaser
    ? teaser.replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim()
    : "";
  const modalBody = formatOpportunityModalBody(description, context);

  if (!quotedTeaser && !modalBody) return null;

  const isInteractive = Boolean(modalBody && !isMultiSelect);

  return (
    <>
      {quotedTeaser ? (
        <button
          type="button"
          onClick={(e) => {
            if (isMultiSelect) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            onOpenChange(true);
          }}
          disabled={!isInteractive}
          className={cn(
            "group/desc w-full rounded-xl border border-border/50 px-3.5 py-2.5 text-left transition-colors",
            LIGHT_RAIL_SURFACE_BG_CLASSNAME,
            "dark:bg-muted/30",
            isInteractive
              ? "cursor-pointer hover:border-border/80 hover:bg-[hsl(var(--tab-rail-light-highlight))]/55 dark:hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              : "cursor-default select-none pointer-events-none"
          )}
          aria-label={isInteractive ? "View full job description" : undefined}
        >
          <span
            className={cn(
              "block min-h-[2.5rem] line-clamp-2 text-[13px] italic leading-relaxed text-foreground/85 dark:text-foreground/90 transition-colors",
              isInteractive && "group-hover/desc:text-foreground"
            )}
          >
            &ldquo;{quotedTeaser}&rdquo;
          </span>
        </button>
      ) : null}

      {modalBody && !isMultiSelect ? (
        <OpportunityDescriptionDialog
          open={open}
          onOpenChange={onOpenChange}
          title={title}
          company={company}
          logoSrc={logoSrc}
          markdown={modalBody}
          applyUrl={applyUrl}
        />
      ) : null}
    </>
  );
}

/**
 * Whether the overflow menu should expose Full Description.
 */
export function opportunityHasModalDescription(
  description?: string | null,
  context?: {
    roleTitle?: string | null;
    company?: string | null;
    location?: string | null;
    salary?: string | null;
  }
): boolean {
  return Boolean(formatOpportunityModalBody(description, context));
}
