import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * PairingsView (SWISS, ROUND_ROBIN in every mode, WAM) — the reference the
 * team and knockout views move onto: its shared hooks (round data, generation
 * gate, round actions) are reshaped in the next step, so its flows are pinned
 * here by what the arbiter sees and what is sent
 * (docs/plans/entropy-refactoring-round-2.md, Issue 4, step 0).
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { PairingsView } from "../../pairings-view";
import { SortWarningDialog } from "../../sort-warning-dialog";
import { UnratedLotteryDialog } from "../../unrated-lottery-dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { ReadinessPanel } from "@/components/blocks/readiness-panel";
import { FideModeBreakGlassDialog } from "@/components/tournament/fide-mode-break-glass-dialog";
import { Chess960PositionBlock } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { findAll, textOf } from "@/test/element-tree";
import {
  READINESS,
  T,
  blockBody,
  boardRow,
  compactText,
  controls,
  fakeApi,
  has,
  isDisabled,
  json,
  mountView,
  networkError,
  player,
  previewData,
  propsOf,
  readiness,
  resultSelect,
  stubConfirm,
  toastAction,
  treeText,
  type FakeApi,
} from "./fixtures";
import { resetSpies, toast } from "./spies";

type Props = Parameters<typeof PairingsView>[0];

const ANNA = player("a", "Anna", 2200, 1);
const BERT = player("b", "Bert", 2100, 2);
const CLEO = player("c", "Cleo", 2000, 3);
const DIRK = player("d", "Dirk", 1900, 4);

function indRound(n: number, status = "PAIRED", r1 = "NOT_PLAYED", r2 = "NOT_PLAYED", extra: Record<string, unknown> = {}) {
  return {
    id: `r${n}`,
    roundNumber: n,
    status,
    pairings: [
      { id: `p${n}-1`, boardNumber: 1, result: r1, whitePlayer: ANNA, blackPlayer: BERT },
      { id: `p${n}-2`, boardNumber: 2, result: r2, whitePlayer: CLEO, blackPlayer: DIRK },
    ],
    scoresBefore: {},
    ...extra,
  };
}
const summary = (n: number, status = "PAIRED") => ({ id: `r${n}`, roundNumber: n, status });

let api: FakeApi;
beforeEach(() => {
  resetSpies();
  api = fakeApi();
  stubConfirm(true);
});
afterEach(() => vi.unstubAllGlobals());

function mountPv(props: Partial<Props> = {}) {
  return mountView(PairingsView, {
    tournamentId: "t1",
    tournamentType: "SWISS",
    totalRounds: 5,
    initialRounds: [],
    sortingDisplay: "NATIONAL_RATING",
    ...props,
  } as Props);
}

function serve(...rounds: ReturnType<typeof indRound>[]) {
  for (const r of rounds) api.on("GET", `${T}/rounds/${r.roundNumber}`, json(200, r));
}
const chip = (n: number) => ({ label: new RegExp(`^common\\.round${n}(✓)?$`) });
const chipText = (tree: unknown, n: number) => compactText(controls(tree as never, chip(n))[0]);
const roundGets = () => api.requests.filter((r) => r.method === "GET" && /\/rounds\/\d+$/.test(r.url)).map((r) => r.url);
const NEXT = { label: "pairing.nextRound" };
const FIRST = { label: "pairing.generateRound1" };
const row = (tree: unknown, board: number) => boardRow(tree as never, board);

/** Mounted with rounds 1..n (summaries), the last one on show. */
async function withRounds(rounds: ReturnType<typeof indRound>[], props: Partial<Props> = {}) {
  serve(...rounds);
  const v = mountPv({ initialRounds: rounds.map((r) => summary(r.roundNumber, r.status)), ...props });
  await v.settle();
  return v;
}

// ─── Round selection and loading ────────────────────────────────────────────

describe("rounds", () => {
  it("the chip of the round on show is aria-pressed, the others not; choosing another moves it", async () => {
    const v = await withRounds([indRound(1, "COMPLETED", "WHITE_WIN", "DRAW"), indRound(2)]);
    const pressed = () => [1, 2].map((n) => controls(v.tree, chip(n))[0].props["aria-pressed"]);
    expect(pressed()).toEqual([false, true]);
    await v.click(chip(1));
    expect(pressed()).toEqual([true, false]);
  });

  it("shows the latest non-pending round, loads a chosen one once (cached), and takes the server's status onto its chip", async () => {
    serve(indRound(1, "COMPLETED", "WHITE_WIN", "DRAW"), indRound(2, "IN_PROGRESS"));
    const v = mountPv({ initialRounds: [summary(1, "PAIRED"), summary(2), summary(3, "PENDING")] });
    await v.settle();
    expect(roundGets()).toEqual([`${T}/rounds/2`]);
    expect(controls(v.tree, chip(3))).toHaveLength(0);
    await v.click(chip(1));
    expect(chipText(v.tree, 1)).toBe("common.round1✓");
    expect(resultSelect(row(v.tree, 1)).props.value).toBe("WHITE_WIN");
    await v.click(chip(2));
    await v.click(chip(1));
    expect(roundGets()).toEqual([`${T}/rounds/2`, `${T}/rounds/1`]);
  });

  it("no rounds: the empty state with the first-round button per system", async () => {
    for (const [type, rrMode, label] of [
      ["SWISS", undefined, "pairing.generateRound1"],
      ["ROUND_ROBIN", "standard", "pairing.generateAllRounds"],
      ["ROUND_ROBIN", "manual", "pairing.addRound"],
      ["WAM", undefined, "pairing.generateRound1"],
    ] as const) {
      const v = mountPv({ tournamentType: type, rrMode });
      await v.settle();
      expect(v.html).toContain("pairing.noRoundsYet");
      expect(has(v.tree, { label })).toBe(true);
    }
  });
});

// ─── Generate ───────────────────────────────────────────────────────────────

