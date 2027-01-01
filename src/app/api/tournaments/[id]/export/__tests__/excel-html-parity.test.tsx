// src/app/api/tournaments/[id]/export/__tests__/excel-html-parity.test.tsx
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

/**
 * HTML ↔ Excel report parity. The dashboard reports page (HTML print views) is
 * the reference; `GET /api/tournaments/[id]/export/excel` must export the same
 * data (src/lib/reports/CLAUDE.md).
 *
 * Both surfaces run for real against ONE in-memory tournament: the fake Prisma
 * client and the deterministic calculator stand-ins of
 * `src/test/report-page-harness.tsx` (stand-ins derive their output from their
 * arguments, so a different calculator, round or arity shows up as different
 * data). The HTML page is rendered with `prerender`; the workbook is read back
 * with ExcelJS. Each report is projected onto the data both surfaces show:
 *
 *   - tables: the columns both sides have, matched by header label (with a
 *     per-report alias for Excel's own labels), rows compared cell by cell;
 *   - label/value blocks: an explicit list of the fields both sides show;
 *   - round-specific reports: the round in the report title.
 *
 * Normalised as pure presentation: number formats (Excel numbers vs the HTML's
 * formatted text; numFmt "0.00" is applied), the "—"/"bye" placeholders of
 * empty cells, header language, sheet layout. Columns or fields shown on ONE
 * side only are not data divergences but layout choices; they are listed in
 * `ONE_SIDED` and checked, so a new one-sided column fails here until it is
 * listed. Cases where the HTML itself is wrong (and Excel deliberately differs)
 * are listed in `HTML_WRONG` and pinned to Excel's behaviour instead. A
 * knockout's standings, two-column standings and crosstable are no longer one
 * of them: both surfaces rank the score table's rows by the bracket
 * (follow-up F-B6, `rankStandingsByBracket`).
 *
 * Fixtures: the characterization fixture (`buildFixture`, all seven types:
 * withdrawn player, forfeit win, bye, half-point bye in an unplayed round,
 * unrated player, team board forfeit and team bye) and `buildRichFixture`
 * (individual types: IM-norm achiever, a withdrawn player who played five
 * games, a late entrant, forfeits of every kind, all three byes, KO tiebreak
 * games).
 */

vi.mock("@/lib/db", async () => ({
  db: (await import("@/test/report-page-harness")).fakeDb,
}));
// The viewer is no SUPER_ADMIN (its DB role; the DWZ engine test stays refused).
vi.mock("@/lib/reports/viewer", () => ({ viewerIsSuperAdmin: async () => false }));
vi.mock("@/lib/tournament-access", async () => ({ getTournamentAccess: async () => (await import("@/test/server-page")).dashboardAccess() }));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u1", role: "ARBITER" } })),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/tournaments/t1/reports",
}));
vi.mock("next/link", async () => ({
  default: (await import("@/test/report-page-harness")).LinkStub,
}));
vi.mock("next-intl/server", async () => {
  const { translator } = await import("@/test/report-page-harness");
  return {
    getTranslations: async (arg?: string | { namespace?: string }) =>
      translator(typeof arg === "string" ? arg : arg?.namespace),
    getLocale: async () => "en",
  };
});
vi.mock("next-intl", async () => {
  const { translator } = await import("@/test/report-page-harness");
  return {
    useTranslations: (ns?: string) => translator(ns),
    useLocale: () => "en",
    NextIntlClientProvider: ({ children }: { children: unknown }) => children,
  };
});
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateTeamStandings,
}));
vi.mock("@/lib/wam/wam-calculator", async () => ({
  calculateWamStandings: (await import("@/test/report-page-harness")).fakeCalculators.calculateWamStandings,
}));
vi.mock("@/lib/knockout/ko-calculator", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  return {
    calculateKoStandings: fakeCalculators.calculateKoStandings,
    calculateTeamKoStandings: fakeCalculators.calculateTeamKoStandings,
  };
});
vi.mock("@/lib/reports/progress-data", async () => {
  const { fakeCalculators } = await import("@/test/report-page-harness");
  return {
    loadProgressTable: fakeCalculators.loadProgressTable,
    loadTeamProgressTable: fakeCalculators.loadTeamProgressTable,
  };
});
vi.mock("@/lib/stages/standings", async () => ({
  loadStageStandings: (await import("@/test/report-page-harness")).fakeCalculators.loadStageStandings,
  loadEntrantNames: vi.fn(async () => new Map()),
}));
vi.mock("@/lib/stages/final-ranking", async () => ({
  loadFinalRanking: (await import("@/test/report-page-harness")).fakeCalculators.loadFinalRanking,
}));
// The league reports' data (top scorers, team season sheets): one fixed
// division, so the league case below compares the two surfaces' rendering of
// the same `loadLeagueTopScorers` / `loadLeagueTeamSeason` result.
const leagueData = vi.hoisted(() => {
  const line = (rank: number, name: string, team: string, games: number, points: number, extra: Record<string, unknown> = {}) => ({
    rank,
    playerIds: [`p-${name}`],
    name,
    title: null as string | null,
    rating: 1800 + rank,
    teams: [{ id: `t-${team}`, name: team, tournamentId: "t1", clubId: null }],
    games,
    points,
    percentage: games > 0 ? Math.round((points / games) * 1000) / 10 : null,
    forfeitWins: 0,
    forfeitLosses: 0,
    appearances: games,
    boards: [1],
    performance: null as number | null,
    official: false,
    ...extra,
  });
  return {
    topScorers: {
      stats: {
        minGames: 2,
        roundsCounted: 3,
        minGamesSet: false,
        topScorers: [
          line(1, "Ann", "Adler", 3, 2.5, { title: "FM", performance: 2012, official: true }),
          line(2, "Bob", "Baeren", 2, 1, { forfeitWins: 1, appearances: 3 }),
          line(2, "Cid", "Adler, Baeren", 2, 1, { rating: 0 }),
        ],
        bestPercentage: [line(1, "Ann", "Adler", 3, 2.5, { title: "FM", performance: 2012, official: true }), line(2, "Bob", "Baeren", 2, 1)],
        perBoard: [
          { board: 1, entries: [{ rank: 1, playerId: "p-Ann", name: "Ann", title: "FM", rating: 1801, teamId: "t-Adler", teamName: "Adler", games: 3, points: 2.5, percentage: 83.3 }] },
          { board: 2, entries: [] },
        ],
        officialBoards: 1,
        struckBoards: 2,
      },
      unconfirmedMatches: 1,
    },
    teamSeason: {
      teams: [
        {
          teamId: "t-Adler",
          name: "Adler",
          clubName: "SK Adler",
          withdrawn: false,
          fixtures: [
            { roundNumber: 1, at: new Date("2026-10-04T12:00:00.000Z"), venue: "Clubheim, Hauptstr. 1", home: true, opponent: "Baeren", ownScore: 2.5, opponentScore: 1.5, unconfirmed: true, postponed: true },
            { roundNumber: 2, at: null, venue: null, home: false, opponent: null, ownScore: null, opponentScore: null, unconfirmed: false, postponed: false },
            { roundNumber: 3, at: null, venue: null, home: false, opponent: "Cobras", ownScore: null, opponentScore: null, unconfirmed: false, postponed: false },
          ],
          squad: [
            { playerId: "p-Ann", name: "Ann", title: "FM", rating: 1801, rosterBoard: 1, active: true, stats: { games: 3, points: 2.5, percentage: 83.3, forfeitWins: 0, forfeitLosses: 0, forfeitDraws: 0, appearances: 3, boards: [{ board: 1, games: 3, points: 2.5 }], performance: 2012, official: true } },
            { playerId: "p-Dan", name: "Dan", title: null, rating: 0, rosterBoard: 2, active: false, stats: null },
            { playerId: "p-Eve", name: "Eve", title: null, rating: 1700, rosterBoard: null, active: true, stats: { games: 2, points: 1, percentage: 50, forfeitWins: 1, forfeitLosses: 1, forfeitDraws: 0, appearances: 3, boards: [{ board: 2, games: 2, points: 1 }], performance: null, official: false } },
          ],
        },
        { teamId: "t-Baeren", name: "Baeren", clubName: null, withdrawn: true, fixtures: [], squad: [] },
      ],
      officialBoards: 1,
      struckBoards: 0,
      unconfirmedMatches: 1,
    },
  };
});
vi.mock("@/lib/reports/league-reports", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/reports/league-reports")>()),
  loadLeagueTopScorers: async () => leagueData.topScorers,
  loadLeagueTeamSeason: async () => leagueData.teamSeason,
}));
vi.mock("@/components/tournament/tournament-hero", async () => ({
  TournamentHero: (await import("@/test/report-page-harness")).propsStub("tournament-hero"),
}));
vi.mock("@/components/reports/report-toolbar", async () => ({
  ReportToolbar: (await import("@/test/report-page-harness")).propsStub("report-toolbar"),
}));

