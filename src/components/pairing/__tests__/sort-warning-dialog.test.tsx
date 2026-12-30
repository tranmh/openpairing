import { describe, test, expect, vi } from "vitest";
import type { ReactElement } from "react";

// The dialog's own prop -> content mapping. Its callers (the three pairing
// views showing the dialog instead of a toast on 409 PARTICIPANTS_NOT_SORTED)
// are driven in view-behaviour/{pairings-view,team-view,knockout-view}.test.tsx
// and use-generation-flow.test.ts.
//
// The component's only hook is useTranslations. The project-wide mock (see
// src/test/setup-intl.ts) drops interpolation params, so we override it
// locally to append them (JSON-stringified) — needed to observe the
// `{ teams: boardTeams }` join and the `{ criterion }` label. Same direct-call
// technique as pairings-checklist.test.tsx: no ReactDOM render (this project has no jsdom).
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) =>
    `${namespace}.${key}${params ? ` ${JSON.stringify(params)}` : ""}`,
}));

import {
  SortWarningDialog,
  sortCriterionOverride,
  sortWarningFromResponse,
  type SortWarningState,
  type SortWarningViolations,
} from "../sort-warning-dialog";

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join(" ");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return flatten(props?.children);
  }
  return "";
}

/** Collect every element's props in tree order. */
function allProps(node: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => allProps(n, out));
    return out;
  }
  const el = node as ReactElement<Record<string, unknown>>;
  if ("props" in el && el.props) {
    out.push(el.props);
    allProps(el.props.children, out);
  }
  return out;
}

const noop = () => {};

function state(
  violations: SortWarningViolations,
  extra: Partial<SortWarningState> = {},
): SortWarningState {
  return {
    violations,
    criterion: "NATIONAL_RATING",
    fideRatingType: "FIDE_STANDARD",
    fideRelevant: false,
    fideModeActive: false,
    selectedCriterion: "NATIONAL_RATING",
    ...extra,
  };
}

function render(
  warning: SortWarningState | null,
  working = false,
  canChangeCriterion = true,
) {
  return SortWarningDialog({
    open: true,
    onOpenChange: noop,
    warning,
    canChangeCriterion,
    onSelectedCriterionChange: noop,
    onSortAndContinue: noop,
    onContinueAnyway: noop,
    working,
  });
}

const findSelect = (out: unknown) =>
  allProps(out).find((p) => "items" in p && "onValueChange" in p);