describe("generate", () => {
  it("Swiss: the new round is added and shown from the answer (GET /rounds/1 is not served here)", async () => {
    api.on("POST", `${T}/rounds`, json(201, indRound(1)));
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    expect(has(v.tree, chip(1))).toBe(true);
    expect(row(v.tree, 1)).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ["WAM", undefined],
    ["ROUND_ROBIN", "standard"],
    ["ROUND_ROBIN", "scheveningen"],
  ])("%s %s: the whole schedule replaces the list and its FIRST round is shown", async (type, rrMode) => {
    api.on("POST", `${T}/rounds`, json(201, [summary(1), summary(2), summary(3)]));
    serve(indRound(1));
    const v = mountPv({ tournamentType: type, rrMode });
    await v.settle();
    await v.click({ label: type === "WAM" ? "pairing.generateRound1" : "pairing.generateAllRounds" });
    expect([1, 2, 3].every((n) => has(v.tree, chip(n)))).toBe(true);
    expect(roundGets()).toEqual([`${T}/rounds/1`]);
  });

  it("ROUND_ROBIN manual: the added round is appended and loaded", async () => {
    api.on("POST", `${T}/rounds`, json(201, summary(2)));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { tournamentType: "ROUND_ROBIN", rrMode: "manual" });
    serve(indRound(2));
    await v.click(NEXT);
    expect(has(v.tree, chip(2))).toBe(true);
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/2`]);
  });

  it("the next round is offered once the last is completed (and within the budget, stage budget first)", async () => {
    expect(isDisabled((await withRounds([indRound(1)])).tree, NEXT)).toBe(true);
    expect(isDisabled((await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")])).tree, NEXT)).toBe(false);
    expect(isDisabled((await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { totalRounds: 1 })).tree, NEXT)).toBe(true);
    expect(isDisabled((await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { stageRoundBudget: 1 })).tree, NEXT)).toBe(true);
  });

  it("a refusal: toast with the message, the details, 10 s and 'pair manually' (a round made by hand)", async () => {
    api.once("POST", `${T}/rounds`, json(400, { error: "no pairing", details: ["a", "b"] }));
    api.once("POST", `${T}/rounds`, json(400, {}));
    api.on("POST", `${T}/rounds?manual=1`, json(201, indRound(1)));
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    await v.click(FIRST);
    expect(toast.error.mock.calls.map((c) => [c[0], (c[1] as { description?: string }).description, (c[1] as { duration: number }).duration])).toEqual([
      ["no pairing", "a; b", 10000],
      ["pairing.failedGenerate", undefined, 10000],
    ]);
    const action = toastAction(toast.error.mock.calls[0])!;
    expect(action.label).toBe("pairing.pairManually");
    await action.onClick();
    await v.settle();
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?manual=1`);
    expect(has(v.tree, { label: "pairing.saveChanges" })).toBe(true);
  });

  it.each([
    ["participantsChangedDuringGeneration", "PARTICIPANTS_CHANGED_DURING_GENERATION"],
    ["roundsChangedDuringGeneration", "ROUNDS_CHANGED_DURING_GENERATION"],
    ["typeChangedDuringGeneration", "TOURNAMENT_TYPE_CHANGED"],
    ["entrantsChangedDuringGeneration", "ENTRANTS_CHANGED_DURING_GENERATION"],
  ])("409 %s (the field changed while it ran): the message only, no dialog, and the next click generates", async (error, code) => {
    api.once("POST", `${T}/rounds`, json(409, { error, code }));
    api.on("POST", `${T}/rounds`, json(201, indRound(2)));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")]);
    await v.click(NEXT);
    expect(toast.error.mock.calls).toEqual([[error, { description: undefined, duration: 10000, action: undefined }]]);
    expect(propsOf(v.tree, SortWarningDialog).open).toBe(false);
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(false);
    expect(propsOf(v.tree, BlockedActionDialog).block).toBeNull();
    expect(has(v.tree, chip(2))).toBe(false);
    await v.click(NEXT);
    expect(has(v.tree, chip(2))).toBe(true);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("the same code with another status is not a concurrent change: 'pair manually' is offered", async () => {
    api.on("POST", `${T}/rounds`, json(400, { error: "x", code: "ROUNDS_CHANGED_DURING_GENERATION" }));
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    expect(toastAction(toast.error.mock.calls[0])?.label).toBe("pairing.pairManually");
  });

  it.each([
    ["a network failure", networkError()],
    ["a non-JSON error page", { status: 502, text: "<html>bad gateway</html>" }],
  ])("%s: toast pairing.failedGenerate alone, the button works again", async (_what, reply) => {
    api.on("POST", `${T}/rounds`, reply as never);
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    expect(toast.error.mock.calls).toEqual([["pairing.failedGenerate"]]);
    expect(isDisabled(v.tree, FIRST)).toBe(false);
  });

  it("409 PARTICIPANTS_NOT_SORTED: the sort warning, no toast; 'sort now' resorts then generates; 'continue anyway' forces", async () => {
    api.once("POST", `${T}/rounds`, json(409, { code: "PARTICIPANTS_NOT_SORTED", violations: { players: true } }));
    api.on("POST", `${T}/players/resort`, json(200, {}));
    api.on("POST", `${T}/rounds`, json(201, indRound(1)));
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    expect(propsOf(v.tree, SortWarningDialog).open).toBe(true);
    expect(Object.values(toast).every((fn) => fn.mock.calls.length === 0)).toBe(true);
    await v.click({ label: "pairing.sortNowAndContinue" });
    expect(api.mutations().map((r) => `${r.method} ${r.url}`)).toEqual([`POST ${T}/rounds`, `POST ${T}/players/resort`, `POST ${T}/rounds`]);

    api.reset();
    api.once("POST", `${T}/rounds`, json(409, { code: "PARTICIPANTS_NOT_SORTED", violations: { players: true } }));
    api.on("POST", `${T}/rounds?force=1`, json(201, indRound(1)));
    const w = mountPv();
    await w.settle();
    await w.click(FIRST);
    await w.click({ label: "pairing.continueAnyway" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?force=1`]);
  });

  it("Swiss round 1 without ratings: the lottery, then ?unratedLottery=1 and a success toast; not for round robin", async () => {
    api.once("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2 }));
    api.on("POST", `${T}/rounds?unratedLottery=1`, json(201, indRound(1)));
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    expect(propsOf(v.tree, UnratedLotteryDialog)).toMatchObject({ open: true, kind: "players", warning: { count: 2 } });
    expect(Object.values(toast).every((fn) => fn.mock.calls.length === 0)).toBe(true);
    await v.click({ label: "pairing.unratedLotteryConfirm" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?unratedLottery=1`]);
    expect(toast.success).toHaveBeenCalledWith("pairing.unratedLotteryApplied");

    api.reset();
    api.on("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2, error: "unrated" }));
    const rr = mountPv({ tournamentType: "ROUND_ROBIN", rrMode: "manual" });
    await rr.settle();
    await rr.click({ label: "pairing.addRound" });
    expect(propsOf(rr.tree, UnratedLotteryDialog).open).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("unrated", expect.anything());
  });

  it("the explained 409 NO_RATING_FOR_DISPLAY offering the draw opens the lottery, not the blocked dialog; a refused lottery call is toasted, not reopened", async () => {
    api.once("POST", `${T}/rounds`, json(409, { ...blockBody("NO_RATING_FOR_DISPLAY", { workarounds: [{ id: "drawUnratedLottery" }] }), count: 3 }));
    api.on("POST", `${T}/rounds?unratedLottery=1`, json(400, { code: "NO_RATING_FOR_DISPLAY", error: "still unrated" }));
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(true);
    expect(propsOf(v.tree, BlockedActionDialog).block).toBeNull();
    await v.click({ label: "pairing.unratedLotteryConfirm" });
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(false);
    expect(toast.error.mock.calls[0][0]).toBe("still unrated");
  });

  it("no lottery once a round has been played", async () => {
    api.on("POST", `${T}/rounds`, json(400, { code: "NO_RATING_FOR_DISPLAY", count: 2, error: "unrated" }));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")]);
    await v.click(NEXT);
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(false);
    expect(toast.error.mock.calls[0][0]).toBe("unrated");
  });

  it("an explained block: the dialog; accepting resends with ?ack=", async () => {
    api.once("POST", `${T}/rounds`, json(409, blockBody("LATE_ENTRY", { overridable: true })));
    api.on("POST", `${T}/rounds?ack=LATE_ENTRY`, json(201, indRound(1)));
    const v = mountPv();
    await v.settle();
    await v.click(FIRST);
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "LATE_ENTRY" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds`, `${T}/rounds?ack=LATE_ENTRY`]);
    expect(has(v.tree, chip(1))).toBe(true);
  });
});

// ─── Round made by hand ─────────────────────────────────────────────────────

describe("round made by hand", () => {
  it("adds the round and opens the pairing editor on it", async () => {
    api.on("POST", `${T}/rounds?manual=1`, json(201, indRound(2, "PAIRED")));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")]);
    await v.click({ testId: "create-manual-round" });
    expect(has(v.tree, chip(2))).toBe(true);
    // Shown from the answer: GET /rounds/2 is not served here.
    expect(has(v.tree, { label: "pairing.saveChanges" })).toBe(true);
    expect(v.html).toContain("Anna");
  });

  it("a refusal toasts for 10 s (message), a thrown one failedGenerate; a block asks and resends with the acknowledgement", async () => {
    api.once("POST", `${T}/rounds?manual=1`, json(400, { error: "no" }));
    api.once("POST", `${T}/rounds?manual=1`, networkError());
    api.once("POST", `${T}/rounds?manual=1`, json(409, blockBody("ROUND_NOT_FINISHED", { overridable: true })));
    api.on("POST", `${T}/rounds?manual=1`, json(201, indRound(2)));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")]);
    await v.click({ testId: "create-manual-round" });
    expect(toast.error).toHaveBeenCalledWith("no", { duration: 10000 });
    await v.click({ testId: "create-manual-round" });
    expect(toast.error).toHaveBeenLastCalledWith("pairing.failedGenerate");
    expect(isDisabled(v.tree, { testId: "create-manual-round" })).toBe(false);
    await v.click({ testId: "create-manual-round" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.sent("POST", `${T}/rounds?manual=1`).map((r) => r.body)).toEqual([
      undefined,
      undefined,
      undefined,
      { acknowledge: ["ROUND_NOT_FINISHED"] },
    ]);
  });
});

// ─── Delete, reset, reopen, force-complete ──────────────────────────────────

describe("delete, reset and reopen", () => {
  it("Swiss: deletes the latest unfinished round and shows the one before", async () => {
    api.on("DELETE", `${T}/rounds/2`, json(200, { scope: "single" }));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW"), indRound(2)]);
    await v.click({ label: "common.delete" });
    expect(api.mutations()).toEqual([{ method: "DELETE", url: `${T}/rounds/2`, body: undefined }]);
    expect(has(v.tree, chip(2))).toBe(false);
    expect(chipText(v.tree, 1)).toBe("common.round1✓");
  });

  it("no delete for a completed round or read-only", async () => {
    expect(has((await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")])).tree, { label: "common.delete" })).toBe(false);
    expect(has((await withRounds([indRound(1)], { readOnly: true })).tree, { label: "common.delete" })).toBe(false);
  });

  it.each([
    ["WAM", undefined],
    ["ROUND_ROBIN", "standard"],
  ])("%s %s: resets the whole schedule (scope package) back to the empty state", async (type, rrMode) => {
    api.on("DELETE", `${T}/rounds/2`, json(200, { scope: "package" }));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW"), indRound(2)], { tournamentType: type, rrMode });
    // An automatic round robin names it a reset; WAM keeps "delete round".
    expect(v.html).toContain(type === "WAM" ? "pairing.deleteRound" : "pairing.resetAllPairings");
    await v.click({ label: "common.delete" });
    expect(v.html).toContain("pairing.noRoundsYet");
  });

  it("FIDE mode: the break-glass dialog; confirming resends the DELETE with breakGlass", async () => {
    api.once("DELETE", `${T}/rounds/1`, json(403, { code: "FIDE_MODE_LOCKED", error: "fide" }));
    api.on("DELETE", `${T}/rounds/1`, json(200, { scope: "single" }));
    const v = await withRounds([indRound(1)]);
    await v.click({ label: "common.delete" });
    expect(toast.error).not.toHaveBeenCalled();
    const dialogs = findAll(v.tree, (el) => el.type === FideModeBreakGlassDialog);
    expect(dialogs.map((el) => el.props.open)).toContain(true);
    const open = dialogs.find((el) => el.props.open)!;
    (open.props.onConfirm as () => void)();
    await v.settle();
    expect(api.sent("DELETE", `${T}/rounds/1`).map((r) => r.body)).toEqual([undefined, { breakGlass: true }]);
    expect(v.html).toContain("pairing.noRoundsYet");
  });

  it("an explained block asks first; a refusal is toasted (message, else failedDeleteRound)", async () => {
    api.once("DELETE", `${T}/rounds/1`, json(409, blockBody("DELETE_SCHEDULE_WITH_RESULTS", { overridable: true })));
    api.once("DELETE", `${T}/rounds/1`, json(400, { error: "locked" }));
    api.once("DELETE", `${T}/rounds/1`, networkError());
    const v = await withRounds([indRound(1)]);
    await v.click({ label: "common.delete" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.sent("DELETE", `${T}/rounds/1`).map((r) => r.body)).toEqual([undefined, { acknowledge: ["DELETE_SCHEDULE_WITH_RESULTS"] }]);
    await v.click({ label: "common.delete" });
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["locked", "pairing.failedDeleteRound"]);
    expect(has(v.tree, chip(1))).toBe(true);
  });

  it("reopen (completed, permitted): confirm, PATCH, the round shows IN_PROGRESS; declined or refused", async () => {
    api.once("PATCH", `${T}/rounds/1`, json(200, indRound(1, "IN_PROGRESS", "DRAW", "DRAW")));
    api.once("PATCH", `${T}/rounds/1`, json(400, {}));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { canReopenRound: true });
    stubConfirm(false);
    await v.click({ label: "pairing.reopenRound" });
    expect(api.mutations()).toEqual([]);
    stubConfirm(true);
    await v.click({ label: "pairing.reopenRound" });
    expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/rounds/1`, body: { action: "reopen" } }]);
    expect(chipText(v.tree, 1)).toBe("common.round1");
    expect(has(v.tree, { label: "pairing.reopenRound" })).toBe(false);
    expect(resultSelect(row(v.tree, 1)).props.disabled).toBe(false);

    const w = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { canReopenRound: true });
    await w.click({ label: "pairing.reopenRound" });
    expect(toast.error).toHaveBeenCalledWith("pairing.failedReopenRound");
    expect(has(await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")]).then((x) => x.tree), { label: "pairing.reopenRound" })).toBe(false);
  });

  it("force-complete (readiness way out): asks, completes, reloads, says so", async () => {
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "forceCompleteRound", params: { roundNumber: 1 } }] })] })));
    api.once("PATCH", `${T}/rounds/1`, json(409, blockBody("FORCE_COMPLETE_ROUND", { overridable: true })));
    api.on("PATCH", `${T}/rounds/1`, { status: 204 });
    const v = await withRounds([indRound(1, "IN_PROGRESS")]);
    const gets = roundGets().length;
    const loads = api.sent("GET", READINESS).length;
    serve(indRound(1, "COMPLETED", "WHITE_WIN", "DRAW"));
    await v.click({ testId: "workaround-forceCompleteRound" });
    await v.click({ testId: "blocked-action-accept" });
    expect(api.sent("PATCH", `${T}/rounds/1`).map((r) => r.body)).toEqual([
      { action: "forceComplete" },
      { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] },
    ]);
    expect(toast.success).toHaveBeenCalledWith('blocks.forceCompleted{"roundNumber":1}');
    expect(chipText(v.tree, 1)).toBe("common.round1✓");
    expect(roundGets().length).toBeGreaterThan(gets);
    expect(api.sent("GET", READINESS).length).toBeGreaterThan(loads);
  });
});

