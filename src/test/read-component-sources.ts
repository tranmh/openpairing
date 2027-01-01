/**
 * Source-text helper for tests that scan a client component's code (gating
 * expressions, i18n keys, handler wiring, …).
 *
 * The six large client components below are being split into smaller files
 * (docs/plans/maintainability-refactoring.md, Issue 5 / E3). A scan test that
 * reads only the entry file would start failing — or, worse, a negated
 * assertion would silently pass — as soon as a block moves into a sibling.
 * `readComponentSources(entry)` returns the entry file's source followed by
 * the source of every file listed for it in `COMPONENT_SOURCES`, so a test
 * keeps seeing the whole component wherever its code lives.
 *
 * Rules:
 * - When code moves out of an entry file, add the new file to the entry's list
 *   IN THE SAME COMMIT. The list is explicit on purpose: no globbing, so a test
 *   never picks up an unrelated file.
 * - The entry file always comes first, followed by the extracted files in list
 *   order, joined with a single "\n". With a one-element list the result is
 *   exactly the entry file's text.
 * - Tests that compare positions (`indexOf(a) < indexOf(b)`) or slice between
 *   two anchors only stay meaningful while both anchors live in the same file;
 *   see docs/plans/client-refactor-source-text-tests.md.
 */
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Repository root (this file lives in src/test/). */
export const REPO_ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..");

/** The entry files that the component split (E3) touches, and later components built split. */
export type ComponentEntry =
  | "src/components/pairing/pairings-view.tsx"
  | "src/components/pairing/team-pairings-view.tsx"
  | "src/components/pairing/knockout-view.tsx"
  | "src/components/tournament/player-table.tsx"
  | "src/components/tournament/tournament-form.tsx"
  | "src/components/tournament/tournament-wizard.tsx"
  | "src/components/public/push/notify-button.tsx";

/**
 * Entry file → every file (repo-relative) that holds part of that component,
 * entry first. Extend a list when code moves out of its entry file.
 */
