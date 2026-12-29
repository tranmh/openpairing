/**
 * Arbiter cases for the acknowledgement of explained blocks
 * (docs/plans/arbiter-flexibility.md, "Shared mechanism"): what an arbiter's
 * "accept and continue" click — `?ack=`, `acknowledge: [...]`, the legacy
 * `?force=1` and `breakGlass: true` — can and cannot lift.
 *
 * Rule: an acknowledgement only ever lifts the block it names, never an
 * unknown or a class-ii one; a class-ii block always answers before an open
 * class-i one; among equals the first in guard order answers.
 */
import { describe, expect, test } from "vitest";
import {
  FIDE_MODE_ACK,
  ackSearchParams,
  acknowledgedBlocks,
  isAcknowledged,
  parseAcknowledgements,
  pickBlockToAnswer,
} from "../acks";
import { BLOCKS, BLOCK_CODES, type BlockCode } from "../definitions";

const qs = (query: string) => new URLSearchParams(query);
const parse = (query: string, body?: unknown) =>
  [...parseAcknowledgements({ searchParams: qs(query), body })].sort();

describe("parseAcknowledgements — the query string", () => {
  test("whitespace around comma-separated codes is trimmed", () => {
    expect(parse("ack=ROUNDS_LIMIT_REACHED%20,%20TOURNAMENT_COMPLETED")).toEqual([
      "ROUNDS_LIMIT_REACHED",
      "TOURNAMENT_COMPLETED",
    ]);
  });

  test("empty entries of a trailing / doubled comma are dropped", () => {
    expect(parse("ack=,ROUNDS_LIMIT_REACHED,,")).toEqual(["ROUNDS_LIMIT_REACHED"]);
  });

  test("codes are case-sensitive: a lower-case spelling lifts nothing", () => {
    expect(parse("ack=rounds_limit_reached")).toEqual([]);
  });

  test("the same code named twice is one acknowledgement", () => {
    expect(parse("ack=ROUNDS_LIMIT_REACHED&ack=ROUNDS_LIMIT_REACHED")).toEqual(["ROUNDS_LIMIT_REACHED"]);
  });

  test.each(["0", "true", "yes", "", "01"])("?force=%s is not the sort acknowledgement", (value) => {
    expect(parse(`force=${value}`)).toEqual([]);
  });

  test("?force=1 together with an explicit ack keeps both", () => {
    expect(parse("force=1&ack=ROUNDS_LIMIT_REACHED")).toEqual(["PARTICIPANTS_NOT_SORTED", "ROUNDS_LIMIT_REACHED"]);
  });

  test("an ack parameter of a different name (acknowledge=) is not read from the query", () => {
    expect(parse("acknowledge=ROUNDS_LIMIT_REACHED")).toEqual([]);
  });

  test("FIDE_MODE_LOCKED can be named in the query as well", () => {
    expect(parse(`ack=${FIDE_MODE_ACK}`)).toEqual([FIDE_MODE_ACK]);
  });

  test("the class-ii codes of generation are dropped, whatever the arbiter types", () => {
    expect(
      parse("ack=NOT_ENOUGH_PARTICIPANTS,STAGE_TRANSITION_PENDING,ENGINE_FAILED,KO_MATCH_TIED,PREVIEW_STALE"),
    ).toEqual([]);
  });

  test("the manual-round codes (ack = the code itself) survive the parser", () => {
    expect(parse("ack=PREVIOUS_ROUND_INCOMPLETE,SCHEDULE_ALREADY_GENERATED,STAGE_SYSTEM_NOT_WIRED")).toEqual([
      "PREVIOUS_ROUND_INCOMPLETE",
      "SCHEDULE_ALREADY_GENERATED",
      "STAGE_SYSTEM_NOT_WIRED",
    ]);
  });

  test("a FIDE break-glass block code is not its own ack (FIDE_MODE_LOCKED is)", () => {
    // CONVERT_FIDE_MODE / STAGE_FIDE_MODE / LATE_ENTRY_FIDE_BYE all answer to FIDE_MODE_LOCKED.
    expect(parse("ack=CONVERT_FIDE_MODE,STAGE_FIDE_MODE,LATE_ENTRY_FIDE_BYE")).toEqual([]);
  });
});

