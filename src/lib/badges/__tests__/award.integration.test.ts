/**
 * The badge writer on real Postgres (docs/plans/player-journey-bundle.md,
 * D2): syncBadgesForTournament awards a claimed profile's badges once (the
 * (profileId, type, payload) unique key over jsonb, createMany
 * skipDuplicates), revokes a per-tournament badge a corrected result no
 * longer earns, writes nothing for an unclaimed player and creates no
 * profile. A team tournament's board games count (BoardPairing); a reserve
 * who won the one board they played has not won the tournament game by game
 * (PERFECT_SCORE needs the catalogue's minimum of games and every round).
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database).
 */
import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { db } from "@/lib/db";
import { syncBadgesForTournament } from "../award";

const haveDb = Boolean(process.env.DATABASE_URL);
const run = `zz-badges-${Date.now()}`;
const fide = (n: number) => `${String(Date.now()).slice(-7)}${n}`;
const FIDE_A = fide(1);
const FIDE_B = fide(2);
const FIDE_T = fide(3);
const FIDE_R = fide(4);
const ROUNDS = 5;
const tournamentIds: string[] = [];
let userId = "";
let profileA = "";
let profileT = "";
let profileR = "";
let round3PairingId = "";

const badgesOf = async (profileId: string) =>
  (await db.achievementBadge.findMany({ where: { profileId }, select: { type: true, payload: true } }))
    .map((b) => `${b.type}${JSON.stringify(b.payload)}`)
    .sort();

