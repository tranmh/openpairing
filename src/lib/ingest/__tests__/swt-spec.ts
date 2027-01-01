/**
 * Test helpers of the SWT overwrite (no real data): a readable tournament
 * spec → crafted `.SWT` bytes (the layout of `src/lib/parsers/swt/decode.ts`,
 * written with `craft.ts`), parsed with `parseSwt`, and an in-memory model of
 * "the tournament as a fresh import of that file stores it" (`createdState`)
 * plus the planner's view of such a state. Shared by the planner tests, the
 * generated sequences and the real-DB tests.
 */
import type { GameResult } from "@/generated/prisma/client";
import { parseSwt } from "@/lib/parsers/swt";
import { craft, craftTeam, type CardSpec, type EntrySpec, type TeamEntrySpec, type TeamSpec } from "@/lib/parsers/swt/__tests__/craft";
import type { CurrentPlayer, CurrentRound, OverwriteCurrent, OverwriteIncoming } from "../overwrite-plan";
import { importedTeamRoundStatus } from "../persist-team";
import { decideTournamentStatus } from "@/lib/tournament-status";
import { stageSystemForTournamentType } from "@/lib/stages/mapping";

export interface SpecPlayer {
  /** Stable key of the person across steps (never written to the file). */
  key: string;
  name: string;
  fideId?: string;
  dsbId?: string;
  zps?: string;
  member?: string;
  /** "1990" (year only) or "DD.MM.YYYY". */
  birth?: string;
  club?: string;
  dwz?: number;
  elo?: number;
  sex?: "M" | "W";
  withdrawn?: boolean;
}

/** From white's / the home player's side: win, loss, draw, open, forfeit win / loss, double forfeit. */
export type SpecResult = "1-0" | "0-1" | "½" | "open" | "+-" | "-+" | "--";

export interface SpecGame {
  w: string;
  b: string;
  r: SpecResult;
}

export interface SpecRound {
  games: SpecGame[];
  byes?: { p: string; kind: "full" | "half" | "zero" }[];
}

export interface IndividualSpec {
  players: SpecPlayer[];
  rounds: SpecRound[];
  planned?: number;
  roundRobin?: boolean;
  title?: string;
}

const CODES: Record<SpecResult, [number, number, boolean]> = {
  "1-0": [3, 1, false],
  "0-1": [1, 3, false],
  "½": [2, 2, false],
  open: [0, 0, false],
  "+-": [3, 1, true],
  "-+": [1, 3, true],
  "--": [1, 1, true],
};

function entryOf(p: SpecPlayer, rounds: number): EntrySpec {
  const sex = p.sex ?? "M";
  return {
    name: p.name,
    ...(p.club ? { club: p.club } : {}),
    ...(p.dwz ? { dwz: String(p.dwz) } : {}),
    ...(p.elo ? { elo: String(p.elo) } : {}),
    ...(p.birth ? { birthYear: p.birth } : {}),
    ...(p.zps ? { zps: p.zps } : {}),
    ...(p.member ? { memberNumber: p.member } : {}),
    ...(p.fideId ? { fideId: p.fideId } : {}),
    ...(p.dsbId ? { dsbId: p.dsbId } : {}),
    attributes: p.withdrawn ? `* X   ${sex}` : sex,
    cards: Array.from({ length: rounds }, () => null),
  };
}

/** An individual Swiss / round-robin file. A bye adds the dummy "spielfrei" as the last entry. */
export function buildIndividual(spec: IndividualSpec): Uint8Array {
  const planned = Math.max(spec.planned ?? spec.rounds.length, spec.rounds.length, 1);
  const entries = spec.players.map((p) => entryOf(p, planned));
  const index = new Map(spec.players.map((p, i) => [p.key, i]));
  const needsDummy = spec.rounds.some((r) => (r.byes ?? []).length > 0);
  const dummy = needsDummy ? entries.length : -1;
  if (needsDummy) entries.push({ name: "spielfrei", attributes: "     f", cards: Array.from({ length: planned }, () => null) });
  spec.rounds.forEach((round, r) => {
    let board = 0;
    for (const g of round.games) {
      board++;
      const [w, b, forfeit] = CODES[g.r];
      const wi = index.get(g.w)!;
      const bi = index.get(g.b)!;
      const card = (colour: number, opponent: number, result: number): CardSpec => ({
        colour: forfeit ? colour + 1 : colour,
        opponent: opponent + 1,
        result,
        board,
        noGame: forfeit,
      });
      entries[wi].cards[r] = card(1, bi, w);
      entries[bi].cards[r] = card(3, wi, b);
    }
    for (const bye of round.byes ?? []) {
      board++;
      const pi = index.get(bye.p)!;
      const res = bye.kind === "full" ? 3 : bye.kind === "half" ? 2 : 1;
      entries[pi].cards[r] = { colour: 1, opponent: dummy + 1, result: res, board, noGame: true };
      entries[dummy].cards[r] = { colour: 3, opponent: pi + 1, result: 4 - res, board, noGame: true };
    }
  });
  return craft(entries, planned, {
    roundsPaired: spec.rounds.length,
    roundsPlayed: spec.rounds.length,
    roundRobin: spec.roundRobin ?? false,
    title: spec.title ?? "Crafted Open",
    startDate: "19.12.2026",
  });
}

