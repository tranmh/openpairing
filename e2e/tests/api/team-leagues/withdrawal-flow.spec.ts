import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { createEvent } from "../../../helpers/events";
import { uniqueId } from "../../../helpers/unique-id";

/**
 * League WTO port, phase 5 (SVW WTO § 8 (2)): a team withdrawn mid-season
 * from a team round robin of a league season (SVW preset: threshold 50 %).
 * Rounds 1 and 2 played. Withdrawn after round 1 (1 of 3 matches regularly
 * finished): its matches are struck, take no result and hold no round open;
 * corrected to round 2 (2 of 3): its unfinished match is scored lost by
 * forfeit; reinstating resets the forfeit and reopens the round.
 */

interface Block {
  code: string;
  block?: { code: string; acceptable?: boolean };
}

test.describe("team leagues: team withdrawn mid-season (§ 8 (2))", () => {
  test("forfeit rest → corrected to struck → reinstated", async ({ driver }) => {
    const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
    const t = await driver.createTournament({
      ...new TournamentBuilder().rrTeam(1).withRounds(3).build(),
      name: `Kreisliga Rückzug ${uniqueId()}`,
      eventId: season.id,
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    });
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    const teams: { id: string }[] = [];
    for (let i = 0; i < 4; i++) {
      const team = await driver.createTeam(t.id, { name: `Rückzug Team ${i + 1}` });
      await driver.assignMembers(t.id, team.id, [{ playerId: players[i].id, boardNumber: 1 }]);
      teams.push(team);
    }
    await driver.generateRound(t.id);
    for (const roundNumber of [1, 2]) {
      const round = await driver.getRound(t.id, roundNumber);
      const boards = (round.teamPairings ?? [])
        .filter((tp) => tp.awayTeam)
        .flatMap((tp) => tp.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: "DRAW" })));
      await driver.submitBoardResults(t.id, roundNumber, boards);
    }
    const W = teams[0].id;
    const round3 = await driver.getRound(t.id, 3);
    const wMatch = (round3.teamPairings ?? []).find((tp) => tp.homeTeam.id === W || tp.awayTeam?.id === W)!;
    const other = (round3.teamPairings ?? []).find((tp) => tp.id !== wMatch.id && tp.awayTeam)!;

    const patchW = (body: object) => driver.rawRequest("PATCH", `/api/tournaments/${t.id}/teams/${W}`, body);
    const wBoard = async () => (await driver.getRound(t.id, 3)).teamPairings!.find((tp) => tp.id === wMatch.id)!;

    // Withdrawn after round 1: 1 of 3 regularly finished — struck. Named before anything is written.
    const asked = await patchW({ active: false, withdrawnAfterRound: 1 });
    expect(asked.status, JSON.stringify(asked.body)).toBe(409);
    expect((asked.body as Block).code).toBe("TEAM_WITHDRAWAL_STRUCK");
    expect(((await driver.getTeams(t.id)).find((x) => x.id === W) as unknown as { active: boolean }).active).toBe(true);
    const struck = await patchW({ active: false, withdrawnAfterRound: 1, acknowledge: ["TEAM_WITHDRAWAL_STRUCK"] });
    expect(struck.status, JSON.stringify(struck.body)).toBe(200);
    expect((await wBoard()).boardPairings[0].result).toBe("NOT_PLAYED");

    // A result on the struck match is refused, explained.
    const entry = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/3`, {
      boardResults: [{ boardPairingId: wMatch.boardPairings[0].id, result: "DRAW" }],
    });
    expect(entry.status, JSON.stringify(entry.body)).toBe(409);
    expect((entry.body as Block).code).toBe("MATCH_STRUCK");

    // The other match of round 3 played: the struck match holds nothing open, the round completes.
    await driver.submitBoardResults(t.id, 3, other.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: "DRAW" })));
    expect((await driver.getRound(t.id, 3)).status).toBe("COMPLETED");

    // Corrected to round 2: 2 of 3 — the unfinished match is scored lost by forfeit.
    const flip = await patchW({ withdrawnAfterRound: 2 });
    expect(flip.status, JSON.stringify(flip.body)).toBe(409);
    expect((flip.body as Block).code).toBe("TEAM_WITHDRAWAL_FORFEIT_REST");
    const rest = await patchW({ withdrawnAfterRound: 2, acknowledge: ["TEAM_WITHDRAWAL_FORFEIT_REST"] });
    expect(rest.status, JSON.stringify(rest.body)).toBe(200);
    const written = await wBoard();
    const wHome = written.homeTeam.id === W;
    expect(written.boardPairings[0].result).toBe(wHome ? "BLACK_WIN_FORFEIT" : "WHITE_WIN_FORFEIT");
    expect(wHome ? [written.homeScore, written.awayScore] : [written.awayScore, written.homeScore]).toEqual([0, 1]);
    expect((await driver.getRound(t.id, 3)).status).toBe("COMPLETED");

    // Reinstated: the forfeit is reset, the match is open again, its round reopens.
    const back = await patchW({ active: true });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await wBoard()).boardPairings[0].result).toBe("NOT_PLAYED");
    expect((await driver.getRound(t.id, 3)).status).not.toBe("COMPLETED");
  });
});
