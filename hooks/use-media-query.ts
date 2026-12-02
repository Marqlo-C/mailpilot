"use client";

import { useSyncExternalStore } from "react";

/** Phones — matches the app's `max-[743px]:` / `min-[744px]:` breakpoint. */
export const PHONE_MEDIA_QUERY = "(max-width: 743px)";

/**
 * Live `matchMedia` result. False on the server and first client render, so
 * prefer CSS breakpoints for layout; use this for things CSS can't express
 * (e.g. which items exist in a menu).
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}