// ─── team files

export interface SpecTeam {
  key: string;
  name: string;
  members: SpecPlayer[];
}

export interface SpecBoard {
  /** Home / away player keys; `null`: the team does not staff the board (won by forfeit by the other side). */
  h: string | null;
  a: string | null;
  /** From the home player's side. */
  r: SpecResult;
}

export interface SpecMatch {
  home: string;
  away: string | null;
  boards?: SpecBoard[];
}

export interface TeamSpecFile {
  teams: SpecTeam[];
  boards: number;
  rounds: { matches: SpecMatch[] }[];
  planned?: number;
  roundRobin?: boolean;
}

const TEAM_CODE: Record<number, number> = { 0: 0, 1: 5, 2: 10, 3: 15 };

/** A team file. Home has black on odd boards (the DSB rule of the real sample). */
export function buildTeam(spec: TeamSpecFile): Uint8Array {
  const planned = Math.max(spec.planned ?? spec.rounds.length, spec.rounds.length, 1);
  const entries: TeamEntrySpec[] = [];
  const teams: TeamSpec[] = [];
  const playerIndex = new Map<string, number>();
  const teamIndex = new Map<string, number>();
  spec.teams.forEach((t, ti) => {
    teamIndex.set(t.key, ti);
    teams.push({ name: t.name, cards: Array.from({ length: planned }, () => null) });
    t.members.forEach((p, pi) => {
      playerIndex.set(p.key, entries.length);
      entries.push({ ...entryOf(p, planned), team: ti + 1, position: pi + 1 });
    });
  });
  spec.rounds.forEach((round, r) => {
    let table = 0;
    const seated = new Set<number>();
    for (const m of round.matches) {
      table++;
      const hi = teamIndex.get(m.home)!;
      if (m.away === null) {
        teams[hi].cards[r] = { colour: 1, opponent: 0, table };
        spec.teams[hi].members.forEach((p, i) => {
          const e = playerIndex.get(p.key)!;
          entries[e].cards[r] = { colour: 0, opponent: 0, result: 0, board: table, lineup: i + 1 };
          seated.add(e);
        });
        continue;
      }
      const ai = teamIndex.get(m.away)!;
      teams[hi].cards[r] = { colour: 1, opponent: ai + 1, table };
      teams[ai].cards[r] = { colour: 3, opponent: hi + 1, table };
      (m.boards ?? []).forEach((b, i) => {
        const k = i + 1;
        const homeWhite = k % 2 === 0;
        const [hr, ar, forfeit] = (() => {
          const [w, bl, f] = CODES[b.r];
          return [w, bl, f] as const;
        })();
        if (b.h === null || b.a === null) {
          const key = (b.h ?? b.a)!;
          const e = playerIndex.get(key)!;
          entries[e].cards[r] = { colour: 2, opponent: 0, result: 15, board: table, lineup: k };
          seated.add(e);
          return;
        }
        const he = playerIndex.get(b.h)!;
        const ae = playerIndex.get(b.a)!;
        const colour = (white: boolean) => (white ? (forfeit ? 2 : 1) : forfeit ? 4 : 3);
        entries[he].cards[r] = {
          colour: colour(homeWhite),
          opponent: ae + 1,
          result: TEAM_CODE[hr],
          board: table,
          lineup: k,
          ...(forfeit ? { noGame: true } : {}),
        };
        entries[ae].cards[r] = {
          colour: colour(!homeWhite),
          opponent: he + 1,
          result: TEAM_CODE[ar],
          board: table,
          lineup: k,
          ...(forfeit ? { noGame: true } : {}),
        };
        seated.add(he);
        seated.add(ae);
      });
      // reserves: the other members of both teams get line-up places past the boards
      for (const ti of [hi, ai]) {
        let place = spec.boards;
        for (const p of spec.teams[ti].members) {
          const e = playerIndex.get(p.key)!;
          if (seated.has(e)) continue;
          place++;
          entries[e].cards[r] = { colour: 0, opponent: 0, result: 0, board: table, lineup: place };
        }
      }
    }
  });
  return craftTeam(entries, teams, planned, {
    boards: spec.boards,
    roundsPaired: spec.rounds.length,
    roundsPlayed: spec.rounds.length,
    roundRobin: spec.roundRobin ?? false,
    title: "Crafted Team Cup",
    startDate: "19.12.2026",
  });
}