export const COMPONENT_SOURCES: Record<ComponentEntry, readonly string[]> = {
  "src/components/pairing/pairings-view.tsx": [
    "src/components/pairing/pairings-view.tsx",
    "src/components/pairing/pairing-types.ts",
    "src/components/pairing/pairings-table.tsx",
    "src/components/pairing/player-card.tsx",
    "src/components/pairing/player-card-body.tsx",
    "src/components/pairing/round-api.ts",
    "src/components/pairing/round-logic.ts",
    "src/components/pairing/use-round-data.ts",
    "src/components/pairing/round-loader.ts",
    "src/components/pairing/result-entry.ts",
    "src/components/pairing/use-pairing-editor.ts",
    "src/components/pairing/use-generation-gate.ts",
    "src/components/pairing/use-generation-flow.ts",
    "src/components/pairing/use-round-lifecycle.ts",
    "src/components/pairing/use-result-change.ts",
    "src/components/pairing/use-color-swap.ts",
    "src/components/pairing/generation-dialogs.tsx",
    "src/components/pairing/pairings-empty-state.tsx",
    "src/components/pairing/round-selector.tsx",
    "src/components/pairing/round-toolbar.tsx",
    "src/components/pairing/manual-pairing-editor.tsx",
    "src/components/pairing/pairings-dialogs.tsx",
    // The pairing preview (Phase 5), shared by the three views.
    "src/components/pairing/use-round-preview.ts",
    "src/components/pairing/round-preview-dialog.tsx",
    "src/components/pairing/round-preview-logic.ts",
    // Shared by the three views (docs/plans/entropy-refactoring-round-2.md, Issue 4).
    "src/components/pairing/round-dialogs.tsx",
    "src/components/pairing/chess960-banner.tsx",
    // docs/plans/knockout-live-tree.md
    "src/components/pairing/quick-results.tsx",
    "src/components/pairing/board-number.tsx",
    "src/components/pairing/board-notices.tsx",
    "src/components/pairing/use-board-move.ts",
    "src/components/pairing/use-page-refresh.ts",
  ],
  // The team and knockout views were not split, but they run the shared
  // request, decision and dialog modules extracted from pairings-view.
  "src/components/pairing/team-pairings-view.tsx": [
    "src/components/pairing/team-pairings-view.tsx",
    "src/components/pairing/pairing-types.ts",
    "src/components/pairing/round-api.ts",
    "src/components/pairing/round-logic.ts",
    "src/components/pairing/generation-dialogs.tsx",
    "src/components/pairing/round-loader.ts",
    "src/components/pairing/result-entry.ts",
    "src/components/pairing/use-round-preview.ts",
    "src/components/pairing/round-preview-dialog.tsx",
    "src/components/pairing/pairings-table.tsx",
    "src/components/pairing/player-card.tsx",
    "src/components/pairing/player-card-body.tsx",
    "src/components/pairing/round-preview-logic.ts",
    // The shared hooks (docs/plans/entropy-refactoring-round-2.md, Issue 4).
    "src/components/pairing/use-round-data.ts",
    "src/components/pairing/use-generation-flow.ts",
    "src/components/pairing/use-round-lifecycle.ts",
    "src/components/pairing/round-dialogs.tsx",
    "src/components/pairing/chess960-banner.tsx",
    // docs/plans/knockout-live-tree.md
    "src/components/pairing/board-number.tsx",
    "src/components/pairing/quick-results.tsx",
    // TeamPairingsView's own pieces.
    "src/components/pairing/team-result-logic.ts",
    "src/components/pairing/team-match-card.tsx",
    "src/components/pairing/team-round-tabs.tsx",
    "src/components/pairing/team-round-toolbar.tsx",
  ],
  "src/components/pairing/knockout-view.tsx": [
    "src/components/pairing/knockout-view.tsx",
    "src/components/pairing/round-api.ts",
    "src/components/pairing/pairing-types.ts",
    "src/components/pairing/use-round-preview.ts",
    "src/components/pairing/round-preview-dialog.tsx",
    "src/components/pairing/pairings-table.tsx",
    "src/components/pairing/player-card.tsx",
    "src/components/pairing/player-card-body.tsx",
    "src/components/pairing/round-preview-logic.ts",
    "src/components/pairing/round-logic.ts",
    "src/components/pairing/result-entry.ts",
    // The shared hooks (docs/plans/entropy-refactoring-round-2.md, Issue 4).
    "src/components/pairing/use-round-lifecycle.ts",
    "src/components/pairing/use-generation-flow.ts",
    "src/components/pairing/round-dialogs.tsx",
    "src/components/pairing/chess960-banner.tsx",
    // docs/plans/knockout-live-tree.md
    "src/components/pairing/quick-results.tsx",
    "src/components/pairing/board-number.tsx",
    "src/components/pairing/board-notices.tsx",
    "src/components/pairing/use-board-move.ts",
    "src/components/pairing/use-page-refresh.ts",
    // KnockoutView's own pieces.
    "src/components/pairing/ko-bracket-logic.ts",
    "src/components/pairing/ko-round-toolbar.tsx",
    "src/components/pairing/ko-match-list.tsx",
    "src/components/pairing/ko-match-dialog.tsx",
    "src/components/pairing/ko-next-round.tsx",
    "src/components/pairing/ko-bracket-panel.tsx",
    "src/components/pairing/ko-round-games.tsx",
    "src/components/pairing/ko-start-split.tsx",
    "src/components/pairing/armageddon-bids.tsx",
  ],
  "src/components/tournament/player-table.tsx": [
    "src/components/tournament/player-table.tsx",
    "src/components/tournament/use-player-actions.ts",
    "src/components/tournament/player-table-toolbar.tsx",
    "src/components/tournament/player-table-column-defs.tsx",
    "src/components/tournament/player-table-detail-columns.tsx",
    "src/components/tournament/player-table-dialogs.tsx",
    "src/components/tournament/player-table-api.ts",
    "src/components/tournament/player-table-logic.ts",
    "src/components/tournament/player-table-sort-header.tsx",
    "src/components/tournament/player-table-types.ts",
    "src/components/tournament/player-column-visibility.ts",
  ],
  "src/components/tournament/tournament-form.tsx": [
    "src/components/tournament/tournament-form.tsx",
    "src/components/tournament/form/use-tournament-submit.ts",
    "src/components/tournament/form/tournament-submit-request.ts",
    "src/components/tournament/form/form-context.ts",
    "src/components/tournament/form/field-helpers.tsx",
    "src/components/tournament/form/general-tab.tsx",
    "src/components/tournament/form/cycles-field.tsx",
    "src/components/tournament/form/wam-game-form-field.tsx",
    "src/components/tournament/form/general-basics-section.tsx",
    "src/components/tournament/form/general-time-control-section.tsx",
    "src/components/tournament/form/general-officials-section.tsx",
    "src/components/tournament/form/general-rounds-section.tsx",
    "src/components/tournament/form/age-classes-field.tsx",
    "src/components/tournament/form/general-knockout-section.tsx",
    "src/components/tournament/form/ko-start-fields.tsx",
    "src/components/tournament/form/clock-field.tsx",
    "src/components/tournament/form/other-tab.tsx",
    "src/components/tournament/form/other-sorting-section.tsx",
    "src/components/tournament/form/other-unrated-section.tsx",
    "src/components/tournament/form/other-school-chess960-section.tsx",
    "src/components/tournament/form/other-scoring-section.tsx",
    "src/components/tournament/form/encounter-section.tsx",
    "src/components/tournament/form/match-fields.ts",
    "src/components/tournament/form/other-division-section.tsx",
    "src/components/tournament/form/lineup-rules-logic.ts",
    "src/components/tournament/form/division-squad-rules-section.tsx",
    "src/components/tournament/form/division-squad-rules-logic.ts",
    "src/components/tournament/form/team-bye-match-points-field.tsx",
    "src/components/tournament/form/other-pairing-controls-section.tsx",
    "src/components/tournament/form/self-service-tab.tsx",
    "src/components/tournament/form/self-service-online-section.tsx",
    "src/components/tournament/form/fees-section.tsx",
    "src/components/tournament/form/registration-section.tsx",
    "src/components/tournament/form/round-phases-section.tsx",
    "src/components/tournament/form/accommodations-section.tsx",
  ],
  "src/components/tournament/tournament-wizard.tsx": [
    "src/components/tournament/tournament-wizard.tsx",
    "src/components/tournament/form/wizard-steps.ts",
    "src/components/tournament/form/wizard-type-step.tsx",
    "src/components/tournament/form/wizard-format-step.tsx",
    "src/components/tournament/form/wam-game-form-field.tsx",
    "src/components/tournament/form/ko-start-fields.tsx",
    "src/components/tournament/form/wizard-scoring-step.tsx",
    "src/components/tournament/form/encounter-section.tsx",
    "src/components/tournament/form/match-fields.ts",
    "src/components/tournament/form/form-context.ts",
    "src/components/tournament/form/team-bye-match-points-field.tsx",
    "src/components/tournament/form/wizard-review.tsx",
    "src/components/tournament/form/wizard-navigation.tsx",
    "src/components/tournament/form/wizard-flow.tsx",
    "src/components/tournament/form/wizard-issues.tsx",
    "src/components/tournament/form/wizard-stages-section.tsx",
    "src/components/tournament/form/registration-section.tsx",
    "src/components/tournament/form/round-phases-section.tsx",
    "src/components/tournament/wizard-api.ts",
    "src/components/tournament/wizard-storage.ts",
    "src/components/tournament/form/field-helpers.tsx",
  ],
  // "Notify me" (docs/plans/web-push-notifications.md §6), built split from
  // the start: requests, pure decisions, hooks, the dialog, and the player
  // page's bell link (rendered by the page, not imported by the button).
  "src/components/public/push/notify-button.tsx": [
    "src/components/public/push/notify-button.tsx",
    "src/components/public/push/notify-dialog.tsx",
    "src/components/public/push/push-api.ts",
    "src/components/public/push/push-logic.ts",
    "src/components/public/push/use-push-follow.ts",
    "src/components/public/push/use-follow-selection.ts",
    "src/components/public/push/follow-player-link.tsx",
  ],
};

