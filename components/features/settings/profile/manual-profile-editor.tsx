"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Award,
  Briefcase,
  FolderKanban,
  GraduationCap,
  Layers,
  Pencil,
  Plus,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { resetMasterProfile, updateMasterProfile } from "@/app/actions/profile";
import { ExportMasterProfileButton } from "@/components/features/profile/export-master-profile-button";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/composites/action-button";
import { ActionDialogShell } from "@/components/ui/composites/action-dialog-shell";
import { ComposerPlate } from "@/components/ui/composites/composer-plate";
import { InlineErrorBanner } from "@/components/ui/composites/inline-error-banner";
import { PaneToolbarStrip } from "@/components/ui/composites/toolbar-tool-cluster";
import { LogoFrameIcon } from "@/components/ui/logo-frame";
import { TabCountBadge } from "@/components/ui/tactile/segmented-tabs";
import type { ProfileSnapshotData } from "@/components/features/settings/profile";
import { cn } from "@/lib/utils";
import {
  masterProfileSchema,
  type MasterProfileUpdateInput,
} from "@/lib/validations/profile.schema";
import {
  ContactSection,
  CredentialsSection,
  EducationSection,
  ExperienceSection,
  newId,
  profileToForm,
  ProjectsSection,
  SkillsSection,
} from "./editor";

type ProfileSectionId =
  | "personal"
  | "experience"
  | "skills"
  | "projects"
  | "education"
  | "credentials";

type ConfirmMode = "reset" | "discard" | null;

type ManualProfileEditorProps = {
  accountId: string;
  profile: ProfileSnapshotData | null;
  triggerLabel?: string;
};

