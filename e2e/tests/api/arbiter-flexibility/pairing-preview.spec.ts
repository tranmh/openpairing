import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { postRound, type RawResponse } from "../../../helpers/blocks";

/**
 * The pairing preview over HTTP, all seven types — knockout in its three
 * configurations (docs/plans/arbiter-flexibility.md, Phase 5):
 *
 * 1. `POST /rounds?preview=1` leaves the tournament byte-for-byte unchanged:
 *    the full backup export (rounds, pairings, players, teams, stages,
 *    settings), the audit log and the backup list are identical before and
 *    after.
 * 2. Committing it (`POST /rounds` with `previewHash` + `previewToken`)
 *    creates exactly the previewed round(s): round 1 / the whole schedule,
 *    and for the round-by-round types the next round after results too.
 * 3. A change between preview and commit answers 409 PREVIEW_STALE and
 *    writes nothing; previewing again and committing then works.
 * 4. No legal pairing (two players forbidden to meet): the preview explains
 *    ENGINE_FAILED with "pair manually" instead of failing.
 */

type Family = "individual" | "team";

interface PreviewBoard {
  boardNumber: number;
  result: string;
  whitePlayer: { id: string };
  blackPlayer: { id: string } | null;
}
interface PreviewMatch {
  homeTeam: { id: string };
  awayTeam: { id: string } | null;
  boardPairings: PreviewBoard[];
}
interface Preview {
  preview: true;
  ready: boolean;
  previewHash: string | null;
  previewToken: string | null;
  roundNumber: number | null;
  pairingSystem: string | null;
  outcome: string | null;
  blocks: Array<{ code: string; acknowledged: boolean; block: { workarounds: Array<{ id: string }> } }>;
  rounds: Array<{ roundNumber: number; pairings: PreviewBoard[]; teamPairings: PreviewMatch[] }>;
}

interface Setup {
  label: string;
  family: Family;
  build: () => Record<string, unknown>;
  /** The whole schedule at once (no second round to preview after results). */
  schedule: boolean;
  players?: () => Record<string, unknown>[];
  teams?: { count: number; boards: number };
}

const SETUPS: Setup[] = [
  { label: "SWISS", family: "individual", schedule: false, build: () => new TournamentBuilder().swiss().withRounds(4).build(), players: () => generatePlayers(7) },
  { label: "ROUND_ROBIN", family: "individual", schedule: true, build: () => new TournamentBuilder().roundRobin("standard").withRounds(5).build(), players: () => generatePlayers(5) },
  {
    label: "WAM",
    family: "individual",
    schedule: true,
    build: () => new TournamentBuilder().wam().withRounds(3).build(),
    players: () => generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
  },
  { label: "KNOCKOUT (single elimination)", family: "individual", schedule: false, build: () => new TournamentBuilder().knockout().build(), players: () => generatePlayers(6) },
  ...(["SINGLE_FINAL", "BRACKET_RESET"] as const).map(
    (grandFinalMode): Setup => ({
      label: `KNOCKOUT (double elimination, ${grandFinalMode})`,
      family: "individual",
      schedule: false,
      build: () => new TournamentBuilder().knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode }).build(),
      players: () => generatePlayers(4),
    }),
  ),
  { label: "SWISS_TEAM", family: "team", schedule: false, build: () => new TournamentBuilder().swissTeam(2).withRounds(3).build(), teams: { count: 5, boards: 2 } },
  { label: "RR_TEAM", family: "team", schedule: true, build: () => new TournamentBuilder().rrTeam(2).withRounds(3).build(), teams: { count: 3, boards: 2 } },
  { label: "KNOCKOUT_TEAM", family: "team", schedule: false, build: () => new TournamentBuilder().knockoutTeam(2).build(), teams: { count: 3, boards: 2 } },
];

