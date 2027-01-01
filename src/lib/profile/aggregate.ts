import { WHOLE_STATUS_SELECT, wholeStatus } from "@/lib/main-tournament/where";
import { db } from "@/lib/db";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isForfeit } from "@/lib/tiebreak/score";
import { Prisma, type GameResult } from "@/generated/prisma/client";
import { derivePlayerProfileKey, parsePlayerProfileKey } from "./key";
import { findMovedOutRows } from "@/lib/event/moved-out";
import { ON_REAL_TOURNAMENT } from "@/lib/test-copy";
import { heldBoardsExclusion, withoutHeldBoards } from "@/lib/league/held-results";
import { loadLineupPlayerVisibility } from "@/lib/league/public-lineup-players";

export interface AggregatedTournament {
  tournamentId: string;
  tournamentName: string;
  tournamentDate: Date | null;
  playerId: string;
  playerName: string;
  totalGames: number;
  wins: number;
  draws: number;
  losses: number;
  ratingOld: number;
  ratingNew: number | null;
  delta: number | null;
  /**
   * A moved-out row (src/lib/event/moved-out.ts): the person moved from this
   * tournament to another one of the same event after the start. The entry
   * stays (it holds the games played here) but does not count as a
   * tournament of its own — see {@link countTournamentEntries}.
   */
  movedOut: boolean;
  /** Where a moved-out row's person went (the row that counts instead). */
  movedTo: { tournamentId: string; tournamentName: string } | null;
  /** The tournament is COMPLETED (per-tournament badges need a finished one). */
  completed: boolean;
  /**
   * The player withdrew: an inactive row that is not a moved-out row, or a
   * member of a withdrawn team (a team withdrawal flips only `Team.active`;
   * its members left the tournament with it — final review, finding 6).
   */
  withdrawn: boolean;
  /**
   * Games the player forfeited: lost by forfeit, a double forfeit, or a
   * forfeit scored as a draw (DRAW_FORFEIT). A forfeit win (the opponent did
   * not show) is not one. Not part of totalGames.
   */
  forfeited: number;
  /** COMPLETED rounds of the tournament (PERFECT_SCORE needs every one played). */
  roundsHeld: number;
  /**
   * Rounds in which the player played at least one game over the board (a
   * bye, an absence, a forfeit either way is not one). Individual Pairing
   * and team BoardPairing games alike.
   */
  roundsPlayed: number;
}

/** The player won this forfeited game (the opponent did not show). */
function isForfeitWin(result: GameResult, isWhite: boolean): boolean {
  return (result === "WHITE_WIN_FORFEIT" && isWhite) || (result === "BLACK_WIN_FORFEIT" && !isWhite);
}

/** A row of a tournament in several stages: which tournament counts, and its state as a whole. */
export interface StageOf {
  mainId: string;
  name: string;
  date: Date | null;
  completed: boolean;
}

/**
 * One entry per tournament: the stages a person came through are one
 * (docs/plans/one-tournament-stages-weights-profile.md). Games add up, the
 * first stage reached gives the player row.
 */
export function foldStages(entries: readonly (AggregatedTournament & { stageOf: StageOf | null })[]): AggregatedTournament[] {
  const byTournament = new Map<string, AggregatedTournament>();
  for (const { stageOf, ...entry } of entries) {
    const id = stageOf?.mainId ?? entry.tournamentId;
    const own: AggregatedTournament = stageOf ? { ...entry, tournamentId: id, tournamentName: stageOf.name, tournamentDate: stageOf.date, completed: stageOf.completed } : entry;
    const before = byTournament.get(id);
    if (!before || !stageOf) {
      // Two rows of one person in one tournament stay two entries, as ever.
      byTournament.set(before ? `${id}/${entry.playerId}` : id, own);
      continue;
    }
    const first = entry.tournamentId === id ? own : before;
    byTournament.set(id, {
      ...first,
      totalGames: before.totalGames + own.totalGames,
      wins: before.wins + own.wins,
      draws: before.draws + own.draws,
      losses: before.losses + own.losses,
      withdrawn: before.withdrawn || own.withdrawn,
      forfeited: before.forfeited + own.forfeited,
      roundsHeld: before.roundsHeld + own.roundsHeld,
      roundsPlayed: before.roundsPlayed + own.roundsPlayed,
    });
  }
  return [...byTournament.values()];
}

