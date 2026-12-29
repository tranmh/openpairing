/**
 * Pure, client-safe href resolution for the event sibling strip (dashboard
 * and public). Kept free of server imports so the client strip component can
 * call it with the live `usePathname()` value.
 *
 * See docs/plans/dashboard-event-switcher.md.
 */

export interface ResolveSiblingHrefInput {
  /** Current URL pathname (a query string / hash, if present, is ignored). */
  pathname: string;
  /**
   * Base path(s) of the current tournament, e.g. `/tournaments/<id>`. Public
   * pages are reachable by slug AND by id, so callers may pass both aliases.
   */
  currentBase: string | readonly string[];
  /** Base path of the sibling, e.g. `/public/tournaments/<slug>`. */
  siblingBase: string;
  /**
   * Tab-level sub-paths that exist for the sibling, each `""` (overview) or
   * `"/<segment>"` (e.g. `"/pairings"`).
   */
  siblingPaths: readonly string[];
}

function stripTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

/**
 * Returns the tab-level sub-path (`"/<segment>"`) of `pathname` relative to
 * one of `bases`, `""` when the pathname is the base itself, or `null` when
 * the pathname is not under any of the bases.
 */
export function tabSubpath(
  pathname: string,
  bases: string | readonly string[],
): string | null {
  const path = stripTrailingSlash(pathname.split(/[?#]/)[0] ?? "");
  const list = typeof bases === "string" ? [bases] : bases;
  for (const raw of list) {
    const base = stripTrailingSlash(raw);
    if (path === base) return "";
    if (path.startsWith(`${base}/`)) {
      const segment = path.slice(base.length + 1).split("/")[0];
      return segment ? `/${segment}` : "";
    }
  }
  return null;
}

/**
 * Link target for a sibling pill: keep the current tab-level sub-page when the
 * sibling has it, otherwise fall back to the sibling's overview. Deeper
 * segments (e.g. `/players/<playerId>`) and the query string are dropped —
 * ids are tournament-scoped and would not exist in the sibling.
 */
export function resolveSiblingHref({
  pathname,
  currentBase,
  siblingBase,
  siblingPaths,
}: ResolveSiblingHrefInput): string {
  const sub = tabSubpath(pathname, currentBase);
  if (sub && siblingPaths.includes(sub)) return `${siblingBase}${sub}`;
  return siblingBase;
}
