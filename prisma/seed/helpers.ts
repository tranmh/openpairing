import type { PrismaClient } from "../../src/generated/prisma/client.js";
import type { TiebreakType, CategoryType } from "../../src/generated/prisma/enums.js";
import type { SeedPlayer } from "./players";
import {
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  resolveByes,
  buildNextRoundSlots,
} from "../../src/lib/knockout/bracket";
import type { KoBracketSlot, KoMatchResult } from "../../src/lib/knockout/types";

// Re-export the enums as string literals since we can't import enums from generated client in seed context
type GameResult =
  | "WHITE_WIN"
  | "BLACK_WIN"
  | "DRAW"
  | "WHITE_WIN_FORFEIT"
  | "BLACK_WIN_FORFEIT"
  | "DOUBLE_FORFEIT"
  | "DRAW_FORFEIT"
  | "BYE"
  | "HALF_POINT_BYE"
  | "ZERO_POINT_BYE"
  | "NOT_PLAYED";

type RoundStatus = "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED";

/**
 * Deterministic result picker. Uses a simple hash to produce weighted results:
 * ~40% WHITE_WIN, ~30% DRAW, ~25% BLACK_WIN, ~3% WHITE_WIN_FORFEIT, ~2% BLACK_WIN_FORFEIT
 */
export function pickResult(seed: number): GameResult {
  const v = ((seed * 2654435761) >>> 0) % 100;
  if (v < 40) return "WHITE_WIN";
  if (v < 70) return "DRAW";
  if (v < 95) return "BLACK_WIN";
  if (v < 98) return "WHITE_WIN_FORFEIT";
  return "BLACK_WIN_FORFEIT";
}

/**
 * Deterministic Scharnagl number (0..959) for seeded Chess960 data. 263 is
 * coprime with 960, so consecutive inputs cycle through all 960 positions.
 * Deliberately NOT the crypto-random drawSp() from src/lib/chess960/draw.ts:
 * seeded SPs must be stable across runs for e2e tests and screenshots.
 */
export function spForSeed(n: number): number {
  return (((n * 263 + 17) % 960) + 960) % 960;
}

/**
 * Stamp deterministic Chess960 starting positions onto already-seeded rounds.
 * Mirrors the semantics of stampChess960Positions (src/lib/chess960/stamp.ts):
 * only rounds that have pairings get an SP, byes (no black player) are
 * skipped, and TOURNAMENT mode is a no-op because the single SP is set
 * inline on the Tournament row at creation.
 */
export async function applyChess960Sps(
  prisma: PrismaClient,
  tournamentId: string
): Promise<void> {
  const tournament = await prisma.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    select: { chess960: true, chess960Mode: true, name: true },
  });
  if (!tournament.chess960 || tournament.chess960Mode === "TOURNAMENT") return;

  // Different tournaments get different SP sequences without randomness.
  // Char-sum instead of name.length: equal-length names would otherwise
  // produce identical sequences.
  let offset = 0;
  for (let i = 0; i < tournament.name.length; i++) {
    offset = (offset * 31 + tournament.name.charCodeAt(i)) % 960;
  }

  const rounds = await prisma.round.findMany({
    where: {
      tournamentId,
      OR: [{ pairings: { some: {} } }, { teamPairings: { some: {} } }],
    },
    orderBy: { roundNumber: "asc" },
    select: { id: true, roundNumber: true },
  });

  if (tournament.chess960Mode === "ROUND") {
    for (const round of rounds) {
      await prisma.round.update({
        where: { id: round.id },
        data: { chess960Sp: spForSeed(offset + round.roundNumber) },
      });
    }
    return;
  }

  // GAME mode: one SP per game / board game, byes excluded.
  let gameIndex = 0;
  for (const round of rounds) {
    const pairings = await prisma.pairing.findMany({
      where: { roundId: round.id, blackPlayerId: { not: null } },
      orderBy: { boardNumber: "asc" },
      select: { id: true },
    });
    for (const pairing of pairings) {
      await prisma.pairing.update({
        where: { id: pairing.id },
        data: { chess960Sp: spForSeed(offset + gameIndex++) },
      });
    }
    const boardPairings = await prisma.boardPairing.findMany({
      where: {
        teamPairing: { roundId: round.id },
        blackPlayerId: { not: null },
      },
      orderBy: { boardNumber: "asc" },
      select: { id: true },
    });
    for (const boardPairing of boardPairings) {
      await prisma.boardPairing.update({
        where: { id: boardPairing.id },
        data: { chess960Sp: spForSeed(offset + gameIndex++) },
      });
    }
  }
}

