/**
 * Fetch finished chess league seasons from their publishers and write them as
 * the compact JSON fixtures of the real-season differential harness
 * (`src/lib/tiebreak/__tests__/league-real-seasons.test.ts`,
 * docs/plans/team-leagues.md, Phase 1).
 *
 *   npx tsx scripts/fetch-league-fixtures.ts [--cache <dir>] [--only <fixture-id>]
 *
 * Producers:
 *   - schachbundesliga.de: the schedule page `/ansetzungen/<year>/BL`, one
 *     result page per round (`/ergebnisse/<year>/BL/<round>/<match>` lists
 *     every match of the round with its boards) and the final table (the
 *     crosstable view `tabelle_json`, fetched through Drupal's views AJAX
 *     endpoint with the season as its argument).
 *   - nuLiga (svw-schach.liga.nu): the group page (final table) and one
 *     round page per round (`displayDetail=round`, every match with boards).
 *
 * Polite fetching: one request at a time, a pause between requests, a
 * generic User-Agent and nothing personal in the request. `--cache <dir>`
 * keeps the raw pages (outside the repo: they carry real player names) so a
 * re-run does not fetch again.
 *
 * Player names are pseudonymized per fixture in order of first appearance
 * ("Player 001", …); team and club names stay. The raw pages are never
 * committed. Each fixture records the published match score next to the
 * boards, so a board the parser misread fails the conversion (the sums are
 * checked) instead of slipping into the fixture.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ------------------------------------------------------------------ model

/** A board result from the home team's side: home:away. */
export type BoardResult = "1:0" | "0:1" | "½:½" | "+:-" | "-:+" | "-:-";

export interface FixtureBoard {
  board: number;
  /** Pseudonym of the home player; null = seat left empty. */
  home: string | null;
  away: string | null;
  result: BoardResult;
}

export interface FixtureMatch {
  home: string;
  /** null = the home team has no opponent this round (bye, "spielfrei"). */
  away: string | null;
  /** The published match score [home, away]; null = no result published. */
  score: [number, number] | null;
  boards: FixtureBoard[];
}

export interface FixtureRound {
  round: number;
  matches: FixtureMatch[];
}

export interface FixtureTableRow {
  rank: number;
  team: string;
  played: number;
  mp: number;
  bp: number;
}

export interface LeagueFixture {
  producer: "schachbundesliga" | "nuliga";
  id: string;
  title: string;
  sources: string[];
  fetched: string;
  boards: number;
  teams: { id: string; name: string }[];
  rounds: FixtureRound[];
  table: FixtureTableRow[];
}

// ---------------------------------------------------------------- sources

interface SblSource {
  producer: "schachbundesliga";
  id: string;
  title: string;
  /** The season's start year as the site names it (2024 = 2024/25). */
  year: number;
}

interface NuLigaSource {
  producer: "nuliga";
  id: string;
  title: string;
  championship: string;
  group: number;
}

type Source = SblSource | NuLigaSource;

const SOURCES: Source[] = [
  { producer: "schachbundesliga", id: "bl-2024-25", title: "Schachbundesliga 2024/25", year: 2024 },
  { producer: "schachbundesliga", id: "bl-2025-26", title: "Schachbundesliga 2025/26", year: 2025 },
  {
    producer: "nuliga",
    id: "svw-oberliga-2024-25",
    title: "Oberliga Württemberg 2024/25",
    championship: "WÜ 24/25",
    group: 721,
  },
  {
    producer: "nuliga",
    id: "svw-c-klasse-stuttgart-west-2024-25",
    title: "C-Klasse Stuttgart-West 2024/25",
    championship: "Stuttgart 24/25",
    group: 1228,
  },
  {
    producer: "nuliga",
    id: "svw-b-klasse-stuttgart-ost-2024-25",
    title: "B-Klasse Stuttgart-Ost 2024/25",
    championship: "Stuttgart 24/25",
    group: 1227,
  },
];

