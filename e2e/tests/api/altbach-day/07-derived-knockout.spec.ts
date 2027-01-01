import { writeFileSync } from "node:fs";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { expectBlock, expectBlocked, forceComplete, postRound, type BlockedBody, type RawResponse } from "../../../helpers/blocks";
import { setActive } from "../../../helpers/entrants";
import { playToTheEnd, roundStatuses, testCopyWithRounds } from "../../../helpers/test-copy";
import { sharedArbiter, tracked, type AltbachContext, type Tracked } from "../../../helpers/altbach";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { uniqueId } from "../../../helpers/unique-id";
import {
  BracketModel,
  allRounds,
  createWinnersKnockout,
  decide,
  enter,
  expectedNextPairs,
  expectedSeedOrder,
  favourite,
  groupWinners,
  keyOf,
  koRound,
  koSweep,
  matchWinner,
  matchesOf,
  pairSet,
  pairsOf,
  pid,
  postKo,
  putSettings,
  readinessOf,
  realMatches,
  registerPlayer,
  tournamentOf,
  winFor,
  type KoCtx,
  type KoRound,
} from "./07-helpers";

/**
 * Altbach ran no knockout, so one is derived from the real data: the 23 WAM
 * group winners (most points, then the direct game, then DWZ — groups C, F and
 * I are level at the top) play a "champions of the groups" knockout, an
 * individual KNOCKOUT with a 32 bracket and 9 byes (seeds 1-9 by DWZ; the two
 * unrated winners seeded last, SORT_TO_END). Results: the higher DWZ wins
 * (`favourite`), except where the arbiter day needs an upset, a draw, a
 * forfeit or a no-show.
 *
 * Four life cycles, one test each (a failure in one does not hide the
 * others): single elimination with a third-place match, single elimination
 * best of three, double elimination SINGLE_FINAL with manual seeding,
 * double elimination BRACKET_RESET. Each chains the arbiter's chaos into the
 * day (seeding, preview, settings locks, ties, forfeits, withdrawals, late
 * entrants, the pairing editor, rounds by hand, reopen, delete and
 * regenerate, a test copy played to the end, a backup imported mid-bracket
 * and played on) and ends with the knockout's closing sweep. After every
 * generated round the bracket invariants (`BracketModel.checkNewRound`):
 * nobody in two matches, nobody eliminated plays again, winner-bracket
 * rounds only unbeaten players, loser-bracket rounds only once-beaten ones,
 * the expected number of matches; single elimination also asserts the exact
 * pairs the previous results imply (`expectedNextPairs`).
 *
 * Findings are pinned as `test.fail("S07-n: …")` below the life cycles; the
 * comment above each names the request sequence, the expectation, the
 * suspected source and whether it is known.
 */

// The four life cycles (and the findings that read their state, in serial
// groups) run in parallel workers; each worker registers its own arbiter.
test.describe.configure({ mode: "parallel", retries: 0 });

let arbiter: { driver: TournamentDriver; dispose: () => Promise<void> } | null = null;
let track: Tracked | null = null;
const finished = new Map<string, KoCtx>();
const observed: Record<string, unknown> = {};

test.beforeAll(async ({ playwright }) => {
  arbiter = await sharedArbiter(playwright);
  track = tracked(arbiter.driver);
});

test.afterAll(async () => {
  await arbiter?.dispose();
  // Debugging aid: S07_OBSERVED=<file> writes what the life cycles observed.
  if (process.env.S07_OBSERVED) writeFileSync(process.env.S07_OBSERVED, JSON.stringify(observed, null, 2));
});

function note(type: string, value: unknown): void {
  observed[type] = value;
  test.info().annotations.push({ type, description: typeof value === "string" ? value : JSON.stringify(value) });
}

const t = (ctx: AltbachContext) => `/api/tournaments/${ctx.tournamentId}`;

/** Fixture keys of a list of player ids. */
const keys = (ctx: AltbachContext, ids: (string | null)[]) => ids.map((id) => keyOf(ctx, id));

/** The pairs of a round as fixture keys ("A001-A061"), for messages and notes. */
function keyPairs(ctx: AltbachContext, round: KoRound): string[] {
  return matchesOf(round).map((m) => `${m.slot}:${keyOf(ctx, m.a)}-${m.b ? keyOf(ctx, m.b) : "bye"}`);
}

/**
 * Round 1 of the 32 bracket for a seed order: seeds 1-9 have a bye, seeds
 * 10-16 meet seeds 23-17 (standard seeding, `buildBracketOrder`).
 */
function expectRoundOne(ctx: KoCtx, round: KoRound, seedKeys: string[]): void {
  const n = seedKeys.length;
  const byes = matchesOf(round).filter((m) => m.b === null);
  const games = realMatches(round);
  const byeCount = 32 - n;
  expect(byes.map((m) => keyOf(ctx, m.a)).sort(), "the top seeds have the byes").toEqual(seedKeys.slice(0, byeCount).sort());
  for (const b of byes) expect(b.games[0].result, `bye of ${keyOf(ctx, b.a)}`).toBe("BYE");
  const expected: [string, string][] = [];
  for (let s = byeCount + 1; s <= 16; s++) expected.push([pid(ctx, seedKeys[s - 1]), pid(ctx, seedKeys[32 - s])]);
  expect(pairsOf(round), "round 1: seed s meets seed 33-s").toEqual(pairSet(expected));
  expect(games).toHaveLength(n - 16);
}

/** `POST …/rounds`, expecting an explained block; returns the body. */
async function expectRoundBlocked(driver: TournamentDriver, ctx: AltbachContext, code: string, overridable = false): Promise<BlockedBody> {
  return expectBlocked(await postRound(driver, ctx.tournamentId), code, overridable);
}

/** The tied matches of a KO_MATCH_TIED answer. */
type TiedBody = BlockedBody & {
  roundNumber: number;
  tiedMatches: { slotNumber: number; whitePlayerId: string; blackPlayerId: string; bracketType?: string }[];
};

/** `POST …/rounds/{n}/resolve-tied-match`. */
function resolveTied(driver: TournamentDriver, ctx: AltbachContext, n: number, slotNumber: number, winnerId: string) {
  return driver.rawRequest("POST", `${t(ctx)}/rounds/${n}/resolve-tied-match`, { slotNumber, winnerId });
}

/** `PATCH …/rounds/{n}/pairings`. */
function editPairings(driver: TournamentDriver, ctx: AltbachContext, n: number, body: unknown) {
  return driver.rawRequest("PATCH", `${t(ctx)}/rounds/${n}/pairings`, body);
}

/** `PATCH …/rounds/{n} { action: "reopen" }`, asserted 200. */
async function reopen(driver: TournamentDriver, ctx: AltbachContext, n: number): Promise<void> {
  const res = await driver.rawRequest("PATCH", `${t(ctx)}/rounds/${n}`, { action: "reopen" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** The pairing preview (`?preview=1`). */
async function preview(driver: TournamentDriver, ctx: AltbachContext) {
  const res = await postRound(driver, ctx.tournamentId, { preview: true });
  expect(res.status, JSON.stringify(res.body).slice(0, 400)).toBe(200);
  return res.body as {
    ready: boolean;
    previewHash: string | null;
    previewToken: string | null;
    rounds: { roundNumber: number; koBracketType: string | null; pairings: { koBracketSlot: number; whitePlayer: { id: string }; blackPlayer: { id: string } | null }[] }[];
  };
}

/** Commit a preview (`{ previewHash, previewToken }`). */
function commit(driver: TournamentDriver, ctx: AltbachContext, p: { previewHash: string | null; previewToken: string | null }) {
  return postRound(driver, ctx.tournamentId, { body: { previewHash: p.previewHash, previewToken: p.previewToken } });
}

/** The unordered pairs of a preview's first round (bye rows left out). */
function previewPairs(p: Awaited<ReturnType<typeof preview>>, round = 0): string[] {
  return p.rounds[round].pairings
    .filter((x) => x.blackPlayer)
    .map((x) => [x.whitePlayer.id, x.blackPlayer!.id].sort().join("|"))
    .sort();
}

/** Seeding by hand (`PATCH …/players/seeding`). */
function seed(driver: TournamentDriver, ctx: AltbachContext, keyOrder: string[]) {
  return driver.rawRequest("PATCH", `${t(ctx)}/players/seeding`, { playerIds: keyOrder.map((k) => pid(ctx, k)) });
}

/** The players of the tournament. */
async function players(driver: TournamentDriver, ctx: AltbachContext) {
  const res = await driver.rawRequest("GET", `${t(ctx)}/players`);
  expect(res.status).toBe(200);
  return res.body as { id: string; name: string; startingRank: number; active: boolean }[];
}

/** Correct a player's DWZ (`PUT …/players/{id}` with the player's form fields). */
async function setRating(driver: TournamentDriver, ctx: AltbachContext, key: string, dwz: number) {
  const row = (await players(driver, ctx)).find((p) => p.id === pid(ctx, key))! as unknown as Record<string, unknown>;
  const body: Record<string, unknown> = { ratingNational: dwz };
  for (const f of ["name", "ratingInternational", "club", "federation", "sex", "email", "title"]) {
    if (row[f] !== null && row[f] !== undefined && row[f] !== "") body[f] = row[f];
  }
  return driver.rawRequest("PUT", `${t(ctx)}/players/${pid(ctx, key)}`, body);
}

/** Arbiter standings of a knockout: `{ entries: [{ rank, playerId }], isComplete }`. */
async function koStandings(driver: TournamentDriver, ctx: AltbachContext) {
  const res = await driver.rawRequest("GET", `${t(ctx)}/standings`);
  expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
  return res.body as { entries: { rank: number; playerId: string }[]; isComplete: boolean };
}

/** Rank per fixture key of the arbiter standings. */
async function ranksByKey(driver: TournamentDriver, ctx: AltbachContext): Promise<Record<string, number>> {
  const s = await koStandings(driver, ctx);
  return Object.fromEntries(s.entries.map((e) => [keyOf(ctx, e.playerId), e.rank]));
}

/** Public bracket JSON (`bracket.json`) and kiosk ko-bracket snapshot: the same bracket. */
async function bracketSurfaces(driver: TournamentDriver, ctx: AltbachContext) {
  const pub = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/bracket.json`);
  expect(pub.status, JSON.stringify(pub.body).slice(0, 300)).toBe(200);
  const kiosk = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/snapshot/ko-bracket`);
  expect(kiosk.status).toBe(200);
  type Bracket = {
    bracketFormat: string;
    grandFinalMode: string | null;
    rounds: { roundNumber: number; status: string; matches: { bracketSlot: number; whitePlayerName: string; blackPlayerName: string | null; result: string }[] }[];
  };
  return { pub: (pub.body as { data: Bracket }).data, kiosk: kiosk.body as Bracket };
}

/** A knockout progress table as the page shows it: round labels, and per row name, cell texts, place. */
interface ProgressTable {
  columns: string[];
  rows: { name: string; cells: string[]; rank: number }[];
}

const plainText = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

/**
 * A streamed page as the browser assembles it: React sends a late part of the
 * markup as a hidden segment (`<div hidden id="S:4">`, in a table
 * `<table hidden><tbody id="S:7">` / `<tr id="S:6">`) and moves its children
 * to the placeholder `<template id="P:4">` (`$RS("S:4","P:4")`).
 */
function assembleStreamedHtml(html: string): string {
  const segments = new Map<string, string>();
  const segment =
    /(?:<table hidden>)?<(div|table|tbody|tr|colgroup|svg)\b[^>]*\bid="S:([0-9a-z]+)"[^>]*>([\s\S]*?)<\/\1>(?:<\/table>)?<script>[^<]*?\$RS\("S:\2","P:\2"\)[^<]*<\/script>/g;
  let out = html.replace(segment, (_m, _tag: string, id: string, children: string) => {
    segments.set(id, children);
    return "";
  });
  for (let pass = 0; pass < 20 && /<template id="P:/.test(out); pass++) {
    out = out.replace(/<template id="P:([0-9a-z]+)"><\/template>/g, (m, id: string) => segments.get(id) ?? m);
  }
  return out;
}

/** The `knockout-progress-table` of a page (exactly one), parsed. */
function knockoutProgressTableOf(html: unknown, label: string): ProgressTable {
  const tables = [...assembleStreamedHtml(String(html)).matchAll(/<table\b[^>]*data-testid="knockout-progress-table"[^>]*>([\s\S]*?)<\/table>/g)];
  expect(tables.length, `${label}: one knockout progress table`).toBe(1);
  const [head, body] = tables[0][1].split(/<tbody\b/);
  const columns = [...head.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) => plainText(m[1]));
  const rows = body
    .split(/<tr\b/)
    .slice(1)
    .map((tr) => {
      const name = plainText(/<th\b[^>]*scope="row"[^>]*>([\s\S]*?)<\/th>/.exec(tr)?.[1] ?? "");
      const tds = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => plainText(m[1]));
      return { name, cells: tds.slice(1, -1), rank: Number(tds[tds.length - 1]) };
    });
  // "#", name … place: the bracket rounds in between.
  return { columns: columns.slice(2, -1), rows };
}

/**
 * F-C3: the progress table of a knockout on the reports page and on the public
 * crosstable page's progress view (asserted equal), and its Excel export (the
 * workbook's cells are compared with the page in excel-html-parity.test.tsx).
 * The e2e driver sends no locale cookie: the pages are German.
 */
async function knockoutProgress(
  driver: TournamentDriver,
  tid: string,
  slug: string,
  opts: { stageId?: string; excelFile?: RegExp } = {},
): Promise<ProgressTable> {
  const page = await driver.rawRequest("GET", `/tournaments/${tid}/reports?type=progress`);
  expect(page.status, "reports page progress").toBe(200);
  const fromPage = knockoutProgressTableOf(page.body, "reports page");
  const stage = opts.stageId ? `&stage=${opts.stageId}` : "";
  const pub = await driver.rawRequest("GET", `/public/tournaments/${slug}/crosstable?view=progress${stage}`);
  expect(pub.status, "public progress view").toBe(200);
  expect(knockoutProgressTableOf(pub.body, "public crosstable"), "public progress view = reports page").toEqual(fromPage);
  const excel = await driver.rawRequest("GET", `/api/tournaments/${tid}/export/excel?type=progress`);
  expect(excel.status, `excel progress: ${String(excel.body).slice(0, 200)}`).toBe(200);
  expect(excel.headers["content-type"]).toContain("spreadsheetml");
  expect(excel.headers["content-disposition"]).toMatch(opts.excelFile ?? /-progress\.xlsx/);
  return fromPage;
}

/** Rows in place order, places 1…n with shared places, each row empty after its `losses`-th lost match (outside `exempt` columns). */
function expectEliminatedRowsEmpty(table: ProgressTable, losses: number, exempt: string[] = []): void {
  const ranks = table.rows.map((r) => r.rank);
  expect(ranks, "rows in place order").toEqual([...ranks].sort((a, b) => a - b));
  for (const row of table.rows) {
    let lost = 0;
    row.cells.forEach((cell, i) => {
      if (exempt.includes(table.columns[i])) return;
      if (lost >= losses) expect(cell, `${row.name}: out after ${losses} lost match(es), column ${table.columns[i]}`).toBe("");
      if (cell.endsWith("verl.")) lost++;
    });
  }
}

/** Bracket surfaces show every game the arbiter's rounds hold, with the same result. */
async function expectBracketSurfacesAgree(driver: TournamentDriver, ctx: KoCtx): Promise<void> {
  const { pub, kiosk } = await bracketSurfaces(driver, ctx);
  const rounds = await allRounds(driver, ctx);
  const nameOf = new Map((await players(driver, ctx)).map((p) => [p.id, p.name]));
  const arbiterView = rounds.map((r) => ({
    roundNumber: r.roundNumber,
    games: r.pairings
      .map((p) => `${p.koBracketSlot}:${nameOf.get(p.whitePlayerId)}-${p.blackPlayerId ? nameOf.get(p.blackPlayerId) : "bye"}:${p.result}`)
      .sort(),
  }));
  for (const [label, b] of [["public bracket.json", pub], ["kiosk ko-bracket", kiosk]] as const) {
    const view = b.rounds.map((r) => ({
      roundNumber: r.roundNumber,
      games: r.matches.map((m) => `${m.bracketSlot}:${m.whitePlayerName}-${m.blackPlayerName ?? "bye"}:${m.result}`).sort(),
    }));
    expect.soft(view, `${ctx.label}: ${label} = the arbiter's rounds`).toEqual(arbiterView);
  }
}

/** A finished bracket: the champion, the runner-up and the play-off for 3rd. */
interface Podium {
  champion: string;
  runnerUp: string;
}