// ─── parsing and the created state

export function parseIncoming(bytes: Uint8Array): OverwriteIncoming {
  const parsed = parseSwt(bytes);
  if (!parsed.ok) throw new Error(`crafted file refused: ${parsed.error.code} ${parsed.error.message}`);
  return parsed.kind === "team" ? { kind: "team", input: parsed.input } : { kind: "individual", input: parsed.input };
}

const NO_LINKS = { user: false, registration: false, checkIn: false };

/**
 * The tournament as a fresh import of `incoming` stores it (players with the
 * ids `idOf(pairingNumber)`), in the planner's view: the model of the oracle
 * "overwrite(file) equals create(file)".
 */
export function createdState(
  incoming: OverwriteIncoming,
  idOf: (pn: number) => string = (pn) => `p${pn}`,
  teamIdOf: (rank: number) => string = (rank) => `t${rank}`,
): OverwriteCurrent {
  const input = incoming.input;
  const players: CurrentPlayer[] = input.players.map((p) => ({
    id: idOf(p.pairingNumber),
    name: p.name,
    fideId: p.fideId ?? null,
    pkz: p.pkz ?? null,
    nationalId: p.nationalId ?? null,
    birthDate: p.birthDate ?? null,
    club: p.club ?? null,
    ratingNational: p.ratingNational ?? 0,
    ratingInternational: p.ratingInternational ?? 0,
    federation: p.federation ?? null,
    sex: p.sex ?? null,
    startingRank: p.startingRank,
    active: p.active ?? true,
    linked: NO_LINKS,
    ownData: false,
  }));
  let rounds: CurrentRound[];
  let completed: number;
  if (incoming.kind === "individual") {
    rounds = incoming.input.rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: r.status,
      matches: [],
      pairings: r.pairings.map((p) => ({
        board: p.boardNumber,
        white: idOf(p.whitePairingNumber),
        black: p.blackPairingNumber === null ? null : idOf(p.blackPairingNumber),
        result: p.result as GameResult,
      })),
    }));
    completed = rounds.filter((r) => r.status === "COMPLETED").length;
  } else {
    rounds = incoming.input.rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: importedTeamRoundStatus(r),
      pairings: [],
      matches: r.matches.map((m) => ({
        home: teamIdOf(m.homeTeam),
        away: m.awayTeam === null ? null : teamIdOf(m.awayTeam),
        boards: m.boards.map((b) => ({
          board: b.boardNumber,
          white: idOf(b.whitePairingNumber),
          black: b.blackPairingNumber === null ? null : idOf(b.blackPairingNumber),
          result: b.result,
          whiteIsHome: b.whiteIsHome,
        })),
      })),
    }));
    completed = rounds.filter((r) => r.status === "COMPLETED").length;
  }
  const status = decideTournamentStatus({
    currentStatus: input.inferredStatus,
    totalRounds: input.tournament.rounds,
    completedRounds: completed,
  });
  return {
    tournament: {
      type: input.tournament.type,
      status,
      rounds: input.tournament.rounds,
      boardCount: incoming.kind === "team" ? (input.tournament.boardCount ?? null) : null,
      externalSource: "MANUAL_UPLOAD",
      stages: { count: 1, playoff: false, systemMatchesType: true },
    },
    players,
    teams:
      incoming.kind === "team"
        ? incoming.input.teams.map((t) => ({
            id: teamIdOf(t.startingRank),
            name: t.name,
            shortName: null,
            startingRank: t.startingRank,
            memberIds: t.members.map(idOf),
          }))
        : [],
    rounds,
  };
}

