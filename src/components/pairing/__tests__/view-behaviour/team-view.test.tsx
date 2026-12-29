import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * TeamPairingsView (SWISS_TEAM, RR_TEAM standard / manual, and KNOCKOUT_TEAM
 * embedded in the knockout view) driven like an arbiter uses it: what it
 * requests, what it toasts, what it shows (docs/plans/entropy-refactoring-round-2.md,
 * Issue 4, step 0 — the characterization the move onto the shared hooks must keep).
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { TeamPairingsView } from "../../team-pairings-view";
import { SortWarningDialog } from "../../sort-warning-dialog";
import { UnratedLotteryDialog } from "../../unrated-lottery-dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { ReadinessPanel } from "@/components/blocks/readiness-panel";
import { MatchListEditor } from "../../match-list-editor";
import { TeamRoundTabs } from "../../team-round-tabs";
import { isSystem } from "@/lib/tournament-types";
import { Chess960PositionBlock } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import { findAll } from "@/test/element-tree";
import {
  READINESS,
  T,
  blockBody,
  boardRow,
  compactText,
  controls,
  deferred,
  enabledControl,
  fakeApi,
  has,
  isDisabled,
  json,
  mountView,
  networkError,
  playerSelects,
  previewData,
  propsOf,
  readiness,
  resultSelect,
  stubConfirm,
  type FakeApi,
} from "./fixtures";
import { resetSpies, router, toast } from "./spies";
import { ANNA, ARNE, summary, teamRound } from "./team-data";

type Props = Parameters<typeof TeamPairingsView>[0];

let api: FakeApi;
beforeEach(() => {
  resetSpies();
  api = fakeApi();
  stubConfirm(true);
});
afterEach(() => vi.unstubAllGlobals());

function mountTeam(props: Partial<Props> = {}) {
  return mountView(TeamPairingsView, {
    tournamentId: "t1",
    tournamentType: "SWISS_TEAM",
    totalRounds: 5,
    initialRounds: [],
    sortingDisplay: "NATIONAL_RATING",
    ...props,
  } as Props);
}

const tab = (n: number) => ({ label: new RegExp(`^R${n}(?!\\d)`) });
const GENERATE = { label: "pairing.generateRound" };
const roundGets = () => api.requests.filter((r) => r.method === "GET" && /\/rounds\/\d+$/.test(r.url)).map((r) => r.url);

/** Serve rounds 1..n from GET /rounds/:n. */
function serveRounds(...rounds: ReturnType<typeof teamRound>[]) {
  for (const r of rounds) api.on("GET", `${T}/rounds/${r.roundNumber}`, json(200, r));
}

// ─── Round selection and loading ────────────────────────────────────────────

