"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Award,
  Briefcase,
  FolderKanban,
  GraduationCap,
  Layers,
  Pencil,
  Plus,
  Save,
  Trash2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { resetMasterProfile, updateMasterProfile } from "@/app/actions/profile";
import { ExportMasterProfileButton } from "@/components/features/profile/export-master-profile-button";
import { useSidebarCollapse } from "@/components/layout/sidebar-collapse-provider";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/composites/action-button";
import { ActionDialogShell } from "@/components/ui/composites/action-dialog-shell";
import { InlineErrorBanner } from "@/components/ui/composites/inline-error-banner";
import { RowMenuTrigger } from "@/components/ui/composites/row-menu-trigger";
import { AppMenuContent, AppMenuItem } from "@/components/ui/app-menu";
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LogoFrameIcon } from "@/components/ui/logo-frame";
import { CurvedCardDivider } from "@/components/ui/tactile/nested-settings-card";
import {
  TabCountBadge,
  tabRailInactiveTextClassName,
} from "@/components/ui/tactile/segmented-tabs";
import { BRAND_SELECTION_EDGE_BEFORE_CLASSNAME } from "@/components/ui/styles/brand-selection";
import { LIGHT_RAIL_SURFACE_BG_CLASSNAME } from "@/components/ui/styles/rail-surface";
import { SECONDARY_ACTION_BTN_CLASSNAME } from "@/components/ui/styles/secondary-action-btn";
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
  triggerLabel = "Edit Profile",
}: ManualProfileEditorProps) {
  const router = useRouter();
  const { setDraftResumeSidebarMode } = useSidebarCollapse();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setDraftResumeSidebarMode(open);
    return () => setDraftResumeSidebarMode(false);
  }, [open, setDraftResumeSidebarMode]);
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
        size="xl"
        contentClassName="h-[92vh] max-h-[92vh] w-full"
        bodyClassName="flex min-h-0 flex-col overflow-hidden p-4"
        identity={{
          title: "Edit Profile",
          primary: form.fullName.trim() || "Career Profile",
          inlinePrimary: true,
          logo: <LogoFrameIcon icon={Pencil} size="lg" />,
        }}
        showCancel
        cancelLabel={confirmMode === "discard" ? "Keep Editing" : "Cancel"}
        onCancel={
          confirmMode
            ? () => setConfirmMode(null)
            : () => handleOpenChange(false)
        }
        leadingFooter={
          isDirty && !confirmMode ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className="size-1.5 rounded-full bg-brand"
                aria-hidden
              />
              Unsaved changes
            </span>
          ) : undefined
        }
        secondaryAction={
          !confirmMode && profile ? (
            <ExportMasterProfileButton
              accountId={accountId}
              className={SECONDARY_ACTION_BTN_CLASSNAME}
            />
          ) : undefined
        }
        primaryAction={
          confirmMode === "reset" ? (
            <ActionButton
              tone="destructive"
              loading={pending}
              onClick={clearProfile}
            >
              Clear Profile
            </ActionButton>
          ) : confirmMode === "discard" ? (
            <ActionButton
              tone="destructive"
              onClick={() => {
                setConfirmMode(null);
                setOpen(false);
              }}
            >
              Discard Changes
            </ActionButton>
          ) : (
            <ActionButton
              tone="primary"
              icon={Save}
              loading={pending}
              disabled={!isDirty}
              onClick={submit}
            >
              Save Profile
            </ActionButton>
          )
        }
        overflowMenu={
          !confirmMode && profile ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <RowMenuTrigger label="More profile actions" disabled={pending} />
              </DropdownMenuTrigger>
              <AppMenuContent align="end">
                <AppMenuItem
                  className="cursor-pointer gap-2 text-[#c21f10] focus:bg-[#c21f10]/10 focus:text-[#c21f10] dark:text-[#fb6230] dark:focus:bg-[#fb6230]/10 dark:focus:text-[#fb6230]"
                  disabled={pending}
                  onClick={() => setConfirmMode("reset")}
                >
                  <Trash2 className="size-4" aria-hidden />
                  <span>Clear Profile</span>
                </AppMenuItem>
              </AppMenuContent>
            </DropdownMenu>
          ) : undefined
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
            {/* Section rail: light tab-rail plate + vertical sidebar rhythm with right-edge teal indicator */}
            <nav
              aria-label="Profile sections"
              className={cn(
                "flex shrink-0 gap-1 overflow-x-auto rounded-xl border border-border p-1.5 shadow-sm md:w-52 md:flex-col md:overflow-x-visible md:self-stretch md:pr-3",
                LIGHT_RAIL_SURFACE_BG_CLASSNAME
              )}
            >
              {sections.map((section) => {
                const Icon = section.icon;
                const active = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    data-state={active ? "active" : "inactive"}
                    onClick={() => {
                      setActiveSection(section.id);
                      setConfirmMode(null);
                    }}
                    className={cn(
                      "group relative inline-flex h-8 shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs transition-all duration-150 ease-apple-snappy motion-safe:active:scale-[0.98]",
                      active
                        ? "bg-[hsl(var(--tab-rail-light-highlight))] font-semibold text-foreground shadow-sm"
                        : cn(
                            "font-medium hover:bg-foreground/[0.06] hover:text-foreground",
                            tabRailInactiveTextClassName.light
                          ),
                      BRAND_SELECTION_EDGE_BEFORE_CLASSNAME
                    )}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Icon
                        className={cn(
                          "size-3.5 shrink-0 transition-colors",
                          active
                            ? "text-foreground"
                            : "text-foreground/50 group-hover:text-foreground"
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

            {/* Right editor card: matches NestedSettingsCard palette & curved header divider */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/70 bg-card shadow-xs">
              <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <currentSection.icon
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <span className="truncate text-sm font-semibold tracking-tight text-foreground">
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
              </div>

              <CurvedCardDivider radius={12} />

              <div className="min-h-0 flex-1 overflow-y-auto bg-muted/10 p-4">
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
            </div>
          </div>
        </div>
      </ActionDialogShell>
    </>
  );
}