describe("parseAcknowledgements — the body", () => {
  test("non-string entries of acknowledge are ignored, strings kept", () => {
    expect(parse("", { acknowledge: [1, null, { code: "X" }, ["ROUNDS_LIMIT_REACHED"], "TOURNAMENT_COMPLETED"] })).toEqual([
      "TOURNAMENT_COMPLETED",
    ]);
  });

  test("acknowledge as a single string (not an array) acknowledges nothing", () => {
    expect(parse("", { acknowledge: "ROUNDS_LIMIT_REACHED" })).toEqual([]);
  });

  test("an array body is not an object body", () => {
    expect(parse("", ["ROUNDS_LIMIT_REACHED"])).toEqual([]);
  });

  test.each([["true"], [1], ["yes"], [{}]])("breakGlass: %j is not the FIDE acknowledgement (only true)", (value) => {
    expect(parse("", { breakGlass: value })).toEqual([]);
  });

  test("breakGlass: false never removes an explicit FIDE_MODE_LOCKED", () => {
    expect(parse("", { breakGlass: false, acknowledge: [FIDE_MODE_ACK] })).toEqual([FIDE_MODE_ACK]);
  });

  test("query and body are merged", () => {
    expect(parse("ack=ROUNDS_LIMIT_REACHED", { acknowledge: ["TOURNAMENT_COMPLETED"], breakGlass: true })).toEqual([
      FIDE_MODE_ACK,
      "ROUNDS_LIMIT_REACHED",
      "TOURNAMENT_COMPLETED",
    ]);
  });

  test("a body code with surrounding whitespace is trimmed too", () => {
    expect(parse("", { acknowledge: ["  ROUNDS_LIMIT_REACHED\n"] })).toEqual(["ROUNDS_LIMIT_REACHED"]);
  });

  test("a string or number body is ignored", () => {
    expect(parse("", "ROUNDS_LIMIT_REACHED")).toEqual([]);
    expect(parse("", 42)).toEqual([]);
  });

  test("null searchParams and undefined body: empty", () => {
    expect(parseAcknowledgements({ searchParams: null }).size).toBe(0);
    expect(parseAcknowledgements({}).size).toBe(0);
  });
});

describe("ackSearchParams", () => {
  test("reads the query of an absolute URL", () => {
    expect(ackSearchParams({ url: "http://x/api/t/1/rounds?ack=A&force=1" })?.get("force")).toBe("1");
  });

  test("a relative URL cannot be parsed: null, not a throw", () => {
    expect(ackSearchParams({ url: "/api/tournaments/1/rounds?ack=A" })).toBeNull();
  });

  test("no url, or a non-string url: null", () => {
    expect(ackSearchParams({})).toBeNull();
    expect(ackSearchParams({ url: 42 })).toBeNull();
    expect(ackSearchParams({ url: new URL("http://x/?ack=A") })).toBeNull();
  });

  test("an URL without a query gives an empty set of params", () => {
    expect([...(ackSearchParams({ url: "http://x/api" }) ?? new URLSearchParams("z=1")).keys()]).toEqual([]);
  });
});

