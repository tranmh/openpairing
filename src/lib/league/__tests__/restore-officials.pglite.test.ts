/**
 * A same-tournament restore of a league division (team leagues, Phase 5
 * review m21 and the restore part of M6), on a real Prisma client over PGlite:
 * - the team officials come back on the restored team, matched by the team's
 *   backed-up id first (a team renamed since the backup keeps them), then by
 *   its unique name (an older backup without ids); an official whose team the
 *   backup does not hold, or holds twice under one name, is reported, not
 *   dropped silently;
 * - the open invitations of a team point at the restored team (the officials
 *   panel lists them, they can be revoked); one without a team is revoked and
 *   reported;
 * - a report the restored boards do not bear out goes back to OPEN; a
 *   DISPUTED one to ENTERED (a backup carries no disputes).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-restore-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const { buildBackupJson } = await import("@/lib/backup");
const { restoreTournamentFromBackup } = await import("@/lib/backup-restore");
const { backupSchema } = await import("@/lib/validations/backup");

// PGlite starts and migrates on the first query: outside the 5 s test timeout.
beforeAll(async () => {
  await db.user.count();
}, 120_000);

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

type Json = Record<string, unknown> & { teams: (Record<string, unknown> & { name: string; sourceId?: string; startingRank: number })[] };

const users: Record<string, string> = {};
const teams: Record<string, string> = {};
let tournamentId = "";
let counter = 0;

/** A league division with three teams (Alpha, Beta, Gamma), their officials and open invitations, and one round. */
async function setup(): Promise<void> {
  counter++;
  for (const key of ["director", "capAlpha", "capBeta", "depGamma"]) {
    users[key] = (await db.user.create({ data: { email: `${key.toLowerCase()}${counter}@example.org`, name: key, role: key === "director" ? "ARBITER" : "PLAYER" } })).id;
  }
  tournamentId = (
    await db.tournament.create({
      data: { name: `Division ${counter}`, publicSlug: `division-restore-${counter}`, type: "RR_TEAM", rounds: 3, boardCount: 1, createdById: users.director, leagueLineups: true },
    })
  ).id;
  const players: Record<string, string> = {};
  for (const [i, name] of ["Alpha", "Beta", "Gamma"].entries()) {
    teams[name] = (await db.team.create({ data: { tournamentId, name, startingRank: i + 1 } })).id;
    players[name] = (await db.player.create({ data: { tournamentId, name: `${name} 1`, startingRank: i + 1 } })).id;
    await db.teamMember.create({ data: { teamId: teams[name], playerId: players[name], boardNumber: 1 } });
  }
  await db.teamOfficial.createMany({
    data: [
      { userId: users.capAlpha, teamId: teams.Alpha, role: "CAPTAIN" },
      { userId: users.capBeta, teamId: teams.Beta, role: "CAPTAIN" },
      { userId: users.depGamma, teamId: teams.Gamma, role: "DEPUTY" },
    ],
  });
  const expiresAt = new Date(Date.now() + 86_400_000);
  for (const name of ["Alpha", "Gamma"]) {
    await db.leagueInvite.create({ data: { tokenHash: `hash-${name}-${counter}`, email: `invited-${name.toLowerCase()}@example.org`, teamId: teams[name], teamRole: "DEPUTY", invitedById: users.director, expiresAt } });
  }
  const round = await db.round.create({ data: { tournamentId, roundNumber: 1, status: "IN_PROGRESS" } });
  // Alpha – Beta: played and disputed; Gamma: a bye someone marked APPROVED; a second
  // Alpha – Gamma match without boards but CONFIRMED (no board bears it out).
  const played = await db.teamPairing.create({
    data: { roundId: round.id, matchNumber: 1, homeTeamId: teams.Alpha, awayTeamId: teams.Beta, homeScore: 1, awayScore: 0, reportStatus: "DISPUTED", reportedById: users.capAlpha, reportedSide: "HOME" },
  });
  await db.boardPairing.create({ data: { teamPairingId: played.id, boardNumber: 1, whitePlayerId: players.Alpha, blackPlayerId: players.Beta, result: "WHITE_WIN", whiteIsHome: true } });
  await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 2, homeTeamId: teams.Gamma, awayTeamId: null, homeScore: 1, awayScore: 0, reportStatus: "APPROVED" } });
  await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 3, homeTeamId: teams.Alpha, awayTeamId: teams.Gamma, reportStatus: "CONFIRMED", reportedSide: "HOME", confirmedById: users.depGamma } });
}

async function backup(): Promise<Json> {
  return JSON.parse(JSON.stringify(await buildBackupJson(tournamentId))) as Json;
}