/**
 * Create players in a tournament from the player pool.
 * Returns created player IDs in order.
 */
export async function createPlayers(
  prisma: PrismaClient,
  tournamentId: string,
  pool: SeedPlayer[],
  startIndex: number,
  count: number,
  options?: {
    groups?: string[]; // group assignments per player (for WAM)
    jokerPoints?: number[]; // joker points per player (for WAM)
    inactiveIndices?: number[]; // indices of players to mark inactive
  }
): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const p = pool[(startIndex + i) % pool.length];
    const isInactive = options?.inactiveIndices?.includes(i) ?? false;
    // Auto-generate email from player name if not provided
    const email =
      p.email ??
      p.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, ".")
        .replace(/[^a-z0-9.]/g, "") +
        "@example.com";

    const player = await prisma.player.create({
      data: {
        tournamentId,
        name: p.name,
        email,
        title: p.title ?? null,
        ratingNational: p.ratingNational,
        ratingInternational: p.ratingInternational,
        federation: p.federation,
        sex: p.sex,
        club: p.club,
        birthDate: new Date(`${p.birthYear}-06-15`),
        fideId: p.fideId ?? null,
        nationalId: p.nationalId ?? null,
        startingRank: i + 1,
        active: !isInactive,
        group: options?.groups?.[i] ?? null,
        pointsAdd: options?.jokerPoints?.[i] ?? null,
      },
    });
    ids.push(player.id);
  }
  return ids;
}

/**
 * Create rounds with Swiss-style pairings for individual tournaments.
 * Uses top-half vs bottom-half for R1, then rotates for subsequent rounds.
 */
export async function createSwissRounds(
  prisma: PrismaClient,
  tournamentId: string,
  playerIds: string[],
  totalRounds: number,
  completedRounds: number,
  options?: {
    currentRoundStatus?: RoundStatus; // status for the round after completed ones
    halfPointBye?: boolean;
  }
): Promise<void> {
  const activePlayers = [...playerIds];

  for (let r = 1; r <= Math.min(totalRounds, completedRounds + 1); r++) {
    let status: RoundStatus;
    if (r <= completedRounds) {
      status = "COMPLETED";
    } else if (r === completedRounds + 1) {
      status = options?.currentRoundStatus ?? "PAIRED";
    } else {
      status = "PENDING";
    }

    const round = await prisma.round.create({
      data: { tournamentId, roundNumber: r, status },
    });

    // Generate pairings: rotate players for each round
    const rotated = rotatePlayers(activePlayers, r - 1);
    const half = Math.floor(rotated.length / 2);
    const hasBye = rotated.length % 2 === 1;

    let board = 1;
    for (let i = 0; i < half; i++) {
      const whiteId = rotated[i];
      const blackId = rotated[rotated.length - 1 - i];
      const isCompleted = r <= completedRounds;
      const result: GameResult = isCompleted
        ? pickResult(r * 100 + board)
        : "NOT_PLAYED";

      await prisma.pairing.create({
        data: {
          roundId: round.id,
          boardNumber: board,
          whitePlayerId: whiteId,
          blackPlayerId: blackId,
          result,
        },
      });
      board++;
    }

    // Bye for odd player
    if (hasBye) {
      const byePlayer = rotated[half];
      const byeResult: GameResult =
        r <= completedRounds
          ? options?.halfPointBye
            ? "HALF_POINT_BYE"
            : "BYE"
          : "NOT_PLAYED";
      await prisma.pairing.create({
        data: {
          roundId: round.id,
          boardNumber: board,
          whitePlayerId: byePlayer,
          blackPlayerId: null,
          result: byeResult,
        },
      });
    }
  }

  // Create remaining PENDING rounds
  for (let r = completedRounds + 2; r <= totalRounds; r++) {
    await prisma.round.create({
      data: { tournamentId, roundNumber: r, status: "PENDING" },
    });
  }
}

/**
 * Create rounds with Round-Robin pairings using Berger tables.
 */
