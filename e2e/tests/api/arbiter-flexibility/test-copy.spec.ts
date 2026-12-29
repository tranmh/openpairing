import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import type { RawResponse } from "../../../helpers/blocks";
import { fillRandom, playToTheEnd, roundStatuses, testCopyWithRounds } from "../../../helpers/test-copy";

/**
 * Test copies with random results over HTTP, all seven types — knockout in
 * its three configurations (docs/plans/arbiter-flexibility.md, Phase 6):
 *
 * create → pair round 1 → test copy with rounds → loop (fill-random,
 * generate the next round) until nothing more is paired → the standings
 * load, no 5xx anywhere; the original is unchanged (its backup export and
 * backups; its audit log gains only TOURNAMENT_COPIED); the copy's public
 * and kiosk URLs answer 404; fill-random on the original answers the
 * explained, never-overridable block — whatever it acknowledges.
 *
 * Plus earlier phases on a test copy: a round robin with two rounds played,
 * copied, converted to Swiss mid-event (Phase 3), filled and paired to its end.
 */

type Family = "individual" | "team";

interface Setup {
  label: string;
  family: Family;
  build: () => Record<string, unknown>;
  players?: () => Record<string, unknown>[];
  teams?: { count: number; boards: number };
}

const SETUPS: Setup[] = [
  { label: "SWISS", family: "individual", build: () => new TournamentBuilder().swiss().withRounds(4).build(), players: () => generatePlayers(7) },
  { label: "ROUND_ROBIN", family: "individual", build: () => new TournamentBuilder().roundRobin("standard").withRounds(5).build(), players: () => generatePlayers(5) },
  {
    label: "WAM",
    family: "individual",
    build: () => new TournamentBuilder().wam().withRounds(3).build(),
    players: () => generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
  },
  { label: "KNOCKOUT (single elimination)", family: "individual", build: () => new TournamentBuilder().knockout().build(), players: () => generatePlayers(6) },
  ...(["SINGLE_FINAL", "BRACKET_RESET"] as const).map(
    (grandFinalMode): Setup => ({
      label: `KNOCKOUT (double elimination, ${grandFinalMode})`,
      family: "individual",
      build: () => new TournamentBuilder().knockout({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode }).build(),
      players: () => generatePlayers(6),
    }),
  ),
  { label: "SWISS_TEAM", family: "team", build: () => new TournamentBuilder().swissTeam(2).withRounds(3).build(), teams: { count: 5, boards: 2 } },
  { label: "RR_TEAM", family: "team", build: () => new TournamentBuilder().rrTeam(2).withRounds(3).build(), teams: { count: 4, boards: 2 } },
  { label: "KNOCKOUT_TEAM", family: "team", build: () => new TournamentBuilder().knockoutTeam(2).build(), teams: { count: 4, boards: 2 } },
];

/** How a played-out tournament stops: finished, or (small Swiss fields) no legal pairing left. */
const FINISHED = ["TOURNAMENT_COMPLETED", "SCHEDULE_ALREADY_GENERATED", "ROUNDS_LIMIT_REACHED", "ENGINE_FAILED"];

/** Every answer of the scenario: none may be a 5xx. */
async function call(driver: TournamentDriver, method: string, path: string, body?: unknown): Promise<RawResponse> {
  const res = await driver.rawRequest(method, path, body);
  expect(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).toBeLessThan(500);
  return res;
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

/** The original's data and backups (the audit log is compared separately). */
async function snapshot(driver: TournamentDriver, tid: string): Promise<string> {
  const backup = await driver.exportBackup(tid);
  for (const volatile of ["exportedAt", "generatedAt", "createdAt"]) delete (backup as Record<string, unknown>)[volatile];
  const backups = await call(driver, "GET", `/api/tournaments/${tid}/backups`);
  return JSON.stringify({ backup, backups: backups.body });
}
async function auditTypes(driver: TournamentDriver, tid: string): Promise<string[]> {
  const res = await call(driver, "GET", `/api/tournaments/${tid}/audit?limit=200`);
  return (res.body as { items: Array<{ type: string }> }).items.map((e) => e.type).sort();
}

/** The explained, never-overridable refusal of random results on a real tournament. */
async function expectFillRefused(driver: TournamentDriver, tid: string, roundNumber: number) {
  for (const [query, body] of [
    ["", {}],
    ["", { acknowledge: ["FILL_RANDOM_NOT_TEST_COPY"], breakGlass: true }],
    ["?ack=FILL_RANDOM_NOT_TEST_COPY&force=1", { overwrite: true }],
  ] as const) {
    const res = await fillRandom(driver, tid, roundNumber, { query, body });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "FILL_RANDOM_NOT_TEST_COPY",
      block: {
        code: "FILL_RANDOM_NOT_TEST_COPY",
        overridable: false,
        ack: null,
        workarounds: [expect.objectContaining({ id: "createTestCopy", kind: "link" })],
      },
    });
  }
}