/** A player row's tournament in its stages; null: a tournament of its own. */
export function stageOf(t: { id: string; name: string; dateFrom: Date | null; status: string; stageLinks?: readonly { target: { status: string } }[]; followUpOf?: { main: { id: string; name: string; dateFrom: Date | null; status: string; stageLinks: readonly { target: { status: string } }[] } } | null }): StageOf | null {
  const main = t.followUpOf?.main ?? (t.stageLinks?.length ? t : null);
  return main && { mainId: main.id, name: main.name, date: main.dateFrom, completed: wholeStatus({ status: main.status, stageLinks: main.stageLinks }) === "COMPLETED" };
}

/** Tournaments a profile played: entries minus moved-out rows (one per event move). */
export function countTournamentEntries(entries: readonly Pick<AggregatedTournament, "movedOut">[]): number {
  return entries.filter((e) => !e.movedOut).length;
}

export interface FindPlayersOptions {
  /**
   * Include rows of test copies (docs/plans/arbiter-flexibility.md, Phase 6).
   * A test copy keeps the players' ids and is filled with random results, so
   * every profile, stats and ranking surface skips it (the default). Only the
   * GDPR erasure and export ask for them: a test copy still holds the
   * person's name and ids.
   */
  includeTestCopies?: boolean;
  /**
   * A public surface (team leagues, Phase 6 review M1): a row of a lineup
   * division appears only once a publicly named board shows the player
   * (`public-lineup-players.ts`) — a captain's lineup writes the row before
   * the other side's is in. Read with the row; a query only when a row is of
   * a lineup division. A draft tournament is on no public page: its rows are
   * left out too, unless `includeUnpublished` (the person's own export).
   */
  publicView?: boolean;
  includeUnpublished?: boolean;
}

/**
 * Returns every Player row whose derived profile key matches the supplied key.
 * Honours per-tournament `profileConsent` and tournament-organizer default.
 * Rows of test copies are skipped unless `includeTestCopies` is set.
 */
export async function findPlayersForProfileKey(
  profileKey: string,
  options: FindPlayersOptions = {},
) {
  // Pull a wide net of players that *could* match, then filter by derived key.
  // This is O(n) on player rows for the matching FIDE/DSB/NAT/email; for v1 we
  // do an in-app filter. A future migration to PlayerProfile + foreign-key links
  // makes this O(1).
  let candidates: Array<{
    id: string;
    name: string;
    fideId: string | null;
    pkz: string | null;
    dwzIndex: number | null;
    nationalId: string | null;
    email: string | null;
    profileConsent: "NONE" | "OPT_IN" | "OPT_OUT";
    tournamentId: string;
    ratingNational: number;
    active: boolean;
    withdrawnAt: Date | null;
    /** The team of a team tournament's member (absent in test doubles of older shape). */
    teamMember?: { team: { active: boolean } } | null;
    birthDate: Date | null;
    userId: string | null;
    tournament: {
      id: string;
      name: string;
      dateFrom: Date | null;
      profileVisibilityDefault: boolean;
      /** Optional: test doubles of older shape omit it (published then). */
      visibility?: "DRAFT" | "PUBLISHED";
      eventId: string | null;
      status: "SETUP" | "IN_PROGRESS" | "COMPLETED";
      /** Several stages (optional: test doubles of older shape omit them). */
      stageLinks?: { target: { status: string } }[];
      followUpOf?: { main: { id: string; name: string; dateFrom: Date | null; status: string; stageLinks: { target: { status: string } }[] } } | null;
      /** COMPLETED rounds (optional: test doubles of older shape omit it). */
      _count?: { roundsList: number };
      /**
       * Team leagues (Phase 6 item 7): the division releases captain results
       * before approval. False: a public view holds back the boards of a
       * match awaiting approval. Optional: test doubles of older shape omit it.
       */
      leagueReleaseResults?: boolean;
      /**
       * Phase 6 review M1: a lineup division's player is public only through
       * a publicly named board (`public-lineup-players.ts`). Optional: test
       * doubles of older shape omit them (no lineup division then).
       */
      type?: string;
      leagueLineups?: boolean;
      leagueReleaseLineups?: boolean;
    };
  }> = [];

  const real = options.includeTestCopies ? {} : ON_REAL_TOURNAMENT;
  const parsedKey = parsePlayerProfileKey(profileKey);
  if (parsedKey?.type === "fide") {
    candidates = await db.player.findMany({
      where: { fideId: parsedKey.fideId, ...real },
      select: candidateSelect,
    });
  } else if (parsedKey?.type === "dsb") {
    // PKZ may contain hyphens ("10-029") — never split("-") a profile key
    // manually; parsePlayerProfileKey owns the format.
    candidates = await db.player.findMany({
      where: { pkz: parsedKey.pkz, dwzIndex: parsedKey.dwzIndex, ...real },
      select: candidateSelect,
    });
  } else if (parsedKey?.type === "nat") {
    candidates = await db.player.findMany({
      where: { nationalId: parsedKey.nationalId, ...real },
      select: candidateSelect,
    });
  } else if (parsedKey?.type === "email") {
    // Email hash: candidates are filtered in a second pass via the hash check
    const all = await db.player.findMany({
      where: { email: { not: null }, ...real },
      select: candidateSelect,
    });
    candidates = all.filter((p) => derivePlayerProfileKey(p) === profileKey);
  }

  // Apply consent filter
  const visible = candidates.filter((p) => {
    if (p.profileConsent === "OPT_IN") return true;
    if (p.profileConsent === "OPT_OUT") return false;
    // NONE — fall back to tournament default
    return p.tournament.profileVisibilityDefault;
  });
  if (!options.publicView) return visible;
  const published = options.includeUnpublished ? visible : visible.filter((p) => p.tournament.visibility !== "DRAFT");
  const lineups = await loadLineupPlayerVisibility(
    [...new Map(published.map((p) => [p.tournament.id, p.tournament])).values()].map((t) => ({ ...t, type: t.type ?? "SWISS" })),
  );
  return published.filter((p) => lineups.isPublic(p.tournamentId, p.id));
}

