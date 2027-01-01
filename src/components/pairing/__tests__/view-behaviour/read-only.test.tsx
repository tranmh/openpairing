import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Read-only access (a foreign arbiter: `readOnly`), across the pairing views
 * and the knockout seeding editor: every mutating control is gone, the read
 * affordances stay, and a caller that omits the prop keeps full controls.
 * The page's side (threading the flag from the access, fail-closed):
 * src/app/(dashboard)/tournaments/[id]/pairings/__tests__/.
 * Also: props the server re-renders after router.refresh() replace what the
 * seeding editor and the knockout view show.
 */

// Its timer reads `document`; the harness has none.
vi.mock("@/components/pairing/use-page-refresh", () => ({ usePageRefresh: () => {} }));
vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { PairingsView } from "../../pairings-view";
import { TeamPairingsView } from "../../team-pairings-view";
import { KnockoutView } from "../../knockout-view";
import { SeedingEditor } from "../../seeding-editor";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import { findAll } from "@/test/element-tree";
import {
  T,
  boardRow,
  compactText,
  controls,
  fakeApi,
  has,
  json,
  mountView,
  player,
  playerSelects,
  resultSelect,
  selectsIn,
  treeText,
  type FakeApi,
  type Which,
} from "./fixtures";
import { resetSpies, router, toast } from "./spies";
import { semis } from "./ko-data";
import { summary as teamSummary, teamRound } from "./team-data";

let api: FakeApi;
beforeEach(() => {
  resetSpies();
  api = fakeApi();
});
afterEach(() => vi.unstubAllGlobals());

const overrides = (tree: unknown) => findAll(tree as never, (el) => el.type === PositionOverrideDialog).length;
const hasAll = (tree: unknown, which: Which[]) => which.map((w) => has(tree as never, w));

// ─── PairingsView ────────────────────────────────────────────────────────────

describe("PairingsView (SWISS / ROUND_ROBIN / WAM)", () => {
  const ANNA = player("a", "Anna", 2200, 1);
  const BERT = player("b", "Bert", 2100, 2);
  const round = (status: string, sp: number | null = null) => ({
    id: "r1",
    roundNumber: 1,
    status,
    chess960Sp: sp,
    pairings: [{ id: "p1", boardNumber: 1, result: "WHITE_WIN", whitePlayer: ANNA, blackPlayer: BERT, chess960Sp: sp }],
    scoresBefore: {},
  });
  const base = { tournamentId: "t1", tournamentType: "SWISS", totalRounds: 5, sortingDisplay: "NATIONAL_RATING" };
  async function mount(props: Record<string, unknown>, data = round("PAIRED")) {
    api.on("GET", `${T}/rounds/1`, json(200, data));
    const v = mountView(PairingsView, { ...base, initialRounds: [{ id: "r1", roundNumber: 1, status: data.status }], ...props } as never);
    await v.settle();
    return v;
  }
  const MUTATING: Which[] = [
    { label: "pairing.nextRound" },
    { testId: "preview-next-round" },
    { testId: "create-manual-round" },
    { label: "pairing.editPairings" },
    { label: "common.delete" },
    (el) => el.props["aria-label"] === "pairing.swapColors",
  ];

  it("a round on show: no generate / preview / by hand / edit / delete / colour swap, results as text; the checklist stays", async () => {
    const ro = await mount({ readOnly: true, canReopenRound: true });
    expect(hasAll(ro.tree, MUTATING)).toEqual(MUTATING.map(() => false));
    expect(() => resultSelect(boardRow(ro.tree, 1))).toThrow(/found 0/);
    expect(compactText(boardRow(ro.tree, 1))).toContain("1-0");
    expect(has(ro.tree, { label: "pairing.checklist" })).toBe(true);
    // The same round without the prop: every control is there.
    const full = await mount({ canReopenRound: true });
    expect(hasAll(full.tree, MUTATING)).toEqual(MUTATING.map(() => true));
    expect(resultSelect(boardRow(full.tree, 1)).props.value).toBe("WHITE_WIN");
  });

  it("no rounds yet: no generate / preview and no host picker of a simultaneous exhibition", async () => {
    const host = (el: { props: Record<string, unknown> }) => el.props["aria-label"] === "pairing.hostPlayer";
    for (const [readOnly, expected] of [[true, false], [false, true]] as const) {
      const sw = mountView(PairingsView, { ...base, initialRounds: [], readOnly } as never);
      await sw.settle();
      expect(hasAll(sw.tree, [{ label: "pairing.generateRound1" }, { testId: "preview-next-round" }])).toEqual([expected, expected]);
      const sim = mountView(PairingsView, { ...base, tournamentType: "ROUND_ROBIN", rrMode: "simultaneous", players: [ANNA, BERT], initialRounds: [], readOnly } as never);
      await sim.settle();
      expect(findAll(sim.tree, host).length > 0).toBe(expected);
      expect(has(sim.tree, { label: "pairing.generateAllRounds" })).toBe(expected);
    }
  });

  it.each([
    ["ROUND", 1],
    ["TOURNAMENT", 1],
    ["GAME", 2],
  ] as const)("Chess960 %s mode: no position override (%i without the prop)", async (mode, count) => {
    const chess960 = { mode, tournamentSp: mode === "TOURNAMENT" ? 518 : null };
    expect(overrides((await mount({ readOnly: true, chess960 }, round("PAIRED", 312))).tree)).toBe(0);
    expect(overrides((await mount({ chess960 }, round("PAIRED", 312))).tree)).toBe(count);
  });
});

