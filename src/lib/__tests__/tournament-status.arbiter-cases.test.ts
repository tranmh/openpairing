/**
 * Arbiter cases of the tournament status: the automatic decision after a
 * round changes (`decideTournamentStatus`, `decideMultiStageStatus`), the
 * completion clock (`completedAtFor`), and `syncTournamentStatus` against
 * an in-memory client for every tournament type. Rules from the doc
 * comments of tournament-status.ts / completion-clock.ts and src/lib/CLAUDE.md
 * ("Tournament status and its completion clock").
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: { marker: "db" } }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => {}),
  systemActor: vi.fn((label: string) => ({ kind: "SYSTEM", label })),
}));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: vi.fn() }));
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentRow: vi.fn(async () => {}) }));

import { logAudit } from "@/lib/audit";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import { completedAtFor } from "@/lib/completion-clock";
import {
  completedAtFor as reExported,
  decideMultiStageStatus,
  decideTournamentStatus,
  syncTournamentStatus,
  type TournamentStatus,
} from "@/lib/tournament-status";

const NOW = new Date("2026-12-15T10:00:00Z");

describe("completedAtFor", () => {
  it.each([
    ["COMPLETED", {}, NOW],
    ["COMPLETED", { imported: false }, NOW],
    ["COMPLETED", { imported: true }, null],
    ["IN_PROGRESS", {}, null],
    ["IN_PROGRESS", { imported: true }, null],
    ["SETUP", {}, null],
  ] as const)("%s %j -> %s", (status, opts, expected) => {
    expect(completedAtFor(status, { ...opts, now: NOW })).toEqual({ completedAt: expected });
  });

  it("without a clock it stamps the current time", () => {
    const before = Date.now();
    const { completedAt } = completedAtFor("COMPLETED");
    expect(completedAt).toBeInstanceOf(Date);
    expect(completedAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(completedAt!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("is the same function through tournament-status", () => {
    expect(reExported).toBe(completedAtFor);
  });
});

describe("decideTournamentStatus", () => {
  it.each([
    // current, total, completed, expected
    ["SETUP", 5, 0, "SETUP"],
    ["IN_PROGRESS", 5, 0, "IN_PROGRESS"],
    ["IN_PROGRESS", 5, 4, "IN_PROGRESS"],
    ["IN_PROGRESS", 5, 5, "COMPLETED"],
    ["IN_PROGRESS", 5, 6, "COMPLETED"],
    ["SETUP", 1, 1, "COMPLETED"],
    ["COMPLETED", 5, 5, "COMPLETED"],
    ["COMPLETED", 5, 4, "IN_PROGRESS"],
    ["COMPLETED", 5, 0, "IN_PROGRESS"],
    ["IN_PROGRESS", 0, 0, "IN_PROGRESS"],
    ["IN_PROGRESS", 0, 3, "IN_PROGRESS"],
    ["COMPLETED", 0, 0, "IN_PROGRESS"],
    ["SETUP", 0, 0, "SETUP"],
  ] as const)("%s, %i planned, %i completed -> %s", (currentStatus, totalRounds, completedRounds, expected) => {
    expect(decideTournamentStatus({ currentStatus, totalRounds, completedRounds })).toBe(expected);
  });
});

describe("decideMultiStageStatus", () => {
  it.each([
    ["IN_PROGRESS", ["COMPLETED", "COMPLETED"], "COMPLETED"],
    ["IN_PROGRESS", ["COMPLETED", "ACTIVE"], "IN_PROGRESS"],
    ["IN_PROGRESS", ["COMPLETED", "PENDING"], "IN_PROGRESS"],
    ["COMPLETED", ["COMPLETED", "ACTIVE"], "IN_PROGRESS"],
    ["COMPLETED", ["COMPLETED", "COMPLETED", "COMPLETED"], "COMPLETED"],
    ["SETUP", ["PENDING", "PENDING"], "SETUP"],
    ["SETUP", [], "SETUP"],
    ["COMPLETED", [], "IN_PROGRESS"],
    ["IN_PROGRESS", ["ACTIVE", "COMPLETED"], "IN_PROGRESS"],
  ] as const)("%s with stages %j -> %s", (currentStatus, stageStatuses, expected) => {
    expect(decideMultiStageStatus({ currentStatus, stageStatuses: [...stageStatuses] })).toBe(expected);
  });
});

// ─────────────────────────────────────────────────────────────────────────
interface FakeState {
  tournament: { type: string; rounds: number; status: TournamentStatus } | null;
  stages: { id: string; status: string; pairingSystem: string }[];
  completedRounds: number;
  openRounds: number;
}

function fakeClient(state: FakeState) {
  const updates: unknown[] = [];
  const stageUpdates: unknown[] = [];
  const client = {
    tournament: {
      findUnique: vi.fn(async () => (state.tournament ? { ...state.tournament } : null)),
      update: vi.fn(async (args: { data: { status: TournamentStatus } }) => {
        updates.push(args.data);
        if (state.tournament) state.tournament.status = args.data.status;
        return state.tournament;
      }),
    },
    stage: {
      findMany: vi.fn(async () => state.stages.map((s) => ({ ...s }))),
      update: vi.fn(async (args: { where: { id: string }; data: { status: string } }) => {
        stageUpdates.push(args);
        const s = state.stages.find((x) => x.id === args.where.id);
        if (s) s.status = args.data.status;
      }),
    },
    round: {
      count: vi.fn(async (args: { where: { status: unknown } }) =>
        args.where.status === "COMPLETED" ? state.completedRounds : state.openRounds,
      ),
    },
  };
  return { client, updates, stageUpdates };
}

beforeEach(() => vi.clearAllMocks());

describe("syncTournamentStatus: score systems (single stage)", () => {
  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "%s: last round completed -> COMPLETED with the clock, audited",
    async (type) => {
      const { client, updates } = fakeClient({
        tournament: { type, rounds: 5, status: "IN_PROGRESS" },
        stages: [{ id: "s0", status: "ACTIVE", pairingSystem: type }],
        completedRounds: 5,
        openRounds: 0,
      });
      expect(await syncTournamentStatus("t1", client as never)).toBe("COMPLETED");
      expect(updates).toHaveLength(1);
      expect(updates[0]).toMatchObject({ status: "COMPLETED" });
      expect((updates[0] as { completedAt: Date }).completedAt).toBeInstanceOf(Date);
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({ type: "TOURNAMENT_STATUS_CHANGED", before: { status: "IN_PROGRESS" }, after: { status: "COMPLETED" } }),
        client,
      );
      // Not the db singleton: the completion hook waits for the commit.
      expect(fireTournamentCompleted).not.toHaveBeenCalled();
    },
  );

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "%s: a round reopened in a finished tournament -> IN_PROGRESS, the clock cleared",
    async (type) => {
      const { client, updates } = fakeClient({
        tournament: { type, rounds: 5, status: "COMPLETED" },
        stages: [{ id: "s0", status: "ACTIVE", pairingSystem: type }],
        completedRounds: 4,
        openRounds: 1,
      });
      expect(await syncTournamentStatus("t1", client as never)).toBe("IN_PROGRESS");
      expect(updates).toEqual([{ status: "IN_PROGRESS", completedAt: null }]);
    },
  );

  it("an import reaching COMPLETED writes no clock", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 3, status: "IN_PROGRESS" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: "SWISS" }],
      completedRounds: 3,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never, { imported: true })).toBe("COMPLETED");
    expect(updates).toEqual([{ status: "COMPLETED", completedAt: null }]);
  });

  it("nothing changed: no write, no audit", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 7, status: "IN_PROGRESS" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: "SWISS" }],
      completedRounds: 3,
      openRounds: 1,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("IN_PROGRESS");
    expect(updates).toEqual([]);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("a tournament still in SETUP with zero rounds planned stays SETUP", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "ROUND_ROBIN", rounds: 0, status: "SETUP" },
      stages: [],
      completedRounds: 0,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("SETUP");
    expect(updates).toEqual([]);
  });

  it("a missing tournament: null, nothing read further", async () => {
    const { client } = fakeClient({ tournament: null, stages: [], completedRounds: 0, openRounds: 0 });
    expect(await syncTournamentStatus("gone", client as never)).toBeNull();
    expect(client.round.count).not.toHaveBeenCalled();
  });
});

describe("syncTournamentStatus: knockout types complete themselves", () => {
  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s in progress with every round completed is left alone", async (type) => {
    const { client, updates } = fakeClient({
      tournament: { type, rounds: 3, status: "IN_PROGRESS" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: type }],
      completedRounds: 3,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBeNull();
    expect(updates).toEqual([]);
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s decided, a round open again: stage ACTIVE, tournament IN_PROGRESS", async (type) => {
    const { client, updates, stageUpdates } = fakeClient({
      tournament: { type, rounds: 3, status: "COMPLETED" },
      stages: [{ id: "s0", status: "COMPLETED", pairingSystem: type }],
      completedRounds: 2,
      openRounds: 1,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("IN_PROGRESS");
    expect(stageUpdates).toEqual([{ where: { id: "s0" }, data: { status: "ACTIVE" } }]);
    expect(updates).toEqual([{ status: "IN_PROGRESS", completedAt: null }]);
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s decided, no open round: stays COMPLETED", async (type) => {
    const { client, updates } = fakeClient({
      tournament: { type, rounds: 3, status: "COMPLETED" },
      stages: [{ id: "s0", status: "COMPLETED", pairingSystem: type }],
      completedRounds: 3,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBeNull();
    expect(updates).toEqual([]);
  });

  it("a knockout without a stage row (older data) is its own bracket", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "KNOCKOUT", rounds: 3, status: "COMPLETED" },
      stages: [],
      completedRounds: 2,
      openRounds: 1,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("IN_PROGRESS");
    expect(updates).toEqual([{ status: "IN_PROGRESS", completedAt: null }]);
  });

  it("a Swiss type whose single stage is a bracket behaves like a knockout (no round-count completion)", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 3, status: "IN_PROGRESS" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: "KNOCKOUT" }],
      completedRounds: 3,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBeNull();
    expect(updates).toEqual([]);
  });
});

describe("syncTournamentStatus: a pipeline goes by its stages", () => {
  it("Swiss -> knockout: the qualifier completed is NOT the end (round counts ignored)", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 5, status: "IN_PROGRESS" },
      stages: [
        { id: "s0", status: "COMPLETED", pairingSystem: "SWISS" },
        { id: "s1", status: "PENDING", pairingSystem: "KNOCKOUT" },
      ],
      completedRounds: 5,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("IN_PROGRESS");
    expect(updates).toEqual([]);
  });

  it("every stage completed -> COMPLETED", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 5, status: "IN_PROGRESS" },
      stages: [
        { id: "s0", status: "COMPLETED", pairingSystem: "SWISS" },
        { id: "s1", status: "COMPLETED", pairingSystem: "KNOCKOUT" },
      ],
      completedRounds: 8,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("COMPLETED");
    expect(updates[0]).toMatchObject({ status: "COMPLETED" });
  });

  it("a finished pipeline whose final bracket has an open round again reopens that stage and the tournament", async () => {
    const { client, updates, stageUpdates } = fakeClient({
      tournament: { type: "SWISS", rounds: 5, status: "COMPLETED" },
      stages: [
        { id: "s0", status: "COMPLETED", pairingSystem: "SWISS" },
        { id: "s1", status: "COMPLETED", pairingSystem: "KNOCKOUT" },
      ],
      completedRounds: 7,
      openRounds: 1,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("IN_PROGRESS");
    expect(stageUpdates).toEqual([{ where: { id: "s1" }, data: { status: "ACTIVE" } }]);
    expect(updates).toEqual([{ status: "IN_PROGRESS", completedAt: null }]);
  });

  it("a finished pipeline ending in a round robin stays COMPLETED when a round is open (the stage is reopened by its own route)", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 5, status: "COMPLETED" },
      stages: [
        { id: "s0", status: "COMPLETED", pairingSystem: "SWISS" },
        { id: "s1", status: "COMPLETED", pairingSystem: "ROUND_ROBIN" },
      ],
      completedRounds: 7,
      openRounds: 1,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("COMPLETED");
    expect(updates).toEqual([]);
  });
});

// Decision D8 (5): finished stays finished. A result corrected in a finished
// round never reopens a tournament; only a round that is open again (reopened,
// a result cleared, a new round paired) or a change of the schedule itself
// (a round deleted, the planned round count, a conversion, an import) does.
describe("decision: a tournament the arbiter finished stays finished", () => {
  it.each([
    // current, planned, completed, open, expected
    ["COMPLETED", 7, 5, 0, "COMPLETED"],
    ["COMPLETED", 7, 0, 0, "COMPLETED"],
    ["COMPLETED", 0, 0, 0, "COMPLETED"],
    ["COMPLETED", 7, 5, 1, "IN_PROGRESS"],
    ["COMPLETED", 7, 4, 2, "IN_PROGRESS"],
    ["COMPLETED", 7, 7, 0, "COMPLETED"],
    ["COMPLETED", 7, 6, 1, "IN_PROGRESS"],
    ["IN_PROGRESS", 7, 5, 0, "IN_PROGRESS"],
    ["IN_PROGRESS", 7, 7, 0, "COMPLETED"],
    ["SETUP", 7, 0, 0, "SETUP"],
  ] as const)("%s, %i planned, %i completed, %i open -> %s", (currentStatus, totalRounds, completedRounds, openRounds, expected) => {
    expect(decideTournamentStatus({ currentStatus, totalRounds, completedRounds, openRounds })).toBe(expected);
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "%s finished by hand after 5 of 7 rounds: a result correction keeps it COMPLETED, no write",
    async (type) => {
      const { client, updates } = fakeClient({
        tournament: { type, rounds: 7, status: "COMPLETED" },
        stages: [{ id: "s0", status: "ACTIVE", pairingSystem: type }],
        completedRounds: 5,
        openRounds: 0,
      });
      expect(await syncTournamentStatus("t1", client as never)).toBe("COMPLETED");
      expect(updates).toEqual([]);
      expect(logAudit).not.toHaveBeenCalled();
    },
  );

  it("finished by hand, a result cleared (its round open again) -> IN_PROGRESS", async () => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 7, status: "COMPLETED" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: "SWISS" }],
      completedRounds: 4,
      openRounds: 1,
    });
    expect(await syncTournamentStatus("t1", client as never)).toBe("IN_PROGRESS");
    expect(updates).toEqual([{ status: "IN_PROGRESS", completedAt: null }]);
  });

  it("the open rounds are the PAIRED / IN_PROGRESS ones (a PENDING placeholder is none)", async () => {
    const { client } = fakeClient({
      tournament: { type: "SWISS", rounds: 7, status: "COMPLETED" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: "SWISS" }],
      completedRounds: 5,
      openRounds: 0,
    });
    await syncTournamentStatus("t1", client as never);
    expect(client.round.count).toHaveBeenCalledWith({ where: { tournamentId: "t1", status: { in: ["PAIRED", "IN_PROGRESS"] } } });
  });

  it.each([
    ["a round deleted / the planned count raised", { scheduleChanged: true }],
    ["an import", { imported: true }],
  ] as const)("%s: fewer complete rounds than planned -> IN_PROGRESS as before", async (_n, options) => {
    const { client, updates } = fakeClient({
      tournament: { type: "SWISS", rounds: 7, status: "COMPLETED" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: "SWISS" }],
      completedRounds: 6,
      openRounds: 0,
    });
    expect(await syncTournamentStatus("t1", client as never, options)).toBe("IN_PROGRESS");
    expect(updates).toEqual([{ status: "IN_PROGRESS", completedAt: null }]);
  });

  it("a tournament not finished reads no open-round count", async () => {
    const { client } = fakeClient({
      tournament: { type: "SWISS", rounds: 7, status: "IN_PROGRESS" },
      stages: [{ id: "s0", status: "ACTIVE", pairingSystem: "SWISS" }],
      completedRounds: 5,
      openRounds: 0,
    });
    await syncTournamentStatus("t1", client as never);
    expect(client.round.count).toHaveBeenCalledTimes(1);
  });
});
