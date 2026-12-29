/**
 * An in-memory stage pipeline for the stage-scoping characterization tests
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5, step 0).
 *
 * `installPipeline(db, fixture)` answers the queries the stage read surfaces
 * make — `stage`, `stageSlot`, `stageGroup`, `round`, `player`, `team`,
 * `tournament` — on a `createDbStub()` from `@/test/server-page`, honouring
 * the `where` filters they use (tournamentId, stageId, status, id,
 * pairingSystem.in) and the orderings (stage index, slot seed, group index,
 * round number). Every other model answers the stub's empty default.
 *
 * `fakeCalculators` stand in for `calculateStandings` /
 * `calculateTeamStandings`: each call is recorded in `recorder.calls` with its
 * arity, `round` and `scope`, plus what the real calculators would fold for
 * that call — the field (`entrantIds`, an EMPTY list read as "no filter",
 * exactly like `src/lib/tiebreak/calculator.ts` and `team-calculator.ts`) and
 * the COMPLETED rounds up to `round` (of `scope.stageId` when set). The rows
 * they answer are that field, so a surface's table can be read back.
 */
import type { Mock } from "vitest";
import type { StandingsScope } from "@/lib/tiebreak/types";

export interface FakeStage {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  isPlayoff?: boolean;
  /** Planned rounds (`Stage.rounds`). */
  rounds?: number;
  transitionRule?: unknown;
  parentStageId?: string | null;
  config?: unknown;
}

export interface FakeRound {
  roundNumber: number;
  status: "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED";
  stageId: string | null;
}

export interface FakeSlot {
  stageId: string;
  seed: number;
  playerId: string | null;
  teamId: string | null;
  groupId?: string | null;
  entryRank?: number | null;
}

export interface FakeGroup {
  id: string;
  stageId: string;
  index: number;
  label: string;
}

export interface FakeEntrant {
  id: string;
  name: string;
  active: boolean;
}

export interface PipelineFixture {
  tournament: Record<string, unknown> & { id: string; type: string };
  stages: FakeStage[];
  rounds: FakeRound[];
  slots: FakeSlot[];
  groups: FakeGroup[];
  players: FakeEntrant[];
  teams: FakeEntrant[];
}

export interface CalculatorCall {
  fn: "calculateStandings" | "calculateTeamStandings";
  /** 2 = `(id, round)`, 3 = `(id, round, scope)`. */
  arity: number;
  round: number | undefined;
  scope: StandingsScope | undefined;
  /** Entrants the real calculator would rank for this call. */
  field: string[];
  /** COMPLETED rounds the real calculator would fold for this call. */
  rounds: number[];
}

export const recorder: { fixture: PipelineFixture | null; calls: CalculatorCall[] } = {
  fixture: null,
  calls: [],
};

function fixture(): PipelineFixture {
  if (!recorder.fixture) throw new Error("installPipeline() was not called");
  return recorder.fixture;
}

/** What the real calculators fold for `(round, scope)` on the current fixture. */
export function evaluateScope(
  kind: "individual" | "team",
  round: number | undefined,
  scope: StandingsScope | undefined,
): { field: string[]; rounds: number[] } {
  const f = fixture();
  const pool = kind === "team" ? f.teams : f.players;
  const ids = scope?.entrantIds && scope.entrantIds.length > 0 ? scope.entrantIds : undefined;
  const field = pool.filter((e) => !ids || ids.includes(e.id)).map((e) => e.id);
  const rounds = f.rounds
    .filter(
      (r) =>
        r.status === "COMPLETED" &&
        (round === undefined || r.roundNumber <= round) &&
        (!scope?.stageId || r.stageId === scope.stageId),
    )
    .map((r) => r.roundNumber)
    .sort((a, b) => a - b);
  return { field, rounds };
}

function individualResult(field: string[]) {
  const byId = new Map(fixture().players.map((p) => [p.id, p]));
  return {
    rows: field.map((id, i) => ({
      rank: i + 1,
      playerId: id,
      name: byId.get(id)?.name ?? id,
      rating: null,
      score: 0,
      tiebreaks: [],
      ...(byId.get(id)?.active === false ? { withdrawn: true } : {}),
    })),
    tiebreakColumns: [],
  };
}

function teamResult(field: string[]) {
  const byId = new Map(fixture().teams.map((t) => [t.id, t]));
  return {
    rows: field.map((id, i) => ({
      rank: i + 1,
      teamId: id,
      name: byId.get(id)?.name ?? id,
      shortName: null,
      averageRating: null,
      matchPoints: 0,
      gamePoints: 0,
      tiebreaks: [],
    })),
    tiebreakColumns: [],
  };
}

function record(
  fn: CalculatorCall["fn"],
  args: unknown[],
): CalculatorCall {
  const round = args[1] as number | undefined;
  const scope = args[2] as StandingsScope | undefined;
  const call: CalculatorCall = {
    fn,
    arity: args.length,
    round,
    scope,
    ...evaluateScope(fn === "calculateTeamStandings" ? "team" : "individual", round, scope),
  };
  recorder.calls.push(call);
  return call;
}

/** Bodies for `vi.mock("@/lib/tiebreak/calculator")` / `team-calculator`. */
export const fakeCalculators = {
  calculateStandings: async (...args: unknown[]) =>
    individualResult(record("calculateStandings", args).field),
  calculateTeamStandings: async (...args: unknown[]) =>
    teamResult(record("calculateTeamStandings", args).field),
};

