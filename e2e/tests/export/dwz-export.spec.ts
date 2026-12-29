import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { generateTeams } from "../../data/team-builder";
import {
  alternatingResults,
  allWhiteWins,
  teamAlternatingResults,
} from "../../data/result-generators";
import {
  runTournament,
  runTeamTournament,
  submitResultsForRounds,
  submitBoardResultsForRounds,
} from "../../helpers/tournament-runner";
import {
  expectValidDwzXml,
  expectDwzXmlValidatesAgainstSchema,
} from "../../helpers/assertions";
import type {
  TournamentDriver,
  RoundData,
  TeamPairingData,
  BoardResultEntry,
} from "../../drivers/tournament-driver";

/**
 * DWZ export (DSB Wertungsportal 2.5) — end-to-end coverage of the route's
 * DB→XML wiring across tournament types and the data-validation guards.
 *
 * The unit suite (src/lib/export/__tests__/dwz-export.test.ts) calls
 * buildDwzExport() with hand-built arrays; it never exercises the route that
 * pulls players / pairings / team-board-pairings out of Postgres and maps
 * them into the builder's inputs. These specs drive a real tournament to
 * completion through the API and then assert the exported file validates
 * against the committed XSD (keyref integrity, unique player numbers, value
 * ranges, element order) — the parts most likely to break in the wiring.
 */

/** DSB schema requires a birth year for every participant. */
function withBirthYears(
  players: Record<string, unknown>[],
  baseYear = 1980,
): Record<string, unknown>[] {
  return players.map((p, i) => ({
    ...p,
    // Mid-year date avoids any UTC/local off-by-one at year boundaries.
    birthDate: `${baseYear + (i % 30)}-06-15`,
  }));
}

/**
 * KO POST returns minimal data (no pairings); fetch the round separately.
 */
