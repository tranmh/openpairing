import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { uniqueSlug, uniqueEmail } from "../../helpers/unique-id";
import type { TournamentDriver } from "../../drivers/tournament-driver";

/**
 * F-B1 (altbach-day follow-up): a school tournament's public registration
 * collects the school grade (Klassenstufe), and approving the registration
 * carries it into `Player.klassenstufe` — for the single and the bulk approval
 * of individual registrations and for a team captain's roster.
 *
 * A tournament that is not a school tournament keeps no grade: one sent
 * anyway is dropped at submission.
 */

type PlayerRow = { id: string; name: string; klassenstufe?: string | null };

async function schoolTournament(
  driver: TournamentDriver,
  slug: string,
  school: boolean,
  team = false,
) {
  const builder = team
    ? new TournamentBuilder().swissTeam(2).withRounds(5).withTeamRegistration(true)
    : new TournamentBuilder().swiss().withRounds(5);
  const t = await driver.createTournament({
    ...builder.withPublicSlug(slug).withRegistration(true).build(),
    isSchoolTournament: school,
  });
  await driver.publishTournament(t.id, true);
  return t;
}

test.describe("F-B1: school grade on public registration", () => {
  test("F-B1: the grade of a school tournament's registration reaches the player (single and bulk approval)", async ({
    driver,
    portalDriverFactory,
  }) => {
    const slug = uniqueSlug("school-reg");
    const t = await schoolTournament(driver, slug, true);

    const names = ["Grade Five Pupil", "Grade Seven Pupil", "Grade Nine Pupil"];
    const grades = ["5a", "7", "9b"];
    for (let i = 0; i < names.length; i++) {
      const portal = portalDriverFactory();
      const email = uniqueEmail(`pupil-${i}`);
      await portal.authenticateAsPlayer(slug, email, t.id);
      const reg = await portal.submitRegistration(slug, { name: names[i], klassenstufe: ` ${grades[i]} ` });
      expect(reg.status).toBe("PENDING");
    }

    const pending = await driver.getRegistrations(t.id, "PENDING");
    expect(pending.map((r) => r.playerData.klassenstufe).sort()).toEqual(
      [...grades].sort(),
    );

    // One single approval, the rest in bulk.
    const first = pending.find((r) => r.playerData.name === names[0])!;
    const approval = await driver.approveRegistration(t.id, first.id);
    expect(approval.status).toBe("APPROVED");
    const rest = pending.filter((r) => r.id !== first.id).map((r) => r.id);
    const bulk = await driver.bulkRegistrationAction(t.id, rest, "APPROVED");
    expect(bulk.processed).toBe(2);

    const players = (await driver.getPlayers(t.id)) as PlayerRow[];
    const byName = Object.fromEntries(players.map((p) => [p.name, p.klassenstufe]));
    expect(byName).toEqual({
      [names[0]]: grades[0],
      [names[1]]: grades[1],
      [names[2]]: grades[2],
    });
  });

  test("F-B1: a team captain's roster carries each player's grade into the team", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("school-team");
    const t = await schoolTournament(driver, slug, true, true);
    await portalDriver.authenticateAsPlayer(slug, uniqueEmail("captain"), t.id);
    const created = await portalDriver.submitTeamRegistration(slug, {
      teamName: "Schule Altbach",
      captainName: "Frau Lehrerin",
      players: [
        { name: "Board One Pupil", ratingNational: 0, ratingInternational: 0, klassenstufe: "6" },
        { name: "Board Two Pupil", ratingNational: 0, ratingInternational: 0, klassenstufe: "8c" },
      ],
    });
    expect(created.status).toBe("PENDING");
    const approval = await driver.approveTeamRegistration(t.id, created.id);
    expect(approval.status).toBe("APPROVED");

    const players = (await driver.getPlayers(t.id)) as PlayerRow[];
    expect(Object.fromEntries(players.map((p) => [p.name, p.klassenstufe]))).toEqual({
      "Board One Pupil": "6",
      "Board Two Pupil": "8c",
    });
  });

  test("F-B1: a tournament that is not a school tournament keeps no grade", async ({ driver, portalDriver }) => {
    const slug = uniqueSlug("open-reg");
    const t = await schoolTournament(driver, slug, false);
    await portalDriver.authenticateAsPlayer(slug, uniqueEmail("adult"), t.id);
    await portalDriver.submitRegistration(slug, { name: "Adult Player", klassenstufe: "5" });
    const [reg] = await driver.getRegistrations(t.id, "PENDING");
    expect(reg.playerData.klassenstufe).toBeUndefined();
    await driver.approveRegistration(t.id, reg.id);
    const [player] = (await driver.getPlayers(t.id)) as PlayerRow[];
    expect(player.klassenstufe ?? null).toBeNull();
  });
});
