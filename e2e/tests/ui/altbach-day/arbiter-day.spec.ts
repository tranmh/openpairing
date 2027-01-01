/**
 * The Altbach day in the browser (plan Step 4): one arbiter walks the real
 * SSGT grades 3-7 tournament (e2e/fixtures/altbach-2026/ssgt-kl3-7.json:
 * 14 unrated school children, grade levels "Kl 3/4" / "Kl 5/7", one child
 * withdrawn after round 2, 7 rounds) through the UI, the way a human would,
 * inside an event that also holds the grades 1-2 tournament.
 *
 * Setup shortcuts through the API: the arbiter account, the event and the
 * sibling tournament (grades 1-2). Everything that is the subject of a step
 * is clicked. The pairings are the app's own (the field is drawn by lot, as
 * the UI offers for an unrated field), so the results are entered by a fixed
 * rule (`RESULT_CYCLE`) rather than from the record; what is checked is that
 * every surface shows the same numbers as the server computes from the
 * entered results.
 *
 * Every page: no console errors / uncaught page errors / ≥ 500 answers /
 * failed requests (allowlist in arbiter-day-helpers.ts), no untranslated
 * i18n keys on screen. Main pages also: no horizontal overflow at 1280 and
 * 375 px; pages and dialogs: axe WCAG 2 A/AA (collected on the way, asserted
 * by the closing legs). The key dialogs run a second time in German.
 *
 * Legs: 1 wizard + settings (event, school tournament) · 2 player import
 * dialog + one child by hand · 3 unrated field: readiness, preview, lottery
 * · 4 round 1 results (a forfeit) · 5 round 2 via the preview, a missing
 * result, force-complete accepted, reopen (native confirm), correct · 6
 * withdrawal · 7 round 3 with a bye · 8 late entry 0/½/1 + notice · 9 move to
 * the sibling and back · 10 round under way: locked game, the late child
 * takes the bye board · 11 round 5 by hand + "pair remaining" · 12 regenerate
 * (confirm) + delete round · 13 round 7, the blocked "Next Round" · 14
 * convert / restore dialogs · 15 test copy: banner, extra round accepted,
 * fill-random, restore of the acceptance's backup · 16 reports, print,
 * downloads · 17 public pages, kiosk, event hub · 18 German · 19 closing sweep.
 * Problems found were pinned as `test.fail` legs named "FINDING S-UI-n: …";
 * fixed ones are plain legs titled "S-UI-n (fixed, FINDING-xx): …" that
 * assert the corrected behaviour.
 *
 * Run: E2E_SKIP_TEARDOWN=1 E2E_DRIVER=ui BASE_URL=http://localhost:3100 npx playwright test \
 *      --config e2e/playwright.config.ts --workers=1 e2e/tests/ui/altbach-day/arbiter-day.spec.ts
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { UiDriver } from "../../../drivers/ui-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";
import { createEvent, type CreatedEvent } from "../../../helpers/events";
import {
  closingSweep,
  createAltbachTournament,
  importOrder,
  loadAltbach,
  standingsRows,
  tracked,
  type AltbachContext,
  type Tracked,
} from "../../../helpers/altbach";
import { readiness } from "../../../helpers/blocks";
import { FIRST_LOAD_TIMEOUT, openPage, pinEnglish } from "../refactor-parity/parity-helpers";
import {
  axeViolations,
  type AxeHit,
  expectNoRawI18nKeys,
  horizontalOverflow,
  rawI18nKeys,
  retryReads,
  watchPageHealth,
} from "./arbiter-day-helpers";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const FIXTURE = loadAltbach("ssgt-kl3-7");
const PLAYERS = importOrder(FIXTURE);
/** The child added by hand in the player form (the one withdrawn after round 2 in reality). */
const BY_HAND = PLAYERS.find((p) => p.key === "A171")!;
const IMPORTED = PLAYERS.filter((p) => p.key !== BY_HAND.key);

/** Results clicked board by board (board i gets RESULT_CYCLE[(i + round) % n]). */
const RESULT_CYCLE = ["1 - 0", "0 - 1", "½ - ½", "1 - 0", "0 - 1", "1 - 0", "0 - 1"];
const RESULT_CODE: Record<string, string> = {
  "1 - 0": "WHITE_WIN",
  "0 - 1": "BLACK_WIN",
  "½ - ½": "DRAW",
  "1 - 0 ff": "WHITE_WIN_FORFEIT",
  "0 - 1 ff": "BLACK_WIN_FORFEIT",
  "0 - 0 ff": "DOUBLE_FORFEIT",
};
/** Points of [white, black] per stored result (bye rows: white only). */
const POINTS: Record<string, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [0.5, 0.5],
  BYE: [1, 0],
  HALF_POINT_BYE: [0.5, 0],
  ZERO_POINT_BYE: [0, 0],
  NOT_PLAYED: [0, 0],
};

// ─── Shared state of the walk ─────────────────────────────────────────────

let context: BrowserContext;
let page: Page;
let driver: TournamentDriver;
let requests: Tracked;
let health: ReturnType<typeof watchPageHealth>;
let event: CreatedEvent;
let sibling: AltbachContext;
let tid = "";
let slug = "";
const tournamentName = `SSGT Altbach Kl. 3-7 ${uniqueId()}`;
/** What the preview dialog showed on the unrated field (leg 3). */
let unratedPreview: { failed: boolean; text: string; commitEnabled: boolean; drawOpensLottery: boolean } | null = null;
/** The column targets the player import dialog offers (leg 2). */
let importFieldOptions: string[] = [];
/** The players heading 3 s after the withdrawal click (leg 6). */
let headingAfterWithdrawal = "";

// ─── Audits collected on the way (asserted by the closing legs) ──────────

interface PageAudit {
  label: string;
  url: string;
  axe: AxeHit[];
  /** px wider than the viewport at 1280 / 375 (main pages only). */
  overflow?: { w1280: number; w375: number; offenders: string[] };
}
const audits: PageAudit[] = [];

/**
 * axe WCAG 2 A/AA of the page (or of `include`, e.g. an open dialog), and
 * for a main page (`overflow: true`) the horizontal overflow at 1280 and at
 * 375 px. Collected, not asserted here: the closing legs assert them, so one
 * known layout problem does not stop the walk.
 */
async function audit(label: string, opts: { include?: string; overflow?: boolean; allow?: string[] } = {}) {
  const entry: PageAudit = {
    label,
    url: new URL(page.url()).pathname,
    axe: await axeViolations(page, { include: opts.include, allow: opts.allow }),
  };
  if (opts.overflow) {
    const wide = await horizontalOverflow(page);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(300);
    const narrow = await horizontalOverflow(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    entry.overflow = { w1280: wide.overflow, w375: narrow.overflow, offenders: [...wide.offenders, ...narrow.offenders] };
  }
  audits.push(entry);
  // A dialog / sheet / panel must also fit a phone (not the editor's whole `main`).
  if (opts.include && opts.include !== "main") await fitsPhone(label, opts.include);
}

/** axe rules about a control's accessible name (asserted by S-UI-9a). */
const NAME_RULES = ["button-name", "label", "select-name", "link-name", "aria-input-field-name"];

/** The axe hits of every audit whose rule id passes `keep`, by audit. */
function axeHits(keep: (id: string) => boolean) {
  return audits
    .map((a) => ({ label: a.label, url: a.url, axe: a.axe.filter((v) => keep(v.id)) }))
    .filter((a) => a.axe.length > 0);
}

// ─── Small page helpers ───────────────────────────────────────────────────

/** Navigate, wait for `ready` and hydration; then the page-health checks of every page. */
async function visit(path: string, ready: () => Locator, label = path) {
  await openPage(page, path, ready);
  await expectNoRawI18nKeys(page, label);
  health.expectClean(label);
}

const pairingRows = () => page.locator("table.bg-table-pairings tbody tr");
/** The report type select of the reports toolbar (a Base UI select; the header's language picker is a native select). */
const reportSelector = () => page.locator('button[role="combobox"]').first();
const roundChip = (n: number) => page.getByRole("button", { name: new RegExp(`^Round ${n}(?!\\d)`) });
const statusTag = () => page.locator("span.bg-tag").filter({ hasText: /^(Paired|In Progress|Completed|Pending)$/ });

/** Pick `label` in the result select of read-mode row `row`; waits for the PATCH answer. */
async function clickResult(row: number, label: string) {
  const select = pairingRows().nth(row).getByRole("combobox");
  const answer = page.waitForResponse(
    (r) => r.request().method() === "PATCH" && /\/api\/tournaments\/[^/]+\/rounds\/\d+$/.test(new URL(r.url()).pathname),
    { timeout: 60_000 },
  );
  await select.click();
  await page.getByRole("option", { name: label, exact: true }).click();
  const res = await answer;
  expect(res.status(), `result ${label} on row ${row}: ${await res.text()}`).toBe(200);
  // The select sends the result it shows.
  const sent = res.request().postDataJSON() as { results?: { result: string }[] };
  expect(sent.results?.[0]?.result, `PATCH body of ${label}`).toBe(RESULT_CODE[label]);
  await expect(select).toContainText(label);
}

/** Read-mode rows as { white, black, result } (bye: black ""). */
async function shownRows() {
  const out: { white: string; black: string; result: string }[] = [];
  const rows = pairingRows();
  for (let i = 0; i < (await rows.count()); i++) {
    const row = rows.nth(i);
    const name = async (cell: string) =>
      ((await row.locator(cell).innerText()).split("(")[0] ?? "").trim();
    out.push({
      white: await name("td.cell-white"),
      black: (await row.locator("td.cell-black").innerText()).includes("(bye)") ? "" : await name("td.cell-black"),
      result: (await row.locator("td.cell-result").innerText()).trim(),
    });
  }
  return out;
}

/** Points per player id from the rounds the server holds (independent of the standings code). */
async function pointsFromRounds(upTo: number) {
  const pts = new Map<string, number>();
  for (let n = 1; n <= upTo; n++) {
    const round = await driver.getRound(tid, n);
    for (const p of round.pairings ?? []) {
      const [w, b] = POINTS[p.result] ?? [NaN, NaN];
      pts.set(p.whitePlayerId, (pts.get(p.whitePlayerId) ?? 0) + w);
      if (p.blackPlayerId) pts.set(p.blackPlayerId, (pts.get(p.blackPlayerId) ?? 0) + b);
    }
  }
  return pts;
}

/** The dashboard standings table as name → score (the "Score" column). */
async function shownStandings(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const header = (await page.locator("table thead tr").first().locator("th").allInnerTexts()).map((h) => h.trim().toLowerCase()); // headers may be upper-cased by CSS
  const nameCol = header.indexOf("name");
  const scoreCol = header.indexOf("score");
  expect(nameCol, `standings header ${header.join("|")}`).toBeGreaterThanOrEqual(0);
  expect(scoreCol, `standings header ${header.join("|")}`).toBeGreaterThanOrEqual(0);
  const rows = page.locator("table tbody tr");
  for (let i = 0; i < (await rows.count()); i++) {
    const cells = await rows.nth(i).locator("td").allInnerTexts();
    if (cells.length <= scoreCol) continue;
    // A withdrawn player's name carries a "(withdrawn)" marker.
    out.set(cells[nameCol].replace(/\(.*\)/, "").trim(), Number(cells[scoreCol].trim().replace(",", ".")));
  }
  return out;
}

/** Name → id of the tournament's players. */
async function playerIds(id = tid) {
  return new Map((await driver.getPlayers(id)).map((p) => [p.name, p.id]));
}

/** Standings page after round `n`: same score per player as the API standings and as the rounds add up to. */
async function checkStandingsPage(n: number) {
  await visit(`/tournaments/${tid}/standings`, () => page.locator("table tbody tr").first(), `standings after round ${n}`);
  const shown = await shownStandings();
  const api = await standingsRows(driver, tid);
  const fromRounds = await pointsFromRounds(n);
  const apiByName = new Map(api.map((r) => [r.name, r.score]));
  const ids = await playerIds();
  const computed = new Map([...ids].map(([name, id]) => [name, fromRounds.get(id) ?? 0]));
  for (const [name, score] of shown) {
    expect(score, `standings page vs API: ${name}`).toBe(apiByName.get(name));
    // Every row adds up — a withdrawn player's too: the points scored before
    // the withdrawal stay (S-UI-4, fixed).
    expect(score, `standings page vs rounds: ${name}`).toBe(computed.get(name));
  }
  expect(shown.size, "standings page rows").toBe(api.length);
}

// ─── Late entry / move ────────────────────────────────────────────────────

const LATE = "Player Late Arrival";
const MISSED = {
  ZERO_POINT_BYE: "0 points (absent)",
  HALF_POINT_BYE: "½ point (bye)",
  BYE: "1 point (bye)",
} as const;
let moveBackBody: Record<string, unknown> | null = null;
let moveBackMissed = "";
let moveBackBlock = "";
/** Leg 14: the convert dialog's text, the settings type hint, the players Move help. */
let convertText = "";
let settingsTypeHint = "";
let moveHelp = "";
/** Leg 15: the test copy. */
let copyId = "";
/** Leg 16: what each report showed, the print dialog's copy toast, the DWZ click. */
const reportContent: { label: string; url: string; rows: number; text: number }[] = [];
let printCopyToast: { type: string; text: string } | null = null;
let dwzOutcome = "";
/** Leg 16: the TRF export's missing-data warning ("" when it downloaded straight away). */
let trfWarning = "";
/** Leg 17: the public progress table's round-7 column. */
const progressScores = new Map<string, number>();

// ─── German pass ──────────────────────────────────────────────────────────

const DE = JSON.parse(readFileSync(resolve(__dirname, "..", "..", "..", "..", "messages", "de.json"), "utf8")) as Record<string, unknown>;

/** A string of de.json by dotted path (`pairing.nextRound`). */
function de(path: string): string {
  const v = path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], DE);
  if (typeof v !== "string") throw new Error(`de.json: no string at ${path}`);
  return v;
}

