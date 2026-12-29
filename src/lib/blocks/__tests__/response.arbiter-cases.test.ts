/**
 * Arbiter cases for the explained 409 an arbiter reads when a round cannot be
 * paired: the catalogue's own rules (docs/plans/arbiter-flexibility.md,
 * "Shared mechanism"), the `{ error, code, block }` body, the ENGINE_FAILED
 * block and the round list a block names.
 */
import { describe, expect, test } from "vitest";
import {
  BLOCKS,
  BLOCK_CODES,
  BLOCK_MESSAGE_KEYS,
  WORKAROUNDS,
  WORKAROUND_IDS,
  effectiveDefinition,
  isBlockCode,
} from "../definitions";
import { ENGINE_NAMES, engineFailedBlock, otherEngine } from "../engine";
import { roundList } from "../params";
import { BLOCK_STATUS, BLOCKS_NAMESPACE, blockBody, blockPayload, type Translate } from "../response";

/** A translator that shows namespace, key and params, so the test sees what was asked. */
const t: Translate = (ns, key, params) =>
  params && Object.keys(params).length > 0 ? `${ns}.${key}(${JSON.stringify(params)})` : `${ns}.${key}`;

describe("the catalogue's rules", () => {
  test("a consequence exists exactly for the blocks the arbiter may accept", () => {
    for (const code of BLOCK_CODES) {
      const def = BLOCKS[code];
      expect(def.consequenceKey !== null, code).toBe(def.overridable);
      expect(def.ack !== null, code).toBe(def.overridable);
    }
  });

  test("a manual consequence only ever turns a class-ii block into class i", () => {
    for (const code of BLOCK_CODES) {
      if (BLOCKS[code].manualConsequenceKey) expect(BLOCKS[code].overridable, code).toBe(false);
    }
  });

  test("exactly the three generation guards a hand-made round may pass have a manual consequence", () => {
    const manual = BLOCK_CODES.filter((c) => BLOCKS[c].manualConsequenceKey !== null).sort();
    expect(manual).toEqual(["PREVIOUS_ROUND_INCOMPLETE", "SCHEDULE_ALREADY_GENERATED", "STAGE_SYSTEM_NOT_WIRED"]);
  });

  test("class-i blocks are acknowledged by their own code, except the FIDE break-glass ones", () => {
    for (const code of BLOCK_CODES.filter((c) => BLOCKS[c].overridable)) {
      const expected = ["CONVERT_FIDE_MODE", "STAGE_FIDE_MODE", "LATE_ENTRY_FIDE_BYE"].includes(code) ? "FIDE_MODE_LOCKED" : code;
      expect(BLOCKS[code].ack, code).toBe(expected);
    }
  });

  test("the reason key is reason.<code> for every block", () => {
    for (const code of BLOCK_CODES) expect(BLOCKS[code].reasonKey).toBe(`reason.${code}`);
  });

  test("no block offers the same workaround twice, and every workaround is a known one", () => {
    for (const code of BLOCK_CODES) {
      const ids = BLOCKS[code].workarounds;
      expect(new Set(ids).size, code).toBe(ids.length);
      for (const id of ids) expect(WORKAROUND_IDS, `${code}: ${id}`).toContain(id);
    }
  });

  test("the workaround table is keyed by its own ids", () => {
    expect(Object.keys(WORKAROUNDS).sort()).toEqual([...WORKAROUND_IDS].sort());
    for (const id of WORKAROUND_IDS) expect(WORKAROUNDS[id].id).toBe(id);
  });

  test("every link points at a dashboard page of the tournament, every action has no href", () => {
    for (const id of WORKAROUND_IDS) {
      const w = WORKAROUNDS[id];
      if (w.kind === "link") expect(w.href, id).toMatch(/^\/tournaments\/\{id\}(\/[a-z-]+)?(\?[a-zA-Z]+=[a-zA-Z0-9-]+)?$/);
      else expect(w.href, id).toBeUndefined();
    }
  });

  test("no duplicate codes and no duplicate message keys", () => {
    expect(new Set(BLOCK_CODES).size).toBe(BLOCK_CODES.length);
    expect(new Set(BLOCK_MESSAGE_KEYS).size).toBe(BLOCK_MESSAGE_KEYS.length);
  });

  test("the round-generation codes a class-ii refusal shows are not acceptable (data integrity)", () => {
    for (const code of [
      "STAGE_TRANSITION_PENDING",
      "NOT_ENOUGH_PARTICIPANTS",
      "GROUPS_INCOMPLETE",
      "KO_MATCH_TIED",
      "ENGINE_FAILED",
      "ROUND_ALREADY_CREATED",
      "PREVIEW_STALE",
      "STAGE_TYPE_MISMATCH",
    ] as const) {
      expect(BLOCKS[code].overridable, code).toBe(false);
    }
  });

  test.each([["TOURNAMENT_COMPLETED "], ["tournament_completed"], [""], [null], [undefined], [409], [{ code: "TOURNAMENT_COMPLETED" }]])(
    "isBlockCode(%j) is false",
    (value) => {
      expect(isBlockCode(value)).toBe(false);
    },
  );

  test("effectiveDefinition with manual on a class-i block changes nothing", () => {
    expect(effectiveDefinition({ code: "ROUNDS_LIMIT_REACHED", manual: true })).toEqual({
      overridable: true,
      ack: "ROUNDS_LIMIT_REACHED",
      consequenceKey: "consequence.ROUNDS_LIMIT_REACHED",
    });
  });
});