import ReportsPage from "@/app/(dashboard)/tournaments/[id]/reports/page";
import { GET } from "@/app/api/tournaments/[id]/export/excel/route";
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import { EXCEL_REPORTS } from "@/lib/export/excel-reports";
import {
  TOURNAMENT_TYPES,
  buildFixture,
  loadFixture,
  pinLocaleDates,
  renderPage,
  type Fixture,
  type TournamentTypeName,
} from "@/test/report-page-harness";
import { buildRichFixture } from "./helpers/parity-fixtures";
import { expectedAvailable } from "@/lib/reports/__tests__/availability-matrix";
import {
  ancestorsOf,
  byTag,
  elements,
  findAll,
  parseHtml,
  readWorkbook,
  reportRegion,
  tableRows,
  textOf,
  trimRow,
  type HNode,
  type SheetRows,
} from "./helpers/report-parity";

let unpinDates: () => void;
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00.000Z"));
  unpinDates = pinLocaleDates();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  unpinDates();
  vi.useRealTimers();
});

// ─── Rendering both surfaces ────────────────────────────────────────────────

type Search = { type?: string; round?: string; bulk?: string; reports?: string };

async function renderHtml(fixture: Fixture, search: Search): Promise<HNode> {
  loadFixture(fixture);
  const element = await ReportsPage({
    params: Promise.resolve({ id: "t1" }),
    searchParams: Promise.resolve(search),
  });
  return reportRegion(await renderPage(element));
}

type ExcelOut = { status: number; sheets: SheetRows[] | null; text: string | null };

async function renderExcel(fixture: Fixture, search: Search): Promise<ExcelOut> {
  loadFixture(fixture);
  const query = new URLSearchParams(search as Record<string, string>).toString();
  const res = await GET(new Request(`https://x/api/tournaments/t1/export/excel?${query}`), {
    params: Promise.resolve({ id: "t1" }),
  });
  const type = res.headers.get("Content-Type") ?? "";
  if (type.includes("spreadsheetml")) {
    return { status: res.status, sheets: await readWorkbook(await res.arrayBuffer()), text: null };
  }
  return { status: res.status, sheets: null, text: await res.text() };
}

// ─── Normalisation ──────────────────────────────────────────────────────────

/** Empty-cell placeholders are presentation: "—" (HTML), "bye" (both), "". */
function cell(value: string): string {
  const v = value.trim();
  return v === "—" || v === "—" ? "" : v;
}

interface RawTable {
  headers: string[];
  rows: string[][];
}

interface Table {
  cols: string[];
  rows: string[][];
}

/** One report, as both surfaces show it. */
interface Canon {
  round?: string;
  /** Per block (e.g. one team match, one player card): a label and its tables. */
  blocks?: { label: string; tables: Table[]; fields?: Record<string, string> }[];
  tables?: Table[];
  fields?: Record<string, string>;
  note?: string;
}

/**
 * One-sided columns found while aligning, per report type. Each matrix case
 * collects its own (see `compare`); `align` writes to the active sink.
 */
type OneSided = Map<string, Set<string>>;
let oneSidedSink: OneSided = new Map();

function noteOneSided(report: string, side: "html" | "excel", labels: string[]) {
  if (labels.length === 0) return;
  const set = oneSidedSink.get(report) ?? new Set<string>();
  for (const l of labels) set.add(`${side}:${l}`);
  oneSidedSink.set(report, set);
}

/** The second and later "Name" columns become "Name#2", …: compared by position. */
function occurrenceKeys(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((h) => {
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    return n === 1 || h === "" ? h : `${h}#${n}`;
  });
}

/**
 * The HTML's headings are translated (the harness shows their keys), Excel's
 * are its own fixed English ones: the same column under both names.
 */
const EXCEL_LABEL: Record<string, string> = {
  "standings.rank": "Rank",
  "standings.avgRtg": "Avg Rtg",
  "standings.mp": "MP",
  "standings.gp": "GP",
  "reports.progressColRank": "Rk",
  "reports.progressColName": "Name",
  "reports.progressColTeam": "Team",
  "reports.progressColPoints": "Pts",
  "reports.progressColMatchPoints": "MP",
  "reports.progressColGamePoints": "GP",
  "reports.leagueStatsColRating": "Rtg",
  "common.board": "Board",
  "common.white": "White",
  "common.black": "Black",
  "common.result": "Result",
  "tiebreak.abbreviations.BUCHHOLZ": "BH",
  "tiebreak.abbreviations.SONNEBORN_BERGER": "SB",
};
const excelLabel = (heading: string) => EXCEL_LABEL[heading] ?? heading;

/**
 * Restrict two tables to the columns both have (labels of either side mapped
 * through `alias`), in the HTML's column order. Same-label columns pair up by
 * position among themselves (the first with the first, …).
 */
function align(
  report: string,
  html: RawTable,
  excel: RawTable,
  alias: Record<string, string>,
): [Table, Table] {
  const htmlHeaders = occurrenceKeys(html.headers.map(excelLabel).map((h) => alias[h] ?? h));
  const excelHeaders = occurrenceKeys(excel.headers.map((h) => alias[h] ?? h));
  const common = htmlHeaders.filter((h) => h !== "" && excelHeaders.includes(h));
  noteOneSided(report, "html", htmlHeaders.filter((h) => h !== "" && !excelHeaders.includes(h)));
  noteOneSided(report, "excel", excelHeaders.filter((h) => h !== "" && !htmlHeaders.includes(h)));
  const pick = (headers: string[], rows: string[][]) => {
    const idx = common.map((c) => headers.indexOf(c));
    return rows.map((r) => idx.map((i) => cell(r[i] ?? "")));
  };
  return [
    { cols: common, rows: pick(htmlHeaders, html.rows) },
    { cols: common, rows: pick(excelHeaders, excel.rows) },
  ];
}

// ─── HTML readers ───────────────────────────────────────────────────────────

function htmlTables(node: HNode): RawTable[] {
  return findAll(node, byTag("table")).map((t) => {
    const rows = tableRows(t);
    return { headers: rows[0] ?? [], rows: rows.slice(1) };
  });
}

/** The round in a report title: `reports.roundLabel{"round":N}`. */
function htmlRound(node: HNode): string | undefined {
  const m = textOf(node).match(/roundLabel\{"round":([^}]*)\}/);
  return m ? m[1] : undefined;
}

/** Label/value pairs: two-cell table rows and two-span flex rows, by section. */
function htmlFields(node: HNode): Record<string, string> {
  const out: Record<string, string> = {};
  let section = "";
  const walk = (n: HNode) => {
    for (const c of elements(n)) {
      if (c.tag === "h3" || c.tag === "h4") section = textOf(c);
      const kids = elements(c);
      if (c.tag === "tr" && kids.length === 2 && kids.every((k) => k.tag === "td")) {
        out[`${section}::${textOf(kids[0])}`] = cell(textOf(kids[1]));
        continue;
      }
      if (c.tag === "div" && kids.length === 2 && kids.every((k) => k.tag === "span")) {
        out[`${section}::${textOf(kids[0])}`] = cell(textOf(kids[1]));
        continue;
      }
      walk(c);
    }
  };
  walk(node);
  return out;
}

// ─── Excel readers ──────────────────────────────────────────────────────────

/** Rows from `start` up to (not including) the first empty row. */
function excelBlock(sheet: SheetRows, start: number): string[][] {
  const out: string[][] = [];
  for (let r = start; r < sheet.rows.length; r++) {
    const row = trimRow(sheet.rows[r] ?? []);
    if (row.length === 0) break;
    out.push(row);
  }
  return out;
}

/** The table whose header row starts with `firstHeader` (first match). */
function excelTable(sheet: SheetRows, firstHeader: string, from = 0): RawTable | null {
  for (let r = from; r < sheet.rows.length; r++) {
    if ((sheet.rows[r]?.[0] ?? "") === firstHeader) {
      const block = excelBlock(sheet, r);
      return { headers: block[0], rows: block.slice(1) };
    }
  }
  return null;
}

