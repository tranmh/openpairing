/**
 * The tournament-completed mail run on real Postgres
 * (docs/plans/player-journey-bundle.md, C1): the cron's selection
 * (completedAt between 7 days and 2 hours ago; never NULL; published only, no test copy), the
 * recipients (active players, withdrawn players with a game — a board game
 * of a team match included) and the once-per-email record in ReminderSent
 * with the TOURNAMENT_COMPLETED kind added by migration
 * 20261213120000_reminder_kind_tournament_completed.
 *
 * The run's `now` lies years ahead so no other tournament of the database
 * falls in its window. Mail transport and login-link minting are mocked.
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database).
 */
import "dotenv/config";
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

const { sent } = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async ({ to }: { to: string }) => {
    sent.push(to);
    return { ok: true };
  }),
}));

import { db } from "@/lib/db";
import { runTournamentCompletedMails } from "../tournament-reminders";

const haveDb = Boolean(process.env.DATABASE_URL);
const run = `zz-completed-mail-${Date.now()}`;
const NOW = new Date("2031-01-10T05:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const mail = (who: string) => `${who}-${run}@example.invalid`;
const tournamentIds: string[] = [];
let userId = "";

async function tournament(
  name: string,
  data: { type?: "SWISS" | "SWISS_TEAM"; completedAt: Date | null; isTestCopy?: boolean; visibility?: "PUBLISHED" | "DRAFT" },
) {
  const t = await db.tournament.create({
    data: {
      name: `${run} ${name}`,
      publicSlug: `${run}-${name}`.toLowerCase(),
      type: data.type ?? "SWISS",
      status: "COMPLETED",
      rounds: 1,
      createdById: userId,
      completedAt: data.completedAt,
      visibility: data.visibility ?? "PUBLISHED",
      isTestCopy: data.isTestCopy ?? false,
    },
  });
  tournamentIds.push(t.id);
  return t;
}

describe.skipIf(!haveDb)("tournament-completed mails (real Postgres)", () => {
  beforeAll(async () => {
    userId = (await db.user.create({ data: { email: `${run}@example.invalid`, name: run } })).id;

    // A: individual, completed 3 hours ago → mailed.
    const a = await tournament("A", { completedAt: new Date(NOW.getTime() - 3 * HOUR) });
    const player = (name: string, email: string | null, active = true) =>
      db.player.create({ data: { tournamentId: a.id, name, email, active } });
    const anna = await player("Anna", mail("anna"));
    const withdrawnPlayed = await player("Withdrawn Played", mail("wp"), false);
    await player("Withdrawn Never Played", mail("wn"), false);
    await player("No Email", null);
    const round = await db.round.create({ data: { tournamentId: a.id, roundNumber: 1, status: "COMPLETED" } });
    await db.pairing.create({
      data: { roundId: round.id, boardNumber: 1, whitePlayerId: anna.id, blackPlayerId: withdrawnPlayed.id, result: "WHITE_WIN" },
    });

    // B: team tournament completed yesterday → mailed; its withdrawn board
    // player played a board game.
    const b = await tournament("B", { type: "SWISS_TEAM", completedAt: new Date(NOW.getTime() - DAY) });
    const home = await db.team.create({ data: { tournamentId: b.id, name: "Home", startingRank: 1 } });
    const away = await db.team.create({ data: { tournamentId: b.id, name: "Away", startingRank: 2 } });
    const board1 = await db.player.create({ data: { tournamentId: b.id, name: "Board Home", email: mail("bh"), active: false } });
    const board2 = await db.player.create({ data: { tournamentId: b.id, name: "Board Away", email: null } });
    await db.teamMember.create({ data: { teamId: home.id, playerId: board1.id, boardNumber: 1 } });
    await db.teamMember.create({ data: { teamId: away.id, playerId: board2.id, boardNumber: 1 } });
    const teamRound = await db.round.create({ data: { tournamentId: b.id, roundNumber: 1, status: "COMPLETED" } });
    const match = await db.teamPairing.create({
      data: { roundId: teamRound.id, homeTeamId: home.id, awayTeamId: away.id, matchNumber: 1, homeScore: 1, awayScore: 0 },
    });
    await db.boardPairing.create({
      data: { teamPairingId: match.id, boardNumber: 1, whitePlayerId: board1.id, blackPlayerId: board2.id, result: "WHITE_WIN" },
    });

    // C: completed 30 days ago → outside the window, never mailed.
    const c = await tournament("C", { completedAt: new Date(NOW.getTime() - 30 * DAY) });
    await db.player.create({ data: { tournamentId: c.id, name: "Old", email: mail("old") } });

    // D: completed 30 minutes ago, inside the 2-hour grace period → not yet.
    const d = await tournament("D", { completedAt: new Date(NOW.getTime() - 30 * 60 * 1000) });
    await db.player.create({ data: { tournamentId: d.id, name: "Fresh", email: mail("fresh") } });

    // E: a test copy → never.
    const e = await tournament("E", { completedAt: new Date(NOW.getTime() - 3 * HOUR), isTestCopy: true });
    await db.player.create({ data: { tournamentId: e.id, name: "Copy", email: mail("copy") } });

    // F: COMPLETED without a completion clock (an import, or finished before
    // the column existed), its row changed just now → never mailed.
    const f = await tournament("F", { completedAt: null });
    await db.player.create({ data: { tournamentId: f.id, name: "Imported", email: mail("imported") } });

    // G: unpublished (DRAFT) → never mailed: no public portal or report.
    const g = await tournament("G", { completedAt: new Date(NOW.getTime() - 3 * HOUR), visibility: "DRAFT" });
    await db.player.create({ data: { tournamentId: g.id, name: "Draft", email: mail("draft") } });
  });

  afterAll(async () => {
    if (!haveDb) return;
    await db.round.deleteMany({ where: { tournamentId: { in: tournamentIds } } });
    await db.tournament.deleteMany({ where: { id: { in: tournamentIds } } });
    await db.user.deleteMany({ where: { id: userId } });
  });

  test("the first run mails the window's recipients once and records them", async () => {
    const result = await runTournamentCompletedMails(NOW);
    expect(sent.filter((to) => to.includes(run)).sort()).toEqual([mail("anna"), mail("bh"), mail("wp")].sort());
    expect(result.tournaments).toBe(2);
    const rows = await db.reminderSent.findMany({
      where: { tournamentId: { in: tournamentIds } },
      select: { email: true, kind: true },
    });
    expect(rows.map((r) => r.email).sort()).toEqual([mail("anna"), mail("bh"), mail("wp")].sort());
    expect(new Set(rows.map((r) => r.kind))).toEqual(new Set(["TOURNAMENT_COMPLETED"]));
  });

  test("a second run sends nothing", async () => {
    sent.length = 0;
    const result = await runTournamentCompletedMails(new Date(NOW.getTime() + HOUR));
    expect(sent).toEqual([]);
    expect(result).toMatchObject({ sent: 0, skipped: 3, failed: 0 });
  });
});