async function restore(data: Json) {
  const parsed = backupSchema.parse(data);
  return restoreTournamentFromBackup(db, tournamentId, parsed, { sameTournament: true });
}

const officialsNow = async () =>
  (await db.teamOfficial.findMany({ where: { team: { tournamentId } }, select: { userId: true, role: true, team: { select: { name: true } } } }))
    .map((o) => `${o.team.name}:${o.role}:${o.userId}`)
    .sort();

describe("officials and invitations after a same-tournament restore", () => {
  test("by the backed-up team id: a team renamed since the backup keeps its officials and invitations", async () => {
    await setup();
    const data = await backup();
    expect(data.teams.every((t) => typeof t.sourceId === "string")).toBe(true);
    await db.team.update({ where: { id: teams.Alpha }, data: { name: "Alpha (renamed)" } });
    const notes = await restore(data);
    expect(notes.officials).toEqual({ relinked: 3, lost: [] });
    expect(notes.invites).toEqual({ repointed: 2, revoked: [] });
    expect(await officialsNow()).toEqual([`Alpha:CAPTAIN:${users.capAlpha}`, `Beta:CAPTAIN:${users.capBeta}`, `Gamma:DEPUTY:${users.depGamma}`].sort());
    // The invitations point at the restored teams (listed and revocable there).
    const restored = new Map((await db.team.findMany({ where: { tournamentId }, select: { id: true, name: true } })).map((t) => [t.name, t.id]));
    const invites = await db.leagueInvite.findMany({ where: { email: { startsWith: "invited-" }, revokedAt: null, teamId: { in: [...restored.values()] } } });
    expect(invites.map((i) => i.teamId).sort()).toEqual([restored.get("Alpha"), restored.get("Gamma")].sort());
  });

  test("an older backup without ids: by the unique name; a missing team and a doubled name are reported", async () => {
    await setup();
    const data = await backup();
    for (const t of data.teams) delete t.sourceId;
    // Gamma is not in this backup (its bye and match go with it); "Beta" twice.
    const gammaRank = data.teams.find((t) => t.name === "Gamma")!.startingRank;
    data.teams = data.teams.filter((t) => t.name !== "Gamma");
    const rounds = data.rounds as { teamPairings: { homeTeamRank: number; awayTeamRank: number | null }[] }[];
    for (const r of rounds) r.teamPairings = r.teamPairings.filter((tp) => tp.homeTeamRank !== gammaRank && tp.awayTeamRank !== gammaRank);
    data.teams.push({ ...data.teams.find((t) => t.name === "Beta")!, startingRank: 9, members: [] });
    const notes = await restore(data);
    expect(notes.officials.relinked).toBe(1);
    expect(notes.officials.lost).toEqual(
      expect.arrayContaining([
        { user: "capBeta", role: "CAPTAIN", team: "Beta", reason: "ambiguous" },
        { user: "depGamma", role: "DEPUTY", team: "Gamma", reason: "missing" },
      ]),
    );
    expect(notes.invites.repointed).toBe(1);
    expect(notes.invites.revoked).toEqual([{ email: "invited-gamma@example.org", team: "Gamma", reason: "missing" }]);
    expect(await officialsNow()).toEqual([`Alpha:CAPTAIN:${users.capAlpha}`]);
    const gammaInvite = await db.leagueInvite.findFirstOrThrow({ where: { email: "invited-gamma@example.org", tokenHash: { endsWith: `-${counter}` } } });
    expect(gammaInvite.revokedAt).not.toBeNull();
  });
});

describe("match reports after a restore agree with the restored boards", () => {
  test("DISPUTED → ENTERED (no disputes in a backup); a report on a bye or a boardless match → OPEN", async () => {
    await setup();
    const notes = await restore(await backup());
    expect(notes.reports).toEqual({ reset: 2, disputesReopened: 1 });
    const matches = await db.teamPairing.findMany({ where: { round: { tournamentId } }, include: { homeTeam: true, awayTeam: true } });
    const byName = (home: string, away: string | null) => matches.find((m) => m.homeTeam.name === home && (m.awayTeam?.name ?? null) === away)!;
    const played = byName("Alpha", "Beta");
    expect(played.reportStatus).toBe("ENTERED");
    expect(played.reportedSide).toBe("HOME");
    expect(byName("Gamma", null).reportStatus).toBe("OPEN");
    const boardless = byName("Alpha", "Gamma");
    expect(boardless.reportStatus).toBe("OPEN");
    expect(boardless.confirmedById).toBeNull();
    expect(boardless.reportedSide).toBeNull();
  });
});
