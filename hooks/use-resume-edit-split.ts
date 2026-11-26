"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import type {
  GroupImperativeHandle,
  Layout,
  LayoutChangedMeta,
} from "react-resizable-panels";

import {
  DRAFT_SPLIT_PANEL_EMAIL,
  DRAFT_SPLIT_PANEL_RESUME,
} from "@/hooks/use-draft-split-pane";
import {
  RESUME_EDIT_ENTRY_LERP_MS,
  classifyResumeEditTarget,
  easeAppleSnappy,
  lerp,
} from "@/lib/resume-draft/edit-presentation";

type GroupRef = RefObject<GroupImperativeHandle | null>;

/** Tolerance (%) above the legal email floor before considering the pane un-expanded. */
const EXPANDED_EMAIL_PCT_TOLERANCE = 1;
/** First expand waits for caret; window focus/visibility heals after that. */
const EXPAND_FALLBACK_MS = 280;
/** Single-frame safety guard before restoring the pre-edit split. */
const EXIT_RESTORE_MS = 32;

function resumeEditableStillFocused(): boolean {
  const root = document.querySelector("[data-resume-draft-root]");
  return classifyResumeEditTarget(document.activeElement, root) === "editable";
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Resolve the exact legal minimum email % and resulting expanded resume width
 * so the split glide eases smoothly into the floor without slamming into a clamp.
 */
function measureExpandedSplitGeometry(
  emailMinPx: number | null,
  minSplitPct: number
): { targetEmailPct: number; expandedResumeWidthPx?: number } {
  if (typeof document === "undefined") {
    return { targetEmailPct: minSplitPct };
  }
  const groupEl = document.querySelector<HTMLElement>(
    '[data-slot="resizable-panel-group"]'
  );
  if (!groupEl) {
    return { targetEmailPct: minSplitPct };
  }
  const groupWidth = groupEl.getBoundingClientRect().width;
  if (!Number.isFinite(groupWidth) || groupWidth <= 0) {
    return { targetEmailPct: minSplitPct };
  }
  const handleEl = groupEl.querySelector<HTMLElement>(
    '[data-slot="resizable-handle"]'
  );
  const handleWidth = handleEl ? handleEl.getBoundingClientRect().width : 0;
  const available = Math.max(0, groupWidth - handleWidth);
  if (available <= 0) {
    return { targetEmailPct: minSplitPct };
  }
  const targetEmailPct =
    typeof emailMinPx === "number" &&
    Number.isFinite(emailMinPx) &&
    emailMinPx > 0
      ? Math.min(80, Math.max(0, (emailMinPx / available) * 100))
      : minSplitPct;
  const expandedResumeWidthPx = available * ((100 - targetEmailPct) / 100);
  return { targetEmailPct, expandedResumeWidthPx };
}

/**
 * While resume edit mode is active, expand resume until email hits its legal
 * floor (panel minSize), then restore the prior split on exit.
 *
 * Expand is sticky while editing: a watchdog re-applies it if a blur flicker
 * restored the split or a cancelled enter left us shrunk (alt-tab used to be
 * the only thing that healed that stuck state).
 */
export function useResumeEditSplit({
  groupRef,
  enabled,
  editMode,
  emailMinPx = null,
  minSplitPct = 20,
  onUserLayoutChanged,
  onExpanded,
}: {
  groupRef: GroupRef;
  /** Desktop split + resume attached. */
  enabled: boolean;
  editMode: boolean;
  /** Measured pixel floor of the email toolbar, when available. */
  emailMinPx?: number | null;
  /** Fallback % floor when pixel measurement hasn't landed yet. */
  minSplitPct?: number;
  /** Existing persist handler for normal user drags. */
  onUserLayoutChanged: (layout: Layout, meta: LayoutChangedMeta) => void;
  /**
   * Fires once when the expand glide begins for an edit session.
   * Passes the known final expanded resume pane width so the camera lerp
   * computes its +12% zoom target up front and runs in sync with the glide.
   */
  onExpanded?: (expandedResumeWidthPx?: number) => void;
}) {
  const savedEmailPctRef = useRef<number | null>(null);
  const wasEditModeRef = useRef(false);
  const editModeRef = useRef(editMode);
  const onExpandedRef = useRef(onExpanded);
  const emailMinPxRef = useRef(emailMinPx);
  const minSplitPctRef = useRef(minSplitPct);
  const announcedExpandRef = useRef(false);
  const userDraggingRef = useRef(false);
  const pointerDownRef = useRef(false);
  const animRafRef = useRef<number | null>(null);
  const animatingSplitRef = useRef(false);

  const cancelSplitAnim = useCallback(() => {
    if (animRafRef.current !== null) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
    animatingSplitRef.current = false;
  }, []);

  useEffect(() => {
    emailMinPxRef.current = emailMinPx;
    minSplitPctRef.current = minSplitPct;
  }, [emailMinPx, minSplitPct]);

  useEffect(() => () => cancelSplitAnim(), [cancelSplitAnim]);

  useEffect(() => {
    const onDown = () => {
      pointerDownRef.current = true;
    };
    const onUp = () => {
      pointerDownRef.current = false;
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, []);

  useEffect(() => {
    editModeRef.current = editMode;
  }, [editMode]);

  useEffect(() => {
    onExpandedRef.current = onExpanded;
  }, [onExpanded]);

  const applyExpandedLayout = useCallback((group: GroupImperativeHandle) => {
    group.setLayout({
      [DRAFT_SPLIT_PANEL_EMAIL]: 0,
      [DRAFT_SPLIT_PANEL_RESUME]: 100,
    });
  }, []);

  const animateSplitTo = useCallback(
    (
      group: GroupImperativeHandle,
      targetEmailPct: number,
      onComplete: () => void
    ) => {
      cancelSplitAnim();
      const startEmailPct = group.getLayout()[DRAFT_SPLIT_PANEL_EMAIL];
      if (
        prefersReducedMotion() ||
        typeof startEmailPct !== "number" ||
        !Number.isFinite(startEmailPct) ||
        Math.abs(targetEmailPct - startEmailPct) < 0.5
      ) {
        onComplete();
        return;
      }

      animatingSplitRef.current = true;
      const duration = RESUME_EDIT_ENTRY_LERP_MS;
      const t0 = performance.now();

      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / duration);
        const e = easeAppleSnappy(t);
        const nextEmailPct = lerp(startEmailPct, targetEmailPct, e);

        if (t >= 1) {
          animRafRef.current = null;
          animatingSplitRef.current = false;
          onComplete();
          return;
        }

        group.setLayout({
          [DRAFT_SPLIT_PANEL_EMAIL]: nextEmailPct,
          [DRAFT_SPLIT_PANEL_RESUME]: 100 - nextEmailPct,
        });
        animRafRef.current = requestAnimationFrame(tick);
      };

      animRafRef.current = requestAnimationFrame(tick);
    },
    [cancelSplitAnim]
  );

  const ensureExpanded = useCallback(
    (group: GroupImperativeHandle, announce: boolean, animate = true) => {
      if (!editModeRef.current) return;
      if (userDraggingRef.current) return;

      const { targetEmailPct, expandedResumeWidthPx } =
        measureExpandedSplitGeometry(
          emailMinPxRef.current,
          minSplitPctRef.current
        );

      const emailPct = group.getLayout()[DRAFT_SPLIT_PANEL_EMAIL];
      const needsExpand =
        typeof emailPct !== "number" ||
        !Number.isFinite(emailPct) ||
        emailPct > targetEmailPct + EXPANDED_EMAIL_PCT_TOLERANCE;

      if (needsExpand) {
        if (
          savedEmailPctRef.current === null &&
          typeof emailPct === "number" &&
          Number.isFinite(emailPct)
        ) {
          savedEmailPctRef.current = emailPct;
        }
        if (animate) {
          animateSplitTo(group, targetEmailPct, () => {
            if (!editModeRef.current) return;
            applyExpandedLayout(group);
          });
        } else {
          cancelSplitAnim();
          applyExpandedLayout(group);
        }
      }

      wasEditModeRef.current = true;

      if (announce && !announcedExpandRef.current) {
        announcedExpandRef.current = true;
        onExpandedRef.current?.(expandedResumeWidthPx);
      }
    },
    [animateSplitTo, applyExpandedLayout, cancelSplitAnim]
  );

  const onLayoutChanged = useCallback(
    (layout: Layout, meta: LayoutChangedMeta) => {
      onUserLayoutChanged(layout, meta);

      if (meta.isUserInteraction) {
        cancelSplitAnim();
        userDraggingRef.current = true;
        window.setTimeout(() => {
          userDraggingRef.current = false;
        }, 120);
        if (editModeRef.current && savedEmailPctRef.current !== null) {
          const next = layout[DRAFT_SPLIT_PANEL_EMAIL];
          if (typeof next === "number" && Number.isFinite(next)) {
            savedEmailPctRef.current = next;
          }
        }
        return;
      }

      // Skip watchdog while our own split glide is animating frames.
      if (animatingSplitRef.current) return;

      // Programmatic shrink while still editing (restore race) — snap back.
      if (!editModeRef.current || !enabled) return;
      const group = groupRef.current;
      if (!group) return;
      const { targetEmailPct } = measureExpandedSplitGeometry(
        emailMinPxRef.current,
        minSplitPctRef.current
      );
      const emailPct = layout[DRAFT_SPLIT_PANEL_EMAIL];
      if (
        typeof emailPct === "number" &&
        Number.isFinite(emailPct) &&
        emailPct > targetEmailPct + EXPANDED_EMAIL_PCT_TOLERANCE
      ) {
        applyExpandedLayout(group);
        wasEditModeRef.current = true;
      }
    },
    [applyExpandedLayout, cancelSplitAnim, enabled, groupRef, onUserLayoutChanged]
  );

  useLayoutEffect(() => {
    if (!enabled) {
      cancelSplitAnim();
      savedEmailPctRef.current = null;
      wasEditModeRef.current = false;
      announcedExpandRef.current = false;
      return;
    }

    const group = groupRef.current;
    if (!group) return;

    if (editMode) {
      // Cancel any in-flight exit glide if user re-enters edit mode mid-restore.
      cancelSplitAnim();
      const { targetEmailPct } = measureExpandedSplitGeometry(
        emailMinPxRef.current,
        minSplitPctRef.current
      );
      const current = group.getLayout()[DRAFT_SPLIT_PANEL_EMAIL];
      if (
        savedEmailPctRef.current === null &&
        typeof current === "number" &&
        Number.isFinite(current) &&
        current > targetEmailPct + EXPANDED_EMAIL_PCT_TOLERANCE
      ) {
        savedEmailPctRef.current = current;
      }

      let cancelled = false;
      let expandedOnce = false;

      const expand = (announce: boolean) => {
        if (cancelled) return;
        expandedOnce = true;
        ensureExpanded(group, announce, true);
      };

      let immediateRaf: number | null = null;
      let fallback: number | null = null;

      const onPointerUp = () => {
        window.removeEventListener("pointerup", onPointerUp, true);
        window.removeEventListener("mouseup", onPointerUp, true);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => expand(true));
        });
      };

      // When editMode activates after pointerup already fired (e.g. clicking
      // the floating Refine button or keyboard focus), expand immediately
      // instead of waiting for EXPAND_FALLBACK_MS.
      if (!pointerDownRef.current) {
        immediateRaf = requestAnimationFrame(() => {
          immediateRaf = null;
          expand(true);
        });
      } else {
        window.addEventListener("pointerup", onPointerUp, true);
        window.addEventListener("mouseup", onPointerUp, true);
        fallback = window.setTimeout(() => {
          window.removeEventListener("pointerup", onPointerUp, true);
          window.removeEventListener("mouseup", onPointerUp, true);
          expand(true);
        }, EXPAND_FALLBACK_MS);
      }

      const healFromWindow = () => {
        if (!editModeRef.current) return;
        ensureExpanded(group, false, false);
      };
      window.addEventListener("focus", healFromWindow);
      document.addEventListener("visibilitychange", healFromWindow);

      return () => {
        cancelled = true;
        if (immediateRaf !== null) cancelAnimationFrame(immediateRaf);
        if (fallback !== null) window.clearTimeout(fallback);
        window.removeEventListener("pointerup", onPointerUp, true);
        window.removeEventListener("mouseup", onPointerUp, true);
        window.removeEventListener("focus", healFromWindow);
        document.removeEventListener("visibilitychange", healFromWindow);
        // If expand never applied, leave wasEditMode false so a remount retries.
        if (!expandedOnce && !wasEditModeRef.current) {
          announcedExpandRef.current = false;
        }
      };
    }

    // Exiting — debounce; abort if focus returned to a resume editable.
    if (!editMode && wasEditModeRef.current) {
      let cancelled = false;
      const restoreTimer = window.setTimeout(() => {
        if (cancelled || editModeRef.current) return;
        if (resumeEditableStillFocused()) {
          // React state lagged behind focus — stay expanded.
          wasEditModeRef.current = true;
          const g = groupRef.current;
          if (g) ensureExpanded(g, false, false);
          return;
        }
        const restore = savedEmailPctRef.current;
        announcedExpandRef.current = false;
        if (typeof restore === "number" && Number.isFinite(restore)) {
          animateSplitTo(group, restore, () => {
            if (editModeRef.current) return;
            group.setLayout({
              [DRAFT_SPLIT_PANEL_EMAIL]: restore,
              [DRAFT_SPLIT_PANEL_RESUME]: 100 - restore,
            });
            savedEmailPctRef.current = null;
            wasEditModeRef.current = false;
          });
        } else {
          savedEmailPctRef.current = null;
          wasEditModeRef.current = false;
        }
      }, EXIT_RESTORE_MS);
      return () => {
        cancelled = true;
        window.clearTimeout(restoreTimer);
      };
    }
  }, [animateSplitTo, cancelSplitAnim, editMode, enabled, ensureExpanded, groupRef]);

  return { onLayoutChanged };
}