/** Problems of the German dialogs (leg 18), asserted by leg 19. */
const germanIssues: string[] = [];

/** The open element `selector` in German: no raw keys in it, no overflow out of a 375 px viewport, axe. */
async function germanDialog(label: string, selector: string) {
  const el = page.locator(selector).first();
  await expect(el).toBeVisible({ timeout: 30_000 });
  const keys = (await rawI18nKeys(page)).filter(Boolean);
  if (keys.length) germanIssues.push(`${label}: raw keys ${keys.join(", ")}`);
  await audit(label, { include: selector });
}

/** Dialogs / sheets wider than a 375 px phone (or scrolling sideways inside), with the widest children. */
const narrowIssues: string[] = [];

async function fitsPhone(label: string, selector: string) {
  const el = page.locator(selector).first();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.waitForTimeout(400);
  const box = await el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const offenders = Array.from(node.querySelectorAll<HTMLElement>("*"))
      .map((c) => ({ c, right: c.getBoundingClientRect().right }))
      .filter((x) => x.right > r.right + 1)
      .sort((a, b) => b.right - a.right)
      .slice(0, 3)
      .map((x) => `<${x.c.tagName.toLowerCase()} "${(x.c.innerText ?? "").slice(0, 40).replace(/\s+/g, " ")}"> right=${Math.round(x.right)}`);
    return { left: r.left, right: r.right, scroll: node.scrollWidth - node.clientWidth, offenders };
  });
  if (box.left < -1 || box.right > 376 || box.scroll > 1) {
    narrowIssues.push(
      `${label}: overflows at 375 px (left ${Math.round(box.left)}, right ${Math.round(box.right)}, inner +${box.scroll}) — ${box.offenders.join(", ")}`,
    );
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function chooseMissed(testId: string, label: string) {
  await page.getByTestId(testId).click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await expect(page.getByTestId(testId)).toContainText(label);
}

/** The id of the late entrant's (active) row. */
async function lateId(): Promise<string> {
  const rows = (await driver.getPlayers(tid)).filter((p) => p.name === LATE);
  expect(rows.length, "the late entrant's rows").toBeGreaterThan(0);
  return (rows.find((p) => p.active !== false) ?? rows[0]).id;
}

/** The late entrant's bye rows in rounds 1-3 (round → result). */
async function lateByes(): Promise<Record<number, string>> {
  const id = await lateId();
  const out: Record<number, string> = {};
  for (const n of [1, 2, 3]) {
    const row = ((await driver.getRound(tid, n)).pairings ?? []).find((p) => p.whitePlayerId === id && p.blackPlayerId === null);
    if (row) out[n] = row.result;
  }
  return out;
}

async function openMoveDialog(tournamentId: string, playerName: string) {
  await visit(`/tournaments/${tournamentId}/players`, () => page.locator("tbody tr").first(), "players (move)");
  await page.getByRole("checkbox", { name: `Select ${playerName}` }).click();
  await page.getByRole("button", { name: "Move 1", exact: true }).click();
  const dialog = page.getByTestId("player-move-dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

// ─── The walk ─────────────────────────────────────────────────────────────

test.describe.serial("Altbach day in the browser: SSGT grades 3-7", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.describe.configure({ retries: 0 });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(180_000);
    context = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 900 } });
    await pinEnglish(context, BASE_URL);
    page = await context.newPage();
    health = watchPageHealth(page);
    // Every request the spec itself sends (setup shortcuts, checks) is logged too.
    requests = tracked(retryReads(new UiDriver(page, BASE_URL)));
    driver = requests.driver;
    const email = `${uniqueId()}@test.local`;
    await driver.registerUser(`Arbiter ${email}`, email, "Test123!");
    await promoteToArbiter(email);
    await driver.login(email, "Test123!");
    // Setup shortcut: the event and its other tournament (grades 1-2, not started).
    event = await createEvent(driver, { name: `Altbach 14.06.2026 ${uniqueId()}` });
    sibling = await createAltbachTournament(driver, loadAltbach("ssgt-kl1-2"), {
      eventId: event.id,
      fields: { unratedHandling: "SORT_TO_END" },
    });
    health.take();
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test("1 · the wizard creates the tournament; settings put it into the event as a school tournament", async () => {
    test.setTimeout(360_000);
    const stepTitle = (title: string) => page.locator(".bg-form-card :is(h2, h3, h4)", { hasText: new RegExp(`^${title}$`) });
    const next = () => page.getByRole("button", { name: "Next", exact: true }).click();

    await test.step("open the wizard, pick Swiss system", async () => {
      await visit("/tournaments/new", () => stepTitle("Tournament type"), "wizard");
      await audit("wizard: type step", { overflow: true });
      await page.getByRole("button", { name: /^Swiss System(?! for Teams)/ }).click();
      await next();
    });
    await test.step("basics: name, date, location", async () => {
      await expect(stepTitle("Basics")).toBeVisible();
      await page.locator("#name").fill(tournamentName);
      await page.locator("#dateFrom").fill(FIXTURE.date);
      await page.locator("#dateTo").fill(FIXTURE.date);
      await page.locator("#location").fill("Altbach");
      await next();
    });
    await test.step("format: 7 rounds", async () => {
      await expect(stepTitle("Format & rounds")).toBeVisible();
      await page.locator("#rounds").fill(String(FIXTURE.roundCount));
      await next();
      await expect(stepTitle("Scoring & rating")).toBeVisible();
      await next();
    });
    await test.step("review and create", async () => {
      await expect(stepTitle("Review & create")).toBeVisible();
      await expect(page.locator(".bg-form-card")).toContainText(tournamentName);
      await expectNoRawI18nKeys(page, "wizard review");
      await page.getByRole("button", { name: "Create tournament", exact: true }).click();
      await page.waitForURL((u) => /^\/tournaments\/[^/]+$/.test(u.pathname) && u.pathname !== "/tournaments/new", {
        timeout: 60_000,
      });
      tid = new URL(page.url()).pathname.split("/")[2];
      const t = await driver.getTournament(tid);
      expect(t).toMatchObject({ name: tournamentName, type: "SWISS", rounds: 7 });
      slug = (t as unknown as { publicSlug: string }).publicSlug;
      expect(slug).toBeTruthy();
    });

    await test.step("settings: join the event, mark as school tournament, save", async () => {
      await visit(`/tournaments/${tid}/edit`, () => page.locator("#name"), "settings");
      const search = page.getByRole("textbox", { name: "Search event…" });
      await search.fill(event.name.split(" ").pop()!);
      await page.getByRole("button", { name: new RegExp(event.name) }).click();
      await page.getByRole("tab", { name: "Other", exact: true }).click();
      await page.locator("#isSchoolTournament").check();
      const saved = page.waitForResponse(
        (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === `/api/tournaments/${tid}`,
        { timeout: 60_000 },
      );
      await page.getByRole("button", { name: "Save Changes", exact: true }).click();
      expect((await saved).status()).toBe(200);
      const t = (await driver.getTournament(tid)) as unknown as { eventId: string; isSchoolTournament: boolean };
      expect(t.eventId).toBe(event.id);
      expect(t.isSchoolTournament).toBe(true);
    });

    await test.step("the overview names the event and switches to the sibling", async () => {
      await visit(`/tournaments/${tid}`, () => page.getByTestId("convert-type-trigger"), "overview");
      const switcher = page.getByRole("navigation", { name: "Switch event section" });
      await expect(switcher.getByRole("link", { name: tournamentName })).toBeVisible();
      await expect(switcher.getByRole("link", { name: sibling.fixture.name, exact: false })).toHaveCount(1);
    });
  });

  test("2 · players: the import dialog brings 13 children with their grade levels, the 14th is added by hand", async () => {
    test.setTimeout(360_000);
    const csv = [
      "Name,Club,Sex,Birth,Grade",
      ...IMPORTED.map((p) => [p.name, p.club ?? "", p.sex === "W" ? "F" : (p.sex ?? ""), p.birthYear ?? "", p.category ?? ""].join(",")),
    ].join("\n");

    await test.step("open the import dialog, choose the CSV file", async () => {
      await visit(`/tournaments/${tid}/players`, () => page.getByRole("button", { name: "Import Players" }), "players (empty)");
      await page.getByRole("button", { name: "Import Players" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "ssgt-kl3-7.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv, "utf8"),
      });
      await expect(dialog.getByRole("button", { name: `Import ${IMPORTED.length} Players` })).toBeEnabled();
      await audit("player import dialog (mapping)", { include: '[role="dialog"]' });
      // What a column can be mapped to (the grade level is what a school tournament needs).
      await dialog.getByRole("combobox").first().click();
      await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
      importFieldOptions = (await page.getByRole("listbox").getByRole("option").allInnerTexts()).map((o) => o.trim());
      expect(importFieldOptions).toContain("Club");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await expect(dialog).toBeVisible();
      // The "Grade" column is recognised as the grade level (FINDING-35).
      await expect(dialog.getByRole("combobox", { name: "Field for column “Grade”" })).toContainText("Grade level");
    });
    await test.step("import: toast, rows appear without a reload, starting ranks in file order", async () => {
      const posted = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/players/bulk"));
      await page.getByRole("button", { name: `Import ${IMPORTED.length} Players` }).click();
      expect((await posted).status()).toBe(201);
      await expect(page.getByText(`${IMPORTED.length}`, { exact: false }).first()).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.locator("tbody tr")).toHaveCount(IMPORTED.length, { timeout: 30_000 });
      const players = (await driver.getPlayers(tid)).sort((a, b) => a.startingRank - b.startingRank);
      expect(players.map((p) => p.name)).toEqual(IMPORTED.map((p) => p.name));
      const a158 = players.find((p) => p.name === "Player A158") as unknown as { club: string; sex: string; birthDate: string };
      expect(a158.club).toBe("Club 40");
      expect(a158.sex).toBe("M");
      // Each child's grade level came with the file (FINDING-35).
      const grades = new Map(players.map((p) => [p.name, (p as unknown as { klassenstufe: string | null }).klassenstufe]));
      for (const p of IMPORTED) expect(grades.get(p.name) ?? null, `grade level of ${p.name}`).toBe(p.category ?? null);
    });
    await test.step("add the 14th child by hand in the player form (grade level, club, sex, birth year)", async () => {
      await page.getByRole("button", { name: "+ Add Player" }).click();
      const sheet = page.getByRole("dialog").filter({ has: page.getByLabel("Name *") });
      await expect(sheet).toBeVisible();
      await sheet.getByLabel("Name *").fill(BY_HAND.name);
      await sheet.locator("#club").fill(BY_HAND.club ?? "");
      await sheet.locator("#birthDate").fill(String(BY_HAND.birthYear));
      await expect(sheet.locator("#klassenstufe")).toBeVisible();
      await sheet.locator("#klassenstufe").fill(BY_HAND.category ?? "");
      await audit("add-player sheet", { include: '[role="dialog"]' });
      const posted = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/tournaments/${tid}/players`);
      await page.getByRole("button", { name: "Save & Close" }).click();
      expect((await posted).status()).toBe(201);
      await expect(sheet).toBeHidden();
      await expect(page.locator("tbody tr")).toHaveCount(PLAYERS.length, { timeout: 30_000 });
      const added = (await driver.getPlayers(tid)).find((p) => p.name === BY_HAND.name) as unknown as {
        startingRank: number;
        klassenstufe: string;
      };
      expect(added.startingRank).toBe(14);
      expect(added.klassenstufe).toBe(BY_HAND.category);
    });
    await test.step("the grade levels show in the player table", async () => {
      await page.reload();
      await expect(page.locator("tbody tr").filter({ hasText: "Kl 5/7" })).toHaveCount(
        PLAYERS.filter((p) => p.category === "Kl 5/7").length,
        { timeout: 30_000 },
      );
      await expect(page.getByRole("heading", { name: /Players\s+14 active \/ 14 total/ })).toBeVisible();
      health.expectClean("players page");
      await audit("players page", { overflow: true });
    });
  });

  test("S-UI-3 (fixed, FINDING-35): the player import maps a grade level column (school tournament)", async () => {
    // PLAYER_MAPPABLE_FIELDS (src/lib/parsers/csv-parser.ts) once had no
    // klassenstufe, and the target labels were hard-coded English; now the
    // targets are translated and "Grade level" is one of them (leg 2 imports
    // the children's grades with the file).
    test.info().annotations.push({ type: "import targets", description: importFieldOptions.join(", ") });
    expect(importFieldOptions).toContain("Name");
    expect(importFieldOptions).toContain("Grade level");
  });

  test("3 · the unrated field: readiness, preview, the lottery dialog leads into round 1", async () => {
    test.setTimeout(360_000);
    await test.step("pairings page before round 1: the panel says what the round is paired as", async () => {
      await visit(`/tournaments/${tid}/pairings`, () => page.getByRole("button", { name: "Generate Round 1", exact: true }), "pairings (no round)");
      const ready = await readiness(driver, tid);
      // FINDING-03 (fixed): the readiness GET names the refusal of the unrated field, the draw its first way out.
      expect(ready.blocks.map((b) => b.block.code)).toContain("NO_RATING_FOR_DISPLAY");
      expect(ready.pairingSystemLabel).toBeTruthy();
      await expect(page.getByTestId("readiness-paired-as")).toContainText(ready.pairingSystemLabel!);
      await audit("pairings page (empty)", { overflow: true });
    });

    await test.step("Preview next round on the unrated field", async () => {
      await page.getByTestId("preview-next-round").click();
      const dialog = page.getByTestId("round-preview-dialog");
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId("round-preview-loading")).toHaveCount(0, { timeout: 60_000 });
      unratedPreview = {
        failed: await page.getByTestId("round-preview-failed").isVisible(),
        text: (await dialog.innerText()).replace(/\s+/g, " ").trim(),
        commitEnabled: await page.getByTestId("round-preview-commit").isEnabled(),
        drawOpensLottery: false,
      };
      test.info().annotations.push({ type: "unrated preview", description: JSON.stringify(unratedPreview) });
      await audit("preview dialog (unrated field)", { include: '[data-testid="round-preview-dialog"]' });
      // The block's first way out (FINDING-34): the draw closes the preview
      // and opens the lottery dialog; cancelled here, the generate button
      // below takes the same dialog through.
      const draw = dialog.getByTestId("blocked-workaround-drawUnratedLottery");
      if (await draw.isVisible()) {
        await draw.click();
        await expect(dialog).toBeHidden();
        const lottery = page.getByRole("alertdialog");
        await expect(lottery.getByText(`${PLAYERS.length} players have no rating. Draw lots anyway?`)).toBeVisible();
        unratedPreview.drawOpensLottery = true;
        await lottery.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(lottery).toBeHidden();
      } else {
        await page.getByTestId("round-preview-close").click();
        await expect(dialog).toBeHidden();
      }
    });

    await test.step("Generate Round 1 → the lottery dialog → draw lots anyway", async () => {
      await page.getByRole("button", { name: "Generate Round 1", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Draw lots without ratings" })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText(`${PLAYERS.length} players have no rating. Draw lots anyway?`)).toBeVisible();
      await audit("unrated lottery dialog", { include: '[role="alertdialog"], [role="dialog"]' });
      await page.getByRole("button", { name: "Draw lots anyway", exact: true }).click();
      await expect(roundChip(1)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText("Starting list drawn by lot; policy switched to “Sort to end”.")).toBeVisible();
      await expect(pairingRows()).toHaveCount(PLAYERS.length / 2);
      const t = (await driver.getTournament(tid)) as unknown as { unratedHandling: string; status: string };
      expect(t.unratedHandling).toBe("SORT_TO_END");
      expect(t.status).toBe("IN_PROGRESS");
      // The table shows what the server paired.
      const r1 = await driver.getRound(tid, 1);
      const names = new Map((await driver.getPlayers(tid)).map((p) => [p.id, p.name]));
      const shown = await shownRows();
      expect(shown.map((r) => `${r.white}-${r.black}`)).toEqual(
        (r1.pairings ?? []).sort((a, b) => a.boardNumber - b.boardNumber).map((p) => `${names.get(p.whitePlayerId)}-${names.get(p.blackPlayerId!)}`),
      );
      health.expectClean("round 1 generated");
    });
  });

  test("S-UI-1 (fixed, FINDING-34): the preview of round 1 on an unrated field offers the draw by lot", async () => {
    // The refusal of an unrated round 1 is the explained NO_RATING_FOR_DISPLAY
    // (FINDING-03); the preview shows it with its ways out, "Draw lots without
    // ratings" first (it opens the same lottery dialog as the generate
    // button: the drawUnratedLottery action of pairings-view.tsx), then the
    // settings and the participant list. "Create this round" stays disabled:
    // the lottery is drawn when the round is created, not previewed. It once
    // was a dead end (no lottery, no link). Repro: unrated Swiss field →
    // pairings → "Preview next round".
    expect(unratedPreview, "leg 3 ran the preview").not.toBeNull();
    expect(unratedPreview!.text).toContain("have no rating");
    test.info().annotations.push({ type: "preview text", description: unratedPreview!.text });
    const wayOut = unratedPreview!.commitEnabled || /draw lots/i.test(unratedPreview!.text);
    expect(wayOut, `preview text: ${unratedPreview!.text}`).toBe(true);
    expect(unratedPreview!.drawOpensLottery, "the preview's draw opens the lottery dialog").toBe(true);
  });

  test("4 · round 1: results clicked board by board (a forfeit included), standings after the round", async () => {
    test.setTimeout(360_000);
    await test.step("enter every result in the pairings table", async () => {
      await expect(statusTag()).toHaveText("Paired");
      const shown = await shownRows();
      // The child who leaves after round 2 (A171) wins round 1 by forfeit: the opponent never showed up.
      const forfeitBoard = shown.findIndex((r) => r.white === BY_HAND.name || r.black === BY_HAND.name);
      expect(forfeitBoard).toBeGreaterThanOrEqual(0);
      const forfeitLabel = shown[forfeitBoard].white === BY_HAND.name ? "1 - 0 ff" : "0 - 1 ff";
      for (let i = 0; i < shown.length; i++) {
        const label = i === forfeitBoard ? forfeitLabel : RESULT_CYCLE[(i + 1) % RESULT_CYCLE.length];
        await clickResult(i, label);
        if (i === 0) await expect(statusTag()).toHaveText("In Progress");
      }
      await expect(statusTag()).toHaveText("Completed");
      await expect(roundChip(1)).toHaveText(/✓/);
      const r1 = await driver.getRound(tid, 1);
      expect(r1.status).toBe("COMPLETED");
      expect((r1.pairings ?? []).filter((p) => p.result.endsWith("_FORFEIT"))).toHaveLength(1);
      health.expectClean("round 1 results");
    });
    await test.step("the standings page shows the points the round adds up to", async () => {
      await checkStandingsPage(1);
      await audit("standings page", { overflow: true });
    });
  });

  test("5 · round 2 from the preview; a forgotten result: the panel, force-complete accepted, reopen and correct", async () => {
    test.setTimeout(360_000);
    let previewed: string[] = [];
    await test.step("Preview next round → round 2 as the table will show it → Create this round", async () => {
      await visit(`/tournaments/${tid}/pairings`, () => roundChip(1), "pairings after round 1");
      await page.getByTestId("preview-next-round").click();
      const dialog = page.getByTestId("round-preview-dialog");
      await expect(page.getByTestId("round-preview-body")).toBeVisible({ timeout: 60_000 });
      await expect(dialog).toContainText("Preview of round 2");
      await expect(page.getByTestId("round-preview-paired-as")).toContainText(/Swiss/);
      previewed = (await dialog.locator("tbody tr").allInnerTexts()).map((r) => r.replace(/\s+/g, " ").trim());
      expect(previewed).toHaveLength(PLAYERS.length / 2);
      await audit("preview dialog (round 2)", { include: '[data-testid="round-preview-dialog"]' });
      expect((await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/2`)).status).toBe(404);
      const created = page.waitForResponse(
        (r) => r.request().method() === "POST" && /\/rounds$/.test(new URL(r.url()).pathname),
        { timeout: 60_000 },
      );
      await page.getByTestId("round-preview-commit").click();
      expect((await created).status()).toBe(201);
      await expect(roundChip(2)).toBeVisible({ timeout: 30_000 });
      await expect(dialog).toBeHidden();
      const shown = await shownRows();
      shown.forEach((row, i) => {
        expect(previewed[i]).toContain(row.white);
        expect(previewed[i]).toContain(row.black);
      });
    });

    await test.step("all results but the last board; the panel explains why round 3 cannot be paired", async () => {
      const boards = await pairingRows().count();
      for (let i = 0; i < boards - 1; i++) await clickResult(i, RESULT_CYCLE[(i + 2) % RESULT_CYCLE.length]);
      await expect(statusTag()).toHaveText("In Progress");
      const block = page.getByTestId("readiness-block-PREVIOUS_ROUND_INCOMPLETE");
      await expect(block).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("button", { name: "+ Next Round", exact: true })).toBeDisabled();
      await audit("readiness panel (round incomplete)", { include: '[data-testid="readiness-panel"]' });
    });

    await test.step("workaround 'enter the missing results' from round 1 leads to round 2", async () => {
      await roundChip(1).click();
      await expect(statusTag()).toHaveText("Completed");
      await page.getByTestId("workaround-enterResults").click();
      await expect(statusTag()).toHaveText("In Progress");
      await expect(pairingRows().last().getByRole("combobox")).toHaveText(/^—/);
    });

    await test.step("workaround 'complete by force' → the explained dialog → accept → 0-0 forfeit shown at once", async () => {
      await page.getByTestId("workaround-forceCompleteRound").click();
      const dialog = page.getByTestId("blocked-action-dialog");
      await expect(dialog).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("blocked-action-consequence")).toBeVisible();
      await audit("blocked-action dialog (force complete)", { include: '[data-testid="blocked-action-dialog"]' });
      await page.getByTestId("blocked-action-accept").click();
      await expect(dialog).toHaveCount(0, { timeout: 30_000 });
      await expect(page.getByText("Round 2 is complete.")).toBeVisible();
      // Not stale: the table and the status change without a reload.
      await expect(statusTag()).toHaveText("Completed");
      await expect(pairingRows().last().getByRole("combobox")).toHaveText(/0 - 0 ff/);
      await expect(page.getByTestId("readiness-block-PREVIOUS_ROUND_INCOMPLETE")).toHaveCount(0);
      expect((await driver.getRound(tid, 2)).status).toBe("COMPLETED");
    });

    await test.step("reopen round 2 (native confirm: dismiss sends nothing, accept reopens) and enter the real result", async () => {
      let message = "";
      page.once("dialog", (d) => {
        message = d.message();
        void d.dismiss();
      });
      await page.getByRole("button", { name: "Reopen round", exact: true }).click();
      await expect.poll(() => message).toContain("reopened");
      await expect(statusTag()).toHaveText("Completed");
      page.once("dialog", (d) => void d.accept());
      await page.getByRole("button", { name: "Reopen round", exact: true }).click();
      await expect(statusTag()).toHaveText("In Progress", { timeout: 30_000 });
      await clickResult((await pairingRows().count()) - 1, "1 - 0");
      await expect(statusTag()).toHaveText("Completed");
      const r2 = await driver.getRound(tid, 2);
      expect(r2.status).toBe("COMPLETED");
      expect((r2.pairings ?? []).some((p) => p.result === "DOUBLE_FORFEIT")).toBe(false);
      health.expectClean("round 2");
    });
    await test.step("the acceptance is in the audit trail; standings after round 2", async () => {
      const audit = await driver.rawRequest("GET", `/api/tournaments/${tid}/audit?limit=200`);
      expect(JSON.stringify(audit.body)).toContain("FORCE_COMPLETE_ROUND");
      await checkStandingsPage(2);
    });
  });

  test("6 · the child who leaves after round 2 is withdrawn in the player table", async () => {
    test.setTimeout(240_000);
    await visit(`/tournaments/${tid}/players`, () => page.locator("tbody tr").first(), "players before the withdrawal");
    const row = page.locator("tbody tr").filter({ hasText: BY_HAND.name });
    await row.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(page.getByText(`${BY_HAND.name} has been withdrawn`)).toBeVisible({ timeout: 30_000 });
    // Not stale: the row and the count change without a reload.
    await expect(row.getByRole("button", { name: "Reactivate", exact: true })).toBeVisible();
    const countHeading = page.getByRole("heading", { name: /Players\s+\d+ active \/ \d+ total/ });
    await page.waitForTimeout(3_000);
    headingAfterWithdrawal = (await countHeading.innerText()).replace(/\s+/g, " ");
    const p = (await driver.getPlayers(tid)).find((x) => x.name === BY_HAND.name)!;
    expect(p.active).toBe(false);
    await page.reload();
    await expect(page.getByRole("heading", { name: /Players\s+13 active \/ 14 total/ })).toBeVisible({ timeout: 30_000 });
    health.expectClean("withdrawal");
  });

  test("S-UI-2 (fixed, FINDING-42): after a withdrawal the players heading shows the new active count without a reload", async () => {
    // players/page.tsx renders "{active} active / {total} total" on the server;
    // use-player-actions.ts refreshPlayers() now also refreshes the route's
    // server components (router.refresh()), so the heading follows the table.
    test.info().annotations.push({ type: "heading 3 s after the withdrawal", description: headingAfterWithdrawal });
    expect(headingAfterWithdrawal).toContain("13 active / 14 total");
  });

  test("7 · round 3: 13 children, one gets the bye; the withdrawn child is not paired", async () => {
    test.setTimeout(360_000);
    await visit(`/tournaments/${tid}/pairings`, () => roundChip(2), "pairings after round 2");
    await page.getByRole("button", { name: "+ Next Round", exact: true }).click();
    await expect(roundChip(3)).toBeVisible({ timeout: 60_000 });
    const shown = await shownRows();
    expect(shown).toHaveLength(7);
    const bye = shown.filter((r) => r.black === "");
    expect(bye).toHaveLength(1);
    expect(bye[0].result).toContain("1 (bye)");
    expect(shown.flatMap((r) => [r.white, r.black])).not.toContain(BY_HAND.name);
    for (let i = 0; i < shown.length; i++) {
      if (shown[i].black === "") continue;
      await clickResult(i, RESULT_CYCLE[(i + 3) % RESULT_CYCLE.length]);
    }
    await expect(statusTag()).toHaveText("Completed");
    health.expectClean("round 3");
    await checkStandingsPage(3);
  });

  test("S-UI-4 (fixed): a withdrawn child keeps the forfeit win it got in round 1 in every standings", async () => {
    // A171's round-1 opponent did not show up (A171 won by forfeit); A171
    // left after round 2 and was withdrawn. The standings (page, API, public
    // standings.json / crosstable total, kiosk snapshot) keep the point, as
    // the crosstable's "+" and the TRF do; "after round 1/2" does not change
    // after the fact (FINDING-22, src/lib/tiebreak/withdrawal.ts). The page
    // vs rounds check of every leg (`checkStandingsPage`) covers every row.
    const a171 = (await driver.getPlayers(tid)).find((p) => p.name === BY_HAND.name)!;
    expect(a171.active).toBe(false);
    const r1 = ((await driver.getRound(tid, 1)).pairings ?? []).find(
      (p) => p.whitePlayerId === a171.id || p.blackPlayerId === a171.id,
    )!;
    expect(r1.result).toBe(r1.whitePlayerId === a171.id ? "WHITE_WIN_FORFEIT" : "BLACK_WIN_FORFEIT");
    for (const upTo of [1, 3]) {
      const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/standings${upTo === 3 ? "" : `?round=${upTo}`}`);
      expect(res.status).toBe(200);
      const row = (res.body as { rows: { playerId: string; score: number }[] }).rows.find((r) => r.playerId === a171.id);
      expect(row?.score, `A171 after round ${upTo}`).toBe((await pointsFromRounds(upTo)).get(a171.id));
    }
    expect((await pointsFromRounds(1)).get(a171.id)).toBe(1);
  });

  test("8 · round 4 is paired; a late child arrives: missed rounds 0 / ½ / 1 and the notice", async () => {
    test.setTimeout(360_000);
    await test.step("+ Next Round → round 4", async () => {
      await visit(`/tournaments/${tid}/pairings`, () => roundChip(3), "pairings after round 3");
      await page.getByRole("button", { name: "+ Next Round", exact: true }).click();
      await expect(roundChip(4)).toBeVisible({ timeout: 60_000 });
      await expect(statusTag()).toHaveText("Paired");
    });
    await test.step("the add-player sheet explains round 4 and asks for rounds 1-3", async () => {
      await visit(`/tournaments/${tid}/players`, () => page.locator("tbody tr").first(), "players before the late entry");
      await page.getByRole("button", { name: "+ Add Player" }).click();
      const notice = page.getByTestId("late-entry-notice-LATE_ENTRY_OPEN_ROUND");
      await expect(notice).toBeVisible({ timeout: 30_000 });
      await expect(notice).toContainText("round 4 is already paired");
      await expect(notice.getByTestId("blocked-workaround-openPairings")).toHaveAttribute("href", `/tournaments/${tid}/pairings`);
      await expect(page.getByTestId("late-entry-section")).toBeVisible();
      for (const n of [1, 2, 3]) await expect(page.getByTestId(`missed-round-${n}`)).toContainText(MISSED.ZERO_POINT_BYE);
      await expect(page.getByTestId("missed-round-4")).toHaveCount(0);
      await audit("add-player sheet with late entry", { include: '[role="dialog"]' });
    });
    await test.step("round 1 absent (0), round 2 half a point, round 3 a full point; save", async () => {
      const sheet = page.getByRole("dialog").filter({ has: page.getByLabel("Name *") });
      await sheet.getByLabel("Name *").fill(LATE);
      await sheet.locator("#klassenstufe").fill("Kl 5/7");
      await chooseMissed("missed-round-2", MISSED.HALF_POINT_BYE);
      await chooseMissed("missed-round-3", MISSED.BYE);
      const posted = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === `/api/tournaments/${tid}/players`);
      await page.getByRole("button", { name: "Save & Close" }).click();
      expect((await posted).postDataJSON()).toMatchObject({
        name: LATE,
        missedRounds: [
          { roundNumber: 1, result: "ZERO_POINT_BYE" },
          { roundNumber: 2, result: "HALF_POINT_BYE" },
          { roundNumber: 3, result: "BYE" },
        ],
      });
      const dialog = page.getByTestId("late-entry-notice-dialog");
      await expect(dialog).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("late-entry-notice-dialog-reason")).toContainText("round 4 is already paired");
      await audit("late-entry notice dialog", { include: '[data-testid="late-entry-notice-dialog"]' });
      await page.getByTestId("late-entry-notice-ok").click();
      await expect(dialog).toBeHidden();
      await expect(page.locator("tbody tr").filter({ hasText: LATE })).toBeVisible();
      expect(await lateByes()).toEqual({ 1: "ZERO_POINT_BYE", 2: "HALF_POINT_BYE", 3: "BYE" });
      expect(JSON.stringify((await driver.getRound(tid, 4)).pairings)).not.toContain(await lateId());
      health.expectClean("late entry");
    });
  });

  test("9 · the late child is moved to the grades 1-2 tournament by mistake, and back", async () => {
    test.setTimeout(360_000);
    await test.step("move: the block dialog explains withdraw-and-copy; accept", async () => {
      const dialog = await openMoveDialog(tid, LATE);
      await dialog.getByTestId("move-destination-trigger").click();
      await page.getByRole("option", { name: new RegExp(escapeRe(sibling.fixture.name)) }).click();
      await audit("move dialog", { include: '[data-testid="player-move-dialog"]' });
      await dialog.getByTestId("move-confirm").click();
      const blocked = page.getByTestId("blocked-action-dialog");
      await expect(blocked).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("blocked-action-reason")).toContainText("has already started");
      await audit("blocked-action dialog (move)", { include: '[data-testid="blocked-action-dialog"]' });
      await page.getByTestId("blocked-action-accept").click();
      await expect(page.getByText(/Moved 1 players to /)).toBeVisible({ timeout: 30_000 });
      await expect(dialog).toBeHidden();
      const here = (await driver.getPlayers(tid)).find((p) => p.name === LATE);
      expect(here?.active).toBe(false);
      const there = (await driver.getPlayers(sibling.tournamentId)).filter((p) => p.name === LATE);
      expect(there.map((p) => p.active !== false)).toEqual([true]);
      health.expectClean("move out");
    });
    await test.step("move back from the grades 1-2 tournament: the dialog's missed rounds, accept", async () => {
      const dialog = await openMoveDialog(sibling.tournamentId, LATE);
      await dialog.getByTestId("move-destination-trigger").click();
      await page.getByRole("option", { name: new RegExp(`${escapeRe(tournamentName)}.*started`) }).click();
      await expect(dialog.getByTestId("late-entry-section")).toBeVisible({ timeout: 30_000 });
      moveBackMissed = (await dialog.getByTestId("late-entry-section").innerText()).replace(/\s+/g, " ");
      const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/players/move"));
      await dialog.getByTestId("move-confirm").click();
      moveBackBody = (await sent).postDataJSON() as Record<string, unknown>;
      const blocked = page.getByTestId("blocked-action-dialog");
      const moved = page.getByText(/Moved 1 players to /);
      await expect(blocked.or(moved).first()).toBeVisible({ timeout: 30_000 });
      if (await blocked.isVisible()) {
        moveBackBlock = (await blocked.innerText()).replace(/\s+/g, " ");
        await audit("blocked-action dialog (move back)", { include: '[data-testid="blocked-action-dialog"]' });
        await page.getByTestId("blocked-action-accept").click();
      }
      await expect(moved).toBeVisible({ timeout: 30_000 });
      const here = (await driver.getPlayers(tid)).filter((p) => p.name === LATE);
      expect(here.map((p) => p.active !== false), "one active row again").toEqual([true]);
      const there = (await driver.getPlayers(sibling.tournamentId)).filter((p) => p.name === LATE && p.active !== false);
      expect(there).toEqual([]);
      // The reactivated entry keeps the missed-round results chosen at the late entry.
      expect(await lateByes()).toEqual({ 1: "ZERO_POINT_BYE", 2: "HALF_POINT_BYE", 3: "BYE" });
      test.info().annotations.push({ type: "move-back body", description: JSON.stringify(moveBackBody) });
      test.info().annotations.push({ type: "move-back dialog", description: moveBackMissed });
      test.info().annotations.push({ type: "move-back block", description: moveBackBlock });
      health.expectClean("move back");
    });
  });

  test("10 · round 4 under way: the game with a result is locked, the late child takes the bye player's board", async () => {
    test.setTimeout(360_000);
    const names = new Map((await driver.getPlayers(tid)).map((p) => [p.id, p.name]));
    const r4 = await driver.getRound(tid, 4);
    const byeRow = (r4.pairings ?? []).find((p) => p.blackPlayerId === null)!;
    const byeName = names.get(byeRow.whitePlayerId)!;

    await test.step("first result of round 4", async () => {
      await visit(`/tournaments/${tid}/pairings`, () => roundChip(4), "pairings round 4");
      await roundChip(4).click();
      await clickResult(0, "1 - 0");
      await expect(statusTag()).toHaveText("In Progress");
    });
    await test.step("Edit Pairings: board 1 is locked; the bye player's 'Click to assign' picks the late child", async () => {
      await page.getByRole("button", { name: "Edit Pairings", exact: true }).click();
      await expect(page.getByTestId("pairing-editor-locked-hint")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("pairing-editor-locked-0")).toBeVisible();
      await audit("pairing editor (round under way)", { include: "main", allow: ["nested-interactive"] });
      const byeEditorRow = page.locator("tr", { hasText: byeName }).filter({ hasText: "Click to assign" });
      await byeEditorRow.getByText("Click to assign").click();
      await byeEditorRow.getByRole("button", { name: new RegExp(`^${escapeRe(LATE)}`) }).click();
      await expect(page.locator("tr", { hasText: byeName }).filter({ hasText: LATE })).toHaveCount(1);
      const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/rounds/4/pairings"), {
        timeout: 60_000,
      });
      await page.getByRole("button", { name: "Save Changes", exact: true }).click();
      expect((await saved).status()).toBe(200);
      await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible({ timeout: 30_000 });
    });
    await test.step("the table and the server show the new game; board 1 kept its result", async () => {
      const after = await driver.getRound(tid, 4);
      expect(after.status).toBe("IN_PROGRESS");
      const late = await lateId();
      expect((after.pairings ?? []).filter((p) => p.blackPlayerId === null)).toEqual([]);
      expect(
        (after.pairings ?? []).some(
          (p) => [p.whitePlayerId, p.blackPlayerId].includes(late) && [p.whitePlayerId, p.blackPlayerId].includes(byeRow.whitePlayerId),
        ),
      ).toBe(true);
      const shown = await shownRows();
      expect(shown.some((r) => [r.white, r.black].includes(LATE) && [r.white, r.black].includes(byeName))).toBe(true);
      expect(shown[0].result).toContain("1 - 0");
    });
    await test.step("the remaining results", async () => {
      const shown = await shownRows();
      for (let i = 1; i < shown.length; i++) await clickResult(i, RESULT_CYCLE[(i + 4) % RESULT_CYCLE.length]);
      await expect(statusTag()).toHaveText("Completed");
      health.expectClean("round 4");
      await checkStandingsPage(4);
    });
  });

  test("11 · round 5 made by hand: board 1 paired by the arbiter, the rest by 'Pair remaining automatically'", async () => {
    test.setTimeout(360_000);
    await visit(`/tournaments/${tid}/pairings`, () => roundChip(4), "pairings before round 5");
    await test.step("Pair manually opens the editor with one bye row per active child", async () => {
      await page.getByTestId("create-manual-round").click();
      await expect(roundChip(5)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("button", { name: "Save Changes", exact: true })).toBeVisible();
      await expect(page.locator("tr").filter({ hasText: "Click to assign" })).toHaveCount(14);
    });
    let handPair: [string, string] = ["", ""];
    await test.step("pair the first row's child with a child it has not met yet, by hand", async () => {
      const rows = page.locator("tr").filter({ hasText: "Click to assign" });
      // A row: drag handle, board, white (name + rating), colours, black.
      const nameIn = async (i: number) => ((await rows.nth(i).innerText()).match(/(Player [^(\n]+?)\s*\(/)?.[1] ?? "").trim();
      const names = new Map((await driver.getPlayers(tid)).map((p) => [p.id, p.name]));
      const met = new Set<string>();
      for (let n = 1; n <= 4; n++) {
        for (const p of (await driver.getRound(tid, n)).pairings ?? []) {
          if (!p.blackPlayerId) continue;
          met.add(`${names.get(p.whitePlayerId)}|${names.get(p.blackPlayerId)}`);
          met.add(`${names.get(p.blackPlayerId)}|${names.get(p.whitePlayerId)}`);
        }
      }
      const first = await nameIn(0);
      let j = 1;
      while (j < 14 && met.has(`${first}|${await nameIn(j)}`)) j++;
      const second = await nameIn(j);
      expect(first && second && j < 14, "a first-time opponent for the first row").toBeTruthy();
      handPair = [first, second];
      await rows.nth(j).locator("td").filter({ hasText: second }).first().click();
      await rows.nth(0).getByText("Click to assign").click();
      await expect(page.locator("tr", { hasText: first }).filter({ hasText: second })).toHaveCount(1);
    });
    await test.step("Pair remaining automatically, then save", async () => {
      await page.getByRole("button", { name: /^Pair remaining automatically/ }).click();
      await expect(page.getByText("The remaining players were paired automatically.")).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("tr").filter({ hasText: "Click to assign" })).toHaveCount(0);
      const exit = page.getByRole("button", { name: "Discard", exact: true });
      // Everything is saved server side already; leaving edit mode must not lose it.
      await exit.click();
      await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible({ timeout: 30_000 });
      const r5 = await driver.getRound(tid, 5);
      const names = new Map((await driver.getPlayers(tid)).map((p) => [p.id, p.name]));
      const games = (r5.pairings ?? []).map((p) => [names.get(p.whitePlayerId), p.blackPlayerId ? names.get(p.blackPlayerId) : null]);
      expect(games.filter((g) => g[1] === null)).toEqual([]);
      expect(games).toHaveLength(7);
      expect(games.some((g) => g.includes(handPair[0]) && g.includes(handPair[1]))).toBe(true);
      expect((await shownRows()).length).toBe(7);
    });
    await test.step("results of round 5", async () => {
      for (let i = 0; i < 7; i++) await clickResult(i, RESULT_CYCLE[(i + 5) % RESULT_CYCLE.length]);
      await expect(statusTag()).toHaveText("Completed");
      health.expectClean("round 5");
      await checkStandingsPage(5);
    });
  });

  test("12 · round 6: regenerate (native confirm), delete round (dialog), generate again", async () => {
    test.setTimeout(360_000);
    await visit(`/tournaments/${tid}/pairings`, () => roundChip(5), "pairings before round 6");
    await page.getByRole("button", { name: "+ Next Round", exact: true }).click();
    await expect(roundChip(6)).toBeVisible({ timeout: 60_000 });
    await test.step("Edit Pairings → Regenerate: dismissing the confirm sends nothing; accepting re-pairs", async () => {
      await page.getByRole("button", { name: "Edit Pairings", exact: true }).click();
      const regenerate = page.getByRole("button", { name: "Regenerate", exact: true });
      await expect(regenerate).toBeVisible();
      let message = "";
      page.once("dialog", (d) => {
        message = d.message();
        void d.dismiss();
      });
      await regenerate.click();
      await expect.poll(() => message).toContain("Regenerate will replace all current pairings");
      page.once("dialog", (d) => void d.accept());
      const answer = page.waitForResponse((r) => r.request().method() !== "GET" && /\/rounds\/6\/regenerate$|\/rounds\/6$/.test(new URL(r.url()).pathname), {
        timeout: 60_000,
      });
      await regenerate.click();
      expect((await answer).status()).toBeLessThan(300);
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();
      expect(((await driver.getRound(tid, 6)).pairings ?? []).filter((p) => p.blackPlayerId)).toHaveLength(7);
    });
    await test.step("Delete Round: the dialog names round 6; cancel keeps it, delete removes it at once", async () => {
      await page.getByRole("button", { name: "Delete Round", exact: true }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText("Delete Round 6?");
      await audit("delete round dialog", { include: '[role="alertdialog"]' });
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      expect((await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/6`)).status).toBe(200);
      await page.getByRole("button", { name: "Delete Round", exact: true }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
      await expect(roundChip(6)).toHaveCount(0, { timeout: 30_000 });
      expect((await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/6`)).status).toBe(404);
    });
    await test.step("+ Next Round pairs round 6 again; results", async () => {
      await page.getByRole("button", { name: "+ Next Round", exact: true }).click();
      await expect(roundChip(6)).toBeVisible({ timeout: 60_000 });
      for (let i = 0; i < 7; i++) await clickResult(i, RESULT_CYCLE[(i + 6) % RESULT_CYCLE.length]);
      await expect(statusTag()).toHaveText("Completed");
      health.expectClean("round 6");
    });
  });

  test("13 · round 7, the last: the tournament is complete; Next Round explains, cancel sends nothing", async () => {
    test.setTimeout(360_000);
    await visit(`/tournaments/${tid}/pairings`, () => roundChip(6), "pairings before round 7");
    await page.getByRole("button", { name: "+ Next Round", exact: true }).click();
    await expect(roundChip(7)).toBeVisible({ timeout: 60_000 });
    for (let i = 0; i < 7; i++) await clickResult(i, RESULT_CYCLE[(i + 7) % RESULT_CYCLE.length]);
    await expect(statusTag()).toHaveText("Completed");
    await expect.poll(async () => (await driver.getTournament(tid)).status, { timeout: 30_000 }).toBe("COMPLETED");
    await checkStandingsPage(7);

    await test.step("the panel names both blocks; Next Round opens the dialog; cancel", async () => {
      await visit(`/tournaments/${tid}/pairings`, () => roundChip(7), "pairings, tournament complete");
      const ready = await readiness(driver, tid);
      expect(ready.blocks.map((b) => b.block.code)).toEqual(["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"]);
      const panel = page.getByTestId("readiness-panel");
      for (const b of ready.blocks) await expect(panel).toContainText(b.block.reason);
      const posts: string[] = [];
      const onRequest = (r: { method(): string; url(): string }) => {
        if (r.method() === "POST" && /\/rounds(\?|$)/.test(r.url())) posts.push(r.url());
      };
      page.on("request", onRequest);
      await page.getByRole("button", { name: "+ Next Round", exact: true }).click();
      const dialog = page.getByTestId("blocked-action-dialog");
      await expect(dialog).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("blocked-action-reason")).toHaveText(ready.blocks[0].block.reason);
      await audit("blocked-action dialog (tournament complete)", { include: '[data-testid="blocked-action-dialog"]' });
      const before = posts.length;
      await page.getByTestId("blocked-action-cancel").click();
      await expect(dialog).toBeHidden();
      await page.waitForTimeout(1_000);
      page.off("request", onRequest);
      expect(posts.length, "cancel sends nothing").toBe(before);
      expect((await driver.getTournament(tid)).rounds).toBe(7);
      expect((await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/8`)).status).toBe(404);
      health.expectClean("tournament complete");
    });
  });

  test("14 · the overview: convert dialog read and cancelled, restore dialog read and cancelled", async () => {
    test.setTimeout(240_000);
    await visit(`/tournaments/${tid}`, () => page.getByTestId("convert-type-trigger"), "overview (complete)");
    await audit("overview page", { overflow: true });
    await test.step("Convert Tournament Type: what the dialog says after 7 played rounds; Cancel", async () => {
      await page.getByTestId("convert-type-trigger").click();
      const dialog = page.getByTestId("convert-type-dialog");
      await expect(dialog).toBeVisible();
      convertText = (await dialog.innerText()).replace(/\s+/g, " ");
      test.info().annotations.push({ type: "convert dialog (real)", description: convertText });
      await expect(dialog.getByTestId("convert-after-rounds").or(dialog.getByTestId("convert-blocked")).first()).toBeVisible();
      await audit("convert dialog", { include: '[data-testid="convert-type-dialog"]' });
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      expect((await driver.getTournament(tid)).type).toBe("SWISS");
    });
    await test.step("Restore Backup: the dialog explains and waits for a file; Cancel", async () => {
      await page.getByRole("button", { name: "Restore Backup", exact: true }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText("Restore Tournament Backup");
      await expect(dialog.locator('input[type="file"]')).toHaveCount(1);
      await audit("restore backup dialog", { include: '[role="alertdialog"]' });
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
    });
    await test.step("the settings and the players toolbar describe what converting / moving can do now", async () => {
      await visit(`/tournaments/${tid}/edit`, () => page.locator("#name"), "settings (complete)");
      settingsTypeHint = (await page.locator("form").innerText()).match(/The tournament type cannot be changed here\.[^\n]*/)?.[0] ?? "";
      await visit(`/tournaments/${tid}/players`, () => page.locator("tbody tr").first(), "players (complete)");
      // The help button next to "Move" carries its text as the accessible name.
      const help = page.getByRole("button", { name: /^Move selected players to another tournament/ });
      await expect(help).toHaveCount(1);
      moveHelp = (await help.getAttribute("aria-label")) || (await help.getAttribute("title")) || "";
      expect(moveHelp).not.toBe("");
    });
    health.expectClean("overview dialogs");
  });

  test("S-UI-5 (fixed, FINDING-41): help texts say converting and moving also work after the start", async () => {
    // Phase 3 / 4 made both possible after rounds were played (leg 14's
    // convert dialog and leg 9's move work). The settings hint
    // (tournament.typeChangeViaConvertHint), the overview help of the convert
    // button (arbiterHelp.overview.convertType), the players toolbar's Move
    // help (arbiterHelp.players.move) and the settings PUT's refusal
    // (tournamentApi.typeChangeUseConvert) no longer say "before round 1" /
    // "pre-start only".
    test.info().annotations.push({ type: "settings hint", description: settingsTypeHint });
    test.info().annotations.push({ type: "move help", description: moveHelp });
    expect(convertText, "the convert dialog offers a conversion after rounds").toMatch(/Rounds 1–7|kept|with their results/);
    expect(settingsTypeHint, "leg 14 read the settings hint").not.toBe("");
    expect.soft(settingsTypeHint).not.toContain("Before round 1");
    expect.soft(moveHelp).not.toContain("pre-start only");
    expect.soft(moveHelp).toContain("after the start");
  });

  test("15 · Duplicate → test copy with rounds: TEST banner everywhere, an 8th round accepted, filled, restored", async () => {
    test.setTimeout(480_000);
    await test.step("Duplicate → Test copy + include rounds and results", async () => {
      await visit(`/tournaments/${tid}`, () => page.getByTestId("duplicate-tournament"), "overview (duplicate)");
      await expect(page.getByTestId("test-copy-banner")).toHaveCount(0);
      await page.getByTestId("duplicate-tournament").click();
      await expect(page.getByTestId("duplicate-dialog")).toBeVisible();
      await page.getByTestId("duplicate-mode-test").check();
      const withRounds = page.getByTestId("duplicate-with-rounds");
      await expect(withRounds).toBeEnabled();
      if (!(await withRounds.isChecked())) await withRounds.check();
      await audit("duplicate dialog", { include: '[data-testid="duplicate-dialog"]' });
      await page.getByTestId("duplicate-confirm").click();
      await page.waitForURL((u) => u.pathname.startsWith("/tournaments/") && !u.pathname.includes(tid), { timeout: 60_000 });
      copyId = new URL(page.url()).pathname.split("/")[2];
      expect(copyId).not.toBe(tid);
      const copy = (await driver.getTournament(copyId)) as unknown as { isTestCopy: boolean; rounds: number };
      expect(copy.isTestCopy).toBe(true);
      expect((await driver.getRound(copyId, 7)).status).toBe("COMPLETED");
    });
    await test.step("the TEST banner on every dashboard page of the copy", async () => {
      for (const sub of ["", "/players", "/pairings", "/standings", "/reports", "/edit", "/backups", "/activity", "/media", "/broadcast"]) {
        await page.goto(`/tournaments/${copyId}${sub}`, { timeout: FIRST_LOAD_TIMEOUT });
        await expect(page.getByTestId("test-copy-banner"), `banner on ${sub || "/"}`).toBeVisible({ timeout: 60_000 });
        await expect(page.getByTestId("test-copy-original-link")).toHaveAttribute("href", `/tournaments/${tid}`);
        await expectNoRawI18nKeys(page, `copy ${sub || "/"}`);
        health.expectClean(`copy ${sub || "/"}`);
      }
      await audit("test copy banner", { include: '[data-testid="test-copy-banner"]' });
    });
    await test.step("the copy: + Next Round explains the complete tournament; accepting pairs round 8", async () => {
      await visit(`/tournaments/${copyId}/pairings`, () => roundChip(7), "copy pairings");
      await page.getByRole("button", { name: "+ Next Round", exact: true }).click();
      const reason = page.getByTestId("blocked-action-reason");
      await expect(page.getByTestId("blocked-action-dialog")).toBeVisible({ timeout: 30_000 });
      for (let i = 0; i < 3 && !(await roundChip(8).isVisible()); i++) {
        const shown = (await reason.innerText()).trim();
        await page.getByTestId("blocked-action-accept").click();
        await expect(reason.filter({ hasText: shown })).toHaveCount(0, { timeout: 30_000 });
        await expect(reason.or(roundChip(8)).first()).toBeVisible({ timeout: 30_000 });
      }
      await expect(roundChip(8)).toBeVisible({ timeout: 30_000 });
      expect((await driver.getTournament(copyId)).rounds).toBe(8);
      expect((await driver.getTournament(tid)).rounds).toBe(7);
    });
    await test.step("Fill with random results completes round 8", async () => {
      await page.getByTestId("fill-random-round").first().click();
      const dialog = page.getByTestId("fill-random-dialog");
      await expect(dialog).toBeVisible();
      await audit("fill-random dialog", { include: '[data-testid="fill-random-dialog"]' });
      const answer = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/fill-random"), {
        timeout: 60_000,
      });
      await page.getByTestId("fill-random-confirm").click();
      expect((await answer).status()).toBe(200);
      await expect(dialog).toBeHidden({ timeout: 30_000 });
      await expect(statusTag()).toHaveText("Completed", { timeout: 30_000 });
      expect((await driver.getRound(copyId, 8)).status).toBe("COMPLETED");
    });
    await test.step("Backups of the copy: restore the automatic backup of the accepted block (before round 8)", async () => {
      await visit(`/tournaments/${copyId}/backups`, () => page.getByRole("button", { name: "Create Backup" }), "copy backups");
      // Accepting a block takes a backup first ("Block Overridden"); it is the state before round 8.
      const rows = page.locator("tbody tr").filter({ hasText: "Block Overridden" });
      await expect(rows.first()).toBeVisible({ timeout: 30_000 });
      await rows.first().getByRole("button", { name: "Restore", exact: true }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toContainText("Restore backup?");
      await audit("restore restore-point dialog", { include: '[role="alertdialog"]' });
      const restored = page.waitForResponse(
        (r) => r.request().method() === "POST" && new RegExp(`/api/tournaments/${copyId}/backups/[^/]+$`).test(new URL(r.url()).pathname),
        { timeout: 60_000 },
      );
      await confirm.getByRole("button", { name: "Restore", exact: true }).click();
      expect((await restored).status()).toBe(200);
      await expect(page.getByText("Backup restored successfully.")).toBeVisible({ timeout: 30_000 });
      expect((await driver.rawRequest("GET", `/api/tournaments/${copyId}/rounds/8`)).status).toBe(404);
      expect((await driver.getRound(copyId, 7)).status).toBe("COMPLETED");
      const copy = (await driver.getTournament(copyId)) as unknown as { isTestCopy: boolean };
      expect(copy.isTestCopy, "a restored test copy stays a test copy").toBe(true);
    });
    await test.step("the original has neither banner nor fill button, still 7 rounds", async () => {
      await visit(`/tournaments/${tid}/pairings`, () => roundChip(7), "original pairings");
      await expect(page.getByTestId("test-copy-banner")).toHaveCount(0);
      await expect(page.getByTestId("fill-random-round")).toHaveCount(0);
      await expect(roundChip(8)).toHaveCount(0);
      health.expectClean("test copy");
    });
  });

  test("16 · reports: every report type renders; print dialog; Excel, TRF, DWZ and backup downloads", async () => {
    test.setTimeout(480_000);
    await test.step("each report type of the selector shows content", async () => {
      await visit(`/tournaments/${tid}/reports`, () => page.locator("main table").first(), "reports");
      await audit("reports page", { overflow: true });
      const selector = reportSelector();
      await selector.click();
      await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
      const types = (await page.getByRole("listbox").getByRole("option").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      await page.keyboard.press("Escape");
      expect(types.length).toBeGreaterThan(8);
      for (const label of types) {
        await reportSelector().click();
        await page.getByRole("option", { name: label, exact: true }).click();
        await expect(reportSelector()).toContainText(label, { timeout: 30_000 });
        await page.waitForLoadState("networkidle").catch(() => undefined);
        const body = page.locator("main");
        const rows = await body.locator("table tbody tr").count();
        const text = (await body.innerText()).length;
        reportContent.push({ label, url: new URL(page.url()).search, rows, text });
        await expectNoRawI18nKeys(page, `report ${label}`);
        health.expectClean(`report ${label}`);
      }
      test.info().annotations.push({ type: "reports", description: JSON.stringify(reportContent) });
      // Cards / protocols / the arbiter report are not tables; the prize list is
      // empty without configured prizes. Every other report is a table of the field.
      const empty = reportContent.filter((r) => r.rows === 0 && !/card|protocol|arbiter|prize/i.test(r.label));
      expect(empty, "report types without table rows").toEqual([]);
      expect(reportContent.filter((r) => r.text < 200), "report types without content").toEqual([]);
    });
    await test.step("Print / PDF: the save-paper dialog; copy the live link; print anyway", async () => {
      await page.goto(`/tournaments/${tid}/reports?type=standings`, { timeout: FIRST_LOAD_TIMEOUT });
      await page.evaluate(() => {
        const w = window as unknown as { __prints: number; print: () => void };
        w.__prints = 0;
        w.print = () => {
          w.__prints++;
        };
      });
      await page.getByRole("button", { name: "Print / PDF" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText("Save paper?");
      await audit("print dialog", { include: '[role="alertdialog"]' });
      // A browser that refuses the clipboard (no permission, no focus — the
      // headless default): make the refusal explicit so the outcome is fixed.
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) },
        });
      });
      await dialog.getByRole("button", { name: "Copy link" }).click();
      const toast = page.locator("[data-sonner-toast]").last();
      await expect(toast).toBeVisible({ timeout: 10_000 });
      printCopyToast = { type: (await toast.getAttribute("data-type")) ?? "", text: (await toast.innerText()).trim() };
      await dialog.getByRole("button", { name: "Print anyway", exact: true }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(1);
    });
    await test.step("Excel downloads an .xlsx", async () => {
      const download = page.waitForEvent("download", { timeout: 60_000 });
      await page.getByRole("button", { name: "Excel", exact: true }).click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
      expect((await file.failure()) ?? null).toBeNull();
    });
    await test.step("overview: Export TRF, Export Backup download; Export DWZ", async () => {
      await visit(`/tournaments/${tid}`, () => page.getByRole("button", { name: "Export TRF" }), "overview (exports)");
      const trf = page.waitForEvent("download", { timeout: 60_000 });
      await page.getByRole("button", { name: "Export TRF" }).click();
      // The pre-download check may warn about data FIDE needs ("Export anyway").
      const warning = page.getByRole("alertdialog", { name: "Missing data for FIDE rating" });
      const trfOutcome = await Promise.race([
        trf.then(() => "download" as const),
        warning.waitFor({ timeout: 60_000 }).then(() => "warning" as const),
      ]);
      if (trfOutcome === "warning") {
        trfWarning = (await warning.innerText()).replace(/\s+/g, " ").slice(0, 300);
        await audit("TRF missing-data dialog", { include: '[role="alertdialog"]' });
        await warning.getByRole("button", { name: "Export anyway" }).click();
      }
      const trfFile = await trf;
      const trfText = (await import("node:fs")).readFileSync((await trfFile.path())!, "utf8");
      expect(trfText.split("\n").filter((l) => l.startsWith("001"))).toHaveLength(15);
      const backup = page.waitForEvent("download", { timeout: 60_000 });
      await page.getByRole("button", { name: "Export Backup" }).click();
      expect((await backup).suggestedFilename()).toMatch(/\.json$/);
      // DWZ: one child has no birth year (A163) — what does the arbiter get?
      const dwz = page.waitForEvent("download", { timeout: 20_000 }).then((d) => ({ download: d.suggestedFilename() })).catch(() => null);
      const refused = page.getByTestId("dwz-export-refused");
      await page.getByRole("button", { name: "Export DWZ" }).click();
      const outcome = await Promise.race([dwz, refused.waitFor({ timeout: 20_000 }).then(() => ({ dialog: true as const })).catch(() => null)]);
      await page.waitForLoadState("domcontentloaded").catch(() => undefined);
      if (outcome && "dialog" in outcome) {
        dwzOutcome = `dialog on ${new URL(page.url()).pathname}: ${(await refused.innerText()).replace(/\s+/g, " ").slice(0, 300)}`;
        await audit("DWZ export refused dialog", { include: '[data-testid="dwz-export-refused"]' });
        await refused.getByRole("button", { name: "Close", exact: true }).click();
        await expect(refused).toBeHidden();
      } else {
        dwzOutcome = outcome?.download
          ? `download ${outcome.download}`
          : `navigated to ${new URL(page.url()).pathname}: ${(await page.locator("body").innerText()).slice(0, 300)}`;
      }
      test.info().annotations.push({ type: "DWZ export", description: dwzOutcome });
      if (!page.url().includes(`/tournaments/${tid}`) || page.url().includes("/api/")) await page.goBack();
      health.take();
    });
  });

  test("S-UI-6 (fixed, FINDING-42): the print dialog's 'Copy link' reports a failed copy as a failure", async () => {
    // print-confirm-dialog.tsx handleCopy: the catch branch once showed
    // toast.error(t("linkCopied")), "Link copied" in red while nothing was
    // copied; it now says the copy failed (print.linkCopyFailed).
    test.info().annotations.push({ type: "toast", description: JSON.stringify(printCopyToast) });
    expect(printCopyToast, "leg 16 clicked Copy link").toMatchObject({ type: "error" });
    expect(printCopyToast!.text).not.toBe("Link copied");
    expect(printCopyToast!.text).toContain("Could not copy the link");
  });

  test("S-UI-11 (fixed): the TRF export of a tournament not rated by FIDE downloads without a FIDE-data warning", async () => {
    // trf-export-button.tsx runs `export/trf?check=1` (findTrfMissingData);
    // the check now lists nobody when `ratedFide` is false (altbach-day
    // FINDING-40). It once ignored the flag, and a school tournament
    // (unrated children) got "15 of 15 players lack data FIDE needs to rate
    // the tournament…" before every TRF download.
    expect((await driver.getTournament(tid)) as unknown as { ratedFide: boolean }).toMatchObject({ ratedFide: false });
    test.info().annotations.push({ type: "warning", description: trfWarning });
    expect(trfWarning).toBe("");
  });

  test("S-UI-7 (fixed, FINDING-36): Export DWZ with a player without birth year stays on the dashboard and names the player", async () => {
    // The overview's "Export DWZ" was a plain <a href="/api/…/export/dwz">: the
    // DSB format needs a birth year (A163 has none), the route answered 400 and
    // the browser left for that plain-text answer. The button now asks the
    // route first (`?check=1`) and explains in a dialog on the overview what is
    // missing, players named, with the way to the players and the settings.
    // No "export anyway": the DSB refuses a file without birth years.
    test.info().annotations.push({ type: "DWZ outcome", description: dwzOutcome });
    expect(dwzOutcome, "leg 16 clicked Export DWZ").not.toBe("");
    const a163 = PLAYERS.find((p) => p.key === "A163")!;
    expect(dwzOutcome).toMatch(/^dialog on \/tournaments\/[^/]+: /);
    expect(dwzOutcome).toContain("Birth year missing for");
    expect(dwzOutcome).toContain(a163.name);
  });

  test("17 · published: the public pages and the kiosk show the dashboard's numbers; the event hub and switcher", async () => {
    test.setTimeout(480_000);
    const api = await standingsRows(driver, tid);
    const scoreByName = new Map(api.map((r) => [r.name, r.score]));
    const t = (await driver.getTournament(tid)) as unknown as { visibility?: string };
    expect(t.visibility ?? "PUBLISHED").toBe("PUBLISHED");
    const pub = `/public/tournaments/${slug}`;

    await test.step("public standings = dashboard standings", async () => {
      await visit(pub, () => page.locator("table tbody tr").first(), "public standings");
      await audit("public standings page", { overflow: true });
      const shown = await shownStandings();
      expect(shown.size).toBe(api.length);
      for (const [name, score] of shown) expect(score, `public standings: ${name}`).toBe(scoreByName.get(name));
    });
    await test.step("public pairings of round 7 = the server's round 7", async () => {
      await visit(`${pub}/pairings`, () => page.locator("table tbody tr").first(), "public pairings");
      await audit("public pairings page", { overflow: true });
      const names = new Map((await driver.getPlayers(tid)).map((p) => [p.id, p.name]));
      const r7 = await driver.getRound(tid, 7);
      // The latest round is shown: every game of round 7 is one row with both names.
      const rows = (await page.locator("table tbody tr").allInnerTexts()).map((r) => r.replace(/\s+/g, " "));
      for (const p of r7.pairings ?? []) {
        const white = names.get(p.whitePlayerId)!;
        const black = p.blackPlayerId ? names.get(p.blackPlayerId)! : null;
        expect(rows.some((r) => r.includes(white) && (!black || r.includes(black))), `public pairings row ${white} - ${black}`).toBe(true);
      }
    });
    await test.step("public crosstable 'Pts' and progress table = standings", async () => {
      await visit(`${pub}/crosstable`, () => page.locator("table tbody tr").first(), "public crosstable");
      await audit("public crosstable page", { overflow: true });
      const header = (await page.locator("table thead tr").first().locator("th").allInnerTexts()).map((h) => h.trim().toLowerCase()); // headers may be upper-cased by CSS
      const nameCol = header.indexOf("name");
      const ptsCol = header.indexOf("pts");
      const rows = page.locator("table tbody tr");
      const cross = new Map<string, number>();
      for (let i = 0; i < (await rows.count()); i++) {
        const cells = await rows.nth(i).locator("td").allInnerTexts();
        cross.set(cells[nameCol].replace(/\(.*\)/, "").trim(), Number(cells[ptsCol].replace(",", ".")));
      }
      for (const [name, score] of scoreByName) expect(cross.get(name), `crosstable: ${name}`).toBe(score);

      await page.getByRole("link", { name: "Progress table" }).click();
      const progress = page.getByTestId("progress-table");
      await expect(progress).toBeVisible({ timeout: 60_000 });
      await expectNoRawI18nKeys(page, "public progress table");
      // A row: rank (td), name (th scope=row), one cell per round, the points (last td).
      const prow = progress.locator("tbody tr");
      const points = (s: string) => {
        const t = s.trim().replace(",", ".");
        return t === "½" ? 0.5 : Number(t.replace("½", ".5"));
      };
      for (let i = 0; i < (await prow.count()); i++) {
        const name = (await prow.nth(i).locator("th").first().innerText()).replace(/\(.*\)/, "").trim();
        progressScores.set(name, points(await prow.nth(i).locator("td").last().innerText()));
      }
      expect(progressScores.size).toBe(scoreByName.size);
      for (const [name, score] of progressScores) expect(score, `progress table points: ${name}`).toBe(scoreByName.get(name));
      test.info().annotations.push({ type: "progress R7", description: JSON.stringify([...progressScores]) });
      health.expectClean("public crosstable / progress");
    });
    await test.step("the public event switcher leads to the grades 1-2 tournament; the public event hub lists both", async () => {
      await visit(pub, () => page.getByRole("navigation", { name: "Switch event section" }), "public (switcher)");
      await page.getByRole("navigation", { name: "Switch event section" }).getByRole("link", { name: new RegExp(escapeRe(sibling.fixture.name)) }).click();
      await page.waitForURL((u) => u.pathname.startsWith(`/public/tournaments/${sibling.publicSlug}`), { timeout: 60_000 });
      await visit(`/public/events/${event.publicSlug}`, () => page.getByRole("heading", { name: event.name }), "public event hub");
      await audit("public event hub", { overflow: true });
      await expect(page.getByRole("link", { name: `Open ${tournamentName}` })).toBeVisible();
      await expect(page.getByRole("link", { name: new RegExp(`^Open ${escapeRe(sibling.fixture.name)}`) })).toBeVisible();
    });
    await test.step("the kiosk shows the same scores", async () => {
      await visit(`/public/kiosk/${slug}`, () => page.locator("table tbody tr").first(), "kiosk");
      await audit("kiosk page", { overflow: true });
      const header = (await page.locator("table thead tr").first().locator("th").allInnerTexts()).map((h) => h.trim().toLowerCase()); // headers may be upper-cased by CSS
      const nameCol = header.indexOf("name");
      const scoreCol = header.indexOf("score");
      const rows = page.locator("table tbody tr");
      expect(await rows.count()).toBeGreaterThan(0);
      for (let i = 0; i < (await rows.count()); i++) {
        const cells = await rows.nth(i).locator("td").allInnerTexts();
        const name = cells[nameCol].replace(/\(.*\)/, "").trim();
        expect(Number(cells[scoreCol].replace(",", ".")), `kiosk: ${name}`).toBe(scoreByName.get(name));
      }
    });
    await test.step("dashboard: the events list and the event link of the overview", async () => {
      await visit("/events", () => page.getByRole("heading", { name: "Events", exact: true }), "events list");
      await audit("events page", { overflow: true });
      await expect(page.getByRole("link", { name: event.name }).first()).toBeVisible();
      await visit(`/tournaments/${tid}`, () => page.getByRole("link", { name: event.name }).first(), "overview (event link)");
      await page.getByRole("link", { name: event.name }).first().click();
      await page.waitForURL((u) => u.pathname.includes(event.id), { timeout: 60_000 });
      await expectNoRawI18nKeys(page, "event page");
      health.expectClean("event page");
    });
  });

  test("18 · the key dialogs once more in German (the default locale)", async () => {
    test.setTimeout(480_000);
    await context.addCookies([{ name: "NEXT_LOCALE", value: "de", url: BASE_URL }]);
    try {
      await test.step("pairings: + Nächste Runde → the explained block in German; cancel", async () => {
        await visit(`/tournaments/${tid}/pairings`, () => page.getByRole("button", { name: de("pairing.nextRound"), exact: true }), "DE pairings");
        await page.getByRole("button", { name: de("pairing.nextRound"), exact: true }).click();
        await expect(page.getByTestId("blocked-action-dialog")).toBeVisible({ timeout: 30_000 });
        await germanDialog("DE blocked-action dialog", '[data-testid="blocked-action-dialog"]');
        await page.getByTestId("blocked-action-cancel").click();
      });
      await test.step("players: the add sheet of the finished tournament explains why no entry is taken; the move dialog", async () => {
        // The tournament is finished by now: since F-B10 the add sheet shows the
        // ENTRY_TOURNAMENT_COMPLETED notice (with its way out) instead of the
        // missed-rounds section of an add that would be refused.
        const closed = page.getByTestId("late-entry-notice-ENTRY_TOURNAMENT_COMPLETED");
        await visit(`/tournaments/${tid}/players`, () => page.locator("tbody tr").first(), "DE players");
        await page.getByRole("button", { name: `+ ${de("player.addPlayer")}` }).click();
        await expect(closed).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId("late-entry-section")).toHaveCount(0);
        await germanDialog("DE add-player sheet", '[role="dialog"]');
        await page.keyboard.press("Escape");
        await expect(closed).toHaveCount(0);
        await page.getByRole("checkbox", { name: de("player.selectRow").replace("{name}", PLAYERS[0].name) }).click();
        await page.getByRole("button", { name: de("player.moveSelected").replace("{count}", "1"), exact: true }).click();
        await expect(page.getByTestId("player-move-dialog")).toBeVisible();
        await page.getByTestId("move-destination-trigger").click();
        await page.getByRole("option", { name: new RegExp(escapeRe(sibling.fixture.name)) }).click();
        await germanDialog("DE move dialog", '[data-testid="player-move-dialog"]');
        await page.keyboard.press("Escape");
      });
      await test.step("overview: convert, duplicate, restore and the print dialog", async () => {
        await visit(`/tournaments/${tid}`, () => page.getByTestId("convert-type-trigger"), "DE overview");
        await page.getByTestId("convert-type-trigger").click();
        await germanDialog("DE convert dialog", '[data-testid="convert-type-dialog"]');
        await page.getByTestId("convert-type-dialog").getByRole("button", { name: de("common.cancel"), exact: true }).click();
        await page.getByTestId("duplicate-tournament").click();
        await page.getByTestId("duplicate-mode-test").check();
        await germanDialog("DE duplicate dialog", '[data-testid="duplicate-dialog"]');
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: de("tournament.restoreBackup"), exact: true }).click();
        await germanDialog("DE restore dialog", '[role="alertdialog"]');
        await page.getByRole("alertdialog").getByRole("button", { name: de("common.cancel"), exact: true }).click();
      });
      await test.step("the test copy: the fill dialog and the TEST banner in German", async () => {
        await visit(`/tournaments/${copyId}/pairings`, () => page.getByTestId("test-copy-banner"), "DE copy pairings");
        await germanDialog("DE TEST banner", '[data-testid="test-copy-banner"]');
      });
      health.expectClean("German pass");
    } finally {
      await context.addCookies([{ name: "NEXT_LOCALE", value: "en", url: BASE_URL }]);
    }
  });

  test("19 · closing: the sweep of every surface, no request answered ≥ 500, the dialogs pass axe", async () => {
    test.setTimeout(360_000);
    await test.step("closing sweep of the real tournament (API, exports, reports, public, kiosk, event)", async () => {
      const players = await driver.getPlayers(tid);
      const byName = new Map(players.map((p) => [p.name, p.id]));
      const playerIdByKey = new Map(PLAYERS.map((p) => [p.key, byName.get(p.name)!]));
      playerIdByKey.set("LATE", byName.get(LATE)!);
      const ctx: AltbachContext = {
        fixture: FIXTURE,
        tournamentId: tid,
        publicSlug: slug,
        eventId: event.id,
        playerIdByKey,
        keyByPlayerId: new Map([...playerIdByKey].map(([k, v]) => [v, k])),
        acceptedBlocks: [],
      };
      const sweep = await closingSweep(driver, ctx, { eventSlug: event.publicSlug, expectedOverrides: ["FORCE_COMPLETE_ROUND"] });
      test.info().annotations.push({ type: "overrides", description: sweep.overrides.join(", ") });
    });
    requests.expectNoServerErrors();
    health.expectClean("closing");
    test.info().annotations.push({ type: "audits", description: JSON.stringify(audits) });
    // Every page / dialog of the walk was audited; axe hits of the name and
    // contrast kinds are asserted by S-UI-9a / S-UI-9b, any other kind here.
    expect(audits.length).toBeGreaterThan(30);
    expect(axeHits((id) => !NAME_RULES.includes(id) && id !== "color-contrast"), "axe violations of another kind").toEqual([]);
    expect(germanIssues, "German dialogs: raw keys").toEqual([]);
    const overflowing = audits
      .filter((a) => a.overflow && (a.overflow.w1280 > 1 || a.overflow.w375 > 1))
      .map((a) => ({ label: a.label, ...a.overflow }));
    expect(overflowing, "horizontal overflow of a main page").toEqual([]);
  });

  test("S-UI-9a (fixed, FINDING-38): every control of the walk has an accessible name", async () => {
    // axe button-name / label (WCAG 4.1.2, critical). Once seen: the
    // column-mapping selects of the player import dialog, the "Sex" select of
    // the add-player sheet (a <Label> without htmlFor), the icon-only copy
    // button of the overview's public URL, the report-type select of the
    // reports toolbar, the file input of the Restore Backup dialog. Each now
    // carries a name (aria-label / label association).
    const hits = axeHits((id) => NAME_RULES.includes(id));
    test.info().annotations.push({ type: "hits", description: JSON.stringify(hits, null, 1) });
    expect(audits.length, "the walk audited its pages").toBeGreaterThan(30);
    expect(hits).toEqual([]);
  });

  test("S-UI-9b (fixed, FINDING-39): no text of the walk is below the WCAG AA contrast ratio", async () => {
    // axe color-contrast (serious). Once seen: the selected type card's
    // subtitle in the wizard (1.17:1), the unrated-lottery dialog's "Draw lots
    // anyway" (2.77:1), muted text on the standings / reports pages (4.2:1,
    // the --muted-foreground token), the withdrawn player's row in the public
    // standings and the kiosk (about 2.2:1, a 50 % opacity).
    const hits = axeHits((id) => id === "color-contrast");
    test.info().annotations.push({ type: "hits", description: JSON.stringify(hits, null, 1) });
    expect(audits.length, "the walk audited its pages").toBeGreaterThan(30);
    expect(hits).toEqual([]);
  });

  test("S-UI-12 (fixed, FINDING-43): on a 375 px phone every dialog and sheet of the walk fits", async () => {
    // Every dialog / sheet audited on the way was also measured at 375 px
    // (`fitsPhone`). Once seen: the player import dialog's mapping rows /
    // footer 25 px past the dialog, the German add-player sheet's
    // "Speichern & Schließen" row 110 px wider than the sheet.
    test.info().annotations.push({ type: "narrow", description: JSON.stringify(narrowIssues, null, 1) });
    expect(audits.length, "the walk audited its dialogs").toBeGreaterThan(30);
    expect(narrowIssues).toEqual([]);
  });

  test("S-UI-10 (fixed, FINDING-37): the reports page fits a phone screen (375 px)", async () => {
    // The toolbar (report select, Layout, Bulk Output, Excel, Print / PDF)
    // once did not wrap: the document was about 400 px wider than a 375 px
    // viewport. It wraps now.
    const reports = audits.find((a) => a.label === "reports page");
    expect(reports?.overflow, "leg 16 measured the reports page").toBeDefined();
    test.info().annotations.push({ type: "overflow", description: JSON.stringify(reports!.overflow) });
    expect(reports!.overflow!.w375).toBeLessThanOrEqual(1);
  });
});
