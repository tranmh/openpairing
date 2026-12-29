import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { expectBlock, postRound, type RawResponse } from "../../../helpers/blocks";

/**
 * The hand-made round for all seven types (docs/plans/arbiter-flexibility.md,
 * Phase 2): whatever stops automatic generation, the arbiter creates the next
 * round by hand (POST /rounds?manual=1), fills it (PATCH …/pairings or PATCH
 * …/team-pairings), results are entered, and the tournament goes on — the
 * FOLLOWING round is generated automatically and is correct.
 *
 * "Automatic generation fails" is the block path, not a stubbed engine: an
 * unfinished round (PREVIOUS_ROUND_INCOMPLETE, class ii for the engine, class i
 * for a round made by hand) or a finished round-robin / WAM schedule
 * (SCHEDULE_ALREADY_GENERATED, likewise). The engine-failure block itself is
 * pinned by the unit and route tests (ENGINE_FAILED offers pairManually).
 *
 * Per type, what "the following round is correct" means:
 * - SWISS, SWISS_TEAM: the next engine round respects the history of the round
 *   made by hand (no rematch; with 4 teams the only unplayed pairs remain).
 * - ROUND_ROBIN, RR_TEAM, WAM: the extra round appended after the schedule is
 *   scored in the standings. There is no automatic round after a finished
 *   schedule (asserted: the next POST answers the explained schedule block).
 * - KNOCKOUT single elimination: the winners of the round made by hand meet in
 *   the next, automatic round.
 * - KNOCKOUT double elimination (SINGLE_FINAL and BRACKET_RESET): winner- and
 *   loser-bracket rounds made by hand; the dispatcher then pairs the winner-
 *   bracket loser with the loser-bracket winner, and the grand final follows.
 * - KNOCKOUT_TEAM (single elimination only — double elimination is refused for
 *   teams): the final made by hand decides the bracket; the next automatic
 *   step crowns its winner.
 */

const KO_MANUAL = { koTiebreakPolicy: "MANUAL" };
/** A finished schedule also completes the tournament: both blocks are accepted for the extra round. */
const SCHEDULE_ACKS = ["TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED"];

/** A 201 answer: the round (knockout advancement answers a list of the rounds it created: the first). */
function created(res: RawResponse): RoundData {
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (Array.isArray(res.body) ? res.body[0] : res.body) as RoundData;
}

async function patchPairings(driver: TournamentDriver, tid: string, round: number, body: unknown) {
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${round}/pairings`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as RoundData;
}

async function patchTeamPairings(driver: TournamentDriver, tid: string, round: number, body: unknown) {
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${round}/team-pairings`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as RoundData;
}

const pairKey = (a: string, b: string) => [a, b].sort().join("|");

/** A perfect matching of `ids` avoiding `forbidden` pairs (small fields: backtracking). */
function matchAvoiding(ids: string[], forbidden: Set<string>): [string, string][] | null {
  if (ids.length === 0) return [];
  const [first, ...rest] = ids;
  for (const other of rest) {
    if (forbidden.has(pairKey(first, other))) continue;
    const tail = matchAvoiding(rest.filter((x) => x !== other), forbidden);
    if (tail) return [[first, other], ...tail];
  }
  return null;
}

function gamesOf(round: RoundData) {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId !== null);
}

async function addTeams(driver: TournamentDriver, tid: string, teamCount: number, boards: number) {
  await driver.addPlayersBulk(tid, generatePlayers(teamCount * boards));
  const players = (await driver.getPlayers(tid)).sort((a, b) => a.startingRank - b.startingRank);
  for (const setup of generateTeams(teamCount, boards, players)) {
    const team = await driver.createTeam(tid, { name: setup.name, shortName: setup.shortName });
    await driver.assignMembers(tid, team.id, setup.memberAssignments);
  }
  const teams = (await driver.getTeams(tid)).sort((a, b) => a.startingRank - b.startingRank);
  teamOfPlayer = new Map(teams.flatMap((tm) => tm.members.map((m) => [m.playerId, tm.id] as const)));
  return teams;
}

/** Which team a player plays for (from the rosters). */
let teamOfPlayer = new Map<string, string>();