export async function createRoundRobinRounds(
  prisma: PrismaClient,
  tournamentId: string,
  playerIds: string[],
  completedRounds: number,
  options?: {
    currentRoundStatus?: RoundStatus;
  }
): Promise<void> {
  const n = playerIds.length;
  const totalRounds = n % 2 === 0 ? n - 1 : n;
  const schedule = bergerSchedule(n);

  for (let r = 1; r <= totalRounds; r++) {
    let status: RoundStatus;
    if (r <= completedRounds) {
      status = "COMPLETED";
    } else if (r === completedRounds + 1 && completedRounds < totalRounds) {
      status = options?.currentRoundStatus ?? "PAIRED";
    } else {
      status = "PENDING";
    }

    const round = await prisma.round.create({
      data: { tournamentId, roundNumber: r, status },
    });

    const roundPairings = schedule[r - 1];
    let board = 1;
    for (const [home, away] of roundPairings) {
      if (away === -1) {
        // Bye
        const result: GameResult = r <= completedRounds ? "BYE" : "NOT_PLAYED";
        await prisma.pairing.create({
          data: {
            roundId: round.id,
            boardNumber: board,
            whitePlayerId: playerIds[home],
            blackPlayerId: null,
            result,
          },
        });
      } else {
        const result: GameResult =
          r <= completedRounds ? pickResult(r * 100 + board) : "NOT_PLAYED";
        await prisma.pairing.create({
          data: {
            roundId: round.id,
            boardNumber: board,
            whitePlayerId: playerIds[home],
            blackPlayerId: playerIds[away],
            result,
          },
        });
      }
      board++;
    }
  }
}

/**
 * Create team tournament rounds with team pairings and board pairings.
 */
export async function createTeamRounds(
  prisma: PrismaClient,
  tournamentId: string,
  teams: { id: string; memberIds: string[] }[],
  totalRounds: number,
  completedRounds: number,
  boardCount: number,
  options?: {
    currentRoundStatus?: RoundStatus;
  }
): Promise<void> {
  for (let r = 1; r <= Math.min(totalRounds, completedRounds + 1); r++) {
    let status: RoundStatus;
    if (r <= completedRounds) {
      status = "COMPLETED";
    } else if (r === completedRounds + 1) {
      status = options?.currentRoundStatus ?? "PAIRED";
    } else {
      status = "PENDING";
    }

    const round = await prisma.round.create({
      data: { tournamentId, roundNumber: r, status },
    });

    // Rotate teams for matchups
    const rotated = rotatePlayers(
      teams.map((t) => t.id),
      r - 1
    );
    const half = Math.floor(rotated.length / 2);
    const hasBye = rotated.length % 2 === 1;

    for (let i = 0; i < half; i++) {
      const homeTeamId = rotated[i];
      const awayTeamId = rotated[rotated.length - 1 - i];
      const homeTeam = teams.find((t) => t.id === homeTeamId)!;
      const awayTeam = teams.find((t) => t.id === awayTeamId)!;

      let homeScore = 0;
      let awayScore = 0;

      const teamPairing = await prisma.teamPairing.create({
        data: {
          roundId: round.id,
          homeTeamId,
          awayTeamId,
          homeScore: 0,
          awayScore: 0,
          matchNumber: i + 1,
        },
      });

      // Create board pairings
      for (let b = 1; b <= boardCount; b++) {
        const whiteIdx = b - 1;
        const blackIdx = b - 1;
        // Alternate colors: odd boards home=white, even boards home=black
        const homeIsWhite = b % 2 === 1;
        const whitePlayerId = homeIsWhite
          ? homeTeam.memberIds[whiteIdx % homeTeam.memberIds.length]
          : awayTeam.memberIds[blackIdx % awayTeam.memberIds.length];
        const blackPlayerId = homeIsWhite
          ? awayTeam.memberIds[blackIdx % awayTeam.memberIds.length]
          : homeTeam.memberIds[whiteIdx % homeTeam.memberIds.length];

        const result: GameResult =
          r <= completedRounds ? pickResult(r * 1000 + i * 100 + b) : "NOT_PLAYED";

        await prisma.boardPairing.create({
          data: {
            teamPairingId: teamPairing.id,
            boardNumber: b,
            whitePlayerId,
            blackPlayerId,
            result,
            whiteIsHome: homeIsWhite,
          },
        });

        // Accumulate scores
        if (r <= completedRounds) {
          const whiteScore = resultToScore(result);
          if (homeIsWhite) {
            homeScore += whiteScore;
            awayScore += 1 - whiteScore;
          } else {
            awayScore += whiteScore;
            homeScore += 1 - whiteScore;
          }
        }
      }

      // Update team scores
      if (r <= completedRounds) {
        await prisma.teamPairing.update({
          where: { id: teamPairing.id },
          data: { homeScore, awayScore },
        });
      }
    }

    // Team bye
    if (hasBye) {
      const byeTeamId = rotated[half];
      await prisma.teamPairing.create({
        data: {
          roundId: round.id,
          homeTeamId: byeTeamId,
          awayTeamId: null,
          homeScore: r <= completedRounds ? 0 : 0,
          awayScore: 0,
          matchNumber: half + 1,
        },
      });
    }
  }

  // Remaining PENDING rounds
  for (let r = completedRounds + 2; r <= totalRounds; r++) {
    await prisma.round.create({
      data: { tournamentId, roundNumber: r, status: "PENDING" },
    });
  }
}