/** A plain player spec: `key` doubles as the last name. */
export function sp(key: string, extra: Partial<SpecPlayer> = {}): SpecPlayer {
  return { key, name: `${key},Crafted`, ...extra };
}

// ─── a fake Prisma client for `loadOverwriteCurrent`

/** The schema defaults of the Player columns that are not null by default. */
const PLAYER_COLUMN_DEFAULTS: Record<string, unknown> = {
  preferredLocale: "de",
  profileConsent: "NONE",
  entryFeeStatus: "UNPAID",
  photoConsent: false,
  wamRatingBoost: 0,
};

/**
 * Extra DB values of a player row: any Player column (`staffRemark`, `email`,
 * …) or `_count` of a child relation (`{ forbiddenAs1: 1 }`).
 */
export type PlayerDbExtra = Record<string, unknown> & { _count?: Record<string, number> };

/**
 * A client that answers the reads of `loadOverwriteCurrent` from `state` as
 * the DB would store it, honouring the `select` of the player read: a column
 * the loader does not select is not returned. `extra`: per player id, the DB
 * values beyond the planner's view (defaults otherwise). `calls` records the
 * player read's arguments.
 */
export function fakeOverwriteClient(state: OverwriteCurrent, extra: Record<string, PlayerDbExtra> = {}) {
  const calls: { playerFindMany: unknown[] } = { playerFindMany: [] };
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const playerRow = (p: CurrentPlayer, select: Record<string, unknown>) => {
    const own = extra[p.id] ?? {};
    const base: Record<string, unknown> = {
      ...p,
      birthDate: p.birthDate ? new Date(`${p.birthDate}T00:00:00.000Z`) : null,
      userId: p.linked.user ? `user-${p.id}` : null,
      registration: p.linked.registration ? { id: `reg-${p.id}` } : null,
      checkIn: p.linked.checkIn ? { id: `ci-${p.id}` } : null,
    };
    const row: Record<string, unknown> = {};
    for (const [key, sel] of Object.entries(select)) {
      if (!sel) continue;
      if (key === "_count") {
        const rels = (sel as { select: Record<string, boolean> }).select;
        row._count = Object.fromEntries(Object.keys(rels).map((r) => [r, own._count?.[r] ?? 0]));
      } else if (key in own) row[key] = own[key];
      else if (key in base && key !== "linked") row[key] = base[key];
      else row[key] = PLAYER_COLUMN_DEFAULTS[key] ?? null;
    }
    return row;
  };
  const client = {
    tournament: {
      findUnique: async () => ({
        type: state.tournament.type,
        status: state.tournament.status,
        rounds: state.tournament.rounds,
        boardCount: state.tournament.boardCount,
        pointsForBye: 1,
        rrHostPlayerId: null,
        externalSource: state.tournament.externalSource,
        stages: Array.from({ length: state.tournament.stages.count }, () => ({
          isPlayoff: state.tournament.stages.playoff,
          pairingSystem: state.tournament.stages.systemMatchesType ? stageSystemForTournamentType(state.tournament.type) : "PLACEMENT_BRACKET",
        })),
      }),
    },
    player: {
      findMany: async (args: { select: Record<string, unknown> }) => {
        calls.playerFindMany.push(args);
        return state.players.map((p) => playerRow(byId.get(p.id)!, args.select));
      },
    },
    team: {
      findMany: async () =>
        state.teams.map((t) => ({ ...t, members: t.memberIds.map((playerId) => ({ playerId })) })),
    },
    round: {
      findMany: async () =>
        state.rounds.map((r) => ({
          roundNumber: r.roundNumber,
          status: r.status,
          pairings: r.pairings.map((g) => ({ boardNumber: g.board, whitePlayerId: g.white, blackPlayerId: g.black, result: g.result })),
          teamPairings: r.matches.map((m) => ({
            homeTeamId: m.home,
            awayTeamId: m.away,
            boardPairings: m.boards.map((b) => ({
              boardNumber: b.board,
              whitePlayerId: b.white,
              blackPlayerId: b.black,
              result: b.result,
              whiteIsHome: b.whiteIsHome,
            })),
          })),
        })),
    },
  };
  return { client, calls };
}