/** Board results for every open board of the given matches: the home team wins each board. */
function homeWins(round: RoundData, matchFilter: (homeId: string) => boolean = () => true) {
  const out: { boardPairingId: string; result: string }[] = [];
  for (const tp of round.teamPairings ?? []) {
    if (!tp.awayTeam || !matchFilter(tp.homeTeam.id)) continue;
    for (const bp of tp.boardPairings) {
      if (bp.blackPlayerId === null || bp.result !== "NOT_PLAYED") continue;
      const homeIsWhite = teamOfPlayer.get(bp.whitePlayerId) === tp.homeTeam.id;
      out.push({ boardPairingId: bp.id, result: homeIsWhite ? "WHITE_WIN" : "BLACK_WIN" });
    }
  }
  return out;
}

test.describe("A round made by hand, then the tournament goes on automatically", () => {
  test("SWISS: unfinished round → round by hand → next engine round respects its history", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, generatePlayers(6));

    const r1 = await driver.generateRound(t.id);
    const r1Games = gamesOf(r1);
    expect(r1Games).toHaveLength(3);
    await driver.submitResults(t.id, 1, r1Games.slice(0, 2).map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })));

    // Automatic generation is refused: an engine needs every result.
    expectBlock(await postRound(driver, t.id), "PREVIOUS_ROUND_INCOMPLETE", false);
    // A round made by hand may be created anyway, once the arbiter accepts it.
    expectBlock(await postRound(driver, t.id, { manual: true }), "PREVIOUS_ROUND_INCOMPLETE", true, { ack: true });
    const r2 = created(await postRound(driver, t.id, { manual: true, ack: ["PREVIOUS_ROUND_INCOMPLETE"] }));
    expect(r2.roundNumber).toBe(2);
    expect(r2.pairings).toHaveLength(6); // one bye row per active player
    expect((r2.pairings ?? []).every((p) => p.blackPlayerId === null && p.isManual === true)).toBe(true);

    // Pair it by hand without a rematch.
    const ids = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank).map((p) => p.id);
    const played = new Set(r1Games.map((p) => pairKey(p.whitePlayerId, p.blackPlayerId!)));
    const hand = matchAvoiding(ids, played)!;
    await patchPairings(driver, t.id, 2, {
      updates: [],
      deletions: (r2.pairings ?? []).map((p) => p.id),
      additions: hand.map(([w, b], i) => ({ whitePlayerId: w, blackPlayerId: b, boardNumber: i + 1 })),
    });

    // Results: round 1's last game, then round 2.
    await driver.submitResults(t.id, 1, [{ pairingId: r1Games[2].id, result: "DRAW" }]);
    const r2Filled = await driver.getRound(t.id, 2);
    await driver.submitResults(t.id, 2, allWhiteWins(r2Filled.pairings ?? []));

    // The next round is automatic again, and no pair of rounds 1–2 meets again.
    const r3 = created(await postRound(driver, t.id));
    expect(r3.roundNumber).toBe(3);
    hand.forEach(([a, b]) => played.add(pairKey(a, b)));
    const r3Games = gamesOf(r3);
    expect(r3Games).toHaveLength(3);
    for (const g of r3Games) expect(played.has(pairKey(g.whitePlayerId, g.blackPlayerId!))).toBe(false);
  });

  test("ROUND_ROBIN: finished schedule → extra round by hand → standings include it", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().roundRobin("standard").withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    expect((await postRound(driver, t.id)).status).toBe(201);
    for (let n = 1; n <= 3; n++) {
      const round = await driver.getRound(t.id, n);
      await driver.submitResults(t.id, n, allWhiteWins(round.pairings ?? []));
    }
    const before = (await driver.getStandings(t.id)).reduce((s, r) => s + r.score, 0);
    expect(before).toBe(6);

    // The finished schedule also completed the tournament: an engine round
    // meets the schedule block (class ii), a round made by hand two blocks it
    // may accept, one after the other (the dialog's flow).
    expect((await driver.getTournament(t.id)).status).toBe("COMPLETED");
    expectBlock(await postRound(driver, t.id), "SCHEDULE_ALREADY_GENERATED", false);
    expectBlock(await postRound(driver, t.id, { manual: true }), "TOURNAMENT_COMPLETED", true, { ack: true });
    expectBlock(await postRound(driver, t.id, { manual: true, ack: ["TOURNAMENT_COMPLETED"] }), "SCHEDULE_ALREADY_GENERATED", true, { ack: true });
    const r4 = created(await postRound(driver, t.id, { manual: true, ack: SCHEDULE_ACKS }));
    expect(r4.roundNumber).toBe(4);
    expect(r4.pairings).toEqual([]);
    expect((await driver.getTournament(t.id)).status).toBe("IN_PROGRESS");
    expect((await driver.getTournament(t.id)).rounds).toBe(4);

    const ids = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank).map((p) => p.id);
    await patchPairings(driver, t.id, 4, {
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: ids[0], blackPlayerId: ids[1], boardNumber: 1 },
        { whitePlayerId: ids[2], blackPlayerId: ids[3], boardNumber: 2 },
      ],
    });
    const filled = await driver.getRound(t.id, 4);
    await driver.submitResults(t.id, 4, allWhiteWins(filled.pairings ?? []));

    const standings = await driver.getStandings(t.id);
    expect(standings.reduce((s, r) => s + r.score, 0)).toBe(8);
    const first = standings.find((r) => r.playerId === ids[0])!;
    const second = standings.find((r) => r.playerId === ids[1])!;
    expect(first.score - second.score).toBeGreaterThanOrEqual(1);
    // No automatic round follows a finished schedule — the next one is again a round by hand.
    expectBlock(await postRound(driver, t.id), "SCHEDULE_ALREADY_GENERATED", false);
  });

  test("WAM: finished group phase → extra round by hand within the groups → group standings include it", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().wam().withRounds(3).build());
    await driver.addPlayersBulk(
      t.id,
      generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
    );
    expect((await postRound(driver, t.id)).status).toBe(201);
    for (let n = 1; n <= 3; n++) {
      const round = await driver.getRound(t.id, n);
      await driver.submitResults(t.id, n, allWhiteWins(round.pairings ?? []));
    }
    const r4 = created(await postRound(driver, t.id, { manual: true, ack: SCHEDULE_ACKS }));
    expect(r4.roundNumber).toBe(4);

    const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    const a = players.filter((p) => p.group === "A").map((p) => p.id);
    const b = players.filter((p) => p.group === "B").map((p) => p.id);
    // A game across groups counts nowhere: explained before it is saved.
    const cross = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/4/pairings`, {
      additions: [{ whitePlayerId: a[0], blackPlayerId: b[0], boardNumber: 1 }],
    });
    expectBlock(cross, "WAM_CROSS_GROUP_GAME", true, { ack: true });

    await patchPairings(driver, t.id, 4, {
      additions: [
        { whitePlayerId: a[0], blackPlayerId: a[1], boardNumber: 1 },
        { whitePlayerId: a[2], blackPlayerId: a[3], boardNumber: 2 },
        { whitePlayerId: b[0], blackPlayerId: b[1], boardNumber: 3 },
        { whitePlayerId: b[2], blackPlayerId: b[3], boardNumber: 4 },
      ],
    });
    const filled = await driver.getRound(t.id, 4);
    await driver.submitResults(t.id, 4, allWhiteWins(filled.pairings ?? []));

    const res = await driver.rawRequest("GET", `/api/tournaments/${t.id}/standings`);
    expect(res.status).toBe(200);
    const groups = (res.body as { groups: { groupName: string; completedRounds: number; standings: { rows: { score: number }[] } }[] }).groups;
    expect(groups.map((g) => g.groupName)).toEqual(["A", "B"]);
    for (const g of groups) {
      // 4 rounds × 2 games × 1 point, the extra round included.
      expect(g.standings.rows.reduce((s, r) => s + r.score, 0)).toBe(8);
      expect(g.completedRounds).toBe(4);
    }
  });

  test("KNOCKOUT single elimination: unfinished round → round by hand → its winners meet automatically", async ({ driver }) => {
    const t = await driver.createTournament({ ...new TournamentBuilder().knockout().build(), ...KO_MANUAL });
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    await driver.generateRound(t.id);
    const r1 = await driver.getRound(t.id, 1);
    const r1Games = gamesOf(r1).sort((x, y) => x.boardNumber - y.boardNumber);
    expect(r1Games).toHaveLength(4);
    await driver.submitResults(t.id, 1, r1Games.slice(0, 3).map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })));
    const [w1, w2, w3] = r1Games.slice(0, 3).map((p) => p.whitePlayerId);
    const open = r1Games[3];

    expectBlock(await postRound(driver, t.id), "PREVIOUS_ROUND_INCOMPLETE", false);
    const r2 = created(await postRound(driver, t.id, { manual: true, ack: ["PREVIOUS_ROUND_INCOMPLETE"] }));
    expect(r2).toMatchObject({ roundNumber: 2, koBracketType: "WINNER", koRoundIndex: 1 });

    // The arbiter decides the open match: its white player goes on.
    const r2Filled = await patchPairings(driver, t.id, 2, {
      additions: [
        { whitePlayerId: w1, blackPlayerId: w2, boardNumber: 1 },
        { whitePlayerId: w3, blackPlayerId: open.whitePlayerId, boardNumber: 2 },
      ],
    });
    expect((r2Filled.pairings ?? []).map((p) => [p.boardNumber, p.koBracketSlot])).toEqual([
      [1, 1],
      [2, 2],
    ]);
    await driver.submitResults(t.id, 1, [{ pairingId: open.id, result: "WHITE_WIN" }]);
    await driver.submitResults(t.id, 2, allWhiteWins(r2Filled.pairings ?? []));

    const r3 = created(await postRound(driver, t.id));
    const finals = await driver.getRound(t.id, r3.roundNumber);
    expect(finals.koBracketType).toBe("WINNER");
    expect(gamesOf(finals).map((p) => [p.whitePlayerId, p.blackPlayerId].sort())).toEqual([[w1, w3].sort()]);
  });

  test("KNOCKOUT single elimination: a round by hand that leaves a survivor out → the next round by hand too", async ({ driver }) => {
    const t = await driver.createTournament({ ...new TournamentBuilder().knockout().build(), ...KO_MANUAL });
    await driver.addPlayersBulk(t.id, generatePlayers(8));
    await driver.generateRound(t.id);
    const r1 = await driver.getRound(t.id, 1);
    await driver.submitResults(t.id, 1, allWhiteWins(r1.pairings ?? []));
    const winners = gamesOf(r1).sort((x, y) => x.boardNumber - y.boardNumber).map((p) => p.whitePlayerId);

    // Round 2 by hand with only two of the four winners.
    created(await postRound(driver, t.id, { manual: true }));
    const r2 = await patchPairings(driver, t.id, 2, {
      additions: [{ whitePlayerId: winners[0], blackPlayerId: winners[1], boardNumber: 1 }],
    });
    await driver.submitResults(t.id, 2, allWhiteWins(r2.pairings ?? []));

    const refused = expectBlock(await postRound(driver, t.id), "KO_MANUAL_LAYOUT", false);
    expect(refused).toMatchObject({ code: "KO_MANUAL_LAYOUT" });
    const readiness = await driver.rawRequest("GET", `/api/tournaments/${t.id}/rounds/next/readiness`);
    expect((readiness.body as { blocks: { code: string }[]; manual: { ready: boolean } }).blocks.map((b) => b.code)).toEqual([
      "KO_MANUAL_LAYOUT",
    ]);
    expect((readiness.body as { manual: { ready: boolean } }).manual.ready).toBe(true);
  });

  for (const grandFinalMode of ["SINGLE_FINAL", "BRACKET_RESET"] as const) {
    test(`KNOCKOUT double elimination (${grandFinalMode}): winner and loser rounds by hand → the dispatcher continues, the grand final follows`, async ({ driver }) => {
      const t = await driver.createTournament({
        ...new TournamentBuilder().knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode }).build(),
        ...KO_MANUAL,
      });
      await driver.addPlayersBulk(t.id, generatePlayers(4));
      await driver.generateRound(t.id);
      const r1 = await driver.getRound(t.id, 1);
      const [m1, m2] = gamesOf(r1).sort((x, y) => x.boardNumber - y.boardNumber);
      await driver.submitResults(t.id, 1, [{ pairingId: m1.id, result: "WHITE_WIN" }]);
      const w1 = m1.whitePlayerId;
      const l1 = m1.blackPlayerId!;
      const x = m2.whitePlayerId;
      const y = m2.blackPlayerId!;

      expectBlock(await postRound(driver, t.id), "PREVIOUS_ROUND_INCOMPLETE", false);
      // Double elimination: the side has to be named.
      const noSide = await postRound(driver, t.id, { manual: true, ack: ["PREVIOUS_ROUND_INCOMPLETE"] });
      expect(noSide.status).toBe(400);
      expect((noSide.body as { code: string }).code).toBe("KO_BRACKET_SIDE_REQUIRED");

      const wRound = created(await postRound(driver, t.id, { manual: true, bracket: "WINNER", ack: ["PREVIOUS_ROUND_INCOMPLETE"] }));
      expect(wRound).toMatchObject({ roundNumber: 2, koBracketType: "WINNER", koRoundIndex: 1 });
      const wFilled = await patchPairings(driver, t.id, 2, {
        additions: [{ whitePlayerId: w1, blackPlayerId: x, boardNumber: 1 }],
      });
      await driver.submitResults(t.id, 1, [{ pairingId: m2.id, result: "WHITE_WIN" }]);

      const lRound = created(await postRound(driver, t.id, { manual: true, bracket: "LOSER", ack: ["PREVIOUS_ROUND_INCOMPLETE"] }));
      expect(lRound).toMatchObject({ roundNumber: 3, koBracketType: "LOSER", koRoundIndex: 0 });
      const lFilled = await patchPairings(driver, t.id, 3, {
        additions: [{ whitePlayerId: l1, blackPlayerId: y, boardNumber: 1 }],
      });
      await driver.submitResults(t.id, 2, allWhiteWins(wFilled.pairings ?? [])); // w1 beats x
      await driver.submitResults(t.id, 3, allWhiteWins(lFilled.pairings ?? [])); // l1 beats y

      // Automatic again: the winner-bracket loser meets the loser-bracket winner.
      const next = await postRound(driver, t.id);
      expect(next.status, JSON.stringify(next.body)).toBe(201);
      const lr = await driver.getRound(t.id, 4);
      expect(lr.koBracketType).toBe("LOSER");
      expect(gamesOf(lr).map((p) => [p.whitePlayerId, p.blackPlayerId].sort())).toEqual([[x, l1].sort()]);
      await driver.submitResults(t.id, 4, allWhiteWins(lr.pairings ?? []));
      const lbChampion = gamesOf(lr)[0].whitePlayerId;

      // The grand final follows, between the two bracket champions.
      expect((await postRound(driver, t.id)).status).toBe(201);
      const gf = await driver.getRound(t.id, 5);
      expect(gf.koBracketType).toBe("GRAND_FINAL");
      expect(gamesOf(gf).map((p) => [p.whitePlayerId, p.blackPlayerId].sort())).toEqual([[w1, lbChampion].sort()]);
    });
  }

  test("SWISS_TEAM: unfinished round → team round by hand → next engine round pairs only teams that have not met", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    const teams = await addTeams(driver, t.id, 4, 2);
    const r1 = await driver.generateRound(t.id);
    const r1Boards = homeWins(r1);
    await driver.submitBoardResults(t.id, 1, r1Boards.slice(0, r1Boards.length - 1));

    expectBlock(await postRound(driver, t.id), "PREVIOUS_ROUND_INCOMPLETE", false);
    const r2 = created(await postRound(driver, t.id, { manual: true, ack: ["PREVIOUS_ROUND_INCOMPLETE"] }));
    expect(r2.teamPairings).toEqual([]);

    const met = new Set((r1.teamPairings ?? []).filter((tp) => tp.awayTeam).map((tp) => pairKey(tp.homeTeam.id, tp.awayTeam!.id)));
    const hand = matchAvoiding(teams.map((tm) => tm.id), met)!;
    const filled = await patchTeamPairings(driver, t.id, 2, {
      additions: hand.map(([h, a], i) => ({ homeTeamId: h, awayTeamId: a, position: i + 1 })),
    });
    expect(filled.teamPairings).toHaveLength(2);
    for (const tp of filled.teamPairings ?? []) expect(tp.boardPairings).toHaveLength(2);

    await driver.submitBoardResults(t.id, 1, [r1Boards[r1Boards.length - 1]]);
    await driver.submitBoardResults(t.id, 2, homeWins(filled));

    const r3 = created(await postRound(driver, t.id));
    hand.forEach(([h, a]) => met.add(pairKey(h, a)));
    const r3Pairs = (r3.teamPairings ?? []).filter((tp) => tp.awayTeam).map((tp) => pairKey(tp.homeTeam.id, tp.awayTeam!.id));
    expect(r3Pairs).toHaveLength(2);
    for (const k of r3Pairs) expect(met.has(k)).toBe(false);
  });

  test("RR_TEAM: finished schedule → team round by hand → team standings include it", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().rrTeam(2).withRounds(3).build());
    const teams = await addTeams(driver, t.id, 4, 2);
    expect((await postRound(driver, t.id)).status).toBe(201);
    for (let n = 1; n <= 3; n++) {
      await driver.submitBoardResults(t.id, n, homeWins(await driver.getRound(t.id, n)));
    }
    const matchPoints = async () =>
      (await driver.getStandings(t.id)).reduce((s, r) => s + Number((r as { matchPoints?: number }).matchPoints ?? 0), 0);
    expect(await matchPoints()).toBe(12);

    expectBlock(await postRound(driver, t.id), "SCHEDULE_ALREADY_GENERATED", false);
    const r4 = created(await postRound(driver, t.id, { manual: true, ack: SCHEDULE_ACKS }));
    expect(r4.roundNumber).toBe(4);
    const filled = await patchTeamPairings(driver, t.id, 4, {
      additions: [
        { homeTeamId: teams[0].id, awayTeamId: teams[1].id },
        { homeTeamId: teams[2].id, awayTeamId: teams[3].id },
      ],
    });
    await driver.submitBoardResults(t.id, 4, homeWins(filled));
    expect(await matchPoints()).toBe(16);
  });

  test("KNOCKOUT_TEAM: unfinished round → final by hand → the next automatic step crowns its winner", async ({ driver }) => {
    const t = await driver.createTournament({ ...new TournamentBuilder().knockoutTeam(2).build(), ...KO_MANUAL });
    await addTeams(driver, t.id, 4, 2);
    await driver.generateRound(t.id);
    const r1 = await driver.getRound(t.id, 1);
    const matches = (r1.teamPairings ?? []).filter((tp) => tp.awayTeam);
    expect(matches).toHaveLength(2);
    const [first, second] = matches;
    // The first match is decided, the second has one board open.
    await driver.submitBoardResults(t.id, 1, homeWins(r1, (h) => h === first.homeTeam.id));
    const secondBoards = homeWins(r1, (h) => h === second.homeTeam.id);
    await driver.submitBoardResults(t.id, 1, secondBoards.slice(0, 1));

    expectBlock(await postRound(driver, t.id), "PREVIOUS_ROUND_INCOMPLETE", false);
    const r2 = created(await postRound(driver, t.id, { manual: true, ack: ["PREVIOUS_ROUND_INCOMPLETE"] }));
    expect(r2).toMatchObject({ roundNumber: 2, koBracketType: "WINNER", koRoundIndex: 1 });
    // The arbiter puts the home team of the open match into the final.
    const filled = await patchTeamPairings(driver, t.id, 2, {
      additions: [{ homeTeamId: first.homeTeam.id, awayTeamId: second.homeTeam.id, position: 1 }],
    });
    expect((filled.teamPairings ?? []).map((tp) => tp.koBracketSlot)).toEqual([1]);
    await driver.submitBoardResults(t.id, 1, secondBoards.slice(1));
    await driver.submitBoardResults(t.id, 2, homeWins(filled));

    const done = await postRound(driver, t.id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await driver.getTournament(t.id)).status).toBe("COMPLETED");
    const standings = await driver.getStandings(t.id);
    // KO standings name the entrant `playerId` (a team id for team brackets).
    expect(standings[0]).toMatchObject({ rank: 1, playerId: first.homeTeam.id });
  });

  test("SWISS_TEAM: a team withdrawn mid-event is not paired next round; seating it again is an explained block", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
    const teams = await addTeams(driver, t.id, 4, 2);
    const r1 = await driver.generateRound(t.id);
    await driver.submitBoardResults(t.id, 1, homeWins(r1));

    const withdrawn = teams[3];
    const res = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/teams/${withdrawn.id}`, { active: false });
    expect(res.status).toBe(200);

    const r2 = created(await postRound(driver, t.id));
    const seated = (r2.teamPairings ?? []).flatMap((tp) => [tp.homeTeam.id, tp.awayTeam?.id]);
    expect(seated).not.toContain(withdrawn.id);
    expect(seated).toHaveLength(4); // two matches' worth of slots: one match and one bye (3 teams)

    // The team pairing editor explains a withdrawn team instead of refusing bare.
    const bye = (r2.teamPairings ?? []).find((tp) => !tp.awayTeam)!;
    const attempt = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/2/team-pairings`, {
      updates: [{ teamPairingId: bye.id, homeTeamId: bye.homeTeam.id, awayTeamId: withdrawn.id }],
    });
    expectBlock(attempt, "TEAM_WITHDRAWN", true, { ack: true });
  });
});
