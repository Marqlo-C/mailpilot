"use client";

import {
  cloneElement,
  useState,
  useTransition,
  type MouseEvent,
  type ReactElement,
} from "react";
import { useRouter } from "next/navigation";
import { CircleArrowUp, FileText, FolderGit2, X } from "lucide-react";
import { Loader } from "@/components/ui/loader";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { toast } from "sonner";
import { formatToastError } from "@/lib/utils/ui/toast-format";

import {
  applyResumeUpload,
  importGitHubProjects,
  saveMasterProfile,
  getDevCachedResumeInfo,
} from "@/app/actions/profile";
import type { DevCachedResumeMetadata } from "@/lib/profile/dev-resume-cache";
import { getDevOllamaModelOverride } from "@/components/features/settings/ai-models";
import {
  educationProgressLabel,
  formatEducationDates,
  formatEducationTitle,
  formatExperienceHeading,
  formatSchoolName,
} from "@/lib/utils/format";
import type { MasterProfileInput } from "@/lib/validations/profile.schema";
import { flattenSkillItems } from "@/lib/profile/skill-groups";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/composites/action-button";
import { ActionDialogShell } from "@/components/ui/composites/action-dialog-shell";
import { LogoFrameIcon } from "@/components/ui/logo-frame";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WaveToggle } from "@/components/ui/tactile/wave-toggle";
import {
  BULLET_ROW_CLASSNAME,
  BulletSquircle,
} from "@/components/ui/tactile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

type ResumeUploadDialogProps = {
  accountId: string;
  triggerLabel?: string;
  /** When set, opening the dialog loads this profile into the review editor. */
  initialProfile?: MasterProfileInput | null;
  triggerVariant?: "outline" | "secondary" | "default";
  triggerClassName?: string;
  /** Marks the trigger so a saved dark plate can paint before hydration. */
  railAction?: boolean;
  /** Replaces the default button. Must be a single element that can hold a ref. */
  trigger?: ReactElement<{
    onClick?: (event: MouseEvent<HTMLElement>) => void;
  }>;
  /** When true (or in development), displays developer test-run controls */
  isDev?: boolean;
};