/**
 * Play every open round with `decide`, generate, until the bracket is decided;
 * checks each new round. Completed rounds are read once (the dev server is
 * shared and slow), open ones again after their results.
 */
async function playOn(
  driver: TournamentDriver,
  ctx: KoCtx,
  model: BracketModel,
  opts: {
    maxPasses?: number;
    /** Stop after `maxPasses` generations without an end (answers the last 201) instead of failing. */
    partial?: boolean;
    winners?: (round: KoRound) => Map<number, string> | undefined;
  } = {},
): Promise<RawResponse> {
  let last: RawResponse | null = null;
  const known = new Map<number, KoRound>();
  for (const r of await allRounds(driver, ctx)) {
    known.set(r.roundNumber, r);
    if (r.status === "COMPLETED") model.record(r);
  }
  for (let i = 0; i < (opts.maxPasses ?? 20); i++) {
    for (const [n, r] of known) {
      if (r.status === "COMPLETED") continue;
      await enter(driver, ctx, n, decide(ctx, r, { winners: opts.winners?.(r) }));
      const fresh = await koRound(driver, ctx, n);
      known.set(n, fresh);
      if (fresh.status === "COMPLETED") model.record(fresh);
    }
    const res = await postRound(driver, ctx.tournamentId);
    if (res.status !== 201) return res;
    last = res;
    const created = (Array.isArray(res.body) ? res.body : [res.body]) as { roundNumber: number }[];
    for (const c of created) {
      const r = await koRound(driver, ctx, c.roundNumber);
      model.checkNewRound(r);
      known.set(c.roundNumber, r);
    }
  }
  if (opts.partial && last) return last;
  throw new Error(`${ctx.label}: the bracket never ended`);
}

/** The single-elimination podium from the last WINNER round (the final) and the THIRD_PLACE round. */
function singleElimPodium(rounds: KoRound[]): Podium & { third: string | null; fourth: string | null } {
  const final = [...rounds].reverse().find((r) => r.koBracketType === "WINNER" && !r.koTiebreakStage)!;
  const fm = realMatches(final)[0];
  const champion = matchWinner(fm)!;
  const third = rounds.find((r) => r.koBracketType === "THIRD_PLACE");
  const tm = third ? realMatches(third)[0] : null;
  const thirdWinner = tm ? matchWinner(tm) : null;
  return {
    champion,
    runnerUp: champion === fm.a ? fm.b! : fm.a,
    third: thirdWinner,
    fourth: tm && thirdWinner ? (thirdWinner === tm.a ? tm.b : tm.a) : null,
  };
}

// ─── The field ────────────────────────────────────────────────────────────

