import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * KnockoutView (KNOCKOUT single / double elimination with both grand-final
 * modes, KNOCKOUT_TEAM) driven like an arbiter uses it: requests, toasts,
 * what renders (docs/plans/entropy-refactoring-round-2.md, Issue 4, step 0).
 * Rounds come from the page (`initialRounds`); after a mutation the view asks
 * the router for fresh props.
 */

// Its timer reads `document`; the harness has none.
vi.mock("@/components/pairing/use-page-refresh", () => ({ usePageRefresh: () => {} }));
vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { KnockoutView } from "../../knockout-view";
import { SortWarningDialog } from "../../sort-warning-dialog";
import { TiedMatchResolver } from "../../tied-match-resolver";
import { KoBracketPanel } from "../../ko-bracket-panel";
import type { BracketView } from "@/lib/knockout/match-view";
import { MatchListEditor } from "../../match-list-editor";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { ReadinessPanel } from "@/components/blocks/readiness-panel";
import { Chess960PositionBlock } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import { FideModeBreakGlassDialog } from "@/components/tournament/fide-mode-break-glass-dialog";
import { findAll } from "@/test/element-tree";
import {
  READINESS,
  T,
  blockBody,
  compactText,
  controls,
  deferred,
  fakeApi,
  has,
  isDisabled,
  json,
  mountView,
  networkError,
  previewData,
  propsOf,
  readiness,
  resultSelect,
  stubConfirm,
  toastAction,
  type FakeApi,
} from "./fixtures";
import { resetSpies, router, toast } from "./spies";
import { A, B, C, D, game, koRound, semis } from "./ko-data";

type Props = Parameters<typeof KnockoutView>[0];

let api: FakeApi;
beforeEach(() => {
  resetSpies();
  api = fakeApi();
  stubConfirm(true);
});
afterEach(() => vi.unstubAllGlobals());

function mountKo(props: Partial<Props> = {}) {
  return mountView(KnockoutView, {
    tournamentId: "t1",
    initialRounds: [],
    initialPairings: [],
    persistedKoTotalRounds: 2,
    activeEntrantCount: 4,
    ...props,
  } as Props);
}

const LIST = { label: "pairing.listView" };
const FIRST = { label: "pairing.generateFirstRound" };
const NEXT = { label: "pairing.generateNextRound" };
/** A game of the list: its match's block (boards as ko-data.ts numbers them) and its place in it. */
const matchCell = (slot: number, gameNo = 1) => ({ board: slot * 10 + 1, gameNo });
type Tree = Parameters<typeof propsOf>[0];
const withClass = (tree: Tree, name: string) => findAll(tree, (el) => typeof el.props.className === "string" && el.props.className.split(" ").includes(name));
function blockOf(tree: Tree, board: number) {
  const found = withClass(tree, "ko-block").filter((el) => compactText(withClass(el, "ko-block-board")[0]).endsWith(String(board)));
  if (found.length !== 1) throw new Error(`expected one block of board ${board}, found ${found.length}`);
  return found[0];
}
function boardRow(tree: Tree, { board, gameNo }: ReturnType<typeof matchCell>) {
  const row = withClass(blockOf(tree, board), "ko-block-game")[gameNo - 1];
  if (!row) throw new Error(`no game ${gameNo} on board ${board}`);
  return row;
}
const bracketOf = (tree: Parameters<typeof propsOf>[0]) => propsOf(tree, KoBracketPanel).bracket as BracketView;

/** The view with the semi-finals (round 1) in `status`, list view open. */
async function semisInList(status = "PAIRED", props: Partial<Props> = {}) {
  const s = semis(status);
  const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings], ...props });
  await v.settle();
  await v.click(LIST);
  return v;
}

// ─── Generate ───────────────────────────────────────────────────────────────

