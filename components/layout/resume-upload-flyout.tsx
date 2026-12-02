"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleArrowUp, FileText, FolderGit2, X } from "lucide-react";
import { Loader } from "@/components/ui/loader";
import { toast } from "sonner";
import { formatToastError } from "@/lib/utils/ui/toast-format";

import {
  applyResumeUpload,
  getDevCachedResumeInfo,
  importGitHubProjects,
} from "@/app/actions/profile";
import { FLYOUT_LABEL_CLASS } from "@/components/layout/sidebar-flyout-chrome";
import { getDevOllamaModelOverride } from "@/components/features/settings/ai-models";
import { Input } from "@/components/ui/input";
import { FieldTrailingButton } from "@/components/ui/tactile/text-field";
import { WaveToggle } from "@/components/ui/tactile/wave-toggle";
import type { DevCachedResumeMetadata } from "@/lib/profile/dev-resume-cache";
import { cn } from "@/lib/utils";

const FILE_ACCEPT =
  ".pdf,.docx,.txt,.zip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/zip,application/x-zip-compressed,text/plain";

const PRIMARY_BTN_CLASS =
  "inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[hsl(var(--sidebar-highlight))] px-3 text-[13px] font-medium text-[#e4f7f3] transition-colors hover:bg-white/15 disabled:pointer-events-none disabled:opacity-40";

/**
 * Compact sidebar flyout — same staging choices as {@link ResumeUploadDialog}.
 */