const candidateSelect = {
  id: true,
  name: true,
  fideId: true,
  pkz: true,
  dwzIndex: true,
  nationalId: true,
  email: true,
  profileConsent: true,
  tournamentId: true,
  ratingNational: true,
  // The moved-out rule (src/lib/event/moved-out.ts).
  active: true,
  withdrawnAt: true,
  // A withdrawn team withdraws its members (badges, the profile export).
  teamMember: { select: { team: { select: { active: true } } } },
  birthDate: true,
  userId: true,
  tournament: {
    select: {
      id: true,
      name: true,
      dateFrom: true,
      profileVisibilityDefault: true,
      visibility: true,
      eventId: true,
      // Per-tournament badges are earned in a finished tournament only.
      status: true,
      ...WHOLE_STATUS_SELECT,
      followUpOf: { select: { main: { select: { id: true, name: true, dateFrom: true, status: true, ...WHOLE_STATUS_SELECT } } } },
      // PERFECT_SCORE: every round of the tournament played and won.
      _count: { select: { roundsList: { where: { status: "COMPLETED" } } } },
      // Held captain results (`heldBoardsExclusion`, `withoutHeldBoards`):
      // read with the row, no query of its own.
      leagueReleaseResults: true,
      // The public player rule of a lineup division (Phase 6 review M1).
      type: true,
      leagueLineups: true,
      leagueReleaseLineups: true,
    },
  },
} as const;

/**
 * The tournaments of `players` whose public view holds back captain results
 * awaiting approval (team leagues, Phase 6 item 7): divisions with
 * `leagueReleaseResults` off. Empty for every non-league tournament.
 */
function holdingBackTournamentIds(players: Awaited<ReturnType<typeof findPlayersForProfileKey>>): string[] {
  return [...new Set(players.filter((p) => p.tournament.leagueReleaseResults === false).map((p) => p.tournament.id))];
}

/** The profile's moved-out rows → the row that counts instead. */
function movedOutOf(players: Awaited<ReturnType<typeof findPlayersForProfileKey>>) {
  return findMovedOutRows(players.map((p) => ({ ...p, eventId: p.tournament.eventId })));
}

/** Tournaments of the rows: a person moved within an event, or in several stages, counts once. */
function countTournaments(players: Awaited<ReturnType<typeof findPlayersForProfileKey>>): number {
  const movedOut = movedOutOf(players);
  const rows = players.filter((p) => !movedOut.has(p.id));
  const stages = rows.flatMap((p) => stageOf(p.tournament)?.mainId ?? []);
  return rows.length - stages.length + new Set(stages).size;
}

/** Headline counts for a profile key, without the per-tournament breakdown. */
export interface PlayerActivitySummary {
  /** Matching (consenting) player rows — one per tournament entry — minus
   *  moved-out rows (a person moved within an event counts once). */
  tournaments: number;
  /** Played games across all entries (forfeits/byes excluded), summed. */
  games: number;
  wins: number;
  /** Name from the most recent matching tournament entry, or null if none. */
  playerName: string | null;
}