describe("round selection and loading", () => {
  it("the tab of the round on show is aria-pressed, the others not; choosing another moves it", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED"), summary(2, "PAIRED")] });
    await v.settle();
    const pressed = () => [1, 2].map((n) => controls(v.tree, tab(n))[0].props["aria-pressed"]);
    expect(pressed()).toEqual([false, true]);
    await v.click(tab(1));
    expect(pressed()).toEqual([true, false]);
  });

  it("lists the non-pending rounds as tabs and loads the latest one", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2));
    const v = mountTeam({
      tournamentType: "RR_TEAM",
      initialRounds: [summary(1, "COMPLETED"), summary(2, "PAIRED"), summary(3, "PENDING")],
    });
    await v.settle();
    expect(has(v.tree, tab(1))).toBe(true);
    expect(has(v.tree, tab(2))).toBe(true);
    expect(has(v.tree, tab(3))).toBe(false);
    expect(roundGets()).toEqual([`${T}/rounds/2`]);
    expect(v.html).toContain("Anna");
  });

  it("loads a round once: switching back shows it from the cache", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED"), summary(2, "PAIRED")] });
    await v.settle();
    await v.click(tab(1));
    await v.click(tab(2));
    await v.click(tab(1));
    expect(roundGets()).toEqual([`${T}/rounds/2`, `${T}/rounds/1`]);
  });

  it("the tab's status follows the round loaded", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    v.render();
    expect(controls(v.tree, tab(1)).map((el) => el.props)).toHaveLength(1);
    const before = v.html;
    await v.settle();
    expect(before).toContain("○");
    expect(v.html).toContain("✓");
  });

  it("re-syncs from new initialRounds: keeps a selection that still exists, else the latest; none → empty state", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2), teamRound(3));
    const initial = [summary(1, "COMPLETED"), summary(2, "PAIRED")];
    const v = mountTeam({ initialRounds: initial });
    await v.settle();
    await v.click(tab(1));
    const props = (rounds: ReturnType<typeof summary>[]) =>
      ({ tournamentId: "t1", tournamentType: "SWISS_TEAM", totalRounds: 5, initialRounds: rounds, sortingDisplay: "NATIONAL_RATING" }) as Props;

    await v.settle(props([summary(1, "COMPLETED"), summary(2, "COMPLETED"), summary(3, "PAIRED")]));
    expect(has(v.tree, tab(3))).toBe(true);
    expect(enabledControl(v.tree, tab(1)).props.variant).toBe("default");

    await v.settle(props([summary(2, "COMPLETED"), summary(3, "PAIRED")]));
    expect(enabledControl(v.tree, tab(3)).props.variant).toBe("default");

    await v.settle(props([]));
    expect(v.html).toContain("pairing.noRoundsYetSwiss");
    expect(v.html).not.toContain("Anna");
  });

  it("a round the new list no longer has is loaded fresh when its number comes back", async () => {
    serveRounds(teamRound(1));
    const props = (rounds: ReturnType<typeof summary>[]) =>
      ({ tournamentId: "t1", tournamentType: "SWISS_TEAM", totalRounds: 5, initialRounds: rounds, sortingDisplay: "NATIONAL_RATING" }) as Props;
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.settle(props([]));
    await v.settle(props([summary(1, "PAIRED")]));
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/1`]);
  });

  it("shows the match points each team takes into the round", async () => {
    serveRounds(teamRound(3));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED"), summary(2, "COMPLETED"), summary(3, "PAIRED")] });
    await v.settle();
    expect(v.html.match(/data-testid="score-before"/g)).toHaveLength(2);
    expect(v.html).toContain('title="pairing.matchPointsBeforeRound"');
  });
});

// ─── Generate ───────────────────────────────────────────────────────────────

describe("generate", () => {
  it("SWISS_TEAM: the answered round becomes the selected tab and shows its matches", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2));
    api.on("POST", `${T}/rounds`, json(201, teamRound(2)));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    await v.click(GENERATE);
    expect(api.sent("POST", `${T}/rounds`)).toHaveLength(1);
    expect(enabledControl(v.tree, tab(2)).props.variant).toBe("default");
    expect(boardRow(v.tree, 1)).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("RR_TEAM: the whole schedule answers as an array and the LAST round is selected", async () => {
    serveRounds(teamRound(1), teamRound(2), teamRound(3));
    api.on("POST", `${T}/rounds`, json(201, [summary(1, "PAIRED"), summary(2, "PAIRED"), summary(3, "PAIRED")]));
    const v = mountTeam({ tournamentType: "RR_TEAM" });
    await v.settle();
    expect(v.html).toContain("pairing.noRoundsYetRr");
    await v.click({ label: "pairing.generateAllRounds" });
    expect([1, 2, 3].every((n) => has(v.tree, tab(n)))).toBe(true);
    expect(enabledControl(v.tree, tab(3)).props.variant).toBe("default");
    expect(roundGets()).toEqual([`${T}/rounds/3`]);
  });

  it("shows 'generating' and disables the button while the request runs", async () => {
    const answer = deferred();
    api.on("POST", `${T}/rounds`, () => answer.promise);
    serveRounds(teamRound(1));
    const v = mountTeam();
    await v.settle();
    const click = v.click(GENERATE);
    await new Promise((r) => setTimeout(r, 0));
    v.render();
    expect(isDisabled(v.tree, { label: "common.generating" })).toBe(true);
    answer.resolve(json(201, teamRound(1)));
    await click;
    expect(isDisabled(v.tree, GENERATE)).toBe(true); // round 1 is PAIRED now: nothing to generate
  });

  it("409 PARTICIPANTS_NOT_SORTED opens the sort warning, no toast; 'sort now' sorts the teams then generates without force", async () => {
    api.once("POST", `${T}/rounds`, json(409, { code: "PARTICIPANTS_NOT_SORTED", violations: { teamOrder: true }, criterion: "NATIONAL_RATING" }));
    api.on("POST", `${T}/teams/sort`, json(200, {}));
    api.on("POST", `${T}/rounds`, json(201, teamRound(1)));
    serveRounds(teamRound(1));
    const v = mountTeam({ canChangeSortCriterion: true });
    await v.settle();
    await v.click(GENERATE);
    expect(propsOf(v.tree, SortWarningDialog).open).toBe(true);
    expect(propsOf(v.tree, SortWarningDialog).canChangeCriterion).toBe(true);
    expect(Object.values(toast).every((fn) => fn.mock.calls.length === 0)).toBe(true);

    await v.click({ label: "pairing.sortNowAndContinue" });
    expect(api.mutations()).toEqual([
      { method: "POST", url: `${T}/rounds`, body: undefined },
      { method: "POST", url: `${T}/teams/sort`, body: { mode: "rating_avg" } },
      { method: "POST", url: `${T}/rounds`, body: undefined },
    ]);
    expect(propsOf(v.tree, SortWarningDialog).open).toBe(false);
  });

  it("'continue anyway' generates with force", async () => {
    api.once("POST", `${T}/rounds`, json(409, { code: "PARTICIPANTS_NOT_SORTED", violations: { teamOrder: true } }));
    api.on("POST", `${T}/rounds?force=1`, json(201, teamRound(1)));
    serveRounds(teamRound(1));
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    await v.click({ label: "pairing.continueAnyway" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?force=1`]);
  });

  it("SWISS_TEAM round 1 refused for unrated teams offers the lottery (no toast); confirming draws and generates", async () => {
    api.once("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2, affectedNames: ["Alpha"] }));
    api.on("POST", `${T}/rounds?unratedLottery=1`, json(201, teamRound(1)));
    serveRounds(teamRound(1));
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    expect(propsOf(v.tree, UnratedLotteryDialog)).toMatchObject({ open: true, kind: "teams", warning: { count: 2 } });
    expect(Object.values(toast).every((fn) => fn.mock.calls.length === 0)).toBe(true);
    await v.click({ label: "pairing.unratedLotteryConfirm" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?unratedLottery=1`]);
    expect(toast.success).toHaveBeenCalledWith("pairing.unratedLotteryApplied");
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(false);
  });

  it("the explained 409 NO_RATING_FOR_DISPLAY offering the draw opens the lottery, not the blocked dialog", async () => {
    api.once(
      "POST",
      `${T}/rounds`,
      json(409, { ...blockBody("NO_RATING_FOR_DISPLAY", { workarounds: [{ id: "drawUnratedLottery" }] }), count: 3 }),
    );
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(true);
    expect(has(v.tree, { testId: "blocked-action-dialog" })).toBe(false);
  });

  it("a refused lottery call does not reopen the dialog: it is toasted", async () => {
    api.on("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2 }));
    api.on("POST", `${T}/rounds?unratedLottery=1`, json(400, { code: "NO_RATING_FOR_DISPLAY", error: "still unrated" }));
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    await v.click({ label: "pairing.unratedLotteryConfirm" });
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(false);
    expect(toast.error.mock.calls[0][0]).toBe("still unrated");
  });

  it.each([
    ["RR_TEAM", undefined, [] as ReturnType<typeof summary>[]],
    // Decision 2026-12-13 (A15): the round-1 lottery is SWISS_TEAM's only —
    // the server never offers it to a team round robin made round by round.
    ["RR_TEAM", "manual", [] as ReturnType<typeof summary>[]],
    ["SWISS_TEAM", undefined, [summary(1, "COMPLETED")]],
  ])("%s (%s) with rounds %j: no lottery, the refusal is toasted", async (type, rrMode, rounds) => {
    api.on("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", error: "unrated", count: 2 }));
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ tournamentType: type, rrMode, initialRounds: rounds });
    await v.settle();
    await v.click(type === "RR_TEAM" && rrMode !== "manual" ? { label: "pairing.generateAllRounds" } : GENERATE);
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(false);
    expect(toast.error.mock.calls[0][0]).toBe("unrated");
  });

  // Review F4: the lottery follows the system in effect for what is shown
  // (the stage's, as the server keys it), not the tournament type.
  it("an RR_TEAM-typed tournament whose stage pairs SWISS_TEAM offers the lottery; a SWISS_TEAM type on a team round-robin stage does not", async () => {
    api.once("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2 }));
    let v = mountTeam({ tournamentType: "RR_TEAM", pairingSystem: "SWISS_TEAM" } as Partial<Props>);
    await v.settle();
    await v.click(GENERATE);
    expect(propsOf(v.tree, UnratedLotteryDialog)).toMatchObject({ open: true, warning: { count: 2 } });
    api.once("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", error: "unrated", count: 2 }));
    v = mountTeam({ tournamentType: "SWISS_TEAM", pairingSystem: "RR_TEAM", rrMode: "manual" } as Partial<Props>);
    await v.settle();
    await v.click(GENERATE);
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(false);
    expect(toast.error.mock.calls.at(-1)![0]).toBe("unrated");
  });

  it("any other explained block opens the blocked dialog; accepting resends with the acknowledgement", async () => {
    api.once("POST", `${T}/rounds`, json(409, blockBody("LATE_ENTRY", { overridable: true, ack: "LATE_ENTRY" })));
    api.on("POST", `${T}/rounds?ack=LATE_ENTRY`, json(201, teamRound(1)));
    serveRounds(teamRound(1));
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "LATE_ENTRY" });
    expect(toast.error).not.toHaveBeenCalled();
    await v.click({ testId: "blocked-action-accept" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?ack=LATE_ENTRY`]);
    expect(propsOf(v.tree, BlockedActionDialog).block).toBeNull();
  });

  it("any other refusal: toast with the server's message and a 'pair manually' action that makes a round by hand", async () => {
    api.on("POST", `${T}/rounds`, json(400, { error: "no legal pairing" }));
    api.on("POST", `${T}/rounds?manual=1`, json(201, teamRound(1)));
    api.on("GET", `${T}/teams`, json(200, []));
    serveRounds(teamRound(1));
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    expect(toast.error).toHaveBeenCalledTimes(1);
    const [message, options] = toast.error.mock.calls[0];
    expect(message).toBe("no legal pairing");
    expect(Object.keys(options)).toEqual(["action"]);
    expect(options.action.label).toBe("pairing.pairManually");
    await options.action.onClick();
    await v.settle();
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?manual=1`]);
  });

  it("without a server message the toast says pairing.failedGenerateRound", async () => {
    api.on("POST", `${T}/rounds`, json(400, {}));
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    expect(toast.error.mock.calls[0][0]).toBe("pairing.failedGenerateRound");
  });

  it.each([
    ["PARTICIPANTS_CHANGED_DURING_GENERATION"],
    ["ROUNDS_CHANGED_DURING_GENERATION"],
    ["TOURNAMENT_TYPE_CHANGED"],
    ["ENTRANTS_CHANGED_DURING_GENERATION"],
  ])("a concurrent change (409 %s) toasts the message only: generating again is the fix", async (code) => {
    api.on("POST", `${T}/rounds`, json(409, { error: "changed", code }));
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    expect(toast.error).toHaveBeenCalledWith("changed", { action: undefined });
    expect(isDisabled(v.tree, GENERATE)).toBe(false);
  });

  it("decision 2026-12-13 (A15): KNOCKOUT_TEAM (embedded): no generate button — the bracket view generates", async () => {
    const v = mountTeam({ tournamentType: "KNOCKOUT_TEAM" });
    await v.settle();
    expect(has(v.tree, GENERATE)).toBe(false);
    const started = mountTeam({ tournamentType: "KNOCKOUT_TEAM", initialRounds: [summary(1, "COMPLETED")] });
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    await started.settle();
    expect(has(started.tree, GENERATE)).toBe(false);
    expect(api.mutations()).toEqual([]);
  });

  it("review F1: a SWISS_TEAM converted after rounds, its appended KNOCKOUT_TEAM stage on show: no generate, pair-manually or preview button", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ tournamentType: "SWISS_TEAM", pairingSystem: "KNOCKOUT_TEAM", initialRounds: [summary(1, "COMPLETED")] } as Partial<Props>);
    await v.settle();
    expect(has(v.tree, GENERATE)).toBe(false);
    expect(has(v.tree, { testId: "create-manual-round" })).toBe(false);
    expect(has(v.tree, { testId: "preview-next-round" })).toBe(false);
    // The Swiss-team stage of the same tournament keeps its button.
    const swiss = mountTeam({ tournamentType: "SWISS_TEAM", pairingSystem: "SWISS_TEAM", initialRounds: [summary(1, "COMPLETED")] } as Partial<Props>);
    await swiss.settle();
    expect(has(swiss.tree, GENERATE)).toBe(true);
  });

  it.each([
    ["a network failure", networkError()],
    ["a non-JSON error page (proxy 502)", { status: 502, text: "<html>Bad gateway</html>" }],
  ])("%s is toasted as pairing.failedGenerateRound and the button works again", async (_what, reply) => {
    api.on("POST", `${T}/rounds`, reply as never);
    const v = mountTeam();
    await v.settle();
    await v.click(GENERATE);
    expect(toast.error).toHaveBeenCalledWith("pairing.failedGenerateRound");
    expect(isDisabled(v.tree, GENERATE)).toBe(false);
  });

  it("the generate button stays disabled over an unfinished round, and is enabled when readiness allows an acknowledged attempt", async () => {
    serveRounds(teamRound(1));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    expect(isDisabled(v.tree, GENERATE)).toBe(true);

    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { overridable: true })] })));
    const w = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await w.settle();
    expect(isDisabled(w.tree, GENERATE)).toBe(false);
  });

  it("the stage budget, not the pipeline's rounds, caps generation", async () => {
    serveRounds(teamRound(2, { status: "COMPLETED" }));
    const rounds = [summary(1, "COMPLETED"), summary(2, "COMPLETED")];
    const full = mountTeam({ initialRounds: rounds, totalRounds: 9, stageRoundBudget: 2 });
    await full.settle();
    expect(isDisabled(full.tree, GENERATE)).toBe(true);
    const open = mountTeam({ initialRounds: rounds, totalRounds: 9, stageRoundBudget: 5 });
    await open.settle();
    expect(isDisabled(open.tree, GENERATE)).toBe(false);
  });
});

// ─── Round made by hand and the match editor ────────────────────────────────

describe("round made by hand and the team match editor", () => {
  it("creates the round, selects it, says so, and opens the editor with the teams", async () => {
    api.on("POST", `${T}/rounds?manual=1`, json(201, teamRound(2)));
    api.on("GET", `${T}/teams`, json(200, [{ id: "tA", name: "Alpha" }, { id: "tB", name: "Bravo" }]));
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    await v.click({ testId: "create-manual-round" });
    expect(toast.success).toHaveBeenCalledWith('pairing.manualRound.created{"roundNumber":2}');
    expect(enabledControl(v.tree, tab(2)).props.variant).toBe("default");
    expect(api.sent("GET", `${T}/teams`)).toHaveLength(1);
    const editor = propsOf(v.tree, MatchListEditor);
    expect(editor).toMatchObject({ kind: "team", knockout: false });
    expect((editor.participants as { id: string }[]).map((p) => p.id)).toEqual(["tA", "tB"]);
  });

  it("a refused round made by hand is toasted (server message, else manualRound.failed); a thrown one too", async () => {
    api.once("POST", `${T}/rounds?manual=1`, json(400, { error: "no teams" }));
    api.once("POST", `${T}/rounds?manual=1`, json(400, {}));
    api.once("POST", `${T}/rounds?manual=1`, networkError());
    const v = mountTeam();
    await v.settle();
    await v.click({ testId: "create-manual-round" });
    await v.click({ testId: "create-manual-round" });
    await v.click({ testId: "create-manual-round" });
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["no teams", "pairing.manualRound.failed", "pairing.manualRound.failed"]);
  });

  it("an explained block of the round made by hand asks first; accepting resends with the acknowledgement in the body", async () => {
    api.once("POST", `${T}/rounds?manual=1`, json(409, blockBody("ROUND_NOT_FINISHED", { overridable: true })));
    api.on("POST", `${T}/rounds?manual=1`, json(201, teamRound(1)));
    api.on("GET", `${T}/teams`, json(200, []));
    serveRounds(teamRound(1));
    const v = mountTeam();
    await v.settle();
    await v.click({ testId: "create-manual-round" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.sent("POST", `${T}/rounds?manual=1`).map((r) => r.body)).toEqual([
      undefined,
      { acknowledge: ["ROUND_NOT_FINISHED"] },
    ]);
  });

  it("'edit matches' on a paired round opens the editor; saving an unchanged list closes it without a request", async () => {
    serveRounds(teamRound(1));
    api.on("GET", `${T}/teams`, json(200, []));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.click({ testId: "edit-team-matches" });
    expect(has(v.tree, (el) => el.type === MatchListEditor)).toBe(true);
    expect(has(v.tree, { testId: "edit-team-matches" })).toBe(false);
    await v.click({ testId: "match-editor-save" });
    expect(api.mutations()).toEqual([]);
    expect(has(v.tree, (el) => el.type === MatchListEditor)).toBe(false);
  });

  it("saving a changed list PATCHes the team pairings, toasts saved and each short roster", async () => {
    serveRounds(teamRound(1));
    api.on("GET", `${T}/teams`, json(200, [{ id: "tA", name: "Alpha" }, { id: "tB", name: "Bravo" }]));
    api.on("PATCH", `${T}/rounds/1/team-pairings`, json(200, { ...teamRound(1), warnings: [{ name: "Bravo", missingBoards: 1 }] }));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.click({ testId: "edit-team-matches" });
    const editor = propsOf(v.tree, MatchListEditor);
    const matches = editor.matches as { home: string | null; away: string | null }[];
    (editor.onChange as (m: unknown) => void)(matches.map((m) => ({ ...m, home: m.away, away: m.home })));
    await v.settle();
    await v.click({ testId: "match-editor-save" });
    const patch = api.sent("PATCH", `${T}/rounds/1/team-pairings`);
    expect(patch).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith("pairing.teamEditor.saved");
    expect(toast.warning).toHaveBeenCalledWith('pairing.teamEditor.shortRoster{"team":"Bravo","boards":1}');
    expect(has(v.tree, (el) => el.type === MatchListEditor)).toBe(false);
  });

  // Review F2: the team editor's way out reloads instead of re-showing the
  // cached PAIRED round with the editor open.
  it("ROUND_NOT_PAIRED's way out 'enter results' closes the editor and reloads the round from the server", async () => {
    serveRounds(teamRound(1));
    api.on("GET", `${T}/teams`, json(200, [{ id: "tA", name: "Alpha" }, { id: "tB", name: "Bravo" }]));
    api.on(
      "PATCH",
      `${T}/rounds/1/team-pairings`,
      json(409, blockBody("ROUND_NOT_PAIRED", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })),
    );
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.click({ testId: "edit-team-matches" });
    const editor = propsOf(v.tree, MatchListEditor);
    const matches = editor.matches as { home: string | null; away: string | null }[];
    (editor.onChange as (m: unknown) => void)(matches.map((m) => ({ ...m, home: m.away, away: m.home })));
    await v.settle();
    await v.click({ testId: "match-editor-save" });
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    await v.click({ testId: "blocked-workaround-enterResults" });
    expect(has(v.tree, (el) => el.type === MatchListEditor)).toBe(false);
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/1`]);
  });

  it("an 'enter results' way out naming a round the view does not list (a PENDING placeholder) does nothing", async () => {
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }), teamRound(2));
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "enterResults", params: { roundNumber: 3 } }] })] })));
    const v = mountTeam({ initialRounds: [summary(1, "IN_PROGRESS"), summary(2, "PAIRED"), summary(3, "PENDING")] });
    await v.settle();
    await v.click({ testId: "workaround-enterResults" });
    expect(roundGets()).toEqual([`${T}/rounds/2`]);
    expect(propsOf(v.tree, TeamRoundTabs).selectedRound).toBe(2);
  });

  it("KNOCKOUT_TEAM: neither a round by hand nor a preview here (the bracket view offers them)", async () => {
    const v = mountTeam({ tournamentType: "KNOCKOUT_TEAM" });
    await v.settle();
    expect(has(v.tree, { testId: "create-manual-round" })).toBe(false);
    expect(has(v.tree, { testId: "preview-next-round" })).toBe(false);
  });
});

