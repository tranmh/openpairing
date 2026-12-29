import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { createEvent } from "../../../helpers/events";
import { uniqueId } from "../../../helpers/unique-id";

/**
 * Team leagues, Phase 4 (docs/plans/team-leagues.md): squad lists and
 * per-match lineups. A league division in league mode (three teams, two
 * boards): two clubs' squad lists (one entry late, after the deadline — an
 * explained block accepted), the schedule generated without boards, one
 * side's lineup (still no boards), the other side's lineup out of rank order
 * (LINEUP_BOARD_ORDER, accepted), the boards built from both lineups with
 * the squad entries as players, a result entered, and the lineup then locked
 * (LINEUP_AFTER_RESULT). A team round robin outside league mode still seats
 * its members.
 */

interface LineupsJson {
  boardCount: number;
  boardsBuilt: boolean;
  home: { team: { id: string }; squad: { id: string; name: string }[]; lineup: { acceptedRules: string[] } | null } | null;
  away: { team: { id: string }; squad: { id: string; name: string }[]; lineup: { acceptedRules: string[] } | null } | null;
}

test.describe("team leagues: squad lists and lineups", () => {
  test("squad list → boardless schedule → lineups → boards → locked by a result", async ({ driver }) => {
    const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
    const t = await driver.createTournament({
      ...new TournamentBuilder().rrTeam(2).withRounds(3).build(),
      name: `Kreisliga ${uniqueId()}`,
      eventId: season.id,
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      leagueLineups: true,
    });
    const clubs: string[] = [];
    const teams: string[] = [];
    for (const name of ["SK Nord", "SF Süd", "TSV Ost"]) {
      const team = await driver.createTeam(t.id, { name: `${name} ${uniqueId()}` });
      teams.push(team.id);
      if (clubs.length < 2) {
        const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `${name} ${uniqueId()}` });
        expect(club.status, JSON.stringify(club.body)).toBe(201);
        const clubId = (club.body as { id: string }).id;
        clubs.push(clubId);
        const linked = await driver.rawRequest("PUT", `/api/tournaments/${t.id}/teams/${team.id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 });
        expect(linked.status, JSON.stringify(linked.body)).toBe(200);
      }
    }

    // Squad lists: three entries per club, approved at once (pseudonymous names).
    const entry: Record<string, string> = {};
    for (const [c, prefix] of [
      [clubs[0], "N"],
      [clubs[1], "S"],
    ] as const) {
      for (let i = 1; i <= 3; i++) {
        const res = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads`, {
          leagueClubId: c,
          name: `${prefix}-Spieler ${i}`,
          ratingNational: 2000 - i * 50,
          teamNumber: 1,
          approve: true,
        });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        entry[`${prefix}${i}`] = (res.body as { id: string }).id;
      }
    }
    // After the deadline an entry is late: an explained block, accepted.
    expect((await driver.rawRequest("PUT", `/api/league/seasons/${season.id}/squad-settings`, { squadDeadline: "2020-01-01" })).status).toBe(200);
    const late = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads`, { leagueClubId: clubs[0], name: "N-Spieler 4", teamNumber: 1, approve: true });
    expect(late.status).toBe(409);
    expect((late.body as { code: string }).code).toBe("SQUAD_AFTER_DEADLINE");
    const accepted = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads`, {
      leagueClubId: clubs[0],
      name: "N-Spieler 4",
      teamNumber: 1,
      approve: true,
      acknowledge: ["SQUAD_AFTER_DEADLINE"],
    });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    const list = await driver.rawRequest("GET", `/api/league/seasons/${season.id}/squads?clubId=${clubs[0]}`);
    const listed = (list.body as { entries: { name: string; rank: number; lateEntry: boolean }[] }).entries;
    expect(listed.map((e) => [e.name, e.rank, e.lateEntry])).toEqual([
      ["N-Spieler 1", 1, false],
      ["N-Spieler 2", 2, false],
      ["N-Spieler 3", 3, false],
      ["N-Spieler 4", 4, true],
    ]);

    // The schedule: matches without boards. The teams have no members yet
    // (no rating to sort by): the starting order is accepted as it is.
    const generated = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds?ack=PARTICIPANTS_NOT_SORTED`);
    expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
    const rounds = await Promise.all([1, 2, 3].map((n) => driver.getRound(t.id, n)));
    const matches = rounds.flatMap((r) => (r.teamPairings ?? []).map((tp) => ({ ...tp, roundNumber: r.roundNumber })));
    expect(matches.every((m) => m.boardPairings.length === 0)).toBe(true);
    const match = matches.find((m) => m.awayTeam && [m.homeTeam.id, m.awayTeam.id].sort().join() === [teams[0], teams[1]].sort().join())!;
    expect(match).toBeDefined();
    const base = `/api/tournaments/${t.id}/team-matches/${match.id}/lineups`;
    const sideOf = (teamId: string) => (match.homeTeam.id === teamId ? "home" : "away");

    const view = (await driver.rawRequest("GET", base)).body as LineupsJson;
    expect(view.boardCount).toBe(2);
    expect(view.boardsBuilt).toBe(false);
    expect(view[sideOf(teams[0])]!.squad.map((e) => e.name)).toEqual(["N-Spieler 1", "N-Spieler 2", "N-Spieler 3", "N-Spieler 4"]);

    // North's lineup: no boards yet.
    const north = await driver.rawRequest("PUT", `${base}/${sideOf(teams[0])}`, {
      entries: [
        { board: 1, squadEntryId: entry.N1 },
        { board: 2, squadEntryId: entry.N2 },
      ],
    });
    expect(north.status, JSON.stringify(north.body)).toBe(200);
    expect((north.body as LineupsJson).boardsBuilt).toBe(false);

    // South's lineup out of rank order: an explained block, accepted.
    const southEntries = [
      { board: 1, squadEntryId: entry.S2 },
      { board: 2, squadEntryId: entry.S1 },
    ];
    const refused = await driver.rawRequest("PUT", `${base}/${sideOf(teams[1])}`, { entries: southEntries });
    expect(refused.status).toBe(409);
    expect((refused.body as { code: string }).code).toBe("LINEUP_BOARD_ORDER");
    const south = await driver.rawRequest("PUT", `${base}/${sideOf(teams[1])}`, { entries: southEntries, acknowledge: ["LINEUP_BOARD_ORDER"] });
    expect(south.status, JSON.stringify(south.body)).toBe(200);
    const built = south.body as LineupsJson;
    expect(built.boardsBuilt).toBe(true);
    expect(built[sideOf(teams[1])]!.lineup!.acceptedRules).toEqual(["boardOrder"]);

    // The boards come from both lineups.
    const round = await driver.getRound(t.id, match.roundNumber);
    const boards = round.teamPairings!.find((tp) => tp.id === match.id)!.boardPairings.sort((a, b) => a.boardNumber - b.boardNumber);
    expect(boards.map((b) => [b.whitePlayer?.name, b.blackPlayer?.name].sort())).toEqual([
      ["N-Spieler 1", "S-Spieler 2"],
      ["N-Spieler 2", "S-Spieler 1"],
    ]);

    // A result locks the lineups.
    const entered = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/${match.roundNumber}`, {
      boardResults: [{ boardPairingId: boards[0].id, result: "DRAW" }],
    });
    expect(entered.status, JSON.stringify(entered.body)).toBe(200);
    const locked = await driver.rawRequest("PUT", `${base}/${sideOf(teams[0])}`, { entries: [{ board: 1, squadEntryId: entry.N3 }] });
    expect(locked.status).toBe(409);
    expect((locked.body as { code: string }).code).toBe("LINEUP_AFTER_RESULT");
  });

  // Phase 4 review fixes M1 and M3: four teams, two matches a round, only
  // one with both lineups.
  test("a match without its two lineups keeps the round open; the editor keeps or drops lineups", async ({ driver }) => {
    const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2027/28" } });
    const t = await driver.createTournament({
      ...new TournamentBuilder().rrTeam(2).withRounds(3).build(),
      name: `Bezirksliga ${uniqueId()}`,
      eventId: season.id,
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      leagueLineups: true,
    });
    const teamClub: Record<string, string> = {};
    const entry: Record<string, string[]> = {};
    for (const name of ["SK Nord", "SF Süd", "TSV Ost", "SV West"]) {
      const team = await driver.createTeam(t.id, { name: `${name} ${uniqueId()}` });
      const club = await driver.rawRequest("POST", "/api/league/clubs", { name: `${name} ${uniqueId()}` });
      expect(club.status, JSON.stringify(club.body)).toBe(201);
      const clubId = (club.body as { id: string }).id;
      teamClub[team.id] = clubId;
      expect((await driver.rawRequest("PUT", `/api/tournaments/${t.id}/teams/${team.id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status).toBe(200);
      entry[team.id] = [];
      for (let i = 1; i <= 2; i++) {
        const res = await driver.rawRequest("POST", `/api/league/seasons/${season.id}/squads`, {
          leagueClubId: clubId,
          name: `${name.split(" ")[1]}-Spieler ${i}`,
          ratingNational: 1900 - i * 50,
          teamNumber: 1,
          approve: true,
        });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        entry[team.id].push((res.body as { id: string }).id);
      }
    }
    // League mode: no sort warning to accept (review finding m6).
    const generated = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
    expect(generated.status, JSON.stringify(generated.body)).toBeLessThan(300);
    const lineup = (teamId: string) => ({ entries: entry[teamId].map((id, i) => ({ board: i + 1, squadEntryId: id })) });
    const both = async (m: { id: string; homeTeam: { id: string }; awayTeam: { id: string } | null }) => {
      const base = `/api/tournaments/${t.id}/team-matches/${m.id}/lineups`;
      expect((await driver.rawRequest("PUT", `${base}/home`, lineup(m.homeTeam.id))).status).toBe(200);
      const away = await driver.rawRequest("PUT", `${base}/away`, lineup(m.awayTeam!.id));
      expect(away.status, JSON.stringify(away.body)).toBe(200);
      expect((away.body as LineupsJson).boardsBuilt).toBe(true);
    };

    // M1: round 1, the first match with both lineups and its results, the second without.
    const r1 = await driver.getRound(t.id, 1);
    const [first, second] = r1.teamPairings!.filter((tp) => tp.awayTeam);
    expect(second).toBeDefined();
    await both(first);
    const firstBoards = (await driver.getRound(t.id, 1)).teamPairings!.find((tp) => tp.id === first.id)!.boardPairings;
    const entered = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
      boardResults: firstBoards.map((b) => ({ boardPairingId: b.id, result: "DRAW" })),
    });
    expect(entered.status, JSON.stringify(entered.body)).toBe(200);
    expect((await driver.getRound(t.id, 1)).status).not.toBe("COMPLETED");

    const refused = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, { action: "forceComplete" });
    expect(refused.status).toBe(409);
    expect((refused.body as { code: string }).code).toBe("FORCE_COMPLETE_MISSING_LINEUPS");
    expect((refused.body as { block: { reason: string } }).block.reason).toContain(second.homeTeam.name);
    const forced = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, {
      action: "forceComplete",
      acknowledge: ["FORCE_COMPLETE_MISSING_LINEUPS"],
    });
    expect(forced.status, JSON.stringify(forced.body)).toBe(200);
    const after = await driver.getRound(t.id, 1);
    expect(after.status).toBe("COMPLETED");
    const noShow = after.teamPairings!.find((tp) => tp.id === second.id)!;
    expect(noShow.boardPairings).toHaveLength(0);
    expect([noShow.homeScore, noShow.awayScore]).toEqual([0, 0]);

    // M3: round 2, both lineups of the first match, then the editor swaps home and away.
    const r2 = await driver.getRound(t.id, 2);
    const [a, b] = r2.teamPairings!.filter((tp) => tp.awayTeam);
    await both(a);
    const editor = `/api/tournaments/${t.id}/rounds/2/team-pairings`;
    const swap = await driver.rawRequest("PATCH", editor, {
      updates: [
        { teamPairingId: a.id, homeTeamId: a.awayTeam!.id, awayTeamId: a.homeTeam.id },
        { teamPairingId: b.id, homeTeamId: b.homeTeam.id, awayTeamId: b.awayTeam!.id },
      ],
    });
    expect(swap.status, JSON.stringify(swap.body)).toBe(200);
    const kept = (await driver.rawRequest("GET", `/api/tournaments/${t.id}/team-matches/${a.id}/lineups`)).body as LineupsJson;
    expect(kept.boardsBuilt).toBe(true);
    expect(kept.home!.team.id).toBe(a.awayTeam!.id);
    expect(kept.home!.lineup).not.toBeNull();
    expect(kept.away!.lineup).not.toBeNull();

    // Other teams: the two matches exchange opponents — the lineups go.
    const other = await driver.rawRequest("PATCH", editor, {
      updates: [
        { teamPairingId: a.id, homeTeamId: a.awayTeam!.id, awayTeamId: b.homeTeam.id },
        { teamPairingId: b.id, homeTeamId: a.homeTeam.id, awayTeamId: b.awayTeam!.id },
      ],
    });
    expect(other.status, JSON.stringify(other.body)).toBe(200);
    // A match given other teams is a new match: none of the round's matches
    // has a lineup or a board.
    const regrouped = (await driver.getRound(t.id, 2)).teamPairings!.filter((tp) => tp.awayTeam);
    expect(regrouped.map((m) => [m.homeTeam.id, m.awayTeam!.id])).toEqual(
      expect.arrayContaining([
        [a.awayTeam!.id, b.homeTeam.id],
        [a.homeTeam.id, b.awayTeam!.id],
      ]),
    );
    for (const m of regrouped) {
      expect(m.boardPairings).toHaveLength(0);
      const view = await driver.rawRequest("GET", `/api/tournaments/${t.id}/team-matches/${m.id}/lineups`);
      expect(view.status, JSON.stringify(view.body)).toBe(200);
      expect((view.body as LineupsJson).home!.lineup).toBeNull();
      expect((view.body as LineupsJson).away!.lineup).toBeNull();
    }
  });

  test("a team round robin outside league mode seats its members as before", async ({ driver }) => {
    const t = await driver.createTournament({ ...new TournamentBuilder().rrTeam(1).withRounds(3).build(), name: `Plain ${uniqueId()}` });
    for (let i = 1; i <= 3; i++) {
      const team = await driver.createTeam(t.id, { name: `Plain Team ${i} ${uniqueId()}` });
      const players = await driver.addPlayersBulk(t.id, [{ name: `Plain-Spieler ${i}`, ratingNational: 1800 }]);
      void players;
      const all = await driver.getPlayers(t.id);
      const p = all.find((x) => x.name === `Plain-Spieler ${i}`)!;
      await driver.assignMembers(t.id, team.id, [{ playerId: p.id, boardNumber: 1 }]);
    }
    await driver.generateRound(t.id);
    const round = await driver.getRound(t.id, 1);
    const played = round.teamPairings!.filter((tp) => tp.awayTeam);
    expect(played.length).toBe(1);
    expect(played[0].boardPairings).toHaveLength(1);
    expect(played[0].boardPairings[0].blackPlayerId).not.toBeNull();
  });
});