/**
 * Sibling modules a manifest entry imports that are NOT part of its split:
 * self-contained units that existed before it (most with their own tests),
 * which scan tests read directly by path. The manifest guard
 * (__tests__/read-component-sources.test.ts) requires every module an entry
 * reaches through in-folder imports to be listed for that entry or here, and
 * does not follow imports out of the modules listed here.
 */
export const STANDALONE_SIBLINGS: readonly string[] = [
  "src/components/pairing/add-player-panel.tsx",
  "src/components/pairing/checklist-panel.tsx",
  "src/components/pairing/encounter-list.tsx",
  "src/components/pairing/exclusion-dialog.tsx",
  // "Fill with random results" of a test copy (docs/plans/arbiter-flexibility.md
  // Phase 6), rendered by all three views: its own unit, own tests.
  "src/components/pairing/fill-random-api.ts",
  "src/components/pairing/fill-random-button.tsx",
  "src/components/pairing/fill-random-logic.ts",
  "src/components/pairing/forbidden-pairs-dialog.tsx",
  // The match editor of rounds made by hand (team and knockout views,
  // docs/plans/arbiter-flexibility.md Phase 2): its own unit, own tests.
  "src/components/pairing/match-editor-api.ts",
  "src/components/pairing/match-editor-logic.ts",
  "src/components/pairing/match-list-editor.tsx",
  "src/components/pairing/use-match-editor.ts",
  "src/components/pairing/pairing-editor-logic.ts",
  "src/components/pairing/rematch-confirm-dialog.tsx",
  "src/components/pairing/score-before.tsx",
  "src/components/pairing/sort-warning-actions.ts",
  "src/components/pairing/sort-warning-dialog.tsx",
  "src/components/pairing/tied-match-resolver.tsx",
  "src/components/pairing/unrated-lottery-dialog.tsx",
  "src/components/pairing/use-add-player-search.ts",
  "src/components/pairing/use-checklist.ts",
  "src/components/pairing/use-drag-to-reorder.ts",
  "src/components/pairing/use-rematch-warnings.ts",
  "src/components/tournament/category-config.tsx",
  "src/components/tournament/collaborators-config.tsx",
  "src/components/tournament/danger-zone.tsx",
  "src/components/tournament/description-tab.tsx",
  "src/components/tournament/event-search-field.tsx",
  "src/components/tournament/fide-mode-break-glass-dialog.tsx",
  "src/components/tournament/invite-link-panel.tsx",
  "src/components/tournament/multi-stage-flag.ts",
  "src/components/tournament/player-added-keys.ts",
  "src/components/tournament/player-form.tsx",
  "src/components/tournament/player-import-dialog.tsx",
  "src/components/tournament/player-move-dialog.tsx",
  "src/components/tournament/player-search.ts",
  "src/components/tournament/player-table-columns.ts",
  "src/components/tournament/prize-config.tsx",
  "src/components/tournament/registration-slug.ts",
  "src/components/tournament/resort-actions.ts",
  "src/components/tournament/resort-starting-rank-dialog.tsx",
  "src/components/tournament/schedule-tab.tsx",
  "src/components/tournament/stage-builder-model.ts",
  "src/components/tournament/stage-builder.tsx",
  "src/components/tournament/stage-config-fields.tsx",
  "src/components/tournament/starting-order-notice.tsx",
  "src/components/tournament/subgroup-manager.tsx",
  "src/components/tournament/tiebreak-config.tsx",
];

