/**
 * Server-safe model behind the per-stage tab strip.
 *
 * **Why this file exists at all.** `buildStageTabs` used to live in
 * `src/components/tournament/stage-tabs.tsx`, which carries a `"use client"`
 * directive. Four Server Components CALL it as a plain function while rendering
 * (the three public tournament pages and the arbiter's pairings page), and
 * calling an export of a client module from the server is a hard runtime error
 * ("Attempted to call buildStageTabs() from the server") — the module's exports
 * are replaced by client references in the server graph, so only *components*
 * (which React can serialize as a reference) survive the boundary. Moving the
 * pure helpers here, with NO directive, makes them real functions on both sides;
 * `stage-tabs.tsx` re-exports them so client code keeps one import site.
 *
 * The URL builders live here too, because "which query parameters survive a tab
 * click" is a decision, not markup, and it has to be identical on every surface:
 *
 * - a **stage tab** keeps the sub-view (`?view=`) and the category (`?category=`)
 *   the visitor is reading, and deliberately DROPS `?round=` — round numbering is
 *   continuous across a pipeline, so "round 5" of the qualifier does not exist in
 *   the final and carrying it over would land on an empty table;
 * - a **category chip** keeps the stage (`?stage=`) and the round, because
 *   switching category must not silently throw the visitor back to another
 *   stage's default view.
 */

/** Shape the tab builder needs from a stage — satisfied by every stage summary. */
export interface StageTabSource {
  id: string;
  name: string;
  isPlayoff: boolean;
}

export interface StageTabItem {
  /** Stage id, or the literal `"final"` for the combined-ranking tab. */
  key: string;
  label: string;
  href: string;
  /** Renders the "Stichkampf" marker after the label. */
  isPlayoff?: boolean;
}

/**
 * Build the tab items for a pipeline. `hrefFor` keeps the caller in charge of the
 * rest of its query string (`?round=`, `?category=`), which is why this does not
 * assemble URLs itself: a stage tab must never silently drop the round the visitor
 * is looking at.
 */
export function buildStageTabs(args: {
  stages: StageTabSource[];
  hrefFor: (stageKey: string) => string;
  finalLabel?: string;
}): StageTabItem[] {
  const items: StageTabItem[] = args.stages.map((stage) => ({
    key: stage.id,
    label: stage.name,
    href: args.hrefFor(stage.id),
    ...(stage.isPlayoff ? { isPlayoff: true as const } : {}),
  }));
  if (args.finalLabel) {
    items.push({
      key: "final",
      label: args.finalLabel,
      href: args.hrefFor("final"),
    });
  }
  return items;
}

/** Query-string value a link may carry. `undefined`/`null`/`""` drop the key. */
type QueryValue = string | number | undefined | null;

/**
 * `path?a=1&b=2` from an ordered parameter map, skipping empty values.
 *
 * Insertion order is preserved on purpose: these URLs appear verbatim in
 * component snapshots and e2e assertions, so a stable spelling is part of the
 * contract.
 */
export function withQuery(path: string, params: Record<string, QueryValue>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    parts.push(`${key}=${encodeURIComponent(String(value))}`);
  }
  return parts.length > 0 ? `${path}?${parts.join("&")}` : path;
}

/**
 * Href for one stage tab (M8): the stage changes, the sub-view and the category
 * the visitor is reading survive, the round resets.
 */
export function stageTabHref(args: {
  path: string;
  stageKey: string;
  /** `?view=` on the public standings landing (`standings` | `description`). */
  view?: string;
  /** `?category=` — a category is a property of the field, not of one stage. */
  category?: string;
}): string {
  return withQuery(args.path, {
    stage: args.stageKey,
    view: args.view,
    category: args.category,
  });
}

/**
 * Href for one category chip (M4): the category changes, the stage the visitor is
 * reading and the round survive. `category: undefined` is the "Gesamt" chip.
 */
export function categoryChipHref(args: {
  path: string;
  round?: number;
  category?: string;
  stage?: string;
  view?: string;
}): string {
  return withQuery(args.path, {
    round: args.round,
    category: args.category,
    stage: args.stage,
    view: args.view,
  });
}