// ─── Results ────────────────────────────────────────────────────────────────

describe("results", () => {
  it("PATCHes the result and shows the server's snapshot (status chip included)", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(200, indRound(1, "IN_PROGRESS", "WHITE_WIN")));
    const v = await withRounds([indRound(1)]);
    await v.choose(resultSelect(row(v.tree, 1)), "WHITE_WIN");
    expect(api.mutations()).toEqual([{ method: "PATCH", url: `${T}/rounds/1`, body: { results: [{ pairingId: "p1-1", result: "WHITE_WIN" }] } }]);
    expect(resultSelect(row(v.tree, 1)).props.value).toBe("WHITE_WIN");
  });

  it("a refusal rolls the board back and toasts (message, else failedSaveResult); a block opens the dialog", async () => {
    api.once("PATCH", `${T}/rounds/1`, json(400, { error: "closed" }));
    api.once("PATCH", `${T}/rounds/1`, networkError());
    api.once("PATCH", `${T}/rounds/1`, json(409, blockBody("KO_RESULT_LATER_ROUND", { workarounds: [{ id: "deleteRound", params: { roundNumber: 2 } }] })));
    const v = await withRounds([indRound(1)]);
    for (let i = 0; i < 3; i += 1) {
      await v.choose(resultSelect(row(v.tree, 1)), "DRAW");
      expect(resultSelect(row(v.tree, 1)).props.value).toBe("NOT_PLAYED");
    }
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["closed", "pairing.failedSaveResult"]);
    expect(propsOf(v.tree, BlockedActionDialog).block).toMatchObject({ code: "KO_RESULT_LATER_ROUND" });
  });

  it("read-only shows results as text; a completed round's select is disabled", async () => {
    const ro = await withRounds([indRound(1, "PAIRED", "WHITE_WIN")], { readOnly: true });
    expect(() => resultSelect(row(ro.tree, 1))).toThrow(/found 0/);
    expect(has(ro.tree, NEXT)).toBe(false);
    expect(has(ro.tree, { testId: "create-manual-round" })).toBe(false);
    expect(has(ro.tree, { label: "pairing.editPairings" })).toBe(false);
    const done = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")]);
    expect(resultSelect(row(done.tree, 1)).props.disabled).toBe(true);
  });
});

