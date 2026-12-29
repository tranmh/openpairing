import type { KioskView } from "@/lib/kiosk/parse-config";

/**
 * The snapshot variants this bundle can draw, per view (open issues A12,
 * review finding 4). The snapshot JSON can grow a variant (as `grouped` was
 * added); a kiosk tab still running an older bundle must not crash on it.
 * Views whose snapshot has no `variant` union are not checked.
 */
const KNOWN_VARIANTS: Partial<Record<string, readonly string[]>> = {
  standings: ["individual", "team", "wam", "grouped"],
  "team-standings": ["individual", "team", "wam", "grouped"],
  crosstable: ["individual", "team", "grouped"],
  matchday: ["matchday", "empty", "unsupported"],
};

/** Whether this bundle knows the shape of `snapshot` for `view`. */
export function isKnownSnapshot(view: KioskView, snapshot: unknown): boolean {
  if (view.kind !== "builtin") return true;
  const known = KNOWN_VARIANTS[view.token];
  if (!known) return true;
  const variant = (snapshot as { variant?: unknown } | null)?.variant;
  return typeof variant === "string" && known.includes(variant);
}

/** sessionStorage key: a reload for an unknown snapshot was already tried in this tab. */
export const RELOAD_MARKER = "kiosk-reload-attempted";

interface ReloadWindow {
  location: { reload(): void };
  sessionStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}

/**
 * An unknown snapshot is on show: reload the page once (a newer bundle knows
 * the shape). The marker survives the reload, so a reload that did not help
 * leaves the notice on the screen instead of looping.
 */
export function reloadOnceForUnknownSnapshot(win: ReloadWindow): void {
  try {
    if (win.sessionStorage.getItem(RELOAD_MARKER)) return;
    win.sessionStorage.setItem(RELOAD_MARKER, "1");
  } catch {
    // No storage (private mode): never reload, the notice stays.
    return;
  }
  win.location.reload();
}

/** A known snapshot is on show again: the next unknown one may reload once more. */
export function clearReloadMarker(win: ReloadWindow): void {
  try {
    win.sessionStorage.removeItem(RELOAD_MARKER);
  } catch {
    // No storage: nothing to clear.
  }
}
