"use client";

import React, { useId, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  TextCursorInput,
  Trash2,
  type LucideIcon,
} from "lucide-react";

import type { ProfileSnapshotData } from "@/components/features/settings/profile";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useScopedFieldUndo } from "@/hooks/use-scoped-field-undo";
import { extractPlatformLinks } from "@/lib/profile/profile-consolidation";
import { skillGroupsFromUnknown } from "@/lib/profile/skill-groups";
import { cn } from "@/lib/utils";
import {
  getEmptyMasterProfileData,
  STANDARD_EXPERIENCE_CATEGORIES,
  type MasterProfileUpdateInput,
} from "@/lib/validations/profile.schema";

export function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Career-agnostic quantitative metric detection for experience bullets. */
const BULLET_METRIC_PATTERN =
  /\d+[%$xX+]|\$\d|\b\d+(?:,\d{3})+|\b\d+(?:\.\d+)?\s*(?:k|m|b|hrs?|hours?|days?|weeks?|months?|years?|people|users|clients|patients|students|accounts|teams?|sites?|projects?)\b/i;

export function detectBulletHasMetric(text: string): boolean {
  return BULLET_METRIC_PATTERN.test(text);
}

/** Reorder an item one slot up (`-1`) or down (`+1`) without mutating the source array. */
export function moveListItem<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (target < 0 || target >= items.length) return items;
  const copy = [...items];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved);
  return copy;
}

export function emptyForm(emailFallback = ""): MasterProfileUpdateInput {
  return {
    ...getEmptyMasterProfileData(),
    email: emailFallback,
    linkedWebsite: null,
    linkedIndeed: null,
    linkedGlassdoor: null,
    linkedGithub: null,
    linkedLinkedin: null,
    linkedHandshake: null,
  };
}

export function profileToForm(
  profile: ProfileSnapshotData | null
): MasterProfileUpdateInput {
  if (!profile) return emptyForm();
  return {
    fullName: profile.fullName,
    email: profile.email,
    phone: profile.phone ?? null,
    location: profile.location ?? null,
    summary: profile.summary ?? null,
    links: profile.links ?? [],
    skills: skillGroupsFromUnknown(profile.skills),
    experiences: profile.experiences.map((exp) => ({
      ...exp,
      id: exp.id ?? newId(),
      bullets: exp.bullets.map((b) => ({ ...b, id: b.id || newId() })),
    })),
    certifications: profile.certifications ?? [],
    awards: profile.awards ?? [],
    interests: profile.interests ?? [],
    projects: [...profile.projects]
      .sort((a, b) =>
        (a.name || "").localeCompare(b.name || "", undefined, {
          sensitivity: "base",
        })
      )
      .map((p) => ({
        ...p,
        id: p.id ?? newId(),
        bullets: [...p.bullets],
        technologies: [...p.technologies],
      })),
    education: profile.education.map((ed) => ({
      ...ed,
      id: ed.id ?? newId(),
    })),
    ...(() => {
      const detected = extractPlatformLinks(profile.links ?? []);
      return {
        linkedWebsite: profile.linkedWebsite || detected.linkedWebsite,
        linkedIndeed: profile.linkedIndeed || detected.linkedIndeed,
        linkedGlassdoor: profile.linkedGlassdoor || detected.linkedGlassdoor,
        linkedGithub: profile.linkedGithub || detected.linkedGithub,
        linkedLinkedin: profile.linkedLinkedin || detected.linkedLinkedin,
        linkedHandshake: profile.linkedHandshake || detected.linkedHandshake,
      };
    })(),
  };
}

export function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  leadingIcon = TextCursorInput,
  resetKey = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  leadingIcon?: LucideIcon;
  resetKey?: string;
}) {
  const id = useId();
  const handleKeyDown = useScopedFieldUndo(value, onChange, resetKey);
  return (
    <div className="space-y-1.5">
      <Label
        htmlFor={id}
        className="text-[11px] font-medium text-muted-foreground"
      >
        {label}
      </Label>
      <Input
        id={id}
        type={type}
        placeholder={placeholder}
        leadingIcon={leadingIcon}
        value={value}
        onKeyDown={handleKeyDown}
        onChange={(e) => onChange(e.target.value)}
        clearable
        onClear={() => onChange("")}
      />
    </div>
  );
}

/**
 * Collapsible summary card for structured profile entries (Experience, Projects,
 * Education, Certifications, Awards). Shows a compact 1-row summary at rest and
 * expands inline on click.
 */
export function ProfileEntryCard({
  title,
  subtitle,
  meta,
  badge,
  defaultOpen = false,
  onMoveUp,
  onMoveDown,
  onRemove,
  removeLabel = "Remove entry",
  extraHeaderAction,
  children,
}: {
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  badge?: string | null;
  defaultOpen?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemove: () => void;
  removeLabel?: string;
  extraHeaderAction?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border transition-colors",
        open
          ? "border-border bg-card shadow-sm"
          : "border-border/60 bg-card/60 hover:border-border hover:bg-card"
      )}
    >
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {open ? (
            <ChevronDown
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden
            />
          ) : (
            <ChevronRight
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span className="truncate text-xs font-semibold text-foreground">
                {title}
              </span>
              {subtitle ? (
                <span className="truncate text-xs text-muted-foreground">
                  · {subtitle}
                </span>
              ) : null}
            </div>
            {meta || badge ? (
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                {meta ? <span>{meta}</span> : null}
                {badge ? (
                  <span className="rounded bg-muted/70 px-1.5 py-0.25 text-[10px] font-medium text-foreground/75">
                    {badge}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          {extraHeaderAction}
          {onMoveUp ? (
            <button
              type="button"
              onClick={onMoveUp}
              aria-label="Move up"
              title="Move up"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronUp className="size-3.5" aria-hidden />
            </button>
          ) : null}
          {onMoveDown ? (
            <button
              type="button"
              onClick={onMoveDown}
              aria-label="Move down"
              title="Move down"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronDown className="size-3.5" aria-hidden />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onRemove}
            aria-label={removeLabel}
            title={removeLabel}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      {open ? (
        <div className="space-y-3 border-t border-border/60 bg-background/40 px-3.5 py-3.5">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function categoryOptions(current: string | null | undefined): string[] {
  const value = current?.trim() || "Work";
  if (
    (STANDARD_EXPERIENCE_CATEGORIES as readonly string[]).includes(value)
  ) {
    return [...STANDARD_EXPERIENCE_CATEGORIES];
  }
  return [value, ...STANDARD_EXPERIENCE_CATEGORIES];
}