// ─── Pairing editor: pair the rest, opponent history, paired time ──────────

describe("pairing editor", () => {
  /** Round 1 with Anna–Bert paired and Cleo, Dirk sitting alone. */
  const halfPaired = (): ReturnType<typeof indRound> => ({
    ...indRound(1),
    pairings: [
      { id: "p1-1", boardNumber: 1, result: "NOT_PLAYED", whitePlayer: ANNA, blackPlayer: BERT },
      { id: "p1-2", boardNumber: 2, result: "BYE", whitePlayer: CLEO, blackPlayer: null },
      { id: "p1-3", boardNumber: 3, result: "BYE", whitePlayer: DIRK, blackPlayer: null },
    ] as ReturnType<typeof indRound>["pairings"],
  });
  const PAIR_REST = { label: "pairing.pairRemaining" };
  const REGEN = `${T}/rounds/1/regenerate`;

  it("pair the rest without edits: POST regenerate keepPaired, the round is reloaded into the editor, success toast", async () => {
    api.on("POST", REGEN, { status: 204 });
    const v = await withRounds([halfPaired()]);
    await v.click({ label: "pairing.editPairings" });
    serve(indRound(1));
    await v.click(PAIR_REST);
    expect(api.mutations()).toEqual([{ method: "POST", url: REGEN, body: { keepPaired: true } }]);
    expect(toast.success).toHaveBeenCalledWith("pairing.pairRemainingSuccess");
    expect(has(v.tree, { label: "pairing.saveChanges" })).toBe(true);
    expect(findAll(v.tree, (el) => el.type === "td" && compactText(el) === "pairing.clickToAssign")).toHaveLength(0);
  });

  it("pair the rest after edits saves them first through the one save request, then regenerates", async () => {
    api.on("PATCH", `${T}/rounds/1/pairings`, json(200, halfPaired()));
    api.on("POST", REGEN, { status: 204 });
    const v = await withRounds([halfPaired()]);
    await v.click({ label: "pairing.editPairings" });
    const swap = findAll(v.tree, (el) => el.props["aria-label"] === "pairing.swapColors" && typeof el.props.onClick === "function")[0];
    (swap.props.onClick as () => void)();
    await v.settle();
    await v.click(PAIR_REST);
    expect(api.mutations().map((r) => `${r.method} ${r.url}`)).toEqual([`PATCH ${T}/rounds/1/pairings`, `POST ${REGEN}`]);
  });

  it("pair the rest refused: an explained block opens the dialog (accepting retries); another refusal toasts with a hint for 10 s", async () => {
    api.once("POST", REGEN, json(409, blockBody("NO_RATING_FOR_DISPLAY", { overridable: true })));
    api.once("POST", REGEN, json(400, { error: "engine" }));
    api.once("POST", REGEN, networkError());
    const v = await withRounds([halfPaired()]);
    await v.click({ label: "pairing.editPairings" });
    await v.click(PAIR_REST);
    const offered = findAll(v.tree, (el) => el.type === BlockedActionDialog && el.props.block !== null);
    expect(offered.map((el) => (el.props.block as { code: string }).code)).toEqual(["NO_RATING_FOR_DISPLAY"]);
    await v.click({ testId: "blocked-action-accept" });
    expect(toast.error).toHaveBeenLastCalledWith("engine", { description: "pairing.pairRemainingFailedHint", duration: 10000 });
    await v.click(PAIR_REST);
    expect(toast.error).toHaveBeenLastCalledWith("pairing.pairRemainingFailed", { description: "pairing.pairRemainingFailedHint", duration: 10000 });
    expect(api.sent("POST", REGEN)).toHaveLength(3);
  });

  it("saving a round another tab completed: the explained 409 ROUND_NOT_PAIRED opens the dialog (as in the team editor), no toast", async () => {
    api.on(
      "PATCH",
      `${T}/rounds/1/pairings`,
      json(409, blockBody("ROUND_NOT_PAIRED", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })),
    );
    const v = await withRounds([indRound(1)]);
    await v.click({ label: "pairing.editPairings" });
    const swap = findAll(v.tree, (el) => el.props["aria-label"] === "pairing.swapColors" && typeof el.props.onClick === "function")[0];
    (swap.props.onClick as () => void)();
    await v.settle();
    await v.click({ label: "pairing.saveChanges" });
    const offered = findAll(v.tree, (el) => el.type === BlockedActionDialog && el.props.block !== null);
    expect(offered.map((el) => (el.props.block as { code: string }).code)).toEqual(["ROUND_NOT_PAIRED"]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  // Review F2: "enter results" must not re-show the stale PAIRED round from
  // the cache with edit mode still on.
  it("ROUND_NOT_PAIRED's way out 'enter results' leaves edit mode and reloads the round from the server", async () => {
    api.on(
      "PATCH",
      `${T}/rounds/1/pairings`,
      json(409, blockBody("ROUND_NOT_PAIRED", { workarounds: [{ id: "enterResults", params: { roundNumber: 1 } }] })),
    );
    const v = await withRounds([indRound(1)]);
    await v.click({ label: "pairing.editPairings" });
    const swap = findAll(v.tree, (el) => el.props["aria-label"] === "pairing.swapColors" && typeof el.props.onClick === "function")[0];
    (swap.props.onClick as () => void)();
    await v.settle();
    await v.click({ label: "pairing.saveChanges" });
    serve(indRound(1, "COMPLETED", "WHITE_WIN", "DRAW"));
    await v.click({ testId: "blocked-workaround-enterResults" });
    expect(has(v.tree, { label: "pairing.saveChanges" })).toBe(false);
    expect(roundGets()).toEqual([`${T}/rounds/1`, `${T}/rounds/1`]);
    expect(resultSelect(row(v.tree, 1)).props.value).toBe("WHITE_WIN");
    expect(chipText(v.tree, 1)).toBe("common.round1✓");
  });

  it("an 'enter results' way out naming a round the view does not list (a PENDING placeholder) does nothing", async () => {
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { workarounds: [{ id: "enterResults", params: { roundNumber: 3 } }] })] })));
    const v = await withRounds([indRound(1), indRound(2)]);
    await v.click({ testId: "workaround-enterResults" });
    expect(roundGets()).toEqual([`${T}/rounds/2`]);
    expect(controls(v.tree, chip(2))[0].props["aria-pressed"]).toBe(true);
  });

  it("pair the rest needs two players alone, and is a Swiss tool only", async () => {
    const one = { ...halfPaired(), pairings: halfPaired().pairings.slice(0, 2) };
    const v = await withRounds([one]);
    await v.click({ label: "pairing.editPairings" });
    expect(isDisabled(v.tree, PAIR_REST)).toBe(true);
    expect(textOf(findAll(v.tree, (el) => el.type === "span" && findAll(el, (c) => compactText(c) === "pairing.pairRemaining" && c.type === "button").length > 0)[0]?.props.title ?? "")).toBe("pairing.pairRemainingTooFew");
    for (const [type, rrMode] of [["ROUND_ROBIN", "manual"], ["WAM", undefined]] as const) {
      api.reset();
      const w = await withRounds([halfPaired()], { tournamentType: type, rrMode });
      await w.click({ label: "pairing.editPairings" });
      expect(has(w.tree, PAIR_REST), type).toBe(false);
    }
  });

  it("the opponent history for rematch warnings leaves out the round being edited or created", async () => {
    api.on("POST", `${T}/rounds?manual=1`, json(201, indRound(2)));
    const v = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW"), indRound(2, "PAIRED")]);
    await v.click({ label: "pairing.editPairings" });
    const history = () => api.requests.filter((r) => r.url.includes("/opponent-history")).map((r) => r.url);
    expect(history()).toEqual([`${T}/opponent-history?excludeRound=2`]);

    api.reset();
    const w = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")]);
    api.on("POST", `${T}/rounds?manual=1`, json(201, indRound(2)));
    await w.click({ testId: "create-manual-round" });
    expect(history()).toEqual([`${T}/opponent-history?excludeRound=2`]);
  });

  it("the toolbar shows when the round was paired, also for a round just generated", async () => {
    const createdAt = "2026-05-31T14:32:00Z";
    serve(indRound(1, "PAIRED", "NOT_PLAYED", "NOT_PLAYED", { createdAt }));
    const v = mountPv({ initialRounds: [{ ...summary(1), createdAt }] });
    await v.settle();
    // The clock time of createdAt in the runtime's locale (minutes are zone-proof).
    expect(v.html).toMatch(/pairing\.pairedAt\{&quot;time&quot;:&quot;[^&]*[:.]32[^&]*&quot;\}/);

    api.reset();
    api.on("POST", `${T}/rounds`, json(201, indRound(1, "PAIRED", "NOT_PLAYED", "NOT_PLAYED", { createdAt })));
    const w = mountPv();
    await w.settle();
    await w.click(FIRST);
    expect(w.html).toContain("pairing.pairedAt");
    const none = await withRounds([indRound(1)]);
    expect(none.html).not.toContain("pairing.pairedAt");
  });
});