/** Game results that count as a "played game" — mirrors the exclusion of
 *  forfeits (isForfeit) and byes/NOT_PLAYED in aggregateTournaments. */
const PLAYED_RESULTS: GameResult[] = ["WHITE_WIN", "BLACK_WIN", "DRAW"];

/**
 * Lightweight sibling of {@link aggregateTournaments}: returns only the
 * headline counts (tournaments / games / wins / a display name) that surfaces
 * like the OG image need, computed with COUNT aggregation instead of pulling
 * every game row into JS. Four count queries and the encounter rows, independent of how many
 * tournaments the player has — versus 2×N row-fetches in aggregateTournaments.
 *
 * The numbers match aggregateTournaments exactly: "games" counts rows whose
 * result is a real played result, and "wins" counts colour-correct wins. A
 * Swiss encounter is one row with several games: those rows (none for most
 * players) are read and counted game by game instead.
 *
 * Public (the OG image, the player comparison): a board of a captain report
 * awaiting approval in a division that does not release results is not
 * counted (team leagues, Phase 6 item 7) — the board counts take a NOT filter
 * then; without such a division the queries are as before.
 */
export async function summarizePlayerActivity(
  profileKey: string,
): Promise<PlayerActivitySummary> {
  const players = await findPlayersForProfileKey(profileKey, { publicView: true });
  if (players.length === 0) {
    return { tournaments: 0, games: 0, wins: 0, playerName: null };
  }

  const ids = players.map((p) => p.id);
  const heldOut = heldBoardsExclusion(holdingBackTournamentIds(players));
  const playedWhere = {
    result: { in: PLAYED_RESULTS },
    OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }],
  };
  const winWhere = {
    OR: [
      { whitePlayerId: { in: ids }, result: "WHITE_WIN" as GameResult },
      { blackPlayerId: { in: ids }, result: "BLACK_WIN" as GameResult },
    ],
  };

  const [pairGames, boardGames, pairWins, boardWins, encounters] = await Promise.all([
    db.pairing.count({ where: playedWhere }),
    db.boardPairing.count({ where: heldOut ? { ...playedWhere, ...heldOut } : playedWhere }),
    db.pairing.count({ where: winWhere }),
    db.boardPairing.count({ where: heldOut ? { ...winWhere, ...heldOut } : winWhere }),
    db.pairing.findMany({
      where: { encounterResults: { not: Prisma.DbNull }, OR: playedWhere.OR },
      select: { result: true, encounterResults: true, whitePlayerId: true, blackPlayerId: true },
    }),
  ]);
  // The counts hold a finished encounter as one game: replace it by its games.
  const own = new Set(ids);
  const encounterGames = encounters.flatMap(expandEncounter);
  const extra = (count: (g: (typeof encounters)[number]) => boolean) =>
    encounterGames.filter(count).length - encounters.filter(count).length;
  const isPlayed = (g: (typeof encounters)[number]) => PLAYED_RESULTS.includes(g.result);
  const isWon = (g: (typeof encounters)[number]) =>
    (g.result === "WHITE_WIN" && own.has(g.whitePlayerId ?? "")) ||
    (g.result === "BLACK_WIN" && own.has(g.blackPlayerId ?? ""));

  // Name from the most recent tournament entry — matches aggregateTournaments'
  // date-desc sort so the OG name is stable with the profile page.
  const mostRecent = players.reduce((best, p) =>
    (p.tournament.dateFrom?.getTime() ?? 0) > (best.tournament.dateFrom?.getTime() ?? 0)
      ? p
      : best,
  );

  return {
    tournaments: countTournaments(players),
    games: pairGames + boardGames + extra(isPlayed),
    wins: pairWins + boardWins + extra(isWon),
    playerName: mostRecent.name,
  };
}

/**
 * Who reads an aggregate (team leagues, Phase 6 item 7). `publicView` (the
 * default): the public profile, its export and comparison — the boards of a
 * captain report awaiting approval in a division that does not release
 * results before approval are left out, as the public tables leave them
 * out. False: the badge writer (src/lib/badges/award.ts, see there).
 */
export interface AggregateOptions {
  publicView?: boolean;
  /** Draft tournaments too (`FindPlayersOptions`): the person's own export. */
  includeUnpublished?: boolean;
}

/**
 * Aggregates results across the matching player rows. Returns one entry per
 * tournament. Includes both individual Pairing and team BoardPairing games.
 * A moved-out row keeps its entry (and its games), marked `movedOut`.
 */
