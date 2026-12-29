/**
 * Arbiter cases: the decision a late-entry route makes (validity, FIDE
 * break-glass, notice), the finished-tournament block, the reinstated notice
 * and the context read (stage in effect) — every tournament type.
 */
import { describe, expect, it, vi } from "vitest";
import { decideLateEntry } from "../check";
import {
  EntryClosed,
  assertEntryOpen,
  entryCompletedBlock,
  isEntryClosed,
  isEntryClosedError,
  moveDestCompletedBlock,
} from "../completed";
import { loadLateEntryContext, stageInEffect, type LateEntryContext } from "../context";
import { lateEntrySituation, type RoundState } from "../missed-rounds";
import { loadReinstatedNoticeForMany, loadReinstatedTeamNotice, reinstatedNotice } from "../reinstated";

const R = (roundNumber: number, status: RoundState["status"]): RoundState => ({ roundNumber, status });
const three = [R(1, "COMPLETED"), R(2, "COMPLETED"), R(3, "PAIRED")];

function ctx(over: Partial<LateEntryContext> & { entity?: "player" | "team" } = {}): LateEntryContext {
  const system = over.system ?? "SWISS";
  const rounds = over.rounds ?? three;
  const { entity = "player", ...rest } = over;
  return {
    system,
    situation: lateEntrySituation({ entity, system, rounds }),
    rounds,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 4,
    ...rest,
  };
}

describe("decideLateEntry — corner cases", () => {
  it("FIDE mode: the validity check answers before the FIDE block (bad round + forbidden result → invalid)", () => {
    const d = decideLateEntry({
      ctx: ctx({ fideMode: "ACTIVE" }),
      missedRounds: [{ roundNumber: 3, result: "BYE" }],
      acks: new Set(),
    });
    expect(d).toEqual({ kind: "invalid", violation: { key: "missedRoundNotCompleted", params: { round: 3 } } });
  });

  it("FIDE mode: two forbidden rounds are named together in the block", () => {
    const d = decideLateEntry({
      ctx: ctx({ fideMode: "ACTIVE", pointsForRequestedBye: 0 }),
      missedRounds: [
        { roundNumber: 1, result: "HALF_POINT_BYE" },
        { roundNumber: 2, result: "BYE" },
      ],
      acks: new Set(),
    });
    expect(d).toMatchObject({ kind: "blocked", block: { code: "LATE_ENTRY_FIDE_BYE", params: { rounds: "1, 2" } } });
  });

  it("FIDE mode: acknowledging the block's own code is NOT the break-glass (its ack is FIDE_MODE_LOCKED)", () => {
    const d = decideLateEntry({
      ctx: ctx({ fideMode: "ACTIVE" }),
      missedRounds: [{ roundNumber: 1, result: "BYE" }],
      acks: new Set(["LATE_ENTRY_FIDE_BYE"]),
    });
    expect(d.kind).toBe("blocked");
  });

  it("FIDE mode with only zero-point byes: ok and no revoke", () => {
    const d = decideLateEntry({
      ctx: ctx({ fideMode: "ACTIVE", pointsForRequestedBye: 0 }),
      missedRounds: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
      ],
      acks: new Set(),
    });
    expect(d).toMatchObject({ kind: "ok", fideRevoke: false });
  });

  it("FIDE mode, break-glass acknowledged but nothing forbidden: no revoke (the ack is not consumed)", () => {
    const d = decideLateEntry({
      ctx: ctx({ fideMode: "ACTIVE" }),
      missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
      acks: new Set(["FIDE_MODE_LOCKED"]),
    });
    expect(d).toMatchObject({ kind: "ok", fideRevoke: false });
  });

  it("FIDE mode NONE: a full-point bye passes without any block", () => {
    const d = decideLateEntry({ ctx: ctx(), missedRounds: [{ roundNumber: 1, result: "BYE" }], acks: new Set() });
    expect(d).toMatchObject({ kind: "ok", fideRevoke: false });
  });

  it("Swiss with every round completed: ok without a notice", () => {
    const done = [R(1, "COMPLETED"), R(2, "COMPLETED")];
    const d = decideLateEntry({ ctx: ctx({ rounds: done }), missedRounds: [], acks: new Set() });
    expect(d).toEqual({ kind: "ok", fideRevoke: false, notice: null });
  });

  it("an edit that removes a bye where the player had a game: invalid has-game", () => {
    const d = decideLateEntry({
      ctx: ctx(),
      missedRounds: [{ roundNumber: 2, result: null }],
      gameRounds: new Set([2]),
      acks: new Set(),
    });
    expect(d).toMatchObject({ kind: "invalid", violation: { key: "missedRoundHasGame" } });
  });

  it("Swiss team: a half-point team bye is invalid even in FIDE mode with a ½ requested bye", () => {
    const d = decideLateEntry({
      ctx: ctx({ system: "SWISS_TEAM", entity: "team", fideMode: "ACTIVE" }),
      missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
      acks: new Set(["FIDE_MODE_LOCKED"]),
    });
    expect(d).toMatchObject({ kind: "invalid", violation: { key: "missedRoundHalfByeTeam" } });
  });

  it("Swiss team with round 3 paired: ok with LATE_ENTRY_OPEN_ROUND for the team", () => {
    const d = decideLateEntry({
      ctx: ctx({ system: "SWISS_TEAM", entity: "team" }),
      missedRounds: [{ roundNumber: 1, result: "BYE" }],
      acks: new Set(),
    });
    expect(d).toMatchObject({ kind: "ok", notice: { code: "LATE_ENTRY_OPEN_ROUND", params: { round: 3 } } });
  });

  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)(
    "%s: a late player joins a roster — no notice, no missed rounds accepted",
    (system) => {
      const c = ctx({ system });
      expect(decideLateEntry({ ctx: c, missedRounds: [], acks: new Set() })).toEqual({
        kind: "ok",
        fideRevoke: false,
        notice: null,
      });
      expect(decideLateEntry({ ctx: c, missedRounds: [{ roundNumber: 1, result: "BYE" }], acks: new Set() }).kind).toBe(
        "invalid",
      );
    },
  );

  it.each([
    ["WAM", false, ["createRoundByHand", "convertToSwiss"]],
    ["KNOCKOUT", true, ["placeInByeSlot", "createRoundByHand"]],
    ["KNOCKOUT", false, ["createRoundByHand"]],
  ] as const)("%s (ko round 1 paired: %s) → the not-paired notice with %j", (system, ko, workarounds) => {
    const d = decideLateEntry({ ctx: ctx({ system, koFirstRoundPaired: ko }), missedRounds: [], acks: new Set() });
    expect(d).toMatchObject({ kind: "ok", notice: { code: "LATE_ENTRY_NOT_PAIRED", workarounds } });
  });

  it("KNOCKOUT_TEAM: a late team is not paired; a bye slot when round 1 is still paired", () => {
    const d = decideLateEntry({
      ctx: ctx({ system: "KNOCKOUT_TEAM", entity: "team", koFirstRoundPaired: true }),
      missedRounds: [],
      acks: new Set(),
    });
    expect(d).toMatchObject({ notice: { workarounds: ["placeInByeSlot", "createRoundByHand"] } });
  });

  it("before the start: ok, no notice, nothing to fill in", () => {
    const d = decideLateEntry({ ctx: ctx({ rounds: [] }), missedRounds: [], acks: new Set() });
    expect(d).toEqual({ kind: "ok", fideRevoke: false, notice: null });
  });
});

