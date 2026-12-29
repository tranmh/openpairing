/**
 * A small in-memory tournament behind the recording `db` of the persist
 * characterization (docs/plans/entropy-refactoring-round-2.md, Issue 2,
 * step 0).
 *
 * The recorder (src/app/api/tournaments/[id]/__tests__/helpers/tx-recorder.ts)
 * logs every statement; this module answers them from one tournament's rows,
 * so the real `plan…()` reads and the real `persist…()` writes run end to end
 * without a database or a pairing binary. The rows a transaction creates are
 * added to the world, so the answer the generator reads back after its
 * commit, and the next generation of a multi-step scenario (a knockout
 * bracket played to its end), see them.
 *
 * The `where` matcher knows what the generators ask: equality, `null`,
 * `not`, `in`, `notIn`, `lt` / `lte` / `gt` / `gte`, `OR` / `AND`, and a
 * relation filter on a row it attaches (`round` of a pairing, `teamPairing`
 * of a board). An operator it does not know throws, so a new query never
 * passes silently with a wrong answer.
 *
 * Like Postgres, `round.create` fails a round number the tournament has
 * already (unique `(tournamentId, roundNumber)`, Prisma P2002), and
 * `round.deleteMany` drops the deleted rounds' ExcludedRound rows (cascade).
 *
 * Deliberately answered without evaluation (the characterization does not
 * race anything): the withdrawn-entrant counts of `refuseWithdrawnInNewRound`
 * / `refuseWithdrawnTeamsInNewRounds` (0), the round rows `lockRound` reads
 * (the world's status), the Tournament row lock (the world's type).
 */
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

type Row = Record<string, unknown>;

export interface PairingRow extends Row {
  id: string;
  roundId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  isManual: boolean;
  chess960Sp: number | null;
}

export interface BoardRow extends Row {
  id: string;
  teamPairingId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  chess960Sp: number | null;
}

export interface TeamPairingRow extends Row {
  id: string;
  roundId: string;
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  isManual: boolean;
  matchNumber: number | null;
  boardPairings: BoardRow[];
}

export interface RoundRow extends Row {
  id: string;
  tournamentId: string;
  stageId: string | null;
  roundNumber: number;
  status: string;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings: PairingRow[];
  teamPairings: TeamPairingRow[];
}