describe.skipIf(!haveDb)("badge writer (real Postgres)", () => {
  let swissId = "";
  let teamId = "";

  beforeAll(async () => {
    userId = (await db.user.create({ data: { email: `${run}@example.invalid`, name: run } })).id;
    profileA = (await db.playerProfile.create({ data: { profileKey: `fide-${FIDE_A}`, claimedByUserId: userId, consent: "OPT_IN" } })).id;
    const userT = (await db.user.create({ data: { email: `${run}-t@example.invalid`, name: `${run}-t` } })).id;
    profileT = (await db.playerProfile.create({ data: { profileKey: `fide-${FIDE_T}`, claimedByUserId: userT, consent: "OPT_IN" } })).id;
    const userR = (await db.user.create({ data: { email: `${run}-r@example.invalid`, name: `${run}-r` } })).id;
    profileR = (await db.playerProfile.create({ data: { profileKey: `fide-${FIDE_R}`, claimedByUserId: userR, consent: "OPT_IN" } })).id;

    // Individual Swiss, five rounds: A beats B in round 1 and four others after.
    const swiss = await db.tournament.create({
      data: { name: `${run} swiss`, publicSlug: `${run}-swiss`, type: "SWISS", status: "COMPLETED", rounds: ROUNDS, createdById: userId },
    });
    swissId = swiss.id;
    tournamentIds.push(swiss.id);
    const a = await db.player.create({ data: { tournamentId: swiss.id, name: "A", fideId: FIDE_A, profileConsent: "OPT_IN" } });
    const opponents = [
      await db.player.create({ data: { tournamentId: swiss.id, name: "B", fideId: FIDE_B, profileConsent: "OPT_IN" } }),
    ];
    for (let i = 2; i <= ROUNDS; i++) {
      opponents.push(await db.player.create({ data: { tournamentId: swiss.id, name: `O${i}` } }));
    }
    for (let n = 1; n <= ROUNDS; n++) {
      const round = await db.round.create({ data: { tournamentId: swiss.id, roundNumber: n, status: "COMPLETED" } });
      const pairing = await db.pairing.create({
        data: { roundId: round.id, boardNumber: 1, whitePlayerId: a.id, blackPlayerId: opponents[n - 1].id, result: "WHITE_WIN" },
      });
      if (n === 3) round3PairingId = pairing.id;
    }

    // Team Swiss, five matches: T wins board 1 every round; the reserve R
    // plays (and wins) board 2 in round 1 only.
    const team = await db.tournament.create({
      data: { name: `${run} team`, publicSlug: `${run}-team`, type: "SWISS_TEAM", status: "COMPLETED", rounds: ROUNDS, createdById: userId },
    });
    teamId = team.id;
    tournamentIds.push(team.id);
    const home = await db.team.create({ data: { tournamentId: team.id, name: "Home", startingRank: 1 } });
    const away = await db.team.create({ data: { tournamentId: team.id, name: "Away", startingRank: 2 } });
    const t = await db.player.create({ data: { tournamentId: team.id, name: "T", fideId: FIDE_T, profileConsent: "OPT_IN" } });
    const r = await db.player.create({ data: { tournamentId: team.id, name: "R", fideId: FIDE_R, profileConsent: "OPT_IN" } });
    const o1 = await db.player.create({ data: { tournamentId: team.id, name: "O1" } });
    const o2 = await db.player.create({ data: { tournamentId: team.id, name: "O2" } });
    await db.teamMember.create({ data: { teamId: home.id, playerId: t.id, boardNumber: 1 } });
    await db.teamMember.create({ data: { teamId: home.id, playerId: r.id, boardNumber: 2 } });
    await db.teamMember.create({ data: { teamId: away.id, playerId: o1.id, boardNumber: 1 } });
    await db.teamMember.create({ data: { teamId: away.id, playerId: o2.id, boardNumber: 2 } });
    for (let n = 1; n <= ROUNDS; n++) {
      const teamRound = await db.round.create({ data: { tournamentId: team.id, roundNumber: n, status: "COMPLETED" } });
      const match = await db.teamPairing.create({
        data: { roundId: teamRound.id, matchNumber: 1, homeTeamId: home.id, awayTeamId: away.id },
      });
      await db.boardPairing.create({
        data: { teamPairingId: match.id, boardNumber: 1, whitePlayerId: t.id, blackPlayerId: o1.id, result: "WHITE_WIN" },
      });
      if (n === 1) {
        await db.boardPairing.create({
          data: { teamPairingId: match.id, boardNumber: 2, whitePlayerId: r.id, blackPlayerId: o2.id, result: "WHITE_WIN" },
        });
      }
    }
  });

  afterAll(async () => {
    if (!haveDb) return;
    await db.achievementBadge.deleteMany({ where: { profileId: { in: [profileA, profileT, profileR] } } });
    await db.round.deleteMany({ where: { tournamentId: { in: tournamentIds } } });
    await db.tournament.deleteMany({ where: { id: { in: tournamentIds } } });
    await db.playerProfile.deleteMany({ where: { id: { in: [profileA, profileT, profileR] } } });
    await db.user.deleteMany({ where: { email: { startsWith: run } } });
  });

  test("awards once, never for an unclaimed player, creates no profile", async () => {
    expect(await syncBadgesForTournament(swissId)).toEqual({ profiles: 1 });
    expect(await badgesOf(profileA)).toEqual([
      `NO_FORFEITS{"tournamentId":"${swissId}"}`,
      `PERFECT_SCORE{"tournamentId":"${swissId}"}`,
    ]);
    await syncBadgesForTournament(swissId);
    expect(await badgesOf(profileA)).toHaveLength(2);
    expect(await db.playerProfile.findUnique({ where: { profileKey: `fide-${FIDE_B}` } })).toBeNull();
  });

  test("a corrected result revokes the per-tournament badge it no longer earns", async () => {
    await db.pairing.update({ where: { id: round3PairingId }, data: { result: "DRAW" } });
    await syncBadgesForTournament(swissId);
    expect(await badgesOf(profileA)).toEqual([`NO_FORFEITS{"tournamentId":"${swissId}"}`]);
  });

  test("a team tournament's board games count; a reserve who won their one board earns nothing", async () => {
    expect(await syncBadgesForTournament(teamId)).toEqual({ profiles: 2 });
    expect(await badgesOf(profileT)).toEqual([
      `NO_FORFEITS{"tournamentId":"${teamId}"}`,
      `PERFECT_SCORE{"tournamentId":"${teamId}"}`,
    ]);
    expect(await badgesOf(profileR)).toEqual([]);
  });
});