async function generateKoRound(
  driver: TournamentDriver,
  tid: string,
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

/**
 * Board results that make the HOME team win every board. Team-KO matches
 * advance on board points and a tied match (e.g. 1-1 on two boards, which
 * `teamAlternatingResults` or all-white-wins would produce under alternating
 * board colors) blocks round generation with koMatchTiedNeedsResolution.
 * Requires a playerId→teamId map because board colors alternate, so "home"
 * is not a color.
 */
function teamHomeWinsAll(
  teamPairings: TeamPairingData[],
  playerTeam: Map<string, string>,
): BoardResultEntry[] {
  const results: BoardResultEntry[] = [];
  for (const tp of teamPairings) {
    if (!tp.awayTeam) continue; // team bye — no boards
    for (const bp of tp.boardPairings) {
      if (!bp.blackPlayerId) continue;
      const whiteIsHome = playerTeam.get(bp.whitePlayerId) === tp.homeTeam.id;
      results.push({
        boardPairingId: bp.id,
        result: whiteIsHome ? "WHITE_WIN" : "BLACK_WIN",
      });
    }
  }
  return results;
}

test.describe("DWZ Export — valid files per tournament type", () => {
  test("complete Swiss tournament exports valid DWZ XML (SW)", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withLocation("Berlin")
      .withDates("2026-03-15", "2026-03-17")
      .build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(6)),
    );
    await runTournament(driver, tournament.id, 3, alternatingResults);

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    expect(dwz).toContain("<tournamentType>SW</tournamentType>");
  });

  test("complete Round-Robin tournament exports valid DWZ XML (SR)", async ({
    driver,
  }) => {
    // 4 players round-robin → 3 rounds, generated all at once.
    const config = new TournamentBuilder()
      .roundRobin()
      .withRounds(3)
      .withLocation("Hamburg")
      .withDates("2026-04-01", "2026-04-03")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("ROUND_ROBIN");

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(4)),
    );
    await driver.generateRound(tournament.id);
    await submitResultsForRounds(driver, tournament.id, 3, alternatingResults);

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    expect(dwz).toContain("<tournamentType>SR</tournamentType>");
  });

  test("complete Swiss-Team tournament exports valid DWZ XML (TW)", async ({
    driver,
  }) => {
    // Exercises the team board-pairing extraction path in the route — the
    // single most under-tested branch (board games → individual <game>s, each
    // referencing a globally-unique tournamentPlayerNumber).
    const config = new TournamentBuilder()
      .swissTeam(4)
      .withRounds(3)
      .withLocation("Köln")
      .withDates("2026-05-01", "2026-05-03")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("SWISS_TEAM");

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(16)),
    );
    const players = await driver.getPlayers(tournament.id);

    const teamSetups = generateTeams(4, 4, players);
    for (const setup of teamSetups) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(
        tournament.id,
        team.id,
        setup.memberAssignments,
      );
    }

    await runTeamTournament(driver, tournament.id, 3, teamAlternatingResults);

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    expect(dwz).toContain("<tournamentType>TW</tournamentType>");
    // All 16 board players must appear (keyref-referenced by their games).
    const playerCount = (dwz.match(/<tournamentPlayerNumber>/g) ?? []).length;
    expect(playerCount).toBe(16);
  });

  test("complete WAM tournament exports valid DWZ XML (SW)", async ({
    driver,
  }) => {
    // WAM (Wiener Ausgleichs-Modus) = round-robin within player groups; for
    // DWZ it is submitted as a Swiss-system individual tournament (SW).
    // Two groups of 4 → 3 group rounds, generated all at once (like RR).
    const config = new TournamentBuilder()
      .wam()
      .withRounds(3)
      .withLocation("Wien")
      .withDates("2026-09-01", "2026-09-03")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("WAM");

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(
        generatePlayers(8, {
          groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"],
        }),
      ),
    );
    await driver.generateRound(tournament.id);
    await submitResultsForRounds(driver, tournament.id, 3, alternatingResults);

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    expect(dwz).toContain("<tournamentType>SW</tournamentType>");
    // 2 groups × (4-player RR: 3 rounds × 2 boards) = 12 games.
    expect((dwz.match(/<game>/g) ?? []).length).toBe(12);
    expect((dwz.match(/<tournamentPlayerNumber>/g) ?? []).length).toBe(8);
  });

  test("complete Round-Robin-Team tournament exports valid DWZ XML (TR)", async ({
    driver,
  }) => {
    // 4 teams × 2 boards → 3 RR rounds, generated all at once. Exercises the
    // team board-pairing extraction path for the TR type code.
    const config = new TournamentBuilder()
      .rrTeam(2)
      .withRounds(3)
      .withLocation("Stuttgart")
      .withDates("2026-10-01", "2026-10-03")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("RR_TEAM");

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(8)),
    );
    const players = await driver.getPlayers(tournament.id);

    for (const setup of generateTeams(4, 2, players)) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(
        tournament.id,
        team.id,
        setup.memberAssignments,
      );
    }

    await driver.generateRound(tournament.id); // RR: all rounds at once
    await submitBoardResultsForRounds(
      driver,
      tournament.id,
      3,
      teamAlternatingResults,
    );

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    expect(dwz).toContain("<tournamentType>TR</tournamentType>");
    // All 8 board players appear; 3 rounds × 2 matches × 2 boards = 12 games.
    expect((dwz.match(/<tournamentPlayerNumber>/g) ?? []).length).toBe(8);
    expect((dwz.match(/<game>/g) ?? []).length).toBe(12);
  });

  test("completed Knockout-Team tournament exports valid DWZ XML (TC)", async ({
    driver,
  }) => {
    // 4 teams × 2 boards, single elimination (the only team-KO format):
    // semifinals + final = 2 rounds. The home team wins every board so each
    // match is decisive — tied team matches block advancement with a 400.
    const config = new TournamentBuilder()
      .knockoutTeam(2)
      .withRounds(2)
      .withLocation("Nürnberg")
      .withDates("2026-11-01", "2026-11-02")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("KNOCKOUT_TEAM");

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(8)),
    );
    const players = await driver.getPlayers(tournament.id);

    const playerTeam = new Map<string, string>();
    for (const setup of generateTeams(4, 2, players)) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(
        tournament.id,
        team.id,
        setup.memberAssignments,
      );
      for (const m of setup.memberAssignments) {
        playerTeam.set(m.playerId, team.id);
      }
    }

    for (let r = 1; r <= 2; r++) {
      const round = await generateKoRound(driver, tournament.id);
      await driver.submitBoardResults(
        tournament.id,
        round.roundNumber,
        teamHomeWinsAll(round.teamPairings ?? [], playerTeam),
      );
    }

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    expect(dwz).toContain("<tournamentType>TC</tournamentType>");
    // Semifinals (2 matches × 2 boards) + final (1 × 2) = 6 games.
    expect((dwz.match(/<game>/g) ?? []).length).toBe(6);
  });

  test("forfeits and a bye map to walkover scores (Swiss)", async ({
    driver,
  }) => {
    // 5 players → round 1 has two boards + one bye. Force one board to a
    // forfeit so the file mixes decisive ("1"/"0"), walkover ("+"/"-") and
    // single-sided bye (noneBlackPlayer) games — all through the real route.
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(1)
        .withLocation("Bremen")
        .withDates("2026-07-01", "2026-07-01")
        .build(),
    );
    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(5)),
    );

    const round = await driver.generateRound(tournament.id);
    const real = (round.pairings ?? []).filter((p) => p.blackPlayerId);
    expect(real.length).toBe(2);
    await driver.submitResults(tournament.id, 1, [
      { pairingId: real[0].id, result: "WHITE_WIN_FORFEIT" },
      { pairingId: real[1].id, result: "WHITE_WIN" },
    ]);

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);

    // Locate each game precisely by its player numbers (= startingRank) so a
    // forfeit regression can't hide behind the bye's "+" or another game's
    // "1" (substring-only checks were satisfiable by the wrong games).
    const players = await driver.getPlayers(tournament.id);
    const rankOf = new Map<string, number>(
      players.map((p) => [p.id, p.startingRank]),
    );
    const games = dwz.match(/<game>[\s\S]*?<\/game>/g) ?? [];
    expect(games.length).toBe(3); // forfeit + decisive + pairing-allocated bye

    const findGame = (whiteId: string, blackId: string) =>
      games.find(
        (g) =>
          g.includes(
            `<tournamentPlayerNumberWhite>${rankOf.get(whiteId)}</tournamentPlayerNumberWhite>`,
          ) &&
          g.includes(
            `<tournamentPlayerNumberBlack>${rankOf.get(blackId)}</tournamentPlayerNumberBlack>`,
          ),
      );

    // Forfeit game → exact walkover pair "+"/"-" (never rated scores).
    const forfeitGame = findGame(
      real[0].whitePlayerId,
      real[0].blackPlayerId!,
    );
    expect(forfeitGame).toBeDefined();
    expect(forfeitGame).toContain("<pointWhite>+</pointWhite>");
    expect(forfeitGame).toContain("<pointBlack>-</pointBlack>");

    // Decisive game → rated "1"/"0" (must not degrade to a walkover).
    const decisiveGame = findGame(
      real[1].whitePlayerId,
      real[1].blackPlayerId!,
    );
    expect(decisiveGame).toBeDefined();
    expect(decisiveGame).toContain("<pointWhite>1</pointWhite>");
    expect(decisiveGame).toContain("<pointBlack>0</pointBlack>");

    // The 5th player's bye is pairing-allocated with pointsForBye=1 → result
    // BYE (a FULL-point bye, not HALF_POINT_BYE — so the planned
    // half-point-bye→"0.5" scoring change does not apply here). It renders
    // as a single-sided game: noneBlackPlayer + walkover "+"/"-".
    const byeGames = games.filter((g) =>
      g.includes("<noneBlackPlayer>true</noneBlackPlayer>"),
    );
    expect(byeGames.length).toBe(1);
    expect(byeGames[0]).toContain("<pointWhite>+</pointWhite>");
    expect(byeGames[0]).toContain("<pointBlack>-</pointBlack>");

    // Whole-file walkover census: exactly two "+" on white (forfeit win +
    // full-point bye) — a third would mean a decisive game leaked into the
    // walkover path, zero or one would mean a walkover got rated.
    expect((dwz.match(/<pointWhite>\+<\/pointWhite>/g) ?? []).length).toBe(2);
  });

  test("completed Knockout tournament exports valid DWZ XML (SC)", async ({
    driver,
  }) => {
    // KO used to be rejected by a type guard; it is now exported as SC. Run an
    // 8-player single-elim bracket to a winner so every match is rated.
    const config = new TournamentBuilder()
      .knockout()
      .withRounds(3)
      .withLocation("München")
      .withDates("2026-06-01", "2026-06-02")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("KNOCKOUT");

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(8)),
    );

    for (let r = 1; r <= 3; r++) {
      const round = await generateKoRound(driver, tournament.id);
      await driver.submitResults(
        tournament.id,
        r,
        allWhiteWins(round.pairings!),
      );
    }

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    expect(dwz).toContain("<tournamentType>SC</tournamentType>");
  });
});