function excelRound(sheet: SheetRows): string | undefined {
  const m = (sheet.rows[2]?.[0] ?? "").match(/Round (\S+)/);
  return m ? m[1] : undefined;
}

/** Label/value rows (column A + B) by section title (a row with A only). */
function excelFields(sheet: SheetRows, from = 4): Record<string, string> {
  const out: Record<string, string> = {};
  let section = "";
  for (let r = from; r < sheet.rows.length; r++) {
    const row = trimRow(sheet.rows[r] ?? []);
    if (row.length === 0) continue;
    if (row.length === 1) {
      section = row[0];
      continue;
    }
    if (row.length === 2) out[`${section}::${row[0]}`] = cell(row[1]);
  }
  return out;
}

/** `fields` restricted to `keys`; an absent field reads "<missing>". */
function pickFields(
  fields: Record<string, string>,
  keys: string[],
): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, fields[k] ?? "<missing>"]));
}

// ─── Per-report projections ─────────────────────────────────────────────────

type Side = { html: HNode; excel: SheetRows[] };

interface Projection {
  /** Both canons, or null for "this surface shows nothing". */
  project(side: Side, report: string): { html: Canon | null; excel: Canon | null };
}

const isEmptyRegion = (n: HNode) => textOf(n) === "";

/** Single-table reports whose table is the first `<table>` / the first sheet. */
function singleTable(
  firstExcelHeader: string,
  alias: Record<string, string> = {},
  opts: { round?: boolean } = {},
): Projection {
  return {
    project({ html, excel }, report) {
      const htmlT = htmlTables(html);
      const sheet = excel[0];
      const excelT = sheet ? excelTable(sheet, firstExcelHeader) : null;
      const hasHtml = !isEmptyRegion(html);
      if (!hasHtml && !sheet) return { html: null, excel: null };
      if (htmlT.length === 0 || !excelT) {
        return {
          html: hasHtml ? { note: htmlT.length === 0 ? `no table: ${textOf(html).slice(-80)}` : "table" } : null,
          excel: sheet ? { note: excelT ? "table" : "no table" } : null,
        };
      }
      // Several HTML tables (standings-2col halves) are one table in Excel.
      const merged: RawTable = { headers: htmlT[0].headers, rows: htmlT.flatMap((t) => t.rows) };
      const [h, e] = align(report, merged, excelT, alias);
      return {
        html: { tables: [h], ...(opts.round ? { round: htmlRound(html) } : {}) },
        excel: { tables: [e], ...(opts.round ? { round: excelRound(sheet) } : {}) },
      };
    },
  };
}

/** "Home vs Away", "Home 1.5 - 0.5 Away", "Home — bye", "Home vs BYE", "Home bye". */
function matchLabel(text: string): string {
  return text
    .replace(/\s+vs\s+BYE$/, " | bye")
    .replace(/\s+(—\s+)?bye$/, " | bye")
    .replace(/\s+vs\s+/, " | ")
    .replace(/\s+(\d+(?:\.5)?) - (\d+(?:\.5)?)\s+/, " | $1-$2 | ");
}

/** Team pairings / results: one block per match (title + board table). */
function teamMatches(alias: Record<string, string>): Projection {
  return {
    project({ html, excel }, report) {
      const sheet = excel[0];
      if (isEmptyRegion(html) && !sheet) return { html: null, excel: null };
      const htmlBlocks: { label: string; table: RawTable | null }[] = [];
      for (const h3 of findAll(html, byTag("h3"))) {
        const parent = findAll(html, (n) => elements(n).includes(h3))[0];
        const table = parent ? findAll(parent, byTag("table"))[0] : undefined;
        const rows = table ? tableRows(table) : null;
        htmlBlocks.push({
          label: matchLabel(textOf(h3)),
          table: rows ? { headers: rows[0], rows: rows.slice(1) } : null,
        });
      }
      const excelBlocks: { label: string; table: RawTable | null }[] = [];
      if (sheet) {
        for (let r = 4; r < sheet.rows.length; r++) {
          const row = trimRow(sheet.rows[r] ?? []);
          if (row.length !== 1) continue;
          if (row[0].startsWith("Chess960")) continue;
          const next = trimRow(sheet.rows[r + 1] ?? []);
          let table: RawTable | null = null;
          if (next[0] === "Bd") {
            const block = excelBlock(sheet, r + 1);
            table = { headers: block[0], rows: block.slice(1) };
          }
          excelBlocks.push({ label: matchLabel(row[0]), table });
        }
      }
      // A match without a board table on both sides compares as no table; a
      // board table on one side only is kept whole there, so the two canons
      // differ (a one-sided table is a divergence, not a layout choice).
      const raw = (t: RawTable): Table => ({ cols: t.headers, rows: t.rows.map((r) => r.map(cell)) });
      const blocks = (side: "html" | "excel") =>
        (side === "html" ? htmlBlocks : excelBlocks).map((b, i) => {
          const other = (side === "html" ? excelBlocks : htmlBlocks)[i];
          if (!b.table && !other?.table) return { label: b.label, tables: [] };
          if (!b.table) return { label: b.label, tables: [] };
          if (!other?.table) return { label: b.label, tables: [raw(b.table)] };
          const [h, e] = side === "html"
            ? align(report, b.table, other.table, alias)
            : align(report, other.table, b.table, alias);
          return { label: b.label, tables: [side === "html" ? h : e].filter((t) => t.rows.length > 0) };
        });
      return {
        html: { round: htmlRound(html), blocks: blocks("html") },
        excel: sheet ? { round: excelRound(sheet), blocks: blocks("excel") } : null,
      };
    },
  };
}

const PAIRING_ALIAS = { Bd: "Board" };
const RESULT_ALIAS = { Bd: "Board" };
/** Norm list: an unrated player's FIDE rating is blank in HTML, 0 in Excel. */
const NORM_UNRATED = (t: Table) => {
  const c = t.cols.indexOf("Rating");
  t.rows = t.rows.map((r) => r.map((v, j) => (j === c && v === "0" ? "" : v)));
  return t;
};

function byTeam(individual: Projection, team: Projection) {
  return (isTeam: boolean) => (isTeam ? team : individual);
}

/** Norm list: HTML hides the table when nobody achieved a norm. */
const normList: Projection = {
  project({ html, excel }, report) {
    const sheet = excel[0];
    const htmlT = htmlTables(html);
    const excelT = sheet ? excelTable(sheet, "#") : null;
    const htmlCanon: Canon = htmlT.length === 0
      ? { note: "no achievers" }
      : { tables: [] };
    const excelCanon: Canon = !excelT || excelT.rows.length === 0 || !excelT.rows.some((r) => r.includes("✓"))
      ? (excelT && excelT.rows.length > 0 ? { note: "all players listed, no achievers" } : { note: "no achievers" })
      : { tables: [] };
    if (htmlT.length > 0 && excelT) {
      const [h, e] = align(report, htmlT[0], excelT, {});
      htmlCanon.tables = [NORM_UNRATED(h)];
      excelCanon.tables = [NORM_UNRATED(e)];
    }
    return { html: htmlCanon, excel: sheet ? excelCanon : null };
  },
};

const STAT_FIELDS: [html: string, excel: string][] = [
  ["statistics.playerCounts::statistics.totalPlayers", "Player Counts::Total Players"],
  ["statistics.playerCounts::statistics.activePlayers", "Player Counts::Active"],
  ["statistics.playerCounts::statistics.titledPlayers", "Player Counts::Titled"],
  ["statistics.playerCounts::statistics.fideRated", "Player Counts::FIDE Rated"],
  ["statistics.playerCounts::statistics.nationallyRated", "Player Counts::Nationally Rated"],
  ["statistics.playerCounts::statistics.unrated", "Player Counts::Unrated"],
  ["statistics.playerCounts::statistics.maleCount", "Player Counts::Male"],
  ["statistics.playerCounts::statistics.femaleCount", "Player Counts::Female"],
  ["statistics.fideRating::statistics.minimum", "FIDE Rating Statistics::Minimum"],
  ["statistics.fideRating::statistics.maximum", "FIDE Rating Statistics::Maximum"],
  ["statistics.fideRating::statistics.average", "FIDE Rating Statistics::Average"],
  ["statistics.fideRating::statistics.median", "FIDE Rating Statistics::Median"],
];

