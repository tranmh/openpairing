/**
 * Server-side loader: assembles cross-tournament data for profile rendering.
 *
 * Returns:
 * - `careerInputs`: feed for `buildCareerDwzSeries` (per-tournament DWZ snapshots)
 * - `games`: feed for `winRateByBand`, `colorBalance*`, `topOpponents`
 *
 * Operates on top of `findPlayersForProfileKey` (which already applies the
 * consent filter) and `loadPlayerDwzHistory` (per-tournament DWZ math).
 */

import { db } from "@/lib/db";
import { findPlayersForProfileKey } from "./aggregate";
import { findMovedOutRows } from "@/lib/event/moved-out";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { ON_REAL_TOURNAMENT } from "@/lib/test-copy";
import type { CareerDwzInput } from "./career-dwz";
import type { LifetimeGame } from "./lifetime-stats";
import type { GameResult } from "@/generated/prisma/client";

/**
 * Maps a stored result to a lifetime-game score, or null when the game was
 * not played and must be excluded from lifetime stats.
 *
 * Invariant: "played games" must match the DWZ calculator's `isRatedGame`
 * policy (src/lib/dwz/calculator.ts: forfeits are not rated games) and
 * `aggregateTournaments` (src/lib/profile/aggregate.ts) — otherwise the
 * win-rate-by-band table drifts from the headline Games / Win rate tiles
 * rendered from the same public-profile page.
 */
// Not converter.gameResultToScore: forfeits/NOT_PLAYED give null, black gets 1 for BYE and ½ for HALF_POINT_BYE (src/lib/__tests__/score-equivalence.test.ts).
function scoreFromResult(result: GameResult, isWhite: boolean): 0 | 0.5 | 1 | null {
  switch (result) {
    case "WHITE_WIN":
      return isWhite ? 1 : 0;
    case "BLACK_WIN":
      return isWhite ? 0 : 1;
    case "DRAW":
      return 0.5;
    case "BYE":
      return 1;
    case "HALF_POINT_BYE":
      return 0.5;
    case "ZERO_POINT_BYE":
      return 0;
    // Forfeits are not played games — see invariant above.
    case "WHITE_WIN_FORFEIT":
    case "BLACK_WIN_FORFEIT":
    case "DOUBLE_FORFEIT":
    case "DRAW_FORFEIT":
    case "NOT_PLAYED":
    default:
      return null;
  }
}

export interface ProfileData {
  /** Inputs ready for `buildCareerDwzSeries` */
  careerInputs: CareerDwzInput[];
  /** Inputs ready for `winRateByBand`, `colorBalance*`, `topOpponents` */
  games: LifetimeGame[];
  /** Total tournaments matched (includes those without DWZ data); a person
   *  moved within an event (two rows, src/lib/event/moved-out.ts) counts once. */
  tournamentCount: number;
}

export async function loadProfileData(profileKey: string): Promise<ProfileData> {
  const players = await findPlayersForProfileKey(profileKey, { publicView: true });
  if (players.length === 0) {
    return { careerInputs: [], games: [], tournamentCount: 0 };
  }

  const careerInputs: CareerDwzInput[] = [];
  const games: LifetimeGame[] = [];

  await Promise.all(
    players.map(async (p) => {
      // The public profile: held captain results are left out (team leagues, Phase 6 item 7).
      const history = await loadPlayerDwzHistory(p.tournamentId, p.id, { publicView: true });
      if (!history) return;

      // Find latest DWZ snapshot to construct CareerDwzInput
      const latest = [...history.history]
        .reverse()
        .find((r) => r.snapshot !== null);
      if (latest && latest.snapshot) {
        careerInputs.push({
          tournamentId: p.tournament.id,
          tournamentName: p.tournament.name,
          tournamentDate: p.tournament.dateFrom,
          ratingOld: history.player.ratingOld,
          ratingNew: latest.snapshot.ratingNew,
          delta: latest.snapshot.delta,
        });
      } else {
        careerInputs.push({
          tournamentId: p.tournament.id,
          tournamentName: p.tournament.name,
          tournamentDate: p.tournament.dateFrom,
          ratingOld: history.player.ratingOld,
          ratingNew: null,
          delta: null,
        });
      }

      // Build games array from rawGames
      for (const rg of history.rawGames) {
        const score = scoreFromResult(rg.result, rg.isWhite);
        if (score === null) continue;
        games.push({
          tournamentId: p.tournament.id,
          opponentName: rg.opponentName,
          opponentRating: rg.opponentRating,
          isWhite: rg.isWhite,
          score,
        });
      }
    })
  );

  const movedOut = findMovedOutRows(players.map((p) => ({ ...p, eventId: p.tournament.eventId })));
  return { careerInputs, games, tournamentCount: players.length - movedOut.size };
}

/**
 * Recognize a returning player by email. Returns hint metadata when an
 * existing User OR a previously-registered Player row exists for the email.
 *
 * Used by the registration POST to (a) prefill the form on the client side
 * and (b) flip `Player.profileConsent` to OPT_IN when the player has
 * already opted in via a claimed PlayerProfile.
 */
export interface ReturningPlayerHints {
  isReturning: boolean;
  hasUser: boolean;
  hasClaimedProfile: boolean;
  hintsForForm: {
    name?: string;
    fideId?: string;
    nationalId?: string;
    federation?: string;
    sex?: string;
    club?: string;
  } | null;
}

export async function recognizeReturningPlayer(email: string): Promise<ReturningPlayerHints> {
  const normalizedEmail = email.toLowerCase().trim();

  const [user, lastPlayer] = await Promise.all([
    db.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        claimedPlayerProfiles: {
          where: { consent: "OPT_IN" },
          select: { id: true },
          take: 1,
        },
      },
    }),
    // A test copy blanks emails anyway; the flag keeps its rows out on its own.
    db.player.findFirst({
      where: { email: normalizedEmail, ...ON_REAL_TOURNAMENT },
      orderBy: { createdAt: "desc" },
      select: {
        name: true,
        fideId: true,
        nationalId: true,
        federation: true,
        sex: true,
        club: true,
      },
    }),
  ]);

  if (!user && !lastPlayer) {
    return { isReturning: false, hasUser: false, hasClaimedProfile: false, hintsForForm: null };
  }

  return {
    isReturning: true,
    hasUser: !!user,
    hasClaimedProfile: !!user?.claimedPlayerProfiles.length,
    hintsForForm: lastPlayer
      ? {
          name: lastPlayer.name,
          fideId: lastPlayer.fideId ?? undefined,
          nationalId: lastPlayer.nationalId ?? undefined,
          federation: lastPlayer.federation ?? undefined,
          sex: lastPlayer.sex ?? undefined,
          club: lastPlayer.club ?? undefined,
        }
      : null,
  };
}