test.describe("DWZ Export — data-validation guards (HTTP 400)", () => {
  test("rejects a tournament with no played games", async ({ driver }) => {
    // Players + metadata present, but no rounds played → nothing to rate.
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withLocation("Berlin")
        .withDates("2026-03-15", "2026-03-17")
        .build(),
    );
    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(4)),
    );

    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/export/dwz`,
    );
    expect(res.status).toBe(400);
  });

  test("rejects when birth years are missing and names the players", async ({
    driver,
  }) => {
    // Everything valid except birth dates (generatePlayers omits them).
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(2)
        .withLocation("Berlin")
        .withDates("2026-03-15", "2026-03-16")
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await runTournament(driver, tournament.id, 2, alternatingResults);

    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/export/dwz`,
    );
    expect(res.status).toBe(400);
    // The localized per-issue detail lists the affected participants by name.
    const body = String(res.body);
    expect(body).toContain("Player 001");
  });

  test("rejects when the venue/start date is missing", async ({ driver }) => {
    // No withLocation()/withDates() → MISSING_LOCATION + MISSING_START_DATE.
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(4)),
    );
    await runTournament(driver, tournament.id, 2, alternatingResults);

    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/export/dwz`,
    );
    expect(res.status).toBe(400);
  });

  test("a fully non-Latin tournament name still gets a usable filename", async ({
    driver,
  }) => {
    // slugify() strips everything outside [a-z0-9]; a Cyrillic-only name
    // must fall back to "tournament", not the hidden dotfile ".dwz.xml".
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withName("Турнир Москва")
        .withRounds(2)
        .withLocation("Berlin")
        .withDates("2026-03-15", "2026-03-16")
        .build(),
    );
    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(4)),
    );
    await runTournament(driver, tournament.id, 2, alternatingResults);

    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/export/dwz`,
    );
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="tournament.dwz.xml"',
    );
  });
});