/**
 * Create WAM group-based round-robin pairings.
 * Each group plays its own RR schedule, merged into tournament rounds.
 */
export async function createWamRounds(
  prisma: PrismaClient,
  tournamentId: string,
  groups: { name: string; playerIds: string[] }[],
  completedRounds: number,
  options?: {
    currentRoundStatus?: RoundStatus;
  }
): Promise<void> {
  // Calculate max rounds across all groups
  const maxRounds = Math.max(
    ...groups.map((g) =>
      g.playerIds.length % 2 === 0
        ? g.playerIds.length - 1
        : g.playerIds.length
    )
  );

  // Generate per-group RR schedules
  const groupSchedules = groups.map((g) => ({
    group: g,
    schedule: bergerSchedule(g.playerIds.length),
    roundCount:
      g.playerIds.length % 2 === 0
        ? g.playerIds.length - 1
        : g.playerIds.length,
  }));

  for (let r = 1; r <= maxRounds; r++) {
    let status: RoundStatus;
    if (r <= completedRounds) {
      status = "COMPLETED";
    } else if (r === completedRounds + 1 && completedRounds < maxRounds) {
      status = options?.currentRoundStatus ?? "PAIRED";
    } else {
      status = "PENDING";
    }

    const round = await prisma.round.create({
      data: { tournamentId, roundNumber: r, status },
    });

    let board = 1;
    for (const { group, schedule, roundCount } of groupSchedules) {
      if (r > roundCount) continue; // This group has fewer rounds

      const roundPairings = schedule[r - 1];
      for (const [home, away] of roundPairings) {
        if (away === -1) {
          const result: GameResult =
            r <= completedRounds ? "BYE" : "NOT_PLAYED";
          await prisma.pairing.create({
            data: {
              roundId: round.id,
              boardNumber: board,
              whitePlayerId: group.playerIds[home],
              blackPlayerId: null,
              result,
            },
          });
        } else {
          const result: GameResult =
            r <= completedRounds ? pickResult(r * 100 + board) : "NOT_PLAYED";
          await prisma.pairing.create({
            data: {
              roundId: round.id,
              boardNumber: board,
              whitePlayerId: group.playerIds[home],
              blackPlayerId: group.playerIds[away],
              result,
            },
          });
        }
        board++;
      }
    }
  }
}

// ─── Utility Functions (exported for testing) ──────────────

/**
 * Rotate array elements for round-based pairing variation.
 * Keeps first element fixed, rotates the rest.
 */
export function rotatePlayers<T>(players: T[], rotations: number): T[] {
  if (players.length <= 1) return [...players];
  const fixed = players[0];
  const rest = players.slice(1);
  const len = rest.length;
  const shift = rotations % len;
  const rotated = [...rest.slice(shift), ...rest.slice(0, shift)];
  return [fixed, ...rotated];
}

/**
 * Generate a Berger round-robin schedule using the circle method.
 * Player 0 is fixed; remaining players rotate each round.
 * Returns array of rounds, each containing [home, away] index pairs.
 * -1 means bye for odd player count.
 */
