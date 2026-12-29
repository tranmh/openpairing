import ExcelJS from "exceljs";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { closeStage } from "../../../helpers/stage-helpers";
import { expectBlock, postRound } from "../../../helpers/blocks";

/**
 * Mid-tournament type conversion (docs/plans/arbiter-flexibility.md, Phase 3).
 *
 * Every ordered pair of one family × rounds played 0, 1, 2. Played rounds
 * (COMPLETED) and their results stay intact; rounds paired without results
 * are deleted; the next round is paired by the NEW system
 * (`Round.pairingSystem`):
 *
 * - Swiss target: an engine round over the kept history, no rematch.
 * - Round-robin target after rounds: manual mode, the round pre-filled with
 *   pairs (team matches) that have not met yet.
 * - Knockout target after rounds: an appended knockout stage seeded from the
 *   standings (cut 4), the type stays; its first round follows. From a WAM
 *   (A9, 2026-12-13): the cut is per group (two of each of the groups A and B).
 * - Played 0: the conversion before round 1 once the unplayed round is gone —
 *   the next round is round 1 of the new system.
 * - Knockout → anything, anything → WAM after rounds: 409
 *   explained blocks with "copy" and "by hand" as ways out, nothing changed.
 *
 * Every conversion with rounds asks first (409 CONVERT_AFTER_ROUNDS) and is
 * re-sent with the acknowledgement.
 */

type Type = "SWISS" | "ROUND_ROBIN" | "WAM" | "KNOCKOUT" | "SWISS_TEAM" | "RR_TEAM" | "KNOCKOUT_TEAM";

const INDIVIDUAL: Type[] = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"];
const TEAM: Type[] = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];
const isTeam = (t: Type) => TEAM.includes(t);
const isKo = (t: Type) => t === "KNOCKOUT" || t === "KNOCKOUT_TEAM";
const isRr = (t: Type) => t === "ROUND_ROBIN" || t === "RR_TEAM";
const isSchedule = (t: Type) => isRr(t) || t === "WAM";

const pairKey = (a: string, b: string | null) => [a, b ?? "BYE"].sort().join("|");

function builderFor(type: Type) {
  const b = new TournamentBuilder();
  switch (type) {
    case "SWISS":
      return b.swiss().withRounds(5);
    case "ROUND_ROBIN":
      return b.roundRobin();
    case "WAM":
      return b.wam();
    case "KNOCKOUT":
      return b.knockout();
    case "SWISS_TEAM":
      return b.swissTeam(2).withRounds(5);
    case "RR_TEAM":
      return b.rrTeam(2);
    case "KNOCKOUT_TEAM":
      return b.knockoutTeam(2);
  }
}

/** Which team a player plays for (from the rosters of the current tournament). */
let teamOfPlayer = new Map<string, string>();

/** Eight teams of two: a team knockout has three rounds, so two can be played before converting. */
async function addTeams(driver: TournamentDriver, tid: string) {
  await driver.addPlayersBulk(tid, generatePlayers(16));
  const players = (await driver.getPlayers(tid)).sort((a, b) => a.startingRank - b.startingRank);
  for (const setup of generateTeams(8, 2, players)) {
    const team = await driver.createTeam(tid, { name: setup.name, shortName: setup.shortName });
    await driver.assignMembers(tid, team.id, setup.memberAssignments);
  }
  const teams = await driver.getTeams(tid);
  teamOfPlayer = new Map(teams.flatMap((tm) => tm.members.map((m) => [m.playerId, tm.id] as const)));
}