const FIXTURE_ROOT = join(process.cwd(), "src/lib/tiebreak/__tests__/fixtures/real");
const USER_AGENT = "Mozilla/5.0 (compatible; league-fixture-fetch)";
const PAUSE_MS = 1500;

// ------------------------------------------------------------------ fetch

let cacheDir: string | null = null;
let lastRequest = 0;

async function pause(): Promise<void> {
  const wait = lastRequest + PAUSE_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();
}

async function fetchText(url: string, init?: { method: "POST"; form: Record<string, string> }): Promise<string> {
  const key = createHash("sha1").update(url + JSON.stringify(init ?? null)).digest("hex");
  const cached = cacheDir ? join(cacheDir, `${key}.html`) : null;
  if (cached && existsSync(cached)) return readFileSync(cached, "utf8");
  await pause();
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: {
      "User-Agent": USER_AGENT,
      ...(init ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: init ? new URLSearchParams(init.form).toString() : undefined,
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const text = await res.text();
  if (cached) writeFileSync(cached, text);
  return text;
}

// ------------------------------------------------------------------- html

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'" };

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z0-9#]+);/gi, (m, n: string) => ENTITIES[n] ?? m);
}

function text(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function rows(html: string): string[] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
}

function cells(row: string): string[] {
  return [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
}

function num(s: string): number {
  const v = Number(s.replace(",", ".").replace("½", ".5").trim());
  if (!Number.isFinite(v)) throw new Error(`not a number: "${s}"`);
  return v;
}

/** "3½" / "3,5" / "3.5" / "½" → number. */
function points(s: string): number {
  const t = s.trim();
  if (t === "½") return 0.5;
  if (t.endsWith("½")) return Number(t.slice(0, -1)) + 0.5;
  return num(t);
}

// ---------------------------------------------------------- pseudonymizer

class Pseudonymizer {
  private readonly map = new Map<string, string>();
  name(key: string): string {
    let p = this.map.get(key);
    if (!p) {
      p = `Player ${String(this.map.size + 1).padStart(3, "0")}`;
      this.map.set(key, p);
    }
    return p;
  }
}

// ------------------------------------------------------------- team table

class Teams {
  private readonly byName = new Map<string, string>();
  readonly list: { id: string; name: string }[] = [];
  id(name: string): string {
    const n = name.trim();
    let id = this.byName.get(n);
    if (!id) {
      id = `T${String(this.list.length + 1).padStart(2, "0")}`;
      this.byName.set(n, id);
      this.list.push({ id, name: n });
    }
    return id;
  }
  known(name: string): string {
    const id = this.byName.get(name.trim());
    if (!id) throw new Error(`team not in the table: "${name}"`);
    return id;
  }
}

function boardScore(r: BoardResult): [number, number] {
  switch (r) {
    case "1:0":
    case "+:-":
      return [1, 0];
    case "0:1":
    case "-:+":
      return [0, 1];
    case "½:½":
      return [0.5, 0.5];
    case "-:-":
      return [0, 0];
  }
}

function checkSums(fixtureId: string, round: number, m: FixtureMatch): void {
  if (!m.score || m.boards.length === 0) return;
  const sum = m.boards.reduce<[number, number]>((acc, b) => {
    const [h, a] = boardScore(b.result);
    return [acc[0] + h, acc[1] + a];
  }, [0, 0]);
  if (sum[0] !== m.score[0] || sum[1] !== m.score[1]) {
    throw new Error(
      `${fixtureId} round ${round} ${m.home}-${m.away}: boards sum ${sum.join(":")} ≠ published ${m.score.join(":")}`,
    );
  }
}

// ---------------------------------------------------------- Schachbundesliga

const SBL = "https://schachbundesliga.de";

function sblResult(home: string, away: string): BoardResult {
  const pair = `${home.trim()}:${away.trim()}`;
  switch (pair) {
    case "1:0":
    case "0:1":
    case "½:½":
    case "+:-":
    case "-:+":
    case "-:-":
      return pair;
    default:
      throw new Error(`unknown Schachbundesliga board result "${pair}"`);
  }
}

async function fetchSbl(src: SblSource): Promise<LeagueFixture> {
  const scheduleUrl = `${SBL}/ansetzungen/${src.year}/BL`;
  const schedule = await fetchText(scheduleUrl);
  const tableUrl = `${SBL}/views/ajax?_wrapper_format=drupal_ajax`;
  const tableJson = await fetchText(tableUrl, {
    method: "POST",
    form: {
      view_name: "tabelle_json",
      view_display_id: "block_1",
      view_args: `${src.year}/BL`,
      view_path: "/node/780",
      pager_element: "0",
    },
  });

  // Final table: rank, team, crosstable cells, games, MP, BP.
  const teams = new Teams();
  const commands = JSON.parse(tableJson) as { command?: string; data?: string }[];
  const tableHtml = commands.find((c) => c.command === "insert" && (c.data?.length ?? 0) > 1000)?.data;
  if (!tableHtml) throw new Error(`${src.id}: no table in the views response`);
  const table: FixtureTableRow[] = [];
  for (const row of rows(tableHtml)) {
    const c = cells(row).map(text);
    if (c.length < 5 || !/^\d+$/.test(c[0])) continue;
    const id = teams.id(c[1]);
    const [played, mp, bp] = c.slice(-3);
    table.push({ rank: Number(c[0]), team: id, played: Number(played), mp: num(mp), bp: num(bp) });
  }

  // Schedule: per round its matches (for the round's result page and the scores).
  const content = schedule.slice(schedule.indexOf("block-enar-sub-content"));
  const scheduleRounds: { round: number; url: string; matches: { home: string; away: string; score: [number, number] | null }[] }[] = [];
  for (const part of content.split(/<caption>/).slice(1)) {
    const round = Number(/Runde:\s*(\d+)/.exec(part)?.[1]);
    const matches: { home: string; away: string; score: [number, number] | null }[] = [];
    let url = "";
    for (const row of rows(part)) {
      const c = cells(row);
      if (c.length < 7) continue;
      url ||= /href="([^"]+)"/.exec(c[1])?.[1] ?? "";
      const hs = text(c[4]);
      const as = text(c[5]);
      matches.push({
        home: teams.known(text(c[3])),
        away: teams.known(text(c[6])),
        score: hs === "" && as === "" ? null : [num(hs), num(as)],
      });
    }
    scheduleRounds.push({ round, url, matches });
  }

  const pseudo = new Pseudonymizer();
  const rounds: FixtureRound[] = [];
  const sources = [scheduleUrl, `${SBL}/node/780 (views tabelle_json, args ${src.year}/BL)`];
  for (const sr of scheduleRounds) {
    const page = await fetchText(`${SBL}${sr.url}`);
    sources.push(`${SBL}${sr.url}`);
    const all = page.slice(page.indexOf(`Alle Ergebnisse - Runde ${sr.round}<`));
    if (all.length === page.length) throw new Error(`${src.id}: no "Alle Ergebnisse" on ${sr.url}`);
    const blocks = all.split(/<div class="views-row"><div class="views-field views-field-nothing-5">/).slice(1);
    const matches: FixtureMatch[] = [];
    for (const block of blocks) {
      const [header, ...boardRows] = rows(block);
      const h = cells(header).map(text);
      const home = teams.known(h[2]);
      const away = teams.known(h[6]);
      const planned = sr.matches.find((m) => m.home === home && m.away === away);
      if (!planned) throw new Error(`${src.id} round ${sr.round}: ${h[2]} - ${h[6]} not in the schedule`);
      const boards: FixtureBoard[] = [];
      for (const br of boardRows) {
        const c = cells(br);
        if (c.length < 9) continue;
        const homeKey = /\/spieler\/(\d+)/.exec(c[2])?.[1] ?? text(c[2]);
        const awayKey = /\/spieler\/(\d+)/.exec(c[6])?.[1] ?? text(c[6]);
        boards.push({
          board: boards.length + 1,
          home: homeKey ? pseudo.name(homeKey) : null,
          away: awayKey ? pseudo.name(awayKey) : null,
          result: sblResult(text(c[3]), text(c[5])),
        });
      }
      const match: FixtureMatch = { home, away, score: planned.score, boards };
      checkSums(src.id, sr.round, match);
      matches.push(match);
    }
    if (matches.length !== sr.matches.length) {
      throw new Error(`${src.id} round ${sr.round}: ${matches.length} matches on the page, ${sr.matches.length} scheduled`);
    }
    rounds.push({ round: sr.round, matches });
  }

  return {
    producer: "schachbundesliga",
    id: src.id,
    title: src.title,
    sources,
    fetched: new Date().toISOString().slice(0, 10),
    boards: 8,
    teams: teams.list,
    rounds,
    table,
  };
}