describe("a finished tournament takes no new entrant (F-A2)", () => {
  it.each([
    ["COMPLETED", true],
    ["IN_PROGRESS", false],
    ["SETUP", false],
    ["REGISTRATION", false],
    ["completed", false],
    ["", false],
  ])("isEntryClosed(%j) → %s", (status, closed) => {
    expect(isEntryClosed(status)).toBe(closed);
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "%s: the way out is 'reopen the tournament, then add again', naming it",
    (type) => {
      const b = entryCompletedBlock({ id: "t1", name: "Open A", type });
      expect(b.code).toBe("ENTRY_TOURNAMENT_COMPLETED");
      expect(b.workarounds).toEqual(["reopenTournamentToAdd"]);
      expect(b.workaroundParams).toEqual({ reopenTournamentToAdd: { tournamentId: "t1", tournament: "Open A" } });
      expect(b.params).toEqual({ tournament: "Open A" });
    },
  );

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s has no Reopen: the way out is a copy, no reopen params", (type) => {
    const b = entryCompletedBlock({ id: "t1", name: "Cup", type });
    expect(b.workarounds).toEqual(["copyTournament"]);
    expect(b.workaroundParams).toBeUndefined();
  });

  it("an unknown type (null) falls back to reopen", () => {
    expect(entryCompletedBlock({ id: "t", name: "X", type: null }).workarounds).toEqual(["reopenTournamentToAdd"]);
  });

  it.each([
    ["KNOCKOUT", "copyTournament"],
    ["KNOCKOUT_TEAM", "copyTournament"],
    ["SWISS", "reopenTournament"],
    ["WAM", "reopenTournament"],
    ["RR_TEAM", "reopenTournament"],
  ] as const)("a move into a finished %s: the way out %s names the TARGET", (type, way) => {
    const b = moveDestCompletedBlock({ id: "tB", name: "Blitz B", type });
    expect(b.code).toBe("MOVE_DEST_COMPLETED");
    expect(b.workarounds).toEqual([way]);
    expect(b.workaroundParams).toEqual({ [way]: { tournamentId: "tB", tournament: "Blitz B" } });
    expect(b.params).toEqual({ target: "Blitz B" });
  });

  it("assertEntryOpen throws EntryClosed with the tournament for a COMPLETED row", () => {
    let err: unknown;
    try {
      assertEntryOpen("t9", { status: "COMPLETED", name: "Senioren", type: "ROUND_ROBIN" });
    } catch (e) {
      err = e;
    }
    expect(isEntryClosedError(err)).toBe(true);
    expect((err as EntryClosed).tournament).toEqual({ id: "t9", name: "Senioren", type: "ROUND_ROBIN" });
  });

  it.each([null, {}, { status: "IN_PROGRESS" }, { status: undefined, name: "x" }])(
    "assertEntryOpen lets %j through (a tournament deleted meanwhile is the route's 404, not this block)",
    (row) => {
      expect(() => assertEntryOpen("t", row as never)).not.toThrow();
    },
  );

  it("a finished row without name / type still throws, with empty name and null type", () => {
    expect(() => assertEntryOpen("t", { status: "COMPLETED" })).toThrow(EntryClosed);
    try {
      assertEntryOpen("t", { status: "COMPLETED" });
    } catch (e) {
      expect((e as EntryClosed).tournament).toEqual({ id: "t", name: "", type: null });
    }
  });

  it("isEntryClosedError is false for an ordinary Error with the same message", () => {
    expect(isEntryClosedError(new Error("Tournament t is completed: no new participant"))).toBe(false);
  });
});