test.describe("Altbach group winners — a derived knockout", () => {
  test("the field: 23 group winners, seeded by DWZ, the unrated two last", () => {
    const winners = groupWinners();
    expect(winners).toHaveLength(23);
    expect(winners.map((p) => p.group)).toEqual("ABCDEFGHIJKLMNOPQRSTUVW".split(""));
    // Level on points at the top of C, F and I: the direct game decided.
    expect(winners.find((p) => p.group === "C")!.key).toBe("A012");
    expect(winners.find((p) => p.group === "F")!.key).toBe("A021");
    expect(winners.find((p) => p.group === "I")!.key).toBe("A036");
    const order = expectedSeedOrder(winners);
    expect(order.slice(0, 9)).toEqual(["A001", "A005", "A012", "A014", "A021", "A018", "A031", "A026", "A036"]);
    expect(order.slice(-2)).toEqual(["A073", "A087"]);
  });

  test.describe.serial("single elimination with a third-place match", () => {
    // ─── 1. Single elimination with a third-place match ─────────────────────

    test("single elimination + third place: seeding, preview, locks, tie, flip, delete, withdrawals, forfeits, podium", async () => {
      test.setTimeout(900_000);
      const driver = track!.driver;
      const from = track!.log.length;
      const ctx = await createWinnersKnockout(driver, { thirdPlaceMatch: true, label: "single-3rd" });
      const model = new BracketModel(ctx, 1);
      const seeds = expectedSeedOrder(ctx.winners);
      const accepted: string[] = [];

      await test.step("before the start: seeding by rating, by hand, by lot — the preview shows each draw", async () => {
        const ready = await readinessOf(driver, ctx);
        expect(ready).toMatchObject({ ready: true, nextRoundNumber: 1, blocks: [] });

        // Seeding by hand needs the MANUAL method: a plain 400, nothing written.
        const notManual = await seed(driver, ctx, [...seeds].reverse());
        expect(notManual.status, JSON.stringify(notManual.body)).toBe(400);
        expect((await players(driver, ctx)).find((p) => p.id === pid(ctx, "A001"))!.startingRank).toBe(1);

        // The arbiter switches to MANUAL and hands the top seed to the B winner.
        expect((await putSettings(driver, ctx.tournamentId, { koSeedingMethod: "MANUAL" })).status).toBe(200);
        const swapped = [seeds[1], seeds[0], ...seeds.slice(2)];
        const missing = await seed(driver, ctx, swapped.slice(1));
        expect(missing.status, "a seeding without every player").toBe(400);
        const dup = await seed(driver, ctx, [...swapped.slice(0, 22), swapped[0]]);
        expect(dup.status, "a seeding with a player twice").toBe(400);
        const manual = await seed(driver, ctx, swapped);
        expect(manual.status, JSON.stringify(manual.body)).toBe(200);
        const byHand = await preview(driver, ctx);
        const slot1 = byHand.rounds[0].pairings.find((p) => p.koBracketSlot === 1)!;
        expect(keyOf(ctx, slot1.whitePlayer.id), "seed 1 by hand = A005").toBe("A005");
        expect(slot1.blackPlayer).toBeNull();

        // By lot: the preview draws; two previews may differ, nothing is written.
        expect((await putSettings(driver, ctx.tournamentId, { koSeedingMethod: "RANDOM" })).status).toBe(200);
        const lotA = await preview(driver, ctx);
        const lotB = await preview(driver, ctx);
        note("random-previews-differ", JSON.stringify(previewPairs(lotA)) !== JSON.stringify(previewPairs(lotB)));
        expect(await allRounds(driver, ctx)).toEqual([]);

        // Back to rating order: the draw is the standard 32 bracket.
        expect((await putSettings(driver, ctx.tournamentId, { koSeedingMethod: "BY_RATING" })).status).toBe(200);
        const byRating = await preview(driver, ctx);
        const r1Pairs: [string, string][] = [];
        for (let s = 10; s <= 16; s++) r1Pairs.push([pid(ctx, seeds[s - 1]), pid(ctx, seeds[32 - s])]);
        expect(previewPairs(byRating)).toEqual(pairSet(r1Pairs));
      });

      await test.step("a rating corrected after the preview: PREVIEW_STALE, preview again, commit = the preview", async () => {
        const stale = await preview(driver, ctx);
        expect((await setRating(driver, ctx, "A037", 1310)).status).toBe(200);
        const refused = expectBlocked(await commit(driver, ctx, stale), "PREVIEW_STALE", false);
        expect(refused.block.workarounds.map((w) => w.id)).toEqual(["previewAgain"]);
        expect(await allRounds(driver, ctx)).toEqual([]);
        // With 1310 A037 would take A036's bye — the arbiter restores the list rating.
        const changed = await preview(driver, ctx);
        const byeKeys = changed.rounds[0].pairings.filter((p) => !p.blackPlayer).map((p) => keyOf(ctx, p.whitePlayer.id));
        expect(byeKeys).toContain("A037");
        expect(byeKeys).not.toContain("A036");
        expect((await setRating(driver, ctx, "A037", 1282)).status).toBe(200);
        const fresh = await preview(driver, ctx);
        const res = await commit(driver, ctx, fresh);
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        const r1 = await koRound(driver, ctx, 1);
        expect(pairsOf(r1)).toEqual(previewPairs(fresh));
      });

      let r1 = await koRound(driver, ctx, 1);
      await test.step("round 1: 32 bracket, the nine top seeds have a bye, seed s meets seed 33-s", async () => {
        expectRoundOne(ctx, r1, seeds);
        model.checkNewRound(r1, 7);
        const tour = await tournamentOf(driver, ctx.tournamentId);
        expect(tour).toMatchObject({ status: "IN_PROGRESS", koTotalRounds: 5 });
      });

      await test.step("after the start: seeding, re-sorting and the bracket shape are locked; the readiness agrees", async () => {
        // BY_RATING: the seeding PATCH still answers its mode 400 first.
        const s = await seed(driver, ctx, seeds);
        note("seeding-after-start-by-rating", { status: s.status, code: (s.body as { code?: string }).code ?? null });
        expect(s.status).toBeLessThan(500);
        expect(s.status).not.toBe(200);
        const resort = await driver.rawRequest("POST", `${t(ctx)}/players/resort`, {});
        expectBlock(resort, "RESORT_SCHEDULE_BOUND", false);
        for (const change of [{ koGamesPerMatch: 2 }, { koBracketFormat: "DOUBLE_ELIMINATION" }, { koSeedingMethod: "RANDOM" }]) {
          const res = await putSettings(driver, ctx.tournamentId, change);
          const block = expectBlock(res, "KO_BRACKET_LOCKED", false, { legacy: true });
          expect(block.workarounds.map((w) => w.id)).toEqual(["resetTournament", "copyTournament"]);
        }
        expect(await tournamentOf(driver, ctx.tournamentId)).toMatchObject({
          koGamesPerMatch: 1,
          koBracketFormat: "SINGLE_ELIMINATION",
          koSeedingMethod: "BY_RATING",
        });
        // The third-place match is not part of the lock (it only adds a round after the semi-finals).
        const off = await putSettings(driver, ctx.tournamentId, { koThirdPlaceMatch: false });
        note("third-place-toggle-after-start", off.status);
        expect(off.status).toBeLessThan(500);
        expect((await putSettings(driver, ctx.tournamentId, { koThirdPlaceMatch: true })).status).toBeLessThan(500);
        expect((await tournamentOf(driver, ctx.tournamentId)).koThirdPlaceMatch).toBe(true);

        const ready = await readinessOf(driver, ctx);
        expect(ready.ready).toBe(false);
        expect(ready.blocks.map((b) => b.block.code)).toEqual(["PREVIOUS_ROUND_INCOMPLETE"]);
        await expectRoundBlocked(driver, ctx, "PREVIOUS_ROUND_INCOMPLETE");
      });

      await test.step("pairing editor on a bracket round: a player in two matches, a second game, a game with a result", async () => {
        const before = pairsOf(r1);
        const top = matchesOf(r1).find((m) => m.slot === 1)!; // A001's bye
        const game = realMatches(r1)[0];
        const twice = await editPairings(driver, ctx, 1, {
          updates: [{ pairingId: game.games[0].id, whitePlayerId: game.a, blackPlayerId: top.a, boardNumber: game.games[0].boardNumber }],
        });
        expect(twice.status, JSON.stringify(twice.body)).toBe(400);
        note("editor-player-in-two-matches", twice.body);
        const extra = await editPairings(driver, ctx, 1, {
          additions: [{ whitePlayerId: game.b, blackPlayerId: game.a, boardNumber: 40 }],
        });
        expect(extra.status, JSON.stringify(extra.body)).toBe(400);
        note("editor-too-many-games", extra.body);
        await enter(driver, ctx, 1, [winFor(game.games[0], favourite(ctx, game))]);
        const locked = await editPairings(driver, ctx, 1, {
          updates: [{ pairingId: game.games[0].id, whitePlayerId: game.b, blackPlayerId: game.a, boardNumber: game.games[0].boardNumber }],
        });
        expectBlock(locked, "PAIRING_HAS_RESULT", false);
        r1 = await koRound(driver, ctx, 1);
        expect(pairsOf(r1), "nothing written by the refused edits").toEqual(before);
      });

      await test.step("round 1 results: favourites win, A087 does not show up (forfeit)", async () => {
        const noShow = realMatches(r1).find((m) => [m.a, m.b].includes(pid(ctx, "A087")))!;
        const results = decide(ctx, r1, { slots: realMatches(r1).map((m) => m.slot).filter((s) => s !== noShow.slot) });
        results.push(winFor(noShow.games[0], pid(ctx, "A037"), true));
        await enter(driver, ctx, 1, results);
        r1 = await koRound(driver, ctx, 1);
        expect(r1.status).toBe("COMPLETED");
        expect(noShow.games[0].whitePlayerId === pid(ctx, "A037") ? "WHITE_WIN_FORFEIT" : "BLACK_WIN_FORFEIT").toBe(
          r1.pairings.find((p) => p.id === noShow.games[0].id)!.result,
        );
        model.record(r1);
      });

      let r2: KoRound;
      await test.step("preview of round 2, then the arbiter corrects a round-1 result: PREVIEW_STALE, preview again", async () => {
        const p = await preview(driver, ctx);
        expect(previewPairs(p)).toEqual(pairSet(expectedNextPairs(r1)));
        // A073 (unrated) actually beat A041: reopen, correct, round complete again.
        await reopen(driver, ctx, 1);
        const m = realMatches(r1).find((x) => [x.a, x.b].includes(pid(ctx, "A073")))!;
        await enter(driver, ctx, 1, [winFor(m.games[0], pid(ctx, "A073"))]);
        r1 = await koRound(driver, ctx, 1);
        expect(r1.status).toBe("COMPLETED");
        model.losses.clear();
        model.counted.clear();
        model.record(r1);
        expectBlocked(await commit(driver, ctx, p), "PREVIEW_STALE", false);
        const again = await preview(driver, ctx);
        expect(previewPairs(again)).toEqual(pairSet(expectedNextPairs(r1)));
        expect((await commit(driver, ctx, again)).status).toBe(201);
        r2 = await koRound(driver, ctx, 2);
        expect(r2.koBracketType).toBe("WINNER");
        expect(pairsOf(r2)).toEqual(pairSet(expectedNextPairs(r1)));
        expect(keys(ctx, realMatches(r2).flatMap((x) => [x.a, x.b]))).toContain("A073");
        model.checkNewRound(r2, 8);
      });

      await test.step("round 2: the top board is drawn — KO_MATCH_TIED; readiness and POST agree; the arbiter decides", async () => {
        const top = realMatches(r2).find((m) => m.slot === 1)!;
        expect(keys(ctx, [top.a, top.b]).sort()).toEqual(["A001", "A061"]);
        await enter(driver, ctx, 2, [
          { pairingId: top.games[0].id, result: "DRAW" },
          ...decide(ctx, r2, { slots: realMatches(r2).map((m) => m.slot).filter((s) => s !== 1) }),
        ]);
        r2 = await koRound(driver, ctx, 2);
        expect(r2.status, "a level match is settled for the round status").toBe("COMPLETED");
        const ready = await readinessOf(driver, ctx);
        const tied = (await expectRoundBlocked(driver, ctx, "KO_MATCH_TIED")) as TiedBody;
        note("readiness-on-ko-match-tied", { ready: ready.ready, blocks: ready.blocks.map((b) => b.block.code) });
        observed.singleTiedReadiness = ready;
        expect(tied.roundNumber).toBe(2);
        expect(tied.tiedMatches).toEqual([{ slotNumber: 1, whitePlayerId: top.a, blackPlayerId: top.b }]);
        expect(tied.block.workarounds.map((w) => w.id)).toEqual(["resolveTiedMatch", "pairManually"]);

        // Wrong picks are refused, nothing stored.
        expect((await resolveTied(driver, ctx, 2, 1, pid(ctx, "A005"))).status).toBe(400);
        expect((await resolveTied(driver, ctx, 2, 99, pid(ctx, "A001"))).status).toBe(404);
        // The arbiter first records A061 (Armageddon off the board), then corrects to A001.
        const first = await resolveTied(driver, ctx, 2, 1, pid(ctx, "A061"));
        expect(first.status, JSON.stringify(first.body)).toBe(200);
        const second = await resolveTied(driver, ctx, 2, 1, pid(ctx, "A001"));
        expect((second.body as { resolutions: unknown[] }).resolutions).toEqual([{ slotNumber: 1, winnerId: pid(ctx, "A001") }]);
        model.recordLoss(pid(ctx, "A061"));
        model.record(r2);
        const created = await postKo(driver, ctx);
        expect(created).toEqual([3]);
        const r3 = await koRound(driver, ctx, 3);
        expect(pairsOf(r3)).toEqual(pairSet(expectedNextPairs(r2, new Map([[1, pid(ctx, "A001")]]))));
        model.checkNewRound(r3, 4);
      });

      await test.step("reopen round 2 after round 3 exists and flip a winner: the seats in the unplayed round 3 follow", async () => {
        const r3Before = await koRound(driver, ctx, 3);
        const flip = realMatches(r2).find((m) => m.slot === 2)!;
        const oldWinner = matchWinner(flip)!;
        const newWinner = oldWinner === flip.a ? flip.b! : flip.a;
        await reopen(driver, ctx, 2);
        const changed = await driver.rawRequest("PATCH", `${t(ctx)}/rounds/2`, { results: [winFor(flip.games[0], newWinner)] });
        // Round 3 was paired from this result and is not played yet: the new winner takes the seat.
        expect(changed.status, JSON.stringify(changed.body)).toBe(200);
        const seated = new Set((await koRound(driver, ctx, 3)).pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]));
        expect(seated.has(newWinner)).toBe(true);
        // Back again: round 3 is as it was.
        if ((await koRound(driver, ctx, 2)).status === "COMPLETED") await reopen(driver, ctx, 2);
        await enter(driver, ctx, 2, [winFor(flip.games[0], oldWinner)]);
        expect(pairsOf(await koRound(driver, ctx, 3))).toEqual(pairsOf(r3Before));
        if ((await koRound(driver, ctx, 2)).status === "COMPLETED") await reopen(driver, ctx, 2);
        // A correction that keeps the winner stays free (a forfeit win, then the game result again).
        await enter(driver, ctx, 2, [winFor(flip.games[0], oldWinner, true)]);
        if ((await koRound(driver, ctx, 2)).status === "COMPLETED") await reopen(driver, ctx, 2);
        await enter(driver, ctx, 2, [winFor(flip.games[0], oldWinner)]);
        r2 = await koRound(driver, ctx, 2);
        expect(r2.status).toBe("COMPLETED");
        expect(matchWinner(realMatches(r2).find((m) => m.slot === 2)!)).toBe(oldWinner);
      });

      await test.step("delete the latest round and regenerate: the winners advance again identically", async () => {
        const before = pairsOf(await koRound(driver, ctx, 3));
        const notLatest = await driver.rawRequest("DELETE", `${t(ctx)}/rounds/2`);
        expect(notLatest.status, "a completed, not latest round").toBe(400);
        const del = await driver.rawRequest("DELETE", `${t(ctx)}/rounds/3`);
        expect(del.status, JSON.stringify(del.body)).toBe(200);
        expect((await allRounds(driver, ctx)).map((r) => r.roundNumber)).toEqual([1, 2]);
        expect((await readinessOf(driver, ctx)).ready).toBe(true);
        expect(await postKo(driver, ctx)).toEqual([3]);
        const r3 = await koRound(driver, ctx, 3);
        expect(pairsOf(r3)).toEqual(before);
        model.checkNewRound(r3, 4);
      });

      let copyId = "";
      let importedId = "";
      await test.step("mid-bracket: a test copy with rounds is played to the end; the backup is imported as a new tournament", async () => {
        copyId = await testCopyWithRounds(driver, ctx.tournamentId);
        const end = await playToTheEnd(driver, copyId);
        expectBlocked(end, "TOURNAMENT_COMPLETED", true);
        expect((await tournamentOf(driver, copyId)).status).toBe("COMPLETED");
        expect([...(await roundStatuses(driver, copyId)).values()].every((s) => s === "COMPLETED")).toBe(true);
        // The original is untouched.
        expect((await allRounds(driver, ctx)).map((r) => r.status)).toEqual(["COMPLETED", "COMPLETED", "PAIRED"]);

        const backup = await driver.rawRequest("GET", `${t(ctx)}/export/backup`);
        expect(backup.status).toBe(200);
        const imported = await driver.rawRequest("POST", "/api/tournaments/import", backup.body);
        expect(imported.status, JSON.stringify(imported.body).slice(0, 300)).toBe(201);
        importedId = (imported.body as { id: string }).id;
      });

      await test.step("withdrawals mid-bracket: a player with an open match, a player already out, reinstating", async () => {
        let r3 = await koRound(driver, ctx, 3);
        // The underdog of slot 4 withdraws before playing: the arbiter scores the forfeit.
        const m4 = realMatches(r3).find((m) => m.slot === 4)!;
        const fav = favourite(ctx, m4);
        const quitter = fav === m4.a ? m4.b! : m4.a;
        await setActive(driver, ctx.tournamentId, "players", quitter, false);
        r3 = await koRound(driver, ctx, 3);
        const stillThere = realMatches(r3).find((m) => m.slot === 4)!;
        note("withdrawn-open-match", { result: stillThere.games[0].result, paired: [stillThere.a, stillThere.b].includes(quitter) });
        // A player knocked out in round 1 withdraws (goes home), then is reinstated: the bracket does not change.
        const out = pid(ctx, "A067");
        expect(model.losses.get(out)).toBe(1);
        await setActive(driver, ctx.tournamentId, "players", out, false);
        await setActive(driver, ctx.tournamentId, "players", out, true);
        expect(pairsOf(await koRound(driver, ctx, 3))).toEqual(pairsOf(r3));
        await enter(driver, ctx, 3, [
          winFor(stillThere.games[0], fav, true),
          ...decide(ctx, r3, { slots: realMatches(r3).map((m) => m.slot).filter((s) => s !== 4) }),
        ]);
        r3 = await koRound(driver, ctx, 3);
        expect(r3.status).toBe("COMPLETED");
        model.record(r3);
        // The withdrawn player is reinstated after the forfeit loss: still out.
        await setActive(driver, ctx.tournamentId, "players", quitter, true);
      });

      await test.step("a late entrant after the bracket started: added, LATE_ENTRY_NOT_PAIRED, never paired; deletes", async () => {
        const res = await driver.rawRequest("POST", `${t(ctx)}/players`, { name: "Player Late KO", ratingNational: 1500, ratingInternational: 0 });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        const late = res.body as { id: string; notice?: { code: string; workarounds: { id: string }[] } | null };
        expect(late.notice?.code).toBe("LATE_ENTRY_NOT_PAIRED");
        // Round 1 is no longer PAIRED: no bye slot to place them in.
        expect(late.notice!.workarounds.map((w) => w.id)).toEqual(["createRoundByHand"]);
        registerPlayer(ctx, "LATE", late.id, 1500);
        // Deleting the entrant without games works; a player with games: DELETE_PLAYER_WITH_GAMES.
        const delLate = await driver.rawRequest("DELETE", `${t(ctx)}/players/${late.id}`);
        expect(delLate.status, JSON.stringify(delLate.body)).toBe(200);
        const delPlayed = await driver.rawRequest("DELETE", `${t(ctx)}/players/${pid(ctx, "A090")}`);
        const block = expectBlock(delPlayed, "DELETE_PLAYER_WITH_GAMES", false);
        expect(block.workarounds.map((w) => w.id)).toContain("withdrawPlayer");
        expect((await players(driver, ctx)).map((p) => p.id)).toContain(pid(ctx, "A090"));
      });

      await test.step("semi-finals: one double forfeit — a 0-0 match the arbiter must decide; the other a normal game", async () => {
        expect(await postKo(driver, ctx)).toEqual([4]);
        let r4 = await koRound(driver, ctx, 4);
        model.checkNewRound(r4, 2);
        const r3 = await koRound(driver, ctx, 3);
        expect(pairsOf(r4)).toEqual(pairSet(expectedNextPairs(r3)));
        const [s1, s2] = realMatches(r4);
        await enter(driver, ctx, 4, [{ pairingId: s1.games[0].id, result: "DOUBLE_FORFEIT" }, ...decide(ctx, r4, { slots: [s2.slot] })]);
        r4 = await koRound(driver, ctx, 4);
        expect(r4.status).toBe("COMPLETED");
        const tied = (await expectRoundBlocked(driver, ctx, "KO_MATCH_TIED")) as TiedBody;
        expect(tied.tiedMatches.map((m) => m.slotNumber)).toEqual([s1.slot]);
        // Both lost by forfeit: the arbiter lets the favourite through.
        const fav = favourite(ctx, s1);
        expect((await resolveTied(driver, ctx, 4, s1.slot, fav)).status).toBe(200);
        model.recordLoss(fav === s1.a ? s1.b! : s1.a);
        model.record(r4);
        const created = await postKo(driver, ctx);
        expect(created).toEqual([5, 6]);
        const final = await koRound(driver, ctx, 5);
        const third = await koRound(driver, ctx, 6);
        expect(final.koBracketType).toBe("WINNER");
        expect(third.koBracketType).toBe("THIRD_PLACE");
        expect(pairsOf(final)).toEqual(pairSet(expectedNextPairs(r4, new Map([[s1.slot, fav]]))));
        const s2Done = realMatches(r4).find((m) => m.slot === s2.slot)!;
        const semiLosers = [s1.a === fav ? s1.b! : s1.a, matchWinner(s2Done) === s2Done.a ? s2Done.b! : s2Done.a];
        expect(pairsOf(third)).toEqual(pairSet([[semiLosers[0], semiLosers[1]]]));
        model.checkNewRound(final, 1);
      });

      await test.step("final and third place: the tournament completes; generate again → TOURNAMENT_COMPLETED", async () => {
        // The third-place match: the underdog wins (a deliberate upset).
        const third = await koRound(driver, ctx, 6);
        const tm = realMatches(third)[0];
        const underdog = favourite(ctx, tm) === tm.a ? tm.b! : tm.a;
        await enter(driver, ctx, 6, [winFor(tm.games[0], underdog)]);
        await enter(driver, ctx, 5, decide(ctx, await koRound(driver, ctx, 5)));
        const done = await postRound(driver, ctx.tournamentId);
        expect(done.status, JSON.stringify(done.body)).toBe(200);
        expect((await tournamentOf(driver, ctx.tournamentId)).status).toBe("COMPLETED");

        const again = await expectRoundBlocked(driver, ctx, "TOURNAMENT_COMPLETED", true);
        expect(again.block.consequence).toBeTruthy();
        const ready = await readinessOf(driver, ctx);
        expect(ready.blocks.map((b) => b.block.code)).toEqual(["TOURNAMENT_COMPLETED"]);
        // Accepting it on a decided bracket: nothing to pair, no round written.
        const acked = await postRound(driver, ctx.tournamentId, { ack: ["TOURNAMENT_COMPLETED"] });
        note("completed-knockout-acked", { status: acked.status, body: acked.body });
        expect(acked.status).toBeLessThan(500);
        expect((await allRounds(driver, ctx)).length).toBe(6);
        // The bracket is decided: the "reopen and pair" consequence has nothing to pair; it stays COMPLETED.
        expect((await tournamentOf(driver, ctx.tournamentId)).status).toBe("COMPLETED");
      });

      await test.step("final ranking: champion, runner-up and the play-off for 3rd on every surface", async () => {
        const rounds = await allRounds(driver, ctx);
        const podium = singleElimPodium(rounds);
        const ranks = await ranksByKey(driver, ctx);
        expect(ranks[keyOf(ctx, podium.champion)]).toBe(1);
        expect(ranks[keyOf(ctx, podium.runnerUp)]).toBe(2);
        // 3rd and 4th from the third-place match (FINDING-04).
        expect(ranks[keyOf(ctx, podium.third)]).toBe(3);
        expect(ranks[keyOf(ctx, podium.fourth)]).toBe(4);
        // Earlier rounds share their places: 5-8 for the quarter-final losers, 9-16, 17-23.
        const counts = Object.values(ranks).reduce<Record<number, number>>((a, r) => ({ ...a, [r]: (a[r] ?? 0) + 1 }), {});
        expect(counts[5]).toBe(4);
        expect(counts[9]).toBe(8);
        expect(counts[17]).toBe(7);
        note("single-podium", { champion: keyOf(ctx, podium.champion), runnerUp: keyOf(ctx, podium.runnerUp), third: keyOf(ctx, podium.third), fourth: keyOf(ctx, podium.fourth), ranks });
        await expectBracketSurfacesAgree(driver, ctx);
        const { pub } = await bracketSurfaces(driver, ctx);
        expect(pub).toMatchObject({ bracketFormat: "SINGLE_ELIMINATION" });
        // The public standings / kiosk table: the score table's rows (every player listed, the points
        // of the games played), ranked by the bracket like the arbiter standings (F-A8).
        const pubStand = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/standings.json`);
        const rows = (pubStand.body as { data: { rows: { rank: number; playerId: string; score: number }[] } }).data.rows;
        expect(rows.map((r) => keyOf(ctx, r.playerId)).sort()).toEqual(Object.keys(ranks).sort());
        const kioskStand = await driver.rawRequest("GET", `/api/public/tournaments/${ctx.publicSlug}/snapshot/standings`);
        const kioskRows = (kioskStand.body as { rows: { rank: number; playerId: string; score: number }[] }).rows;
        expect(kioskRows.map((r) => [r.playerId, r.rank, r.score]), "kiosk = public standings.json").toEqual(rows.map((r) => [r.playerId, r.rank, r.score]));
        expect(Object.fromEntries(rows.map((r) => [keyOf(ctx, r.playerId), r.rank])), "public ranks = the bracket ranks").toEqual(ranks);
        observed.singlePublicRank1 = keyOf(ctx, rows.find((r) => r.rank === 1)?.playerId);
        // A prize list for places 1-4 (print view; awarded by the bracket since F-B6, see below).
        const prizes = await driver.rawRequest("PUT", `${t(ctx)}/prizes`, { prizes: [1, 2, 3, 4].map((place) => ({ place, amount: 500 - place * 100 })) });
        expect(prizes.status, JSON.stringify(prizes.body)).toBe(200);
        const prizeList = await driver.rawRequest("GET", `/tournaments/${ctx.tournamentId}/reports?type=prize-list`);
        expect(prizeList.status).toBe(200);
        expect(String(prizeList.body)).toContain(ctx.fixture.players.find((p) => p.key === keyOf(ctx, podium.champion))!.name);
        finished.set("single-3rd", ctx);
      });

      await test.step("a knockout cannot be converted: CONVERT_FROM_KNOCKOUT", async () => {
        const res = await driver.rawRequest("PUT", t(ctx), { action: "convertType", targetType: "SWISS" });
        const block = expectBlock(res, "CONVERT_FROM_KNOCKOUT", false);
        expect(block.workarounds.map((w) => w.id)).toEqual(["copyTournament", "openPairings"]);
        expect((await tournamentOf(driver, ctx.tournamentId)).type).toBe("KNOCKOUT");
      });

      await test.step("the imported mid-bracket backup plays on to the same kind of end", async () => {
        const ictx: KoCtx = { ...ctx, tournamentId: importedId, label: "single-3rd-import", publicSlug: "" };
        const importedPlayers = await players(driver, ictx);
        const idByName = new Map(importedPlayers.map((p) => [p.name, p.id]));
        ictx.playerIdByKey = new Map(ctx.winners.map((p) => [p.key, idByName.get(p.name)!]));
        ictx.keyByPlayerId = new Map([...ictx.playerIdByKey].map(([k, v]) => [v, k]));
        ictx.rating = new Map(ctx.winners.map((p) => [ictx.playerIdByKey.get(p.key)!, p.dwz ?? 0]));
        const iRounds = await allRounds(driver, ictx);
        expect(iRounds.map((r) => [r.roundNumber, r.status, r.koBracketType])).toEqual([
          [1, "COMPLETED", "WINNER"],
          [2, "COMPLETED", "WINNER"],
          [3, "PAIRED", "WINNER"],
        ]);
        // Same draw as the original at backup time (by name).
        const name = (c: KoCtx, id: string | null) => (id ? c.fixture.players.find((p) => p.key === keyOf(c, id))?.name ?? id : "bye");
        expect(matchesOf(iRounds[2]).map((m) => `${m.slot}:${name(ictx, m.a)}-${name(ictx, m.b)}`)).toEqual(
          matchesOf(await koRound(driver, ctx, 3)).map((m) => `${m.slot}:${name(ctx, m.a)}-${name(ctx, m.b)}`),
        );
        // The tie of round 2 was resolved by the arbiter before the backup: the import carries the pick.
        const imodel = new BracketModel(ictx, 1);
        for (const r of iRounds) if (r.status === "COMPLETED") imodel.record(r, r.roundNumber === 2 ? new Map([[1, ictx.playerIdByKey.get("A001")!]]) : undefined);
        const end = await playOn(driver, ictx, imodel);
        expect(end.status, JSON.stringify(end.body)).toBe(200);
        expect((await tournamentOf(driver, importedId)).status).toBe("COMPLETED");
      });

      await test.step("closing sweep", async () => {
        await koSweep(driver, ctx, { expectedOverrides: accepted });
      });
      track!.expectNoServerErrors(from);
    });

    // S07-1 (fixed, FINDING-04): single elimination with a third-place match —
    // the arbiter standings (GET /api/tournaments/{id}/standings) gave the
    // winner AND the loser of the played third-place match rank 3. The
    // knockout standings now read every bracket round
    // (src/lib/knockout/bracket-ranking.ts): 3 and 4.
    test("S07-1 (fixed): the third-place match decides 3rd and 4th in the knockout standings", async () => {
      const ctx = finished.get("single-3rd");
      test.skip(!ctx, "needs the single-elimination life cycle");
      const podium = singleElimPodium(await allRounds(track!.driver, ctx!));
      const ranks = await ranksByKey(track!.driver, ctx!);
      expect({ third: ranks[keyOf(ctx!, podium.third)], fourth: ranks[keyOf(ctx!, podium.fourth)] }).toEqual({ third: 3, fourth: 4 });
    });

    // A3/A4 (fixed, F-A8; docs/plans/open-issues-after-refactoring.md): the
    // public standings.json and the kiosk standings snapshot of a knockout were
    // the Swiss-style score table. On the Altbach winners the champion (A001: a
    // bye, a drawn match decided by the arbiter, then four wins) has fewer
    // points than the runner-up (A005: a bye and four wins) — the public table
    // ranked the runner-up first. They now keep the score table's rows and take
    // the bracket's ranks (src/lib/standings/bracket-ranks.ts), like the
    // arbiter standings. Reference check with real data.
    test("A3/A4 (fixed, F-A8): the public / kiosk standings of a knockout rank the champion first", async () => {
      const ctx = finished.get("single-3rd");
      test.skip(!ctx, "needs the single-elimination life cycle");
      const podium = singleElimPodium(await allRounds(track!.driver, ctx!));
      expect(observed.singlePublicRank1).toBe(keyOf(ctx!, podium.champion));
    });

    // F-B6 (open-issues A3/A4): the reports page (standings, two-column
    // standings, crosstable), its Excel twin, the prize list and the public
    // crosstable still ranked a knockout by points — the runner-up (more
    // points) above the champion, who took second prize. They now rank the
    // score table's rows by the bracket (`rankStandingsByBracket`); the Excel
    // export builds those tables instead of answering 400 (it equals the page
    // cell by cell: excel-html-parity.test.tsx).
    test("F-B6: the reports page, Excel, the prize list and the public crosstable rank a knockout by its bracket", async () => {
      const ctx = finished.get("single-3rd");
      test.skip(!ctx, "needs the single-elimination life cycle");
      const driver = track!.driver;
      const podium = singleElimPodium(await allRounds(driver, ctx!));
      const nameOf = (id: string) => ctx!.fixture.players.find((p) => p.key === keyOf(ctx!, id))!.name;
      const champion = nameOf(podium.champion);
      const runnerUp = nameOf(podium.runnerUp);
      const championFirst = (html: unknown, label: string) => {
        const text = String(html);
        expect(text.indexOf(champion), `${label}: champion listed`).toBeGreaterThan(-1);
        expect(text.indexOf(runnerUp), `${label}: runner-up listed`).toBeGreaterThan(-1);
        expect(text.indexOf(champion), `${label}: champion above the runner-up`).toBeLessThan(text.indexOf(runnerUp));
      };
      for (const type of ["standings", "standings-2col", "crosstable", "prize-list"]) {
        const page = await driver.rawRequest("GET", `/tournaments/${ctx!.tournamentId}/reports?type=${type}`);
        expect(page.status, type).toBe(200);
        championFirst(page.body, `report ${type}`);
      }
      for (const type of ["standings", "standings-2col", "crosstable"]) {
        const excel = await driver.rawRequest("GET", `/api/tournaments/${ctx!.tournamentId}/export/excel?type=${type}`);
        expect(excel.status, `excel ${type}`).toBe(200);
        expect(excel.headers["content-type"], `excel ${type}`).toContain("spreadsheetml");
      }
      // The progress table is offered for a knockout too (F-C3, below).
      const progress = await driver.rawRequest("GET", `/api/tournaments/${ctx!.tournamentId}/export/excel?type=progress`);
      expect(progress.status).toBe(200);
      const publicCrosstable = await driver.rawRequest("GET", `/public/tournaments/${ctx!.publicSlug}/crosstable`);
      expect(publicCrosstable.status).toBe(200);
      championFirst(publicCrosstable.body, "public crosstable");
    });

    // F-C3 (open-issues A2/A3): the progress table (Fortschrittstabelle) was
    // not offered for a knockout — "the bracket is its progress view". It is
    // now the bracket's own: rows in bracket-rank order, one column per
    // bracket round (tiebreak sub-rounds folded into their round), a cell =
    // the opponent's row, colour and result (a bye: +) and won / lost; an
    // eliminated player's later cells stay empty — the semi-final losers
    // still play the third-place match.
    test("F-C3: the progress table of a knockout — bracket order, one column per bracket round, eliminated rows empty — on the reports page, the public crosstable and in Excel", async () => {
      const ctx = finished.get("single-3rd");
      test.skip(!ctx, "needs the single-elimination life cycle");
      const driver = track!.driver;
      const from = track!.log.length;
      const rounds = await allRounds(driver, ctx!);
      const podium = singleElimPodium(rounds);
      const nameOf = (id: string | null) => ctx!.fixture.players.find((p) => p.key === keyOf(ctx!, id))?.name;
      const table = await knockoutProgress(driver, ctx!.tournamentId, ctx!.publicSlug);

      const bracketRounds = rounds.filter((r) => !r.koTiebreakStage && r.pairings.length > 0);
      expect(table.columns).toHaveLength(bracketRounds.length);
      expect(table.columns.slice(-4).sort()).toEqual(["Finale", "Halbfinale", "Spiel um Platz 3", "Viertelfinale"].sort());
      expect(table.rows.slice(0, 4).map((r) => [r.name, r.rank])).toEqual([
        [nameOf(podium.champion), 1],
        [nameOf(podium.runnerUp), 2],
        [nameOf(podium.third), 3],
        [nameOf(podium.fourth), 4],
      ]);
      const champion = table.rows[0];
      expect(champion.cells.filter((c) => c === "+" || c.endsWith("gew.")), "the champion won (or had a bye in) every round played").toEqual(
        champion.cells.filter((c) => c !== ""),
      );
      expect(champion.cells[table.columns.indexOf("Finale")]).toMatch(/gew\.$/);
      expect(table.rows[1].cells[table.columns.indexOf("Finale")]).toMatch(/verl\.$/);
      expectEliminatedRowsEmpty(table, 1, ["Spiel um Platz 3"]);
      note("progressColumns", table.columns);
      track!.expectNoServerErrors(from);
    });
  });

  // ─── 2. Single elimination, best of three ───────────────────────────────

  test("single elimination best of three: 2-0 skips game 3, force-complete only undecided, tie → round by hand, armageddon, final by hand", async () => {
    test.setTimeout(900_000);
    const driver = track!.driver;
    const from = track!.log.length;
    const ctx = await createWinnersKnockout(driver, { gamesPerMatch: 3, label: "single-bo3" });
    const model = new BracketModel(ctx, 1);
    const seeds = expectedSeedOrder(ctx.winners);
    const accepted: string[] = [];

    await postKo(driver, ctx);
    let r1 = await koRound(driver, ctx, 1);
    await test.step("round 1: seven best-of-three matches (three games each), nine byes", async () => {
      expectRoundOne(ctx, r1, seeds);
      for (const m of realMatches(r1)) {
        expect(m.games.map((g) => g.koMatchNumber)).toEqual([1, 2, 3]);
        // Colours alternate inside a match.
        expect(m.games[1].whitePlayerId).toBe(m.b);
      }
      model.checkNewRound(r1, 7);
    });

    await test.step("decided 2-0: game 3 is not required, the round completes, force-complete has nothing to do", async () => {
      await enter(driver, ctx, 1, decide(ctx, r1, { onlyNeeded: true }));
      r1 = await koRound(driver, ctx, 1);
      expect(r1.status).toBe("COMPLETED");
      for (const m of realMatches(r1)) expect(m.games[2].result, `slot ${m.slot} game 3`).toBe("NOT_PLAYED");
      const fc = await forceComplete(driver, ctx.tournamentId, 1, { acknowledge: ["FORCE_COMPLETE_ROUND"] });
      expect(fc.status, "force-complete on a completed round").toBe(400);
      expect((await koRound(driver, ctx, 1)).pairings.filter((p) => p.result === "DOUBLE_FORFEIT")).toEqual([]);
      model.record(r1);
    });

    let r2: KoRound;
    await test.step("round 2: one match 1-0 after one game, one not started — force-complete forfeits only those", async () => {
      expect(await postKo(driver, ctx)).toEqual([2]);
      r2 = await koRound(driver, ctx, 2);
      expect(pairsOf(r2)).toEqual(pairSet(expectedNextPairs(r1)));
      model.checkNewRound(r2, 8);
      const [m7, m8] = [realMatches(r2)[6], realMatches(r2)[7]];
      await enter(driver, ctx, 2, [
        ...decide(ctx, r2, { onlyNeeded: true, slots: realMatches(r2).slice(0, 6).map((m) => m.slot) }),
        winFor(m7.games[0], favourite(ctx, m7)),
      ]);
      r2 = await koRound(driver, ctx, 2);
      expect(r2.status).toBe("IN_PROGRESS");
      expectBlocked(await postRound(driver, ctx.tournamentId), "PREVIOUS_ROUND_INCOMPLETE", false);
      const ask = expectBlocked(await forceComplete(driver, ctx.tournamentId, 2), "FORCE_COMPLETE_ROUND", true);
      expect(ask.block.consequence).toBeTruthy();
      const forced = await forceComplete(driver, ctx.tournamentId, 2, { acknowledge: ["FORCE_COMPLETE_ROUND"] });
      expect(forced.status, JSON.stringify(forced.body)).toBe(200);
      accepted.push("FORCE_COMPLETE_ROUND");
      r2 = await koRound(driver, ctx, 2);
      expect(r2.status).toBe("COMPLETED");
      const after = new Map(r2.pairings.map((p) => [p.id, p.result]));
      // The decided 2-0 matches keep their unplayed game 3.
      for (const m of realMatches(r2).slice(0, 6)) expect(after.get(m.games[2].id)).toBe("NOT_PLAYED");
      // Slot 7: 1-0, its two open games forfeited by both → decided 1-0.
      expect([after.get(m7.games[1].id), after.get(m7.games[2].id)]).toEqual(["DOUBLE_FORFEIT", "DOUBLE_FORFEIT"]);
      expect(matchWinner(realMatches(r2)[6])).toBe(favourite(ctx, m7));
      // Slot 8: never started → 0-0, a tie.
      expect(m8.games.map((g) => after.get(g.id))).toEqual(["DOUBLE_FORFEIT", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT"]);
    });

    await test.step("the 0-0 match: KO_MATCH_TIED; the arbiter makes round 3 by hand, counting it as a loss", async () => {
      const m8 = realMatches(r2)[7];
      const tied = (await expectRoundBlocked(driver, ctx, "KO_MATCH_TIED")) as TiedBody;
      expect(tied.tiedMatches.map((x) => x.slotNumber)).toEqual([m8.slot]);
      const goesOn = favourite(ctx, m8);
      const resolved = new Map([[m8.slot, goesOn]]);
      model.recordLoss(goesOn === m8.a ? m8.b! : m8.a);
      model.record(r2);
      const made = await postRound(driver, ctx.tournamentId, { manual: true });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const pairs = expectedNextPairs(r2, resolved);
      // A best-of-three needs its three games; a fourth is refused.
      const four = await editPairings(driver, ctx, 3, {
        additions: [0, 1, 2, 3].map((g) => ({ whitePlayerId: g % 2 ? pairs[0][1] : pairs[0][0], blackPlayerId: g % 2 ? pairs[0][0] : pairs[0][1], boardNumber: g + 1 })),
      });
      expect(four.status, JSON.stringify(four.body)).toBe(400);
      note("bo3-editor-four-games", four.body);
      const filled = await editPairings(driver, ctx, 3, {
        additions: pairs.flatMap(([a, b], i) => [0, 1, 2].map((g) => ({ whitePlayerId: g % 2 ? b : a, blackPlayerId: g % 2 ? a : b, boardNumber: i * 3 + g + 1 }))),
      });
      expect(filled.status, JSON.stringify(filled.body)).toBe(200);
      const r3 = await koRound(driver, ctx, 3);
      expect(r3).toMatchObject({ koBracketType: "WINNER", koRoundIndex: 2 });
      expect(pairsOf(r3)).toEqual(pairSet(pairs));
      for (const m of realMatches(r3)) expect(m.games).toHaveLength(3);
      model.checkNewRound(r3, 4);
      await enter(driver, ctx, 3, decide(ctx, r3, { onlyNeeded: true }));
      const done = await koRound(driver, ctx, 3);
      expect(done.status).toBe("COMPLETED");
      model.record(done);
    });

    await test.step("the round made by hand holds every survivor: the next round is automatic again", async () => {
      const r3 = await koRound(driver, ctx, 3);
      expect((await readinessOf(driver, ctx)).ready).toBe(true);
      expect(await postKo(driver, ctx)).toEqual([4]);
      const r4 = await koRound(driver, ctx, 4);
      expect(pairsOf(r4)).toEqual(pairSet(expectedNextPairs(r3)));
      model.checkNewRound(r4, 2);
    });

    await test.step("semi-final level 1.5-1.5: the arbiter switches the tiebreak policy to Armageddon; a drawn Armageddon goes to black", async () => {
      let r4 = await koRound(driver, ctx, 4);
      const [s1, s2] = realMatches(r4);
      // s1: game 1 a wins, game 2 b wins, game 3 drawn.
      await enter(driver, ctx, 4, [
        winFor(s1.games[0], s1.a),
        winFor(s1.games[1], s1.b!),
        { pairingId: s1.games[2].id, result: "DRAW" },
        ...decide(ctx, r4, { onlyNeeded: true, slots: [s2.slot] }),
      ]);
      r4 = await koRound(driver, ctx, 4);
      expect(r4.status).toBe("COMPLETED");
      await expectRoundBlocked(driver, ctx, "KO_MATCH_TIED");
      const policy = await putSettings(driver, ctx.tournamentId, { koTiebreakPolicy: "ARMAGEDDON" });
      expect(policy.status, "the tiebreak policy stays editable after the start").toBe(200);
      const created = await postRound(driver, ctx.tournamentId);
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body).toMatchObject({ tiebreakRoundCreated: true, stage: "ARMAGEDDON", koParentRoundNumber: 4 });
      const arm = await koRound(driver, ctx, 5);
      expect(arm).toMatchObject({ koBracketType: "WINNER", koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 4 });
      expect(realMatches(arm)).toHaveLength(1);
      expect(realMatches(arm)[0].slot).toBe(s1.slot);
      model.checkNewRound(arm);
      const black = arm.pairings[0].blackPlayerId!;
      await enter(driver, ctx, 5, [{ pairingId: arm.pairings[0].id, result: "DRAW" }]);
      model.recordLoss(arm.pairings[0].whitePlayerId);
      model.record(r4);
      model.record(await koRound(driver, ctx, 5));
      expect(await postKo(driver, ctx)).toEqual([6]);
      const final = await koRound(driver, ctx, 6);
      const s2Winner = matchWinner(realMatches(r4).find((x) => x.slot === s2.slot)!);
      expect(keys(ctx, [realMatches(final)[0].a, realMatches(final)[0].b]).sort()).toEqual(keys(ctx, [black, s2Winner]).sort());
      model.checkNewRound(final, 1);
    });

    await test.step("the final is played; delete it and play the final by hand instead: the bracket still completes", async () => {
      const auto = await koRound(driver, ctx, 6);
      const [fa, fb] = [realMatches(auto)[0].a, realMatches(auto)[0].b!];
      expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/6`)).status).toBe(200);
      const made = await postRound(driver, ctx.tournamentId, { manual: true });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const filled = await editPairings(driver, ctx, 6, {
        additions: [0, 1, 2].map((g) => ({ whitePlayerId: g % 2 ? fb : fa, blackPlayerId: g % 2 ? fa : fb, boardNumber: g + 1 })),
      });
      expect(filled.status, JSON.stringify(filled.body)).toBe(200);
      const final = await koRound(driver, ctx, 6);
      await enter(driver, ctx, 6, decide(ctx, final, { onlyNeeded: true }));
      const done = await postRound(driver, ctx.tournamentId);
      note("bo3-final-by-hand-then-generate", { status: done.status, body: done.body });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect((await tournamentOf(driver, ctx.tournamentId)).status).toBe("COMPLETED");
      const ranks = await ranksByKey(driver, ctx);
      const champion = favourite(ctx, { a: fa, b: fb });
      expect(ranks[keyOf(ctx, champion)]).toBe(1);
      expect(ranks[keyOf(ctx, champion === fa ? fb : fa)]).toBe(2);
      await expectBracketSurfacesAgree(driver, ctx);
      finished.set("single-bo3", ctx);
    });

    await test.step("a test copy of the finished bracket is already at its end", async () => {
      const copy = await testCopyWithRounds(driver, ctx.tournamentId);
      const end = await playToTheEnd(driver, copy);
      expect(end.status).toBe(409);
      expect((end.body as BlockedBody).code).toBe("TOURNAMENT_COMPLETED");
    });

    await test.step("closing sweep", async () => {
      await koSweep(driver, ctx, { expectedOverrides: accepted });
    });
    track!.expectNoServerErrors(from);
  });

  test.describe.serial("double elimination, SINGLE_FINAL", () => {
    // ─── 3. Double elimination, SINGLE_FINAL, manual seeding ────────────────

    test("double elimination SINGLE_FINAL: manual seeding, late entrant into a bye slot, rounds by hand per side, withdrawals in both brackets, LB champion wins the final", async () => {
      test.setTimeout(900_000);
      const driver = track!.driver;
      const from = track!.log.length;
      const ctx = await createWinnersKnockout(driver, {
        bracketFormat: "DOUBLE_ELIMINATION",
        grandFinalMode: "SINGLE_FINAL",
        seedingMethod: "MANUAL",
        label: "double-single-final",
      });
      const model = new BracketModel(ctx, 2);
      // The arbiter seeds by DWZ but gives the last bye to A037 (seed 10) instead of A036 (seed 9).
      const byRating = expectedSeedOrder(ctx.winners);
      const accepted: string[] = [];
      const manualSeeds = [...byRating.slice(0, 8), byRating[9], byRating[8], ...byRating.slice(10)];

      await test.step("before the start: seeding by hand, previewed", async () => {
        const res = await seed(driver, ctx, manualSeeds);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const ranks = (res.body as { id: string; startingRank: number }[]).map((p) => keyOf(ctx, p.id));
        expect(ranks).toEqual(manualSeeds);
        const p = await preview(driver, ctx);
        const byes = p.rounds[0].pairings.filter((x) => !x.blackPlayer).map((x) => keyOf(ctx, x.whitePlayer.id));
        expect(byes).toContain("A037");
        expect(byes).not.toContain("A036");
        expect((await commit(driver, ctx, p)).status).toBe(201);
      });

      let r1 = await koRound(driver, ctx, 1);
      let lateId = "";
      await test.step("after the start: KO_SEEDING_AFTER_START, RESORT_SCHEDULE_BOUND", async () => {
        expectRoundOne(ctx, r1, manualSeeds);
        model.checkNewRound(r1, 7);
        const s = await seed(driver, ctx, byRating);
        const block = expectBlock(s, "KO_SEEDING_AFTER_START", false, { legacy: true });
        expect(block.workarounds.map((w) => w.id)).toEqual(["openPairings"]);
        expect((await players(driver, ctx)).sort((a, b) => a.startingRank - b.startingRank).map((p) => keyOf(ctx, p.id))).toEqual(manualSeeds);
        expectBlock(await driver.rawRequest("POST", `${t(ctx)}/players/resort`, {}), "RESORT_SCHEDULE_BOUND", false);
      });

      await test.step("a late entrant while round 1 is paired: LATE_ENTRY_NOT_PAIRED, placed into A001's bye slot by hand", async () => {
        const res = await driver.rawRequest("POST", `${t(ctx)}/players`, { name: "Player Late DE", ratingNational: 1200, ratingInternational: 0 });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        const late = res.body as { id: string; notice?: { code: string; workarounds: { id: string }[] } | null };
        expect(late.notice?.code).toBe("LATE_ENTRY_NOT_PAIRED");
        expect(late.notice!.workarounds.map((w) => w.id)).toEqual(["placeInByeSlot", "createRoundByHand"]);
        lateId = late.id;
        registerPlayer(ctx, "LATE", lateId, 1200);
        expect(r1.pairings.some((p) => p.whitePlayerId === lateId || p.blackPlayerId === lateId)).toBe(false);
        // Known gap (docs/plans/arbiter-flexibility.md, Phase 4): no automatic placement — the editor does it.
        const bye = matchesOf(r1).find((m) => m.slot === 1)!;
        expect(keyOf(ctx, bye.a)).toBe("A001");
        const placed = await editPairings(driver, ctx, 1, {
          updates: [{ pairingId: bye.games[0].id, whitePlayerId: bye.a, blackPlayerId: lateId, boardNumber: bye.games[0].boardNumber }],
        });
        expect(placed.status, JSON.stringify(placed.body)).toBe(200);
        r1 = await koRound(driver, ctx, 1);
        const slot1 = matchesOf(r1).find((m) => m.a === pid(ctx, "A001") || m.b === pid(ctx, "A001"))!;
        note("late-entrant-bye-slot", { slot: slot1.slot, a: keyOf(ctx, slot1.a), b: keyOf(ctx, slot1.b), result: slot1.games[0].result });
        expect([slot1.a, slot1.b].sort()).toEqual([pid(ctx, "A001"), lateId].sort());
        expect(slot1.games[0].result).toBe("NOT_PLAYED");
        expect(realMatches(r1)).toHaveLength(8);
        model.checkNewRound(r1, 8);
      });

      await test.step("round 1 played; the round by hand needs a side: KO_BRACKET_SIDE_REQUIRED", async () => {
        await enter(driver, ctx, 1, decide(ctx, r1));
        r1 = await koRound(driver, ctx, 1);
        expect(r1.status).toBe("COMPLETED");
        model.record(r1);
        const noSide = await postRound(driver, ctx.tournamentId, { manual: true });
        expect(noSide.status).toBe(400);
        expect((noSide.body as { code: string }).code).toBe("KO_BRACKET_SIDE_REQUIRED");
        expect(await allRounds(driver, ctx)).toHaveLength(1);
      });

      await test.step("the arbiter pairs W-R2 by hand in standard bracket order and L-R1 with the eight losers", async () => {
        const wPairs = expectedNextPairs(r1);
        const w = await postRound(driver, ctx.tournamentId, { manual: true, bracket: "WINNER" });
        expect(w.status, JSON.stringify(w.body)).toBe(201);
        expect(w.body).toMatchObject({ roundNumber: 2, koBracketType: "WINNER", koRoundIndex: 1 });
        expect((await editPairings(driver, ctx, 2, { additions: wPairs.map(([a, b], i) => ({ whitePlayerId: a, blackPlayerId: b, boardNumber: i + 1 })) })).status).toBe(200);
        const losers = realMatches(r1).map((m) => (matchWinner(m) === m.a ? m.b! : m.a));
        const lPairs: [string, string][] = [];
        for (let i = 0; i < losers.length; i += 2) lPairs.push([losers[i], losers[i + 1]]);
        // W-R2 is still open: making L-R1 by hand over it is accepted explicitly.
        const open = expectBlocked(await postRound(driver, ctx.tournamentId, { manual: true, bracket: "LOSER" }), "PREVIOUS_ROUND_INCOMPLETE", true);
        expect(open.block.consequence).toBeTruthy();
        const l = await postRound(driver, ctx.tournamentId, { manual: true, bracket: "LOSER", ack: ["PREVIOUS_ROUND_INCOMPLETE"] });
        expect(l.status, JSON.stringify(l.body)).toBe(201);
        accepted.push("PREVIOUS_ROUND_INCOMPLETE");
        expect(l.body).toMatchObject({ roundNumber: 3, koBracketType: "LOSER", koRoundIndex: 0 });
        // The loser bracket by hand: a player twice is refused.
        const twice = await editPairings(driver, ctx, 3, {
          additions: [
            { whitePlayerId: lPairs[0][0], blackPlayerId: lPairs[0][1], boardNumber: 1 },
            { whitePlayerId: lPairs[0][0], blackPlayerId: lPairs[1][1], boardNumber: 2 },
          ],
        });
        expect(twice.status).toBe(400);
        expect((await editPairings(driver, ctx, 3, { additions: lPairs.map(([a, b], i) => ({ whitePlayerId: a, blackPlayerId: b, boardNumber: i + 1 })) })).status).toBe(200);
        const r2 = await koRound(driver, ctx, 2);
        const r3 = await koRound(driver, ctx, 3);
        expect(pairsOf(r2)).toEqual(pairSet(wPairs));
        expect(pairsOf(r3)).toEqual(pairSet(lPairs));
        model.checkNewRound(r2, 8);
        model.checkNewRound(r3, 4);
      });

      await test.step("withdrawals in both brackets with open matches: the opponents win by forfeit", async () => {
        const r2 = await koRound(driver, ctx, 2);
        const r3 = await koRound(driver, ctx, 3);
        const wm = realMatches(r2)[3];
        const lm = realMatches(r3)[1];
        const wQuit = favourite(ctx, wm) === wm.a ? wm.b! : wm.a;
        const lQuit = favourite(ctx, lm) === lm.a ? lm.b! : lm.a;
        await setActive(driver, ctx.tournamentId, "players", wQuit, false);
        await setActive(driver, ctx.tournamentId, "players", lQuit, false);
        await enter(driver, ctx, 2, [winFor(wm.games[0], favourite(ctx, wm), true), ...decide(ctx, r2, { slots: realMatches(r2).filter((m) => m.slot !== wm.slot).map((m) => m.slot) })]);
        await enter(driver, ctx, 3, [winFor(lm.games[0], favourite(ctx, lm), true), ...decide(ctx, r3, { slots: realMatches(r3).filter((m) => m.slot !== lm.slot).map((m) => m.slot) })]);
        model.record(await koRound(driver, ctx, 2));
        model.record(await koRound(driver, ctx, 3));
        // The winner-bracket quitter has one loss only: withdrawn, they must not reappear in the loser bracket.
        observed.deWithdrawnAlive = wQuit;
        note("de-withdrawals", { winnerBracket: keyOf(ctx, wQuit), loserBracket: keyOf(ctx, lQuit) });
      });

      let gfNumber = 0;
      await test.step("the dispatcher continues after the rounds by hand (or explains KO_MANUAL_LAYOUT); play on to the grand final", async () => {
        const next = await postRound(driver, ctx.tournamentId);
        note("de-after-manual-rounds", { status: next.status, body: next.body });
        if (next.status === 409) {
          const block = expectBlocked(next, "KO_MANUAL_LAYOUT", false);
          expect(block.block.workarounds.map((w) => w.id)).toEqual(["pairManually"]);
          expect((await readinessOf(driver, ctx)).manual?.ready).toBe(true);
          test.info().annotations.push({ type: "stop", description: "KO_MANUAL_LAYOUT after W-R2 + L-R1 by hand" });
          return;
        }
        expect(next.status, JSON.stringify(next.body)).toBe(201);
        const withdrawn = observed.deWithdrawnAlive as string;
        const created = (Array.isArray(next.body) ? next.body : [next.body]) as { roundNumber: number }[];
        for (const c of created) {
          const r = await koRound(driver, ctx, c.roundNumber);
          const inRound = r.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]);
          note(`de-withdrawn-paired-R${c.roundNumber}`, inRound.includes(withdrawn));
          // FINDING-07: a withdrawn player is not paired in a new bracket round.
          expect(inRound, `R${c.roundNumber}: the withdrawn ${keyOf(ctx, withdrawn)}`).not.toContain(withdrawn);
          model.checkNewRound(r);
        }
        // Safety net: a withdrawn player paired anyway would lose by forfeit (FINDING-07 leaves them out).
        const forfeitWithdrawn = (r: KoRound) => {
          const m = realMatches(r).find((x) => x.a === withdrawn || x.b === withdrawn);
          return m ? new Map([[m.slot, m.a === withdrawn ? m.b! : m.a]]) : undefined;
        };
        // The LB champion is the favourite of the final: the WB champion is A001, who loses the grand final.
        const end = await playOn(driver, ctx, model, {
          winners: (r) => {
            if (r.koBracketType === "GRAND_FINAL") {
              const m = realMatches(r)[0];
              gfNumber = r.roundNumber;
              return new Map([[m.slot, m.a === pid(ctx, "A001") ? m.b! : m.a]]);
            }
            return forfeitWithdrawn(r);
          },
        });
        expect(end.status, JSON.stringify(end.body)).toBe(200);
        expect((await tournamentOf(driver, ctx.tournamentId)).status).toBe("COMPLETED");
        const rounds = await allRounds(driver, ctx);
        expect(rounds.filter((r) => r.koBracketType === "GRAND_FINAL_RESET")).toEqual([]);
        const gf = rounds.find((r) => r.koBracketType === "GRAND_FINAL")!;
        const m = realMatches(gf)[0];
        const champion = matchWinner(m)!;
        expect(keys(ctx, [m.a, m.b]), "A001 is the winner-bracket champion").toContain("A001");
        expect(keyOf(ctx, champion)).not.toBe("A001");
        note("de-sf-champion", { champion: keyOf(ctx, champion), gf: gf.roundNumber, ranks: await ranksByKey(driver, ctx) });
        // Every player ends with at most two losses; of the active players only the champion and the
        // grand-final loser (SINGLE_FINAL: one loss ends the winner-bracket champion's run) have fewer.
        for (const [id, l] of model.losses) expect(l, keyOf(ctx, id)).toBeLessThanOrEqual(2);
        const active = new Set((await players(driver, ctx)).filter((p) => p.active).map((p) => p.id));
        expect(keys(ctx, model.alive(ctx.playerIdByKey.values()).filter((id) => active.has(id))).sort()).toEqual(
          [keyOf(ctx, champion), "A001"].sort(),
        );
        expect(model.losses.get(pid(ctx, "A001"))).toBe(1);
        await expectBracketSurfacesAgree(driver, ctx);
        finished.set("double-single-final", ctx);
      });

      await test.step("closing sweep", async () => {
        await koSweep(driver, ctx, { expectedOverrides: accepted });
      });
      expect(gfNumber).toBeGreaterThanOrEqual(0);
      track!.expectNoServerErrors(from);
    });

    // Known RISK-008, fixed with FINDING-04 (src/lib/knockout/bracket-ranking.ts):
    // double-elimination standings read WINNER rounds only, so with the LB
    // champion winning the grand final (SINGLE_FINAL) the WB champion ranked
    // first. Now every bracket round counts. Reference check with real data.
    test("known RISK-008 (fixed): double elimination SINGLE_FINAL — the grand-final winner from the loser bracket is ranked 1", async () => {
      const ctx = finished.get("double-single-final");
      test.skip(!ctx, "needs the SINGLE_FINAL life cycle");
      const rounds = await allRounds(track!.driver, ctx!);
      const gf = rounds.find((r) => r.koBracketType === "GRAND_FINAL")!;
      const champion = matchWinner(realMatches(gf)[0])!;
      expect((await ranksByKey(track!.driver, ctx!))[keyOf(ctx!, champion)]).toBe(1);
    });
  });

  test.describe.serial("double elimination, BRACKET_RESET", () => {
    // ─── 4. Double elimination, BRACKET_RESET ───────────────────────────────

    test("double elimination BRACKET_RESET: byes, preview, tie with Armageddon, delete and regenerate both sides, mid-bracket copy and import, the reset round", async () => {
      test.setTimeout(900_000);
      const driver = track!.driver;
      const from = track!.log.length;
      const ctx = await createWinnersKnockout(driver, { bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET", label: "double-reset" });
      const model = new BracketModel(ctx, 2);
      const seeds = expectedSeedOrder(ctx.winners);

      const p1 = await preview(driver, ctx);
      expect((await commit(driver, ctx, p1)).status).toBe(201);
      let r1 = await koRound(driver, ctx, 1);
      await test.step("round 1 = the single-elimination draw; nobody has a bye twice from here on", async () => {
        expectRoundOne(ctx, r1, seeds);
        model.checkNewRound(r1, 7);
        await enter(driver, ctx, 1, decide(ctx, r1));
        r1 = await koRound(driver, ctx, 1);
        model.record(r1);
      });

      await test.step("W-R2 + L-R1: preview, generate, delete both (latest first) and regenerate identically", async () => {
        const p = await preview(driver, ctx);
        expect(p.rounds.map((r) => r.koBracketType)).toEqual(["WINNER", "LOSER"]);
        expect(await postKo(driver, ctx, { body: { previewHash: p.previewHash, previewToken: p.previewToken } })).toEqual([2, 3]);
        const w = await koRound(driver, ctx, 2);
        const l = await koRound(driver, ctx, 3);
        expect(previewPairs(p, 0)).toEqual(pairsOf(w));
        expect(previewPairs(p, 1)).toEqual(pairsOf(l));
        model.checkNewRound(w, 8);
        model.checkNewRound(l, 3);
        // RISK-007 (fixed): W-R2 follows the bracket after the byes — checked below.
        note("de-wr2-pairs", keyPairs(ctx, w));
        note("de-lr1-pairs", keyPairs(ctx, l));
        expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/2`)).status, "not the latest").toBe(400);
        expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/3`)).status).toBe(200);
        // Only the loser round gone: what does the next POST do?
        const half = await postRound(driver, ctx.tournamentId);
        note("de-regenerate-after-deleting-loser-round-only", { status: half.status, body: half.body });
        expect(half.status).toBeLessThan(500);
        if (half.status === 201) {
          const made = (Array.isArray(half.body) ? half.body : [half.body]) as { roundNumber: number; koBracketType: string }[];
          observed.deHalfRegen = made;
          for (const m of [...made].reverse()) expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/${m.roundNumber}`)).status).toBe(200);
        }
        if ((await allRounds(driver, ctx)).length === 2) {
          expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/2`)).status).toBe(200);
        }
        expect((await allRounds(driver, ctx)).map((r) => r.roundNumber)).toEqual([1]);
        expect(await postKo(driver, ctx)).toEqual([2, 3]);
        expect(pairsOf(await koRound(driver, ctx, 2))).toEqual(pairsOf(w));
        expect(pairsOf(await koRound(driver, ctx, 3))).toEqual(pairsOf(l));
      });

      await test.step("a level match in the loser bracket: KO_MATCH_TIED names the LOSER round; Armageddon decides", async () => {
        const w = await koRound(driver, ctx, 2);
        let l = await koRound(driver, ctx, 3);
        await enter(driver, ctx, 2, decide(ctx, w));
        const lm = realMatches(l)[0];
        await enter(driver, ctx, 3, [{ pairingId: lm.games[0].id, result: "DRAW" }, ...decide(ctx, l, { slots: realMatches(l).slice(1).map((m) => m.slot) })]);
        l = await koRound(driver, ctx, 3);
        const tied = (await expectRoundBlocked(driver, ctx, "KO_MATCH_TIED")) as TiedBody;
        expect(tied.roundNumber).toBe(3);
        expect(tied.tiedMatches).toEqual([{ bracketType: "LOSER", slotNumber: lm.slot, whitePlayerId: lm.a, blackPlayerId: lm.b }]);
        const ready = await readinessOf(driver, ctx);
        note("de-readiness-on-tie", { ready: ready.ready, blocks: ready.blocks.map((b) => b.block.code) });
        expect((await putSettings(driver, ctx.tournamentId, { koTiebreakPolicy: "ARMAGEDDON" })).status).toBe(200);
        const tb = await postRound(driver, ctx.tournamentId);
        expect(tb.status, JSON.stringify(tb.body)).toBe(201);
        const tbRounds = tb.body as { roundNumber: number; koBracketType: string; koTiebreakStage: string; koParentRoundNumber: number }[];
        expect(tbRounds).toEqual([expect.objectContaining({ roundNumber: 4, koBracketType: "LOSER", koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 3 })]);
        const arm = await koRound(driver, ctx, 4);
        model.checkNewRound(arm);
        // White wins the Armageddon.
        await enter(driver, ctx, 4, [winFor(arm.pairings[0], arm.pairings[0].whitePlayerId)]);
        model.record(await koRound(driver, ctx, 2));
        model.record(l, new Map([[lm.slot, arm.pairings[0].whitePlayerId]]));
        model.recordLoss(arm.pairings[0].blackPlayerId!);
        // Back to MANUAL so later ties stop at the arbiter.
        expect((await putSettings(driver, ctx.tournamentId, { koTiebreakPolicy: "MANUAL" })).status).toBe(200);
        const next = await postKo(driver, ctx);
        expect(next).toEqual([5, 6]);
        for (const n of next) model.checkNewRound(await koRound(driver, ctx, n));
        const l2 = await koRound(driver, ctx, 6);
        expect(l2.koBracketType).toBe("LOSER");
        const inL2 = new Set(l2.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]));
        expect(inL2.has(arm.pairings[0].whitePlayerId), "the Armageddon winner goes on").toBe(true);
        expect(inL2.has(arm.pairings[0].blackPlayerId), "the Armageddon loser is out (two losses)").toBe(false);
      });

      let copyId = "";
      let importedId = "";
      await test.step("mid-bracket: test copy played to the end; backup imported as a new tournament", async () => {
        copyId = await testCopyWithRounds(driver, ctx.tournamentId);
        const end = await playToTheEnd(driver, copyId);
        expectBlocked(end, "TOURNAMENT_COMPLETED", true);
        const copyRounds = await allRounds(driver, { ...ctx, tournamentId: copyId });
        expect(copyRounds.some((r) => r.koBracketType === "GRAND_FINAL")).toBe(true);
        const backup = await driver.rawRequest("GET", `${t(ctx)}/export/backup`);
        const imported = await driver.rawRequest("POST", "/api/tournaments/import", backup.body);
        expect(imported.status, JSON.stringify(imported.body).slice(0, 300)).toBe(201);
        importedId = (imported.body as { id: string }).id;
        const iRounds = await allRounds(driver, { ...ctx, tournamentId: importedId });
        expect(iRounds.map((r) => [r.roundNumber, r.koBracketType, r.koTiebreakStage, r.status])).toEqual(
          (await allRounds(driver, ctx)).map((r) => [r.roundNumber, r.koBracketType, r.koTiebreakStage, r.status]),
        );
      });

      await test.step("play to the grand final; the LB champion wins GF1 → the reset round decides", async () => {
        let wbChampion: string | null = null;
        const end = await playOn(driver, ctx, model, {
          winners: (r) => {
            if (r.koBracketType === "WINNER" && realMatches(r).length === 1) wbChampion = favourite(ctx, realMatches(r)[0]);
            if (r.koBracketType === "GRAND_FINAL") {
              const m = realMatches(r)[0];
              expect(wbChampion).not.toBeNull();
              return new Map([[m.slot, m.a === wbChampion ? m.b! : m.a]]);
            }
            if (r.koBracketType === "GRAND_FINAL_RESET") {
              return new Map([[realMatches(r)[0].slot, wbChampion!]]);
            }
            return undefined;
          },
        });
        expect(end.status, JSON.stringify(end.body)).toBe(200);
        const rounds = await allRounds(driver, ctx);
        const gf = rounds.filter((r) => r.koBracketType === "GRAND_FINAL");
        const reset = rounds.filter((r) => r.koBracketType === "GRAND_FINAL_RESET");
        expect(gf).toHaveLength(1);
        expect(reset).toHaveLength(1);
        expect(pairsOf(reset[0])).toEqual(pairsOf(gf[0]));
        expect(matchWinner(realMatches(reset[0])[0])).toBe(wbChampion);
        expect((await tournamentOf(driver, ctx.tournamentId)).status).toBe("COMPLETED");
        const ranks = await ranksByKey(driver, ctx);
        expect(ranks[keyOf(ctx, wbChampion)]).toBe(1);
        note("de-reset-ranks", ranks);
        // Loser-bracket byes per player (S07-3): rests only. Since the standard
        // loser bracket (docs/plans/arbiter-case-decisions.md D4.2, 0d7c0126) a
        // dropper who has not played a loser-bracket game yet sits in a bye row
        // while waiting for an opponent of their level (the winner-bracket
        // final's loser waits for the loser-bracket final) — not a rest. Counted
        // as `loserBracketHistory` (src/lib/knockout/round-dispatch.ts) and
        // double-elim-loser-byes.test.ts count them.
        const byes = new Map<string, number>();
        const playedLb = new Set<string>();
        for (const r of [...rounds].sort((x, y) => x.roundNumber - y.roundNumber)) {
          if (r.koBracketType !== "LOSER") continue;
          const ms = matchesOf(r);
          for (const m of ms) if (m.b === null && playedLb.has(m.a)) byes.set(keyOf(ctx, m.a), (byes.get(keyOf(ctx, m.a)) ?? 0) + 1);
          for (const m of ms) if (m.b !== null) playedLb.add(m.a).add(m.b);
        }
        observed.deResetLbByes = Object.fromEntries(byes);
        note("de-lb-byes", Object.fromEntries(byes));
        await expectBracketSurfacesAgree(driver, ctx);
        const { pub } = await bracketSurfaces(driver, ctx);
        expect(pub).toMatchObject({ bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" });
        finished.set("double-reset", ctx);
      });

      await test.step("the imported backup plays on: two more dispatches of both brackets", async () => {
        const ictx: KoCtx = { ...ctx, tournamentId: importedId, label: "double-reset-import" };
        const importedPlayers = await players(driver, ictx);
        const idByName = new Map(importedPlayers.map((p) => [p.name, p.id]));
        ictx.playerIdByKey = new Map(ctx.winners.map((p) => [p.key, idByName.get(p.name)!]));
        ictx.keyByPlayerId = new Map([...ictx.playerIdByKey].map(([k, v]) => [v, k]));
        ictx.rating = new Map(ctx.winners.map((p) => [ictx.playerIdByKey.get(p.key)!, p.dwz ?? 0]));
        const imodel = new BracketModel(ictx, 2);
        for (const r of await allRounds(driver, ictx)) {
          if (r.status !== "COMPLETED") continue;
          if (r.roundNumber === 3) {
            const arm = await koRound(driver, ictx, 4);
            imodel.record(r, new Map([[arm.pairings[0].koBracketSlot!, arm.pairings[0].whitePlayerId]]));
            imodel.recordLoss(arm.pairings[0].blackPlayerId!);
          } else imodel.record(r);
        }
        const before = (await allRounds(driver, ictx)).length;
        const last = await playOn(driver, ictx, imodel, { maxPasses: 2, partial: true });
        expect(last.status, JSON.stringify(last.body)).toBe(201);
        const after = await allRounds(driver, ictx);
        expect(after.length).toBeGreaterThan(before + 1);
        expect(after.map((r) => r.koBracketType)).toEqual(expect.arrayContaining(["WINNER", "LOSER"]));
      });

      await test.step("closing sweep", async () => {
        await koSweep(driver, ctx);
      });
      track!.expectNoServerErrors(from);
    });

    // S07-3 (fixed, FINDING-06): double elimination of the 23 winners (32
    // bracket, 9 byes): in the loser bracket one player got a bye in several
    // rounds (A037: L-R3, L-R4 and L-R5 in a row). planDoubleElimRounds
    // (src/lib/knockout/round-dispatch.ts) now gives the loser-bracket bye to
    // a player with the fewest loser-bracket byes so far.
    test("S07-3 (fixed): double elimination — a loser-bracket bye at most once per player", async () => {
      const byes = observed.deResetLbByes as Record<string, number> | undefined;
      test.skip(!byes, "needs the BRACKET_RESET life cycle");
      for (const [key, n] of Object.entries(byes!)) expect(n, `${key}: loser-bracket byes`).toBeLessThanOrEqual(1);
    });

    // Known RISK-007, fixed with FINDING-06 (docs/plans/open-issues-after-refactoring.md G,
    // src/lib/knockout/__tests__/double-elim-bye-matchups.test.ts): double
    // elimination W-R2 after a round 1 with byes paired the bye seeds with the
    // wrong R1 winners (seed 2 A005 met seed 7 A031 in W-R2). The winners keep
    // their bracket slot now. Reference check with real data.
    test("known RISK-007 (fixed): double elimination W-R2 follows the bracket after byes", async () => {
      const ctx = finished.get("double-reset");
      test.skip(!ctx, "needs the BRACKET_RESET life cycle");
      const r1 = await koRound(track!.driver, ctx!, 1);
      const w2 = await koRound(track!.driver, ctx!, 2);
      expect(pairsOf(w2)).toEqual(pairSet(expectedNextPairs(r1)));
    });
  });

  // ─── Findings on their own tournaments ───────────────────────────────────

  // S07-2 (fixed, FINDING-05): single elimination — round 2 is generated
  // from round 1; the arbiter reopens round 1 (PATCH rounds/1 { action:
  // "reopen" }) and changes a result so the other player won (PATCH rounds/1
  // { results }). Both answered 200 and round 2 still paired the player who
  // now LOST round 1. The new winner now takes the seat (decision 2026-12-30);
  // with results in round 2 the change is refused with KO_RESULT_LATER_ROUND (way out: delete the later rounds first,
  // src/lib/results/ko-later-round.ts).
  test("S07-2 (fixed): a winner flipped after the next round exists takes the seat there, and is refused once that round has results", async () => {
    const driver = track!.driver;
    const ctx = await createWinnersKnockout(driver, { label: "flip" });
    await postKo(driver, ctx);
    await enter(driver, ctx, 1, decide(ctx, await koRound(driver, ctx, 1)));
    await postKo(driver, ctx);
    const r1 = await koRound(driver, ctx, 1);
    const m = realMatches(r1)[0];
    const old = matchWinner(m)!;
    const flipped = old === m.a ? m.b! : m.a;
    await reopen(driver, ctx, 1);
    const res = await driver.rawRequest("PATCH", `${t(ctx)}/rounds/1`, { results: [winFor(m.games[0], flipped)] });
    const r2 = await koRound(driver, ctx, 2);
    const inR2 = new Set(r2.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]));
    test.info().annotations.push({ type: "s07-2", description: JSON.stringify({ patch: res.status, oldWinnerInR2: inR2.has(old), newWinnerInR2: inR2.has(flipped) }) });
    // Round 2 is not played yet: it follows the corrected result.
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(inR2.has(old)).toBe(false);
    expect(inR2.has(flipped)).toBe(true);
    // Once round 2 has results, another winner is refused.
    await enter(driver, ctx, 2, decide(ctx, await koRound(driver, ctx, 2)));
    if ((await koRound(driver, ctx, 1)).status === "COMPLETED") await reopen(driver, ctx, 1);
    const late = await driver.rawRequest("PATCH", `${t(ctx)}/rounds/1`, { results: [winFor(m.games[0], old)] });
    const block = expectBlock(late, "KO_RESULT_LATER_ROUND", false);
    expect(block.workarounds.map((w) => w.id)).toEqual(["deleteRound", "openPairings"]);
    // The way out: delete round 2, change the result, pair again.
    if ((await koRound(driver, ctx, 2)).status === "COMPLETED") await reopen(driver, ctx, 2);
    expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/2`)).status).toBe(200);
    await enter(driver, ctx, 1, [winFor(m.games[0], old)]);
    expect(await postKo(driver, ctx)).toEqual([2]);
    const again = new Set((await koRound(driver, ctx, 2)).pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]));
    expect(again.has(old)).toBe(true);
    expect(again.has(flipped)).toBe(false);
  });

  // S07-4 (fixed, FINDING-07): single elimination — a player who won round 1
  // withdraws (PATCH players/{id} { active: false }) before round 2 is
  // generated; POST rounds paired them in round 2 anyway. The advancement
  // now leaves a withdrawn player out: the opponent of their slot advances
  // by a bye (knockout-individual.ts, knockout-double-elim.ts, knockout-team.ts).
  test("S07-4 (fixed): a withdrawn knockout player is not paired in the next bracket round", async () => {
    const driver = track!.driver;
    const ctx = await createWinnersKnockout(driver, { label: "withdrawn-winner" });
    await postKo(driver, ctx);
    const r1 = await koRound(driver, ctx, 1);
    await enter(driver, ctx, 1, decide(ctx, r1));
    const quitter = pid(ctx, "A001"); // bye in round 1, then goes home
    await setActive(driver, ctx.tournamentId, "players", quitter, false);
    const res = await postRound(driver, ctx.tournamentId);
    test.info().annotations.push({ type: "s07-4", description: JSON.stringify({ status: res.status }) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const r2 = await koRound(driver, ctx, 2);
    expect(r2.pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId])).not.toContain(quitter);
    // The slot A001 would have played: their round-2 opponent advances by a bye.
    const r1Done = await koRound(driver, ctx, 1);
    const expected = expectedNextPairs(r1Done).find((pair) => pair.includes(quitter))!;
    const opponent = expected[0] === quitter ? expected[1] : expected[0];
    const byeRow = r2.pairings.find((p) => p.whitePlayerId === opponent && p.blackPlayerId === null);
    expect(byeRow?.result, "the opponent advances by a bye").toBe("BYE");
  });

  // S07-5 (fixed, FINDING-08): PUT /api/tournaments/{id} with the settings body
  // but without `publicSlug` (here: switching koTiebreakPolicy mid-bracket, as
  // an API / MCP client sends it) keeps the tournament's public slug
  // (src/lib/validations/tournament-data.ts, `toTournamentDbData(validated,
  // current)`). It once generated a new one on update too, and every public
  // link, QR code and kiosk URL of the running tournament was dead.
  test("S07-5 (fixed): a settings PUT without publicSlug keeps the tournament's public URL", async () => {
    const driver = track!.driver;
    const ctx = await createWinnersKnockout(driver, { label: "slug" });
    const before = (await tournamentOf(driver, ctx.tournamentId)).publicSlug;
    const body = { ...(await tournamentOf(driver, ctx.tournamentId)) } as Record<string, unknown>;
    const keep = ["name", "type", "timeControlType", "rounds", "sortingDisplay", "colorForHome", "pairingsAccordingTo", "ratedFide", "ratedNational", "pointsForBye", "pointsForRequestedBye", "koBracketFormat", "koGamesPerMatch", "koSeedingMethod", "koThirdPlaceMatch", "unratedHandling"];
    const res = await driver.rawRequest("PUT", t(ctx), { ...Object.fromEntries(keep.map((k) => [k, body[k]])), koTiebreakPolicy: "ARMAGEDDON" });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    const after = (await tournamentOf(driver, ctx.tournamentId)).publicSlug;
    test.info().annotations.push({ type: "s07-5", description: JSON.stringify({ before, after }) });
    expect(after).toBe(before);
  });

  // F-B11: a settings PUT writes only the fields its body names, and the body
  // is validated as the stored record with those fields over it: a partial
  // body needs nothing the row already has (the pairings page saves the
  // simultaneous round-robin host as `{ rrHostPlayerId }` alone; it once
  // answered 400 on the required fields), and the cross-field rules see the
  // stored value of every field the body leaves out.
  test("F-B11: a partial settings PUT is valid; the cross-field rules see the stored values", async () => {
    const driver = track!.driver;
    const ctx = await createWinnersKnockout(driver, { label: "partial" });
    const before = await tournamentOf(driver, ctx.tournamentId);
    const res = await driver.rawRequest("PUT", t(ctx), { koTiebreakPolicy: "ARMAGEDDON" });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    const after = await tournamentOf(driver, ctx.tournamentId);
    expect(after.koTiebreakPolicy).toBe("ARMAGEDDON");
    for (const k of ["name", "rounds", "publicSlug", "koBracketFormat", "koSeedingMethod", "visibility"]) {
      expect(after[k], k).toEqual(before[k]);
    }
    // Club protection is off: a threshold alone is refused on the threshold.
    const threshold = await driver.rawRequest("PUT", t(ctx), { clubProtectionMinScore: 2 });
    expect(threshold.status).toBe(400);
    expect((threshold.body as { details: { path: string[] }[] }).details.map((i) => i.path.join("."))).toEqual(["clubProtectionMinScore"]);
    // A sent field is still validated on its own.
    expect((await driver.rawRequest("PUT", t(ctx), { name: "" })).status).toBe(400);

    // The simultaneous round robin: the pairings page's `{ rrHostPlayerId }`.
    const rr = new TournamentBuilder().withName(`F-B11 simultaneous ${uniqueId()}`).roundRobin("simultaneous").withRounds(1).withPublicSlug().build();
    const created = await driver.rawRequest("POST", "/api/tournaments", rr);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const rid = (created.body as { id: string }).id;
    expect((await driver.rawRequest("POST", `/api/tournaments/${rid}/players/bulk`, { players: generatePlayers(5) })).status).toBe(201);
    const host = (await driver.getPlayers(rid))[0].id;
    const saved = await driver.rawRequest("PUT", `/api/tournaments/${rid}`, { rrHostPlayerId: host });
    expect(saved.status, JSON.stringify(saved.body).slice(0, 300)).toBe(200);
    expect((await tournamentOf(driver, rid)).rrHostPlayerId).toBe(host);
  });

  // S07-6 (fixed, FINDING-09): a completed knockout round with a level match
  // (DRAW in a one-game match): the next POST …/rounds answers 409
  // KO_MATCH_TIED, and GET …/rounds/next/readiness names the same block (it
  // once answered `ready: true, blocks: []`). Readiness runs the per-type
  // planner in check mode behind the prelude (checkNextRoundGenerator,
  // src/lib/pairing/round-generation/readiness.ts), so a generator's own
  // refusal (knockout-individual.ts, knockout-double-elim.ts) is explained
  // before the button is pressed. Same class as FINDING-03.
  test("S07-6 (fixed): readiness names KO_MATCH_TIED, the refusal of the next knockout round", async () => {
    const driver = track!.driver;
    const ctx = await createWinnersKnockout(driver, { label: "tied-readiness" });
    await postKo(driver, ctx);
    const r1 = await koRound(driver, ctx, 1);
    const first = realMatches(r1)[0];
    await enter(driver, ctx, 1, [{ pairingId: first.games[0].id, result: "DRAW" }, ...decide(ctx, r1, { slots: realMatches(r1).slice(1).map((m) => m.slot) })]);
    const ready = await readinessOf(driver, ctx);
    const res = await postRound(driver, ctx.tournamentId);
    test.info().annotations.push({ type: "s07-6", description: JSON.stringify({ ready: ready.ready, blocks: ready.blocks.map((b) => b.block.code), post: res.status, code: (res.body as { code?: string }).code }) });
    expect((res.body as { code?: string }).code).toBe("KO_MATCH_TIED");
    expect(ready.ready, "readiness agrees with the POST").toBe(false);
    expect(ready.blocks.map((b) => b.block.code)).toContain("KO_MATCH_TIED");
  });

  // S07-7 (fixed, FINDING-10): double elimination — W-R2 and L-R1 are
  // generated together (rounds 2, 3); the arbiter deletes the loser round
  // only (DELETE rounds/3, the latest: 200), plays W-R2 and generates. The
  // dispatcher paired W-R3 and an L-R1 of the W-R2 losers — the round-1
  // losers out after one loss. It now pairs the missing loser round first
  // (L-R1 of the round-1 losers, alone), then the brackets go on as usual
  // (planMissingLoserRound, src/lib/pairing/round-generation/knockout-double-elim.ts).
  test("S07-7 (fixed): double elimination — after deleting the loser round alone, the next POST pairs it again", async () => {
    const driver = track!.driver;
    const ctx = await createWinnersKnockout(driver, { bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "SINGLE_FINAL", label: "de-delete-loser" });
    await postKo(driver, ctx);
    const r1 = await koRound(driver, ctx, 1);
    await enter(driver, ctx, 1, decide(ctx, r1));
    const losers = realMatches(await koRound(driver, ctx, 1)).map((m) => (matchWinner(m) === m.a ? m.b! : m.a));
    expect(await postKo(driver, ctx)).toEqual([2, 3]);
    expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/3`)).status).toBe(200);
    await enter(driver, ctx, 2, decide(ctx, await koRound(driver, ctx, 2)));
    const res = await postRound(driver, ctx.tournamentId);
    const created = res.status === 201 ? ((Array.isArray(res.body) ? res.body : [res.body]) as { roundNumber: number; koBracketType: string }[]) : [];
    const inLoserRounds = new Set<string>();
    for (const c of created.filter((x) => x.koBracketType === "LOSER")) {
      for (const p of (await koRound(driver, ctx, c.roundNumber)).pairings) {
        inLoserRounds.add(p.whitePlayerId);
        if (p.blackPlayerId) inLoserRounds.add(p.blackPlayerId);
      }
    }
    test.info().annotations.push({
      type: "s07-7",
      description: JSON.stringify({ status: res.status, created, missing: keys(ctx, losers.filter((id) => !inLoserRounds.has(id))) }),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(created.map((c) => c.koBracketType), "the missing loser round alone").toEqual(["LOSER"]);
    expect(keys(ctx, losers.filter((id) => !inLoserRounds.has(id))), "round-1 losers in no loser-bracket round").toEqual([]);
  });
  // F-A7 (follow-up of the Altbach findings): a knockout round made only of
  // byes — every opponent in it withdrew — was created PAIRED and blocked the
  // next round for good (PREVIOUS_ROUND_INCOMPLETE: there is no result to
  // enter); a finalist or grand-final participant withdrawn before the final
  // (its reset) was unhandled: both stayed "still in" at rank 1. Now a bracket
  // round of byes only is created COMPLETED (round-generation/plan.ts,
  // `isByeOnlyBracketRound`); a withdrawn finalist loses the final by
  // walkover: the bracket is decided, the other one is the champion, the
  // withdrawn one second; both withdrawn: nobody takes the title, they share
  // rank 1 (bracket-ranking.ts, round-dispatch.ts, knockout-double-elim.ts).
  // Small fields (8 and 4 players) keep the end of the bracket close; the
  // F-A8 checks below reuse them.
  test.describe("small brackets", () => {
    type Row = { id: string; whitePlayerId: string; blackPlayerId: string | null; result: string; koBracketSlot: number | null };
    type Round = { roundNumber: number; status: string; koBracketType: string | null; pairings: Row[] };

    async function smallKnockout(
      driver: TournamentDriver,
      players: number,
      ko: { bracketFormat: "SINGLE_ELIMINATION" | "DOUBLE_ELIMINATION"; grandFinalMode?: "SINGLE_FINAL" | "BRACKET_RESET" },
    ): Promise<AltbachContext> {
      const body = new TournamentBuilder().withName(`F-A7 ${ko.bracketFormat} ${uniqueId()}`).withRounds(5).knockout(ko).withPublicSlug().build();
      const created = await driver.rawRequest("POST", "/api/tournaments", { ...body, koTiebreakPolicy: "MANUAL" });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const tid = (created.body as { id: string }).id;
      const bulk = await driver.rawRequest("POST", `/api/tournaments/${tid}/players/bulk`, { players: generatePlayers(players) });
      expect(bulk.status, JSON.stringify(bulk.body)).toBe(201);
      return { tournamentId: tid, acceptedBlocks: [] } as unknown as AltbachContext;
    }

    async function roundOf(driver: TournamentDriver, ctx: AltbachContext, n: number): Promise<Round> {
      const res = await driver.rawRequest("GET", `${t(ctx)}/rounds/${n}`);
      expect(res.status).toBe(200);
      return res.body as Round;
    }

    /** White wins every open game of round `n`; the advancers (winners and bye holders) in slot order. */
    async function whiteWins(driver: TournamentDriver, ctx: AltbachContext, n: number): Promise<string[]> {
      const round = await roundOf(driver, ctx, n);
      const open = round.pairings.filter((p) => p.blackPlayerId !== null && p.result === "NOT_PLAYED");
      if (open.length > 0) await enter(driver, ctx, n, open.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })));
      return [...round.pairings].sort((a, b) => (a.koBracketSlot ?? 0) - (b.koBracketSlot ?? 0)).map((p) => p.whitePlayerId);
    }

    async function ranksOf(driver: TournamentDriver, ctx: AltbachContext): Promise<Record<string, number>> {
      const s = await koStandings(driver, ctx);
      return Object.fromEntries(s.entries.map((e) => [e.playerId, e.rank]));
    }

    /** The ranks of the public `standings.json` and of the kiosk standings snapshot, asserted equal. */
    async function publicRanksOf(driver: TournamentDriver, slug: string): Promise<Record<string, number>> {
      const pub = await driver.rawRequest("GET", `/api/public/tournaments/${slug}/standings.json`);
      expect(pub.status).toBe(200);
      const rows = (pub.body as { data: { rows: { rank: number; playerId: string }[] } }).data.rows;
      const kiosk = await driver.rawRequest("GET", `/api/public/tournaments/${slug}/snapshot/standings`);
      expect(kiosk.status).toBe(200);
      const kioskRows = (kiosk.body as { rows: { rank: number; playerId: string }[] }).rows;
      expect(kioskRows.map((r) => [r.playerId, r.rank]), "kiosk = public standings.json").toEqual(rows.map((r) => [r.playerId, r.rank]));
      expect(rows.map((r) => r.rank), "ordered by rank").toEqual([...rows.map((r) => r.rank)].sort((a, b) => a - b));
      return Object.fromEntries(rows.map((r) => [r.playerId, r.rank]));
    }

    const slugOf = async (driver: TournamentDriver, ctx: AltbachContext) => String((await tournamentOf(driver, ctx.tournamentId)).publicSlug);

    /** `POST …/rounds` answering 200: the bracket is decided, the tournament completed. */
    async function expectDecided(driver: TournamentDriver, ctx: AltbachContext): Promise<void> {
      const res = await postRound(driver, ctx.tournamentId);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await tournamentOf(driver, ctx.tournamentId)).status).toBe("COMPLETED");
    }

    test("F-A7: single elimination — a semi-final round of byes only completes itself; a finalist withdrawn before the final is second", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const ctx = await smallKnockout(driver, 8, { bracketFormat: "SINGLE_ELIMINATION" });
      expect(await postKo(driver, ctx)).toEqual([1]);
      const [w0, w1, w2, w3] = await whiteWins(driver, ctx, 1);

      // One player of each semi-final withdraws: both semi-finals are byes.
      await setActive(driver, ctx.tournamentId, "players", w1, false);
      await setActive(driver, ctx.tournamentId, "players", w3, false);
      expect(await postKo(driver, ctx)).toEqual([2]);
      const semis = await roundOf(driver, ctx, 2);
      expect(semis.pairings.map((p) => [p.whitePlayerId, p.blackPlayerId, p.result])).toEqual([
        [w0, null, "BYE"],
        [w2, null, "BYE"],
      ]);
      expect(semis.status, "nothing to enter: the round of byes is complete").toBe("COMPLETED");

      // A finalist withdraws before the final is paired: the other one wins by walkover.
      await setActive(driver, ctx.tournamentId, "players", w2, false);
      await expectDecided(driver, ctx);
      const ranks = await ranksOf(driver, ctx);
      expect({ champion: ranks[w0], withdrawnFinalist: ranks[w2], semi: [ranks[w1], ranks[w3]] }).toEqual({
        champion: 1,
        withdrawnFinalist: 2,
        semi: [3, 3],
      });
      track!.expectNoServerErrors(from);
    });

    /**
     * A 4-player double elimination up to the eve of the grand final: W-R1,
     * W-R2 + L-R1, L-R2 played (white wins); the next POST pairs the grand final.
     */
    async function doubleElimToGrandFinal(driver: TournamentDriver, mode: "SINGLE_FINAL" | "BRACKET_RESET") {
      const ctx = await smallKnockout(driver, 4, { bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: mode });
      expect(await postKo(driver, ctx)).toEqual([1]);
      await whiteWins(driver, ctx, 1);
      expect(await postKo(driver, ctx)).toEqual([2, 3]);
      const [winnerChampion] = await whiteWins(driver, ctx, 2);
      await whiteWins(driver, ctx, 3);
      expect(await postKo(driver, ctx)).toEqual([4]);
      expect((await roundOf(driver, ctx, 4)).koBracketType).toBe("LOSER");
      const [loserChampion] = await whiteWins(driver, ctx, 4);
      expect(winnerChampion).not.toBe(loserChampion);
      return { ctx, winnerChampion, loserChampion };
    }

    for (const mode of ["SINGLE_FINAL", "BRACKET_RESET"] as const) {
      test(`F-A7: double elimination ${mode} — a grand-final participant withdrawn before the grand final: no grand final, the other one is champion`, async () => {
        const driver = track!.driver;
        const from = track!.log.length;
        const { ctx, winnerChampion, loserChampion } = await doubleElimToGrandFinal(driver, mode);
        await setActive(driver, ctx.tournamentId, "players", winnerChampion, false);
        await expectDecided(driver, ctx);
        expect((await allRounds(driver, ctx)).map((r) => r.koBracketType)).not.toContain("GRAND_FINAL");
        const ranks = await ranksOf(driver, ctx);
        expect([ranks[loserChampion], ranks[winnerChampion]]).toEqual([1, 2]);
        track!.expectNoServerErrors(from);
      });
    }

    test("F-A7: double elimination — both grand-final participants withdrawn: decided, nobody takes the title (shared rank 1)", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const { ctx, winnerChampion, loserChampion } = await doubleElimToGrandFinal(driver, "SINGLE_FINAL");
      await setActive(driver, ctx.tournamentId, "players", winnerChampion, false);
      await setActive(driver, ctx.tournamentId, "players", loserChampion, false);
      await expectDecided(driver, ctx);
      const ranks = await ranksOf(driver, ctx);
      expect([ranks[winnerChampion], ranks[loserChampion]]).toEqual([1, 1]);
      expect(Object.values(ranks).sort()).toEqual([1, 1, 3, 4]);
      track!.expectNoServerErrors(from);
    });

    test("F-A7: double elimination BRACKET_RESET — a participant withdrawn before the reset: no reset, the other one is champion", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const { ctx, winnerChampion, loserChampion } = await doubleElimToGrandFinal(driver, "BRACKET_RESET");
      expect(await postKo(driver, ctx)).toEqual([5]);
      const gf = await roundOf(driver, ctx, 5);
      expect(gf.koBracketType).toBe("GRAND_FINAL");
      // The loser-bracket champion wins the grand final: a reset is due.
      await enter(driver, ctx, 5, gf.pairings.map((p) => ({ pairingId: p.id, result: p.whitePlayerId === loserChampion ? "WHITE_WIN" : "BLACK_WIN" })));
      await setActive(driver, ctx.tournamentId, "players", loserChampion, false);
      await expectDecided(driver, ctx);
      expect((await allRounds(driver, ctx)).map((r) => r.koBracketType)).not.toContain("GRAND_FINAL_RESET");
      const ranks = await ranksOf(driver, ctx);
      expect([ranks[winnerChampion], ranks[loserChampion]]).toEqual([1, 2]);
      track!.expectNoServerErrors(from);
    });
    // F-A8 (open-issues A3/A4): the public standings.json and the kiosk table
    // of a knockout keep the score table's rows and take the bracket's ranks —
    // the arbiter standings' (src/lib/standings/bracket-ranks.ts).
    test("F-A8: double elimination SINGLE_FINAL — standings.json and the kiosk rank the loser-bracket champion who won the grand final first, as the arbiter standings", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const { ctx, winnerChampion, loserChampion } = await doubleElimToGrandFinal(driver, "SINGLE_FINAL");
      expect(await postKo(driver, ctx)).toEqual([5]);
      const gf = await roundOf(driver, ctx, 5);
      await enter(driver, ctx, 5, gf.pairings.map((p) => ({ pairingId: p.id, result: p.whitePlayerId === loserChampion ? "WHITE_WIN" : "BLACK_WIN" })));
      await expectDecided(driver, ctx);
      const arbiter = await ranksOf(driver, ctx);
      expect([arbiter[loserChampion], arbiter[winnerChampion]]).toEqual([1, 2]);
      expect(await publicRanksOf(driver, await slugOf(driver, ctx))).toEqual(arbiter);
      track!.expectNoServerErrors(from);
    });

    test("F-A8: a knockout stage of a pipeline (Swiss, then a cut of 4) — standings.json and the kiosk rank the stage by its bracket", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const body = new TournamentBuilder().withName(`F-A8 pipeline ${uniqueId()}`).withRounds(3).withPublicSlug().build();
      const created = await driver.rawRequest("POST", "/api/tournaments", { ...body, koTiebreakPolicy: "MANUAL" });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const ctx = { tournamentId: (created.body as { id: string }).id, acceptedBlocks: [] } as unknown as AltbachContext;
      expect((await driver.rawRequest("POST", `${t(ctx)}/players/bulk`, { players: generatePlayers(8) })).status).toBe(201);
      expect(await postKo(driver, ctx)).toEqual([1]);
      await whiteWins(driver, ctx, 1);
      // Four players on 1 point, four on 0: a clean cut of 4 into an appended knockout stage.
      const converted = await driver.rawRequest("PUT", t(ctx), { action: "convertType", targetType: "KNOCKOUT", cutSize: 4, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(converted.status, JSON.stringify(converted.body)).toBe(200);
      expect((converted.body as { conversion: { mode: string; transitionPending?: boolean } }).conversion).toMatchObject({ mode: "append-stage", transitionPending: false });
      // The arbiter decides level matches: no automatic tiebreak games.
      const manual = await driver.rawRequest("PUT", t(ctx), { koTiebreakPolicy: "MANUAL" });
      expect(manual.status, JSON.stringify(manual.body)).toBe(200);
      expect(await postKo(driver, ctx)).toEqual([2]);
      // The semi-finals: a draw the arbiter decides for white, and a black win;
      // the final: white wins. By points the other semi-final loser (0) is
      // fourth behind the drawn one (½); the bracket has them both third.
      const semis = (await roundOf(driver, ctx, 2)).pairings.filter((p) => p.blackPlayerId);
      expect(semis).toHaveLength(2);
      await enter(driver, ctx, 2, [{ pairingId: semis[0].id, result: "DRAW" }, { pairingId: semis[1].id, result: "BLACK_WIN" }]);
      const pick = await driver.rawRequest("POST", `${t(ctx)}/rounds/2/resolve-tied-match`, { slotNumber: semis[0].koBracketSlot, winnerId: semis[0].whitePlayerId });
      expect(pick.status, JSON.stringify(pick.body)).toBe(200);
      expect(await postKo(driver, ctx)).toEqual([3]);
      await whiteWins(driver, ctx, 3);
      await expectDecided(driver, ctx);

      const stages = (await driver.rawRequest("GET", `${t(ctx)}/stages`)).body as { stages: { id: string; pairingSystem: string }[] };
      const koStage = stages.stages.find((s) => s.pairingSystem === "KNOCKOUT")!;
      const arbiter = await driver.rawRequest("GET", `${t(ctx)}/standings?stageId=${koStage.id}`);
      expect(arbiter.status).toBe(200);
      const bracket = arbiter.body as { variant: string; rows: { entrantId: string; rank: number }[] };
      expect(bracket.variant).toBe("bracket");
      const expected = Object.fromEntries(bracket.rows.map((r) => [r.entrantId, r.rank]));
      expect(Object.values(expected).sort()).toEqual([1, 2, 3, 3]);
      expect(expected[semis[1].whitePlayerId], "the semi-final loser without a point").toBe(3);
      expect(await publicRanksOf(driver, await slugOf(driver, ctx))).toEqual(expected);
      track!.expectNoServerErrors(from);
    });

    // F-C3: the progress table of a double elimination — "Upper R n" /
    // "Lower R n" columns, the grand final (and its reset); a player is out
    // after the second lost match and has empty cells on the side of the
    // bracket they never played.
    for (const mode of ["SINGLE_FINAL", "BRACKET_RESET"] as const) {
      test(`F-C3: double elimination ${mode} — the progress table labels winner and loser bracket rounds and the grand final`, async () => {
        const driver = track!.driver;
        const from = track!.log.length;
        const { ctx, winnerChampion, loserChampion } = await doubleElimToGrandFinal(driver, mode);
        // The loser-bracket champion wins the grand final (and the reset).
        expect(await postKo(driver, ctx)).toEqual([5]);
        const gf = await roundOf(driver, ctx, 5);
        await enter(driver, ctx, 5, gf.pairings.map((p) => ({ pairingId: p.id, result: p.whitePlayerId === loserChampion ? "WHITE_WIN" : "BLACK_WIN" })));
        if (mode === "BRACKET_RESET") {
          expect(await postKo(driver, ctx)).toEqual([6]);
          const reset = await roundOf(driver, ctx, 6);
          expect(reset.koBracketType).toBe("GRAND_FINAL_RESET");
          await enter(driver, ctx, 6, reset.pairings.map((p) => ({ pairingId: p.id, result: p.whitePlayerId === loserChampion ? "WHITE_WIN" : "BLACK_WIN" })));
        }
        await expectDecided(driver, ctx);

        const name = new Map((await players(driver, ctx)).map((p) => [p.id, p.name]));
        const table = await knockoutProgress(driver, ctx.tournamentId, await slugOf(driver, ctx));
        expect(table.columns).toEqual([
          "Upper R1",
          "Upper R2",
          "Lower R1",
          "Lower R2",
          "Grand Final",
          ...(mode === "BRACKET_RESET" ? ["Grand Final (Rückspiel)"] : []),
        ]);
        expect(table.rows.map((r) => [r.name, r.rank])).toEqual([
          [name.get(loserChampion), 1],
          [name.get(winnerChampion), 2],
          [expect.any(String), 3],
          [expect.any(String), 4],
        ]);
        const [champion, runnerUp] = table.rows;
        expect(champion.cells.filter((c) => c.endsWith("verl.")), "the loser-bracket champion lost once").toHaveLength(1);
        expect(champion.cells.slice(4).every((c) => c.endsWith("gew.")), "and won the grand final (and the reset)").toBe(true);
        expect(champion.cells.slice(2, 4).some((c) => c.endsWith("gew.")), "after a match in the loser bracket").toBe(true);
        expect(runnerUp.cells.slice(2, 4), "the winner-bracket champion never played the loser bracket").toEqual(["", ""]);
        expect(table.rows.slice(2).every((r) => r.cells[4] === ""), "only the finalists in the grand final").toBe(true);
        expectEliminatedRowsEmpty(table, 2);
        track!.expectNoServerErrors(from);
      });
    }

    // F-C3: KNOCKOUT_TEAM — a cell is the opposing team's row and the board
    // points of the match.
    test("F-C3: KNOCKOUT_TEAM — the progress table shows each match's board points, the champion first", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const body = new TournamentBuilder().withName(`F-C3 team ${uniqueId()}`).knockoutTeam(2).withPublicSlug().build();
      const created = await driver.rawRequest("POST", "/api/tournaments", { ...body, koTiebreakPolicy: "MANUAL" });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const tid = (created.body as { id: string }).id;
      await driver.addPlayersBulk(tid, generatePlayers(8));
      const roster = (await driver.getPlayers(tid)).sort((a, b) => a.startingRank - b.startingRank);
      for (const setup of generateTeams(4, 2, roster)) {
        const team = await driver.createTeam(tid, { name: setup.name, shortName: setup.shortName });
        await driver.assignMembers(tid, team.id, setup.memberAssignments);
      }
      const teams = await driver.getTeams(tid);
      const teamOf = new Map(teams.flatMap((tm) => tm.members.map((m) => [m.playerId, tm.id] as const)));
      const teamName = new Map(teams.map((tm) => [tm.id, tm.name]));
      /** The home team wins every board of round `n`; returns the winners. */
      const homeWins = async (n: number) => {
        const round = await driver.getRound(tid, n);
        const boards = (round.teamPairings ?? []).flatMap((tp) =>
          tp.awayTeam
            ? tp.boardPairings
                .filter((bp) => bp.blackPlayerId !== null)
                .map((bp) => ({ boardPairingId: bp.id, result: teamOf.get(bp.whitePlayerId) === tp.homeTeam.id ? "WHITE_WIN" : "BLACK_WIN" }))
            : [],
        );
        await driver.submitBoardResults(tid, n, boards);
        return (round.teamPairings ?? []).map((tp) => tp.homeTeam.id);
      };
      const ctx = { tournamentId: tid, acceptedBlocks: [] } as unknown as AltbachContext;
      expect(await postKo(driver, ctx)).toEqual([1]);
      await homeWins(1);
      expect(await postKo(driver, ctx)).toEqual([2]);
      const [champion] = await homeWins(2);
      await expectDecided(driver, ctx);

      const table = await knockoutProgress(driver, tid, await slugOf(driver, ctx));
      expect(table.columns).toEqual(["Halbfinale", "Finale"]);
      expect(table.rows.map((r) => r.rank)).toEqual([1, 2, 3, 3]);
      expect(table.rows[0].name).toBe(teamName.get(champion));
      expect(table.rows[0].cells.map((c) => c.replace(/^\d+ /, ""))).toEqual(["2–0 gew.", "2–0 gew."]);
      expect(table.rows[1].cells[1]).toMatch(/^1 0–2 verl\.$/);
      for (const loser of table.rows.slice(2)) expect(loser.cells).toEqual([expect.stringMatching(/^\d 0–2 verl\.$/), ""]);
      track!.expectNoServerErrors(from);
    });

    // F-C3: a knockout stage of a pipeline — the reports page prints the
    // stage's bracket progress table next to the Swiss stage's score table;
    // the public page shows it under the stage tab; Excel writes the stage
    // workbook, as for every whole-tournament table of a pipeline.
    test("F-C3: a knockout stage of a pipeline (Swiss, then a cut of 4) — the stage's progress table is its bracket's", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const body = new TournamentBuilder().withName(`F-C3 pipeline ${uniqueId()}`).withRounds(3).withPublicSlug().build();
      const created = await driver.rawRequest("POST", "/api/tournaments", { ...body, koTiebreakPolicy: "MANUAL" });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const ctx = { tournamentId: (created.body as { id: string }).id, acceptedBlocks: [] } as unknown as AltbachContext;
      expect((await driver.rawRequest("POST", `${t(ctx)}/players/bulk`, { players: generatePlayers(8) })).status).toBe(201);
      expect(await postKo(driver, ctx)).toEqual([1]);
      await whiteWins(driver, ctx, 1);
      const converted = await driver.rawRequest("PUT", t(ctx), { action: "convertType", targetType: "KNOCKOUT", cutSize: 4, acknowledge: ["CONVERT_AFTER_ROUNDS"] });
      expect(converted.status, JSON.stringify(converted.body)).toBe(200);
      expect(await postKo(driver, ctx)).toEqual([2]);
      await whiteWins(driver, ctx, 2);
      expect(await postKo(driver, ctx)).toEqual([3]);
      const [champion] = await whiteWins(driver, ctx, 3);
      await expectDecided(driver, ctx);

      const stages = (await driver.rawRequest("GET", `${t(ctx)}/stages`)).body as { stages: { id: string; pairingSystem: string }[] };
      const koStage = stages.stages.find((s) => s.pairingSystem === "KNOCKOUT")!;
      const name = new Map((await players(driver, ctx)).map((p) => [p.id, p.name]));
      const table = await knockoutProgress(driver, ctx.tournamentId, await slugOf(driver, ctx), { stageId: koStage.id, excelFile: /stages\.xlsx/ });
      expect(table.columns).toEqual(["Halbfinale", "Finale"]);
      expect(table.rows.map((r) => r.rank), "the four qualifiers only").toEqual([1, 2, 3, 3]);
      expect(table.rows[0].name).toBe(name.get(champion));
      expectEliminatedRowsEmpty(table, 1);
      track!.expectNoServerErrors(from);
    });

    // F-A9: the result views offer the way out of KO_RESULT_LATER_ROUND —
    // "Delete round N" (the latest round) — in the blocked-action dialog. The
    // round it names may be COMPLETED; a completed knockout round cannot be
    // deleted as it is, so the views reopen it first (`deleteLaterRound`,
    // src/components/pairing/round-api.ts). This is that request sequence.
    test("F-A9: KO_RESULT_LATER_ROUND names the latest round to delete; reopen + delete of a completed later round frees the result change", async () => {
      const driver = track!.driver;
      const from = track!.log.length;
      const ctx = await smallKnockout(driver, 8, { bracketFormat: "SINGLE_ELIMINATION" });
      expect(await postKo(driver, ctx)).toEqual([1]);
      await whiteWins(driver, ctx, 1);
      expect(await postKo(driver, ctx)).toEqual([2]);
      await whiteWins(driver, ctx, 2);
      expect((await roundOf(driver, ctx, 2)).status).toBe("COMPLETED");

      // Flip a round-1 winner who played round 2.
      const m = (await roundOf(driver, ctx, 1)).pairings.find((p) => p.blackPlayerId)!;
      await reopen(driver, ctx, 1);
      const flip = [{ pairingId: m.id, result: "BLACK_WIN" }];
      const refused = await driver.rawRequest("PATCH", `${t(ctx)}/rounds/1`, { results: flip });
      const block = expectBlock(refused, "KO_RESULT_LATER_ROUND", false);
      expect(block.workarounds.map((w) => w.id)).toEqual(["deleteRound", "openPairings"]);
      const del = block.workarounds.find((w) => w.id === "deleteRound")!;
      expect(del.kind).toBe("action");
      expect(del.params).toMatchObject({ roundNumber: 2 });

      // As it is, the completed round 2 cannot be deleted; reopened, it can.
      expect((await driver.rawRequest("DELETE", `${t(ctx)}/rounds/2`)).status).not.toBe(200);
      await reopen(driver, ctx, 2);
      const deleted = await driver.rawRequest("DELETE", `${t(ctx)}/rounds/2`);
      expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);

      // The change goes through, and round 2 pairs the new winner.
      await enter(driver, ctx, 1, flip);
      expect(await postKo(driver, ctx)).toEqual([2]);
      const r2 = new Set((await roundOf(driver, ctx, 2)).pairings.flatMap((p) => [p.whitePlayerId, p.blackPlayerId]));
      expect(r2.has(m.blackPlayerId!)).toBe(true);
      expect(r2.has(m.whitePlayerId)).toBe(false);
      track!.expectNoServerErrors(from);
    });
  });
});