async function roundNumbers(driver: TournamentDriver, tid: string): Promise<number[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}`);
  const rounds = (res.body as { roundsList: { roundNumber: number; status: string }[] }).roundsList;
  return rounds.filter((r) => r.status !== "PENDING").map((r) => r.roundNumber).sort((a, b) => a - b);
}

/** Enter a decisive result on every open game of the round (team: the home team wins each board). */
async function play(driver: TournamentDriver, tid: string, n: number) {
  const round = await driver.getRound(tid, n);
  if ((round.teamPairings ?? []).length > 0) {
    const results: { boardPairingId: string; result: string }[] = [];
    for (const tp of round.teamPairings ?? []) {
      if (!tp.awayTeam) continue;
      for (const bp of tp.boardPairings) {
        if (bp.blackPlayerId === null || bp.result !== "NOT_PLAYED") continue;
        const homeIsWhite = teamOfPlayer.get(bp.whitePlayerId) === tp.homeTeam.id;
        results.push({ boardPairingId: bp.id, result: homeIsWhite ? "WHITE_WIN" : "BLACK_WIN" });
      }
    }
    if (results.length > 0) await driver.submitBoardResults(tid, n, results);
    return;
  }
  const open = (round.pairings ?? []).filter((p) => p.result === "NOT_PLAYED");
  if (open.length > 0) await driver.submitResults(tid, n, allWhiteWins(open));
}

/** `played` completed rounds, then a round paired without results. */
async function setup(driver: TournamentDriver, type: Type, played: number) {
  const t = await driver.createTournament(builderFor(type).build());
  if (isTeam(type)) {
    await addTeams(driver, t.id);
  } else {
    await driver.addPlayersBulk(t.id, generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }));
  }
  for (let n = 1; n <= played + 1; n++) {
    if (!(await roundNumbers(driver, t.id)).includes(n)) {
      const res = await postRound(driver, t.id, { force: n === 1 });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
    if (n <= played) await play(driver, t.id, n);
  }
  return t.id;
}

/** Every game of the round: who played whom, and the result. */
async function snapshot(driver: TournamentDriver, tid: string, n: number): Promise<string[]> {
  const round = await driver.getRound(tid, n);
  const games = [
    ...(round.pairings ?? []).map((p) => `${p.whitePlayerId}-${p.blackPlayerId}-${p.result}`),
    ...(round.teamPairings ?? []).flatMap((tp) =>
      tp.boardPairings.map((bp) => `${tp.homeTeam.id}/${bp.whitePlayerId}-${bp.blackPlayerId}-${bp.result}`),
    ),
  ];
  return games.sort();
}

/** Pairs (players, or teams for a team round) that met in the given rounds. */
async function metPairs(driver: TournamentDriver, tid: string, rounds: number[]): Promise<Set<string>> {
  const met = new Set<string>();
  for (const n of rounds) {
    const round = await driver.getRound(tid, n);
    for (const p of round.pairings ?? []) if (p.blackPlayerId) met.add(pairKey(p.whitePlayerId, p.blackPlayerId));
    for (const tp of round.teamPairings ?? []) if (tp.awayTeam) met.add(pairKey(tp.homeTeam.id, tp.awayTeam.id));
  }
  return met;
}

function pairsOf(round: RoundData): string[] {
  return [
    ...(round.pairings ?? []).filter((p) => p.blackPlayerId).map((p) => pairKey(p.whitePlayerId, p.blackPlayerId)),
    ...(round.teamPairings ?? []).filter((tp) => tp.awayTeam).map((tp) => pairKey(tp.homeTeam.id, tp.awayTeam!.id)),
  ];
}

function convertBody(from: Type, to: Type, played: number, ack: boolean) {
  return {
    action: "convertType",
    targetType: to,
    ...(played > 0 && isKo(to) ? { cutSize: 4 } : {}),
    ...(played > 0 && !isKo(to) ? { totalRounds: played + 3 } : {}),
    ...(ack ? { acknowledge: ["CONVERT_AFTER_ROUNDS"] } : {}),
  };
}

/** What the Phase 3 table says for a pair once `played` rounds were played. */
function refusalOf(from: Type, to: Type, played: number): string | null {
  if (played === 0) return null;
  if (isKo(from)) return "CONVERT_FROM_KNOCKOUT";
  if (to === "WAM") return "CONVERT_TO_WAM";
  return null;
}

function pairs(): [Type, Type][] {
  const out: [Type, Type][] = [];
  for (const family of [INDIVIDUAL, TEAM]) {
    for (const from of family) for (const to of family) if (from !== to) out.push([from, to]);
  }
  return out;
}

test.describe("convertType after rounds were played — every pair × played 0, 1, 2", () => {
  for (const [from, to] of pairs()) {
    for (const played of [0, 1, 2]) {
      test(`${from} → ${to}, ${played} played`, async ({ driver, request }) => {
        const tid = await setup(driver, from, played);
        const kept = Array.from({ length: played }, (_, i) => i + 1);
        const before = await Promise.all(kept.map((n) => snapshot(driver, tid, n)));
        const roundsBefore = await roundNumbers(driver, tid);

        // Without the acknowledgement: explained, nothing written.
        const ask = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, convertBody(from, to, played, false));
        const refusal = refusalOf(from, to, played);
        if (refusal) {
          const block = expectBlock(ask, refusal, false);
          expect(block.workarounds.map((w) => w.id)).toEqual(["copyTournament", "openPairings"]);
          const again = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, convertBody(from, to, played, true));
          expectBlock(again, refusal, false);
          expect((await driver.getTournament(tid)).type).toBe(from);
          expect(await roundNumbers(driver, tid)).toEqual(roundsBefore);
          return;
        }
        expectBlock(ask, "CONVERT_AFTER_ROUNDS", true);
        expect((ask.body as { conversion: { keptRounds: number[] } }).conversion.keptRounds).toEqual(kept);

        const res = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, convertBody(from, to, played, true));
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const conversion = (res.body as { conversion: { mode: string; deletedRounds: number[]; transitionPending?: boolean } })
          .conversion;
        expect(conversion.deletedRounds).toEqual(roundsBefore.filter((n) => n > played));

        // The played rounds and their results are intact; nothing after them.
        expect(await roundNumbers(driver, tid)).toEqual(kept);
        for (const n of kept) expect(await snapshot(driver, tid, n)).toEqual(before[n - 1]);

        const appended = played > 0 && isKo(to);
        expect((await driver.getTournament(tid)).type).toBe(appended ? from : to);
        if (appended) {
          expect(conversion.mode).toBe("append-stage");
          const stages = await driver.rawRequest("GET", `/api/tournaments/${tid}/stages`);
          const rows = (stages.body as { stages: { id: string; pairingSystem: string; status: string }[] }).stages;
          expect(rows.map((s) => s.pairingSystem)).toEqual([from, to]);
          if (conversion.transitionPending) {
            // Ties at the cut the tiebreaks cannot split: the arbiter closes
            // the first stage in the stage dialog (here: its top four).
            const blocked = await postRound(driver, tid);
            expect((blocked.body as { code?: string }).code).toBe("STAGE_TRANSITION_PENDING");
            await closeStage(request, tid, rows[0].id);
          } else {
            expect(rows[0].status).toBe("COMPLETED");
          }
        }

        // The next round is paired by the new system.
        const next = await postRound(driver, tid, { force: played === 0 });
        expect(next.status, JSON.stringify(next.body)).toBe(201);
        const nextRound = await driver.getRound(tid, played + 1);
        expect((nextRound as RoundData & { pairingSystem?: string }).pairingSystem).toBe(to);
        const nextPairs = pairsOf(nextRound);
        if (played > 0 && !isKo(to)) {
          // Swiss and round robin never repeat a game (a knockout after a
          // qualifier may: its pairings follow the seeds).
          const met = await metPairs(driver, tid, kept);
          for (const p of nextPairs) expect(met.has(p), `rematch ${p}`).toBe(false);
        }
        if (appended) {
          // The cut: the best 4 of the standings — two bracket matches.
          expect(nextPairs).toHaveLength(2);
        } else if (played > 0 && isRr(to)) {
          // Round robin by hand: the round is pre-filled.
          expect(nextPairs.length).toBeGreaterThan(0);
        } else if (played === 0 && isSchedule(to)) {
          // Back before round 1: the whole schedule of the new system.
          expect((await roundNumbers(driver, tid)).length).toBeGreaterThan(1);
        }
      });
    }
  }
});

test.describe("Saturday: round robin → Swiss after two rounds", () => {
  test("rounds 1–2 intact, standings unchanged, round 3 a Swiss pairing with no rematch; TRF and Excel export it", async ({
    driver,
    request,
  }) => {
    const tid = await setup(driver, "ROUND_ROBIN", 2);
    const standingsBefore = await driver.getStandings(tid);
    const before = [await snapshot(driver, tid, 1), await snapshot(driver, tid, 2)];

    const res = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "SWISS",
      totalRounds: 5,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      type: "SWISS",
      rounds: 5,
      conversion: { mode: "in-place", keptRounds: [1, 2], deletedRounds: [3, 4, 5, 6, 7] },
    });

    // The conversion itself does not change the standings.
    const standingsAfter = await driver.getStandings(tid);
    expect(standingsAfter.map((s) => [s.name, s.score, s.rank])).toEqual(
      standingsBefore.map((s) => [s.name, s.score, s.rank]),
    );
    // "This round will be paired as: Swiss" right away.
    const readiness = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/next/readiness`);
    expect(readiness.body).toMatchObject({ pairingSystem: "SWISS", nextRoundNumber: 3 });

    const r3 = await postRound(driver, tid);
    expect(r3.status, JSON.stringify(r3.body)).toBe(201);
    const round3 = await driver.getRound(tid, 3);
    expect((round3 as RoundData & { pairingSystem?: string }).pairingSystem).toBe("SWISS");
    const met = await metPairs(driver, tid, [1, 2]);
    for (const p of pairsOf(round3)) expect(met.has(p), `rematch ${p}`).toBe(false);
    expect(await snapshot(driver, tid, 1)).toEqual(before[0]);
    expect(await snapshot(driver, tid, 2)).toEqual(before[1]);
    const r1 = await driver.getRound(tid, 1);
    expect((r1 as RoundData & { pairingSystem?: string }).pairingSystem).toBe("ROUND_ROBIN");

    await play(driver, tid, 3);

    // TRF of the mixed history: a Swiss file with three played rounds per player.
    const trf = await driver.exportTrf(tid);
    expect(trf).toMatch(/^092 .*Swiss/m);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001 "));
    expect(playerLines).toHaveLength(8);
    for (const line of playerLines) {
      const results = line.slice(91).trim().split(/\s{2,}/).filter((s) => s.length > 0);
      expect(results.length, line).toBeGreaterThanOrEqual(3);
    }

    // Excel of the mixed history: the standings after round 3 list every player.
    const xlsx = await request.get(`/api/tournaments/${tid}/export/excel?type=standings&round=3`);
    expect(xlsx.status(), await xlsx.text()).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(await xlsx.body()).buffer);
    const text = workbook.worksheets.flatMap((s) => s.getSheetValues().map((r) => JSON.stringify(r))).join("\n");
    for (const s of standingsAfter) expect(text).toContain(s.name);
  });
});

