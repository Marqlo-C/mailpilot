"use client";

import React, { useState } from "react";
import { Plus, SquareArrowOutUpRight, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BULLET_ROW_CLASSNAME,
  BulletSquircle,
} from "@/components/ui/tactile";
import { FieldTrailingButton } from "@/components/ui/tactile/text-field";
import { cn } from "@/lib/utils";
import type { MasterProfileUpdateInput } from "@/lib/validations/profile.schema";
import { Field, moveListItem, ProfileEntryCard } from "./common";
import { TagListEditor } from "./skills-section";

export function ProjectPointsEditor({
  description,
  bullets,
  onChange,
}: {
  description: string;
  bullets: string[];
  onChange: (next: { description: string; bullets: string[] }) => void;
}) {
  const [bulletDraft, setBulletDraft] = useState("");

  function addBullet() {
    const text = bulletDraft.trim();
    if (!text) return;
    onChange({ description, bullets: [...bullets, text] });
    setBulletDraft("");
  }

  return (
    <div className="space-y-2">
      <Label className="text-[11px] font-medium text-muted-foreground">
        Summary & Highlights
      </Label>
      <Input
        placeholder="Short one-line summary…"
        value={description}
        clearable
        onClear={() => onChange({ description: "", bullets })}
        onChange={(e) => onChange({ description: e.target.value, bullets })}
      />
      {bullets.length > 0 ? (
        <ul className="space-y-2">
          {bullets.map((bullet, bulletIndex) => (
            <li
              key={bulletIndex}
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
                value={bullet}
                onChange={(e) =>
                  onChange({
                    description,
                    bullets: bullets.map((item, i) =>
                      i === bulletIndex ? e.target.value : item
                    ),
                  })
                }
              />
              <button
                type="button"
                className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                onClick={() =>
                  onChange({
                    description,
                    bullets: bullets.filter((_, i) => i !== bulletIndex),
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
  );
}

export function ProjectsSection({
  form,
  setForm,
  expandedId,
}: {
  form: MasterProfileUpdateInput;
  setForm: React.Dispatch<React.SetStateAction<MasterProfileUpdateInput>>;
  expandedId?: string | null;
}) {
  if (form.projects.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-muted-foreground">
        No projects added yet. Use{" "}
        <span className="font-medium text-foreground">Add project</span> above
        to add one.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {form.projects.map((project, index) => (
        <ProfileEntryCard
          key={project.id ?? index}
          title={project.name.trim() || `Project ${index + 1}`}
          subtitle={project.description.trim() || null}
          badge={
            project.bullets.length > 0
              ? `${project.bullets.length} ${project.bullets.length === 1 ? "bullet" : "bullets"}`
              : null
          }
          defaultOpen={Boolean(expandedId && project.id === expandedId)}
          onMoveUp={
            index > 0
              ? () =>
                  setForm((f) => ({
                    ...f,
                    projects: moveListItem(f.projects, index, -1),
                  }))
              : undefined
          }
          onMoveDown={
            index < form.projects.length - 1
              ? () =>
                  setForm((f) => ({
                    ...f,
                    projects: moveListItem(f.projects, index, 1),
                  }))
              : undefined
          }
          onRemove={() =>
            setForm((f) => ({
              ...f,
              projects: f.projects.filter((_, i) => i !== index),
            }))
          }
          removeLabel="Remove project"
          extraHeaderAction={
            project.link ? (
              <a
                href={project.link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                title="Open link"
              >
                <SquareArrowOutUpRight className="size-3.5" aria-hidden />
              </a>
            ) : null
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Name"
              value={project.name}
              onChange={(v) =>
                setForm((f) => ({
                  ...f,
                  projects: f.projects.map((p, i) =>
                    i === index ? { ...p, name: v } : p
                  ),
                }))
              }
            />
            <Field
              label="Link"
              type="url"
              placeholder="https://…"
              value={project.link ?? ""}
              onChange={(v) =>
                setForm((f) => ({
                  ...f,
                  projects: f.projects.map((p, i) =>
                    i === index ? { ...p, link: v || null } : p
                  ),
                }))
              }
            />
          </div>
          <TagListEditor
            label="Tools & Methods"
            values={project.technologies}
            onChange={(values) =>
              setForm((f) => ({
                ...f,
                projects: f.projects.map((p, i) =>
                  i === index ? { ...p, technologies: values } : p
                ),
              }))
            }
          />
          <ProjectPointsEditor
            description={project.description}
            bullets={project.bullets}
            onChange={({ description, bullets }) =>
              setForm((f) => ({
                ...f,
                projects: f.projects.map((p, i) =>
                  i === index ? { ...p, description, bullets } : p
                ),
              }))
            }
          />
        </ProfileEntryCard>
      ))}
    </div>
  );
}