async function preview(driver: TournamentDriver, tid: string): Promise<Preview> {
  const res = await postRound(driver, tid, { preview: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Preview;
}

function commit(driver: TournamentDriver, tid: string, p: Preview): Promise<RawResponse> {
  return postRound(driver, tid, { body: { previewHash: p.previewHash, previewToken: p.previewToken } });
}

/** Everything the tournament holds, as JSON: the backup export, its audit log and its backups. */
async function everything(driver: TournamentDriver, tid: string): Promise<string> {
  const backup = await driver.exportBackup(tid);
  for (const volatile of ["exportedAt", "generatedAt", "createdAt"]) delete (backup as Record<string, unknown>)[volatile];
  const audit = await driver.rawRequest("GET", `/api/tournaments/${tid}/audit`);
  const backups = await driver.rawRequest("GET", `/api/tournaments/${tid}/backups`);
  expect(audit.status).toBe(200);
  expect(backups.status).toBe(200);
  return JSON.stringify({ backup, audit: audit.body, backups: backups.body });
}

const game = (p: { boardNumber: number; result: string; whitePlayerId?: string; blackPlayerId?: string | null; whitePlayer?: { id: string } | null; blackPlayer?: { id: string } | null }) => ({
  board: p.boardNumber,
  white: p.whitePlayerId ?? p.whitePlayer?.id,
  black: p.blackPlayerId !== undefined ? p.blackPlayerId : (p.blackPlayer?.id ?? null),
  result: p.result,
});
const byBoard = <T extends { board: number; white?: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.board - b.board || String(a.white).localeCompare(String(b.white)));

/** The previewed round in a comparable shape. */
function shapeOfPreview(round: Preview["rounds"][number]) {
  return {
    roundNumber: round.roundNumber,
    games: byBoard(round.pairings.map(game)),
    matches: round.teamPairings
      .map((m) => ({ home: m.homeTeam.id, away: m.awayTeam?.id ?? null, boards: byBoard(m.boardPairings.map(game)) }))
      .sort((a, b) => a.home.localeCompare(b.home)),
  };
}

/** The created round as the round GET answers it, in the same shape. */
function shapeOfRound(round: RoundData) {
  return {
    roundNumber: round.roundNumber,
    games: byBoard((round.pairings ?? []).map((p) => game(p as never))),
    matches: (round.teamPairings ?? [])
      .map((m) => {
        const tp = m as unknown as { homeTeam: { id: string }; awayTeam: { id: string } | null; boardPairings: never[] };
        return { home: tp.homeTeam.id, away: tp.awayTeam?.id ?? null, boards: byBoard(tp.boardPairings.map(game)) };
      })
      .sort((a, b) => a.home.localeCompare(b.home)),
  };
}

async function seed(driver: TournamentDriver, setup: Setup) {
  const t = await driver.createTournament(setup.build());
  if (setup.players) await driver.addPlayersBulk(t.id, setup.players());
  if (setup.teams) {
    const { count, boards } = setup.teams;
    await driver.addPlayersBulk(t.id, generatePlayers(count * boards));
    const players = (await driver.getPlayers(t.id)).sort((a, b) => a.startingRank - b.startingRank);
    for (const team of generateTeams(count, boards, players)) {
      const created = await driver.createTeam(t.id, { name: team.name, shortName: team.shortName });
      await driver.assignMembers(t.id, created.id, team.memberAssignments);
    }
  }
  return t.id;
}

/** Results for every open game of the round: white wins every individual game; the home side every board. */
async function playRound(driver: TournamentDriver, tid: string, n: number, family: Family) {
  const round = await driver.getRound(tid, n);
  if (family === "individual") {
    const open = (round.pairings ?? []).filter((p) => p.blackPlayerId !== null && p.result === "NOT_PLAYED");
    if (open.length > 0) await driver.submitResults(tid, n, open.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })));
    return;
  }
  // The home team wins every board (colours alternate, so by team, not by colour: no level match).
  const teamOf = new Map(
    (await driver.getTeams(tid)).flatMap((tm) => tm.members.map((m) => [m.playerId, tm.id] as const)),
  );
  const boards: { boardPairingId: string; result: string }[] = [];
  for (const m of (round.teamPairings ?? []) as unknown as Array<{ homeTeam: { id: string }; awayTeam: unknown; boardPairings: Array<{ id: string; whitePlayerId: string; blackPlayerId: string | null; result: string }> }>) {
    if (!m.awayTeam) continue;
    for (const bp of m.boardPairings) {
      if (bp.blackPlayerId === null || bp.result !== "NOT_PLAYED") continue;
      boards.push({ boardPairingId: bp.id, result: teamOf.get(bp.whitePlayerId) === m.homeTeam.id ? "WHITE_WIN" : "BLACK_WIN" });
    }
  }
  if (boards.length > 0) await driver.submitBoardResults(tid, n, boards);
}

/** Preview (nothing written), commit, compare: the committed rounds are the previewed ones. */
async function previewThenCommit(driver: TournamentDriver, tid: string) {
  const before = await everything(driver, tid);
  const p = await preview(driver, tid);
  expect(await everything(driver, tid), "the preview wrote something").toBe(before);
  expect(p.ready, JSON.stringify(p.blocks)).toBe(true);
  expect(p.rounds.length).toBeGreaterThan(0);

  const res = await commit(driver, tid, p);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  for (const round of p.rounds) {
    expect(shapeOfRound(await driver.getRound(tid, round.roundNumber))).toEqual(shapeOfPreview(round));
  }
  return p;
}