// ─── TeamPairingsView ────────────────────────────────────────────────────────

describe("TeamPairingsView (SWISS_TEAM / RR_TEAM / the team bracket's result entry)", () => {
  const MUTATING: Which[] = [
    { label: "pairing.generateRound" },
    { testId: "preview-next-round" },
    { testId: "create-manual-round" },
    { testId: "edit-team-matches" },
    { label: "common.delete" },
  ];
  async function mount(props: Record<string, unknown>, data = teamRound(1)) {
    api.on("GET", `${T}/rounds/1`, json(200, data));
    const v = mountView(TeamPairingsView, {
      tournamentId: "t1",
      tournamentType: "SWISS_TEAM",
      totalRounds: 5,
      sortingDisplay: "NATIONAL_RATING",
      initialRounds: [teamSummary(1, data.status)],
      ...props,
    } as never);
    await v.settle();
    return v;
  }

  it("no toolbar, board results as text, no board-order selects; full controls without the prop", async () => {
    const ro = await mount({ readOnly: true });
    expect(hasAll(ro.tree, MUTATING)).toEqual(MUTATING.map(() => false));
    expect(selectsIn(ro.tree)).toHaveLength(0);
    const full = await mount({});
    expect(hasAll(full.tree, MUTATING)).toEqual(MUTATING.map(() => true));
    expect(resultSelect(boardRow(full.tree, 1))).toBeTruthy();
    expect(playerSelects(boardRow(full.tree, 1))).toHaveLength(2);
  });

  it("no reopen of a completed round, even with the permission", async () => {
    const done = teamRound(1, { status: "COMPLETED", board1: "DRAW", board2: "DRAW" });
    expect(has((await mount({ readOnly: true, canReopenRound: true }, done)).tree, { testId: "team-reopen-round" })).toBe(false);
    expect(has((await mount({ canReopenRound: true }, done)).tree, { testId: "team-reopen-round" })).toBe(true);
  });

  it.each([
    ["ROUND", 1],
    ["GAME", 3],
  ] as const)("Chess960 %s mode: no position override (%i without the prop)", async (mode, count) => {
    const data = teamRound(1, { chess960Sp: 312, boardSp: 17 });
    const chess960 = { mode, tournamentSp: null };
    expect(overrides((await mount({ readOnly: true, chess960 }, data)).tree)).toBe(0);
    expect(overrides((await mount({ chess960 }, data)).tree)).toBe(count);
  });
});

// ─── KnockoutView ────────────────────────────────────────────────────────────