export function bergerSchedule(playerCount: number): [number, number][][] {
  const n = playerCount % 2 === 0 ? playerCount : playerCount + 1;
  const hasBye = playerCount % 2 === 1;
  const indices = Array.from({ length: n }, (_, i) => i);
  const rounds: [number, number][][] = [];

  for (let r = 0; r < n - 1; r++) {
    // Build current arrangement: fix index 0, rotate the rest
    const current = [indices[0]];
    const rest = indices.slice(1);
    const shift = r % rest.length;
    current.push(...rest.slice(shift), ...rest.slice(0, shift));

    const roundPairings: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const home = current[i];
      const away = current[n - 1 - i];

      if (hasBye && (home >= playerCount || away >= playerCount)) {
        const realPlayer = home >= playerCount ? away : home;
        roundPairings.push([realPlayer, -1]);
      } else {
        // Alternate home/away for the fixed player to balance colors
        if (r % 2 === 1 && i === 0) {
          roundPairings.push([away, home]);
        } else {
          roundPairings.push([home, away]);
        }
      }
    }
    rounds.push(roundPairings);
  }

  return rounds;
}

export function resultToScore(result: GameResult): number {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
    case "BYE":
      return 1;
    case "DRAW":
    case "DRAW_FORFEIT":
    case "HALF_POINT_BYE":
      return 0.5;
    default:
      return 0;
  }
}

/**
 * Create tiebreak configs for a tournament.
 */
export async function createTiebreaks(
  prisma: PrismaClient,
  tournamentId: string,
  types: string[]
): Promise<void> {
  for (let i = 0; i < types.length; i++) {
    await prisma.tiebreakConfig.create({
      data: {
        tournamentId,
        tiebreakType: types[i] as TiebreakType,
        priority: i + 1,
      },
    });
  }
}

/**
 * Create category configs for a tournament.
 */
export async function createCategories(
  prisma: PrismaClient,
  tournamentId: string,
  categories: { type: string; name: string; maxValue: number }[]
): Promise<void> {
  for (let i = 0; i < categories.length; i++) {
    await prisma.categoryConfig.create({
      data: {
        tournamentId,
        type: categories[i].type as CategoryType,
        name: categories[i].name,
        maxValue: categories[i].maxValue,
        priority: i + 1,
      },
    });
  }
}

/**
 * Create prize configs for a tournament.
 */
export async function createPrizes(
  prisma: PrismaClient,
  tournamentId: string,
  prizes: { place: number; amount: number }[]
): Promise<void> {
  for (const p of prizes) {
    await prisma.prizeConfig.create({
      data: { tournamentId, place: p.place, amount: p.amount },
    });
  }
}

/**
 * Create teams with members for team tournaments.
 */
export async function createTeams(
  prisma: PrismaClient,
  tournamentId: string,
  teamDefs: { name: string; shortName: string; playerIds: string[] }[]
): Promise<{ id: string; memberIds: string[] }[]> {
  const result: { id: string; memberIds: string[] }[] = [];

  for (let t = 0; t < teamDefs.length; t++) {
    const def = teamDefs[t];
    const team = await prisma.team.create({
      data: {
        tournamentId,
        name: def.name,
        shortName: def.shortName,
        startingRank: t + 1,
      },
    });

    for (let b = 0; b < def.playerIds.length; b++) {
      await prisma.teamMember.create({
        data: {
          teamId: team.id,
          playerId: def.playerIds[b],
          boardNumber: b + 1,
        },
      });
    }

    result.push({ id: team.id, memberIds: def.playerIds });
  }

  return result;
}

/**
 * Pick a KO result where the higher-seeded player (white in game 1) wins ~60% of the time.
 * Returns per-game results for a multi-game match.
 */
export function pickKoMatchResults(
  seed: number,
  gamesPerMatch: number
): GameResult[] {
  const results: GameResult[] = [];
  for (let g = 0; g < gamesPerMatch; g++) {
    const v = ((seed * 2654435761 + g * 1013904223) >>> 0) % 100;
    if (g % 2 === 0) {
      // White is player A
      results.push(v < 45 ? "WHITE_WIN" : v < 75 ? "DRAW" : "BLACK_WIN");
    } else {
      // Colors reversed: white is player B
      results.push(v < 35 ? "WHITE_WIN" : v < 65 ? "DRAW" : "BLACK_WIN");
    }
  }
  return results;
}

/**
 * Compute aggregate score from per-game results for a KO match.
 */
export function aggregateKoScore(results: GameResult[]): { white: number; black: number } {
  let white = 0;
  let black = 0;
  for (const r of results) {
    if (r === "WHITE_WIN" || r === "WHITE_WIN_FORFEIT") white += 1;
    else if (r === "BLACK_WIN" || r === "BLACK_WIN_FORFEIT") black += 1;
    else if (r === "DRAW" || r === "DRAW_FORFEIT") { white += 0.5; black += 0.5; }
  }
  return { white, black };
}