test.describe("convertType after rounds — refusals and their ways out", () => {
  test("a round in progress: CONVERT_ROUND_IN_PROGRESS — finish, force-complete or delete it", async ({ driver }) => {
    const tid = await setup(driver, "ROUND_ROBIN", 1);
    const r2 = await driver.getRound(tid, 2);
    await driver.submitResults(tid, 2, allWhiteWins((r2.pairings ?? []).slice(0, 1)));
    const res = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "SWISS",
      acknowledge: ["CONVERT_AFTER_ROUNDS", "CONVERT_ROUND_IN_PROGRESS"],
    });
    const block = expectBlock(res, "CONVERT_ROUND_IN_PROGRESS", false);
    expect(block.workarounds.map((w) => w.id)).toEqual(["enterResults", "forceCompleteRound", "deleteRound", "openPairings"]);
    expect((await driver.getTournament(tid)).type).toBe("ROUND_ROBIN");
  });

  test("an appended knockout stage makes a pipeline: a second conversion answers CONVERT_MULTI_STAGE", async ({ driver }) => {
    const tid = await setup(driver, "SWISS", 2);
    const first = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "KNOCKOUT",
      cutSize: 4,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const again = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    const block = expectBlock(again, "CONVERT_MULTI_STAGE", false);
    expect(block.workarounds.map((w) => w.id)).toEqual(["openSettings", "copyTournament"]);
  });

  test("a missing cut or a total that leaves no round to play: 400 with the reason", async ({ driver }) => {
    const tid = await setup(driver, "SWISS", 2);
    const noCut = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "KNOCKOUT",
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(noCut.status).toBe(400);
    expect(noCut.body).toMatchObject({ code: "CUT_SIZE_REQUIRED" });
    const rr = await setup(driver, "ROUND_ROBIN", 2);
    const tooSmall = await driver.rawRequest("PUT", `/api/tournaments/${rr}`, {
      action: "convertType",
      targetType: "SWISS",
      totalRounds: 2,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(tooSmall.status).toBe(400);
    expect(tooSmall.body).toMatchObject({ code: "TOTAL_ROUNDS_TOO_SMALL" });
  });
});