// ─── Delete, reopen, force-complete ─────────────────────────────────────────

describe("delete round", () => {
  it("SWISS_TEAM: the dialog's delete removes the round and shows the one before", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2));
    api.on("DELETE", `${T}/rounds/2`, json(200, { success: true, scope: "single" }));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED"), summary(2, "PAIRED")] });
    await v.settle();
    expect(v.html).toContain("pairing.deleteRound");
    await v.click({ label: "common.delete" });
    expect(api.mutations()).toEqual([{ method: "DELETE", url: `${T}/rounds/2`, body: undefined }]);
    expect(has(v.tree, tab(2))).toBe(false);
    expect(enabledControl(v.tree, tab(1)).props.variant).toBe("default");
    expect(roundGets()).toEqual([`${T}/rounds/2`, `${T}/rounds/1`]);
  });

  it("a completed round offers no delete", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    expect(has(v.tree, { label: "common.delete" })).toBe(false);
  });

  it("RR_TEAM: 'reset' deletes the whole schedule", async () => {
    serveRounds(teamRound(1), teamRound(2));
    api.on("DELETE", `${T}/rounds/2`, json(200, { success: true, scope: "package" }));
    const v = mountTeam({ tournamentType: "RR_TEAM", initialRounds: [summary(1, "PAIRED"), summary(2, "PAIRED")] });
    await v.settle();
    expect(v.html).toContain("pairing.resetAllPairings");
    await v.click({ label: "common.reset" });
    expect(api.mutations().map((r) => `${r.method} ${r.url}`)).toEqual([`DELETE ${T}/rounds/2`]);
    expect(has(v.tree, tab(1))).toBe(false);
    expect(v.html).toContain("pairing.noRoundsYetRr");
  });

  it("a schedule with results is an explained block: accepting resends the DELETE with the acknowledgement", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    api.once("DELETE", `${T}/rounds/1`, json(409, blockBody("DELETE_SCHEDULE_WITH_RESULTS", { overridable: true })));
    api.on("DELETE", `${T}/rounds/1`, json(200, { scope: "package" }));
    const v = mountTeam({ tournamentType: "RR_TEAM", initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    await v.click({ label: "common.reset" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.sent("DELETE", `${T}/rounds/1`).map((r) => r.body)).toEqual([
      undefined,
      { acknowledge: ["DELETE_SCHEDULE_WITH_RESULTS"] },
    ]);
  });

  it("a refused delete is toasted (server message, else pairing.failedDeleteRound) and the round stays", async () => {
    serveRounds(teamRound(1));
    api.once("DELETE", `${T}/rounds/1`, json(400, { error: "locked" }));
    api.once("DELETE", `${T}/rounds/1`, json(400, {}));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.click({ label: "common.delete" });
    await v.click({ label: "common.delete" });
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["locked", "pairing.failedDeleteRound"]);
    expect(has(v.tree, tab(1))).toBe(true);
  });

  it.each([
    ["a network failure", networkError()],
    ["a non-JSON error page (proxy 502)", { status: 502, text: "<html>Bad gateway</html>" }],
  ])("%s is toasted as pairing.failedDeleteRound, like the other two views, and the round stays", async (_what, reply) => {
    serveRounds(teamRound(1));
    api.on("DELETE", `${T}/rounds/1`, reply as never);
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await expect(v.click({ label: "common.delete" })).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledWith("pairing.failedDeleteRound");
    expect(has(v.tree, tab(1))).toBe(true);
  });
});

