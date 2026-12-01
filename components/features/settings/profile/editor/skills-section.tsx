"use client";

import React, { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldTrailingButton } from "@/components/ui/tactile/text-field";
import type { MasterProfileUpdateInput } from "@/lib/validations/profile.schema";

export function TagListEditor({
  label,
  values,
  onChange,
  hideHeading = false,
  placeholder,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  hideHeading?: boolean;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");

  function commitTags(raw: string) {
    const parts = raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      setDraft("");
      return;
    }
    const next = [...values];
    for (const part of parts) {
      if (!next.includes(part)) next.push(part);
    }
    if (next.length !== values.length) onChange(next);
    setDraft("");
  }

  return (
    <div className="space-y-2">
      {hideHeading ? null : (
        <Label className="text-[11px] font-medium text-muted-foreground">
          {label}
        </Label>
      )}
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {values.map((value) => (
            <Badge
              key={value}
              variant="secondary"
              className="gap-1 rounded-md py-0.5 pr-1 text-xs font-normal"
            >
              <span>{value}</span>
              <button
                type="button"
                className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                onClick={() => onChange(values.filter((v) => v !== value))}
                aria-label={`Remove ${value}`}
              >
                <X className="size-3" aria-hidden />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}
      <Input
        placeholder={
          placeholder ?? `Add ${label.toLowerCase()} (Enter or comma)…`
        }
        value={draft}
        onChange={(e) => {
          const val = e.target.value;
          if (val.includes(",")) {
            commitTags(val);
          } else {
            setDraft(val);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitTags(draft);
          }
        }}
        trailing={
          draft.trim() ? (
            <FieldTrailingButton
              aria-label={`Add ${label.toLowerCase()}`}
              title="Add"
              onClick={() => commitTags(draft)}
            >
              <Plus className="size-3.5" aria-hidden />
            </FieldTrailingButton>
          ) : null
        }
      />
    </div>
  );
}

export function SkillsSection({
  form,
  setForm,
}: {
  form: MasterProfileUpdateInput;
  setForm: React.Dispatch<React.SetStateAction<MasterProfileUpdateInput>>;
}) {
  if (form.skills.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-muted-foreground">
        No skill groups yet. Use{" "}
        <span className="font-medium text-foreground">Add group</span> above to
        create one.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {form.skills.map((group, index) => (
        <div
          key={`${group.label}-${index}`}
          className="space-y-3 rounded-lg border border-border/60 bg-card p-3.5 shadow-sm"
        >
          <div className="flex items-start gap-2">
            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
              <Input
                value={group.label}
                placeholder="Category name (e.g. Skills)"
                aria-label="Skill category"
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    skills: f.skills.map((item, i) =>
                      i === index ? { ...item, label: e.target.value } : item
                    ),
                  }))
                }
              />
              <Input
                value={group.parentCategory ?? ""}
                placeholder="Parent section (optional)"
                aria-label="Parent skill section"
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    skills: f.skills.map((item, i) =>
                      i === index
                        ? { ...item, parentCategory: e.target.value || null }
                        : item
                    ),
                  }))
                }
              />
            </div>
            <button
              type="button"
              aria-label="Remove skill group"
              title="Remove skill group"
              onClick={() =>
                setForm((f) => ({
                  ...f,
                  skills: f.skills.filter((_, i) => i !== index),
                }))
              }
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          </div>
          <TagListEditor
            label="skill"
            hideHeading
            values={group.items.map((item) => item.name)}
            onChange={(values) =>
              setForm((f) => ({
                ...f,
                skills: f.skills.map((item, i) => {
                  if (i !== index) return item;
                  const known = new Map(
                    item.items.map((skill) => [
                      skill.name.toLowerCase(),
                      skill.proficiency,
                    ])
                  );
                  return {
                    ...item,
                    items: values.map((name) => ({
                      name,
                      proficiency: known.get(name.toLowerCase()) ?? null,
                    })),
                  };
                }),
              }))
            }
          />
        </div>
      ))}
    </div>
  );
}
