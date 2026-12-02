"use client";

import { useCallback, useEffect, useRef, type KeyboardEvent } from "react";

const FIELD_UNDO_GROUP_MS = 400;
const FIELD_UNDO_LIMIT = 40;

/**
 * Per-field undo/redo stack for controlled `<input>` elements.
 *
 * Groups rapid typing bursts within 400ms, pushes a fresh step on external
 * replacements (e.g. AI rewrites), and consumes `Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`,
 * and `Ctrl+Y` so browser undo never leaks into sibling editors (such as TipTap).
 *
 * @param value - Current controlled string value.
 * @param setValue - State setter for the controlled input.
 * @param resetKey - Stable key whose change clears the history (e.g. active record ID).
 * @returns `onKeyDown` handler to attach to the controlled `<input>`.
 */
export function useScopedFieldUndo(
  value: string,
  setValue: (next: string) => void,
  resetKey: string
): (event: KeyboardEvent<HTMLInputElement>) => void {
  const pastRef = useRef<string[]>([]);
  const futureRef = useRef<string[]>([]);
  const lastValueRef = useRef(value);
  const lastGroupAtRef = useRef(0);
  const applyingRef = useRef(false);

  useEffect(() => {
    pastRef.current = [];
    futureRef.current = [];
    lastGroupAtRef.current = 0;
    lastValueRef.current = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    if (applyingRef.current) {
      applyingRef.current = false;
      lastValueRef.current = value;
      return;
    }
    const prev = lastValueRef.current;
    if (prev === value) return;
    const now = Date.now();
    // Group rapid typing bursts; external replacements (e.g. AI rewrite) always push a step.
    if (
      now - lastGroupAtRef.current > FIELD_UNDO_GROUP_MS ||
      pastRef.current.length === 0
    ) {
      pastRef.current = [
        ...pastRef.current.slice(-(FIELD_UNDO_LIMIT - 1)),
        prev,
      ];
    }
    lastGroupAtRef.current = now;
    futureRef.current = [];
    lastValueRef.current = value;
  }, [value]);

  return useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.altKey) return;
      const key = event.key.toLowerCase();
      const isUndo = key === "z" && !event.shiftKey;
      const isRedo =
        (key === "z" && event.shiftKey) ||
        (key === "y" && event.ctrlKey && !event.metaKey);
      if (!isUndo && !isRedo) return;

      // Always consume Cmd/Ctrl+Z so Chrome never falls through to undo sibling editors.
      event.preventDefault();
      event.stopPropagation();

      if (isUndo) {
        const prev = pastRef.current[pastRef.current.length - 1];
        if (prev === undefined) return;
        pastRef.current = pastRef.current.slice(0, -1);
        futureRef.current = [lastValueRef.current, ...futureRef.current].slice(
          0,
          FIELD_UNDO_LIMIT
        );
        lastGroupAtRef.current = 0;
        applyingRef.current = true;
        setValue(prev);
        return;
      }

      const next = futureRef.current[0];
      if (next === undefined) return;
      futureRef.current = futureRef.current.slice(1);
      pastRef.current = [
        ...pastRef.current.slice(-(FIELD_UNDO_LIMIT - 1)),
        lastValueRef.current,
      ];
      lastGroupAtRef.current = 0;
      applyingRef.current = true;
      setValue(next);
    },
    [setValue]
  );
}
