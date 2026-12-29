/**
 * Arbiter cases: explained blocks on the client. A class-ii block (not
 * overridable) keeps the generate button disabled; acknowledgements
 * accumulate without duplicates; a workaround the view cannot perform is
 * never offered as a dead button (docs/plans/arbiter-flexibility.md).
 */
import { describe, expect, it, vi } from "vitest";
import {
  blockOf,
  manualRoundAllowed,
  readinessAllowsAttempt,
  visibleWorkarounds,
  withAck,
  workaroundDispatcher,
  workaroundNumber,
  workaroundString,
  type BlockPayload,
  type Readiness,
  type ReadinessBlock,
  type WorkaroundPayload,
} from "../blocks-logic";

const block = (over: Partial<BlockPayload> = {}): BlockPayload =>
  ({
    code: "PREVIOUS_ROUND_INCOMPLETE",
    reason: "Round 2 has open games",
    consequence: null,
    overridable: false,
    ack: null,
    workarounds: [],
    ...over,
  }) as BlockPayload;

const rb = (b: BlockPayload): ReadinessBlock => ({ error: b.reason, code: b.code, block: b });

const readiness = (blocks: ReadinessBlock[], extra: Partial<Readiness> = {}): Readiness => ({
  ready: blocks.length === 0,
  nextRoundNumber: 3,
  pairingSystem: "SWISS",
  pairingSystemLabel: "Swiss",
  blocks,
  ...extra,
});

describe("blockOf", () => {
  it("reads a well-formed block", () => {
    const b = block();
    expect(blockOf({ error: "x", code: b.code, block: b })).toBe(b);
  });
  it.each([
    ["null body", null],
    ["a string body", "Conflict"],
    ["no block member", { error: "x" }],
    ["block is a string", { block: "nope" }],
    ["block without reason", { block: { code: "X", workarounds: [] } }],
    ["block with a numeric code", { block: { code: 409, reason: "r", workarounds: [] } }],
    ["workarounds not an array", { block: { code: "X", reason: "r", workarounds: {} } }],
  ])("%s → null (plain error toast)", (_label, body) => {
    expect(blockOf(body)).toBeNull();
  });
});

describe("withAck", () => {
  const ackable = block({ overridable: true, ack: "PREVIOUS_ROUND_INCOMPLETE" });
  it("adds the ack of an overridable block", () => {
    expect(withAck([], ackable)).toEqual(["PREVIOUS_ROUND_INCOMPLETE"]);
  });
  it("never twice, order kept", () => {
    expect(withAck(["A", "PREVIOUS_ROUND_INCOMPLETE"], ackable)).toEqual(["A", "PREVIOUS_ROUND_INCOMPLETE"]);
  });
  it("a class-ii block adds nothing", () => {
    expect(withAck(["A"], block({ overridable: false, ack: "X" }))).toEqual(["A"]);
  });
  it("an overridable block without an ack adds nothing", () => {
    expect(withAck(["A"], block({ overridable: true, ack: null }))).toEqual(["A"]);
  });
  it("returns a new array (the caller's list is not mutated)", () => {
    const sent = ["A"];
    const out = withAck(sent, ackable);
    expect(sent).toEqual(["A"]);
    expect(out).not.toBe(sent);
  });
  it("two consecutive blocks accumulate both acks", () => {
    const first = withAck([], ackable);
    expect(withAck(first, block({ overridable: true, ack: "PLAYER_WITHDRAWN" }))).toEqual([
      "PREVIOUS_ROUND_INCOMPLETE",
      "PLAYER_WITHDRAWN",
    ]);
  });
});

describe("readinessAllowsAttempt / manualRoundAllowed", () => {
  it("not loaded yet: no attempt", () => {
    expect(readinessAllowsAttempt(null)).toBe(false);
  });
  it("no blocks: the attempt is allowed", () => {
    expect(readinessAllowsAttempt(readiness([]))).toBe(true);
  });
  it("only overridable blocks: allowed (the dialog asks)", () => {
    expect(readinessAllowsAttempt(readiness([rb(block({ overridable: true, ack: "A" })), rb(block({ overridable: true, ack: "B" }))]))).toBe(true);
  });
  it("one class-ii block among overridable ones keeps the button disabled", () => {
    expect(readinessAllowsAttempt(readiness([rb(block({ overridable: true, ack: "A" })), rb(block())]))).toBe(false);
  });
  it("manual: an older server without the member → the view's own fallback", () => {
    expect(manualRoundAllowed(readiness([]), true)).toBe(true);
    expect(manualRoundAllowed(readiness([]), false)).toBe(false);
    expect(manualRoundAllowed(null, true)).toBe(true);
  });
  it("manual: the server's answer wins over the fallback either way", () => {
    expect(manualRoundAllowed(readiness([], { manual: { ready: false, blocks: [] } }), true)).toBe(false);
    expect(manualRoundAllowed(readiness([rb(block())], { manual: { ready: true, blocks: [] } }), false)).toBe(true);
  });
});

describe("visibleWorkarounds / workaroundDispatcher", () => {
  const ws: WorkaroundPayload[] = [
    { id: "enterResults", kind: "link", label: "Enter results", href: "/t/1/pairings?round=2" },
    { id: "openPairings", kind: "link", label: "Open pairings" },
    { id: "drawUnratedLottery", kind: "action", label: "Draw lots" },
    { id: "pairManually", kind: "action", label: "Pair by hand" },
  ] as WorkaroundPayload[];

  it("links with an href and the actions the view performs", () => {
    expect(visibleWorkarounds({ workarounds: ws }, ["pairManually"]).map((w) => w.id)).toEqual(["enterResults", "pairManually"]);
  });
  it("a link without an href is never shown (it would lead nowhere)", () => {
    expect(visibleWorkarounds({ workarounds: ws }, []).map((w) => w.id)).toEqual(["enterResults"]);
  });
  it("a block with no ways out shows none", () => {
    expect(visibleWorkarounds({ workarounds: [] }, ["pairManually"])).toEqual([]);
  });

  it("the dispatcher offers exactly its handlers and calls the matching one with the workaround", () => {
    const pair = vi.fn();
    const d = workaroundDispatcher({ pairManually: pair } as Parameters<typeof workaroundDispatcher>[0]);
    expect(d.actionIds).toEqual(["pairManually"]);
    d.onWorkaround(ws[3]);
    expect(pair).toHaveBeenCalledWith(ws[3]);
  });
  it("an id without a handler is ignored (no throw)", () => {
    const d = workaroundDispatcher({});
    expect(() => d.onWorkaround(ws[2])).not.toThrow();
  });
});

describe("workaroundNumber / workaroundString", () => {
  it("reads typed params only", () => {
    const w = { params: { roundNumber: 2, engine: "javafo", count: "3" } } as unknown as WorkaroundPayload;
    expect(workaroundNumber(w, "roundNumber")).toBe(2);
    expect(workaroundNumber(w, "count")).toBeNull();
    expect(workaroundString(w, "engine")).toBe("javafo");
    expect(workaroundString(w, "roundNumber")).toBeNull();
  });
  it("round 0 is a number, not absent", () => {
    expect(workaroundNumber({ params: { roundNumber: 0 } } as unknown as WorkaroundPayload, "roundNumber")).toBe(0);
  });
  it("no params at all → null", () => {
    expect(workaroundNumber({} as WorkaroundPayload, "roundNumber")).toBeNull();
    expect(workaroundString({} as WorkaroundPayload, "engine")).toBeNull();
  });
});
