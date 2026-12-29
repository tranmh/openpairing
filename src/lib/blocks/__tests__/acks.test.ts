import { describe, expect, test } from "vitest";
import {
  FIDE_MODE_ACK,
  acknowledgedBlocks,
  isAcknowledged,
  parseAcknowledgements,
  pickBlockToAnswer,
} from "../acks";

const qs = (s: string) => new URLSearchParams(s);

describe("parseAcknowledgements", () => {
  test("reads ?ack= (repeated and comma-separated)", () => {
    const acks = parseAcknowledgements({
      searchParams: qs("ack=ROUNDS_LIMIT_REACHED,TOURNAMENT_COMPLETED&ack=FORCE_COMPLETE_ROUND"),
    });
    expect([...acks].sort()).toEqual(["FORCE_COMPLETE_ROUND", "ROUNDS_LIMIT_REACHED", "TOURNAMENT_COMPLETED"]);
  });

  test("reads acknowledge[] from the body", () => {
    const acks = parseAcknowledgements({ body: { acknowledge: ["ROUNDS_LIMIT_REACHED", 7, null] } });
    expect([...acks]).toEqual(["ROUNDS_LIMIT_REACHED"]);
  });

  test("unknown and class-ii codes are dropped", () => {
    // PREVIOUS_ROUND_INCOMPLETE is kept since Phase 2 (a hand-made round may
    // accept it); see "acknowledging a hand-made round" below.
    const acks = parseAcknowledgements({
      searchParams: qs("ack=NOPE&ack=STAGE_TRANSITION_PENDING&ack=ENGINE_FAILED"),
      body: { acknowledge: ["KO_MATCH_TIED", "whatever"] },
    });
    expect(acks.size).toBe(0);
  });

  test("legacy ?force=1 is the sort-check acknowledgement", () => {
    expect([...parseAcknowledgements({ searchParams: qs("force=1") })]).toEqual(["PARTICIPANTS_NOT_SORTED"]);
    expect(parseAcknowledgements({ searchParams: qs("force=0") }).size).toBe(0);
  });

  test("legacy breakGlass: true is the FIDE-mode acknowledgement", () => {
    expect([...parseAcknowledgements({ body: { breakGlass: true } })]).toEqual([FIDE_MODE_ACK]);
    expect(parseAcknowledgements({ body: { breakGlass: "yes" } }).size).toBe(0);
  });

  test("tolerates a missing / non-object body and no query", () => {
    expect(parseAcknowledgements({}).size).toBe(0);
    expect(parseAcknowledgements({ body: null }).size).toBe(0);
    expect(parseAcknowledgements({ body: ["ROUNDS_LIMIT_REACHED"] }).size).toBe(0);
    expect(parseAcknowledgements({ body: "x", searchParams: null }).size).toBe(0);
  });
});

describe("acknowledging a hand-made round", () => {
  test("the manual class-i codes are kept by the parser", () => {
    const acks = parseAcknowledgements({
      searchParams: qs("ack=PREVIOUS_ROUND_INCOMPLETE,SCHEDULE_ALREADY_GENERATED&ack=STAGE_TRANSITION_PENDING"),
    });
    expect([...acks].sort()).toEqual(["PREVIOUS_ROUND_INCOMPLETE", "SCHEDULE_ALREADY_GENERATED"]);
  });

  test("they lift the block of a hand-made round only", () => {
    const acks = new Set(["PREVIOUS_ROUND_INCOMPLETE", "SCHEDULE_ALREADY_GENERATED"]);
    expect(isAcknowledged({ code: "PREVIOUS_ROUND_INCOMPLETE", manual: true }, acks)).toBe(true);
    expect(isAcknowledged({ code: "SCHEDULE_ALREADY_GENERATED", manual: true }, acks)).toBe(true);
    expect(isAcknowledged({ code: "PREVIOUS_ROUND_INCOMPLETE" }, acks)).toBe(false);
    expect(isAcknowledged("SCHEDULE_ALREADY_GENERATED", acks)).toBe(false);
    expect(isAcknowledged({ code: "STAGE_TRANSITION_PENDING", manual: true }, new Set(["STAGE_TRANSITION_PENDING"]))).toBe(false);
  });

  test("pickBlockToAnswer / acknowledgedBlocks honour the manual class", () => {
    const incomplete = { code: "PREVIOUS_ROUND_INCOMPLETE" as const, manual: true };
    const limit = { code: "ROUNDS_LIMIT_REACHED" as const };
    const acks = new Set(["PREVIOUS_ROUND_INCOMPLETE", "ROUNDS_LIMIT_REACHED"]);
    expect(pickBlockToAnswer([incomplete, limit], acks)).toBeNull();
    expect(acknowledgedBlocks([incomplete, limit], acks)).toEqual([incomplete, limit]);
    // Unacknowledged, the manual block is class i: an earlier class-i block answers first.
    expect(pickBlockToAnswer([limit, incomplete], new Set())).toBe(limit);
  });
});

describe("isAcknowledged", () => {
  test("only an overridable block can be acknowledged", () => {
    const acks = new Set(["ROUNDS_LIMIT_REACHED", "PREVIOUS_ROUND_INCOMPLETE"]);
    expect(isAcknowledged("ROUNDS_LIMIT_REACHED", acks)).toBe(true);
    expect(isAcknowledged("PREVIOUS_ROUND_INCOMPLETE", acks)).toBe(false);
    expect(isAcknowledged("TOURNAMENT_COMPLETED", acks)).toBe(false);
  });
});

describe("pickBlockToAnswer", () => {
  const completed = { code: "TOURNAMENT_COMPLETED" as const };
  const limit = { code: "ROUNDS_LIMIT_REACHED" as const };
  const incomplete = { code: "PREVIOUS_ROUND_INCOMPLETE" as const };

  test("nothing blocks → null", () => {
    expect(pickBlockToAnswer([], new Set())).toBeNull();
  });

  test("the first unacknowledged block in guard order answers", () => {
    expect(pickBlockToAnswer([completed, limit], new Set())).toBe(completed);
    expect(pickBlockToAnswer([completed, limit], new Set(["TOURNAMENT_COMPLETED"]))).toBe(limit);
  });

  test("everything acknowledged → null (proceed)", () => {
    expect(
      pickBlockToAnswer([completed, limit], new Set(["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"])),
    ).toBeNull();
  });

  test("a class-ii block wins over an earlier class-i one", () => {
    expect(pickBlockToAnswer([completed, incomplete, limit], new Set())).toBe(incomplete);
  });

  test("acknowledgedBlocks lists only the acknowledged overridable ones", () => {
    expect(
      acknowledgedBlocks([completed, incomplete, limit], new Set(["ROUNDS_LIMIT_REACHED", "PREVIOUS_ROUND_INCOMPLETE"])),
    ).toEqual([limit]);
  });
});