/**
 * Create rounds for a standalone knockout tournament.
 * Generates bracket, resolves byes, creates pairings per round.
 * For completed rounds, picks results and advances winners.
 */
export async function createKnockoutRounds(
  prisma: PrismaClient,
  tournamentId: string,
  playerIds: string[],
  completedRounds: number,
  options?: {
    gamesPerMatch?: number;
    currentRoundStatus?: RoundStatus;
  }
): Promise<void> {
  const gamesPerMatch = options?.gamesPerMatch ?? 1;

  // Generate initial bracket (playerIds are already sorted by rating/seed)
  let currentSlots: KoBracketSlot[] = generateBracketFromPlayerIds(playerIds);

  // Calculate total rounds needed: log2(nextPow2(players))
  let totalKoRounds = 0;
  const n = playerIds.length;
  let p2 = 1;
  while (p2 < n) { p2 *= 2; totalKoRounds++; }

  let koRoundIndex = 0;

  for (let r = 0; r <= Math.min(totalKoRounds - 1, completedRounds); r++) {
    const isCompleted = r < completedRounds;
    let status: RoundStatus;
    if (isCompleted) {
      status = "COMPLETED";
    } else if (r === completedRounds) {
      status = options?.currentRoundStatus ?? "PAIRED";
    } else {
      status = "PENDING";
    }

    const round = await prisma.round.create({
      data: {
        tournamentId,
        roundNumber: r + 1,
        status,
        koBracketType: "WINNER",
        koRoundIndex,
      },
    });

    // Resolve byes
    const { playableSlots, nextRoundTemplate } = resolveByes(currentSlots);

    // Generate pairings from playable slots
    const koRound = generateKoRoundPairings(playableSlots, gamesPerMatch);

    let boardNumber = 1;
    const matchResultsForAdvance: KoMatchResult[] = [];

    // Group matches by slot
    const matchesBySlot = new Map<number, typeof koRound.matches>();
    for (const m of koRound.matches) {
      const existing = matchesBySlot.get(m.slotNumber) ?? [];
      existing.push(m);
      matchesBySlot.set(m.slotNumber, existing);
    }

    for (const [slotNumber, matches] of matchesBySlot) {
      const gameResults = isCompleted
        ? pickKoMatchResults(r * 100 + slotNumber, gamesPerMatch)
        : Array(gamesPerMatch).fill("NOT_PLAYED" as GameResult);

      // Anchor on game 1 (matchNumber 1) — multi-game KO matches alternate
      // colors, so per-color aggregation is wrong. The first match in
      // matches[] for a slot is matchNumber=1 by construction in
      // generateKoRoundPairings, but sort defensively.
      const sortedMatches = [...matches].sort((a, b) => a.matchNumber - b.matchNumber);
      const playerAId = sortedMatches[0].whitePlayerId;
      const playerBId = sortedMatches[0].blackPlayerId;

      let playerATotal = 0;
      let playerBTotal = 0;

      for (let g = 0; g < sortedMatches.length; g++) {
        const m = sortedMatches[g];
        const result = gameResults[g];

        await prisma.pairing.create({
          data: {
            roundId: round.id,
            boardNumber,
            whitePlayerId: m.whitePlayerId,
            blackPlayerId: m.blackPlayerId,
            result,
            koBracketSlot: slotNumber,
            koMatchNumber: m.matchNumber,
          },
        });
        boardNumber++;

        if (isCompleted) {
          const score = aggregateKoScore([result]);
          const aIsWhite = m.whitePlayerId === playerAId;
          playerATotal += aIsWhite ? score.white : score.black;
          playerBTotal += aIsWhite ? score.black : score.white;
        }
      }

      if (isCompleted && playerBId) {
        matchResultsForAdvance.push({
          slotNumber,
          playerAId,
          playerBId,
          playerAScore: playerATotal,
          playerBScore: playerBTotal,
        });
      }
    }

    // Advance winners for completed rounds. `advancePlayers` returns ties
    // separately, but the seed needs every match to advance *someone* —
    // otherwise the next round's bracket slots end up with undefined
    // playerIds and Prisma rejects the pairing insert. Mirror the
    // tie-handling in `createTeamKnockoutRounds`: on a tied aggregate,
    // advance playerB.
    if (isCompleted && matchResultsForAdvance.length > 0) {
      const winners = matchResultsForAdvance.map((r) =>
        r.playerAScore > r.playerBScore ? r.playerAId : r.playerBId
      );
      currentSlots = buildNextRoundSlots(nextRoundTemplate, winners);
    }

    koRoundIndex++;
  }
}