describe("KnockoutView (KNOCKOUT / KNOCKOUT_TEAM)", () => {
  async function mount(props: Record<string, unknown>, status = "COMPLETED") {
    const s = semis(status, "WHITE_WIN", "BLACK_WIN");
    const v = mountView(KnockoutView, { tournamentId: "t1", initialRounds: [s.round], initialPairings: [s.pairings], persistedKoTotalRounds: 2, activeEntrantCount: 4, ...props } as never);
    await v.settle();
    return v;
  }
  const roundTabs = (tree: unknown) => controls(tree as never, (el) => /^knockout\.roundLabel/.test(compactText(el)) && typeof el.props.onClick === "function");

  it("no generate, delete or reopen; the bracket / list switcher and the round tabs stay", async () => {
    const ro = await mount({ readOnly: true, canReopenRound: true });
    expect(hasAll(ro.tree, [{ label: "pairing.generateNextRound" }, { testId: "ko-reopen-round" }, { testId: "ko-delete-round" }])).toEqual([false, false, false]);
    await ro.click({ label: "pairing.listView" });
    expect(has(ro.tree, { label: "pairing.bracketView" })).toBe(true);
    expect(roundTabs(ro.tree)).toHaveLength(1);
    expect(has(ro.tree, { testId: "ko-reopen-round" })).toBe(false);
    const full = await mount({ canReopenRound: true });
    expect(has(full.tree, { label: "pairing.generateNextRound" })).toBe(true);
    await full.click({ label: "pairing.listView" });
    expect(has(full.tree, { testId: "ko-reopen-round" })).toBe(true);
  });

  it("list results as text; a select without the prop", async () => {
    const ro = await mount({ readOnly: true }, "PAIRED");
    await ro.click({ label: "pairing.listView" });
    expect(selectsIn(ro.tree)).toHaveLength(0);
    const full = await mount({}, "PAIRED");
    await full.click({ label: "pairing.listView" });
    expect(selectsIn(full.tree)).toHaveLength(2);
  });

  it("Chess960: no position override", async () => {
    const chess960 = { mode: "TOURNAMENT", tournamentSp: 518 };
    expect(overrides((await mount({ readOnly: true, chess960 }, "PAIRED")).tree)).toBe(0);
    expect(overrides((await mount({ chess960 }, "PAIRED")).tree)).toBe(1);
  });

  it("server props after a refresh replace the games on show", async () => {
    const before = semis("PAIRED");
    const v = mountView(KnockoutView, { tournamentId: "t1", initialRounds: [before.round], initialPairings: [before.pairings] } as never);
    await v.settle();
    await v.click({ label: "pairing.listView" });
    expect(selectsIn(v.tree).map((s) => s.props.value)).toEqual(["NOT_PLAYED", "NOT_PLAYED"]);
    const after = semis("IN_PROGRESS", "DRAW");
    await v.settle({ tournamentId: "t1", initialRounds: [after.round], initialPairings: [after.pairings] } as never);
    expect(selectsIn(v.tree).map((s) => s.props.value)).toEqual(["DRAW", "NOT_PLAYED"]);
  });
});

// ─── SeedingEditor ───────────────────────────────────────────────────────────

describe("SeedingEditor (manual knockout seeding before round 1)", () => {
  const P = [
    { id: "a", name: "Anna", startingRank: 1, ratingNational: 1500, ratingInternational: 1500 },
    { id: "b", name: "Bert", startingRank: 2, ratingNational: 2100, ratingInternational: 2100 },
    { id: "c", name: "Cleo", startingRank: 3, ratingNational: 1800, ratingInternational: 1800 },
  ];
  const CONTROLS: Which[] = [
    { label: "knockout.seeding.applyByRating" },
    { label: "knockout.seeding.randomize" },
    { label: "knockout.seeding.saveSeeds" },
  ];
  // The drag handle's accessible name is translated (knockout.seeding.dragToReorder).
  const handles = (tree: unknown) => findAll(tree as never, (el) => el.props["aria-label"] === "knockout.seeding.dragToReorder").length;
  const seeds = (tree: unknown) => findAll(tree as never, (el) => el.type === "li" && typeof el.props.style === "object").map((el) => compactText(el).replace(/\d+$/, ""));

  it("read-only: no reordering, no save; the seed list and the bracket preview stay", async () => {
    const ro = mountView(SeedingEditor, { tournamentId: "t1", initialPlayers: P, readOnly: true });
    await ro.settle();
    expect(hasAll(ro.tree, CONTROLS)).toEqual([false, false, false]);
    expect(handles(ro.tree)).toBe(0);
    expect(treeText(ro.tree)).toContain("knockout.seeding.preview");
    expect(seeds(ro.tree)).toEqual(["1Anna", "2Bert", "3Cleo"]);
    const full = mountView(SeedingEditor, { tournamentId: "t1", initialPlayers: P });
    await full.settle();
    expect(hasAll(full.tree, CONTROLS)).toEqual([true, true, true]);
    expect(handles(full.tree)).toBe(3);
  });

  it("by rating, then save: PATCH the seed order, toast, refresh", async () => {
    api.on("PATCH", `${T}/players/seeding`, { status: 204 });
    const v = mountView(SeedingEditor, { tournamentId: "t1", initialPlayers: P });
    await v.settle();
    await v.click(CONTROLS[0]);
    expect(seeds(v.tree)).toEqual(["1Bert", "2Cleo", "3Anna"]);
    await v.click(CONTROLS[2]);
    expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/players/seeding`, body: { playerIds: ["b", "c", "a"] } }]);
    expect(toast.success).toHaveBeenCalledWith("knockout.seeding.savedToast");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("new server props replace a local reordering", async () => {
    const v = mountView(SeedingEditor, { tournamentId: "t1", initialPlayers: P });
    await v.settle();
    await v.click(CONTROLS[0]);
    const fresh = [{ ...P[2], startingRank: 1 }, { ...P[0], startingRank: 2 }, { ...P[1], startingRank: 3 }];
    await v.settle({ tournamentId: "t1", initialPlayers: fresh });
    expect(seeds(v.tree)).toEqual(["1Cleo", "2Anna", "3Bert"]);
  });
});