describe("reopen", () => {
  it("SWISS_TEAM with the config permission: confirm, PATCH reopen, the tab takes the new status, the round is loaded again", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    api.on("PATCH", `${T}/rounds/1`, json(200, { ...teamRound(1), status: "IN_PROGRESS" }));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")], canReopenRound: true });
    await v.settle();
    api.on("GET", `${T}/rounds/1`, json(200, teamRound(1, { status: "IN_PROGRESS" })));
    await v.click({ testId: "team-reopen-round" });
    expect(confirm).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
    expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/rounds/1`, body: { action: "reopen" } }]);
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/1`]);
    expect(v.html).toContain("●");
    expect(has(v.tree, { testId: "team-reopen-round" })).toBe(false);
  });

  it("while the reopen runs the button is disabled and reads common.loading", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const answer = deferred();
    api.on("PATCH", `${T}/rounds/1`, () => answer.promise);
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")], canReopenRound: true });
    await v.settle();
    expect(compactText(enabledControl(v.tree, { testId: "team-reopen-round" }))).toBe("pairing.reopenRound");
    const click = v.click({ testId: "team-reopen-round" });
    await new Promise((r) => setTimeout(r, 0));
    v.render();
    expect(isDisabled(v.tree, { testId: "team-reopen-round" })).toBe(true);
    expect(compactText(controls(v.tree, { testId: "team-reopen-round" })[0])).toBe("common.loading");
    answer.resolve(json(400, {}));
    await click;
    expect(isDisabled(v.tree, { testId: "team-reopen-round" })).toBe(false);
    expect(compactText(controls(v.tree, { testId: "team-reopen-round" })[0])).toBe("pairing.reopenRound");
  });

  it("declining the confirm sends nothing; a refusal is toasted", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    api.on("PATCH", `${T}/rounds/1`, json(400, {}));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")], canReopenRound: true });
    await v.settle();
    stubConfirm(false);
    await v.click({ testId: "team-reopen-round" });
    expect(api.mutations()).toEqual([]);
    stubConfirm(true);
    await v.click({ testId: "team-reopen-round" });
    expect(toast.error).toHaveBeenCalledWith("pairing.failedReopenRound");
  });

  it.each([
    ["without the permission", { tournamentType: "SWISS_TEAM", canReopenRound: false }],
    ["RR_TEAM in its standard mode", { tournamentType: "RR_TEAM", canReopenRound: true }],
  ])("no reopen %s", async (_what, props) => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ ...props, initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    expect(has(v.tree, { testId: "team-reopen-round" })).toBe(false);
  });

  it("RR_TEAM in manual mode reopens like Swiss team", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ tournamentType: "RR_TEAM", rrMode: "manual", canReopenRound: true, initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    expect(has(v.tree, { testId: "team-reopen-round" })).toBe(true);
  });
});