export function ManualProfileEditor({
  accountId,
  profile,
  triggerLabel = "Edit Master Profile",
}: ManualProfileEditorProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [activeSection, setActiveSection] =
    useState<ProfileSectionId>("personal");
  const [confirmMode, setConfirmMode] = useState<ConfirmMode>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [form, setForm] = useState<MasterProfileUpdateInput>(() =>
    profileToForm(profile)
  );
  const [baselineJson, setBaselineJson] = useState(() =>
    JSON.stringify(profileToForm(profile))
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const isDirty = useMemo(
    () => JSON.stringify(form) !== baselineJson,
    [baselineJson, form]
  );

  function handleOpenChange(next: boolean) {
    if (!next) {
      if (pending) return;
      if (confirmMode) {
        setConfirmMode(null);
        return;
      }
      if (isDirty) {
        setConfirmMode("discard");
        return;
      }
      setOpen(false);
      return;
    }

    const fresh = profileToForm(profile);
    setForm(fresh);
    setBaselineJson(JSON.stringify(fresh));
    setActiveSection("personal");
    setExpandedId(null);
    setError(null);
    setConfirmMode(null);
    setOpen(true);
  }

  function clearProfile() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await resetMasterProfile(accountId);
        if (!res.ok) {
          setError(res.error ?? "Failed to clear profile");
          return;
        }
        toast.success("Master profile cleared");
        setConfirmMode(null);
        setOpen(false);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to clear profile");
      }
    });
  }

  function submit() {
    setError(null);
    const parsed = masterProfileSchema.safeParse(form);
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => issue.message)
        .join("; ");
      setError(message);
      return;
    }

    startTransition(async () => {
      try {
        const res = await updateMasterProfile(accountId, parsed.data);
        if (!res.ok) {
          setError(res.error ?? "Failed to save profile");
          return;
        }
        toast.success("Master profile saved");
        setConfirmMode(null);
        setOpen(false);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to save profile");
      }
    });
  }

  function handleAddForActiveSection() {
    if (activeSection === "experience") {
      const id = newId();
      setExpandedId(id);
      setForm((f) => ({
        ...f,
        experiences: [
          {
            id,
            role: "",
            company: "",
            startDate: "",
            endDate: null,
            location: null,
            bullets: [],
            category: "Work",
            displayOrder: 0,
          },
          ...f.experiences,
        ],
      }));
      return;
    }

    if (activeSection === "skills") {
      setForm((f) => ({
        ...f,
        skills: [...f.skills, { label: "", parentCategory: null, items: [] }],
      }));
      return;
    }

    if (activeSection === "projects") {
      const id = newId();
      setExpandedId(id);
      setForm((f) => ({
        ...f,
        projects: [
          {
            id,
            name: "",
            description: "",
            technologies: [],
            link: null,
            bullets: [],
          },
          ...f.projects,
        ],
      }));
      return;
    }

    if (activeSection === "education") {
      const id = newId();
      setExpandedId(id);
      setForm((f) => ({
        ...f,
        education: [
          {
            id,
            institution: "",
            subSchool: null,
            degree: null,
            fieldOfStudy: null,
            startDate: null,
            endDate: null,
            graduationDate: null,
            status: "GRADUATED",
            honors: [],
            coursework: [],
          },
          ...f.education,
        ],
      }));
    }
  }

  const credentialsCount =
    form.certifications.length + form.awards.length + form.interests.length;

  const sections: Array<{
    id: ProfileSectionId;
    label: string;
    heading: string;
    icon: LucideIcon;
    count?: number;
    addLabel?: string;
  }> = [
    {
      id: "personal",
      label: "Personal",
      heading: "Personal & Contact",
      icon: UserRound,
    },
    {
      id: "experience",
      label: "Experience",
      heading: "Work Experience",
      icon: Briefcase,
      count: form.experiences.length,
      addLabel: "Add role",
    },
    {
      id: "skills",
      label: "Skills",
      heading: "Skills",
      icon: Layers,
      count: form.skills.length,
      addLabel: "Add group",
    },
    {
      id: "projects",
      label: "Projects",
      heading: "Projects",
      icon: FolderKanban,
      count: form.projects.length,
      addLabel: "Add project",
    },
    {
      id: "education",
      label: "Education",
      heading: "Education",
      icon: GraduationCap,
      count: form.education.length,
      addLabel: "Add education",
    },
    {
      id: "credentials",
      label: "Credentials",
      heading: "Credentials & Activities",
      icon: Award,
      count: credentialsCount,
    },
  ];

  const currentSection =
    sections.find((s) => s.id === activeSection) ?? sections[0];

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 gap-1.5 px-3 text-xs font-medium [&_svg]:!size-3.5"
        onClick={() => handleOpenChange(true)}
      >
        <Pencil className="size-3.5 shrink-0 text-muted-foreground" />
        <span>{triggerLabel}</span>
      </Button>
      <ActionDialogShell
        open={open}
        onOpenChange={handleOpenChange}
        pending={pending}
        size="lg"
        contentClassName="h-[86vh] max-h-[820px] w-full"
        bodyClassName="flex min-h-0 flex-col overflow-hidden p-4"
        identity={{
          title: "Edit Profile",
          primary: form.fullName.trim() || "Master Profile",
          inlinePrimary: true,
          logo: <LogoFrameIcon icon={Pencil} size="jobCard" />,
        }}
        showCancel
        cancelLabel={confirmMode === "discard" ? "Keep editing" : "Cancel"}
        onCancel={
          confirmMode
            ? () => setConfirmMode(null)
            : () => handleOpenChange(false)
        }
        leadingFooter={
          confirmMode ? undefined : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-destructive hover:text-destructive"
                disabled={pending || !profile}
                onClick={() => setConfirmMode("reset")}
              >
                Clear profile
              </Button>
              {profile ? (
                <ExportMasterProfileButton
                  accountId={accountId}
                  variant="outline"
                />
              ) : null}
              {isDirty ? (
                <span className="inline-flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
                  <span
                    className="size-1.5 rounded-full bg-brand"
                    aria-hidden
                  />
                  Unsaved changes
                </span>
              ) : null}
            </div>
          )
        }
        primaryAction={
          confirmMode === "reset" ? (
            <ActionButton
              tone="destructive"
              loading={pending}
              onClick={clearProfile}
            >
              Clear profile
            </ActionButton>
          ) : confirmMode === "discard" ? (
            <ActionButton
              tone="destructive"
              onClick={() => {
                setConfirmMode(null);
                setOpen(false);
              }}
            >
              Discard changes
            </ActionButton>
          ) : (
            <ActionButton
              tone="primary"
              loading={pending}
              disabled={!isDirty}
              onClick={submit}
            >
              Save profile
            </ActionButton>
          )
        }
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {confirmMode === "reset" ? (
            <InlineErrorBanner>
              This will reset your profile. A backup revision is saved so you
              can restore your data from History at any time.
            </InlineErrorBanner>
          ) : confirmMode === "discard" ? (
            <InlineErrorBanner>
              You have unsaved changes. Discard them or continue editing.
            </InlineErrorBanner>
          ) : null}
          {error ? <InlineErrorBanner>{error}</InlineErrorBanner> : null}

          <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
            {/* Section rail: scrollable horizontal pills on mobile, vertical sidebar on md+ */}
            <nav
              aria-label="Profile sections"
              className="flex shrink-0 gap-1 overflow-x-auto pb-1 md:w-48 md:flex-col md:overflow-x-visible md:pb-0"
            >
              {sections.map((section) => {
                const Icon = section.icon;
                const active = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(section.id);
                      setConfirmMode(null);
                    }}
                    className={cn(
                      "inline-flex shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors",
                      active
                        ? "bg-accent text-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Icon
                        className={cn(
                          "size-3.5 shrink-0",
                          active ? "text-brand" : "text-muted-foreground"
                        )}
                        aria-hidden
                      />
                      <span className="truncate">{section.label}</span>
                    </span>
                    {typeof section.count === "number" ? (
                      <TabCountBadge count={section.count} />
                    ) : null}
                  </button>
                );
              })}
            </nav>

            <ComposerPlate className="min-h-0 flex-1">
              <PaneToolbarStrip className="justify-between py-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {currentSection.heading}
                  </span>
                  {typeof currentSection.count === "number" ? (
                    <TabCountBadge count={currentSection.count} />
                  ) : null}
                </div>
                {currentSection.addLabel ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 px-2.5 text-xs"
                    disabled={pending}
                    onClick={handleAddForActiveSection}
                  >
                    <Plus className="size-3.5" aria-hidden />
                    <span>{currentSection.addLabel}</span>
                  </Button>
                ) : null}
              </PaneToolbarStrip>

              <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
                {activeSection === "personal" ? (
                  <ContactSection form={form} setForm={setForm} />
                ) : activeSection === "experience" ? (
                  <ExperienceSection
                    form={form}
                    setForm={setForm}
                    expandedId={expandedId}
                  />
                ) : activeSection === "skills" ? (
                  <SkillsSection form={form} setForm={setForm} />
                ) : activeSection === "projects" ? (
                  <ProjectsSection
                    form={form}
                    setForm={setForm}
                    expandedId={expandedId}
                  />
                ) : activeSection === "education" ? (
                  <EducationSection
                    form={form}
                    setForm={setForm}
                    expandedId={expandedId}
                  />
                ) : (
                  <CredentialsSection form={form} setForm={setForm} />
                )}
              </div>
            </ComposerPlate>
          </div>
        </div>
      </ActionDialogShell>
    </>
  );
}