export function ResumeUploadDialog({
  accountId,
  triggerLabel = "Upload Resume",
  initialProfile = null,
  triggerVariant = "outline",
  triggerClassName,
  railAction = false,
  trigger,
  isDev: isDevProp,
}: ResumeUploadDialogProps) {
  const router = useRouter();
  const isDev = isDevProp ?? process.env.NODE_ENV === "development";
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<MasterProfileInput | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [githubInput, setGithubInput] = useState("");
  const [overwriteAll, setOverwriteAll] = useState(false);
  const [forceReinfer, setForceReinfer] = useState(false);
  const [cachedResume, setCachedResume] =
    useState<DevCachedResumeMetadata | null>(null);
  const [useCachedResume, setUseCachedResume] = useState(false);
  const [loadingCacheInfo, setLoadingCacheInfo] = useState(false);
  const [pending, startTransition] = useTransition();
  const editMode = Boolean(initialProfile);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      if (initialProfile) {
        setDraft(initialProfile);
      }
      if (isDev) {
        setLoadingCacheInfo(true);
        void getDevCachedResumeInfo(accountId)
          .then((res) => {
            if (res.ok && res.data) {
              setCachedResume(res.data);
              if (res.data.githubHandle && !githubInput) {
                setGithubInput(res.data.githubHandle);
              }
            } else {
              setCachedResume(null);
            }
          })
          .catch(() => setCachedResume(null))
          .finally(() => setLoadingCacheInfo(false));
      }
    }
    if (!next) {
      setDraft(null);
      setSelectedFile(null);
      setGithubInput("");
      setOverwriteAll(false);
      setForceReinfer(false);
      setUseCachedResume(false);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (file) {
      setSelectedFile(file);
      setUseCachedResume(false);
    }
  }

  function handleSubmit() {
    if (!selectedFile && !(useCachedResume && cachedResume)) return;

    const formData = new FormData();
    formData.append("accountId", accountId);
    if (selectedFile) {
      formData.append("file", selectedFile);
    } else if (useCachedResume && cachedResume) {
      formData.append("useDevCachedResume", "true");
    }

    const trimmedGithub =
      githubInput.trim() ||
      (useCachedResume && cachedResume?.githubHandle
        ? cachedResume.githubHandle
        : "");
    if (trimmedGithub) {
      formData.append("githubUsername", trimmedGithub);
    }
    if (overwriteAll) {
      formData.append("overwriteAll", "true");
    }
    if (forceReinfer) {
      formData.append("forceReinfer", "true");
    }

    const devModel = getDevOllamaModelOverride();
    if (devModel) {
      formData.append("devModelOverride", devModel);
    }

    setSelectedFile(null);
    setGithubInput("");
    setOverwriteAll(false);
    setForceReinfer(false);
    setUseCachedResume(false);
    setOpen(false);

    const uploadPromise = applyResumeUpload(formData).then((res) => {
      if (!res.ok) {
        throw new Error(
          res.error || "Failed to parse and consolidate profile"
        );
      }
      router.refresh();
      return res;
    });

    toast.promise(uploadPromise, {
      loading: forceReinfer
        ? "Running fresh import…"
        : overwriteAll
          ? "Updating your profile…"
          : trimmedGithub
            ? "Updating your profile and GitHub…"
            : "Reading your resume…",
      success: "Profile updated",
      error: (err) => formatToastError(err, "Couldn't update profile"),
    });
  }

  function onSyncGitHub() {
    const handle = githubInput.trim();
    if (!handle) {
      toast.error("Enter a GitHub username or link");
      return;
    }

    const devModel = getDevOllamaModelOverride();

    startTransition(async () => {
      const toastId = toast.loading("Importing from GitHub…");
      const result = await importGitHubProjects(
        accountId,
        handle,
        devModel || undefined,
        { forceRefresh: forceReinfer }
      );
      if (!result.ok) {
        toast.error(formatToastError(result.error), { id: toastId });
        return;
      }
      const count = result.data?.imported ?? 0;
      toast.success(
        count === 1 ? "Imported 1 project" : `Imported ${count} projects`,
        { id: toastId }
      );
      router.refresh();
    });
  }

  function onSave() {
    if (!draft) return;
    startTransition(async () => {
      const toastId = toast.loading("Saving profile…");
      const result = await saveMasterProfile(accountId, draft);
      if (!result.ok) {
        toast.error(formatToastError(result.error), { id: toastId });
        return;
      }
      toast.success("Profile saved", { id: toastId });
      setOpen(false);
      setDraft(null);
      router.refresh();
    });
  }

  const canParse =
    Boolean(selectedFile) || Boolean(useCachedResume && cachedResume);

  const triggerNode = trigger ? (
    cloneElement(trigger, {
      onClick: (event: MouseEvent<HTMLElement>) => {
        trigger.props.onClick?.(event);
        if (!event.defaultPrevented) handleOpenChange(true);
      },
    })
  ) : (
    <Button
      type="button"
      variant={triggerVariant}
      size="sm"
      className={cn(
        "gap-2 [&_svg]:size-3.5 [&_svg]:shrink-0",
        triggerClassName
      )}
      data-mp-rail-action={railAction ? "" : undefined}
      onClick={() => handleOpenChange(true)}
    >
      {editMode ? null : <CircleArrowUp className="size-3.5 shrink-0" />}
      {triggerLabel}
    </Button>
  );

  return (
    <>
      {triggerNode}
      <ActionDialogShell
        open={open}
        onOpenChange={handleOpenChange}
        pending={pending}
        size="md"
        identity={{
          title: editMode ? "Edit Profile" : "Upload Resume",
          primary: "Career Profile",
          emphasize: "primary",
          logo: (
            <LogoFrameIcon
              icon={editMode ? FileText : CircleArrowUp}
              size="lg"
            />
          ),
        }}
        primaryAction={
          editMode ? (
            <ActionButton
              tone="primary"
              loading={pending}
              disabled={!draft}
              onClick={onSave}
            >
              Save Profile
            </ActionButton>
          ) : (
            <ActionButton
              tone="primary"
              loading={pending}
              disabled={!canParse}
              onClick={handleSubmit}
            >
              {pending
                ? "Updating…"
                : forceReinfer
                  ? "Run Test Import"
                  : overwriteAll
                    ? "Replace Profile"
                    : "Update Profile"}
            </ActionButton>
          )
        }
        secondaryAction={
          editMode && canParse ? (
            <ActionButton
              tone="secondary"
              disabled={pending}
              onClick={handleSubmit}
            >
              {forceReinfer
                ? "Run Test Import"
                : overwriteAll
                  ? "Replace Profile"
                  : "Update from Resume"}
            </ActionButton>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {editMode
              ? "Review your profile details below, or upload a new resume to update them."
              : "Add your latest resume to update your profile. Processing runs in the background so you can keep working."}
          </p>
          {!selectedFile && !useCachedResume ? (
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-muted/20 px-6 py-8 text-center transition-colors hover:border-border hover:bg-muted/40">
              <span className="flex size-10 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground">
                <FileText className="size-5" />
              </span>
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-foreground">
                  Choose a resume
                </p>
                <p className="text-xs text-muted-foreground">
                  PDF, Word, plain text, or ZIP
                </p>
              </div>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.zip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/zip,application/x-zip-compressed,text/plain"
                className="hidden"
                onChange={handleFileSelect}
                disabled={pending}
              />
            </label>
          ) : selectedFile ? (
            <div className="flex items-center justify-between rounded-xl border border-border/70 bg-muted/30 p-3">
              <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
                <FileText className="h-5 w-5 shrink-0 text-primary" />
                <span className="truncate text-sm font-medium">
                  {selectedFile.name}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remove file"
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                onClick={() => setSelectedFile(null)}
                disabled={pending}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : useCachedResume && cachedResume ? (
            <div className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
              <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
                <FileText className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="truncate text-sm font-medium">
                  {cachedResume.fileName}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {(cachedResume.fileSize / 1024).toFixed(1)} KB · Dev Cached
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setUseCachedResume(false);
                  setForceReinfer(false);
                }}
                disabled={pending}
                title="Remove cached file"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label
              htmlFor="github-handle"
              className="flex items-center gap-1.5 text-xs font-medium"
            >
              <FolderGit2 className="h-3.5 w-3.5 text-muted-foreground" />
              GitHub profile (optional)
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                id="github-handle"
                type="text"
                name="githubUsername"
                placeholder="Username or profile link"
                value={githubInput}
                disabled={pending}
                onChange={(e) => setGithubInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !selectedFile && !useCachedResume) {
                    e.preventDefault();
                    onSyncGitHub();
                  }
                }}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pending || !githubInput.trim()}
                onClick={onSyncGitHub}
                className="shrink-0"
              >
                {pending ? (
                  <Loader size="sm" />
                ) : (
                  <FolderGit2 className="h-4 w-4" />
                )}
                Import Projects
              </Button>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              If a GitHub link is already on your resume, we&apos;ll pick it up
              automatically.
            </p>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-xl border border-border/70 bg-card/60 px-3.5 py-3">
            <div className="space-y-0.5">
              <Label htmlFor="replace-profile" className="text-sm font-medium">
                Start fresh from this resume
              </Label>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Replaces your current profile instead of merging. A backup is
                saved in History.
              </p>
            </div>
            <WaveToggle
              id="replace-profile"
              checked={overwriteAll}
              disabled={pending}
              onCheckedChange={setOverwriteAll}
            />
          </div>

          {isDev ? (
            <div className="space-y-2.5 rounded-xl border border-dashed border-amber-500/50 bg-amber-500/5 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <Label
                      htmlFor="force-reinfer-toggle"
                      className="text-sm font-medium"
                    >
                      Fresh test run
                    </Label>
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                      DEV
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Bypasses caches to re-read your resume and repos from
                    scratch.
                  </p>
                  {cachedResume ? (
                    <p className="flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                      <span>Cached:</span>
                      <span className="font-mono">{cachedResume.fileName}</span>
                      <span>
                        ({(cachedResume.fileSize / 1024).toFixed(1)} KB)
                      </span>
                    </p>
                  ) : loadingCacheInfo ? (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <Loader size="sm" />
                      <TextShimmer>Checking dev resume cache…</TextShimmer>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground italic">
                      Upload a resume once to cache it for one-click re-runs.
                    </p>
                  )}
                </div>
                <WaveToggle
                  id="force-reinfer-toggle"
                  checked={forceReinfer}
                  disabled={pending}
                  onCheckedChange={(checked) => {
                    setForceReinfer(checked);
                    if (checked) {
                      if (cachedResume && !selectedFile) {
                        setUseCachedResume(true);
                      }
                      if (cachedResume?.githubHandle && !githubInput.trim()) {
                        setGithubInput(cachedResume.githubHandle);
                      }
                    } else {
                      if (!selectedFile) {
                        setUseCachedResume(false);
                      }
                    }
                  }}
                />
              </div>
            </div>
          ) : null}

        </div>

        {draft ? (
          <Tabs defaultValue="contact" className="mt-2">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="contact">Contact & Skills</TabsTrigger>
              <TabsTrigger value="experience">Work Bullets</TabsTrigger>
              <TabsTrigger value="projects">Projects</TabsTrigger>
              <TabsTrigger value="education">Education</TabsTrigger>
            </TabsList>
            <TabsContent value="contact" className="space-y-3 text-sm">
              <p>
                <span className="font-medium">{draft.fullName}</span> ·{" "}
                {draft.email}
              </p>
              <p className="text-muted-foreground">
                {[draft.phone, draft.location].filter(Boolean).join(" · ") ||
                  "—"}
              </p>
              {draft.summary ? <p>{draft.summary}</p> : null}
              <div className="flex flex-wrap gap-1.5">
                {flattenSkillItems(draft.skills).map((skill) => (
                  <Badge key={skill} variant="secondary">
                    {skill}
                  </Badge>
                ))}
              </div>
            </TabsContent>
            <TabsContent value="experience" className="space-y-4 text-sm">
              {draft.experiences.map((exp) => (
                <div key={`${exp.company}-${exp.role}`} className="space-y-2">
                  <p className="font-medium">
                    {formatExperienceHeading(
                      exp.role,
                      exp.company,
                      exp.location
                    )}
                  </p>
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {exp.bullets.map((b) => (
                      <li key={b.id} className={BULLET_ROW_CLASSNAME}>
                        <BulletSquircle />
                        <span className="min-w-0 flex-1">
                          {b.rawText}
                          {b.hasMetric ? (
                            <Badge variant="outline" className="ml-2">
                              metric
                            </Badge>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </TabsContent>
            <TabsContent value="projects" className="space-y-3 text-sm">
              {draft.projects.length === 0 ? (
                <p className="text-muted-foreground">No projects extracted.</p>
              ) : (
                [...draft.projects]
                  .sort((a, b) =>
                    (a.name || "").localeCompare(b.name || "", undefined, {
                      sensitivity: "base",
                    })
                  )
                  .map((p) => (
                    <div key={p.name}>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-muted-foreground">{p.description}</p>
                    </div>
                  ))
              )}
            </TabsContent>
            <TabsContent value="education" className="space-y-3 text-sm">
              {draft.education.length === 0 ? (
                <p className="text-muted-foreground">No education extracted.</p>
              ) : (
                draft.education.map((ed) => (
                  <div key={`${ed.institution}-${ed.degree}`}>
                    {formatEducationTitle(ed.degree, ed.fieldOfStudy) ? (
                      <p className="font-medium">
                        {formatEducationTitle(ed.degree, ed.fieldOfStudy)}
                      </p>
                    ) : null}
                    <p className="text-muted-foreground">
                      {formatSchoolName(ed.institution, ed.subSchool)}
                      {formatEducationDates(ed)
                        ? ` · ${formatEducationDates(ed)}`
                        : ""}
                    </p>
                    {educationProgressLabel(ed) ? (
                      <Badge variant="outline" className="mt-1 font-normal">
                        {educationProgressLabel(ed)}
                      </Badge>
                    ) : null}
                  </div>
                ))
              )}
            </TabsContent>
          </Tabs>
        ) : null}
      </ActionDialogShell>
    </>
  );
}
