/**
 * Arbiter cases: the pairing preview dialog. "Create this round" only with a
 * plan (ready, hash and token); an accepted block shows what accepting it
 * does; pages clamp into range; byes counted for individual and team rounds.
 */
import { describe, expect, it } from "vitest";
import {
  acceptedBlocks,
  byeCount,
  canCommitPreview,
  clampPage,
  commitOptions,
  isEmptyRound,
  openBlocks,
  withAcknowledged,
  type PreviewBlock,
  type PreviewRound,
  type RoundPreviewData,
} from "../round-preview-logic";

const pblock = (code: string, acknowledged: boolean): PreviewBlock =>
  ({ error: code, code, acknowledged, block: { code, reason: code, consequence: null, overridable: true, ack: code, workarounds: [] } }) as unknown as PreviewBlock;

const pround = (over: Partial<PreviewRound> = {}): PreviewRound => ({
  roundNumber: 1,
  wamPhase: null,
  koBracketType: null,
  koRoundIndex: null,
  koTiebreakStage: null,
  koParentRoundNumber: null,
  pairings: [],
  teamPairings: [],
  ...over,
});

const preview = (over: Partial<RoundPreviewData> = {}): RoundPreviewData => ({
  preview: true,
  ready: true,
  previewHash: "h",
  previewToken: "t",
  roundNumber: 1,
  pairingSystem: "SWISS",
  pairingSystemLabel: "Swiss",
  manual: false,
  outcome: "rounds",
  blocks: [],
  refusal: null,
  rounds: [pround()],
  scoresBefore: {},
  teamScoresBefore: {},
  ...over,
});

const P = (id: string) => ({ id, name: id, ratingNational: 0, ratingInternational: 0, startingRank: 1 });

describe("canCommitPreview", () => {
  it("ready with hash and token: commit offered", () => {
    expect(canCommitPreview(preview())).toBe(true);
  });
  it.each([
    ["no preview", null],
    ["not ready (an open block)", preview({ ready: false })],
    ["no hash", preview({ previewHash: null })],
    ["no token", preview({ previewToken: null })],
    ["empty hash", preview({ previewHash: "" })],
  ])("%s: no commit", (_l, p) => {
    expect(canCommitPreview(p)).toBe(false);
  });
});

describe("open / accepted blocks", () => {
  const p = preview({ blocks: [pblock("A", false), pblock("B", true), pblock("C", false)] });
  it("split by acknowledgement, order kept", () => {
    expect(openBlocks(p).map((b) => b.code)).toEqual(["A", "C"]);
    expect(acceptedBlocks(p).map((b) => b.code)).toEqual(["B"]);
  });
  it("no preview: none", () => {
    expect(openBlocks(null)).toEqual([]);
    expect(acceptedBlocks(null)).toEqual([]);
  });
});

describe("withAcknowledged / commitOptions", () => {
  it("adds the ack once and keeps the other options (engine, lottery)", () => {
    const opts = { engine: "javafo", unratedLottery: true, acknowledge: ["X"] };
    expect(withAcknowledged(opts, "Y")).toEqual({ engine: "javafo", unratedLottery: true, acknowledge: ["X", "Y"] });
    expect(withAcknowledged(opts, "X")).toBe(opts);
  });
  it("first ack on options without a list", () => {
    expect(withAcknowledged({}, "Z")).toEqual({ acknowledge: ["Z"] });
  });
  it("commit carries the preview's hash and token with the accepted acks", () => {
    expect(commitOptions(preview({ previewHash: "H1", previewToken: "T1" }), { acknowledge: ["A"] })).toEqual({
      acknowledge: ["A"],
      commit: { previewHash: "H1", previewToken: "T1" },
    });
  });
});

describe("clampPage", () => {
  const three = preview({ rounds: [pround(), pround({ roundNumber: 2 }), pround({ roundNumber: 3 })] });
  it.each([
    [-5, 0],
    [0, 0],
    [2, 2],
    [3, 2],
    [99, 2],
  ])("page %i of three → %i", (page, out) => {
    expect(clampPage(page, three)).toBe(out);
  });
  it("no rounds (a stage completes) or no preview → 0", () => {
    expect(clampPage(4, preview({ rounds: [] }))).toBe(0);
    expect(clampPage(1, null)).toBe(0);
  });
});

describe("byeCount / isEmptyRound", () => {
  it("individual byes are rows without a black player", () => {
    const r = pround({
      pairings: [
        { id: "1", boardNumber: 1, result: "NOT_PLAYED", whitePlayer: P("a"), blackPlayer: P("b"), koBracketSlot: null, koMatchNumber: null },
        { id: "2", boardNumber: 2, result: "BYE", whitePlayer: P("c"), blackPlayer: null, koBracketSlot: null, koMatchNumber: null },
        { id: "3", boardNumber: 3, result: "HALF_POINT_BYE", whitePlayer: P("d"), blackPlayer: null, koBracketSlot: null, koMatchNumber: null },
      ],
    });
    expect(byeCount(r)).toBe(2);
    expect(isEmptyRound(r)).toBe(false);
  });
  it("a team bye is a match without an away team", () => {
    const team = (id: string) => ({ id, name: id, shortName: null });
    const r = pround({
      teamPairings: [
        { id: "m1", homeTeam: team("A"), awayTeam: team("B"), homeScore: 0, awayScore: 0, isManual: false, koBracketSlot: null, koMatchNumber: null, boardPairings: [] },
        { id: "m2", homeTeam: team("C"), awayTeam: null, homeScore: 0, awayScore: 0, isManual: false, koBracketSlot: null, koMatchNumber: null, boardPairings: [] },
      ],
    });
    expect(byeCount(r)).toBe(1);
    expect(isEmptyRound(r)).toBe(false);
  });
  it("a round made by hand with nothing in it: empty, no byes", () => {
    expect(isEmptyRound(pround())).toBe(true);
    expect(byeCount(pround())).toBe(0);
  });
});