export interface World {
  tournament: Row & { id: string; type: string; status: string };
  stages: (Row & { id: string; pairingSystem: string; status: string; rounds: number })[];
  players: (Row & { id: string; active: boolean; startingRank: number })[];
  teams: (Row & { id: string; active: boolean; startingRank: number; members: Row[] })[];
  rounds: RoundRow[];
  excludedRounds: Row[];
  stageSlots: Row[];
  stageGroups: Row[];
  forbiddenPairs: Row[];
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${++seq}`;

export function emptyWorld(tournament: World["tournament"], stage: World["stages"][number]): World {
  seq = 0;
  return {
    tournament,
    stages: [stage],
    players: [],
    teams: [],
    rounds: [],
    excludedRounds: [],
    stageSlots: [],
    stageGroups: [],
    forbiddenPairs: [],
  };
}

/** An existing round of the world (a played round, a PENDING placeholder). */
export function roundRow(fields: Partial<RoundRow> & { id: string; roundNumber: number; status: string }): RoundRow {
  return {
    tournamentId: "t1",
    stageId: "stage-0",
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    chess960Sp: null,
    pairings: [],
    teamPairings: [],
    ...fields,
  };
}

export function pairingRow(roundId: string, fields: Partial<PairingRow> & { boardNumber: number; whitePlayerId: string }): PairingRow {
  return {
    id: nextId("pairing"),
    roundId,
    blackPlayerId: null,
    result: "NOT_PLAYED",
    koBracketSlot: null,
    koMatchNumber: null,
    isManual: false,
    chess960Sp: null,
    ...fields,
  };
}

// ─── where / orderBy ────────────────────────────────────────────────

const OPS = new Set(["not", "in", "notIn", "lt", "lte", "gt", "gte", "equals"]);

function isPlainObject(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function testValue(value: unknown, cond: unknown): boolean {
  if (cond === null) return value === null || value === undefined;
  if (!isPlainObject(cond)) return value === cond;
  const keys = Object.keys(cond).filter((k) => cond[k] !== undefined);
  if (keys.length > 0 && keys.every((k) => OPS.has(k))) {
    return keys.every((op) => {
      const arg = cond[op];
      switch (op) {
        case "equals":
          return testValue(value, arg);
        case "not":
          return !testValue(value, arg);
        case "in":
          return (arg as unknown[]).includes(value);
        case "notIn":
          return !(arg as unknown[]).includes(value);
        case "lt":
          return (value as number) < (arg as number);
        case "lte":
          return (value as number) <= (arg as number);
        case "gt":
          return (value as number) > (arg as number);
        default:
          return (value as number) >= (arg as number);
      }
    });
  }
  // A relation filter: the row must carry the related row.
  if (isPlainObject(value)) return matches(value, cond);
  throw new Error(`world: unsupported filter ${JSON.stringify(cond)} on ${JSON.stringify(value)}`);
}

export function matches(row: Row, where: unknown): boolean {
  if (where === undefined || where === null) return true;
  for (const [key, cond] of Object.entries(where as Row)) {
    if (cond === undefined) continue;
    if (key === "OR") {
      if (!(cond as unknown[]).some((w) => matches(row, w))) return false;
    } else if (key === "AND") {
      if (!(cond as unknown[]).every((w) => matches(row, w))) return false;
    } else if (key === "tournamentId_roundNumber") {
      const c = cond as { tournamentId: string; roundNumber: number };
      if (row.tournamentId !== c.tournamentId || row.roundNumber !== c.roundNumber) return false;
    } else if (!testValue(row[key], cond)) {
      return false;
    }
  }
  return true;
}

function sortRows<T extends Row>(rows: T[], orderBy: unknown): T[] {
  const orders = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []) as Row[];
  const keys = orders.flatMap((o) => Object.entries(o)) as [string, "asc" | "desc"][];
  return [...rows].sort((a, b) => {
    for (const [key, dir] of keys) {
      const av = a[key] as number | string | null;
      const bv = b[key] as number | string | null;
      if (av === bv) continue;
      if (av === null || av === undefined) return dir === "asc" ? -1 : 1;
      if (bv === null || bv === undefined) return dir === "asc" ? 1 : -1;
      return (av < bv ? -1 : 1) * (dir === "asc" ? 1 : -1);
    }
    return 0;
  });
}

function scalars(row: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (!Array.isArray(v)) out[k] = v;
  return out;
}

const clone = <T>(value: T): T => structuredClone(value);

type Args = { where?: unknown; orderBy?: unknown; data?: unknown; select?: unknown; include?: unknown };

/** Rows of a list after `where` and `orderBy` (`findMany` / `findFirst`). */
function query<T extends Row>(rows: T[], args: Args | undefined): T[] {
  return sortRows(rows.filter((r) => matches(r, args?.where)), args?.orderBy);
}

// ─── the handlers ───────────────────────────────────────────────────

function pairingsWithRound(world: World): PairingRow[] {
  return world.rounds.flatMap((r) => r.pairings.map((p) => ({ ...p, round: scalars(r) })));
}

function teamPairingsWithRound(world: World): TeamPairingRow[] {
  return world.rounds.flatMap((r) => r.teamPairings.map((tp) => ({ ...tp, round: scalars(r) })));
}

function boardsWithMatch(world: World): BoardRow[] {
  return world.rounds.flatMap((r) =>
    r.teamPairings.flatMap((tp) => tp.boardPairings.map((b) => ({ ...b, teamPairing: { ...scalars(tp), round: scalars(r) } }))),
  );
}

function roundById(world: World, id: string): RoundRow {
  const round = world.rounds.find((r) => r.id === id);
  if (!round) throw new Error(`world: no round ${id}`);
  return round;
}

function findTeamPairing(world: World, id: string): TeamPairingRow {
  for (const r of world.rounds) {
    const tp = r.teamPairings.find((m) => m.id === id);
    if (tp) return tp;
  }
  throw new Error(`world: no team pairing ${id}`);
}

/** Install the world as the answer of every statement the recorder sees (both clients). */
/** A recorder handler over the first argument of the call (the Prisma args). */
function on(key: string, handler: (args: Args) => unknown): void {
  recorder.on(key, (args?: unknown) => handler((args ?? {}) as Args));
}

export function installWorld(world: World): void {
  // Raw statements: the lock / re-read queries of the Tournament step and the
  // placeholder lock.
  recorder.on("$queryRaw", (sql: unknown, ...values: unknown[]) => {
    const text = String(sql);
    if (text.startsWith('SELECT "type" FROM "Tournament"')) return [{ type: world.tournament.type }];
    if (text.startsWith('SELECT "status" FROM "Tournament"')) return [{ status: world.tournament.status }];
    if (text.startsWith('SELECT "pairingSystem"')) {
      const stage = world.stages.find((s) => s.id === values[0]);
      return stage ? [{ pairingSystem: stage.pairingSystem, hasRule: stage.transitionRule != null }] : [];
    }
    if (text.startsWith('SELECT "status" FROM "Round"')) {
      const round = world.rounds.find((r) => r.id === values[0]);
      return round ? [{ status: round.status }] : [];
    }
    if (text.startsWith('SELECT "id" FROM "Round"')) {
      return world.rounds.some((r) => r.id === values[0]) ? [{ id: values[0] }] : [];
    }
    throw new Error(`world: unexpected raw query ${text}`);
  });
  recorder.on("$executeRaw", () => world.players.length);

  // Tournament / stage.
  on("tournament.update", (args: Args) => {
    Object.assign(world.tournament, args.data);
    return clone(world.tournament);
  });
  // The status sync (src/lib/tournament-status.ts) of a run-level scenario.
  on("tournament.findUnique", () => clone(world.tournament));
  on("stage.findMany", (args: Args) => clone(query(world.stages, args)));
  on("stage.update", (args: Args) => {
    const stage = world.stages.find((s) => matches(s, args.where));
    if (!stage) throw new Error("world: no stage");
    Object.assign(stage, args.data);
    return clone(stage);
  });

  // Players / teams.
  on("player.findMany", (args: Args) => clone(query(world.players, args)));
  on("player.count", (args: Args) => query(world.players, args).length);
  on("team.findMany", (args: Args) => clone(query(world.teams, args)));
  on("team.count", (args: Args) => query(world.teams, args).length);
  on("forbiddenPair.findMany", () => clone(world.forbiddenPairs));
  on("excludedRound.findMany", (args: Args) => clone(query(world.excludedRounds, args)));

  // Stage roster.
  on("stageSlot.findMany", (args: Args) => clone(query(world.stageSlots, args)));
  on("stageSlot.count", (args: Args) => query(world.stageSlots, args).length);
  on("stageSlot.deleteMany", (args: Args) => {
    const before = world.stageSlots.length;
    world.stageSlots = world.stageSlots.filter((s) => !matches(s, args.where));
    return { count: before - world.stageSlots.length };
  });
  on("stageSlot.createMany", (args: Args) => {
    const rows = args.data as Row[];
    for (const row of rows) {
      world.stageSlots.push({ id: nextId("slot"), playerId: null, teamId: null, groupId: null, entryRank: null, ...row });
    }
    return { count: rows.length };
  });
  on("stageSlot.update", (args: Args) => {
    const slot = world.stageSlots.find((s) => matches(s, args.where));
    if (!slot) throw new Error("world: no stage slot");
    Object.assign(slot, args.data);
    return clone(slot);
  });
  on("stageGroup.findMany", (args: Args) => clone(query(world.stageGroups, args)));

  // Rounds.
  on("round.findMany", (args: Args) => clone(query(world.rounds, args)));
  on("round.findFirst", (args: Args) => clone(query(world.rounds, args)[0] ?? null));
  on("round.findUnique", (args: Args) => clone(world.rounds.find((r) => matches(r, args.where)) ?? null));
  on("round.count", (args: Args) => query(world.rounds, args).length);
  on("round.create", (args: Args) => {
    const data = args.data as Row & { roundNumber: number; tournamentId: string };
    // The unique key (tournamentId, roundNumber): a round of the number that
    // exists already (a leftover PENDING placeholder included) fails the
    // insert as Postgres does.
    if (world.rounds.some((r) => r.tournamentId === data.tournamentId && r.roundNumber === data.roundNumber)) {
      throw Object.assign(new Error("Unique constraint failed on the fields: (`tournamentId`,`roundNumber`)"), {
        code: "P2002",
      });
    }
    const round = roundRow({
      chess960Sp: null,
      wamPhase: null,
      ...(data as Partial<RoundRow>),
      id: `round-${data.roundNumber}`,
      roundNumber: data.roundNumber,
      status: String(data.status),
    });
    world.rounds.push(round);
    return clone(scalars(round));
  });
  on("round.update", (args: Args) => {
    const round = roundById(world, (args.where as { id: string }).id);
    Object.assign(round, args.data);
    return clone(scalars(round));
  });
  on("round.updateMany", (args: Args) => {
    const hit = world.rounds.filter((r) => matches(r, args.where));
    for (const r of hit) Object.assign(r, args.data);
    return { count: hit.length };
  });
  on("round.deleteMany", (args: Args) => {
    const before = world.rounds.length;
    world.rounds = world.rounds.filter((r) => !matches(r, args.where));
    // ON DELETE CASCADE: the ExcludedRound rows of a deleted round go with it
    // (its Pairing / TeamPairing rows live on the round row here).
    const kept = new Set(world.rounds.map((r) => r.id));
    world.excludedRounds = world.excludedRounds.filter((e) => kept.has(String(e.roundId)));
    return { count: before - world.rounds.length };
  });

  // Games.
  on("pairing.createMany", (args: Args) => {
    const rows = args.data as (Partial<PairingRow> & { roundId: string; boardNumber: number; whitePlayerId: string })[];
    for (const row of rows) roundById(world, row.roundId).pairings.push(pairingRow(row.roundId, row));
    return { count: rows.length };
  });
  on("pairing.deleteMany", (args: Args) => {
    let count = 0;
    for (const r of world.rounds) {
      const kept = r.pairings.filter((p) => !matches(p, args.where));
      count += r.pairings.length - kept.length;
      r.pairings = kept;
    }
    return { count };
  });
  on("pairing.findMany", (args: Args) => clone(query(pairingsWithRound(world), args)));
  on("pairing.update", (args: Args) => {
    const id = (args.where as { id: string }).id;
    const pairing = world.rounds.flatMap((r) => r.pairings).find((p) => p.id === id);
    if (!pairing) throw new Error(`world: no pairing ${id}`);
    Object.assign(pairing, args.data);
    return clone(pairing);
  });
  // refuseWithdrawnInNewRound: nobody withdrawn in the new round.
  on("pairing.count", () => 0);

  // Team matches.
  on("teamPairing.createMany", (args: Args) => {
    const rows = args.data as (Partial<TeamPairingRow> & { id: string; roundId: string; homeTeamId: string })[];
    for (const row of rows) {
      roundById(world, row.roundId).teamPairings.push({
        awayTeamId: null,
        homeScore: 0,
        awayScore: 0,
        koBracketSlot: null,
        koMatchNumber: null,
        isManual: false,
        matchNumber: null,
        ...row,
        boardPairings: [],
      });
    }
    return { count: rows.length };
  });
  on("teamPairing.deleteMany", (args: Args) => {
    let count = 0;
    for (const r of world.rounds) {
      const kept = r.teamPairings.filter((tp) => !matches(tp, args.where));
      count += r.teamPairings.length - kept.length;
      r.teamPairings = kept;
    }
    return { count };
  });
  on("teamPairing.findMany", (args: Args) => clone(query(teamPairingsWithRound(world), args)));
  // refuseWithdrawnTeamsInNewRounds: no withdrawn team in the new rounds.
  on("teamPairing.count", () => 0);
  on("boardPairing.createMany", (args: Args) => {
    const rows = args.data as (Partial<BoardRow> & { teamPairingId: string })[];
    for (const row of rows) {
      findTeamPairing(world, row.teamPairingId).boardPairings.push({
        id: nextId("board"),
        blackPlayerId: null,
        result: "NOT_PLAYED",
        chess960Sp: null,
        boardNumber: 0,
        whitePlayerId: "",
        ...row,
      });
    }
    return { count: rows.length };
  });
  on("boardPairing.findMany", (args: Args) => clone(query(boardsWithMatch(world), args)));
  on("boardPairing.update", (args: Args) => {
    const id = (args.where as { id: string }).id;
    const board = world.rounds.flatMap((r) => r.teamPairings.flatMap((tp) => tp.boardPairings)).find((b) => b.id === id);
    if (!board) throw new Error(`world: no board ${id}`);
    Object.assign(board, args.data);
    return clone(board);
  });
}
