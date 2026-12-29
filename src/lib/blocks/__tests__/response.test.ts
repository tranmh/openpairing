import { describe, expect, test } from "vitest";
import { BLOCK_STATUS, blockBody, blockPayload, type Translate } from "../response";

/** Echoes `ns.key(params)` so the assertions see which message was used. */
const translate: Translate = (ns, key, params) =>
  `${ns}.${key}${params && Object.keys(params).length ? JSON.stringify(params) : ""}`;

describe("blockBody", () => {
  test("a note is appended to the reason with the same params (team leagues, Phase 3)", () => {
    const body = blockBody(
      {
        code: "PREVIOUS_ROUND_INCOMPLETE",
        error: { ns: "tournamentApi", key: "roundNotCompletedYet", params: { roundNumber: 2 } },
        params: { roundNumber: 2, postponed: 1 },
        note: "postponedMatch",
      },
      translate,
      "t1",
    );
    expect(body.block.reason).toBe(
      'blocks.reason.PREVIOUS_ROUND_INCOMPLETE{"roundNumber":2,"postponed":1} blocks.note.postponedMatch{"roundNumber":2,"postponed":1}',
    );
  });


  test("409 is the block status", () => {
    expect(BLOCK_STATUS).toBe(409);
  });

  test("keeps the legacy error and code next to the block", () => {
    const body = blockBody(
      {
        code: "ROUNDS_LIMIT_REACHED",
        error: { ns: "tournamentApi", key: "tournamentRoundsLimit", params: { rounds: 7 } },
        params: { rounds: 7, next: 8 },
      },
      translate,
      "t1",
    );
    expect(body.error).toBe('tournamentApi.tournamentRoundsLimit{"rounds":7}');
    expect(body.code).toBe("ROUNDS_LIMIT_REACHED");
    expect(body.block).toEqual({
      code: "ROUNDS_LIMIT_REACHED",
      reason: 'blocks.reason.ROUNDS_LIMIT_REACHED{"rounds":7,"next":8}',
      consequence: 'blocks.consequence.ROUNDS_LIMIT_REACHED{"rounds":7,"next":8}',
      overridable: true,
      ack: "ROUNDS_LIMIT_REACHED",
      workarounds: [
        {
          id: "openSettings",
          kind: "link",
          label: "blocks.workaround.openSettings",
          href: "/tournaments/t1/edit",
        },
      ],
    });
  });

  test("a legacy top-level code and extra fields survive", () => {
    const body = blockBody(
      {
        code: "PARTICIPANTS_NOT_SORTED",
        legacyCode: "PARTICIPANTS_NOT_SORTED",
        error: { ns: "pairing", key: "participantsNotSorted" },
        extra: { violations: { players: true }, criterion: "NATIONAL_RATING" },
      },
      translate,
      "t1",
    );
    expect(body).toMatchObject({
      code: "PARTICIPANTS_NOT_SORTED",
      error: "pairing.participantsNotSorted",
      violations: { players: true },
      criterion: "NATIONAL_RATING",
    });
  });

  test("an extra field cannot overwrite error, code or block", () => {
    const body = blockBody(
      {
        code: "KO_MATCH_TIED",
        error: { ns: "tournamentApi", key: "koMatchTiedNeedsResolution" },
        extra: { error: "x", code: "y", block: "z" },
      },
      translate,
      "t1",
    );
    expect(body.error).toBe("tournamentApi.koMatchTiedNeedsResolution");
    expect(body.code).toBe("KO_MATCH_TIED");
    expect(typeof body.block).toBe("object");
  });

  test("a literal error text (engine message) is passed through, detail kept", () => {
    const body = blockBody(
      { code: "ENGINE_FAILED", error: { text: "No perfect matching exists" }, detail: "No perfect matching exists" },
      translate,
      "t1",
    );
    expect(body.error).toBe("No perfect matching exists");
    expect(body.block.reason).toBe("blocks.reason.ENGINE_FAILED");
    expect(body.block.detail).toBe("No perfect matching exists");
    expect(body.block.overridable).toBe(false);
    expect(body.block.ack).toBeNull();
    expect(body.block.consequence).toBeNull();
  });
});

describe("blockPayload of a hand-made round", () => {
  test("PREVIOUS_ROUND_INCOMPLETE answers overridable with its own consequence", () => {
    const payload = blockPayload(
      {
        code: "PREVIOUS_ROUND_INCOMPLETE",
        manual: true,
        error: { text: "x" },
        params: { roundNumber: 2, next: 3 },
      },
      translate,
      "t1",
    );
    expect(payload.overridable).toBe(true);
    expect(payload.ack).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(payload.consequence).toBe(
      'blocks.consequenceManual.PREVIOUS_ROUND_INCOMPLETE{"roundNumber":2,"next":3}',
    );
  });

  test("the same block of an engine round stays class ii", () => {
    const payload = blockPayload(
      { code: "PREVIOUS_ROUND_INCOMPLETE", error: { text: "x" }, params: { roundNumber: 2 } },
      translate,
      "t1",
    );
    expect(payload.overridable).toBe(false);
    expect(payload.ack).toBeNull();
    expect(payload.consequence).toBeNull();
  });
});

describe("blockPayload workarounds", () => {
  test("an instance narrows the definition's workarounds, keeping its order", () => {
    const payload = blockPayload(
      { code: "ENGINE_FAILED", error: { text: "x" }, workarounds: ["tryOtherEngine", "pairManually"] },
      translate,
      "t1",
    );
    expect(payload.workarounds.map((w) => w.id)).toEqual(["tryOtherEngine", "pairManually"]);
  });

  test("a workaround the definition does not offer is dropped", () => {
    const payload = blockPayload(
      { code: "KO_MATCH_TIED", error: { text: "x" }, workarounds: ["resolveTiedMatch", "forceCompleteRound"] },
      translate,
      "t1",
    );
    expect(payload.workarounds.map((w) => w.id)).toEqual(["resolveTiedMatch"]);
  });

  test("workaround params reach the label and the client", () => {
    const payload = blockPayload(
      {
        code: "PREVIOUS_ROUND_INCOMPLETE",
        error: { text: "x" },
        params: { roundNumber: 3 },
        workaroundParams: { forceCompleteRound: { roundNumber: 3 } },
      },
      translate,
      "t1",
    );
    const force = payload.workarounds.find((w) => w.id === "forceCompleteRound")!;
    expect(force).toEqual({
      id: "forceCompleteRound",
      kind: "action",
      label: 'blocks.workaround.forceCompleteRound{"roundNumber":3}',
      params: { roundNumber: 3 },
    });
    expect(payload.reason).toBe('blocks.reason.PREVIOUS_ROUND_INCOMPLETE{"roundNumber":3}');
  });
});