export async function aggregateTournaments(
  profileKey: string,
  options: AggregateOptions = {},
): Promise<AggregatedTournament[]> {
  const players = await findPlayersForProfileKey(profileKey, { publicView: options.publicView !== false, includeUnpublished: options.includeUnpublished });
  if (players.length === 0) return [];

  const movedOut = movedOutOf(players);
  const out: (AggregatedTournament & { stageOf: StageOf | null })[] = [];
  for (const p of players) {
    const [pairings, boardPairings] = await Promise.all([
      db.pairing.findMany({
        where: {
          OR: [{ whitePlayerId: p.id }, { blackPlayerId: p.id }],
        },
        select: { result: true, encounterResults: true, whitePlayerId: true, blackPlayerId: true, roundId: true },
      }),
      db.boardPairing.findMany({
        where: {
          OR: [{ whitePlayerId: p.id }, { blackPlayerId: p.id }],
        },
        select: { result: true, whitePlayerId: true, teamPairing: { select: { roundId: true, reportStatus: true } } },
      }),
    ]);
    // The release flag came with the player row: no query (Phase 6 item 7).
    const shownBoards = withoutHeldBoards(boardPairings, (g) => g.teamPairing?.reportStatus, {
      publicView: options.publicView !== false,
      releaseResults: p.tournament.leagueReleaseResults !== false,
    });
    const games: Array<{ result: GameResult; whitePlayerId: string | null; roundId: string | undefined }> = [
      ...pairings.flatMap(expandEncounter).map((g) => ({ result: g.result, whitePlayerId: g.whitePlayerId, roundId: g.roundId })),
      ...shownBoards.map((g) => ({ result: g.result, whitePlayerId: g.whitePlayerId, roundId: g.teamPairing?.roundId })),
    ];
    const roundsWithGame = new Set<string>();

    let wins = 0;
    let draws = 0;
    let losses = 0;
    let forfeited = 0;
    for (const g of games) {
      if (isForfeit(g.result) && !isForfeitWin(g.result, g.whitePlayerId === p.id)) forfeited++;
      // Invariant: "played games" must match the lifetime-stats loaders'
      // definition (src/lib/dwz/calculator.ts `isRatedGame` and
      // load-profile-data.ts `scoreFromResult`): forfeits (WHITE_WIN_FORFEIT,
      // BLACK_WIN_FORFEIT, DOUBLE_FORFEIT, DRAW_FORFEIT) are not played games, and byes /
      // NOT_PLAYED fall through the result switch below. Otherwise the
      // public-profile headline tiles (Games / Win rate) drift from the
      // per-band lifetime table on the same page.
      if (isForfeit(g.result)) continue;
      const isWhite = g.whitePlayerId === p.id;
      if ((g.result === "WHITE_WIN" || g.result === "BLACK_WIN" || g.result === "DRAW") && g.roundId) {
        roundsWithGame.add(g.roundId);
      }
      if (g.result === "WHITE_WIN") {
        if (isWhite) wins++;
        else losses++;
      } else if (g.result === "BLACK_WIN") {
        if (isWhite) losses++;
        else wins++;
      } else if (g.result === "DRAW") {
        draws++;
      }
    }

    out.push({
      stageOf: stageOf(p.tournament),
      tournamentId: p.tournament.id,
      tournamentName: p.tournament.name,
      tournamentDate: p.tournament.dateFrom,
      playerId: p.id,
      playerName: p.name,
      totalGames: wins + draws + losses,
      wins,
      draws,
      losses,
      ratingOld: p.ratingNational,
      ratingNew: null, // could be derived from DWZ history per tournament
      delta: null,
      movedOut: movedOut.has(p.id),
      movedTo: (() => {
        const keeper = movedOut.get(p.id);
        return keeper ? { tournamentId: keeper.tournament.id, tournamentName: keeper.tournament.name } : null;
      })(),
      completed: p.tournament.status === "COMPLETED",
      withdrawn: (!p.active || p.teamMember?.team.active === false) && !movedOut.has(p.id),
      forfeited,
      roundsHeld: p.tournament._count?.roundsList ?? 0,
      roundsPlayed: roundsWithGame.size,
    });
  }
  return foldStages(out).sort((a, b) => {
    const da = a.tournamentDate?.getTime() ?? 0;
    const db_ = b.tournamentDate?.getTime() ?? 0;
    return db_ - da;
  });
}