/** Normalise an absolute or repo-relative path to the repo-relative POSIX form. */
export function toRepoRelative(path: string): string {
  const rel = isAbsolute(path) ? relative(REPO_ROOT, path) : path;
  return rel.split("\\").join("/").replace(/^\.\//, "");
}

/** The files `readComponentSources(entry)` concatenates, entry first. */
export function componentSourceFiles(entry: string): readonly string[] {
  const key = toRepoRelative(entry);
  const files = (COMPONENT_SOURCES as Record<string, readonly string[] | undefined>)[key];
  if (!files) {
    throw new Error(
      `readComponentSources: "${key}" is not listed in COMPONENT_SOURCES (src/test/read-component-sources.ts)`,
    );
  }
  return files;
}

/**
 * The concatenated source of an entry component and the files extracted from
 * it. `entry` may be absolute or repo-relative.
 */
export function readComponentSources(entry: string): string {
  return componentSourceFiles(entry)
    .map((file) => readFileSync(resolve(REPO_ROOT, file), "utf-8"))
    .join("\n");
}

/** True when `path` (absolute or repo-relative) is a `COMPONENT_SOURCES` entry. */
export function isComponentEntry(path: string): boolean {
  return Object.prototype.hasOwnProperty.call(COMPONENT_SOURCES, toRepoRelative(path));
}

/**
 * For scan tests that loop over a mixed list of files: a manifest entry expands
 * to `readComponentSources(entry)`, any other file is read as-is.
 */
export function readScanSource(path: string): string {
  return isComponentEntry(path)
    ? readComponentSources(path)
    : readFileSync(resolve(REPO_ROOT, toRepoRelative(path)), "utf-8");
}
