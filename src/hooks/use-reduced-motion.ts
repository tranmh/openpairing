"use client";

import { useSyncExternalStore } from "react";

/** Subscribe to OS reduced-motion changes. SSR-safe (no-op without `window`). Exported for tests. */
export function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

/** Current reduced-motion preference. SSR-safe (`false` without `window`). Exported for tests. */
export function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Tracks the user's `prefers-reduced-motion` setting reactively. SSR-safe
 * (returns `false` on the server) and updates if the OS setting changes.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );
}