describe("blockPayload — what the dialog shows", () => {
  test("a class-ii block: no consequence, no ack", () => {
    const payload = blockPayload({ code: "STAGE_TRANSITION_PENDING", error: { text: "x" } }, t, "T1");
    expect(payload).toMatchObject({ overridable: false, ack: null, consequence: null, reason: "blocks.reason.STAGE_TRANSITION_PENDING" });
  });

  test("the reason and the consequence get the instance params", () => {
    const payload = blockPayload(
      { code: "ROUNDS_LIMIT_REACHED", error: { text: "x" }, params: { rounds: 7, next: 8 } },
      t,
      "T1",
    );
    expect(payload.reason).toBe('blocks.reason.ROUNDS_LIMIT_REACHED({"rounds":7,"next":8})');
    expect(payload.consequence).toBe('blocks.consequence.ROUNDS_LIMIT_REACHED({"rounds":7,"next":8})');
  });

  test("a link workaround gets the tournament id; its label is in the blocks namespace", () => {
    const payload = blockPayload({ code: "NOT_ENOUGH_PARTICIPANTS", error: { text: "x" }, workarounds: ["openTeams"] }, t, "abc-123");
    expect(payload.workarounds).toEqual([
      { id: "openTeams", kind: "link", label: `${BLOCKS_NAMESPACE}.workaround.openTeams`, href: "/tournaments/abc-123/teams" },
    ]);
  });

  test("a workaround param tournamentId that is not a string does not redirect the link", () => {
    const payload = blockPayload(
      {
        code: "MOVE_DEST_COMPLETED",
        error: { text: "x" },
        workarounds: ["reopenTournament"],
        workaroundParams: { reopenTournament: { tournamentId: 42 } },
      },
      t,
      "T1",
    );
    expect(payload.workarounds[0].href).toBe("/tournaments/T1");
    expect(payload.workarounds[0].params).toEqual({ tournamentId: 42 });
  });

  test("a workaround param tournamentId names another tournament (the move target)", () => {
    const payload = blockPayload(
      {
        code: "MOVE_DEST_COMPLETED",
        error: { text: "x" },
        workarounds: ["reopenTournament"],
        workaroundParams: { reopenTournament: { tournamentId: "OTHER" } },
      },
      t,
      "T1",
    );
    expect(payload.workarounds[0].href).toBe("/tournaments/OTHER");
  });

  test("an instance offering no workaround at all: an empty list, not the definition's", () => {
    const payload = blockPayload({ code: "STAGE_SYSTEM_NOT_WIRED", manual: true, error: { text: "x" }, workarounds: [] }, t, "T1");
    expect(payload.workarounds).toEqual([]);
    expect(payload.overridable).toBe(true);
    expect(payload.consequence).toBe("blocks.consequenceManual.STAGE_SYSTEM_NOT_WIRED");
  });

  test("an empty detail string is not shown", () => {
    const payload = blockPayload({ code: "ENGINE_FAILED", error: { text: "x" }, detail: "" }, t, "T1");
    expect("detail" in payload).toBe(false);
  });

  test("an action workaround without params carries no params member", () => {
    const payload = blockPayload({ code: "KO_MATCH_TIED", error: { text: "x" }, workarounds: ["resolveTiedMatch"] }, t, "T1");
    expect(payload.workarounds[0]).toEqual({ id: "resolveTiedMatch", kind: "action", label: "blocks.workaround.resolveTiedMatch" });
  });

  test("a tournament id with a slash-free slug is put in the href as given", () => {
    const payload = blockPayload({ code: "STAGES_ALL_COMPLETED", error: { text: "x" } }, t, "vereinsmeisterschaft-2026");
    expect(payload.workarounds[0].href).toBe("/tournaments/vereinsmeisterschaft-2026/edit");
  });
});