// ─── Points before the round ────────────────────────────────────────────────

describe("points before the round", () => {
  const EVA = player("e", "Eva", 1800, 5);
  const chips = (html: string) => (html.match(/data-testid="score-before"/g) ?? []).length;
  const scored = (n = 1, extra: Record<string, unknown> = {}) =>
    indRound(n, "PAIRED", "NOT_PLAYED", "NOT_PLAYED", { scoresBefore: { a: 4, b: 1.5, c: 0.5, d: 0, e: 2 }, ...extra });

  it("read mode: each player's points next to the rating; none when the round has none", async () => {
    const v = await withRounds([scored()]);
    expect(chips(v.html)).toBe(4);
    const board1 = v.html.slice(v.html.indexOf("Anna"));
    expect(board1.indexOf("(2200)")).toBeLessThan(board1.indexOf(">4<"));
    expect(v.html).toContain(">1.5<");
    expect(chips((await withRounds([indRound(1, "PAIRED", "NOT_PLAYED", "NOT_PLAYED", { scoresBefore: {} })])).html)).toBe(0);
  });

  it("edit mode: both seats, the bye picker and the add-player list show the points", async () => {
    const withBye = scored();
    withBye.pairings[1] = { ...withBye.pairings[1], blackPlayer: null as never, result: "BYE" };
    api.on("GET", `${T}/players`, json(200, [ANNA, BERT, CLEO, DIRK, EVA].map((p) => ({ ...p, active: true }))));
    const v = await withRounds([withBye]);
    await v.click({ label: "pairing.editPairings" });
    expect(chips(v.html)).toBe(3); // Anna, Bert, Cleo (bye)
    const byeCell = findAll(v.tree, (el) => el.type === "td" && typeof el.props.onClick === "function" && compactText(el) === "pairing.clickToAssign");
    expect(byeCell.length).toBeGreaterThan(0);
    (byeCell[0].props.onClick as () => void)();
    await v.settle();
    // The picker lists the unpaired (Dirk 0, Eva 2) with their points.
    expect(chips(v.html)).toBe(5);
    expect(v.html).toMatch(/Eva[\s\S]*?>2</);
    await v.click({ label: "pairing.addPlayerToPairing" });
    expect(chips(v.html)).toBeGreaterThanOrEqual(7);
  });

  it("the points survive answers without them (a colour swap) and a later round's points reload after a result", async () => {
    api.on("POST", `${T}/rounds/1/pairings/swap-colors`, json(200, { ...indRound(1, "IN_PROGRESS"), scoresBefore: undefined }));
    const v = await withRounds([scored(1)], { canReopenRound: true });
    const swap = findAll(v.tree, (el) => el.props["aria-label"] === "pairing.swapColors" && typeof el.props.onClick === "function")[0];
    (swap.props.onClick as () => void)();
    await v.settle();
    await v.click({ label: "pairing.swapColors" });
    expect(chips(v.html)).toBe(4);

    api.reset();
    api.on("PATCH", `${T}/rounds/1`, json(200, indRound(1, "IN_PROGRESS", "WHITE_WIN")));
    const w = await withRounds([scored(1, { status: "IN_PROGRESS" }), scored(2)]);
    await w.click(chip(1));
    await w.choose(resultSelect(row(w.tree, 1)), "WHITE_WIN");
    const before = roundGets().length;
    await w.click(chip(2));
    expect(roundGets().slice(before)).toEqual([`${T}/rounds/2`]);
  });
});

