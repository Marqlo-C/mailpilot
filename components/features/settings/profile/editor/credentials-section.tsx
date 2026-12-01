"use client";

import React, { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { MasterProfileUpdateInput } from "@/lib/validations/profile.schema";
import { Field, ProfileEntryCard } from "./common";
import { TagListEditor } from "./skills-section";

export function CredentialsSection({
  form,
  setForm,
}: {
  form: MasterProfileUpdateInput;
  setForm: React.Dispatch<React.SetStateAction<MasterProfileUpdateInput>>;
}) {
  const [expandedCertIndex, setExpandedCertIndex] = useState<number | null>(
    null
  );
  const [expandedAwardIndex, setExpandedAwardIndex] = useState<number | null>(
    null
  );

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Certifications & Licenses ({form.certifications.length})
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => {
              const nextIndex = form.certifications.length;
              setExpandedCertIndex(nextIndex);
              setForm((f) => ({
                ...f,
                certifications: [
                  ...f.certifications,
                  { name: "", issuer: null, date: null, url: null },
                ],
              }));
            }}
          >
            <Plus className="size-3.5" aria-hidden />
            <span>Add certification</span>
          </Button>
        </div>
        {form.certifications.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border/60 py-4 text-center text-xs text-muted-foreground">
            No certifications listed.
          </p>
        ) : (
          <div className="space-y-2">
            {form.certifications.map((item, index) => (
              <ProfileEntryCard
                key={`cert-${index}`}
                title={item.name.trim() || `Certification ${index + 1}`}
                subtitle={item.issuer?.trim() || null}
                meta={item.date?.trim() || null}
                defaultOpen={expandedCertIndex === index}
                onRemove={() =>
                  setForm((f) => ({
                    ...f,
                    certifications: f.certifications.filter(
                      (_, i) => i !== index
                    ),
                  }))
                }
                removeLabel="Remove certification"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Name"
                    value={item.name}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        certifications: f.certifications.map((row, i) =>
                          i === index ? { ...row, name: v } : row
                        ),
                      }))
                    }
                  />
                  <Field
                    label="Issuer"
                    value={item.issuer ?? ""}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        certifications: f.certifications.map((row, i) =>
                          i === index ? { ...row, issuer: v || null } : row
                        ),
                      }))
                    }
                  />
                  <Field
                    label="Date"
                    value={item.date ?? ""}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        certifications: f.certifications.map((row, i) =>
                          i === index ? { ...row, date: v || null } : row
                        ),
                      }))
                    }
                  />
                  <Field
                    label="URL"
                    type="url"
                    placeholder="https://…"
                    value={item.url ?? ""}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        certifications: f.certifications.map((row, i) =>
                          i === index ? { ...row, url: v || null } : row
                        ),
                      }))
                    }
                  />
                </div>
              </ProfileEntryCard>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Honors & Awards ({form.awards.length})
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => {
              const nextIndex = form.awards.length;
              setExpandedAwardIndex(nextIndex);
              setForm((f) => ({
                ...f,
                awards: [
                  ...f.awards,
                  {
                    title: "",
                    issuer: null,
                    date: null,
                    description: null,
                  },
                ],
              }));
            }}
          >
            <Plus className="size-3.5" aria-hidden />
            <span>Add honor</span>
          </Button>
        </div>
        {form.awards.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border/60 py-4 text-center text-xs text-muted-foreground">
            No honors or awards listed.
          </p>
        ) : (
          <div className="space-y-2">
            {form.awards.map((item, index) => (
              <ProfileEntryCard
                key={`award-${index}`}
                title={item.title.trim() || `Honor ${index + 1}`}
                subtitle={item.issuer?.trim() || null}
                meta={item.date?.trim() || null}
                defaultOpen={expandedAwardIndex === index}
                onRemove={() =>
                  setForm((f) => ({
                    ...f,
                    awards: f.awards.filter((_, i) => i !== index),
                  }))
                }
                removeLabel="Remove honor"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Title"
                    value={item.title}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        awards: f.awards.map((row, i) =>
                          i === index ? { ...row, title: v } : row
                        ),
                      }))
                    }
                  />
                  <Field
                    label="Issuer"
                    value={item.issuer ?? ""}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        awards: f.awards.map((row, i) =>
                          i === index ? { ...row, issuer: v || null } : row
                        ),
                      }))
                    }
                  />
                  <Field
                    label="Date"
                    value={item.date ?? ""}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        awards: f.awards.map((row, i) =>
                          i === index ? { ...row, date: v || null } : row
                        ),
                      }))
                    }
                  />
                  <Field
                    label="Description"
                    value={item.description ?? ""}
                    onChange={(v) =>
                      setForm((f) => ({
                        ...f,
                        awards: f.awards.map((row, i) =>
                          i === index ? { ...row, description: v || null } : row
                        ),
                      }))
                    }
                  />
                </div>
              </ProfileEntryCard>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 rounded-lg border border-border/60 bg-card p-3.5 shadow-sm">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Activities & Interests ({form.interests.length})
        </p>
        <TagListEditor
          label="activity or interest"
          hideHeading
          placeholder="Add an activity or interest (Enter or comma)…"
          values={form.interests}
          onChange={(interests) => setForm((f) => ({ ...f, interests }))}
        />
      </div>
    </div>
  );
}
