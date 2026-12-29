"use client";

import { useSyncExternalStore } from "react";

/**
 * Returns `window.location.origin` on the client, "" during SSR.
 *
 * Uses `useSyncExternalStore` so React handles the SSR / client gap without
 * triggering the no-setState-in-effect lint rule. The store never emits
 * (origin doesn't change at runtime), so the subscribe function is a no-op.
 */
export function useOrigin(): string {
  return useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );
}