describe("force-complete a stuck round (the readiness panel's way out)", () => {
  it("asks first (FORCE_COMPLETE_ROUND), then completes, reloads the round and the readiness, and says so", async () => {
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }));
    api.on(
      "GET",
      READINESS,
      json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "forceCompleteRound", params: { roundNumber: 1 } }] })] })),
    );
    api.once("PATCH", `${T}/rounds/1`, json(409, blockBody("FORCE_COMPLETE_ROUND", { overridable: true })));
    api.on("PATCH", `${T}/rounds/1`, { status: 204 });
    const v = mountTeam({ initialRounds: [summary(1, "IN_PROGRESS")] });
    await v.settle();
    const readinessLoads = api.sent("GET", READINESS).length;
    await v.click({ testId: "workaround-forceCompleteRound" });
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    await v.click({ testId: "blocked-action-accept" });
    expect(api.sent("PATCH", `${T}/rounds/1`).map((r) => r.body)).toEqual([
      { action: "forceComplete" },
      { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] },
    ]);
    expect(toast.success).toHaveBeenCalledWith('blocks.forceCompleted{"roundNumber":1}');
    expect(v.html).toContain("✓");
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/1`]);
    expect(api.sent("GET", READINESS).length).toBeGreaterThan(readinessLoads);
  });

  it("a round force-completed while another is on show loses its cached data: selecting it loads it again", async () => {
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }), teamRound(2));
    api.on(
      "GET",
      READINESS,
      json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "forceCompleteRound", params: { roundNumber: 1 } }] })] })),
    );
    api.once("PATCH", `${T}/rounds/1`, json(409, blockBody("FORCE_COMPLETE_ROUND", { overridable: true })));
    api.on("PATCH", `${T}/rounds/1`, { status: 204 });
    const v = mountTeam({ initialRounds: [summary(1, "IN_PROGRESS"), summary(2, "PAIRED")] });
    await v.settle();
    await v.click(tab(1));
    await v.click(tab(2));
    expect(roundGets()).toEqual([`${T}/rounds/2`, `${T}/rounds/1`]);
    await v.click({ testId: "workaround-forceCompleteRound" });
    await v.click({ testId: "blocked-action-accept" });
    expect(roundGets()).toEqual([`${T}/rounds/2`, `${T}/rounds/1`]);
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    await v.click(tab(1));
    expect(roundGets()).toEqual([`${T}/rounds/2`, `${T}/rounds/1`, `${T}/rounds/1`]);
  });
});

// ─── Result entry and board order ───────────────────────────────────────────

describe("board results", () => {
  it("PATCHes the board's white-relative result; a later round's match points are reloaded when it is shown again", async () => {
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }), teamRound(2));
    api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1, { board1: "WHITE_WIN", status: "IN_PROGRESS" })));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED"), summary(2, "PAIRED")] });
    await v.settle();
    await v.click(tab(1));
    await v.choose(resultSelect(boardRow(v.tree, 1)), "WHITE_WIN");
    expect(api.mutations()).toEqual([
      { method: "PATCH", url: `${T}/rounds/1`, body: { boardResults: [{ boardPairingId: "bp1-1", result: "WHITE_WIN" }] } },
    ]);
    const before = roundGets().length;
    await v.click(tab(2));
    // Round 2 is cached, but its match points depend on round 1: fetched again.
    expect(roundGets().slice(before)).toEqual([`${T}/rounds/2`]);
  });

  it("a refusal is toasted (server message, else pairing.failedSaveResult) and the board shows its result again", async () => {
    serveRounds(teamRound(1));
    api.once("PATCH", `${T}/rounds/1`, json(400, { error: "closed" }));
    api.once("PATCH", `${T}/rounds/1`, json(400, {}));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.choose(resultSelect(boardRow(v.tree, 1)), "DRAW");
    await v.choose(resultSelect(boardRow(v.tree, 1)), "DRAW");
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["closed", "pairing.failedSaveResult"]);
    expect(resultSelect(boardRow(v.tree, 1)).props.value).toBe("NOT_PLAYED");
  });

  it("a result and a swap entered on the boards still shown after a re-sync moved the selection go to the round shown", async () => {
    // Round 1 on show; the page's new list drops it, so the selection moves
    // to round 3 — whose load has not answered yet. In the render right after
    // the re-sync, round 1's boards are still on show: a click on them must
    // PATCH round 1 (the board ids are round 1's), not round 3.
    serveRounds(teamRound(1), teamRound(2));
    const load3 = deferred();
    api.on("GET", `${T}/rounds/3`, () => load3.promise);
    api.on("PATCH", /\/rounds\/\d+$/, json(400, {}));
    const props = (rounds: ReturnType<typeof summary>[]) =>
      ({ tournamentId: "t1", tournamentType: "SWISS_TEAM", totalRounds: 5, initialRounds: rounds, sortingDisplay: "NATIONAL_RATING" }) as Props;
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED"), summary(2, "PAIRED")] });
    await v.settle();
    await v.click(tab(1));
    const { tree } = v.render(props([summary(2, "PAIRED"), summary(3, "PAIRED")]));
    expect(enabledControl(tree, tab(3)).props.variant).toBe("default");
    const row = boardRow(tree, 1);
    expect(compactText(row)).toContain("Anna");
    await (resultSelect(row).props.onValueChange as (v: string) => Promise<void>)("WHITE_WIN");
    await (playerSelects(row)[0].props.onValueChange as (v: string) => Promise<void>)(ARNE.id);
    expect(api.mutations()).toEqual([
      { method: "PATCH", url: `${T}/rounds/1`, body: { boardResults: [{ boardPairingId: "bp1-1", result: "WHITE_WIN" }] } },
      { method: "PATCH", url: `${T}/rounds/1`, body: { boardPlayerUpdates: expect.arrayContaining([expect.objectContaining({ boardPairingId: "bp1-1" })]) } },
    ]);
    load3.resolve(json(200, teamRound(3)));
    await v.settle();
  });

  it("completed and read-only rounds show results as text", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED", board1: "WHITE_WIN" }));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    expect(() => resultSelect(boardRow(v.tree, 1))).toThrow(/found 0/);
    expect(v.html).toContain("<span>1 - 0</span>");
  });
});

describe("home / away perspective of a board's result", () => {
  // Board 1: white (Anna) is home; board 2: black (Arne) is home. The result
  // column is the home team's view: on board 2 the stored white-relative
  // result is shown and entered flipped.
  const FLIP: Record<string, string> = {
    WHITE_WIN: "BLACK_WIN",
    BLACK_WIN: "WHITE_WIN",
    WHITE_WIN_FORFEIT: "BLACK_WIN_FORFEIT",
    BLACK_WIN_FORFEIT: "WHITE_WIN_FORFEIT",
    DRAW: "DRAW",
    DOUBLE_FORFEIT: "DOUBLE_FORFEIT",
    NOT_PLAYED: "NOT_PLAYED",
  };

  it.each(Object.keys(FLIP))("stored %s: board 1 shows it as is, board 2 (black home) flipped", async (stored) => {
    serveRounds(teamRound(1, { board1: stored, board2: stored, status: "IN_PROGRESS" }));
    const v = mountTeam({ initialRounds: [summary(1, "IN_PROGRESS")] });
    await v.settle();
    expect(resultSelect(boardRow(v.tree, 1)).props.value).toBe(stored);
    expect(resultSelect(boardRow(v.tree, 2)).props.value).toBe(FLIP[stored]);
  });

  it.each(Object.keys(FLIP))("entering %s from the home view sends it as is on board 1, flipped on board 2", async (home) => {
    serveRounds(teamRound(1));
    api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1)));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.choose(resultSelect(boardRow(v.tree, 1)), home);
    await v.choose(resultSelect(boardRow(v.tree, 2)), home);
    expect(api.mutations().map((r) => (r.body as { boardResults: unknown[] }).boardResults[0])).toEqual([
      { boardPairingId: "bp1-1", result: home },
      { boardPairingId: "bp1-2", result: FLIP[home] },
    ]);
  });

  it.each(["WHITE_WIN", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"])("as text (completed): board 2 storing %s reads like board 1 storing its flip", async (stored) => {
    serveRounds(teamRound(1, { status: "COMPLETED", board1: FLIP[stored], board2: stored }));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    const resultCell = (board: number) => compactText(findAll(boardRow(v.tree, board), (el) => el.type === "td")[2]);
    expect(resultCell(2)).toBe(resultCell(1));
    expect(resultCell(2)).not.toBe("—");
  });

  it("the home column follows the side recorded on the board, not the current roster", async () => {
    // Since board 2 was played (Arne black, home) Arne and Berta changed
    // teams: the rosters now say the opposite of what the board recorded.
    const r = teamRound(1, { status: "COMPLETED", board2: "WHITE_WIN" });
    const [home, away] = [r.teamPairings[0].homeTeam, r.teamPairings[0].awayTeam];
    r.teamPairings[0].homeTeam = { ...home, members: [home.members[0], { boardNumber: 2, player: away.members[1].player }] };
    r.teamPairings[0].awayTeam = { ...away, members: [away.members[0], { boardNumber: 2, player: home.members[1].player }] };
    serveRounds(r);
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")] });
    await v.settle();
    const cells = findAll(boardRow(v.tree, 2), (el) => el.type === "td").map(compactText);
    expect(cells[1]).toMatch(/^Arne/);
    expect(cells[3]).toMatch(/^Berta/);
  });
});

describe("board order (player swap)", () => {
  it("picking a team-mate seated on another board swaps the two (two board updates)", async () => {
    serveRounds(teamRound(1));
    api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1)));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    const [home] = playerSelects(boardRow(v.tree, 1));
    expect(home.props.value).toBe(ANNA.id);
    await v.choose(home, ARNE.id);
    expect(api.mutations()).toEqual([
      {
        method: "PATCH",
        url: `${T}/rounds/1`,
        body: {
          boardPlayerUpdates: [
            { boardPairingId: "bp1-1", whitePlayerId: "a2", blackPlayerId: "b1" },
            { boardPairingId: "bp1-2", whitePlayerId: "b2", blackPlayerId: "a1" },
          ],
        },
      },
    ]);
  });

  it("the away column of a board whose white is home swaps the BLACK seat", async () => {
    serveRounds(teamRound(1));
    api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1)));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.choose(playerSelects(boardRow(v.tree, 1))[1], "b2");
    expect((api.mutations()[0].body as { boardPlayerUpdates: unknown[] }).boardPlayerUpdates[0]).toEqual({
      boardPairingId: "bp1-1",
      whitePlayerId: "a1",
      blackPlayerId: "b2",
    });
  });

  it("a board whose black is home swaps the BLACK seat from the home column", async () => {
    serveRounds(teamRound(1));
    api.on("PATCH", `${T}/rounds/1`, json(200, teamRound(1)));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    const [home, away] = playerSelects(boardRow(v.tree, 2));
    expect(home.props.value).toBe(ARNE.id);
    expect(away.props.value).toBe("b2");
    await v.choose(home, ANNA.id);
    expect((api.mutations()[0].body as { boardPlayerUpdates: unknown[] }).boardPlayerUpdates[0]).toEqual({
      boardPairingId: "bp1-2",
      whitePlayerId: "b2",
      blackPlayerId: "a1",
    });
  });

  it("a refused swap is restored and explained: the LINEUP_AFTER_RESULT block, else a toast", async () => {
    serveRounds(teamRound(1));
    api.once("PATCH", `${T}/rounds/1`, json(409, blockBody("LINEUP_AFTER_RESULT", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })));
    api.once("PATCH", `${T}/rounds/1`, json(400, { error: "nope" }));
    api.once("PATCH", `${T}/rounds/1`, json(400, {}));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    await v.choose(playerSelects(boardRow(v.tree, 1))[0], ARNE.id);
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "LINEUP_AFTER_RESULT" });
    expect(playerSelects(boardRow(v.tree, 1))[0].props.value).toBe(ANNA.id);
    expect(toast.error).not.toHaveBeenCalled();
    await v.click({ testId: "blocked-action-cancel" }).catch(() => undefined);
    await v.choose(playerSelects(boardRow(v.tree, 1))[0], ARNE.id);
    await v.choose(playerSelects(boardRow(v.tree, 1))[0], ARNE.id);
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["nope", "common.actionFailed"]);
    expect(playerSelects(boardRow(v.tree, 1))[0].props.value).toBe(ANNA.id);
  });

  it("no player selects once a board has a result, in a completed round or read-only", async () => {
    serveRounds(teamRound(1, { board1: "DRAW" }));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    expect(playerSelects(boardRow(v.tree, 1))).toHaveLength(0);
    expect(playerSelects(boardRow(v.tree, 2))).toHaveLength(2);
  });
});

// ─── Workarounds, readiness, preview, fill random, Chess960 ────────────────

const ALL_WORKAROUNDS = [
  "enterResults",
  "forceCompleteRound",
  "deleteRound",
  "pairManually",
  "tryOtherEngine",
  "previewAgain",
  "reloadRounds",
  "generateWithoutLottery",
  "drawUnratedLottery",
  "resolveTiedMatch",
];

async function blockedWithEverything(type: string, rrMode?: string, pairingSystem?: string) {
  const everything = json(
    409,
    blockBody("SOME_BLOCK", {
      workarounds: ALL_WORKAROUNDS.map((id) => ({ id, params: { roundNumber: 1, engine: "JAVAFO", count: 2 } })),
    }),
  );
  if (isSystem(pairingSystem ?? type, "KNOCKOUT_TEAM")) {
    // The embedded team view does not generate (the bracket view does): its
    // explained blocks come from result entry.
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }));
    api.once("PATCH", `${T}/rounds/1`, everything);
    const v = mountTeam({ tournamentType: type, rrMode, pairingSystem, initialRounds: [summary(1, "IN_PROGRESS")] } as Partial<Props>);
    await v.settle();
    await v.choose(resultSelect(boardRow(v.tree, 1)), "WHITE_WIN");
    return v;
  }
  api.once("POST", `${T}/rounds`, everything);
  const v = mountTeam({ tournamentType: type, rrMode, pairingSystem, initialRounds: [] } as Partial<Props>);
  await v.settle();
  await v.click(isSystem(pairingSystem ?? type, "RR_TEAM") && rrMode !== "manual" ? { label: "pairing.generateAllRounds" } : GENERATE);
  return v;
}

describe("workarounds offered and performed", () => {
  it.each([
    ["SWISS_TEAM", undefined, ["enterResults", "forceCompleteRound", "pairManually", "tryOtherEngine", "previewAgain", "reloadRounds", "generateWithoutLottery", "drawUnratedLottery"]],
    ["RR_TEAM", undefined, ["enterResults", "forceCompleteRound", "pairManually", "previewAgain", "reloadRounds", "generateWithoutLottery"]],
    // Decision 2026-12-13 (A15): no round-1 lottery outside SWISS_TEAM.
    ["RR_TEAM", "manual", ["enterResults", "forceCompleteRound", "pairManually", "previewAgain", "reloadRounds", "generateWithoutLottery"]],
    ["KNOCKOUT_TEAM", undefined, ["enterResults", "forceCompleteRound", "deleteRound", "reloadRounds"]],
    // Review F1/F4: the system in effect (the stage's) decides, not the
    // type — a SWISS_TEAM converted after rounds, its appended KNOCKOUT_TEAM
    // stage on show (the embedded view); an RR_TEAM-typed tournament whose
    // stage pairs SWISS_TEAM.
    ["SWISS_TEAM", undefined, ["enterResults", "forceCompleteRound", "deleteRound", "reloadRounds"], "KNOCKOUT_TEAM"],
    ["RR_TEAM", undefined, ["enterResults", "forceCompleteRound", "pairManually", "tryOtherEngine", "previewAgain", "reloadRounds", "generateWithoutLottery", "drawUnratedLottery"], "SWISS_TEAM"],
  ])("%s (%s) offers %j (system in effect: %s)", async (type, rrMode, ids, pairingSystem?: string) => {
    const v = await blockedWithEverything(type, rrMode, pairingSystem);
    const offered = controls(v.tree, (el) => typeof el.props["data-testid"] === "string" && el.props["data-testid"].startsWith("blocked-workaround-"));
    expect(offered.map((el) => (el.props["data-testid"] as string).replace("blocked-workaround-", ""))).toEqual(ids);
  });

  it("tryOtherEngine generates with that engine; generateWithoutLottery generates plainly", async () => {
    let v = await blockedWithEverything("SWISS_TEAM");
    await v.click({ testId: "blocked-workaround-tryOtherEngine" });
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?engine=JAVAFO`);
    expect(has(v.tree, { testId: "blocked-action-dialog" })).toBe(false);
    v = await blockedWithEverything("SWISS_TEAM");
    await v.click({ testId: "blocked-workaround-generateWithoutLottery" });
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds`);
  });

  it("drawUnratedLottery opens the lottery with the block's count", async () => {
    const v = await blockedWithEverything("SWISS_TEAM");
    await v.click({ testId: "blocked-workaround-drawUnratedLottery" });
    expect(propsOf(v.tree, UnratedLotteryDialog)).toMatchObject({ open: true, warning: { count: 2 } });
  });

  it("pairManually makes a round by hand; reloadRounds refreshes the page's rounds; previewAgain previews", async () => {
    api.on("POST", `${T}/rounds?manual=1`, json(400, {}));
    api.on("POST", `${T}/rounds?preview=1`, json(200, previewData()));
    let v = await blockedWithEverything("SWISS_TEAM");
    await v.click({ testId: "blocked-workaround-pairManually" });
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?manual=1`);
    v = await blockedWithEverything("SWISS_TEAM");
    await v.click({ testId: "blocked-workaround-reloadRounds" });
    expect(router.refresh).toHaveBeenCalledTimes(1);
    v = await blockedWithEverything("SWISS_TEAM");
    await v.click({ testId: "blocked-workaround-previewAgain" });
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?preview=1`);
  });

  it("enterResults selects the named round", async () => {
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }), teamRound(2));
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })] })));
    const v = mountTeam({ initialRounds: [summary(1, "IN_PROGRESS"), summary(2, "PAIRED")] });
    await v.settle();
    await v.click({ testId: "workaround-enterResults" });
    expect(enabledControl(v.tree, tab(1)).props.variant).toBe("default");
  });
});

describe("delete a later round (KNOCKOUT_TEAM, KO_RESULT_LATER_ROUND)", () => {
  const laterRoundBlock = () =>
    json(409, blockBody("KO_RESULT_LATER_ROUND", { workarounds: [{ id: "deleteRound", params: { roundNumber: 2 } }] }));

  it("a result that flips a match a later round was paired from is explained; 'delete round 2' reopens it (completed) and deletes it", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2, { status: "COMPLETED" }));
    api.on("PATCH", `${T}/rounds/1`, laterRoundBlock());
    api.on("PATCH", `${T}/rounds/2`, json(200, { ...teamRound(2), status: "IN_PROGRESS" }));
    api.on("DELETE", `${T}/rounds/2`, json(200, { scope: "single" }));
    const v = mountTeam({ tournamentType: "KNOCKOUT_TEAM", initialRounds: [summary(1, "IN_PROGRESS"), summary(2, "COMPLETED")] });
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }));
    await v.settle();
    await v.click(tab(1));
    await v.choose(resultSelect(boardRow(v.tree, 1)), "WHITE_WIN");
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "KO_RESULT_LATER_ROUND" });
    expect(toast.error).not.toHaveBeenCalled();
    await v.click({ testId: "blocked-workaround-deleteRound" });
    expect(confirm).toHaveBeenCalledWith("pairing.deleteRoundConfirm");
    expect(api.mutations().slice(1)).toEqual([
      { method: "PATCH", url: `${T}/rounds/2`, body: { action: "reopen" } },
      { method: "DELETE", url: `${T}/rounds/2`, body: undefined },
    ]);
    expect(has(v.tree, tab(2))).toBe(false);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("declining the confirm deletes nothing; a refused delete is toasted", async () => {
    serveRounds(teamRound(1, { status: "IN_PROGRESS" }));
    api.on("PATCH", `${T}/rounds/1`, laterRoundBlock());
    api.on("DELETE", `${T}/rounds/2`, json(400, {}));
    const v = mountTeam({ tournamentType: "KNOCKOUT_TEAM", initialRounds: [summary(1, "IN_PROGRESS"), summary(2, "PAIRED")] });
    await v.settle();
    await v.click(tab(1));
    await v.choose(resultSelect(boardRow(v.tree, 1)), "WHITE_WIN");
    stubConfirm(false);
    await v.click({ testId: "blocked-workaround-deleteRound" });
    expect(api.sent("DELETE", `${T}/rounds/2`)).toHaveLength(0);
    stubConfirm(true);
    await v.choose(resultSelect(boardRow(v.tree, 1)), "WHITE_WIN");
    await v.click({ testId: "blocked-workaround-deleteRound" });
    expect(toast.error).toHaveBeenCalledWith("pairing.failedDeleteRound");
  });
});

describe("KNOCKOUT_TEAM: the round on show steered by the bracket view (decision 2026-12-13, A15)", () => {
  it("steerRoundNumber shows that round; a later change shows the next one", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }), teamRound(2));
    const initialRounds = [summary(1, "COMPLETED"), summary(2, "PAIRED")];
    const base = { tournamentId: "t1", tournamentType: "KNOCKOUT_TEAM", totalRounds: 3, initialRounds, sortingDisplay: "NATIONAL_RATING" } as Props;
    const v = mountTeam({ ...base, steerRoundNumber: 2 });
    await v.settle();
    expect(roundGets()).toEqual([`${T}/rounds/2`]);
    await v.settle({ ...base, steerRoundNumber: 1 });
    expect(roundGets()).toEqual([`${T}/rounds/2`, `${T}/rounds/1`]);
    expect(propsOf(v.tree, TeamRoundTabs).selectedRound).toBe(1);
    // The same value again: the arbiter's own tab choice stays.
    await v.click(tab(2));
    await v.settle({ ...base, steerRoundNumber: 1 });
    expect(propsOf(v.tree, TeamRoundTabs).selectedRound).toBe(2);
  });
});

describe("readiness", () => {
  it("is asked for SWISS_TEAM / RR_TEAM and again when a round's status changes", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")] });
    await v.settle();
    expect(api.sent("GET", READINESS).length).toBe(2); // mount, then round 1 loaded as COMPLETED
    expect(has(v.tree, (el) => el.type === ReadinessPanel)).toBe(true);
  });

  it.each([
    ["KNOCKOUT_TEAM (the knockout view shows the panel)", { tournamentType: "KNOCKOUT_TEAM" }],
    ["a foreign stage tab", { generationSuppressed: true }],
  ])("is neither asked nor shown for %s", async (_what, props) => {
    const v = mountTeam(props);
    await v.settle();
    expect(api.sent("GET", READINESS)).toHaveLength(0);
    expect(has(v.tree, (el) => el.type === ReadinessPanel)).toBe(false);
  });
});

describe("preview", () => {
  it("previews the next round and creates exactly the previewed plan", async () => {
    api.on("POST", `${T}/rounds?preview=1`, json(200, previewData()));
    api.on("POST", `${T}/rounds`, json(201, teamRound(1)));
    serveRounds(teamRound(1));
    const v = mountTeam();
    await v.settle();
    await v.click({ testId: "preview-next-round" });
    await v.click({ testId: "round-preview-commit" });
    expect(api.mutations()).toEqual([
      { method: "POST", url: `${T}/rounds?preview=1`, body: undefined },
      { method: "POST", url: `${T}/rounds`, body: { previewHash: "hash-1", previewToken: "token-1" } },
    ]);
    expect(has(v.tree, tab(1))).toBe(true);
  });
});

describe("fill with random results (test copy)", () => {
  it("fills the round on show, then reloads it, its tab status and the readiness", async () => {
    serveRounds(teamRound(1));
    api.on("POST", `${T}/rounds/1/fill-random`, json(200, { seed: 7, filled: 2, roundNumber: 1, status: "COMPLETED" }));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")], isTestCopy: true });
    await v.settle();
    const readinessLoads = api.sent("GET", READINESS).length;
    serveRounds(teamRound(1, { status: "COMPLETED", board1: "DRAW", board2: "DRAW" }));
    await v.click({ testId: "fill-random-confirm" });
    expect(api.sent("POST", `${T}/rounds/1/fill-random`)).toHaveLength(1);
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/1`]);
    expect(v.html).toContain("✓");
    expect(api.sent("GET", READINESS).length).toBeGreaterThan(readinessLoads);
  });

  it("is not offered outside a test copy or read-only", async () => {
    serveRounds(teamRound(1));
    for (const props of [{ isTestCopy: false }, { isTestCopy: true, readOnly: true }]) {
      const v = mountTeam({ initialRounds: [summary(1, "PAIRED")], ...props });
      await v.settle();
      expect(has(v.tree, { testId: "fill-random-round" })).toBe(false);
    }
  });
});