describe("reinstatedNotice — corner cases", () => {
  it("names the lowest open round when two are open (round 2 reopened under round 3)", () => {
    const s = lateEntrySituation({ entity: "player", system: "SWISS", rounds: [R(1, "COMPLETED"), R(2, "PAIRED"), R(3, "IN_PROGRESS")] });
    expect(reinstatedNotice(s, false)?.params).toEqual({ round: 2 });
  });

  it.each(["ROUND_ROBIN", "WAM", "KNOCKOUT"] as const)("%s keeps a withdrawn player's rows: no notice", (system) => {
    const s = lateEntrySituation({ entity: "player", system, rounds: [R(1, "PAIRED")] });
    expect(reinstatedNotice(s, false)).toBeNull();
  });
});

function reinstateClient(type: string, rounds: { roundNumber: number; status: string }[], pairingRows: unknown[] = [], teamCount = 0) {
  return {
    tournament: {
      findUnique: vi.fn(async () => ({ type, fideMode: "NONE", pointsForBye: 1, pointsForRequestedBye: 0.5, boardCount: 4 })),
    },
    stage: { findMany: vi.fn(async () => []) },
    round: { findMany: vi.fn(async () => rounds.map((r) => ({ ...r, stageId: null }))) },
    pairing: { findMany: vi.fn(async () => pairingRows), count: vi.fn(async () => pairingRows.length) },
    teamPairing: { count: vi.fn(async () => teamCount) },
  };
}