test.describe("round deletion after a conversion", () => {
  test("Swiss → round robin: rounds go one at a time, latest first — the Swiss rounds stay", async ({ driver }) => {
    const tid = await setup(driver, "SWISS", 2);
    const before = [await snapshot(driver, tid, 1), await snapshot(driver, tid, 2)];
    const res = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
      action: "convertType",
      targetType: "ROUND_ROBIN",
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await postRound(driver, tid)).status).toBe(201);

    const middle = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/2`);
    expect(middle.status).toBe(400);
    const latest = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/3`);
    expect(latest.status, JSON.stringify(latest.body)).toBe(200);
    expect(latest.body).toMatchObject({ scope: "single" });
    expect(await roundNumbers(driver, tid)).toEqual([1, 2]);
    expect([await snapshot(driver, tid, 1), await snapshot(driver, tid, 2)]).toEqual(before);
  });

  test("a round-robin schedule with results: deleting it is explained and accepted with a backup", async ({ driver }) => {
    const tid = await setup(driver, "ROUND_ROBIN", 1);
    const ask = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/2`);
    expectBlock(ask, "DELETE_SCHEDULE_WITH_RESULTS", true);
    expect((await roundNumbers(driver, tid)).length).toBe(7);
    const accepted = await driver.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/2?ack=DELETE_SCHEDULE_WITH_RESULTS`);
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(accepted.body).toMatchObject({ scope: "package" });
    expect(await roundNumbers(driver, tid)).toEqual([]);
  });
});
