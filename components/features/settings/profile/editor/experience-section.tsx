"use client";

import React, { useState } from "react";
import { Plus, X } from "lucide-react";

import { AppMenuSelect } from "@/components/ui/app-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BULLET_ROW_CLASSNAME,
  BulletSquircle,
} from "@/components/ui/tactile";
import { FieldTrailingButton } from "@/components/ui/tactile/text-field";
import { cn } from "@/lib/utils";
import {
  isWorkExperienceCategory,
  type ExperienceBullet,
  type MasterProfileUpdateInput,
  type WorkExperienceInput,
} from "@/lib/validations/profile.schema";
import {
  categoryOptions,
  detectBulletHasMetric,
  Field,
  moveListItem,
  newId,
  ProfileEntryCard,
} from "./common";

export function ExperienceEditor({
  experience,
  defaultOpen = false,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  experience: WorkExperienceInput;
  defaultOpen?: boolean;
  onChange: (next: WorkExperienceInput) => void;
  onRemove: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const [bulletDraft, setBulletDraft] = useState("");

  function addBullet() {
    const text = bulletDraft.trim();
    if (!text) return;
    const bullet: ExperienceBullet = {
      id: newId(),
      rawText: text,
      technologies: [],
      hasMetric: detectBulletHasMetric(text),
    };
    onChange({ ...experience, bullets: [...experience.bullets, bullet] });
    setBulletDraft("");
  }

  const dateRange = [
    experience.startDate?.trim(),
    experience.endDate?.trim() || (experience.startDate?.trim() ? "Present" : ""),
  ]
    .filter(Boolean)
    .join(" – ");
  const bulletCount = experience.bullets.length;

  return (
    <ProfileEntryCard
      title={experience.role.trim() || "Untitled role"}
      subtitle={experience.company.trim() || null}
      meta={
        [dateRange, experience.location?.trim()].filter(Boolean).join(" · ") ||
        null
      }
      badge={
        bulletCount > 0
          ? `${bulletCount} ${bulletCount === 1 ? "bullet" : "bullets"}`
          : null
      }
      defaultOpen={defaultOpen}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
      onRemove={onRemove}
      removeLabel="Remove experience"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Role"
          value={experience.role}
          onChange={(v) => onChange({ ...experience, role: v })}
        />
        <Field
          label="Company / Organization"
          value={experience.company}
          onChange={(v) => onChange({ ...experience, company: v })}
        />
        <Field
          label="Location"
          value={experience.location ?? ""}
          onChange={(v) => onChange({ ...experience, location: v || null })}
        />
        <div className="space-y-1.5">
          <Label className="text-[11px] font-medium text-muted-foreground">
            Category
          </Label>
          <AppMenuSelect
            surface="light"
            value={experience.category || "Work"}
            options={categoryOptions(experience.category).map((category) => ({
              value: category,
              label: category,
            }))}
            onChange={(next) =>
              onChange({ ...experience, category: next || "Work" })
            }
          />
        </div>
        <Field
          label="Start Date"
          placeholder="e.g. Jan 2022"
          value={experience.startDate}
          onChange={(v) => onChange({ ...experience, startDate: v })}
        />
        <Field
          label="End Date"
          placeholder="Present"
          value={experience.endDate ?? ""}
          onChange={(v) => onChange({ ...experience, endDate: v || null })}
        />
      </div>

      <div className="space-y-2">
        <Label className="text-[11px] font-medium text-muted-foreground">
          Highlights & Bullets
        </Label>
        {experience.bullets.length > 0 ? (
          <ul className="space-y-2">
            {experience.bullets.map((bullet) => (
              <li
                key={bullet.id}
                className={cn(
                  BULLET_ROW_CLASSNAME,
                  "items-start rounded-lg border border-border/60 bg-card px-2.5 py-2"
                )}
              >
                <BulletSquircle />
                <Input
                  multiline
                  rows={2}
                  variant="bare"
                  className="min-w-0 flex-1"
                  inputClassName="min-h-[2.25rem] resize-y text-xs leading-relaxed text-foreground"
                  value={bullet.rawText}
                  onChange={(e) => {
                    const nextText = e.target.value;
                    onChange({
                      ...experience,
                      bullets: experience.bullets.map((b) =>
                        b.id === bullet.id
                          ? {
                              ...b,
                              rawText: nextText,
                              hasMetric: detectBulletHasMetric(nextText),
                            }
                          : b
                      ),
                    });
                  }}
                />
                <button
                  type="button"
                  className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  onClick={() =>
                    onChange({
                      ...experience,
                      bullets: experience.bullets.filter(
                        (b) => b.id !== bullet.id
                      ),
                    })
                  }
                  aria-label="Remove bullet"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <Input
          placeholder="Add a highlight and press Enter…"
          value={bulletDraft}
          onChange={(e) => setBulletDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addBullet();
            }
          }}
          trailing={
            bulletDraft.trim() ? (
              <FieldTrailingButton
                aria-label="Add bullet"
                title="Add bullet"
                onClick={addBullet}
              >
                <Plus className="size-3.5" aria-hidden />
              </FieldTrailingButton>
            ) : null
          }
        />
      </div>
    </ProfileEntryCard>
  );
}

export function ExperienceSection({
  form,
  setForm,
  expandedId,
}: {
  form: MasterProfileUpdateInput;
  setForm: React.Dispatch<React.SetStateAction<MasterProfileUpdateInput>>;
  expandedId?: string | null;
}) {
  const workEntries = form.experiences
    .map((exp, index) => ({ exp, index }))
    .filter(({ exp }) => isWorkExperienceCategory(exp.category));
  const otherEntries = form.experiences
    .map((exp, index) => ({ exp, index }))
    .filter(({ exp }) => !isWorkExperienceCategory(exp.category));

  if (form.experiences.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-muted-foreground">
        No roles added yet. Use <span className="font-medium text-foreground">Add role</span> above to get started.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {workEntries.length > 0 ? (
        <div className="space-y-2">
          {otherEntries.length > 0 ? (
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Work History ({workEntries.length})
            </p>
          ) : null}
          {workEntries.map(({ exp, index }, pos) => (
            <ExperienceEditor
              key={exp.id ?? index}
              experience={exp}
              defaultOpen={Boolean(expandedId && exp.id === expandedId)}
              onMoveUp={
                pos > 0
                  ? () =>
                      setForm((f) => ({
                        ...f,
                        experiences: moveListItem(f.experiences, index, -1),
                      }))
                  : undefined
              }
              onMoveDown={
                pos < workEntries.length - 1
                  ? () =>
                      setForm((f) => ({
                        ...f,
                        experiences: moveListItem(f.experiences, index, 1),
                      }))
                  : undefined
              }
              onChange={(next) =>
                setForm((f) => ({
                  ...f,
                  experiences: f.experiences.map((e, i) =>
                    i === index ? next : e
                  ),
                }))
              }
              onRemove={() =>
                setForm((f) => ({
                  ...f,
                  experiences: f.experiences.filter((_, i) => i !== index),
                }))
              }
            />
          ))}
        </div>
      ) : null}

      {otherEntries.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Leadership, Volunteer & Other ({otherEntries.length})
          </p>
          {otherEntries.map(({ exp, index }, pos) => (
            <ExperienceEditor
              key={exp.id ?? index}
              experience={exp}
              defaultOpen={Boolean(expandedId && exp.id === expandedId)}
              onMoveUp={
                pos > 0
                  ? () =>
                      setForm((f) => ({
                        ...f,
                        experiences: moveListItem(f.experiences, index, -1),
                      }))
                  : undefined
              }
              onMoveDown={
                pos < otherEntries.length - 1
                  ? () =>
                      setForm((f) => ({
                        ...f,
                        experiences: moveListItem(f.experiences, index, 1),
                      }))
                  : undefined
              }
              onChange={(next) =>
                setForm((f) => ({
                  ...f,
                  experiences: f.experiences.map((e, i) =>
                    i === index ? next : e
                  ),
                }))
              }
              onRemove={() =>
                setForm((f) => ({
                  ...f,
                  experiences: f.experiences.filter((_, i) => i !== index),
                }))
              }
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