describe("generate", () => {
  it("offers the first round before any, the next one once the last is completed — from the rounds prop", async () => {
    expect(has((await settled(mountKo())).tree, FIRST)).toBe(true);
    for (const status of ["PAIRED", "IN_PROGRESS"]) {
      const s = semis(status);
      expect(has((await settled(mountKo({ initialRounds: [s.round], initialPairings: [s.pairings] }))).tree, NEXT)).toBe(false);
    }
    const done = semis("COMPLETED", "WHITE_WIN", "BLACK_WIN");
    expect(has((await settled(mountKo({ initialRounds: [done.round], initialPairings: [done.pairings] }))).tree, NEXT)).toBe(true);
  });

  it.each([
    ["a new round", {}, "pairing.roundGenerated"],
    ["the last match decided", { message: "Tournament completed" }, "pairing.tournamentCompleted"],
    ["a rapid tiebreak round", { tiebreakRoundCreated: true, stage: "RAPID", gamesPerMatch: 2 }, 'knockout.tiebreakRoundGenerated.rapid{"games":2}'],
    ["a blitz tiebreak round", { tiebreakRoundCreated: true, stage: "BLITZ", gamesPerMatch: 2 }, 'knockout.tiebreakRoundGenerated.blitz{"games":2}'],
    ["an armageddon", { tiebreakRoundCreated: true, stage: "ARMAGEDDON", gamesPerMatch: 1 }, "knockout.tiebreakRoundGenerated.armageddon"],
  ])("%s: its success toast, and the page's rounds are fetched again", async (_what, answer, key) => {
    api.on("POST", `${T}/rounds`, json(201, answer));
    const v = mountKo();
    await v.settle();
    await v.click(FIRST);
    expect(toast.success).toHaveBeenCalledWith(key);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows 'generating' and disables the button while the request runs", async () => {
    const answer = deferred();
    api.on("POST", `${T}/rounds`, () => answer.promise);
    const v = mountKo();
    await v.settle();
    const click = v.click(FIRST);
    await new Promise((r) => setTimeout(r, 0));
    v.render();
    expect(isDisabled(v.tree, { label: "pairing.generating" })).toBe(true);
    answer.resolve(json(201, {}));
    await click;
    expect(isDisabled(v.tree, FIRST)).toBe(false);
  });

  it.each([
    [false, `${T}/players/resort`, {}],
    [true, `${T}/teams/sort`, { mode: "rating_avg" }],
  ])("isTeam=%s: 409 PARTICIPANTS_NOT_SORTED opens the sort warning without a toast; 'sort now' sorts then generates without force", async (isTeam, sortUrl, sortBody) => {
    api.once("POST", `${T}/rounds`, json(409, { code: "PARTICIPANTS_NOT_SORTED", violations: isTeam ? { teamOrder: true } : { players: true } }));
    api.on("POST", sortUrl, json(200, {}));
    api.on("POST", `${T}/rounds`, json(201, {}));
    const v = mountKo({ isTeam });
    await v.settle();
    await v.click(FIRST);
    expect(propsOf(v.tree, SortWarningDialog).open).toBe(true);
    expect(Object.values(toast).every((fn) => fn.mock.calls.length === 0)).toBe(true);
    await v.click({ label: "pairing.sortNowAndContinue" });
    expect(api.mutations()).toEqual([
      { method: "POST", url: `${T}/rounds`, body: undefined },
      { method: "POST", url: sortUrl, body: sortBody },
      { method: "POST", url: `${T}/rounds`, body: undefined },
    ]);
  });

  it("'continue anyway' generates with force", async () => {
    api.once("POST", `${T}/rounds`, json(409, { code: "PARTICIPANTS_NOT_SORTED", violations: { players: true } }));
    api.on("POST", `${T}/rounds?force=1`, json(201, {}));
    const v = mountKo();
    await v.settle();
    await v.click(FIRST);
    await v.click({ label: "pairing.continueAnyway" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?force=1`]);
  });

  it("an explained block opens the blocked dialog; accepting resends with the acknowledgement", async () => {
    api.once("POST", `${T}/rounds`, json(409, blockBody("LATE_ENTRY", { overridable: true })));
    api.on("POST", `${T}/rounds?ack=LATE_ENTRY`, json(201, {}));
    const v = mountKo();
    await v.settle();
    await v.click(FIRST);
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "LATE_ENTRY" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?ack=LATE_ENTRY`]);
  });

  it("another refusal: toast with the server's message (else pairing.generateFailed) and 'pair manually'", async () => {
    api.once("POST", `${T}/rounds`, json(400, { error: "no pairing" }));
    api.once("POST", `${T}/rounds`, json(400, {}));
    api.on("POST", `${T}/rounds?manual=1`, json(400, {}));
    const v = mountKo();
    await v.settle();
    await v.click(FIRST);
    await v.click(FIRST);
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["no pairing", "pairing.generateFailed"]);
    expect(Object.keys(toast.error.mock.calls[0][1])).toEqual(["action"]);
    const action = toastAction(toast.error.mock.calls[0])!;
    expect(action.label).toBe("pairing.pairManually");
    action.onClick();
    await v.settle();
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?manual=1`);
  });

  it("a concurrent change toasts the message only", async () => {
    api.on("POST", `${T}/rounds`, json(409, { error: "changed", code: "ROUNDS_CHANGED_DURING_GENERATION" }));
    const v = mountKo();
    await v.settle();
    await v.click(FIRST);
    expect(toast.error).toHaveBeenCalledWith("changed", { action: undefined });
  });

  it.each([
    ["a network failure", networkError()],
    ["a non-JSON error page", { status: 504, text: "<html>timeout</html>" }],
  ])("%s is toasted as pairing.generateFailed and the button works again", async (_what, reply) => {
    api.on("POST", `${T}/rounds`, reply as never);
    const v = mountKo();
    await v.settle();
    await v.click(FIRST);
    expect(toast.error).toHaveBeenCalledWith("pairing.generateFailed");
    expect(isDisabled(v.tree, FIRST)).toBe(false);
  });
});

async function settled<P>(v: { settle: () => Promise<unknown> } & P) {
  await v.settle();
  return v;
}

// ─── Tied matches ───────────────────────────────────────────────────────────

describe("tied matches", () => {
  const tied = (status: number) =>
    json(status, { error: "tied", tiedMatches: [{ slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4" }], roundNumber: 1 });

  it.each([409, 400])("a %s naming tied matches opens the resolver with the players' names", async (status) => {
    api.on("POST", `${T}/rounds`, tied(status));
    const s = semis("COMPLETED", "DRAW", "WHITE_WIN");
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings] });
    await v.settle();
    await v.click(NEXT);
    const resolver = propsOf(v.tree, TiedMatchResolver);
    expect(resolver.open).toBe(true);
    expect(resolver.tiedMatches).toEqual([
      { slotNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4", whitePlayerName: "Anna", blackPlayerName: "Dirk" },
    ]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("each pick POSTs resolve-tied-match; when all are picked the round is generated again", async () => {
    api.once("POST", `${T}/rounds`, tied(409));
    api.on("POST", `${T}/rounds/1/resolve-tied-match`, { status: 204 });
    api.on("POST", `${T}/rounds`, json(201, {}));
    const s = semis("COMPLETED", "DRAW", "WHITE_WIN");
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings] });
    await v.settle();
    await v.click(NEXT);
    const resolver = propsOf(v.tree, TiedMatchResolver);
    await (resolver.onResolve as (slot: number, id: string) => Promise<void>)(1, "p4");
    await (resolver.onAllResolved as () => Promise<void>)();
    await v.settle();
    expect(api.mutations()).toEqual([
      { method: "POST", url: `${T}/rounds`, body: undefined },
      { method: "POST", url: `${T}/rounds/1/resolve-tied-match`, body: { slotNumber: 1, winnerId: "p4" } },
      { method: "POST", url: `${T}/rounds`, body: undefined },
    ]);
    expect(propsOf(v.tree, TiedMatchResolver).open).toBe(false);
  });

  it("a pick refused with KO_RESULT_LATER_ROUND closes the resolver and explains it; another refusal is toasted; both reject", async () => {
    api.on("POST", `${T}/rounds`, tied(409));
    api.once("POST", `${T}/rounds/1/resolve-tied-match`, json(409, blockBody("KO_RESULT_LATER_ROUND", { workarounds: [{ id: "deleteRound", params: { roundNumber: 2 } }] })));
    api.once("POST", `${T}/rounds/1/resolve-tied-match`, json(400, { error: "bad pick" }));
    const s = semis("COMPLETED", "DRAW", "WHITE_WIN");
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings] });
    await v.settle();
    await v.click(NEXT);
    let resolve = propsOf(v.tree, TiedMatchResolver).onResolve as (slot: number, id: string) => Promise<void>;
    await expect(resolve(1, "p1")).rejects.toThrow();
    await v.settle();
    expect(propsOf(v.tree, TiedMatchResolver).open).toBe(false);
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "KO_RESULT_LATER_ROUND" });
    expect(has(v.tree, { testId: "blocked-workaround-deleteRound" })).toBe(true);

    await v.click({ testId: "blocked-action-cancel" }).catch(() => undefined);
    await v.click(NEXT);
    resolve = propsOf(v.tree, TiedMatchResolver).onResolve as typeof resolve;
    await expect(resolve(1, "p1")).rejects.toThrow();
    expect(toast.error).toHaveBeenCalledWith("bad pick");
  });

  it("the resolveTiedMatch way out generates again (which answers the tied matches)", async () => {
    api.once("POST", `${T}/rounds`, json(409, blockBody("TIED_MATCHES", { workarounds: [{ id: "resolveTiedMatch" }] })));
    api.on("POST", `${T}/rounds`, tied(409));
    const s = semis("COMPLETED", "DRAW", "WHITE_WIN");
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings] });
    await v.settle();
    await v.click(NEXT);
    await v.click({ testId: "blocked-workaround-resolveTiedMatch" });
    expect(api.sent("POST", `${T}/rounds`)).toHaveLength(2);
    expect(propsOf(v.tree, TiedMatchResolver).open).toBe(true);
  });
});

// ─── Rounds made by hand ───────────────────────────────────────────────────

describe("round made by hand", () => {
  it("individual: creates the round, says so, opens the list and the match editor with the players, refreshes", async () => {
    api.on("POST", `${T}/rounds?manual=1`, json(201, { id: "k1", roundNumber: 1 }));
    api.on("GET", `${T}/players`, json(200, [{ id: "p1", name: "Anna" }, { id: "p2", name: "Bert" }]));
    const v = mountKo();
    await v.settle();
    await v.click({ testId: "create-manual-round" });
    expect(toast.success).toHaveBeenCalledWith('pairing.manualRound.created{"roundNumber":1}');
    expect(router.refresh).toHaveBeenCalled();
    expect(propsOf(v.tree, MatchListEditor)).toMatchObject({ kind: "player", knockout: true });
    expect(findAll(v.tree, (el) => el.props.role === "tab" && el.props["aria-selected"] === true).map(compactText)).toEqual(["pairing.listView"]);
  });

  it("teams: no editor here (the embedded team view edits the matches)", async () => {
    api.on("POST", `${T}/rounds?manual=1`, json(201, { id: "k1", roundNumber: 1 }));
    const v = mountKo({ isTeam: true });
    await v.settle();
    await v.click({ testId: "create-manual-round" });
    expect(has(v.tree, (el) => el.type === MatchListEditor)).toBe(false);
    expect(api.sent("GET", `${T}/players`)).toHaveLength(0);
  });

  it.each(["WINNER", "LOSER"])("double elimination asks for the bracket side first: %s", async (side) => {
    api.on("POST", `${T}/rounds?manual=1&bracket=${side}`, json(201, { id: "k1", roundNumber: 1 }));
    api.on("GET", `${T}/players`, json(200, []));
    const v = mountKo({ doubleElimination: true });
    await v.settle();
    await v.click({ testId: "create-manual-round" });
    expect(api.mutations()).toEqual([]);
    expect(has(v.tree, { testId: "ko-side-picker" })).toBe(true);
    await v.click({ label: side === "WINNER" ? "pairing.manualRound.winnerSide" : "pairing.manualRound.loserSide" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds?manual=1&bracket=${side}`]);
    expect(has(v.tree, { testId: "ko-side-picker" })).toBe(false);
  });

  it("a refusal is toasted (server message, else manualRound.failed)", async () => {
    api.once("POST", `${T}/rounds?manual=1`, json(400, { error: "no" }));
    api.once("POST", `${T}/rounds?manual=1`, networkError());
    const v = mountKo();
    await v.settle();
    await v.click({ testId: "create-manual-round" });
    await v.click({ testId: "create-manual-round" });
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["no", "pairing.manualRound.failed"]);
  });

  it("editing a paired round's matches PATCHes the pairings, says saved and refreshes", async () => {
    api.on("GET", `${T}/players`, json(200, []));
    api.on("PATCH", `${T}/rounds/1/pairings`, json(200, {}));
    const v = await semisInList("PAIRED");
    await v.click({ testId: "ko-edit-pairings" });
    expect(has(v.tree, { testId: "ko-edit-pairings" })).toBe(false);
    await v.click({ testId: "match-editor-save" });
    const patch = api.sent("PATCH", `${T}/rounds/1/pairings`);
    expect(patch).toHaveLength(1);
    expect(Object.keys(patch[0].body as object).sort()).toEqual(["additions", "deletions", "updates"]);
    expect(toast.success).toHaveBeenCalledWith("pairing.teamEditor.saved");
    expect(router.refresh).toHaveBeenCalled();
  });

  // Review F2: the knockout list shares the way out — it must close the
  // editor and fetch the page's rounds again (they come from props).
  it("a save refused with ROUND_NOT_PAIRED: 'enter results' closes the editor and refreshes the page's rounds", async () => {
    api.on("GET", `${T}/players`, json(200, []));
    api.on(
      "PATCH",
      `${T}/rounds/1/pairings`,
      json(409, blockBody("ROUND_NOT_PAIRED", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })),
    );
    const v = await semisInList("PAIRED");
    await v.click({ testId: "ko-edit-pairings" });
    await v.click({ testId: "match-editor-save" });
    expect(router.refresh).not.toHaveBeenCalled();
    await v.click({ testId: "blocked-workaround-enterResults" });
    expect(has(v.tree, (el) => el.type === MatchListEditor)).toBe(false);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("no match editor for teams, read-only, a completed round or a tiebreak sub-round", async () => {
    for (const props of [{ isTeam: true }, { readOnly: true }]) {
      expect(has((await semisInList("PAIRED", props)).tree, { testId: "ko-edit-pairings" })).toBe(false);
    }
    expect(has((await semisInList("COMPLETED")).tree, { testId: "ko-edit-pairings" })).toBe(false);
    const tb = koRound(2, "PAIRED", { koRoundIndex: 0, koTiebreakStage: "RAPID", koParentRoundNumber: 1 });
    const v = mountKo({ initialRounds: [semis("COMPLETED").round, tb], initialPairings: [semis("COMPLETED").pairings, { roundId: "k2", pairings: [] }] });
    await v.settle();
    expect(has(v.tree, { testId: "ko-edit-pairings" })).toBe(false);
  });
});