describe("Chess960", () => {
  it("ROUND mode: the round's position in the banner; an override reloads the round", async () => {
    serveRounds(teamRound(1, { chess960Sp: 312 }));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")], chess960: { mode: "ROUND", tournamentSp: null } });
    await v.settle();
    expect(propsOf(v.tree, Chess960PositionBlock).sp).toBe(312);
    const overrides = findAll(v.tree, (el) => el.type === PositionOverrideDialog);
    expect(overrides).toHaveLength(1);
    (overrides[0].props.onUpdated as () => void)();
    await v.settle();
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/1`]);
  });

  it("ROUND mode: no position while another round loads (not the previous round's)", async () => {
    serveRounds(teamRound(1, { chess960Sp: 312 }));
    const load2 = deferred();
    api.on("GET", `${T}/rounds/2`, () => load2.promise);
    const chess960 = { mode: "ROUND", tournamentSp: null } as const;
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")], chess960 });
    await v.settle();
    expect(propsOf(v.tree, Chess960PositionBlock).sp).toBe(312);
    // Round 2 appears (round 1 stays selected); then the arbiter selects it.
    await v.settle({
      tournamentId: "t1",
      tournamentType: "SWISS_TEAM",
      totalRounds: 5,
      initialRounds: [summary(1, "COMPLETED"), summary(2, "PAIRED")],
      sortingDisplay: "NATIONAL_RATING",
      chess960,
    } as Props);
    await v.click(tab(2));
    expect(v.html).toContain("common.loading");
    expect(findAll(v.tree, (el) => el.type === Chess960PositionBlock)).toHaveLength(0);
    load2.resolve(json(200, teamRound(2, { chess960Sp: 99 })));
    await v.settle();
    expect(propsOf(v.tree, Chess960PositionBlock).sp).toBe(99);
  });

  it("TOURNAMENT mode: the tournament's position; no override once the round is completed", async () => {
    serveRounds(teamRound(1, { status: "COMPLETED" }));
    const v = mountTeam({ initialRounds: [summary(1, "COMPLETED")], chess960: { mode: "TOURNAMENT", tournamentSp: 518 } });
    await v.settle();
    expect(propsOf(v.tree, Chess960PositionBlock).sp).toBe(518);
    expect(findAll(v.tree, (el) => el.type === PositionOverrideDialog)).toHaveLength(0);
  });

  it("GAME mode: a chip and an override per board plus redraw-all; none read-only", async () => {
    serveRounds(teamRound(1, { boardSp: 17 }));
    const v = mountTeam({ initialRounds: [summary(1, "PAIRED")], chess960: { mode: "GAME", tournamentSp: null } });
    await v.settle();
    const overrides = findAll(v.tree, (el) => el.type === PositionOverrideDialog);
    expect(overrides.map((el) => el.props.boardPairingId ?? (el.props.redrawAll ? "all" : null))).toEqual(["all", "bp1-1", "bp1-2"]);
    expect(findAll(v.tree, (el) => el.type === Chess960PositionBlock)).toHaveLength(0);
    const ro = mountTeam({ initialRounds: [summary(1, "PAIRED")], chess960: { mode: "GAME", tournamentSp: null }, readOnly: true });
    await ro.settle();
    expect(findAll(ro.tree, (el) => el.type === PositionOverrideDialog)).toHaveLength(0);
  });
});
