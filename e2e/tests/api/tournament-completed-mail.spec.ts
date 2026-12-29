import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import { testCopyWithRounds } from "../../helpers/test-copy";
import { uniqueId } from "../../helpers/unique-id";
import { putSettings } from "./altbach-day/08-helpers";

/**
 * The tournament-completed mail, sent now by the arbiter
 * (docs/plans/player-journey-bundle.md, C1):
 * `POST /api/tournaments/[id]/notify-completed`. The daily cron sends the
 * same mail (src/lib/jobs/tournament-reminders.ts,
 * `runTournamentCompletedMails`); both claim each address once in
 * ReminderSent, so a second send mails nobody. Only a published, COMPLETED,
 * real tournament mails.
 */
test.describe("tournament-completed mail — send now", () => {
  test("refused before the end, sent once per email after it, never for a test copy", async ({ driver }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().withRounds(2).build());
    const run = uniqueId();
    const players = generatePlayers(6).map((p, i) => ({ ...p, email: `p${i}-${run}@e2e-test.local` }));
    await driver.addPlayersBulk(tournament.id, players);

    const before = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/notify-completed`);
    expect(before.status, JSON.stringify(before.body)).toBe(409);
    expect(before.body).toMatchObject({ code: "TOURNAMENT_NOT_COMPLETED" });

    await runTournament(driver, tournament.id, 2, alternatingResults);

    const first = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/notify-completed`);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body).toEqual({ sent: 6, skipped: 0, failed: 0 });

    const second = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/notify-completed`);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ sent: 0, skipped: 6, failed: 0 });

    const copyId = await testCopyWithRounds(driver, tournament.id);
    const copy = await driver.rawRequest("POST", `/api/tournaments/${copyId}/notify-completed`);
    expect(copy.status).toBe(409);
    expect(copy.body).toMatchObject({ code: "TEST_COPY_NO_MAIL" });
  });

  test("an unpublished (DRAFT) tournament is refused with TOURNAMENT_NOT_PUBLISHED", async ({ driver }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().withRounds(1).build());
    const run = uniqueId();
    await driver.addPlayersBulk(
      tournament.id,
      generatePlayers(2).map((p, i) => ({ ...p, email: `d${i}-${run}@e2e-test.local` })),
    );
    await runTournament(driver, tournament.id, 1, alternatingResults);
    const draft = await putSettings(driver, tournament.id, { visibility: "DRAFT" });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);

    const res = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/notify-completed`);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "TOURNAMENT_NOT_PUBLISHED" });
  });

  test("another arbiter cannot send the reports of a tournament that is not theirs", async ({
    driver,
    arbiterFactory,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().withRounds(1).build());
    const other = await arbiterFactory();
    const res = await other.driver.rawRequest("POST", `/api/tournaments/${tournament.id}/notify-completed`);
    expect(res.status).toBe(403);
  });
});