describe("isAcknowledged over the whole catalogue", () => {
  const overridable = BLOCK_CODES.filter((c) => BLOCKS[c].overridable);
  const notOverridable = BLOCK_CODES.filter((c) => !BLOCKS[c].overridable);

  test("every class-i block is lifted by its own ack", () => {
    for (const code of overridable) {
      expect(isAcknowledged(code, new Set([BLOCKS[code].ack as string])), code).toBe(true);
    }
  });

  test("no class-ii block is lifted by naming its code, even with every code acknowledged", () => {
    const all = new Set<string>([...BLOCK_CODES, FIDE_MODE_ACK]);
    for (const code of notOverridable) expect(isAcknowledged(code, all), code).toBe(false);
  });

  test("a class-ii block of an engine round stays closed even when the same code is acknowledged", () => {
    expect(isAcknowledged({ code: "PREVIOUS_ROUND_INCOMPLETE", manual: false }, new Set(["PREVIOUS_ROUND_INCOMPLETE"]))).toBe(
      false,
    );
  });

  test("manual: true does not open a class-ii block without a manual consequence", () => {
    for (const code of ["STAGE_TRANSITION_PENDING", "ENGINE_FAILED", "NOT_ENOUGH_PARTICIPANTS", "KO_MATCH_TIED"] as const) {
      expect(isAcknowledged({ code, manual: true }, new Set([code])), code).toBe(false);
    }
  });

  test("the FIDE break-glass blocks need FIDE_MODE_LOCKED, not their code", () => {
    for (const code of ["CONVERT_FIDE_MODE", "STAGE_FIDE_MODE", "LATE_ENTRY_FIDE_BYE"] as const) {
      expect(isAcknowledged(code, new Set([code])), code).toBe(false);
      expect(isAcknowledged(code, new Set([FIDE_MODE_ACK])), code).toBe(true);
    }
  });

  test("the FIDE_UNSORTED_START / FIDE_UNRATED_LOTTERY blocks are class ii: breakGlass does not lift them", () => {
    const acks = parseAcknowledgements({ body: { breakGlass: true } });
    expect(isAcknowledged("FIDE_UNSORTED_START", acks)).toBe(false);
    expect(isAcknowledged("FIDE_UNRATED_LOTTERY", acks)).toBe(false);
  });

  test("?force=1 lifts only the sort block", () => {
    const acks = parseAcknowledgements({ searchParams: qs("force=1") });
    const lifted = BLOCK_CODES.filter((c) => isAcknowledged(c, acks));
    expect(lifted).toEqual(["PARTICIPANTS_NOT_SORTED"]);
  });

  test("breakGlass: true lifts exactly the blocks whose ack is FIDE_MODE_LOCKED", () => {
    const acks = parseAcknowledgements({ body: { breakGlass: true } });
    const lifted = BLOCK_CODES.filter((c) => isAcknowledged(c, acks)).sort();
    expect(lifted).toEqual(["CONVERT_FIDE_MODE", "LATE_ENTRY_FIDE_BYE", "STAGE_FIDE_MODE"]);
  });

  test("an empty set lifts nothing", () => {
    for (const code of BLOCK_CODES) expect(isAcknowledged(code, new Set()), code).toBe(false);
  });
});