test.describe("DWZ Export — KO tiebreak rounds are excluded", () => {
  test("a completed KO Armageddon tiebreak round does not leak into the file", async ({
    driver,
  }) => {
    // KO ties are resolved via extra Round rows with koTiebreakStage set
    // (rapid/blitz/Armageddon time controls). Those games are NOT classical
    // and must never be reported for DWZ evaluation, even though their
    // rounds reach COMPLETED like any other.
    const config = new TournamentBuilder()
      .knockout({ gamesPerMatch: 1 })
      .withRounds(2)
      .withLocation("Dresden")
      .withDates("2026-08-01", "2026-08-02")
      .build();
    config.koTiebreakPolicy = "ARMAGEDDON";
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(4)),
    );

    // Round 1: two single-game matches — one decisive, one drawn (tied).
    const r1 = await generateKoRound(driver, tournament.id);
    const r1Real = (r1.pairings ?? []).filter((p) => p.blackPlayerId);
    expect(r1Real.length).toBe(2);
    await driver.submitResults(tournament.id, 1, [
      { pairingId: r1Real[0].id, result: "DRAW" },
      { pairingId: r1Real[1].id, result: "WHITE_WIN" },
    ]);

    // Advancing creates an ARMAGEDDON tiebreak round for the tied match.
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`,
    );
    expect(res.status).toBe(201);
    const body = res.body as {
      roundNumber: number;
      koTiebreakStage?: string | null;
    };
    expect(body.koTiebreakStage).toBe("ARMAGEDDON");

    // Complete the tiebreak round (single Armageddon game, decisive).
    const tbRound = await driver.getRound(tournament.id, body.roundNumber);
    const tbReal = (tbRound.pairings ?? []).filter((p) => p.blackPlayerId);
    expect(tbReal.length).toBe(1);
    await driver.submitResults(
      tournament.id,
      body.roundNumber,
      tbReal.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    // Only the two classical round-1 games may appear — the completed
    // tiebreak round (round 2, koTiebreakStage=ARMAGEDDON) must not.
    expect((dwz.match(/<game>/g) ?? []).length).toBe(2);
    expect(dwz).not.toContain(`<round>${body.roundNumber}</round>`);
  });
});

test.describe("DWZ Export — withdrawn players", () => {
  test("a withdrawn player who already played stays in the file", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(2)
        .withLocation("Berlin")
        .withDates("2026-03-15", "2026-03-16")
        .build(),
    );
    await driver.addPlayersBulk(
      tournament.id,
      withBirthYears(generatePlayers(6)),
    );

    // Everyone plays round 1.
    await runTournament(driver, tournament.id, 1, alternatingResults);

    const players = await driver.getPlayers(tournament.id);
    const victim = players[0];

    // Withdraw a player who already has a rated game (active toggle is the
    // canonical "withdraw" semantic, applied via PATCH).
    const patch = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/players/${victim.id}`,
      { active: false },
    );
    expect(patch.status).toBe(200);

    const dwz = await driver.exportDwz(tournament.id);
    expectValidDwzXml(dwz);
    await expectDwzXmlValidatesAgainstSchema(dwz);
    // The withdrawn player MUST NOT be dropped — DSB requires withdrawn
    // participants who played to remain in both <players> and <games>.
    expect(dwz).toContain(victim.name);
  });
});