type Stub = Record<string, Record<string, Mock>>;
type Where = Record<string, unknown> | undefined;

function statusMatches(status: string, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (typeof filter === "string") return status === filter;
  if (filter && typeof filter === "object" && "in" in filter) {
    return (filter as { in: string[] }).in.includes(status);
  }
  return true;
}

function stageRows(where: Where) {
  const f = fixture();
  const systems = (where?.pairingSystem as { in?: string[] } | undefined)?.in;
  return f.stages
    .filter(() => !where?.tournamentId || where.tournamentId === f.tournament.id)
    .filter((s) => !where?.id || s.id === where.id)
    .filter((s) => !systems || systems.includes(s.pairingSystem))
    .filter((s) => statusMatches(s.status, where?.status))
    .sort((a, b) => a.index - b.index)
    .map((s) => {
      const own = f.rounds
        .filter((r) => r.stageId === s.id)
        .sort((a, b) => a.roundNumber - b.roundNumber);
      return {
        tournamentId: f.tournament.id,
        isPlayoff: false,
        rounds: 0,
        transitionRule: null,
        parentStageId: null,
        config: null,
        ...s,
        roundsList: own.map((r) => ({ roundNumber: r.roundNumber, status: r.status })),
        _count: { roundsList: own.length },
      };
    });
}

function roundRows(where: Where, orderBy: unknown) {
  const f = fixture();
  const desc =
    !!orderBy &&
    typeof orderBy === "object" &&
    (orderBy as { roundNumber?: string }).roundNumber === "desc";
  return f.rounds
    .filter((r) => !where || !("stageId" in where) || r.stageId === where.stageId)
    .filter((r) => statusMatches(r.status, where?.status))
    .sort((a, b) => (desc ? b.roundNumber - a.roundNumber : a.roundNumber - b.roundNumber))
    .map((r) => ({
      id: `r${r.roundNumber}`,
      tournamentId: f.tournament.id,
      ...r,
      chess960Sp: null,
      koBracketType: null,
      koRoundIndex: null,
      koTiebreakStage: null,
      // The crosstable loaders include the round's games; the fixtures have none.
      pairings: [],
      teamPairings: [],
    }));
}

function entrantRows(pool: FakeEntrant[], where: Where) {
  return pool
    .filter((e) => where?.active === undefined || e.active === where.active)
    .map((e) => ({ ...e, tournamentId: fixture().tournament.id }));
}

/** Point the stub's stage-related models at `f` (and remember it for the calculators). */
export function installPipeline(db: Stub, f: PipelineFixture): void {
  recorder.fixture = f;
  recorder.calls = [];
  type Args = { where?: Where; orderBy?: unknown } | undefined;

  db.tournament.findUnique.mockImplementation(async (args: Args) =>
    !args?.where?.id || args.where.id === f.tournament.id ? { ...f.tournament } : null,
  );
  db.stage.findMany.mockImplementation(async (args: Args) => stageRows(args?.where));
  db.stage.findFirst.mockImplementation(async (args: Args) => stageRows(args?.where)[0] ?? null);
  db.stage.findUnique.mockImplementation(async (args: Args) => stageRows(args?.where)[0] ?? null);
  db.stage.count.mockImplementation(async (args: Args) => stageRows(args?.where).length);
  db.stageSlot.findMany.mockImplementation(async (args: Args) =>
    f.slots
      .filter((s) => !args?.where?.stageId || s.stageId === args.where.stageId)
      .sort((a, b) => a.seed - b.seed)
      .map((s) => ({ groupId: null, entryRank: null, ...s })),
  );
  db.stageGroup.findMany.mockImplementation(async (args: Args) =>
    f.groups
      .filter((g) => !args?.where?.stageId || g.stageId === args.where.stageId)
      .sort((a, b) => a.index - b.index),
  );
  db.round.findMany.mockImplementation(async (args: Args) => roundRows(args?.where, args?.orderBy));
  db.round.findFirst.mockImplementation(
    async (args: Args) => roundRows(args?.where, args?.orderBy)[0] ?? null,
  );
  db.round.count.mockImplementation(async (args: Args) => roundRows(args?.where, undefined).length);
  db.player.findMany.mockImplementation(async (args: Args) => entrantRows(f.players, args?.where));
  db.team.findMany.mockImplementation(async (args: Args) => entrantRows(f.teams, args?.where));
}

/** Short builders. */
export function stage(over: Partial<FakeStage> & { id: string; index: number }): FakeStage {
  return {
    name: `Stage ${over.index}`,
    pairingSystem: "SWISS",
    status: "PENDING",
    isPlayoff: false,
    rounds: 2,
    ...over,
  };
}

export const PLAYERS: FakeEntrant[] = [
  { id: "p1", name: "Anna", active: true },
  { id: "p2", name: "Bert", active: true },
  { id: "p3", name: "Cleo", active: true },
  // Withdrawn: still in every field the calculators rank (they flag it).
  { id: "p4", name: "Dora", active: false },
];

export const TEAMS: FakeEntrant[] = [
  { id: "t1", name: "Rooks", active: true },
  { id: "t2", name: "Knights", active: true },
  { id: "t3", name: "Bishops", active: false },
];