describe("loadReinstatedNoticeForMany — 'activate all' after a round is paired", () => {
  const open = [
    { roundNumber: 1, status: "COMPLETED" },
    { roundNumber: 2, status: "PAIRED" },
  ];

  it("names only the players the paired round left out, in the request order, with the count", async () => {
    const c = reinstateClient("SWISS", open, [{ whitePlayerId: "p2", blackPlayerId: "x" }]);
    const out = await loadReinstatedNoticeForMany(
      "t",
      [
        { id: "p3", name: "Çelik" },
        { id: "p2", name: "Bauer" },
        { id: "p1", name: "Ärger" },
      ],
      c as never,
    );
    expect(out.notInRound).toEqual([
      { id: "p3", name: "Çelik" },
      { id: "p1", name: "Ärger" },
    ]);
    expect(out.notice).toEqual({
      code: "REINSTATED_OPEN_ROUND_SEVERAL",
      params: { round: 2, names: "Çelik, Ärger", count: 2 },
      workarounds: ["openPairings"],
    });
  });

  it("a player seated as black counts as seated", async () => {
    const c = reinstateClient("SWISS", open, [{ whitePlayerId: "x", blackPlayerId: "p1" }]);
    expect(await loadReinstatedNoticeForMany("t", [{ id: "p1", name: "A" }], c as never)).toEqual({ notice: null, notInRound: [] });
  });

  it("a player with a bye row (black null) in the open round counts as seated", async () => {
    const c = reinstateClient("SWISS", open, [{ whitePlayerId: "p1", blackPlayerId: null }]);
    expect((await loadReinstatedNoticeForMany("t", [{ id: "p1", name: "A" }], c as never)).notice).toBeNull();
  });

  it("nobody reinstated: no reads at all", async () => {
    const c = reinstateClient("SWISS", open);
    expect(await loadReinstatedNoticeForMany("t", [], c as never)).toEqual({ notice: null, notInRound: [] });
    expect(c.tournament.findUnique).not.toHaveBeenCalled();
  });

  it.each(["ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM"])("%s: nothing to say, the pairings are not read", async (type) => {
    const c = reinstateClient(type, open);
    expect(await loadReinstatedNoticeForMany("t", [{ id: "p", name: "P" }], c as never)).toEqual({ notice: null, notInRound: [] });
    expect(c.pairing.findMany).not.toHaveBeenCalled();
  });
});

describe("loadReinstatedTeamNotice — the team twin", () => {
  const open = [
    { roundNumber: 1, status: "COMPLETED" },
    { roundNumber: 2, status: "IN_PROGRESS" },
  ];

  it("Swiss team paired without the team: the notice for the open round", async () => {
    const c = reinstateClient("SWISS_TEAM", open, [], 0);
    expect(await loadReinstatedTeamNotice("t", "team1", c as never)).toEqual({
      code: "REINSTATED_OPEN_ROUND",
      params: { round: 2 },
      workarounds: ["openPairings"],
    });
  });

  it("the team has a match (or its bye) in the open round: nothing", async () => {
    const c = reinstateClient("SWISS_TEAM", open, [], 1);
    expect(await loadReinstatedTeamNotice("t", "team1", c as never)).toBeNull();
  });

  it.each(["RR_TEAM", "KNOCKOUT_TEAM"])("%s keeps the team's matches: nothing, no count", async (type) => {
    const c = reinstateClient(type, open);
    expect(await loadReinstatedTeamNotice("t", "team1", c as never)).toBeNull();
    expect(c.teamPairing.count).not.toHaveBeenCalled();
  });

  it("Swiss team with every round completed: nothing", async () => {
    const c = reinstateClient("SWISS_TEAM", [{ roundNumber: 1, status: "COMPLETED" }]);
    expect(await loadReinstatedTeamNotice("t", "team1", c as never)).toBeNull();
  });
});

describe("stageInEffect — the stage a late entrant joins", () => {
  const s = (index: number, status: "PENDING" | "ACTIVE" | "COMPLETED") => ({ id: `s${index}`, index, status });

  it("two ACTIVE stages (a half-applied transition): the lower index, never a throw", () => {
    expect(stageInEffect([s(2, "ACTIVE"), s(1, "ACTIVE"), s(0, "COMPLETED")])?.id).toBe("s1");
  });

  it("unordered input with every stage completed: the highest index", () => {
    expect(stageInEffect([s(2, "COMPLETED"), s(0, "COMPLETED"), s(1, "COMPLETED")])?.id).toBe("s2");
  });

  it("an ACTIVE stage wins over a lower PENDING one", () => {
    expect(stageInEffect([s(0, "PENDING"), s(1, "ACTIVE")])?.id).toBe("s1");
  });

  it("the single stage is it, even PENDING", () => {
    expect(stageInEffect([s(0, "PENDING")])?.id).toBe("s0");
  });
});