/** Label/value reports compared field by field. */
function fieldReport(pairs: [string, string][], extra?: (side: Side) => { html: Canon; excel: Canon }): Projection {
  return {
    project(side) {
      const sheet = side.excel[0];
      const h = htmlFields(side.html);
      const e = sheet ? excelFields(sheet) : {};
      const htmlCanon: Canon = { fields: pickFields(h, pairs.map(([k]) => k)) };
      const excelFieldsByHtmlKey = Object.fromEntries(pairs.map(([hk, ek]) => [hk, e[ek] ?? "<missing>"]));
      const excelCanon: Canon = { fields: excelFieldsByHtmlKey };
      if (extra) {
        const x = extra(side);
        Object.assign(htmlCanon, x.html);
        Object.assign(excelCanon, x.excel);
      }
      return { html: htmlCanon, excel: sheet ? excelCanon : null };
    },
  };
}

/** Distribution tables of the statistics report: rows as label → count. */
function statisticsTables(side: Side): { html: Canon; excel: Canon } {
  const htmlRows: Record<string, string> = {};
  let section = "";
  const walk = (n: HNode) => {
    for (const c of elements(n)) {
      if (c.tag === "h3") section = textOf(c);
      if (c.tag === "table") {
        for (const row of tableRows(c).slice(1)) {
          if (["statistics.ratingDistribution", "statistics.federationBreakdown", "statistics.titleDistribution"].includes(section)) {
            htmlRows[`${section}::${row[0]}`] = row[1];
          }
        }
        continue;
      }
      walk(c);
    }
  };
  walk(side.html);
  const excelRows: Record<string, string> = {};
  const sheet = side.excel[0];
  const SECTION: Record<string, string> = {
    "Rating Distribution": "statistics.ratingDistribution",
    Federations: "statistics.federationBreakdown",
    Titles: "statistics.titleDistribution",
  };
  let s = "";
  for (const row of sheet?.rows ?? []) {
    const r = trimRow(row ?? []);
    if (r.length === 1) s = SECTION[r[0]] ?? "";
    else if (r.length === 2 && s && !["Range", "Federation", "Title"].includes(r[0])) excelRows[`${s}::${r[0]}`] = r[1];
  }
  return { html: { tables: [{ cols: ["distribution"], rows: Object.entries(htmlRows).sort() }] }, excel: { tables: [{ cols: ["distribution"], rows: Object.entries(excelRows).sort() }] } };
}

const IT3_FIELDS: [string, string][] = [
  ["A. Tournament Information::it3.tournamentName", "A. Tournament Information::Name"],
  ["A. Tournament Information::it3.location", "A. Tournament Information::Location"],
  ["A. Tournament Information::it3.federation", "A. Tournament Information::Federation"],
  ["A. Tournament Information::it3.timeControl", "A. Tournament Information::Time Control"],
  ["A. Tournament Information::it3.numberOfRounds", "A. Tournament Information::Rounds"],
  ["B. Officials::it3.deputyChiefArbiter", "C. Arbiters::Deputy Chief Arbiter"],
  ["C. Participants::it3.totalPlayers", "B. Player Statistics::Total Players"],
  ["C. Participants::statistics.fideRated", "B. Player Statistics::FIDE Rated"],
  ["C. Participants::it3.titled", "B. Player Statistics::Titled Players"],
];

function it3Achievers(side: Side): { html: Canon; excel: Canon } {
  const sheet = side.excel[0];
  const htmlT = htmlTables(side.html)[0];
  const excelT = sheet ? excelTable(sheet, "Name", 20) : null;
  const html = htmlT ? htmlT.rows : [];
  const excel = excelT ? excelT.rows : [];
  return {
    html: { tables: [{ cols: ["Name", "Rating", "Perf", "Norm"], rows: html.map((r) => r.map(cell)) }] },
    excel: { tables: [{ cols: ["Name", "Rating", "Perf", "Norm"], rows: excel.map((r) => r.map(cell)) }] },
  };
}

const ARBITER_FIELDS: [string, string][] = [
  ["1. Tournament Details::it3.tournamentName", "Tournament Details::Name"],
  ["1. Tournament Details::it3.location", "Tournament Details::Location"],
  ["1. Tournament Details::it3.federation", "Tournament Details::Federation"],
  ["1. Tournament Details::it3.timeControl", "Tournament Details::Time Control"],
  ["1. Tournament Details::it3.numberOfRounds", "Tournament Details::Rounds"],
  ["1. Tournament Details::it3.numberOfPlayers", "Tournament Details::Total Players"],
  ["1. Tournament Details::statistics.fideRated", "Tournament Details::FIDE Rated Players"],
  ["2. Arbiter Details::arbiterReport.name", "Arbiter Details::Chief Arbiter"],
  ["2. Arbiter Details::FIDE ID", "Arbiter Details::Chief Arbiter FIDE ID"],
];

/** The smallest ancestor of `node` that holds no other `tag` element. */
function ownContainer(root: HNode, node: HNode, tag: string): HNode {
  const path = ancestorsOf(root, node);
  let best = node;
  for (let i = path.length - 1; i >= 0; i--) {
    if (findAll(path[i], byTag(tag)).length > 1) break;
    best = path[i];
  }
  return best;
}