// ─── Colour swap ────────────────────────────────────────────────────────────

describe("colour swap", () => {
  const swapButtons = (tree: unknown) =>
    findAll(tree as never, (el) => el.props["aria-label"] === "pairing.swapColors" && typeof el.props.onClick === "function");
  const swapDialog = (tree: unknown) =>
    findAll(tree as never, (el) => el.type === AlertDialog && textOf(el).includes("pairing.swapColorsConfirmTitle"))[0];

  it("asks, then POSTs swap-colors and shows the answer; FIDE mode asks to break glass and resends", async () => {
    api.once("POST", `${T}/rounds/1/pairings/swap-colors`, json(403, { code: "FIDE_MODE_LOCKED" }));
    api.on("POST", `${T}/rounds/1/pairings/swap-colors`, json(200, { ...indRound(1), pairings: [{ ...indRound(1).pairings[0], whitePlayer: BERT, blackPlayer: ANNA }, indRound(1).pairings[1]] }));
    const v = await withRounds([indRound(1)], { canReopenRound: true });
    expect(swapButtons(v.tree)).toHaveLength(2);
    (swapButtons(v.tree)[0].props.onClick as () => void)();
    await v.settle();
    expect(swapDialog(v.tree).props.open).toBe(true);
    await v.click({ label: "pairing.swapColors" });
    expect(api.mutations()).toEqual([{ method: "POST", url: `${T}/rounds/1/pairings/swap-colors`, body: { pairingIds: ["p1-1"] } }]);
    const fide = findAll(v.tree, (el) => el.type === FideModeBreakGlassDialog && el.props.open === true);
    expect(fide).toHaveLength(1);
    (fide[0].props.onConfirm as () => void)();
    await v.settle();
    expect(api.mutations()[1].body).toEqual({ pairingIds: ["p1-1"], breakGlass: true });
    expect(compactText(row(v.tree, 1))).toMatch(/^1Bert.*Anna/);
  });

  it("a refusal is toasted (message, else failedSwapColors)", async () => {
    api.once("POST", `${T}/rounds/1/pairings/swap-colors`, json(400, { error: "no" }));
    api.once("POST", `${T}/rounds/1/pairings/swap-colors`, networkError());
    const v = await withRounds([indRound(1)], { canReopenRound: true });
    for (let i = 0; i < 2; i += 1) {
      (swapButtons(v.tree)[0].props.onClick as () => void)();
      await v.settle();
      await v.click({ label: "pairing.swapColors" });
    }
    expect(toast.error.mock.calls.map((c) => c[0])).toEqual(["no", "pairing.failedSwapColors"]);
  });

  it("only with the reopen permission, not read-only, not on a completed round", async () => {
    expect(swapButtons((await withRounds([indRound(1)])).tree)).toHaveLength(0);
    expect(swapButtons((await withRounds([indRound(1)], { canReopenRound: true, readOnly: true })).tree)).toHaveLength(0);
    expect(swapButtons((await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { canReopenRound: true })).tree)).toHaveLength(0);
    // A reopened round (IN_PROGRESS) is corrected the same way.
    expect(swapButtons((await withRounds([indRound(1, "IN_PROGRESS", "WHITE_WIN")], { canReopenRound: true })).tree)).toHaveLength(2);
  });

  it("no button on a bye; the button is named and titled, its icon hidden from assistive tech", async () => {
    const withBye = indRound(1);
    withBye.pairings[1] = { ...withBye.pairings[1], blackPlayer: null as never, result: "BYE" };
    const v = await withRounds([withBye], { canReopenRound: true });
    const buttons = swapButtons(v.tree);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props.title).toBe("pairing.swapColors");
    expect(v.html).toMatch(/aria-label="pairing\.swapColors"[^>]*><svg[^>]*aria-hidden="true"/);
  });

  it("the confirmation names the re-lock only when every game has a result, the live game only when one is linked", async () => {
    const lines = (tree: unknown) => {
      const text = textOf(swapDialog(tree));
      return ["pairing.swapColorsConfirmBody", "pairing.swapColorsConfirmRelock", "pairing.swapColorsBroadcastWarning"].filter((k) => text.includes(k));
    };
    const open = async (round: ReturnType<typeof indRound>) => {
      api.reset();
      const v = await withRounds([round], { canReopenRound: true });
      (swapButtons(v.tree)[0].props.onClick as () => void)();
      await v.settle();
      return v;
    };
    expect(lines((await open(indRound(1, "IN_PROGRESS", "WHITE_WIN"))).tree)).toEqual(["pairing.swapColorsConfirmBody"]);
    expect(lines((await open(indRound(1, "IN_PROGRESS", "WHITE_WIN", "DRAW"))).tree)).toEqual(["pairing.swapColorsConfirmBody", "pairing.swapColorsConfirmRelock"]);
    const live = indRound(1);
    live.pairings[0] = { ...live.pairings[0], broadcastGame: { id: "g", status: "LIVE" } } as never;
    expect(lines((await open(live)).tree)).toEqual(["pairing.swapColorsConfirmBody", "pairing.swapColorsBroadcastWarning"]);
  });

  it("FIDE mode names the colour swap in the break-glass dialog", async () => {
    api.on("POST", `${T}/rounds/1/pairings/swap-colors`, json(403, { code: "FIDE_MODE_LOCKED" }));
    const v = await withRounds([indRound(1)], { canReopenRound: true });
    (swapButtons(v.tree)[0].props.onClick as () => void)();
    await v.settle();
    await v.click({ label: "pairing.swapColors" });
    const open = findAll(v.tree, (el) => el.type === FideModeBreakGlassDialog && el.props.open === true);
    expect(open.map((el) => el.props.actionDescription)).toEqual(["fideMode.blockedColorSwap"]);
  });

  it("the answer goes into the round cache and the status chip (a swap that re-locks the round)", async () => {
    const relocked = { ...indRound(1, "COMPLETED", "WHITE_WIN", "DRAW"), pairings: [{ ...indRound(1).pairings[0], whitePlayer: BERT, blackPlayer: ANNA, result: "BLACK_WIN" }, { ...indRound(1).pairings[1], result: "DRAW" }] };
    api.on("POST", `${T}/rounds/1/pairings/swap-colors`, json(200, relocked));
    const v = await withRounds([indRound(1, "IN_PROGRESS", "WHITE_WIN", "DRAW"), indRound(2, "PAIRED")], { canReopenRound: true });
    await v.click(chip(1));
    (swapButtons(v.tree)[0].props.onClick as () => void)();
    await v.settle();
    await v.click({ label: "pairing.swapColors" });
    expect(chipText(v.tree, 1)).toBe("common.round1✓");
    const gets = roundGets().length;
    await v.click(chip(2));
    await v.click(chip(1));
    expect(roundGets().length).toBe(gets);
    expect(compactText(row(v.tree, 1))).toMatch(/^1Bert.*Anna/);
  });

  it("the later-rounds warning: on an earlier completed or reopened round, with the reopen permission only", async () => {
    const warns = (v: { html: string }) => v.html.includes("pairing.laterRoundsAffectedWarning");
    for (const status of ["COMPLETED", "IN_PROGRESS"]) {
      const v = await withRounds([indRound(1, status, "DRAW", "DRAW"), indRound(2)], { canReopenRound: true });
      expect(warns(v), "latest round").toBe(false);
      await v.click(chip(1));
      expect(warns(v), status).toBe(true);
      const w = await withRounds([indRound(1, status, "DRAW", "DRAW"), indRound(2)]);
      await w.click(chip(1));
      expect(warns(w), `${status} without permission`).toBe(false);
    }
  });

  it("in the pairing editor the swap only changes the draft (no request); the editor offers no colour swap request at all", async () => {
    const v = await withRounds([indRound(1)], { canReopenRound: true });
    await v.click({ label: "pairing.editPairings" });
    const editorSwaps = swapButtons(v.tree);
    expect(editorSwaps.length).toBeGreaterThan(0);
    const before = api.mutations().length;
    (editorSwaps[0].props.onClick as () => void)();
    await v.settle();
    expect(api.mutations().length).toBe(before);
    expect(api.requests.some((r) => r.url.includes("swap-colors"))).toBe(false);
    expect(treeText(v.tree).indexOf("Bert")).toBeLessThan(treeText(v.tree).indexOf("Anna"));
  });

  it("the structural editor is offered on PAIRED and IN_PROGRESS rounds, never on a completed one, permission or not", async () => {
    for (const [status, can] of [["PAIRED", false], ["IN_PROGRESS", false], ["PAIRED", true]] as const) {
      expect(has((await withRounds([indRound(1, status)], { canReopenRound: can })).tree, { label: "pairing.editPairings" }), status).toBe(true);
    }
    expect(has((await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { canReopenRound: true })).tree, { label: "pairing.editPairings" })).toBe(false);
  });
});

