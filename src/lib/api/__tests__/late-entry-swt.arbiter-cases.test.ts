/**
 * The answers an arbiter gets from the late-entry routes (add a player after
 * the start, approve a registration, edit missed rounds, move a player) and
 * from the SwissChess `.SWT` routes (import a file, update a tournament from
 * one) — `src/lib/api/late-entry.ts` and `src/lib/api/swt.ts` (A24).
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string, params?: Record<string, unknown>) =>
    params && Object.keys(params).length > 0 ? `${ns}.${key}${JSON.stringify(params)}` : `${ns}.${key}`,
  ),
}));

import {
  MISSED_ROUNDS_CONFLICT,
  MISSED_ROUNDS_INVALID,
  lateEntryConflictResponse,
  noticePayload,
  requireLateEntryOk,
} from "../late-entry";
import {
  overwriteConfirmationBlock,
  overwriteRefusalBlock,
  swtParseRefusalResponse,
} from "../swt";
import { RouteExit } from "../route";
import { LateEntryConflict } from "@/lib/late-entry/apply";
import { EntryClosed } from "@/lib/late-entry/completed";
import type { LateEntryDecision } from "@/lib/late-entry/check";
import type { OverwriteConfirmation, OverwriteRefusal } from "@/lib/ingest/overwrite-plan";

type Mock = { body: Record<string, unknown> & { error: string; code?: string; block?: Record<string, unknown> }; status: number };

async function exitResponse(p: Promise<unknown>): Promise<Mock> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(RouteExit);
    return (await (err as RouteExit).toResponse()) as unknown as Mock;
  }
  throw new Error("expected a RouteExit");
}

describe("requireLateEntryOk", () => {
  it("an ok decision is handed back unchanged (the route goes on writing)", async () => {
    const decision: LateEntryDecision = { kind: "ok", fideRevoke: false, notice: null };
    await expect(requireLateEntryOk(decision, "t1")).resolves.toBe(decision);
  });

  it("an ok decision with a FIDE revoke keeps the flag for the writer", async () => {
    const decision: LateEntryDecision = { kind: "ok", fideRevoke: true, notice: null };
    const out = await requireLateEntryOk(decision, "t1");
    expect(out.fideRevoke).toBe(true);
  });

  it.each([
    ["missedRoundNotCompleted", { round: 4 }],
    ["missedRoundDuplicate", { round: 2 }],
    ["missedRoundOutOfRange", { round: 9 }],
  ])("an invalid set of missed rounds (%s) → 400 MISSED_ROUNDS_INVALID with the round named", async (key, params) => {
    const decision = { kind: "invalid", violation: { key, params } } as unknown as LateEntryDecision;
    const res = await exitResponse(requireLateEntryOk(decision, "t1"));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(MISSED_ROUNDS_INVALID);
    expect(res.body.error).toBe(`tournamentApi.${key}${JSON.stringify(params)}`);
  });

  it("a FIDE-mode block (a bye worth points in rounds 1, 2) → the explained 409 { error, code, block }", async () => {
    const decision = {
      kind: "blocked",
      block: {
        code: "LATE_ENTRY_FIDE_BYE",
        error: { ns: "tournamentApi", key: "fideModeActionBlocked" },
        legacyCode: "FIDE_MODE_LOCKED",
        params: { rounds: "1, 2" },
      },
    } as unknown as LateEntryDecision;
    const res = await exitResponse(requireLateEntryOk(decision, "t1"));
    expect(res.status).toBe(409);
    // Older clients keep reading the legacy code.
    expect(res.body.code).toBe("FIDE_MODE_LOCKED");
    expect(res.body.block).toMatchObject({ code: "LATE_ENTRY_FIDE_BYE" });
    expect(typeof res.body.error).toBe("string");
  });
});

describe("lateEntryConflictResponse (onError of the entering routes)", () => {
  it("a missed round reopened while the entry waited → 409 MISSED_ROUNDS_CONFLICT, the round named", async () => {
    const res = (await lateEntryConflictResponse(
      new LateEntryConflict("missedRoundNotCompleted", { round: 3 }),
    )) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(MISSED_ROUNDS_CONFLICT);
    expect(res.body.error).toBe('tournamentApi.missedRoundNotCompleted{"round":3}');
  });

  it("a conflict with no params still answers 409 with the bare key", async () => {
    const res = (await lateEntryConflictResponse(
      new LateEntryConflict("missedRoundNotCompleted" as never, {}),
    )) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("tournamentApi.missedRoundNotCompleted");
  });

  it("the tournament finished meanwhile wins over everything: 409 ENTRY_TOURNAMENT_COMPLETED", async () => {
    const res = (await lateEntryConflictResponse(
      new EntryClosed({ id: "t9", name: "Stadtmeisterschaft Ü60" }),
    )) as unknown as Mock;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("ENTRY_TOURNAMENT_COMPLETED");
  });

  it.each([
    ["a plain Error", new Error("boom")],
    ["a string thrown", "LateEntryConflict"],
    ["null", null],
    ["an object that only looks like a conflict", { name: "LateEntryConflict", key: "x" }],
  ])("%s falls through to the route's defaults (undefined)", async (_label, err) => {
    expect(await lateEntryConflictResponse(err)).toBeUndefined();
  });
});

describe("noticePayload (the not-paired notice of a 2xx answer)", () => {
  it("no notice → null (the answer carries no notice)", async () => {
    expect(await noticePayload(null, "t1")).toBeNull();
  });

  it.each([
    "LATE_ENTRY_NOT_PAIRED",
    "LATE_ENTRY_OPEN_ROUND",
    "REINSTATED_OPEN_ROUND",
    "REINSTATED_OPEN_ROUND_SEVERAL",
  ] as const)("%s keeps its code in the payload", async (code) => {
    const payload = await noticePayload({ code, params: { round: 3 }, workarounds: [] }, "t1");
    expect(payload).not.toBeNull();
    expect(payload!.code).toBe(code);
  });
});

describe("swtParseRefusalResponse (an .SWT file the decoder refused)", () => {
  it.each([
    ["TOO_SHORT", undefined],
    ["SIZE_MISMATCH", undefined],
    ["NO_ROUNDS", undefined],
    ["NO_PLAYERS", undefined],
    ["TOO_MANY_PLAYERS", undefined],
    ["TOO_MANY_ROUNDS", undefined],
  ] as const)("%s → 400 invalidSwtFile, the code and the decoder's details untouched", async (code, round) => {
    const error = { code, message: `refused: ${code}`, ...(round ? { round } : {}) };
    const res = (await swtParseRefusalResponse(error as never)) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.invalidSwtFile");
    expect(res.body.code).toBe(code);
    expect(res.body.details).toEqual(error);
    // Explained: a reason, what was expected and what to do.
    expect(typeof res.body.reason).toBe("string");
    expect(typeof res.body.expected).toBe("string");
    expect(typeof res.body.whatToDo).toBe("string");
  });
});

describe("overwriteConfirmationBlock (class i: the arbiter may accept)", () => {
  const codes: OverwriteConfirmation["code"][] = [
    "SWT_OVERWRITE",
    "SWT_OVERWRITE_FILE_BEHIND",
    "SWT_OVERWRITE_REMOVES_LINKED",
    "SWT_OVERWRITE_COMPLETED",
    "SWT_OVERWRITE_LEAGUE_DATA",
  ];
  it.each(codes)("%s: no workaround, the params and extra passed through", (code) => {
    const block = overwriteConfirmationBlock({ code, params: { rounds: 5 } }, { report: { a: 1 } });
    expect(block.code).toBe(code);
    expect(block.params).toEqual({ rounds: 5 });
    expect(block.workarounds).toBeUndefined();
    expect(block.extra).toEqual({ report: { a: 1 } });
    expect(block.error).toEqual({ ns: "apiError", key: "swtOverwriteNeedsConfirmation" });
  });

  it("a file of another tournament offers importing it as a new tournament", () => {
    const block = overwriteConfirmationBlock({ code: "SWT_OVERWRITE_OTHER_TOURNAMENT", params: {} });
    expect(block.workarounds).toEqual(["importSwtAsNewTournament"]);
    expect(block.extra).toEqual({});
  });
});

describe("overwriteRefusalBlock (class ii: refused, nothing written)", () => {
  const ambiguous: OverwriteRefusal = {
    code: "SWT_OVERWRITE_AMBIGUOUS",
    variant: "duplicateIdHere",
    params: {},
    rows: [
      { side: "here", name: "Müller, Jürgen", startingRank: 5 },
      { side: "here", name: "Müller, Jürgen", startingRank: 9 },
    ],
  };
  const empty: OverwriteRefusal = { code: "SWT_OVERWRITE_EMPTY", variant: "empty", params: {} };

  it("the first refusal answers; every refusal rides along", async () => {
    const block = await overwriteRefusalBlock([ambiguous, empty]);
    expect(block.code).toBe("SWT_OVERWRITE_AMBIGUOUS");
    expect(block.error).toEqual({ ns: "apiError", key: "swtOverwriteRefused" });
    const extra = block.extra as { rows: string[]; refusals: { code: string }[] };
    expect(extra.refusals.map((r) => r.code)).toEqual(["SWT_OVERWRITE_AMBIGUOUS", "SWT_OVERWRITE_EMPTY"]);
    // The first refusal's rows at the top level: both rows here, with umlauts kept.
    expect(extra.rows).toHaveLength(2);
    expect(extra.rows[0]).toContain("Müller, Jürgen");
  });

  it("a duplicate here: the way out is fixing the players or importing as new", async () => {
    const block = await overwriteRefusalBlock([ambiguous]);
    expect(block.workarounds).toEqual(["openPlayers", "importSwtAsNewTournament"]);
  });

  it("an empty tournament: the way out is the players page", async () => {
    const block = await overwriteRefusalBlock([empty]);
    expect(block.code).toBe("SWT_OVERWRITE_EMPTY");
    expect(block.workarounds).toEqual(["openPlayers"]);
    expect((block.extra as { rows: string[] }).rows).toEqual([]);
  });

  it("a kind mismatch (team file onto an individual tournament): import as new", async () => {
    const block = await overwriteRefusalBlock([
      { code: "SWT_OVERWRITE_KIND_MISMATCH", variant: "teamFileIndividualHere", params: {} },
    ]);
    expect(block.workarounds).toEqual(["importSwtAsNewTournament"]);
  });
});