export function ResumeUploadFlyout({ accountId }: { accountId: string }) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDev = process.env.NODE_ENV === "development";
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [githubInput, setGithubInput] = useState("");
  const [overwriteAll, setOverwriteAll] = useState(false);
  const [forceReinfer, setForceReinfer] = useState(false);
  const [cachedResume, setCachedResume] =
    useState<DevCachedResumeMetadata | null>(null);
  const [useCachedResume, setUseCachedResume] = useState(false);
  const [loadingCacheInfo, setLoadingCacheInfo] = useState(isDev);
  const [pending, startTransition] = useTransition();
  const [prevAccountId, setPrevAccountId] = useState(accountId);

  if (prevAccountId !== accountId) {
    setPrevAccountId(accountId);
    if (isDev) {
      setLoadingCacheInfo(true);
    }
  }

  useEffect(() => {
    if (!isDev) return;
    let cancelled = false;
    void getDevCachedResumeInfo(accountId)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.data) {
          setCachedResume(res.data);
          if (res.data.githubHandle) {
            setGithubInput((current) => current || res.data!.githubHandle || "");
          }
        } else {
          setCachedResume(null);
        }
      })
      .catch(() => {
        if (!cancelled) setCachedResume(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingCacheInfo(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, isDev]);

  function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    setSelectedFile(file);
    setUseCachedResume(false);
  }

  function clearStagedFile() {
    setSelectedFile(null);
    setUseCachedResume(false);
    setForceReinfer(false);
  }

  function resetForm() {
    setSelectedFile(null);
    setGithubInput("");
    setOverwriteAll(false);
    setForceReinfer(false);
    setUseCachedResume(false);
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

    const wasForce = forceReinfer;
    const wasOverwrite = overwriteAll;
    resetForm();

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
      loading: wasForce
        ? "Running fresh import…"
        : wasOverwrite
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

  const canSubmit = Boolean(
    selectedFile || (useCachedResume && cachedResume)
  );

  return (
    <div className="flex w-72 flex-col gap-3 p-2" data-dnd-ignore="">
      <div className="space-y-1 px-0.5">
        <p className="text-[13px] font-semibold text-[#e4f7f3]">Upload Resume</p>
        <p className="text-[11px] leading-snug text-[#e4f7f3]/55">
          Updates your profile in the background.
        </p>
      </div>

      {!selectedFile && !useCachedResume ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-3 py-4 text-center transition-colors hover:border-white/25 hover:bg-white/[0.06] disabled:opacity-50"
        >
          <FileText className="size-5 text-[#e4f7f3]/60" aria-hidden />
          <span className="text-[12px] font-medium text-[#e4f7f3]/90">
            Choose a resume
          </span>
          <span className="text-[10px] text-[#e4f7f3]/45">
            PDF, Word, plain text, or ZIP
          </span>
        </button>
      ) : selectedFile ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2">
          <FileText className="size-4 shrink-0 text-brand" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-[#e4f7f3]">
              {selectedFile.name}
            </p>
            <p className="text-[10px] text-[#e4f7f3]/45">
              {(selectedFile.size / 1024).toFixed(1)} KB
            </p>
          </div>
          <button
            type="button"
            title="Clear file"
            aria-label="Clear file"
            disabled={pending}
            onClick={clearStagedFile}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[#e4f7f3]/55 transition-colors hover:bg-white/10 hover:text-[#e4f7f3] disabled:opacity-40"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : useCachedResume && cachedResume ? (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/10 px-2.5 py-2">
          <FileText
            className="size-4 shrink-0 text-amber-400"
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-[#e4f7f3]">
              {cachedResume.fileName}
            </p>
            <p className="text-[10px] text-amber-400/80">
              {(cachedResume.fileSize / 1024).toFixed(1)} KB · Dev cached
            </p>
          </div>
          <button
            type="button"
            title="Clear cached file"
            aria-label="Clear cached file"
            disabled={pending}
            onClick={clearStagedFile}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[#e4f7f3]/55 transition-colors hover:bg-white/10 hover:text-[#e4f7f3] disabled:opacity-40"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept={FILE_ACCEPT}
        className="hidden"
        onChange={handleFileSelect}
        disabled={pending}
      />

      <div className="space-y-1.5">
        <label htmlFor="sidebar-github-handle" className={FLYOUT_LABEL_CLASS}>
          GitHub profile (optional)
        </label>
        <Input
          id="sidebar-github-handle"
          variant="sidebar"
          type="text"
          leadingIcon={FolderGit2}
          clearable
          onClear={() => setGithubInput("")}
          autoComplete="off"
          value={githubInput}
          disabled={pending}
          placeholder="Username or profile link"
          onChange={(event) => setGithubInput(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !selectedFile &&
              !useCachedResume
            ) {
              event.preventDefault();
              onSyncGitHub();
            }
          }}
          trailing={
            <FieldTrailingButton
              tone="sidebar"
              aria-label="Import GitHub projects only"
              title="Import GitHub projects only"
              disabled={pending || !githubInput.trim()}
              onClick={onSyncGitHub}
            >
              {pending ? (
                <Loader size="sm" className="text-[#e4f7f3]/80" aria-hidden />
              ) : (
                <FolderGit2 className="size-3.5" aria-hidden />
              )}
            </FieldTrailingButton>
          }
        />
      </div>

      <div className="flex items-start justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.02] px-2.5 py-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-[12px] font-medium text-[#e4f7f3]/90">
            Start fresh from this resume
          </p>
          <p className="text-[10px] leading-snug text-[#e4f7f3]/50">
            Replaces your profile instead of merging. A backup is saved in History.
          </p>
        </div>
        <WaveToggle
          id="sidebar-replace-profile"
          checked={overwriteAll}
          disabled={pending}
          variant="dark"
          onCheckedChange={setOverwriteAll}
          aria-label="Start fresh from this resume"
        />
      </div>

      {isDev ? (
        <div className="space-y-2 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 px-2.5 py-2 dark:border-amber-500/30">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5">
                <p className="text-[12px] font-medium text-[#e4f7f3]/90">
                  Fresh test run
                </p>
                <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-300">
                  Dev
                </span>
              </div>
              <p className="text-[10px] leading-snug text-[#e4f7f3]/50">
                Bypasses caches to re-read your resume and repos from scratch.
              </p>
              {cachedResume ? (
                <p className="truncate text-[10px] font-medium text-amber-400/90">
                  Cached: {cachedResume.fileName}
                </p>
              ) : loadingCacheInfo ? (
                <p className="text-[10px] text-[#e4f7f3]/45">
                  Checking cached resume…
                </p>
              ) : (
                <p className="text-[10px] italic text-[#e4f7f3]/40">
                  Upload once to reuse for quick test runs.
                </p>
              )}
            </div>
            <WaveToggle
              id="sidebar-force-reinfer"
              checked={forceReinfer}
              disabled={pending}
              variant="dark"
              aria-label="Fresh test run"
              onCheckedChange={(checked) => {
                setForceReinfer(checked);
                if (checked) {
                  if (cachedResume && !selectedFile) {
                    setUseCachedResume(true);
                  }
                  if (cachedResume?.githubHandle && !githubInput.trim()) {
                    setGithubInput(cachedResume.githubHandle);
                  }
                } else if (!selectedFile) {
                  setUseCachedResume(false);
                }
              }}
            />
          </div>
        </div>
      ) : null}

      <button
        type="button"
        disabled={!canSubmit || pending}
        onClick={handleSubmit}
        className={PRIMARY_BTN_CLASS}
      >
        {pending ? (
          <Loader size="sm" aria-hidden />
        ) : (
          <CircleArrowUp className="size-3.5" aria-hidden />
        )}
        {forceReinfer
          ? "Run Test Import"
          : overwriteAll
            ? "Replace Profile"
            : "Update Profile"}
      </button>
    </div>
  );
}
