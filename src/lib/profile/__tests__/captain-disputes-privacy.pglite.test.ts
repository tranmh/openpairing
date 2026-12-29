/**
 * Team leagues, Phase 5 review m23: a dispute a person raised as a team
 * official of a league match (`ResultDispute.raisedByUserId`, no player) is
 * part of their personal data. On a real Prisma client over PGlite:
 * - the profile's data export lists it (the account that claimed the
 *   profile), beside the disputes raised as a player;
 * - the erasure blanks its free text and keeps the row (side, claimed result
 *   and status belong to the match report: a pending one keeps a DISPUTED
 *   report open for the director), while a player's disputes are deleted as
 *   before; another user's captain dispute is untouched.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-captain-privacy-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const { buildExport } = await import("@/lib/profile/export");
const { runProfileErasure } = await import("@/lib/jobs/profile-erasure-cron");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const ids: Record<string, string> = {};

beforeAll(async () => {
  ids.director = (await db.user.create({ data: { email: "director@example.org", name: "Director", role: "ARBITER" } })).id;
  ids.captain = (await db.user.create({ data: { email: "anna@example.org", name: "Anna", role: "PLAYER" } })).id;
  ids.other = (await db.user.create({ data: { email: "other@example.org", name: "Other", role: "PLAYER" } })).id;
  const t = await db.tournament.create({
    data: { name: "Division", publicSlug: "division-privacy", type: "RR_TEAM", rounds: 3, boardCount: 1, createdById: ids.director, leagueLineups: true },
  });
  const anna = await db.player.create({ data: { tournamentId: t.id, name: "Anna", fideId: "4100001", startingRank: 1 } });
  const bob = await db.player.create({ data: { tournamentId: t.id, name: "Bob", fideId: "4100002", startingRank: 2 } });
  const home = await db.team.create({ data: { tournamentId: t.id, name: "Home", startingRank: 1 } });
  const away = await db.team.create({ data: { tournamentId: t.id, name: "Away", startingRank: 2 } });
  const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "IN_PROGRESS" } });
  const match = await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 1, homeTeamId: home.id, awayTeamId: away.id, reportStatus: "DISPUTED", reportedSide: "HOME" } });
  const board = await db.boardPairing.create({ data: { teamPairingId: match.id, boardNumber: 1, whitePlayerId: anna.id, blackPlayerId: bob.id, result: "WHITE_WIN", whiteIsHome: true } });
  ids.captainDispute = (
    await db.resultDispute.create({ data: { boardPairingId: board.id, claimedResult: "DRAW", reason: "Anna's own words about the game", raisedByUserId: ids.captain, raisedBySide: "AWAY" } })
  ).id;
  ids.otherDispute = (
    await db.resultDispute.create({ data: { boardPairingId: board.id, claimedResult: "DRAW", reason: "Someone else's words", raisedByUserId: ids.other, raisedBySide: "AWAY" } })
  ).id;
  ids.playerDispute = (await db.resultDispute.create({ data: { boardPairingId: board.id, claimedResult: "DRAW", reason: "As a player", raisedByPlayerId: anna.id } })).id;
  ids.profile = (await db.playerProfile.create({ data: { profileKey: "fide-4100001", claimedByUserId: ids.captain, claimedAt: new Date() } })).id;
}, 120_000);

test("the export lists the disputes raised as a player and as a team official, nobody else's", async () => {
  const exp = await buildExport("fide-4100001");
  expect(exp).not.toBeNull();
  const disputes = exp!.payload.disputes;
  expect(disputes.map((d) => d.id).sort()).toEqual([ids.captainDispute, ids.playerDispute].sort());
  expect(disputes.find((d) => d.id === ids.captainDispute)).toMatchObject({ raisedAs: "teamOfficial", side: "AWAY", reason: "Anna's own words about the game" });
  expect(disputes.find((d) => d.id === ids.playerDispute)).toMatchObject({ raisedAs: "player" });
});

test("the erasure blanks a captain dispute's text and keeps the row; a player's dispute is deleted; another user's is untouched", async () => {
  await db.profileErasureRequest.create({ data: { profileId: ids.profile, signature: "sig-privacy", executeAt: new Date(Date.now() - 1000) } });
  const out = await runProfileErasure(new Date());
  expect(out.executed).toBe(1);
  const captain = await db.resultDispute.findUnique({ where: { id: ids.captainDispute } });
  expect(captain).not.toBeNull();
  expect(captain!.reason).toBe("");
  expect(captain!.status).toBe("PENDING");
  expect(captain!.raisedBySide).toBe("AWAY");
  expect(await db.resultDispute.findUnique({ where: { id: ids.playerDispute } })).toBeNull();
  expect((await db.resultDispute.findUniqueOrThrow({ where: { id: ids.otherDispute } })).reason).toBe("Someone else's words");
});
