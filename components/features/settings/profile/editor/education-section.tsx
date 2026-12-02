"use client";

import React from "react";

import type { MasterProfileUpdateInput } from "@/lib/validations/profile.schema";
import { Field, moveListItem, ProfileEntryCard } from "./common";
import { TagListEditor } from "./skills-section";

export function EducationSection({
  form,
  setForm,
  expandedId,
}: {
  form: MasterProfileUpdateInput;
  setForm: React.Dispatch<React.SetStateAction<MasterProfileUpdateInput>>;
  expandedId?: string | null;
}) {
  if (form.education.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-muted-foreground">
        No education added yet. Use{" "}
        <span className="font-medium text-foreground">Add education</span> above
        to add one.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {form.education.map((item, index) => {
        const degreeLine = [item.degree?.trim(), item.fieldOfStudy?.trim()]
          .filter(Boolean)
          .join(" in ");
        const dates = [
          item.startDate?.trim(),
          item.graduationDate?.trim() || item.endDate?.trim(),
        ]
          .filter(Boolean)
          .join(" – ");
        return (
          <ProfileEntryCard
            key={item.id ?? index}
            title={item.institution.trim() || `Education ${index + 1}`}
            subtitle={degreeLine || null}
            meta={dates || null}
            defaultOpen={Boolean(expandedId && item.id === expandedId)}
            onMoveUp={
              index > 0
                ? () =>
                    setForm((f) => ({
                      ...f,
                      education: moveListItem(f.education, index, -1),
                    }))
                : undefined
            }
            onMoveDown={
              index < form.education.length - 1
                ? () =>
                    setForm((f) => ({
                      ...f,
                      education: moveListItem(f.education, index, 1),
                    }))
                : undefined
            }
            onRemove={() =>
              setForm((f) => ({
                ...f,
                education: f.education.filter((_, i) => i !== index),
              }))
            }
            removeLabel="Remove education"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Institution"
                value={item.institution}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    education: f.education.map((row, i) =>
                      i === index ? { ...row, institution: v } : row
                    ),
                  }))
                }
              />
              <Field
                label="School / College"
                value={item.subSchool ?? ""}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    education: f.education.map((row, i) =>
                      i === index ? { ...row, subSchool: v || null } : row
                    ),
                  }))
                }
              />
              <Field
                label="Degree"
                value={item.degree ?? ""}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    education: f.education.map((row, i) =>
                      i === index ? { ...row, degree: v || null } : row
                    ),
                  }))
                }
              />
              <Field
                label="Field of Study"
                value={item.fieldOfStudy ?? ""}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    education: f.education.map((row, i) =>
                      i === index ? { ...row, fieldOfStudy: v || null } : row
                    ),
                  }))
                }
              />
              <Field
                label="Start Date"
                value={item.startDate ?? ""}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    education: f.education.map((row, i) =>
                      i === index ? { ...row, startDate: v || null } : row
                    ),
                  }))
                }
              />
              <Field
                label="Graduation Date"
                value={item.graduationDate ?? item.endDate ?? ""}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    education: f.education.map((row, i) =>
                      i === index
                        ? {
                            ...row,
                            graduationDate: v || null,
                            endDate: v || null,
                          }
                        : row
                    ),
                  }))
                }
              />
            </div>
            <TagListEditor
              label="Relevant Coursework"
              values={item.coursework ?? []}
              onChange={(values) =>
                setForm((f) => ({
                  ...f,
                  education: f.education.map((row, i) =>
                    i === index ? { ...row, coursework: values } : row
                  ),
                }))
              }
            />
          </ProfileEntryCard>
        );
      })}
    </div>
  );
}