/**
 * Create rounds for a team knockout tournament.
 */
export async function createTeamKnockoutRounds(
  prisma: PrismaClient,
  tournamentId: string,
  teams: { id: string; memberIds: string[] }[],
  completedRounds: number,
  boardCount: number,
  options?: {
    currentRoundStatus?: RoundStatus;
  }
): Promise<void> {
  // Generate bracket from team IDs
  const teamIds = teams.map((t) => t.id);
  let currentSlots: KoBracketSlot[] = generateBracketFromPlayerIds(teamIds);

  let totalKoRounds = 0;
  let p2 = 1;
  while (p2 < teamIds.length) { p2 *= 2; totalKoRounds++; }

  let koRoundIndex = 0;

  for (let r = 0; r <= Math.min(totalKoRounds - 1, completedRounds); r++) {
    const isCompleted = r < completedRounds;
    let status: RoundStatus;
    if (isCompleted) {
      status = "COMPLETED";
    } else if (r === completedRounds) {
      status = options?.currentRoundStatus ?? "PAIRED";
    } else {
      status = "PENDING";
    }

    const round = await prisma.round.create({
      data: {
        tournamentId,
        roundNumber: r + 1,
        status,
        koBracketType: "WINNER",
        koRoundIndex,
      },
    });

    const { playableSlots, nextRoundTemplate } = resolveByes(currentSlots);
    const matchResults: { slotNumber: number; homeTeamId: string; awayTeamId: string; homeScore: number; awayScore: number }[] = [];

    // Create team pairings for each bracket match (pairs of slots)
    for (let i = 0; i < playableSlots.length; i += 2) {
      const homeSlot = playableSlots[i];
      const awaySlot = playableSlots[i + 1];
      if (!homeSlot?.playerId || !awaySlot?.playerId) continue;

      const homeTeam = teams.find((t) => t.id === homeSlot.playerId)!;
      const awayTeam = teams.find((t) => t.id === awaySlot.playerId)!;
      const slotNumber = Math.floor(i / 2) + 1;

      let homeScore = 0;
      let awayScore = 0;

      const teamPairing = await prisma.teamPairing.create({
        data: {
          roundId: round.id,
          homeTeamId: homeTeam.id,
          awayTeamId: awayTeam.id,
          homeScore: 0,
          awayScore: 0,
          koBracketSlot: slotNumber,
          koMatchNumber: 1,
          matchNumber: slotNumber,
        },
      });

      for (let b = 1; b <= boardCount; b++) {
        const homeIsWhite = b % 2 === 1;
        const whitePlayerId = homeIsWhite
          ? homeTeam.memberIds[(b - 1) % homeTeam.memberIds.length]
          : awayTeam.memberIds[(b - 1) % awayTeam.memberIds.length];
        const blackPlayerId = homeIsWhite
          ? awayTeam.memberIds[(b - 1) % awayTeam.memberIds.length]
          : homeTeam.memberIds[(b - 1) % homeTeam.memberIds.length];

        const result: GameResult = isCompleted
          ? pickResult(r * 1000 + slotNumber * 100 + b)
          : "NOT_PLAYED";

        await prisma.boardPairing.create({
          data: {
            teamPairingId: teamPairing.id,
            boardNumber: b,
            whitePlayerId,
            blackPlayerId,
            result,
            whiteIsHome: homeIsWhite,
          },
        });

        if (isCompleted) {
          const ws = resultToScore(result);
          if (homeIsWhite) {
            homeScore += ws;
            awayScore += 1 - ws;
          } else {
            awayScore += ws;
            homeScore += 1 - ws;
          }
        }
      }

      if (isCompleted) {
        await prisma.teamPairing.update({
          where: { id: teamPairing.id },
          data: { homeScore, awayScore },
        });
        matchResults.push({
          slotNumber,
          homeTeamId: homeTeam.id,
          awayTeamId: awayTeam.id,
          homeScore,
          awayScore,
        });
      }
    }

    // Advance winners
    if (isCompleted && matchResults.length > 0) {
      const winners: string[] = [];
      for (const mr of matchResults) {
        // Tie → away team wins (consistent with advanceTeams in team-knockout.ts)
        winners.push(
          mr.homeScore > mr.awayScore ? mr.homeTeamId : mr.awayTeamId
        );
      }
      currentSlots = buildNextRoundSlots(nextRoundTemplate, winners);
    }

    koRoundIndex++;
  }
}

