import type { VisibilityState } from "@tanstack/react-table";
import { PLAYER_COLUMN_KEYS } from "./player-table-columns";

/**
 * The players table's column visibility, kept per tournament in the browser's
 * localStorage (docs/plans/jonas-swt-overwrite-remarks-age-class.md, Phase
 * B2): an optional column (age class, remarks, IDs) the arbiter switched on
 * stays on after a reload.
 *
 * Only the columns the arbiter set away from their default are stored, so a
 * default that depends on the data (the subgroup column once subgroups exist,
 * the age-class column once classes are configured) still applies to every
 * column the arbiter never touched. Unknown keys in storage are ignored.
 */

/** The localStorage key of one tournament's table. */
export function columnVisibilityStorageKey(tournamentId: string): string {
  return `openpairing.playerTable.columns.${tournamentId}`;
}

const KNOWN = new Set<string>(PLAYER_COLUMN_KEYS);

/** TanStack treats a missing key as visible. */
const isVisible = (state: VisibilityState, key: string) => state[key] ?? true;

/** The choices that differ from the defaults (what is stored). */
export function visibilityOverrides(state: VisibilityState, defaults: VisibilityState): VisibilityState {
  const out: VisibilityState = {};
  for (const key of PLAYER_COLUMN_KEYS) {
    if (isVisible(state, key) !== isVisible(defaults, key)) out[key] = isVisible(state, key);
  }
  return out;
}

/** The stored choices, or {} when there are none or they cannot be read. */
export function parseStoredVisibility(raw: string | null): VisibilityState {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: VisibilityState = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (KNOWN.has(key) && typeof value === "boolean") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The stored choices of this tournament (never throws: storage may be off). */
export function readStoredVisibility(storage: StorageLike | undefined, tournamentId: string): VisibilityState {
  try {
    return parseStoredVisibility(storage?.getItem(columnVisibilityStorageKey(tournamentId)) ?? null);
  } catch {
    return {};
  }
}

/** Store the choices that differ from the defaults (none: the entry goes). */
export function writeStoredVisibility(
  storage: StorageLike | undefined,
  tournamentId: string,
  state: VisibilityState,
  defaults: VisibilityState,
): void {
  if (!storage) return;
  const overrides = visibilityOverrides(state, defaults);
  try {
    const key = columnVisibilityStorageKey(tournamentId);
    if (Object.keys(overrides).length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(overrides));
  } catch {
    // Quota exceeded / storage disabled: the choice lasts for this page only.
  }
}

/** The browser's localStorage, or undefined (server render, blocked storage). */
export function browserStorage(): StorageLike | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