// ─── Workarounds, readiness, preview, fill random, Chess960 ─────────────────

describe("workarounds", () => {
  const ALL = ["enterResults", "forceCompleteRound", "deleteRound", "pairManually", "tryOtherEngine", "previewAgain", "reloadRounds", "generateWithoutLottery", "drawUnratedLottery", "resolveTiedMatch"];
  const offered = (tree: unknown) =>
    findAll(tree as never, (el) => typeof el.props["data-testid"] === "string" && el.props["data-testid"].startsWith("blocked-workaround-")).map((el) =>
      (el.props["data-testid"] as string).slice("blocked-workaround-".length),
    );

  it.each([
    ["SWISS", undefined, ["enterResults", "forceCompleteRound", "deleteRound", "pairManually", "tryOtherEngine", "previewAgain", "reloadRounds", "generateWithoutLottery", "drawUnratedLottery"]],
    ["ROUND_ROBIN", "manual", ["enterResults", "forceCompleteRound", "deleteRound", "pairManually", "previewAgain", "reloadRounds", "generateWithoutLottery"]],
    ["WAM", undefined, ["enterResults", "forceCompleteRound", "deleteRound", "pairManually", "previewAgain", "reloadRounds", "generateWithoutLottery"]],
  ])("%s %s offers its set", async (type, rrMode, expected) => {
    api.on("POST", /\/rounds$/, json(409, blockBody("SOME_BLOCK", { workarounds: ALL.map((id) => ({ id, params: { roundNumber: 1, engine: "JAVAFO" } })) })));
    const v = mountPv({ tournamentType: type, rrMode });
    await v.settle();
    await v.click({ label: rrMode === "manual" ? "pairing.addRound" : "pairing.generateRound1" });
    expect(offered(v.tree)).toEqual(expected);
  });

  it("deleteRound (a later round): confirm, reopen it when completed, DELETE it, show the round before", async () => {
    api.on("PATCH", `${T}/rounds/1`, json(409, blockBody("KO_RESULT_LATER_ROUND", { workarounds: [{ id: "deleteRound", params: { roundNumber: 2 } }] })));
    api.on("PATCH", `${T}/rounds/2`, json(200, indRound(2, "IN_PROGRESS")));
    api.on("DELETE", `${T}/rounds/2`, json(200, { scope: "single" }));
    const v = await withRounds([indRound(1, "IN_PROGRESS", "WHITE_WIN"), indRound(2, "COMPLETED", "DRAW", "DRAW")]);
    await v.click(chip(1));
    await v.choose(resultSelect(row(v.tree, 1)), "BLACK_WIN");
    stubConfirm(false);
    await v.click({ testId: "blocked-workaround-deleteRound" });
    expect(api.mutations().slice(1)).toEqual([]);
    expect(propsOf(v.tree, BlockedActionDialog).block).toBeNull();
    await v.choose(resultSelect(row(v.tree, 1)), "BLACK_WIN");
    stubConfirm(true);
    await v.click({ testId: "blocked-workaround-deleteRound" });
    expect(api.mutations().slice(2)).toEqual([
      { method: "PATCH", url: `${T}/rounds/2`, body: { action: "reopen" } },
      { method: "DELETE", url: `${T}/rounds/2`, body: undefined },
    ]);
    expect(has(v.tree, chip(2))).toBe(false);
  });

  it("tryOtherEngine generates with ?engine=; generateWithoutLottery generates plainly; drawUnratedLottery opens the lottery", async () => {
    const workarounds = [
      { id: "tryOtherEngine", params: { engine: "JAVAFO" } },
      { id: "generateWithoutLottery" },
      { id: "drawUnratedLottery", params: { count: 2 } },
    ];
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("SOME_BLOCK", { overridable: true, workarounds })] })));
    api.on("POST", /\/rounds(\?engine=JAVAFO)?$/, json(400, {}));
    const v = mountPv();
    await v.settle();
    await v.click({ testId: "workaround-tryOtherEngine" });
    await v.click({ testId: "workaround-generateWithoutLottery" });
    expect(api.mutations().map((r) => r.url)).toEqual([`${T}/rounds?engine=JAVAFO`, `${T}/rounds`]);
    await v.click({ testId: "workaround-drawUnratedLottery" });
    expect(propsOf(v.tree, UnratedLotteryDialog).open).toBe(true);
  });

  it("enterResults shows the named round; pairManually makes a round by hand; reloadRounds reloads the page", async () => {
    const reload = vi.fn();
    vi.stubGlobal("window", { location: { reload } });
    const workarounds = ["enterResults", "pairManually", "reloadRounds"].map((id) => ({ id, params: { roundNumber: 1 } }));
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { overridable: true, workarounds })] })));
    api.on("POST", `${T}/rounds?manual=1`, json(400, {}));
    const v = await withRounds([indRound(1, "IN_PROGRESS", "WHITE_WIN"), indRound(2)]);
    await v.click({ testId: "workaround-enterResults" });
    expect(resultSelect(row(v.tree, 1)).props.value).toBe("WHITE_WIN");
    await v.click({ testId: "workaround-pairManually" });
    expect(api.mutations().at(-1)!.url).toBe(`${T}/rounds?manual=1`);
    await v.click({ testId: "workaround-reloadRounds" });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("readiness and the foreign stage tab", () => {
  it("asked on mount and again when a round appears; not on a foreign stage tab, which offers no generation", async () => {
    api.on("POST", `${T}/rounds`, json(201, indRound(1)));
    const v = mountPv();
    await v.settle();
    expect(api.sent("GET", READINESS)).toHaveLength(1);
    await v.click(FIRST);
    expect(api.sent("GET", READINESS)).toHaveLength(2);

    api.reset();
    const s = await withRounds([indRound(1, "COMPLETED", "DRAW", "DRAW")], { generationSuppressed: true });
    expect(api.sent("GET", READINESS)).toHaveLength(0);
    expect(has(s.tree, (el) => el.type === ReadinessPanel)).toBe(false);
    expect(has(s.tree, NEXT)).toBe(false);
    expect(has(s.tree, { testId: "create-manual-round" })).toBe(false);
  });

  it("an acknowledgeable block lets the next round be attempted over an unfinished round", async () => {
    api.on("GET", READINESS, json(200, readiness({ blocks: [blockBody("ROUND_NOT_FINISHED", { overridable: true })] })));
    expect(isDisabled((await withRounds([indRound(1)])).tree, NEXT)).toBe(false);
  });
});