// ------------------------------------------------------------------ nuLiga

const NULIGA = "https://svw-schach.liga.nu/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa";

function nuLigaResult(s: string): BoardResult {
  const t = s.replace(/\s/g, "");
  switch (t) {
    case "1:0":
    case "0:1":
    case "½:½":
    case "+:-":
    case "-:+":
    case "-:-":
      return t;
    default:
      throw new Error(`unknown nuLiga board result "${s}"`);
  }
}

const EMPTY_SEAT = /^Spieler\/in nicht anwesend$/;

async function fetchNuLiga(src: NuLigaSource): Promise<LeagueFixture> {
  const q = `championship=${encodeURIComponent(src.championship).replace(/%20/g, "+")}&group=${src.group}`;
  const groupUrl = `${NULIGA}/groupPage?${q}`;
  const groupPage = await fetchText(groupUrl);

  // Final table: Rang, Mannschaft, crosstable cells, Sp, MP, BP.
  const teams = new Teams();
  const tableStart = groupPage.indexOf("<table", groupPage.indexOf(">Tabelle<"));
  const tableHtml = groupPage.slice(tableStart, groupPage.indexOf("</table>", tableStart));
  const table: FixtureTableRow[] = [];
  for (const row of rows(tableHtml)) {
    const c = cells(row).map(text);
    // Leading cells: an optional up/down marker, the rank, the team.
    const rankAt = c.findIndex((x) => /^\d+$/.test(x));
    if (rankAt < 0 || c.length < rankAt + 5) continue;
    const id = teams.id(c[rankAt + 1]);
    const [played, mp, bp] = c.slice(-3);
    table.push({ rank: Number(c[rankAt]), team: id, played: Number(played), mp: num(mp), bp: num(bp) });
  }
  const roundCount = Math.max(
    ...[...groupPage.matchAll(/displayDetail=round[^"]*round=(\d+)/g)].map((m) => Number(m[1])),
  );

  const pseudo = new Pseudonymizer();
  const rounds: FixtureRound[] = [];
  const sources = [groupUrl];
  let boardsPerMatch = 0;
  for (let r = 1; r <= roundCount; r++) {
    const url = `${NULIGA}/groupPage?displayTyp=vorrunde&displayDetail=round&championship=${encodeURIComponent(src.championship).replace(/%20/g, "+")}&round=${r}&group=${src.group}`;
    sources.push(url);
    const page = await fetchText(url);
    const matches: FixtureMatch[] = [];
    // One table "result-set" for the round: per match a header row
    // "Brett | home | away | Brettpunkte", its board rows and a
    // "Gesamtergebnis" row; a bye is a header row with "spielfrei".
    const start = page.indexOf('<table class="result-set"');
    if (start < 0) throw new Error(`${src.id} round ${r}: no result table`);
    const resultSet = page.slice(start, page.indexOf("</table>", start));
    let current: FixtureMatch | null = null;
    const close = () => {
      if (!current) return;
      boardsPerMatch = Math.max(boardsPerMatch, current.boards.length);
      checkSums(src.id, r, current);
      matches.push(current);
      current = null;
    };
    for (const tr of rows(resultSet)) {
      const header = [...tr.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1]));
      if (header[0] === "Brett") {
        close();
        // "spielfrei" may stand on either side; the team without an opponent is the bye's home.
        const bye = /^spielfrei/;
        if (bye.test(header[1]) || bye.test(header[2])) {
          current = { home: teams.known(bye.test(header[1]) ? header[2] : header[1]), away: null, score: null, boards: [] };
        } else {
          current = { home: teams.known(header[1]), away: teams.known(header[2]), score: null, boards: [] };
        }
        continue;
      }
      if (!current) continue;
      const raw = cells(tr);
      const c = raw.map(text);
      if (c.some((x) => x === "Gesamtergebnis")) {
        const s = c.find((x) => /^[\d,½]+:[\d,½]+$/.test(x));
        if (s) {
          const [a, b] = s.split(":");
          current.score = [points(a), points(b)];
        }
        continue;
      }
      if (c.length < 4 || !/^\d+$/.test(c[0])) continue;
      const player = (i: number) => {
        if (c[i] === "" || EMPTY_SEAT.test(c[i])) return null;
        return pseudo.name(/[?&]person=(\d+)/.exec(decodeEntities(raw[i]))?.[1] ?? c[i]);
      };
      current.boards.push({ board: Number(c[0]), home: player(1), away: player(2), result: nuLigaResult(c[3]) });
    }
    close();
    rounds.push({ round: r, matches });
  }

  return {
    producer: "nuliga",
    id: src.id,
    title: src.title,
    sources,
    fetched: new Date().toISOString().slice(0, 10),
    boards: boardsPerMatch,
    teams: teams.list,
    rounds,
    table,
  };
}

// -------------------------------------------------------------------- main

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cacheAt = args.indexOf("--cache");
  if (cacheAt >= 0) {
    cacheDir = args[cacheAt + 1];
    mkdirSync(cacheDir, { recursive: true });
  }
  const onlyAt = args.indexOf("--only");
  const only = onlyAt >= 0 ? args[onlyAt + 1] : null;

  for (const src of SOURCES) {
    if (only && src.id !== only) continue;
    const fixture = src.producer === "schachbundesliga" ? await fetchSbl(src) : await fetchNuLiga(src);
    const dir = join(FIXTURE_ROOT, src.producer);
    mkdirSync(dir, { recursive: true });
    const out = join(dir, `${src.id}.json`);
    writeFileSync(out, formatFixture(fixture));
    console.log(`${out}: ${fixture.teams.length} teams, ${fixture.rounds.length} rounds`);
  }
}