describe("pickBlockToAnswer — what the arbiter sees first", () => {
  const b = (code: BlockCode, manual?: boolean) => ({ code, ...(manual ? { manual } : {}) });

  test("a completed tournament (class i) and an open stage transition (class ii): the transition answers", () => {
    const answer = pickBlockToAnswer([b("TOURNAMENT_COMPLETED"), b("STAGE_TRANSITION_PENDING")], new Set());
    expect(answer?.code).toBe("STAGE_TRANSITION_PENDING");
  });

  test("two class-ii blocks: the first in guard order answers", () => {
    const answer = pickBlockToAnswer([b("STAGE_TRANSITION_PENDING"), b("PREVIOUS_ROUND_INCOMPLETE")], new Set());
    expect(answer?.code).toBe("STAGE_TRANSITION_PENDING");
  });

  test("the arbiter accepted the round limit but the previous round is open: the open round answers", () => {
    const answer = pickBlockToAnswer(
      [b("PREVIOUS_ROUND_INCOMPLETE"), b("ROUNDS_LIMIT_REACHED")],
      new Set(["ROUNDS_LIMIT_REACHED"]),
    );
    expect(answer?.code).toBe("PREVIOUS_ROUND_INCOMPLETE");
  });

  test("a hand-made round: the accepted open round and the accepted round limit both proceed", () => {
    const blocks = [b("PREVIOUS_ROUND_INCOMPLETE", true), b("ROUNDS_LIMIT_REACHED")];
    const acks = new Set(["PREVIOUS_ROUND_INCOMPLETE", "ROUNDS_LIMIT_REACHED"]);
    expect(pickBlockToAnswer(blocks, acks)).toBeNull();
    expect(acknowledgedBlocks(blocks, acks).map((x) => x.code)).toEqual(["PREVIOUS_ROUND_INCOMPLETE", "ROUNDS_LIMIT_REACHED"]);
  });

  test("a hand-made round: only one of two manual blocks accepted → the other one answers", () => {
    const blocks = [b("PREVIOUS_ROUND_INCOMPLETE", true), b("SCHEDULE_ALREADY_GENERATED", true)];
    expect(pickBlockToAnswer(blocks, new Set(["PREVIOUS_ROUND_INCOMPLETE"]))?.code).toBe("SCHEDULE_ALREADY_GENERATED");
  });

  test("several open class-i blocks: the first in guard order answers (one dialog at a time)", () => {
    const answer = pickBlockToAnswer(
      [b("TOURNAMENT_COMPLETED"), b("PARTICIPANTS_NOT_SORTED"), b("ROUNDS_LIMIT_REACHED")],
      new Set(["TOURNAMENT_COMPLETED"]),
    );
    expect(answer?.code).toBe("PARTICIPANTS_NOT_SORTED");
  });

  test("the instance object itself is answered (extra fields kept)", () => {
    const instance = { code: "PARTICIPANTS_NOT_SORTED" as const, extra: { violations: [1] } };
    expect(pickBlockToAnswer([instance], new Set())).toBe(instance);
  });

  test("acknowledging a class-ii code next to everything else leaves it as the answer", () => {
    const blocks = [b("TOURNAMENT_COMPLETED"), b("ENGINE_FAILED"), b("ROUNDS_LIMIT_REACHED")];
    const acks = new Set(["TOURNAMENT_COMPLETED", "ENGINE_FAILED", "ROUNDS_LIMIT_REACHED"]);
    expect(pickBlockToAnswer(blocks, acks)?.code).toBe("ENGINE_FAILED");
    expect(acknowledgedBlocks(blocks, acks).map((x) => x.code)).toEqual(["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"]);
  });

  test("the same block twice (two guards): both acknowledged by one ack", () => {
    const blocks = [b("ROUNDS_LIMIT_REACHED"), b("ROUNDS_LIMIT_REACHED")];
    expect(pickBlockToAnswer(blocks, new Set(["ROUNDS_LIMIT_REACHED"]))).toBeNull();
    expect(acknowledgedBlocks(blocks, new Set(["ROUNDS_LIMIT_REACHED"]))).toHaveLength(2);
  });

  test("acknowledgedBlocks keeps the guard order of the input", () => {
    const blocks = [b("ROUNDS_LIMIT_REACHED"), b("TOURNAMENT_COMPLETED"), b("PARTICIPANTS_NOT_SORTED")];
    const acks = new Set(["PARTICIPANTS_NOT_SORTED", "TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"]);
    expect(acknowledgedBlocks(blocks, acks).map((x) => x.code)).toEqual([
      "ROUNDS_LIMIT_REACHED",
      "TOURNAMENT_COMPLETED",
      "PARTICIPANTS_NOT_SORTED",
    ]);
  });

  test("an empty list: nothing to answer, nothing to apply", () => {
    expect(pickBlockToAnswer([], new Set(["ROUNDS_LIMIT_REACHED"]))).toBeNull();
    expect(acknowledgedBlocks([], new Set(["ROUNDS_LIMIT_REACHED"]))).toEqual([]);
  });
});