describe("SortWarningDialog", () => {
  test("renders nothing when there is no warning", () => {
    expect(render(null)).toBeNull();
  });

  test("players-not-sorted violation shows the auto-fix button", () => {
    const text = flatten(render(state({ players: true })));
    expect(text).toContain("pairing.playersNotSorted");
    // hasAutoFixable = true for a `players` violation → sort button rendered.
    expect(text).toContain("pairing.sortNowAndContinue");
  });

  test("teamOrder violation also shows the auto-fix button", () => {
    const text = flatten(render(state({ teamOrder: true })));
    expect(text).toContain("pairing.teamOrderNotSorted");
    expect(text).toContain("pairing.sortNowAndContinue");
  });

  test("board-order-only violation has no auto-fix (arbiter must reorder boards manually)", () => {
    const text = flatten(
      render(state({ boardOrder: [{ teamId: "t1", teamName: "Alpha" }] })),
    );
    // hasAutoFixable is false when only boardOrder is set — the sort button
    // must not appear (there's nothing an automatic "sort" can fix here).
    expect(text).not.toContain("pairing.sortNowAndContinue");
    expect(text).not.toContain("pairing.sortBy");
    expect(text).toContain("pairing.boardOrderNotSorted");
    expect(text).toContain("pairing.boardOrderFixHint");
  });

  test("board-order violation lists every affected team name, comma-joined", () => {
    const text = flatten(
      render(
        state({
          boardOrder: [
            { teamId: "t1", teamName: "Alpha" },
            { teamId: "t2", teamName: "Beta" },
          ],
        }),
      ),
    );
    expect(text).toContain("Alpha, Beta");
  });

  test("working=true shows the sorting-in-progress label instead of the idle label", () => {
    const text = flatten(render(state({ players: true }), true));
    expect(text).toContain("pairing.sorting");
    expect(text).not.toContain("pairing.sortNowAndContinue");
  });

  test("every interactive control is disabled while working", () => {
    const flags = allProps(render(state({ players: true }), true))
      .map((p) => p.disabled)
      .filter((d): d is boolean => typeof d === "boolean");
    // Cancel, continue anyway, the select and sort-now — all disabled.
    expect(flags.length).toBeGreaterThanOrEqual(3);
    expect(flags.every(Boolean)).toBe(true);
  });

  test("no violations flags at all still renders the continueAnyway action only", () => {
    const text = flatten(render(state({})));
    expect(text).toContain("pairing.continueAnyway");
    expect(text).not.toContain("pairing.sortNowAndContinue");
  });

  // ─── D1: which criterion ────────────────────────────────────────────────

  test("names the criterion the order was checked against (tournament setting)", () => {
    const text = flatten(render(state({ players: true }, { criterion: "RATING_MAX", selectedCriterion: "RATING_MAX" })));
    expect(text).toContain("pairing.sortCriterionChecked");
    // The criterion label is resolved via the sortingDisplay namespace with the
    // tournament's FIDE list type, then interpolated.
    expect(text).toContain("sortingDisplay.RATING_MAX");
    expect(text).toContain("FIDE_STANDARD");
  });

  test("offers a 'sort by' select listing all seven rating criteria, the tournament's marked", () => {
    const props = allProps(render(state({ players: true })));
    const select = props.find((p) => "items" in p && "onValueChange" in p) as
      | { value: string; items: Record<string, string> }
      | undefined;
    expect(select).toBeDefined();
    expect(select!.value).toBe("NATIONAL_RATING");
    expect(Object.keys(select!.items)).toHaveLength(7);
    expect(select!.items.NATIONAL_RATING).toContain("pairing.sortByTournamentSetting");
    expect(select!.items.INTERNATIONAL_RATING).not.toContain("pairing.sortByTournamentSetting");
  });

  // R1: changing the criterion is a config change — OPERATIONS collaborators
  // still see which criterion applies and can sort by it, but get no select.
  test("without config access: criterion named, no 'sort by' select, sort-now still offered", () => {
    const out = render(state({ players: true }), false, false);
    const text = flatten(out);
    expect(text).toContain("pairing.sortCriterionChecked");
    expect(text).not.toContain("pairing.sortBy");
    expect(findSelect(out)).toBeUndefined();
    expect(text).toContain("pairing.sortNowAndContinue");
  });

  test("with config access the select is shown", () => {
    expect(findSelect(render(state({ players: true }), false, true))).toBeDefined();
  });

  // ─── FIDE flag ──────────────────────────────────────────────────────────

  test("fideRelevant + order violation → destructive 'not FIDE-conform' notice", () => {
    const out = render(state({ players: true }, { fideRelevant: true }));
    const text = flatten(out);
    expect(text).toContain("pairing.notFideConformNotice");
    expect(text).not.toContain("pairing.continueAnywayNote");
    const notice = allProps(out).find((p) => p["data-testid"] === "sort-warning-fide-notice");
    expect(notice?.role).toBe("alert");
  });

  test("not fideRelevant (e.g. RR, WAM) → neutral note, no FIDE notice", () => {
    const text = flatten(render(state({ players: true }, { fideRelevant: false })));
    expect(text).toContain("pairing.continueAnywayNote");
    expect(text).not.toContain("pairing.notFideConformNotice");
  });

  test("Swiss-team board-order-only violation is not a FIDE matter → neutral note", () => {
    const text = flatten(
      render(state({ boardOrder: [{ teamId: "t", teamName: "T" }] }, { fideRelevant: true })),
    );
    expect(text).toContain("pairing.continueAnywayNote");
    expect(text).not.toContain("pairing.notFideConformNotice");
  });

  test("FIDE mode active: continue anyway is disabled and explained", () => {
    const out = render(state({ players: true }, { fideRelevant: true, fideModeActive: true }));
    expect(flatten(out)).toContain("pairing.fideModeBlocksContinue");
    const continueBtn = allProps(out).find(
      (p) => flatten(p.children) === "pairing.continueAnyway",
    );
    expect(continueBtn?.disabled).toBe(true);
  });
});

describe("sortWarningFromResponse / sortCriterionOverride", () => {
  test("reads criterion + FIDE flags from the 409 payload and preselects the criterion", () => {
    const s = sortWarningFromResponse({
      code: "PARTICIPANTS_NOT_SORTED",
      violations: { players: true },
      criterion: "INT_THEN_NAT_RATING",
      fideRatingType: "FIDE_RAPID",
      fideRelevant: true,
      fideModeActive: false,
    });
    expect(s).toEqual({
      violations: { players: true },
      criterion: "INT_THEN_NAT_RATING",
      fideRatingType: "FIDE_RAPID",
      fideRelevant: true,
      fideModeActive: false,
      selectedCriterion: "INT_THEN_NAT_RATING",
    });
  });

  test("an older payload without criterion falls back to the default criterion", () => {
    const s = sortWarningFromResponse({ violations: { players: true } });
    expect(s.criterion).toBe("NAT_THEN_INT_RATING");
    expect(s.fideRelevant).toBe(false);
  });

  test("only a changed criterion is sent", () => {
    expect(sortCriterionOverride({ criterion: "NATIONAL_RATING", selectedCriterion: "NATIONAL_RATING" })).toEqual({});
    expect(
      sortCriterionOverride({ criterion: "NATIONAL_RATING", selectedCriterion: "RATING_MAX" }),
    ).toEqual({ sortingDisplay: "RATING_MAX" });
  });
});