test.describe("Pairing preview — every type", () => {
  for (const setup of SETUPS) {
    test(`${setup.label}: the preview writes nothing and the commit creates exactly the previewed round(s)`, async ({ driver }) => {
      const tid = await seed(driver, setup);

      const first = await previewThenCommit(driver, tid);
      if (setup.schedule) {
        expect(first.rounds.length).toBeGreaterThan(1);
        return;
      }
      expect(first.rounds.map((r) => r.roundNumber)).toEqual([1]);

      // The next round, from results.
      await playRound(driver, tid, 1, setup.family);
      const second = await previewThenCommit(driver, tid);
      expect(second.rounds[0].roundNumber).toBe(2);
    });

    test(`${setup.label}: a change between preview and commit → 409 PREVIEW_STALE, nothing written; preview again → commit`, async ({ driver }) => {
      const tid = await seed(driver, setup);
      const stale = await preview(driver, tid);
      expect(stale.ready).toBe(true);

      // A setting changes after the preview.
      await driver.updateTournament(tid, { location: "Changed after the preview" });
      const before = await everything(driver, tid);

      const refused = await commit(driver, tid, stale);
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({
        code: "PREVIEW_STALE",
        block: { code: "PREVIEW_STALE", overridable: false, workarounds: [expect.objectContaining({ id: "previewAgain" })] },
      });
      expect(await everything(driver, tid)).toBe(before);

      // The arbiter's way out: preview again, then commit.
      await previewThenCommit(driver, tid);
    });
  }

  test("committing one preview twice: the second answers PREVIEW_STALE, one round only", async ({ driver }) => {
    const tid = await seed(driver, SETUPS[0]);
    const p = await preview(driver, tid);
    expect((await commit(driver, tid, p)).status).toBe(201);
    const again = await commit(driver, tid, p);
    expect(again.status).toBe(409);
    expect((again.body as { code: string }).code).toBe("PREVIEW_STALE");
    const r2 = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/2`);
    expect(r2.status).toBe(404);
  });

  test("SWISS, no legal pairing: the preview explains ENGINE_FAILED with \"pair manually\" and writes nothing", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(2));
    const [a, b] = await driver.getPlayers(t.id);
    await driver.setForbiddenPairs(t.id, [{ player1Id: a.id, player2Id: b.id }]);
    const before = await everything(driver, t.id);

    const p = await preview(driver, t.id);

    expect(await everything(driver, t.id)).toBe(before);
    expect(p.ready).toBe(false);
    expect(p.previewHash).toBeNull();
    expect(p.blocks.map((x) => x.code)).toEqual(["ENGINE_FAILED"]);
    expect(p.blocks[0].block.workarounds.map((w) => w.id)).toContain("pairManually");
    // The way out works: a round made by hand.
    const manual = await postRound(driver, t.id, { manual: true });
    expect(manual.status, JSON.stringify(manual.body)).toBe(201);
  });

  test("an unaccepted block is reported, not accepted; with acknowledge the preview shows the state after accepting — and still writes nothing", async ({ driver }) => {
    const tid = await seed(driver, SETUPS[0]);
    // A one-round tournament whose round 1 is played: the round budget is used up.
    await driver.updateTournament(tid, { rounds: 1 });
    expect((await postRound(driver, tid)).status).toBe(201);
    await playRound(driver, tid, 1, "individual");
    const before = await everything(driver, tid);

    const blocked = await preview(driver, tid);
    expect(blocked.ready).toBe(false);
    expect(blocked.previewHash).toBeNull();
    // The played last round completed the tournament too: both are class i, neither accepted.
    expect(blocked.blocks.map((b) => [b.code, b.acknowledged]).sort()).toEqual([
      ["ROUNDS_LIMIT_REACHED", false],
      ["TOURNAMENT_COMPLETED", false],
    ]);
    const acknowledge = ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"];

    const res = await postRound(driver, tid, { preview: true, body: { acknowledge } });
    const accepted = res.body as Preview;
    expect(accepted.ready, JSON.stringify(accepted.blocks)).toBe(true);
    expect(accepted.blocks.every((b) => b.acknowledged)).toBe(true);
    expect(accepted.rounds[0].roundNumber).toBe(2);
    expect(await everything(driver, tid)).toBe(before);

    // The commit carries the same acknowledgements.
    const created = await postRound(driver, tid, {
      body: {
        acknowledge,
        previewHash: accepted.previewHash,
        previewToken: accepted.previewToken,
      },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(shapeOfRound(await driver.getRound(tid, 2))).toEqual(shapeOfPreview(accepted.rounds[0]));
  });
});