/** Player cards: one block per card. */
const playerCards: Projection = {
  project({ html, excel }, report) {
    const htmlBlocks: NonNullable<Canon["blocks"]> = [];
    for (const h3 of findAll(html, byTag("h3"))) {
      const card = ownContainer(html, h3, "h3");
      const label = textOf(h3).replace(/^#(\d+)\s*/, "$1|").replace(/\s+/g, "");
      const t = findAll(card, byTag("table"))[0];
      const rows = t ? tableRows(t) : null;
      const summary = textOf(card);
      const score = summary.match(/Score: (\S+) \//)?.[1] ?? "";
      const perf = summary.match(/Performance Rating: (\d+)/)?.[1] ?? "";
      htmlBlocks.push({
        label,
        tables: rows ? [{ cols: rows[0], rows: rows.slice(1) }] : [],
        fields: { score, perf },
      });
    }
    const excelBlocks: NonNullable<Canon["blocks"]> = [];
    for (const sheet of excel) {
      const rank = sheet.name.match(/^(\d+) - /)?.[1] ?? "?";
      const label = `${rank}|${sheet.rows[0]?.[0] ?? ""}`.replace(/\s+/g, "");
      const t = excelTable(sheet, "Rd");
      let score = "";
      let perf = "0";
      for (const row of sheet.rows) {
        if (row?.[0] === "Total Score") {
          score = row[1] ?? "";
          if (row[2] === "Performance") perf = row[3] ?? "0";
        }
      }
      excelBlocks.push({
        label,
        tables: t ? [{ cols: t.headers, rows: t.rows }] : [],
        fields: { score, perf },
      });
    }
    // Align the round tables per card by header (Round ↔ Rd).
    const n = Math.max(htmlBlocks.length, excelBlocks.length);
    for (let i = 0; i < n; i++) {
      const h = htmlBlocks[i];
      const e = excelBlocks[i];
      if (h?.tables[0] && e?.tables[0]) {
        const [ht, et] = align(
          report,
          { headers: h.tables[0].cols, rows: h.tables[0].rows },
          { headers: e.tables[0].cols, rows: e.tables[0].rows },
          { Rd: "Round" },
        );
        h.tables = [ht];
        e.tables = [et];
      }
      // A bye row reads "bye" in Excel and "—" in HTML: both are the empty
      // opponent. A card without rounds has no table in HTML and a bare
      // header in Excel.
      for (const b of [h, e]) {
        if (!b) continue;
        for (const t of b.tables) {
          t.rows = t.rows.map((r) => r.map((c) => (c === "bye" ? "" : c)));
        }
        b.tables = b.tables.filter((t) => t.rows.length > 0);
      }
    }
    if (htmlBlocks.length === 0 && excel.length === 0) return { html: null, excel: null };
    return { html: { blocks: htmlBlocks }, excel: { blocks: excelBlocks } };
  },
};

/** IT1: one certificate per norm achiever. */
const it1: Projection = {
  project({ html, excel }, report) {
    const htmlBlocks: NonNullable<Canon["blocks"]> = [];
    for (const t of findAll(html, byTag("table"))) {
      const rows = tableRows(t);
      htmlBlocks.push({ label: "certificate", tables: [{ cols: rows[0], rows: rows.slice(1) }] });
    }
    const excelBlocks: NonNullable<Canon["blocks"]> = [];
    for (const sheet of excel) {
      const t = excelTable(sheet, "Rd");
      if (!t) continue;
      excelBlocks.push({ label: "certificate", tables: [{ cols: t.headers, rows: t.rows }] });
    }
    const n = Math.min(htmlBlocks.length, excelBlocks.length);
    const IT1_ALIAS = {
      Rd: "it1.round",
      Opponent: "it1.opponent",
      "FIDE ID": "it1.fideId",
      Fed: "it1.federation",
      Title: "it1.title",
      Rating: "it1.rating",
      Color: "it1.color",
      Result: "it1.result",
    };
    for (let i = 0; i < n; i++) {
      const [h, e] = align(
        report,
        { headers: htmlBlocks[i].tables[0].cols, rows: htmlBlocks[i].tables[0].rows },
        { headers: excelBlocks[i].tables[0].cols, rows: excelBlocks[i].tables[0].rows },
        IT1_ALIAS,
      );
      // Colour words are labels ("it1.white" vs "White").
      const colour = (t: Table) => {
        const c = t.cols.indexOf("it1.color");
        t.rows = t.rows.map((r) => r.map((v, j) => (j === c ? v.replace(/^it1\./, "").toLowerCase() : v)));
        return t;
      };
      htmlBlocks[i].tables = [colour(h)];
      excelBlocks[i].tables = [colour(e)];
    }
    if (isEmptyRegion(html) && excel.length === 0) return { html: null, excel: null };
    return { html: { blocks: htmlBlocks }, excel: { blocks: excelBlocks } };
  },
};

/** FIDE rating report: per player block, the game rows (round, opponent, FIDE ID, Rc, W, We). */
const ratingReport: Projection = {
  project({ html, excel }) {
    const isGame = (r: string[]) => /^\d+$/.test(r[0] ?? "");
    const rc = (v: string) => (v === "reports.ratingReportUnrated" ? "" : cell(v));
    const htmlBlocks: NonNullable<Canon["blocks"]> = [];
    for (const h3 of findAll(html, byTag("h3"))) {
      const name = typeof h3.children[0] === "string" ? h3.children[0].trim() : textOf(h3);
      const block = ownContainer(html, h3, "h3");
      const t = findAll(block, byTag("table"))[0];
      const rows = t ? tableRows(t).filter(isGame).map((r) => [r[0], r[1], cell(r[2]), rc(r[3]), r[5], cell(r[6])]) : [];
      htmlBlocks.push({ label: name, tables: [{ cols: ["Rd", "Opponent", "FIDE ID", "Rc", "W", "We"], rows }] });
    }
    const sheet = excel[0];
    const excelBlocks: NonNullable<Canon["blocks"]> = [];
    const rowsOf = sheet?.rows ?? [];
    for (let i = 0; i < rowsOf.length; i++) {
      const r = trimRow(rowsOf[i] ?? []);
      if (r.length === 1 && / — (Ro \d+|unrated) · K /.test(r[0])) {
        const games = excelBlock(sheet!, i + 1).slice(1).filter(isGame).map((g) => [g[0], g[1], cell(g[2]), cell(g[3]), formatW(g[4]), cell(g[5])]);
        excelBlocks.push({
          label: r[0].replace(/ — .*$/, "").replace(/ \(\d+\)$/, ""),
          tables: [{ cols: ["Rd", "Opponent", "FIDE ID", "Rc", "W", "We"], rows: games }],
        });
      }
    }
    if (isEmptyRegion(html) && !sheet) return { html: null, excel: null };
    return { html: { blocks: htmlBlocks }, excel: { blocks: excelBlocks } };
  },
};

/** W is numFmt "0.0" in Excel and formatScore in HTML. */
function formatW(raw: string): string {
  const v = Number(raw);
  if (raw === "" || Number.isNaN(v)) return raw;
  return v % 1 === 0 ? v.toFixed(0) : v.toFixed(1);
}

/**
 * League reports (top scorers, team season sheets): every table's data rows,
 * in print order — both surfaces print the same columns in the same order
 * (Excel's are the fixed English headers, so rows are compared by position).
 * The season sheets' date cell is a layout choice of each surface (the
 * locale's format on the page, `YYYY-MM-DD HH:mm` in Excel): blanked.
 */
const leagueTables: Projection = {
  project({ html, excel }) {
    const blankDate = (rows: string[][], fixtures: boolean) => (fixtures ? rows.map((r) => r.map((c, i) => (i === 1 ? "" : c))) : rows);
    const htmlT: Table[] = htmlTables(html).map((t) => ({
      cols: [],
      rows: blankDate(t.rows.map((r) => trimRow(r.map(cell))), t.headers[0] === "reports.leagueSeasonColRound"),
    }));
    const excelT: Table[] = [];
    for (const sheet of excel) {
      for (let r = 0; r < sheet.rows.length; r++) {
        const first = sheet.rows[r]?.[0] ?? "";
        if (first !== "Rank" && first !== "Rd" && first !== "Bd") continue;
        const block = excelBlock(sheet, r);
        excelT.push({ cols: [], rows: blankDate(block.slice(1).map((row) => trimRow(row.map(cell))), first === "Rd") });
        r += block.length;
      }
    }
    if (htmlT.length === 0 && excelT.length === 0) return { html: null, excel: null };
    return { html: { tables: htmlT }, excel: { tables: excelT } };
  },
};

function projectionFor(type: ReportType, isTeam: boolean): Projection | null {
  switch (type) {
    case "league-top-scorers":
    case "league-team-season":
      return leagueTables;
    case "starting-rank":
      return singleTable("Rank");
    case "alphabetical":
      return singleTable("SNo", { SNo: "Rank" });
    case "pairings":
      return byTeam(singleTable("Bd", PAIRING_ALIAS, { round: true }), teamMatches(PAIRING_ALIAS))(isTeam);
    case "results":
      return byTeam(singleTable("Bd", RESULT_ALIAS, { round: true }), teamMatches(RESULT_ALIAS))(isTeam);
    case "standings":
    case "standings-2col":
      return singleTable("Rank", { Rk: "Rank" }, { round: true });
    case "crosstable":
      return singleTable("Rk");
    case "progress":
      return progress;
    case "statistics":
      return fieldReport(STAT_FIELDS, statisticsTables);
    case "norm-list":
      return normList;
    case "it1":
      return it1;
    case "it3":
      return fieldReport(IT3_FIELDS, it3Achievers);
    case "arbiter-report":
      return fieldReport(ARBITER_FIELDS);
    case "player-cards":
      return playerCards;
    case "rating-report":
      return ratingReport;
    default:
      return null;
  }
}

/**
 * Progress: per round the cell text and the running score (Σ in Excel). A
 * knockout's table (F-C3, last column "Place"): per bracket round the cell
 * text and the match outcome (± in Excel), then the bracket rank.
 */
const progress: Projection = {
  project({ html, excel }) {
    const sheet = excel[0];
    const t = htmlTables(html)[0];
    if (!t && !sheet) return { html: null, excel: null };
    const excelRows = sheet ? excelBlock(sheet, 4) : [];
    if (!t || excelRows.length === 0) {
      return { html: t ? { note: "table" } : { note: textOf(html).slice(-60) }, excel: sheet ? { note: "table" } : null };
    }
    // HTML: one cell per round holding "<text><cumulative>"; Excel: two
    // columns per round (text, Σ number). Then the total(s): points, or MP + GP.
    const knockout = (t.headers[t.headers.length - 1] ?? "").includes("progressColPlace");
    const rounds = knockout ? t.headers.length - 3 : t.headers.filter((h) => h.includes("progressColRound")).length;
    const totals = t.headers.length - 2 - rounds;
    const htmlData: string[][] = t.rows.map((r) => [...r.slice(0, 2 + rounds), ...r.slice(2 + rounds)]);
    const excelData = excelRows.slice(1).map((r) => {
      const cells: string[] = [];
      for (let i = 0; i < rounds; i++) {
        cells.push(`${r[2 + i * 2] ?? ""}${formatProgress(r[3 + i * 2] ?? "")}`);
      }
      const tail = Array.from({ length: totals }, (_, i) => formatProgress(r[2 + rounds * 2 + i] ?? ""));
      return [r[0], r[1], ...cells, ...tail];
    });
    const cols = ["rank", "name", ...Array.from({ length: rounds }, (_, i) => `R${i + 1}`), ...Array.from({ length: totals }, (_, i) => `total${i + 1}`)];
    return { html: { tables: [{ cols, rows: htmlData }] }, excel: { tables: [{ cols, rows: excelData }] } };
  },
};

function formatProgress(raw: string): string {
  if (raw === "") return "";
  const v = Number(raw);
  if (Number.isNaN(v)) return raw;
  const whole = Math.trunc(v);
  const frac = Math.abs(v - whole);
  if (frac === 0) return String(whole);
  if (Math.abs(frac - 0.5) < 1e-9) return `${whole === 0 ? "" : whole}½`;
  return String(v);
}

// ─── The matrix ─────────────────────────────────────────────────────────────

const EXCEL_TYPES = REPORT_TYPES.map((r) => r.key).filter((k) => EXCEL_REPORTS[k] !== null);
const ROUND_SPECIFIC = new Set<string>(REPORT_TYPES.filter((r) => r.roundSpecific).map((r) => r.key));
const TEAM = new Set<TournamentTypeName>(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]);

/**
 * The reports page does not offer the type for this tournament (the toolbar
 * and the bulk dialog hide it; availability matrix, both fixtures are
 * FIDE-rated): the page has no reference to compare with, and Excel refuses
 * it, single and bulk.
 */
function unavailable(type: TournamentTypeName, report: ReportType): boolean {
  return !expectedAvailable(report, type, true);
}

async function compare(
  fixture: () => Fixture,
  tType: TournamentTypeName,
  report: ReportType,
  search: Search,
  sink: OneSided = new Map(),
) {
  const html = await renderHtml(fixture(), search);
  const excel = await renderExcel(fixture(), search);
  const projection = projectionFor(report, TEAM.has(tType))!;
  const excelSheets = excel.sheets ?? [];
  oneSidedSink = sink;
  const { html: h, excel: e } = projection.project({ html, excel: excelSheets }, report);
  oneSidedSink = new Map();
  // Every one-sided column of this case must be a listed layout choice.
  for (const [r, labels] of sink) {
    expect([...labels].filter((l) => !(ONE_SIDED[r] ?? []).includes(l)), `unlisted one-sided columns of ${r}`).toEqual([]);
  }
  return {
    html: h,
    excel: excel.sheets ? e : { refused: excel.status, text: excel.text },
    status: excel.status,
  };
}

/**
 * A WAM whose players carry two or more group labels is a grouped single
 * stage (final review, finding 2): the page prints one table per WAM group,
 * Excel the stage's grouped sheet — compared by group below ("grouped stage:
 * …"), not cell by cell. The matrix compares the WAM without group labels,
 * one table on both surfaces.
 */
function ungroupedWam(f: Fixture, t: TournamentTypeName): Fixture {
  if (t === "WAM") for (const p of f.players) p.group = null;
  return f;
}

const FIXTURES: [string, (t: TournamentTypeName) => Fixture, readonly TournamentTypeName[]][] = [
  ["base", (t) => ungroupedWam(buildFixture(t), t), TOURNAMENT_TYPES],
  ["rich", (t) => ungroupedWam(buildRichFixture(t), t), ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"]],
];

for (const [label, make, types] of FIXTURES) {
  describe(`${label} fixture`, () => {
    describe.each(types)("%s", (tType) => {
      test.each(EXCEL_TYPES)("single ?type=%s (default round)", async (report) => {
        const out = await compare(() => make(tType), tType, report, { type: report });
        if (unavailable(tType, report)) {
          expect(out.excel).toEqual({ refused: 400, text: `apiError.reportUnavailable: ${report}` });
          return;
        }
        expect(out.excel).toEqual(out.html);
      });

      test.each(EXCEL_TYPES.filter((k) => ROUND_SPECIFIC.has(k)))("single ?type=%s&round=1", async (report) => {
        const out = await compare(() => make(tType), tType, report, { type: report, round: "1" });
        expect(out.excel).toEqual(out.html);
      });

      const bulkEntries = EXCEL_TYPES.flatMap((k) =>
        ROUND_SPECIFIC.has(k) ? [`${k}:2`, `${k}:9`, k] : [k],
      );
      test.each(bulkEntries)("bulk ?reports=%s", async (entry) => {
        const report = entry.split(":")[0] as ReportType;
        const out = await compare(() => make(tType), tType, report, { bulk: "true", reports: entry });
        if (ROUND_SPECIFIC.has(report) && !entry.includes(":")) {
          // Bulk print prints nothing for a round-specific entry without a
          // round (a page cannot answer an error); the API refuses it by name.
          expect(out.status).toBe(400);
          expect(out.excel).toEqual({ refused: 400, text: `tournamentApi.invalidRoundParameter: ${report}` });
          return;
        }
        if (!expectedAvailable(report, tType, true)) {
          expect(out.excel).toEqual({ refused: 400, text: `apiError.reportUnavailable: ${report}` });
          return;
        }
        expect(out.excel).toEqual(out.html);
      });
    });
  });
}

// ─── League reports: a division of a league season ──────────────────────────

describe("league division (an event of kind LEAGUE_SEASON): the league reports", () => {
  const league = (t: TournamentTypeName) => () => {
    const f = buildFixture(t);
    Object.assign(f.tournament, { event: { kind: "LEAGUE_SEASON" } });
    return f;
  };
  const cases = (["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const).flatMap((t) =>
    (["league-top-scorers", "league-team-season"] as const).flatMap((report) => [
      [t, report, { type: report }] as const,
      [t, report, { bulk: "true", reports: report }] as const,
    ]),
  );
  test.each(cases)("%s %s %j", async (tType, report, search) => {
    const out = await compare(league(tType), tType, report, search);
    expect(out.status).toBe(200);
    expect(out.html?.tables?.length).toBeGreaterThanOrEqual(2);
    expect(out.excel).toEqual(out.html);
  });

  test("standings: the division's zones on both surfaces (marker + legend on the page, a Zone column in Excel)", async () => {
    const zoned = () => {
      const f = league("RR_TEAM")();
      Object.assign(f.tournament, { promotionSlots: 1, relegationSlots: 1 });
      return f;
    };
    const html = await renderHtml(zoned(), { type: "standings" });
    const text = textOf(html);
    expect(text).toContain("league.zones.promotion");
    expect(text).toContain("league.zones.relegation");
    expect(text).toContain("league.zones.legend");
    const excel = await renderExcel(zoned(), { type: "standings" });
    const table = excelTable(excel.sheets![0], "Rank")!;
    expect(table.headers.at(-1)).toBe("Zone");
    const zones = table.rows.map((r) => r[table.headers.length - 1] ?? "");
    expect(zones[0]).toBe("league.zones.promotion");
    expect(zones.at(-1)).toBe("league.zones.relegation");
    expect(zones.slice(1, -1).every((z) => z === "")).toBe(true);
    // The page's rows in the same order carry the same marks.
    const htmlRows = htmlTables(html)[0].rows;
    expect(htmlRows[0][0]).toContain("league.zones.promotion");
    expect(htmlRows.at(-1)![0]).toContain("league.zones.relegation");
    // Without slots (or outside a league season): no zones, no column.
    const plain = await renderExcel(league("RR_TEAM")(), { type: "standings" });
    expect(excelTable(plain.sheets![0], "Rank")!.headers).not.toContain("Zone");
    expect(textOf(await renderHtml(league("RR_TEAM")(), { type: "standings" }))).not.toContain("league.zones");
  });

  test("an individual tournament of a league season does not offer them (Excel 400)", async () => {
    for (const report of ["league-top-scorers", "league-team-season"]) {
      const out = await compare(league("SWISS"), "SWISS", report as ReportType, { type: report });
      expect(out.excel).toEqual({ refused: 400, text: `apiError.reportUnavailable: ${report}` });
    }
  });
});

// ─── Harness self-checks: the projections must not hide a divergence ────────

describe("projection self-checks", () => {
  test("align compares every same-label column by position, not just the first", () => {
    const [h, e] = align(
      "self-check",
      { headers: ["Name", "Pts", "Name"], rows: [["Ann", "1", "Bob"]] },
      { headers: ["Name", "Pts", "Name"], rows: [["Ann", "1", "Eve"]] },
      {},
    );
    expect(e).not.toEqual(h);
  });

  test("teamMatches: a board table on one surface only is a divergence", () => {
    const html = parseHtml(
      '<div><h2>reports.roundLabel{"round":1}</h2><div><h3>Adler vs Baeren</h3><table><tr><th>Board</th><th>White</th></tr><tr><td>1</td><td>Ann</td></tr></table></div></div>',
    );
    const excel: SheetRows[] = [
      {
        name: "Pairings R1",
        rows: [["T"], [""], ["Round 1"], [""], ["Adler vs Baeren"]],
      },
    ];
    const { html: h, excel: e } = teamMatches(PAIRING_ALIAS).project({ html, excel }, "self-check");
    expect(h?.round).toBe(e?.round);
    expect(e).not.toEqual(h);
  });
});

// ─── Guards outside the matrix ──────────────────────────────────────────────

describe("guards", () => {
  test("a stray ?type= does not gate a bulk export (the HTML bulk print ignores it)", async () => {
    const excel = await renderExcel(buildFixture("KNOCKOUT"), {
      bulk: "true",
      reports: "starting-rank",
      type: "standings",
    });
    expect(excel.status).toBe(200);
    expect(excel.sheets?.map((s) => s.name)).toEqual(["Starting Rank"]);
  });

  // A bulk request never silently builds less than it asked for.
  test("a round-specific bulk entry without a round is refused by name (single mode defaults the round)", async () => {
    for (const reports of ["standings", "standings,starting-rank", "starting-rank,standings-2col", "pairings:1,results"]) {
      const excel = await renderExcel(buildFixture("SWISS"), { bulk: "true", reports });
      expect(excel.status, reports).toBe(400);
      expect(excel.sheets, reports).toBeNull();
      const missing = reports.split(",").find((e) => ROUND_SPECIFIC.has(e))!;
      expect(excel.text, reports).toBe(`tournamentApi.invalidRoundParameter: ${missing}`);
    }
    const single = await renderExcel(buildFixture("SWISS"), { type: "standings" });
    expect(single.status).toBe(200);
  });

  test("a bulk entry Excel cannot build is refused by name, alone or next to other sheets", async () => {
    for (const tType of ["KNOCKOUT", "KNOCKOUT_TEAM"] as const) {
      // F-B6: a knockout's score tables are built (ranked by the bracket).
      const ko = await renderExcel(buildFixture(tType), { bulk: "true", reports: "standings:1,standings-2col:2,crosstable" });
      expect(ko.status, tType).toBe(200);
      expect(ko.sheets?.length, tType).toBe(3);
      // F-C3: its progress table too (bracket round by bracket round).
      const progress = await renderExcel(buildFixture(tType), { bulk: "true", reports: "progress,starting-rank" });
      expect(progress.status, tType).toBe(200);
      expect(progress.sheets?.length, tType).toBe(2);
    }
    // Print-only and unknown types (the bulk dialog's Excel mode lists
    // neither): 400 naming them, with or without other entries.
    for (const [reports, named] of [
      ["name-cards,prize-list", "name-cards, prize-list"],
      ["nope", "nope"],
      ["game-protocols:1,prize-list:2", "game-protocols, prize-list"],
      ["starting-rank,name-cards", "name-cards"],
      ["statistics,nope,pairings:1,prize-list", "nope, prize-list"],
    ]) {
      const excel = await renderExcel(buildFixture("SWISS"), { bulk: "true", reports });
      expect(excel.status, reports).toBe(400);
      expect(excel.sheets, reports).toBeNull();
      expect(excel.text, reports).toBe(`apiError.invalidReportType: ${named}`);
    }
  });

  test("a bulk entry the page does not offer for the tournament is refused by name, not skipped", async () => {
    for (const tType of ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const) {
      for (const report of ["player-cards", "norm-list", "it1"]) {
        const excel = await renderExcel(buildFixture(tType), { bulk: "true", reports: `starting-rank,${report}` });
        expect(excel.status, `${tType} ${report}`).toBe(400);
        expect(excel.text, `${tType} ${report}`).toBe(`apiError.reportUnavailable: ${report}`);
      }
    }
    const notRated = () => {
      const f = buildFixture("SWISS");
      Object.assign(f.tournament, { ratedFide: false });
      return f;
    };
    for (const report of ["norm-list", "it1", "it3", "rating-report"]) {
      expect((await renderExcel(notRated(), { type: report })).text, report).toBe(`apiError.reportUnavailable: ${report}`);
      expect((await renderExcel(notRated(), { bulk: "true", reports: `statistics,${report}` })).status, report).toBe(400);
    }
    expect((await renderExcel(notRated(), { type: "player-cards" })).status).toBe(200);
  });

  test("?bulk=true without reports is the single report of ?type= (as the HTML page)", async () => {
    const withType = await renderExcel(buildFixture("SWISS"), { bulk: "true", type: "statistics" });
    expect(withType.status).toBe(200);
    // No type: the page falls back to the starting-rank list; the API asks
    // for a type like every other single request.
    const noType = await renderExcel(buildFixture("SWISS"), { bulk: "true" });
    expect(noType.status).toBe(400);
  });
});

// ─── HTML_WRONG: the page is not the reference here ─────────────────────────

describe("knockout (F-B6): the page and Excel rank the score table by the bracket", () => {
  // The harness's knockout standings rank the entrants in roster order
  // (1, 2, 3, 3, 5, …), its score table by points: the two orders differ.
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)("%s", async (tType) => {
    const fixture = buildFixture(tType);
    const team = tType === "KNOCKOUT_TEAM";
    const roster = (team ? fixture.teams : fixture.players).map((e) => e.name as string);
    const ranks = team ? [1, 2, 3, 3] : [1, 2, 3, 3, 5, 5, 5, 5];
    const bracketRank = Object.fromEntries(roster.map((name, i) => [name, ranks[i] ?? 9]));
    for (const report of ["standings", "standings-2col", "crosstable"] as const) {
      const out = await compare(() => buildFixture(tType), tType, report, { type: report });
      expect(out.status, report).toBe(200);
      expect(out.excel, report).toEqual(out.html);
      const html = await renderHtml(buildFixture(tType), { type: report });
      // Every table of the page (the two-column report splits its rows).
      const printed = htmlTables(html)
        .flatMap((table) => table.rows)
        .flatMap((row) => {
          const name = row.find((cell) => roster.includes(cell));
          return name ? [[name, Number(row[0])] as const] : [];
        });
      // Each entrant at its bracket rank, the rows in bracket order (one
      // rank's rows keep the score table's order).
      expect(Object.fromEntries(printed), report).toEqual(bracketRank);
      const printedRanks = printed.map(([, rank]) => rank);
      expect(printedRanks, report).toEqual([...printedRanks].sort((a, b) => a - b));
    }
  });
});

describe("start lists: the optional age-class and remark columns", () => {
  // Age classes U12 / U18 with the default cutoff (1 Jan 2026, the start
  // year); one public remark and one staff remark that must never print.
  const withExtras = (tType: TournamentTypeName) => () => {
    const f = buildFixture(tType);
    Object.assign(f.tournament, { ageGroups: "U18,U12" });
    f.players[0].publicRemark = "Arrives in round 2";
    f.players[0].staffRemark = "STAFF ONLY note";
    return f;
  };

  for (const tType of ["SWISS", "SWISS_TEAM"] as const) {
    for (const report of ["starting-rank", "alphabetical"] as const) {
      test(`${tType} ${report}: both surfaces show them, with the same cells (single and bulk)`, async () => {
        for (const search of [{ type: report }, { bulk: "true", reports: report }] as Search[]) {
          const out = await compare(withExtras(tType), tType, report, search);
          expect(out.excel).toEqual(out.html);
          const html = await renderHtml(withExtras(tType)(), search);
          const text = textOf(html);
          expect(text).toContain("Age class");
          expect(text).toContain("Remark");
          expect(text).toContain("Arrives in round 2");
          expect(text).toContain("U18"); // Anna Alpha, born 4 Mar 2010: U18, not U12
          expect(text).not.toContain("STAFF ONLY");
          const excel = await renderExcel(withExtras(tType)(), search);
          const cells = JSON.stringify(excel.sheets);
          expect(cells).toContain("Age class");
          expect(cells).toContain("Arrives in round 2");
          expect(cells).not.toContain("STAFF ONLY");
        }
      });
    }
  }

  test("without classes or remarks neither surface shows the columns", async () => {
    const html = textOf(await renderHtml(buildFixture("SWISS"), { type: "starting-rank" }));
    expect(html).not.toContain("Age class");
    expect(html).not.toContain("Remark");
    const excel = JSON.stringify((await renderExcel(buildFixture("SWISS"), { type: "starting-rank" })).sheets);
    expect(excel).not.toContain("Age class");
    expect(excel).not.toContain("Remark");
  });
});

describe("single-stage grouped round robin (A12, review finding 2): the stage workbook", () => {
  test.each(["ROUND_ROBIN", "RR_TEAM"] as const)(
    "%s: the whole-tournament tables are the stage's grouped sheet, without a combined ranking",
    async (tType) => {
      for (const report of ["standings", "standings-2col", "crosstable", "progress"]) {
        const excel = await renderExcel(buildFixture(tType, "groups-single"), { type: report });
        expect(excel.sheets?.map((sh) => sh.name), report).toEqual(["Hauptturnier"]);
        const text = JSON.stringify(excel.sheets);
        expect(text, report).toContain("Gruppe A");
        expect(text, report).toContain("Gruppe B");
      }
    },
  );
});

// Final review, finding 2: a plain WAM whose players carry two group labels
// (the fixture's A / B) is grouped like a single-stage grouped round robin:
// the page prints one table per WAM group, Excel the stage's grouped sheet.
describe("single-stage WAM with groups (final review, finding 2): the stage workbook", () => {
  test("the whole-tournament tables are the WAM stage's sheet, without a combined ranking", async () => {
    for (const report of ["standings", "standings-2col", "crosstable", "progress"]) {
      const excel = await renderExcel(buildFixture("WAM"), { type: report });
      expect(excel.sheets?.map((sh) => sh.name), report).toEqual(["Main"]);
    }
  });

  test("without group labels a WAM keeps its classic workbook", async () => {
    const fixture = buildFixture("WAM");
    for (const p of fixture.players) p.group = null;
    const excel = await renderExcel(fixture, { type: "standings" });
    expect(excel.sheets?.map((sh) => sh.name)).not.toEqual(["Main"]);
  });
});

/**
 * A grouped stage (open issues A12, review finding 8): the standings report
 * prints one table per group, Excel's stage workbook one block per group on
 * the stage's sheet — the same groups, in the same order, with the same
 * entrants. GROUPS_TO_KO in its group phase and a grouped single stage,
 * individual and team.
 */
describe("grouped stage: the page's group tables and Excel's group blocks agree", () => {
  const ENTRANTS = [
    "Alpha, Anna", "Beta, Bernd", "Gamma, Gerd", "Delta, Dora", "Epsilon, Emil", "Zeta, Zoe",
    "SK Nord", "SV Ost", "TSV Sued", "SC West",
  ];
  const LABELS = ["Gruppe A", "Gruppe B"];

  /** Group label → entrants named after it, until the next label (text in order). */
  function byGroup(cells: string[]): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    let current: string | null = null;
    for (const cell of cells) {
      const label = LABELS.find((l) => cell.endsWith(l));
      if (label) {
        current = label;
        out[label] ??= [];
        continue;
      }
      if (current && ENTRANTS.includes(cell) && !out[current].includes(cell)) out[current].push(cell);
    }
    for (const label of Object.keys(out)) out[label].sort();
    return out;
  }

  /** A plain WAM (final review, finding 2): its players' labels named like the stage groups. */
  const wamFixture = () => {
    const f = buildFixture("WAM");
    for (const p of f.players) p.group = p.group ? `Gruppe ${p.group}` : null;
    return f;
  };

  test.each([
    ["ROUND_ROBIN", "groups"],
    ["RR_TEAM", "groups"],
    ["ROUND_ROBIN", "groups-single"],
    ["RR_TEAM", "groups-single"],
    ["WAM", "single"],
  ] as const)("%s (%s)", async (tType, variant) => {
    const make = () => (tType === "WAM" ? wamFixture() : buildFixture(tType, variant));
    const html = await renderHtml(make(), { type: "standings" });
    const htmlCells = [...htmlCellTexts(html)];
    const excel = await renderExcel(make(), { type: "standings" });
    const sheetName = variant === "groups" ? "Gruppenphase" : variant === "single" ? "Main" : "Hauptturnier";
    const sheet = excel.sheets?.find((sh) => sh.name === sheetName);
    expect(sheet, "the grouped stage's sheet").toBeTruthy();
    const excelCells = sheet!.rows.flat().map((c) => String(c).trim());
    const page = byGroup(htmlCells);
    expect(Object.keys(page)).toEqual(LABELS);
    for (const label of LABELS) expect(page[label].length, label).toBeGreaterThan(1);
    expect(byGroup(excelCells)).toEqual(page);
  });

  /** Every heading and table cell text of the report region, in document order. */
  function* htmlCellTexts(node: HNode | string): Generator<string> {
    if (typeof node === "string") return;
    if (["h1", "h2", "h3", "td", "th", "caption"].includes(node.tag)) {
      yield textOf(node).trim();
      return;
    }
    for (const child of node.children) yield* htmlCellTexts(child);
  }
});

describe("HTML_WRONG (Excel deliberately differs; kept as is)", () => {

  test("pipeline: the page prints one unscoped table over all stages, Excel the stage workbook", async () => {
    for (const report of ["standings", "standings-2col", "crosstable", "progress"]) {
      const html = await renderHtml(buildFixture("SWISS", "pipeline"), { type: report });
      expect(htmlTables(html).length, report).toBeGreaterThan(0);
      const excel = await renderExcel(buildFixture("SWISS", "pipeline"), { type: report });
      expect(excel.sheets?.map((sh) => sh.name)).toEqual([
        "Vorrunde",
        "Zwischenrunde",
        "Finale",
        "reports.stageOverallSheet",
      ]);
    }
  });

  test("Chess960: bulk print drops the starting position, Excel keeps it in bulk", async () => {
    const chess960 = () => {
      const f = buildFixture("SWISS");
      Object.assign(f.tournament, { chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518 });
      return f;
    };
    const single = await renderHtml(chess960(), { type: "pairings", round: "2" });
    const bulk = await renderHtml(chess960(), { bulk: "true", reports: "pairings:2" });
    expect(textOf(single)).toContain("518");
    expect(textOf(bulk)).not.toContain("518");
    const excel = await renderExcel(chess960(), { bulk: "true", reports: "pairings:2" });
    expect(excel.sheets?.[0].rows[3]?.[0]).toContain("Chess960 starting position #518");
  });
});

// ─── One-sided columns: layout, not data ────────────────────────────────────

/**
 * Columns one surface shows and the other does not. Each is a layout choice
 * of that surface (the HTML's saved-layout defaults, Excel's computable Σ
 * columns, …), not a divergence of the data. A column missing here fails.
 */
const ONE_SIDED: Record<string, string[]> = {
  // HTML: the saved-layout default columns (Title and Fed are always blank in
  // the norm list) plus a games count, the achieved norms and a ✓/✗ status;
  // Excel has the per-norm ✓/✗ columns only.
  "norm-list": ["html:Fed", "html:Games", "html:Norm", "html:Status", "html:Title"],
  // The HTML's "-" separator column between White and Black in team pairings.
  pairings: ["html:vs"],
  // The HTML two-column standings is the compact table (no average rating, no
  // tiebreaks); Excel writes the full standings table for it.
  "standings-2col": ["excel:Avg Rtg", "excel:BH", "excel:SB"],
};

/** Every request of the matrix above, for one fixture × tournament type. */
function matrixSearches(): [ReportType, Search][] {
  return EXCEL_TYPES.flatMap((report): [ReportType, Search][] => [
    [report, { type: report }],
    ...(ROUND_SPECIFIC.has(report) ? [[report, { type: report, round: "1" }] as [ReportType, Search]] : []),
    ...(ROUND_SPECIFIC.has(report) ? [`${report}:2`, `${report}:9`, report] : [report]).map(
      (entry): [ReportType, Search] => [report, { bulk: "true", reports: entry }],
    ),
  ]);
}

// Self-contained: it runs the matrix requests itself rather than reading what
// the matrix tests collected, so it also holds under -t / .only. Each matrix
// case checks its own columns against the list; this checks that every listed
// column still occurs (no stale entry).
test("one-sided columns are the listed ones", async () => {
  const sink: OneSided = new Map();
  for (const [, make, types] of FIXTURES) {
    for (const tType of types) {
      for (const [report, search] of matrixSearches()) {
        await compare(() => make(tType), tType, report, search, sink);
      }
    }
  }
  const seen = Object.fromEntries([...sink.entries()].map(([k, v]) => [k, [...v].sort()]));
  expect(seen).toEqual(ONE_SIDED);
}, 60_000);