describe("blockBody — the whole 409", () => {
  test("the status is 409", () => {
    expect(BLOCK_STATUS).toBe(409);
  });

  test("a legacy message without params is translated with an empty params object", () => {
    const calls: unknown[] = [];
    const spy: Translate = (ns, key, params) => {
      calls.push([ns, key, params]);
      return key;
    };
    blockBody({ code: "PREVIEW_STALE", error: { ns: "tournamentApi", key: "previewStale" } }, spy, "T1");
    expect(calls[0]).toEqual(["tournamentApi", "previewStale", {}]);
  });

  test("the code defaults to the block code; a legacy code wins", () => {
    expect(blockBody({ code: "PREVIEW_STALE", error: { text: "x" } }, t, "T").code).toBe("PREVIEW_STALE");
    expect(blockBody({ code: "FIDE_UNSORTED_START", legacyCode: "FIDE_MODE_LOCKED", error: { text: "x" } }, t, "T").code).toBe(
      "FIDE_MODE_LOCKED",
    );
  });

  test("the tied-match fields stay at the top level for the resolver", () => {
    const body = blockBody(
      { code: "KO_MATCH_TIED", error: { text: "tied" }, extra: { roundNumber: 2, tiedMatches: [{ slot: 1 }] } },
      t,
      "T",
    );
    expect(body.roundNumber).toBe(2);
    expect(body.tiedMatches).toEqual([{ slot: 1 }]);
    expect(body.block.code).toBe("KO_MATCH_TIED");
  });

  test("an empty literal error text is kept (the engine said nothing)", () => {
    expect(blockBody({ code: "ENGINE_FAILED", error: { text: "" } }, t, "T").error).toBe("");
  });
});

describe("engineFailedBlock — no legal pairing found", () => {
  test.each([
    ["BBP_PAIRINGS", "JAVAFO", "JaVaFo"],
    ["JAVAFO", "BBP_PAIRINGS", "bbpPairings"],
  ] as const)("%s failed: offers %s", (engine, other, name) => {
    const block = engineFailedBlock({ message: "No valid pairing exists", engine, manualRound: true });
    expect(otherEngine(engine)).toBe(other);
    expect(ENGINE_NAMES[other]).toBe(name);
    expect(block.workaroundParams).toEqual({ tryOtherEngine: { engine: other, engineName: name } });
    expect(block.workarounds).toEqual(["pairManually", "tryOtherEngine", "openSettings"]);
  });

  test("the engine's message is both the legacy error and the detail under the reason", () => {
    const block = engineFailedBlock({ message: "bbpPairings: exit code 1", engine: "BBP_PAIRINGS", manualRound: false });
    expect(block.error).toEqual({ text: "bbpPairings: exit code 1" });
    expect(block.detail).toBe("bbpPairings: exit code 1");
    const body = blockBody(block, t, "T");
    expect(body.error).toBe("bbpPairings: exit code 1");
    expect(body.block.detail).toBe("bbpPairings: exit code 1");
    expect(body.block.workarounds.map((w) => w.id)).toEqual(["tryOtherEngine", "openSettings"]);
  });

  test("it cannot be accepted", () => {
    const payload = blockPayload(engineFailedBlock({ message: "m", engine: "JAVAFO", manualRound: true }), t, "T");
    expect(payload.overridable).toBe(false);
    expect(payload.ack).toBeNull();
  });
});

describe("roundList — the rounds a block names", () => {
  test.each([
    [[3, 1, 2], "1, 2, 3"],
    [[10, 9, 2], "2, 9, 10"],
    [[5, 5, 5], "5"],
    [[1], "1"],
    [[11, 1, 11, 1], "1, 11"],
  ] as const)("%j → %s (numeric order, each once)", (input, expected) => {
    expect(roundList(input)).toBe(expected);
  });

  test("any iterable: a Set and a generator", () => {
    expect(roundList(new Set([4, 2]))).toBe("2, 4");
    expect(
      roundList(
        (function* () {
          yield 7;
          yield 3;
        })(),
      ),
    ).toBe("3, 7");
  });
});
