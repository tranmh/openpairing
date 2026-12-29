/**
 * Shared helpers for the refactor-parity UI specs.
 *
 * These specs pin the interactive flows of the components split in
 * docs/plans/maintainability-refactoring.md (Issue 5 / E3): PairingsView,
 * TeamPairingsView, KnockoutView, PlayerTable, TournamentForm and
 * TournamentWizard. They were run against the pre-split code and the split
 * code with identical results; each test drives ONLY the flow under test
 * through the browser (data is created through the driver's API helpers) and
 * asserts on the visible outcome AND on the request the flow sends.
 *
 * Run: E2E_DRIVER=ui BASE_URL=http://localhost:3000 npx playwright test \
 *      --config e2e/playwright.config.ts tests/ui/refactor-parity
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page, Request } from "@playwright/test";
import { expect } from "../../../fixtures/base";
import type { TournamentDriver, PairingData, RoundData } from "../../../drivers/tournament-driver";
import { PlayerBuilder } from "../../../data/player-builder";

/** First navigation to a page can trigger a cold Turbopack compile. */
export const FIRST_LOAD_TIMEOUT = 90_000;

/** Labels below are the English bundle: pin the locale cookie. */
export async function pinEnglish(context: BrowserContext, baseURL: string | undefined) {
  await context.addCookies([{ name: "NEXT_LOCALE", value: "en", url: baseURL! }]);
}

/** Goto with a generous timeout and wait until `ready` is visible. */
export async function openPage(page: Page, path: string, ready: () => ReturnType<Page["locator"]>) {
  await page.goto(path, { timeout: FIRST_LOAD_TIMEOUT });
  await expect(ready()).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
  // Server-rendered markup is visible before React hydrates it; a click or a
  // fill in that window is lost (or raced). React attaches its fiber to the
  // DOM node on hydration, so wait for that on the `ready` element.
  const handle = await ready().first().elementHandle();
  await page.waitForFunction(
    (el) => !!el && Object.keys(el).some((k) => k.startsWith("__reactFiber")),
    handle,
    { timeout: FIRST_LOAD_TIMEOUT },
  );
}

export interface CapturedRequest {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

export function toCaptured(req: Request): CapturedRequest {
  const url = new URL(req.url());
  let body: unknown = undefined;
  const raw = req.postData();
  if (raw !== null && raw !== "") {
    try {
      body = JSON.parse(raw);
    } catch {
      body = raw;
    }
  }
  return { method: req.method(), path: url.pathname, search: url.search, body };
}

/**
 * Records every non-GET request to `/api/` the page sends, in order. Lets a
 * test assert the exact mutation sequence of a flow (and that a cancelled
 * flow sends nothing).
 */
export function recordMutations(page: Page): CapturedRequest[] {
  const log: CapturedRequest[] = [];
  page.on("request", (req) => {
    if (req.method() === "GET") return;
    const url = new URL(req.url());
    if (!url.pathname.startsWith("/api/")) return;
    if (url.pathname.startsWith("/api/auth/")) return;
    log.push(toCaptured(req));
  });
  return log;
}

/** Runs `action` and returns the first matching request it triggers. */
export async function captureRequest(
  page: Page,
  method: string,
  path: RegExp,
  action: () => Promise<unknown>,
): Promise<CapturedRequest> {
  const pending = page.waitForRequest(
    (r) => r.method() === method && path.test(new URL(r.url()).pathname),
    { timeout: 60_000 },
  );
  await action();
  return toCaptured(await pending);
}

/** Players sorted by rating (descending), so the pre-R1 sort check passes. */
export function sortedPlayers(count: number, prefix = "Player") {
  return Array.from({ length: count }, (_, i) =>
    PlayerBuilder.create(i + 1)
      .withName(`${prefix} ${String(i + 1).padStart(2, "0")}`)
      .withRating(2200 - i * 50)
      .build(),
  );
}

/** Players in ASCENDING rating order: fails the pre-R1 sort check. */
export function unsortedPlayers(count: number, prefix = "Player") {
  return Array.from({ length: count }, (_, i) =>
    PlayerBuilder.create(i + 1)
      .withName(`${prefix} ${String(i + 1).padStart(2, "0")}`)
      .withRating(1200 + i * 100)
      .build(),
  );
}

export async function getRoundPairings(
  driver: TournamentDriver,
  tournamentId: string,
  roundNumber: number,
): Promise<PairingData[]> {
  const pairings = await driver.getPairings(tournamentId, roundNumber);
  return [...pairings].sort((a, b) => a.boardNumber - b.boardNumber);
}

/** Every game of a round gets "1-0" (byes are left alone). */
export async function completeRound(
  driver: TournamentDriver,
  tournamentId: string,
  round: RoundData | number,
): Promise<void> {
  const roundNumber = typeof round === "number" ? round : round.roundNumber;
  const pairings = await getRoundPairings(driver, tournamentId, roundNumber);
  const results = pairings
    .filter((p) => p.blackPlayerId !== null)
    .map((p) => ({ pairingId: p.id, result: "WHITE_WIN" }));
  await driver.submitResults(tournamentId, roundNumber, results);
}

/** The read-mode pairings table rows (one per board). */
export function pairingRows(page: Page) {
  return page.locator("table.bg-table-pairings tbody tr");
}

/** `[white, black]` names of a read-mode row; black is "(bye)" on a bye row. */
export async function rowNames(page: Page, index: number): Promise<[string, string]> {
  const row = pairingRows(page).nth(index);
  const white = (await row.locator("td.cell-white").innerText()).trim();
  const black = (await row.locator("td.cell-black").innerText()).trim();
  return [white, black];
}

/**
 * With PARITY_DUMP_DIR set, writes `value` as JSON to `<dir>/<name>.json`
 * after replacing every string in `replace` (ids, generated names, slugs) by
 * its placeholder, so two runs against different servers can be diffed.
 * A no-op otherwise.
 */
export function dumpForParity(name: string, value: unknown, replace: Record<string, string>) {
  const dir = process.env.PARITY_DUMP_DIR;
  if (!dir) return;
  const normalise = (v: unknown): unknown => {
    if (typeof v === "string") {
      let s = v;
      for (const [from, to] of Object.entries(replace)) {
        if (from) s = s.split(from).join(to);
      }
      return s;
    }
    if (Array.isArray(v)) return v.map(normalise);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalise(x)]));
    }
    return v;
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(normalise(value), null, 2)}\n`);
}

/** Name text of a player cell, without the rating/score suffix. */
export function nameOf(cellText: string): string {
  return cellText.split("(")[0].trim();
}