describe("loadLateEntryContext — corner cases", () => {
  function client(opts: { type: string; stages: unknown[]; rounds: unknown[]; tournament?: Record<string, unknown> }) {
    return {
      tournament: {
        findUnique: vi.fn(async () => ({
          type: opts.type,
          fideMode: "ACTIVE",
          pointsForBye: 1,
          pointsForRequestedBye: 0.5,
          boardCount: 6,
          status: "IN_PROGRESS",
          name: "Open",
          ...opts.tournament,
        })),
      },
      stage: { findMany: vi.fn(async () => opts.stages) },
      round: { findMany: vi.fn(async () => opts.rounds) },
    };
  }

  it("no stage row (pre-pipeline data): the tournament's type, every round counts", async () => {
    const c = client({
      type: "SWISS_TEAM",
      stages: [],
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: null },
        { roundNumber: 2, status: "PAIRED", stageId: null },
      ],
    });
    const out = await loadLateEntryContext("t", "team", c as never);
    expect(out).toMatchObject({
      system: "SWISS_TEAM",
      situation: { kind: "team-byes", completedRounds: [1], openRound: 2 },
      fideMode: "ACTIVE",
      boardCount: 6,
      status: "IN_PROGRESS",
      name: "Open",
      type: "SWISS_TEAM",
    });
  });

  it("a single stage: rounds count even when their stageId is null (legacy rows)", async () => {
    const c = client({
      type: "SWISS",
      stages: [{ id: "s0", index: 0, status: "ACTIVE", pairingSystem: "SWISS" }],
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: null },
        { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
      ],
    });
    expect((await loadLateEntryContext("t", "player", c as never))?.situation.completedRounds).toEqual([1, 2]);
  });

  it("a Swiss stage after a completed round-robin stage: only the Swiss stage's rounds are offered", async () => {
    const c = client({
      type: "ROUND_ROBIN",
      stages: [
        { id: "s0", index: 0, status: "COMPLETED", pairingSystem: "ROUND_ROBIN" },
        { id: "s1", index: 1, status: "ACTIVE", pairingSystem: "SWISS" },
      ],
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 3, status: "COMPLETED", stageId: "s1" },
        { roundNumber: 4, status: "PAIRED", stageId: "s1" },
      ],
    });
    const out = await loadLateEntryContext("t", "player", c as never);
    expect(out?.system).toBe("SWISS");
    expect(out?.situation).toEqual({ kind: "byes", completedRounds: [3], openRound: 4 });
    expect(out?.rounds.map((r) => r.roundNumber)).toEqual([3, 4]);
  });

  it("knockout: round 1 IN_PROGRESS is no longer 'round 1 still paired'", async () => {
    const c = client({
      type: "KNOCKOUT",
      stages: [{ id: "s0", index: 0, status: "ACTIVE", pairingSystem: "KNOCKOUT" }],
      rounds: [{ roundNumber: 1, status: "IN_PROGRESS", stageId: "s0" }],
    });
    expect((await loadLateEntryContext("t", "player", c as never))?.koFirstRoundPaired).toBe(false);
  });

  it("knockout: round 2 paired after round 1 completed → no bye slot any more", async () => {
    const c = client({
      type: "KNOCKOUT",
      stages: [{ id: "s0", index: 0, status: "ACTIVE", pairingSystem: "KNOCKOUT" }],
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 2, status: "PAIRED", stageId: "s0" },
      ],
    });
    expect((await loadLateEntryContext("t", "player", c as never))?.koFirstRoundPaired).toBe(false);
  });

  it("knockout: round 1 paired plus a PENDING placeholder for round 2 → still round 1 only", async () => {
    const c = client({
      type: "KNOCKOUT",
      stages: [{ id: "s0", index: 0, status: "ACTIVE", pairingSystem: "KNOCKOUT" }],
      rounds: [
        { roundNumber: 1, status: "PAIRED", stageId: "s0" },
        { roundNumber: 2, status: "PENDING", stageId: "s0" },
      ],
    });
    expect((await loadLateEntryContext("t", "player", c as never))?.koFirstRoundPaired).toBe(true);
  });

  it("WAM before round 1: before-start (no notice needed)", async () => {
    const c = client({
      type: "WAM",
      stages: [{ id: "s0", index: 0, status: "PENDING", pairingSystem: "WAM" }],
      rounds: [],
    });
    expect((await loadLateEntryContext("t", "player", c as never))?.situation.kind).toBe("before-start");
  });

  it("a finished tournament reports its status for the F-A2 block", async () => {
    const c = client({
      type: "ROUND_ROBIN",
      stages: [{ id: "s0", index: 0, status: "COMPLETED", pairingSystem: "ROUND_ROBIN" }],
      rounds: [{ roundNumber: 1, status: "COMPLETED", stageId: "s0" }],
      tournament: { status: "COMPLETED" },
    });
    expect((await loadLateEntryContext("t", "player", c as never))?.status).toBe("COMPLETED");
  });
});