describe("preview, fill random, Chess960", () => {
  it("preview then commit sends the previewed plan", async () => {
    api.on("POST", `${T}/rounds?preview=1`, json(200, previewData()));
    api.on("POST", `${T}/rounds`, json(201, indRound(1)));
    const v = mountPv();
    await v.settle();
    await v.click({ testId: "preview-next-round" });
    await v.click({ testId: "round-preview-commit" });
    expect(api.mutations()).toEqual([
      { method: "POST", url: `${T}/rounds?preview=1`, body: undefined },
      { method: "POST", url: `${T}/rounds`, body: { previewHash: "hash-1", previewToken: "token-1" } },
    ]);
    expect(has(v.tree, chip(1))).toBe(true);
  });

  it("fill random (test copy): fills, the chip turns completed, the round reloads", async () => {
    api.on("POST", `${T}/rounds/1/fill-random`, json(200, { seed: 1, filled: 2, roundNumber: 1, status: "COMPLETED" }));
    const v = await withRounds([indRound(1)], { isTestCopy: true });
    serve(indRound(1, "COMPLETED", "DRAW", "DRAW"));
    await v.click({ testId: "fill-random-confirm" });
    expect(chipText(v.tree, 1)).toBe("common.round1✓");
    expect(resultSelect(row(v.tree, 1)).props.value).toBe("DRAW");
    expect(has((await withRounds([indRound(1)])).tree, { testId: "fill-random-round" })).toBe(false);
  });

  it("Chess960: the round's banner in ROUND mode; per-game overrides plus redraw-all in GAME mode", async () => {
    const v = await withRounds([indRound(1, "PAIRED", "NOT_PLAYED", "NOT_PLAYED", { chess960Sp: 312 })], { chess960: { mode: "ROUND", tournamentSp: null } });
    expect(propsOf(v.tree, Chess960PositionBlock).sp).toBe(312);
    const g = await withRounds([indRound(1)], { chess960: { mode: "GAME", tournamentSp: null } });
    expect(findAll(g.tree, (el) => el.type === Chess960PositionBlock)).toHaveLength(0);
    expect(findAll(g.tree, (el) => el.type === PositionOverrideDialog && el.props.redrawAll === true)).toHaveLength(1);
  });
});