// ─── Delete, reopen, force-complete ─────────────────────────────────────────

describe("delete and reopen the round on show", () => {
  it("delete (latest, not completed): confirm, DELETE, refresh", async () => {
    api.on("DELETE", `${T}/rounds/1`, json(200, { scope: "single" }));
    const v = await semisInList("PAIRED");
    await v.click({ testId: "ko-delete-round" });
    expect(confirm).toHaveBeenCalledWith("pairing.deleteRoundConfirm");
    expect(api.mutations()).toEqual([{ method: "DELETE", url: `${T}/rounds/1`, body: undefined }]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("decision 2026-12-13: FIDE mode (a knockout stage of a FIDE-mode Swiss): the break-glass dialog; confirming resends the DELETE with breakGlass, without asking again", async () => {
    api.once("DELETE", `${T}/rounds/1`, json(403, { code: "FIDE_MODE_LOCKED", error: "fide" }));
    api.on("DELETE", `${T}/rounds/1`, json(200, { scope: "single" }));
    const v = await semisInList("PAIRED");
    await v.click({ testId: "ko-delete-round" });
    expect(toast.error).not.toHaveBeenCalled();
    const dialogs = findAll(v.tree, (el) => el.type === FideModeBreakGlassDialog);
    expect(dialogs.map((el) => el.props.open)).toEqual([true]);
    // Review F7(b): a bracket round's own wording (revokes the tournament's FIDE mode).
    expect(dialogs[0]!.props.actionDescription).toBe("fideMode.blockedBracketRoundDeletion");
    (dialogs[0]!.props.onConfirm as () => void)();
    await v.settle();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(api.sent("DELETE", `${T}/rounds/1`).map((r) => r.body)).toEqual([undefined, { breakGlass: true }]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("declining sends nothing; a refusal is toasted (server message, else failedDeleteRound)", async () => {
    api.once("DELETE", `${T}/rounds/1`, json(400, { error: "busy" }));
    api.once("DELETE", `${T}/rounds/1`, networkError());
    const v = await semisInList("PAIRED");
    stubConfirm(false);
    await v.click({ testId: "ko-delete-round" });
    expect(api.mutations()).toEqual([]);
    stubConfirm(true);
    await v.click({ testId: "ko-delete-round" });
    await v.click({ testId: "ko-delete-round" });
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["busy", "pairing.failedDeleteRound"]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("a delete in flight disables delete; a later-round delete in flight disables reopen — until it answers", async () => {
    const r1 = semis("COMPLETED", "WHITE_WIN", "WHITE_WIN");
    const r2 = { round: koRound(2, "PAIRED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, A, B)] } };
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("KO_RESULT_LATER_ROUND", { workarounds: [{ id: "deleteRound", params: { roundNumber: 2 } }] })] })));
    const v = mountKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings], canReopenRound: true });
    await v.settle();

    // The round on show (round 2, the latest): its delete.
    const shown = deferred();
    api.once("DELETE", `${T}/rounds/2`, () => shown.promise);
    const deleting = v.click({ testId: "ko-delete-round" });
    await new Promise((r) => setTimeout(r, 0));
    v.render();
    expect(isDisabled(v.tree, { testId: "ko-delete-round" })).toBe(true);
    shown.resolve(json(400, { error: "no" }));
    await deleting;
    expect(isDisabled(v.tree, { testId: "ko-delete-round" })).toBe(false);

    // Round 1 (completed) on show; the readiness panel's "delete round 2".
    const tabs = controls(v.tree, (el) => el.type === "button" && /^knockout\.roundLabel/.test(compactText(el)) && typeof el.props.onClick === "function");
    (tabs[0].props.onClick as () => void)();
    await v.settle();
    const later = deferred();
    api.once("DELETE", `${T}/rounds/2`, () => later.promise);
    const deletingLater = v.click({ testId: "workaround-deleteRound" });
    await new Promise((r) => setTimeout(r, 0));
    v.render();
    expect(isDisabled(v.tree, { testId: "ko-reopen-round" })).toBe(true);
    later.resolve(json(400, { error: "no" }));
    await deletingLater;
    expect(isDisabled(v.tree, { testId: "ko-reopen-round" })).toBe(false);
  });

  it("only the latest, unfinished round can be deleted; read-only nothing", async () => {
    const r1 = semis("COMPLETED", "WHITE_WIN", "WHITE_WIN");
    const r2 = { round: koRound(2, "PAIRED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, A, B)] } };
    const v = mountKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings] });
    await v.settle();
    expect(has(v.tree, { testId: "ko-delete-round" })).toBe(true);
    const tabs = controls(v.tree, (el) => el.type === "button" && /^knockout\.roundLabel/.test(compactText(el)) && typeof el.props.onClick === "function");
    (tabs[0].props.onClick as () => void)();
    await v.settle();
    expect(has(v.tree, { testId: "ko-delete-round" })).toBe(false);
    expect(has((await semisInList("PAIRED", { readOnly: true })).tree, { testId: "ko-delete-round" })).toBe(false);
  });

  it("reopen (completed, with the permission): confirm, PATCH reopen, refresh; a refusal is toasted", async () => {
    api.once("PATCH", `${T}/rounds/1`, json(200, {}));
    api.once("PATCH", `${T}/rounds/1`, json(400, {}));
    const v = await semisInList("COMPLETED", { canReopenRound: true });
    await v.click({ testId: "ko-reopen-round" });
    expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/rounds/1`, body: { action: "reopen" } }]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await v.click({ testId: "ko-reopen-round" });
    expect(toast.error).toHaveBeenCalledWith("pairing.failedReopenRound");
  });

  it("no reopen without the permission, read-only, or for an unfinished round", async () => {
    expect(has((await semisInList("COMPLETED")).tree, { testId: "ko-reopen-round" })).toBe(false);
    expect(has((await semisInList("COMPLETED", { canReopenRound: true, readOnly: true })).tree, { testId: "ko-reopen-round" })).toBe(false);
    expect(has((await semisInList("PAIRED", { canReopenRound: true })).tree, { testId: "ko-reopen-round" })).toBe(false);
  });

  it("force-complete (readiness way out): asks, completes, reloads readiness, refreshes, says so", async () => {
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "forceCompleteRound", params: { roundNumber: 1 } }] })] })));
    api.once("PATCH", `${T}/rounds/1`, json(409, blockBody("FORCE_COMPLETE_ROUND", { overridable: true })));
    api.on("PATCH", `${T}/rounds/1`, { status: 204 });
    const v = await semisInList("IN_PROGRESS");
    const loads = api.sent("GET", READINESS).length;
    await v.click({ testId: "workaround-forceCompleteRound" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.sent("PATCH", `${T}/rounds/1`).map((r) => r.body)).toEqual([
      { action: "forceComplete" },
      { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] },
    ]);
    expect(toast.success).toHaveBeenCalledWith('blocks.forceCompleted{"roundNumber":1}');
    expect(router.refresh).toHaveBeenCalled();
    expect(api.sent("GET", READINESS).length).toBeGreaterThan(loads);
  });
});

// ─── Result entry in the list ───────────────────────────────────────────────

describe("results in the round list", () => {
  it("PATCHes the game's result (no body read) and refreshes; the rounds are never edited locally", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(200, { ignored: true }));
    const v = await semisInList("PAIRED");
    await v.choose(resultSelect(boardRow(v.tree, matchCell(1))), "WHITE_WIN");
    expect(api.mutations()).toEqual([
      { method: "PATCH", url: `${T}/rounds/1`, body: { results: [{ pairingId: "g1", result: "WHITE_WIN" }] } },
    ]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("WHITE_WIN");
    expect(has(v.tree, NEXT)).toBe(false);
  });

  it("a success body is never read (an empty one is fine); the status comes only from the next server render", async () => {
    api.on("PATCH", `${T}/rounds/1`, { status: 200, text: "" });
    const s = semis("IN_PROGRESS", "WHITE_WIN");
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings] });
    await v.settle();
    await v.click(LIST);
    await v.choose(resultSelect(boardRow(v.tree, matchCell(2))), "BLACK_WIN");
    expect(toast.error).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // Every game has a result now, but the round is what the page rendered.
    expect(has(v.tree, NEXT)).toBe(false);
    const done = semis("COMPLETED", "WHITE_WIN", "BLACK_WIN");
    await v.settle({ tournamentId: "t1", initialRounds: [done.round], initialPairings: [done.pairings], persistedKoTotalRounds: 2, activeEntrantCount: 4 } as Props);
    expect(has(v.tree, NEXT)).toBe(true);
  });

  it("a refusal rolls back that game and toasts (server message, else failedSaveResult); a fetch error too", async () => {
    api.once("PATCH", `${T}/rounds/1`, json(400, { error: "closed" }));
    api.once("PATCH", `${T}/rounds/1`, networkError());
    const v = await semisInList("PAIRED");
    await v.choose(resultSelect(boardRow(v.tree, matchCell(1))), "DRAW");
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("NOT_PLAYED");
    await v.choose(resultSelect(boardRow(v.tree, matchCell(1))), "DRAW");
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("NOT_PLAYED");
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["closed", "pairing.failedSaveResult"]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("overlapping entries: a failed one rolls back only its own game, to the server's value", async () => {
    const first = deferred();
    const second = deferred();
    api.once("PATCH", `${T}/rounds/1`, () => first.promise);
    api.once("PATCH", `${T}/rounds/1`, () => second.promise);
    const v = await semisInList("PAIRED");
    const g1 = (resultSelect(boardRow(v.tree, matchCell(1))).props.onValueChange as (x: string) => Promise<void>)("WHITE_WIN");
    v.render();
    const g2 = (resultSelect(boardRow(v.tree, matchCell(2))).props.onValueChange as (x: string) => Promise<void>)("DRAW");
    second.resolve(json(400, {}));
    await g2;
    await v.settle();
    expect(resultSelect(boardRow(v.tree, matchCell(2))).props.value).toBe("NOT_PLAYED");
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("WHITE_WIN");
    first.resolve(json(200, {}));
    await g1;
    await v.settle();
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("WHITE_WIN");
  });

  it("two overlapping entries of one game that both fail end on the server's value, not the first optimistic one", async () => {
    const first = deferred();
    api.once("PATCH", `${T}/rounds/1`, () => first.promise);
    api.once("PATCH", `${T}/rounds/1`, json(400, {}));
    const v = await semisInList("PAIRED");
    const one = (resultSelect(boardRow(v.tree, matchCell(1))).props.onValueChange as (x: string) => Promise<void>)("WHITE_WIN");
    v.render();
    await (resultSelect(boardRow(v.tree, matchCell(1))).props.onValueChange as (x: string) => Promise<void>)("DRAW");
    await v.settle();
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("NOT_PLAYED");
    first.resolve(json(400, {}));
    await one;
    await v.settle();
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("NOT_PLAYED");
  });

  it("KO_RESULT_LATER_ROUND: explained, no toast; 'delete round 2' reopens it when completed, deletes it, refreshes", async () => {
    const r1 = semis("IN_PROGRESS", "WHITE_WIN", "WHITE_WIN");
    const r2 = { round: koRound(2, "COMPLETED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, A, B, "WHITE_WIN")] } };
    api.on("PATCH", `${T}/rounds/1`, json(409, blockBody("KO_RESULT_LATER_ROUND", { workarounds: [{ id: "deleteRound", params: { roundNumber: 2 } }] })));
    api.on("PATCH", `${T}/rounds/2`, json(200, {}));
    api.on("DELETE", `${T}/rounds/2`, json(200, {}));
    const v = mountKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings] });
    await v.settle();
    await v.click(LIST);
    const tabs = controls(v.tree, (el) => el.type === "button" && /^knockout\.roundLabel/.test(compactText(el)) && typeof el.props.onClick === "function");
    (tabs[0].props.onClick as () => void)();
    await v.settle();
    await v.choose(resultSelect(boardRow(v.tree, matchCell(1))), "BLACK_WIN");
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "KO_RESULT_LATER_ROUND" });
    expect(toast.error).not.toHaveBeenCalled();
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.value).toBe("WHITE_WIN");
    await v.click({ testId: "blocked-workaround-deleteRound" });
    expect(api.mutations().slice(1)).toEqual([
      { method: "PATCH", url: `${T}/rounds/2`, body: { action: "reopen" } },
      { method: "DELETE", url: `${T}/rounds/2`, body: undefined },
    ]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("review F7(a): KO_RESULT_LATER_ROUND under FIDE mode: 'delete round 2' meets the FIDE lock → the break-glass dialog (no toast); confirming deletes it with breakGlass, not reopened twice", async () => {
    const r1 = semis("IN_PROGRESS", "WHITE_WIN", "WHITE_WIN");
    const r2 = { round: koRound(2, "COMPLETED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, A, B, "WHITE_WIN")] } };
    api.on("PATCH", `${T}/rounds/1`, json(409, blockBody("KO_RESULT_LATER_ROUND", { workarounds: [{ id: "deleteRound", params: { roundNumber: 2 } }] })));
    api.on("PATCH", `${T}/rounds/2`, json(200, {}));
    api.once("DELETE", `${T}/rounds/2`, json(403, { code: "FIDE_MODE_LOCKED", error: "fide" }));
    api.on("DELETE", `${T}/rounds/2`, json(200, { scope: "single" }));
    const v = mountKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings] });
    await v.settle();
    await v.click(LIST);
    const tabs = controls(v.tree, (el) => el.type === "button" && /^knockout\.roundLabel/.test(compactText(el)) && typeof el.props.onClick === "function");
    (tabs[0].props.onClick as () => void)();
    await v.settle();
    await v.choose(resultSelect(boardRow(v.tree, matchCell(1))), "BLACK_WIN");
    await v.click({ testId: "blocked-workaround-deleteRound" });
    expect(toast.error).not.toHaveBeenCalled();
    const dialogs = findAll(v.tree, (el) => el.type === FideModeBreakGlassDialog);
    expect(dialogs.map((el) => el.props.open)).toEqual([true]);
    expect(dialogs[0]!.props.actionDescription).toBe("fideMode.blockedBracketRoundDeletion");
    expect(router.refresh).not.toHaveBeenCalled();
    (dialogs[0]!.props.onConfirm as () => void)();
    await v.settle();
    expect(api.mutations().slice(1)).toEqual([
      { method: "PATCH", url: `${T}/rounds/2`, body: { action: "reopen" } },
      { method: "DELETE", url: `${T}/rounds/2`, body: undefined },
      { method: "DELETE", url: `${T}/rounds/2`, body: { breakGlass: true } },
    ]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("results show as text for teams (the embedded team view enters them) and read-only, and once the round is completed", async () => {
    for (const props of [{ isTeam: true }, { readOnly: true }]) {
      const v = await semisInList("PAIRED", props);
      expect(() => resultSelect(boardRow(v.tree, matchCell(1)))).toThrow(/found 0/);
    }
    const done = await semisInList("COMPLETED");
    expect(() => resultSelect(boardRow(done.tree, matchCell(1)))).toThrow(/found 0/);
  });

  it("KNOCKOUT_TEAM's list view is the embedded team result entry", async () => {
    const s = semis("PAIRED");
    const v = mountKo({ isTeam: true, initialRounds: [s.round], initialPairings: [s.pairings], teamResultEntry: <div data-testid="embedded-team-view" /> });
    await v.settle();
    expect(has(v.tree, { testId: "embedded-team-view" })).toBe(false);
    await v.click(LIST);
    expect(has(v.tree, { testId: "embedded-team-view" })).toBe(true);
    expect(rowsIn(v.tree)).toBe(0);
  });
});

const rowsIn = (tree: Tree) => withClass(tree, "ko-block").length;

// ─── Workarounds, readiness, preview, fill random ───────────────────────────

describe("workarounds", () => {
  it("offers its action set whatever the variant", async () => {
    const ids = ["enterResults", "forceCompleteRound", "deleteRound", "pairManually", "tryOtherEngine", "previewAgain", "reloadRounds", "generateWithoutLottery", "drawUnratedLottery", "resolveTiedMatch"];
    api.on("POST", `${T}/rounds`, json(409, blockBody("SOME_BLOCK", { workarounds: ids.map((id) => ({ id, params: { roundNumber: 1 } })) })));
    for (const props of [{}, { isTeam: true }, { doubleElimination: true }]) {
      const v = mountKo(props);
      await v.settle();
      await v.click(FIRST);
      const offered = controls(v.tree, (el) => typeof el.props["data-testid"] === "string" && el.props["data-testid"].startsWith("blocked-workaround-"));
      expect(offered.map((el) => (el.props["data-testid"] as string).slice("blocked-workaround-".length))).toEqual([
        "enterResults",
        "forceCompleteRound",
        "deleteRound",
        "pairManually",
        "previewAgain",
        "reloadRounds",
        "resolveTiedMatch",
      ]);
    }
  });

  it("enterResults selects the named round; reloadRounds refreshes; pairManually makes a round by hand; previewAgain previews", async () => {
    const r1 = semis("IN_PROGRESS");
    const r2 = { round: koRound(2, "PAIRED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, C, D)] } };
    const workarounds = ["enterResults", "reloadRounds", "pairManually", "previewAgain"].map((id) => ({ id, params: { roundNumber: 1 } }));
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { overridable: true, workarounds })] })));
    api.on("POST", `${T}/rounds?manual=1`, json(400, {}));
    api.on("POST", `${T}/rounds?preview=1`, json(200, previewData()));
    const v = mountKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings] });
    await v.settle();
    await v.click(LIST);
    expect(v.html).not.toContain("Anna");
    await v.click({ testId: "workaround-enterResults" });
    expect(v.html).toContain("Anna");
    await v.click({ testId: "workaround-reloadRounds" });
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await v.click({ testId: "workaround-pairManually" });
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?manual=1`);
    await v.click({ testId: "workaround-previewAgain" });
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?preview=1`);
  });

  it("enterResults from the bracket view opens the list on the named round, where its results can be entered", async () => {
    const r1 = semis("IN_PROGRESS");
    const r2 = { round: koRound(2, "PAIRED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, C, D)] } };
    const workarounds = [{ id: "enterResults", params: { roundNumber: 1 } }];
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds })] })));
    const v = mountKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings] });
    await v.settle();
    expect(has(v.tree, (el) => el.type === KoBracketPanel)).toBe(true);
    await v.click({ testId: "workaround-enterResults" });
    expect(has(v.tree, (el) => el.type === KoBracketPanel)).toBe(false);
    expect(resultSelect(boardRow(v.tree, matchCell(1))).props.disabled).toBeFalsy();
    expect(compactText(blockOf(v.tree, 11))).toContain("Anna");
  });

  it("KNOCKOUT_TEAM: enterResults from the bracket view opens the embedded team result entry", async () => {
    const r1 = semis("IN_PROGRESS");
    const workarounds = [{ id: "enterResults", params: { roundNumber: 1 } }];
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds })] })));
    const v = mountKo({ isTeam: true, initialRounds: [r1.round], initialPairings: [r1.pairings], teamResultEntry: <div data-testid="embedded-team-view" /> });
    await v.settle();
    expect(has(v.tree, { testId: "embedded-team-view" })).toBe(false);
    await v.click({ testId: "workaround-enterResults" });
    expect(has(v.tree, { testId: "embedded-team-view" })).toBe(true);
    expect(has(v.tree, (el) => el.type === KoBracketPanel)).toBe(false);
  });

  it("decision 2026-12-13 (A15): KNOCKOUT_TEAM: the embedded team view shows the round the bracket view selects (enterResults of round 1 lands on round 1)", async () => {
    const r1 = { ...semis("COMPLETED"), round: koRound(1, "COMPLETED") };
    const r2 = koRound(2, "PAIRED", { koRoundIndex: 1 });
    const workarounds = [{ id: "enterResults", params: { roundNumber: 1 } }];
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds })] })));
    function EmbeddedTeamView(_props: { steerRoundNumber?: number | null }) {
      return <div data-testid="embedded-team-view" />;
    }
    const v = mountKo({
      isTeam: true,
      initialRounds: [r1.round, r2],
      initialPairings: [r1.pairings, { roundId: "k2", pairings: [] }],
      teamResultEntry: <EmbeddedTeamView />,
    });
    await v.settle();
    await v.click(LIST);
    expect(propsOf(v.tree, EmbeddedTeamView).steerRoundNumber).toBe(2);
    await v.click({ testId: "workaround-enterResults" });
    expect(propsOf(v.tree, EmbeddedTeamView).steerRoundNumber).toBe(1);
  });
});

describe("readiness", () => {
  it("is asked on mount (also for KNOCKOUT_TEAM) but not on a foreign stage tab", async () => {
    await mountKo().settle();
    await mountKo({ isTeam: true }).settle();
    expect(api.sent("GET", READINESS)).toHaveLength(2);
    const v = mountKo({ generationSuppressed: true });
    await v.settle();
    expect(api.sent("GET", READINESS)).toHaveLength(2);
    expect(has(v.tree, (el) => el.type === ReadinessPanel)).toBe(false);
    expect(has(v.tree, FIRST)).toBe(false);
  });

  it("an acknowledgeable block lets the next round be attempted over an unfinished round", async () => {
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { overridable: true })] })));
    const v = await semisInList("PAIRED");
    expect(has(v.tree, NEXT)).toBe(true);
  });
});

describe("preview", () => {
  it("previews the next round and commits exactly that plan", async () => {
    api.on("POST", `${T}/rounds?preview=1`, json(200, previewData()));
    api.on("POST", `${T}/rounds`, json(201, {}));
    const v = mountKo();
    await v.settle();
    await v.click({ testId: "preview-next-round" });
    await v.click({ testId: "round-preview-commit" });
    expect(api.mutations()).toEqual([
      { method: "POST", url: `${T}/rounds?preview=1`, body: undefined },
      { method: "POST", url: `${T}/rounds`, body: { previewHash: "hash-1", previewToken: "token-1" } },
    ]);
    expect(toast.success).toHaveBeenCalledWith("pairing.roundGenerated");
  });
});

describe("fill with random results (test copy)", () => {
  it("individual: fills the selected round, reloads readiness and refreshes", async () => {
    api.on("POST", `${T}/rounds/1/fill-random`, json(200, { seed: 1, filled: 2, roundNumber: 1, status: "COMPLETED" }));
    const v = await semisInList("PAIRED", { isTestCopy: true });
    const loads = api.sent("GET", READINESS).length;
    await v.click({ testId: "fill-random-confirm" });
    expect(api.sent("POST", `${T}/rounds/1/fill-random`)).toHaveLength(1);
    expect(router.refresh).toHaveBeenCalled();
    expect(api.sent("GET", READINESS).length).toBeGreaterThan(loads);
  });

  it("teams: not here (the embedded team view carries it)", async () => {
    expect(has((await semisInList("PAIRED", { isTestCopy: true, isTeam: true })).tree, { testId: "fill-random-round" })).toBe(false);
  });
});

// ─── Bracket, labels, Chess960 ───────────────────────────────────────────────

describe("bracket", () => {
  it("single elimination: one winner section, scores per player, the decided winner", async () => {
    const s = semis("COMPLETED", "WHITE_WIN", "BLACK_WIN");
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings] });
    await v.settle();
    expect(has(v.tree, { testId: "bracket-section-winner" })).toBe(true);
    expect(has(v.tree, { testId: "bracket-section-loser" })).toBe(false);
    expect(bracketOf(v.tree).sections[0].columns[0].matches.map((m) => [m.winnerId, m.totalA, m.totalB])).toEqual([
      ["p1", 1, 0],
      ["p3", 0, 1],
    ]);
  });

  it.each([
    ["single final", ["GRAND_FINAL"]],
    ["bracket reset", ["GRAND_FINAL", "GRAND_FINAL_RESET"]],
  ])("double elimination (%s): winner, loser and grand-final sections", async (_mode, finals) => {
    const rounds = [
      koRound(1, "COMPLETED"),
      koRound(2, "COMPLETED", { koBracketType: "LOSER", koRoundIndex: 0 }),
      ...finals.map((type, i) => koRound(3 + i, "PAIRED", { koBracketType: type, koRoundIndex: 0 })),
    ];
    const pairings = rounds.map((r) => ({ roundId: r.id, pairings: [game(`g${r.roundNumber}`, 1, 1, A, B)] }));
    const v = mountKo({ initialRounds: rounds, initialPairings: pairings, doubleElimination: true });
    await v.settle();
    // One drawing for both brackets (double-elim-layout.ts).
    expect(has(v.tree, { testId: "bracket-section-winner" })).toBe(false);
    expect(bracketOf(v.tree).sections.map((s) => s.kind)).toEqual(["WINNER", "LOSER", "GRAND_FINAL"]);
    const grandFinal = bracketOf(v.tree).sections.find((s) => s.kind === "GRAND_FINAL")!;
    expect(grandFinal.columns.map((c) => c.koBracketType)).toEqual(finals);
  });

  it("the bracket/list switcher and round tabs stay for read-only viewers", async () => {
    const v = await semisInList("PAIRED", { readOnly: true });
    expect(has(v.tree, { label: "pairing.bracketView" })).toBe(true);
    expect(controls(v.tree, (el) => el.type === "button" && /^knockout\.roundLabel/.test(compactText(el))).length).toBe(1);
  });
});

describe("round tabs say which round is on show", () => {
  it("the selected round's button is aria-pressed, the others not; choosing another moves it", async () => {
    const r1 = semis("COMPLETED", "WHITE_WIN");
    const r2 = { round: koRound(2, "PAIRED"), pairings: { roundId: "k2", pairings: [game("g3", 1, 1, A, C)] } };
    const v = mountKo({ initialRounds: [r1.round, r2.round], initialPairings: [r1.pairings, r2.pairings] });
    await v.settle();
    const isRoundButton = (el: { type: unknown; props: Record<string, unknown> }) => el.type === "button" && "aria-pressed" in el.props && /^knockout\.roundLabel/.test(compactText(el));
    const roundButtons = () => controls(v.tree, isRoundButton);
    const pressed = () => roundButtons().map((el) => el.props["aria-pressed"]);
    expect(pressed()).toEqual([false, true]);
    const first = roundButtons()[0];
    await v.click((el) => el === first);
    expect(pressed()).toEqual([true, false]);
  });
});

describe("multi-game matches and tiebreak rounds", () => {
  it("the list shows every game of a match from the start", async () => {
    const r = koRound(1, "IN_PROGRESS");
    const games = [game("g1", 1, 1, A, D, "WHITE_WIN"), game("g1b", 1, 2, D, A), game("g2", 2, 1, B, C), game("g2b", 2, 2, C, B)];
    const v = mountKo({ initialRounds: [r], initialPairings: [{ roundId: "k1", pairings: games }], koRules: { koGamesPerMatch: 2 } });
    await v.settle();
    await v.click(LIST);
    for (const [slot, g] of [[1, 1], [1, 2], [2, 1], [2, 2]]) {
      expect(() => boardRow(v.tree, matchCell(slot, g)), `match ${slot} game ${g}`).not.toThrow();
    }
  });

  it.each([
    // Anna wins game 1 as white, Dirk wins game 2 as white: 1–1, no winner (per colour it would read 2–0).
    ["each wins with white", "WHITE_WIN", [1, 1, null]],
    // Anna wins both, the second as black: 2–0 for Anna (per colour it would read 1–1).
    ["Anna wins both", "BLACK_WIN", [2, 0, "p1"]],
  ] as const)("the bracket scores a two-game match per player, not per colour: %s", async (_what, second, expected) => {
    const r = koRound(1, "COMPLETED");
    const games = [game("g1", 1, 1, A, D, "WHITE_WIN"), game("g1b", 1, 2, D, A, second), game("g2", 2, 1, B, C, "DRAW"), game("g2b", 2, 2, C, B, "DRAW")];
    const v = mountKo({ initialRounds: [r], initialPairings: [{ roundId: "k1", pairings: games }], koRules: { koGamesPerMatch: 2 } });
    await v.settle();
    const match = bracketOf(v.tree).sections[0].columns[0].matches[0];
    expect(match.a!.id).toBe("p1");
    expect([match.totalA, match.totalB, match.winnerId]).toEqual(expected);
  });

  it("a tiebreak round shares the tab of its round; tree and list show its games with the match, named by their stage", async () => {
    const parent = semis("COMPLETED", "DRAW", "WHITE_WIN");
    const tb = koRound(2, "PAIRED", { koRoundIndex: 0, koTiebreakStage: "RAPID", koParentRoundNumber: 1 });
    const v = mountKo({ initialRounds: [parent.round, tb], initialPairings: [parent.pairings, { roundId: "k2", pairings: [game("g3", 1, 1, D, A)] }] });
    await v.settle();
    const column = bracketOf(v.tree).sections[0].columns[0];
    expect(column.roundNumbers).toEqual([1, 2]);
    expect(column.matches[0].cells.map((c) => c.stage)).toEqual([null, "RAPID"]);
    const tabs = controls(v.tree, (el) => el.type === "button" && "aria-pressed" in el.props && /^knockout\./.test(compactText(el)) && typeof el.props.onClick === "function" && el.props.role !== "tab");
    expect(tabs.map(compactText)).toEqual(["knockout.roundLabel.semiFinal"]);
    await v.click(LIST);
    expect(withClass(v.tree, "ko-block").map(compactText)).toContainEqual(expect.stringContaining("knockout.table.rapid"));
  });
});

describe("Chess960", () => {
  it("ROUND mode: the round's position; an override refreshes; none once completed or read-only", async () => {
    const s = { round: koRound(1, "PAIRED", { chess960Sp: 312 }), pairings: semis("PAIRED").pairings };
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings], chess960: { mode: "ROUND", tournamentSp: null } });
    await v.settle();
    expect(propsOf(v.tree, Chess960PositionBlock).sp).toBe(312);
    (propsOf(v.tree, PositionOverrideDialog).onUpdated as () => void)();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    const ro = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings], chess960: { mode: "ROUND", tournamentSp: null }, readOnly: true });
    await ro.settle();
    expect(findAll(ro.tree, (el) => el.type === PositionOverrideDialog)).toHaveLength(0);
  });

  it("TOURNAMENT mode: the tournament's position; no banner when the team view is embedded", async () => {
    const s = semis("PAIRED");
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings], chess960: { mode: "TOURNAMENT", tournamentSp: 518 } });
    await v.settle();
    expect(propsOf(v.tree, Chess960PositionBlock).sp).toBe(518);
    const team = mountKo({ isTeam: true, initialRounds: [s.round], initialPairings: [s.pairings], chess960: { mode: "TOURNAMENT", tournamentSp: 518 }, teamResultEntry: <div /> });
    await team.settle();
    expect(findAll(team.tree, (el) => el.type === Chess960PositionBlock)).toHaveLength(0);
  });

  it("GAME mode: no banner, a chip and an override per game in the list", async () => {
    const s = { round: koRound(1, "PAIRED"), pairings: { roundId: "k1", pairings: [game("g1", 1, 1, A, D, "NOT_PLAYED", { chess960Sp: 17 }), game("g2", 2, 1, B, C, "NOT_PLAYED", { chess960Sp: 940 })] } };
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings], chess960: { mode: "GAME", tournamentSp: null } });
    await v.settle();
    await v.click(LIST);
    expect(findAll(v.tree, (el) => el.type === Chess960PositionBlock)).toHaveLength(0);
    const perGame = findAll(v.tree, (el) => el.type === PositionOverrideDialog && !el.props.redrawAll);
    expect(perGame.map((el) => el.props.pairingId)).toEqual(["g1", "g2"]);
  });

  it("decision 2026-12-13 (A15): GAME mode: the \"redraw all\" row of the round on show, as in the other views; none once completed or read-only", async () => {
    const s = { round: koRound(1, "PAIRED"), pairings: { roundId: "k1", pairings: [game("g1", 1, 1, A, D, "NOT_PLAYED", { chess960Sp: 17 })] } };
    const redrawAll = (tree: unknown) => findAll(tree, (el) => el.type === PositionOverrideDialog && el.props.redrawAll === true);
    const v = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings], chess960: { mode: "GAME", tournamentSp: null } });
    await v.settle();
    expect(redrawAll(v.tree).map((el) => el.props.roundNumber)).toEqual([1]);
    (redrawAll(v.tree)[0]!.props.onUpdated as () => void)();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    const done = mountKo({ initialRounds: [koRound(1, "COMPLETED")], initialPairings: [s.pairings], chess960: { mode: "GAME", tournamentSp: null } });
    await done.settle();
    expect(redrawAll(done.tree)).toHaveLength(0);
    const ro = mountKo({ initialRounds: [s.round], initialPairings: [s.pairings], chess960: { mode: "GAME", tournamentSp: null }, readOnly: true });
    await ro.settle();
    expect(redrawAll(ro.tree)).toHaveLength(0);
  });
});