/**
 * Create CheckIn records for a subset of players.
 */
export async function createCheckIns(
  prisma: PrismaClient,
  tournamentId: string,
  playerIds: string[],
  options?: {
    checkInRatio?: number; // fraction of players to check in (default 0.7)
  }
): Promise<void> {
  const ratio = options?.checkInRatio ?? 0.7;
  const count = Math.round(playerIds.length * ratio);
  const methods = ["MAGIC_LINK", "QR_SCAN"];

  for (let i = 0; i < count; i++) {
    await prisma.checkIn.create({
      data: {
        tournamentId,
        playerId: playerIds[i],
        method: methods[i % methods.length],
        checkedAt: new Date(Date.now() - (count - i) * 60_000 * 5), // staggered 5min apart
      },
    });
  }
}

/**
 * Create ResultSubmission records for pairings in a round.
 * Simulates players submitting results with varied statuses.
 */
export async function createResultSubmissions(
  prisma: PrismaClient,
  roundId: string,
): Promise<void> {
  const pairings = await prisma.pairing.findMany({
    where: { roundId, blackPlayerId: { not: null } },
    include: {
      whitePlayer: { select: { id: true, email: true } },
      blackPlayer: { select: { id: true, email: true } },
    },
  });

  const statuses: Array<"PENDING" | "CONFIRMED" | "DISPUTED" | "APPROVED"> = [
    "CONFIRMED",
    "PENDING",
    "DISPUTED",
    "APPROVED",
    "CONFIRMED",
    "PENDING",
  ];

  for (let i = 0; i < pairings.length; i++) {
    const p = pairings[i];
    const status = statuses[i % statuses.length];
    const submitter = i % 2 === 0 ? p.whitePlayer : p.blackPlayer;

    if (!submitter) continue;

    await prisma.resultSubmission.create({
      data: {
        pairingId: p.id,
        claimedResult: p.result,
        status,
        submittedByEmail: submitter.email ?? `player${i}@example.com`,
        submittedForPlayerId: submitter.id,
      },
    });

    // For CONFIRMED status, add the opponent's confirmation too
    if (status === "CONFIRMED") {
      const opponent = i % 2 === 0 ? p.blackPlayer : p.whitePlayer;
      if (opponent) {
        await prisma.resultSubmission.create({
          data: {
            pairingId: p.id,
            claimedResult: p.result,
            status: "CONFIRMED",
            submittedByEmail: opponent.email ?? `player${i + 100}@example.com`,
            submittedForPlayerId: opponent.id,
          },
        });
      }
    }

    // For DISPUTED, add opponent's different claim
    if (status === "DISPUTED") {
      const opponent = i % 2 === 0 ? p.blackPlayer : p.whitePlayer;
      if (opponent) {
        // Opponent claims a different result
        const isWhiteWin = p.result === "WHITE_WIN" || p.result === "WHITE_WIN_FORFEIT";
        const isBlackWin = p.result === "BLACK_WIN" || p.result === "BLACK_WIN_FORFEIT";
        const oppositeResult: GameResult = isWhiteWin ? "BLACK_WIN" : isBlackWin ? "WHITE_WIN" : "WHITE_WIN";
        await prisma.resultSubmission.create({
          data: {
            pairingId: p.id,
            claimedResult: oppositeResult,
            status: "DISPUTED",
            submittedByEmail: opponent.email ?? `player${i + 100}@example.com`,
            submittedForPlayerId: opponent.id,
          },
        });
      }
    }
  }
}

/**
 * Add a collaborator to a tournament.
 */
export async function createCollaborator(
  prisma: PrismaClient,
  tournamentId: string,
  userId: string,
  permission: "FULL" | "OPERATIONS"
): Promise<void> {
  await prisma.tournamentCollaborator.create({
    data: { tournamentId, userId, permission },
  });
}