test.describe("Test copy with random results — every type", () => {
  for (const setup of SETUPS) {
    test(`${setup.label}: copy with rounds, play it out with random results; the original stays untouched and refuses random results`, async ({ driver, playwright }) => {
      test.setTimeout(180_000);
      const original = await seed(driver, setup);
      const first = await call(driver, "POST", `/api/tournaments/${original}/rounds`);
      expect(first.status, JSON.stringify(first.body)).toBe(201);

      const before = await snapshot(driver, original);
      const auditBefore = await auditTypes(driver, original);

      const copyId = await testCopyWithRounds(driver, original);
      const copy = await driver.getTournament(copyId);
      expect(copy).toMatchObject({ isTestCopy: true, testCopyOfId: original, visibility: "DRAFT" });

      const end = await playToTheEnd(driver, copyId);
      expect(FINISHED, JSON.stringify(end.body)).toContain((end.body as { code?: string }).code);

      const standings = await call(driver, "GET", `/api/tournaments/${copyId}/standings`);
      expect(standings.status).toBe(200);

      // The original: unchanged, its audit log one entry longer (TOURNAMENT_COPIED).
      expect(await snapshot(driver, original)).toBe(before);
      expect(await auditTypes(driver, original)).toEqual([...auditBefore, "TOURNAMENT_COPIED"].sort());
      await expectFillRefused(driver, original, 1);

      // Never public: the copy's public pages, kiosk and public JSON are not
      // found. A page's notFound() streams with HTTP 200 app-wide (see
      // arbiter-round/public-surfaces.spec.ts), so pages are judged by the
      // not-found marker in the body, API routes by their status.
      // Anonymous visitor: a fresh request context without the arbiter's cookie.
      const slug = copy.publicSlug as string;
      const anonymous = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
      try {
        for (const path of [`/public/tournaments/${slug}`, `/public/kiosk/${slug}`, `/public/tournaments/${copyId}`]) {
          const res = await anonymous.get(path);
          expect(res.status(), path).toBeLessThan(500);
          const html = await res.text();
          expect(res.status() === 404 || html.includes("NEXT_HTTP_ERROR_FALLBACK;404"), path).toBe(true);
          expect(html, path).not.toContain(copy.name);
        }
      } finally {
        await anonymous.dispose();
      }
      for (const path of [`/api/public/tournaments/${slug}/crosstable.json`, `/api/public/tournaments/${slug}/bracket.json`]) {
        expect((await call(driver, "GET", path)).status, path).toBe(404);
      }
      // …and the public tournament list does not name it.
      const list = await call(driver, "GET", "/api/public/tournaments");
      expect(JSON.stringify(list.body)).not.toContain(copyId);
      // Publishing it is the explained TEST_COPY_NOT_PUBLIC block.
      // (The settings PUT takes the whole form, as the driver's updateTournament sends it.)
      const settings = Object.fromEntries(
        Object.entries(await driver.getTournament(copyId)).filter(([, v]) => v !== null),
      );
      const publish = await call(driver, "PUT", `/api/tournaments/${copyId}`, { ...settings, visibility: "PUBLISHED" });
      expect(publish.status).toBe(409);
      expect((publish.body as { code: string }).code).toBe("TEST_COPY_NOT_PUBLIC");
    });
  }

  test("withRounds without test: the explained COPY_ROUNDS_NEEDS_TEST block, no copy", async ({ driver }) => {
    const tid = await seed(driver, SETUPS[0]);
    const res = await call(driver, "POST", `/api/tournaments/${tid}/copy`, { withRounds: true });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "COPY_ROUNDS_NEEDS_TEST",
      block: { overridable: false, workarounds: [expect.objectContaining({ id: "createTestCopy" })] },
    });
  });

  test("earlier phases on a test copy: round robin, two rounds played, copied, converted to Swiss mid-event, filled and paired to the end", async ({ driver }) => {
    test.setTimeout(180_000);
    const original = await seed(driver, {
      label: "RR",
      family: "individual",
      build: () => new TournamentBuilder().roundRobin("standard").withRounds(5).build(),
      players: () => generatePlayers(6),
    });
    expect((await call(driver, "POST", `/api/tournaments/${original}/rounds`)).status).toBe(201);
    for (const n of [1, 2]) {
      const round = await driver.getRound(original, n);
      const open = (round.pairings ?? []).filter((p) => p.blackPlayerId !== null && p.result === "NOT_PLAYED");
      await driver.submitResults(original, n, open.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })));
    }
    const before = await snapshot(driver, original);

    const copyId = await testCopyWithRounds(driver, original);
    const convert = await call(driver, "PUT", `/api/tournaments/${copyId}`, {
      action: "convertType",
      targetType: "SWISS",
      totalRounds: 5,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(convert.status, JSON.stringify(convert.body)).toBe(200);

    const end = await playToTheEnd(driver, copyId);
    expect(FINISHED).toContain((end.body as { code?: string }).code);
    const statuses = await roundStatuses(driver, copyId);
    expect(statuses.size).toBe(5);
    expect([...statuses.values()].every((s) => s === "COMPLETED")).toBe(true);
    expect((await call(driver, "GET", `/api/tournaments/${copyId}/standings`)).status).toBe(200);

    // The original round robin is still the original round robin.
    expect(await snapshot(driver, original)).toBe(before);
    expect((await driver.getTournament(original)).type).toBe("ROUND_ROBIN");
  });
});