/** JSON with one board / one table row per line: diffable, still compact. */
function formatFixture(f: LeagueFixture): string {
  const line = (v: unknown) => JSON.stringify(v);
  const out: string[] = ["{"];
  out.push(`  "producer": ${line(f.producer)},`);
  out.push(`  "id": ${line(f.id)},`);
  out.push(`  "title": ${line(f.title)},`);
  out.push(`  "fetched": ${line(f.fetched)},`);
  out.push(`  "sources": [\n${f.sources.map((s) => `    ${line(s)}`).join(",\n")}\n  ],`);
  out.push(`  "boards": ${f.boards},`);
  out.push(`  "teams": [\n${f.teams.map((t) => `    ${line(t)}`).join(",\n")}\n  ],`);
  out.push(`  "rounds": [`);
  out.push(
    f.rounds
      .map((r) => {
        const matches = r.matches
          .map((m) => {
            const head = `{ "home": ${line(m.home)}, "away": ${line(m.away)}, "score": ${line(m.score)}, "boards": [`;
            if (m.boards.length === 0) return `      ${head}] }`;
            const boards = m.boards.map((b) => `        ${line(b)}`).join(",\n");
            return `      ${head}\n${boards}\n      ] }`;
          })
          .join(",\n");
        return `    { "round": ${r.round}, "matches": [\n${matches}\n    ] }`;
      })
      .join(",\n"),
  );
  out.push(`  ],`);
  out.push(`  "table": [\n${f.table.map((t) => `    ${line(t)}`).join(",\n")}\n  ]`);
  out.push("}");
  return out.join("\n") + "\n";
}

if (process.argv[1]?.endsWith("fetch-league-fixtures.ts")) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
