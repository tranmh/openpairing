/**
 * The shadow run (docs/plans/offline-single-binary.md, quality gate "Before
 * the first real event", Phase 5 G): the SAME real tournaments played on the
 * OFFLINE server (PGlite) and on the HOSTED server (PostgreSQL) of one
 * production build, then every answer compared between the two — standings
 * with every tiebreak, every round, the public JSON and kiosk snapshots, the
 * TRF, the DWZ XML, every Excel report (cell by cell: the sheets' XML) and
 * the backup JSON — modulo ids and clock times only. Any difference is a
 * PGlite-vs-PostgreSQL behaviour (collation, numeric rounding, ordering) the
 * binary would show at a real event.
 *
 * What is played (all seven tournament types):
 * - the Altbach day (e2e/fixtures/altbach-2026: a real event, SwissChess'
 *   records): the five Swiss tournaments and the WAM replayed exactly as
 *   recorded (forced), two Swiss fields again paired by the app (bbpPairings
 *   and JaVaFo, seeded results: pairings are deterministic, compared round by
 *   round), a round robin of a real field, the group winners' knockout in its
 *   three configurations, the derived team tournaments (Swiss, round robin,
 *   knockout) of e2e/tests/api/altbach-day/06;
 * - every real producer's file: the TRF files of SwissChess, Lichess, JaVaFo,
 *   echecs-trf (src/lib/trf/__tests__/fixtures/real) and SwissChess' .SWT
 *   files (src/lib/parsers/swt/__tests__/fixtures/real), imported on both.
 *
 * Run by `./e2e/run.sh --driver sync` (tagged @shadow: `-- --grep @shadow`
 * runs only this file). The offline owner signs in with the password of the
 * data directory's admin.yml (the one-time link belongs to sync.spec.ts).
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { request as playwrightRequest, test, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import type { TournamentDriver } from "../../drivers/tournament-driver";
import { createUserDirectly } from "../../helpers/db-admin";
import { uniqueEmail, uniqueId } from "../../helpers/unique-id";
import { postRound } from "../../helpers/blocks";
import {
  ALTBACH_SWISS_IDS,
  applyWithdrawals,
  createAltbachTournament,
  loadAltbach,
  replayRound,
  sweepProbes,
  type AltbachContext,
} from "../../helpers/altbach";
import type { AltbachTournamentId } from "../../fixtures/altbach-2026/types";
import {
  createDerivedTeamTournament,
  playRound,
  sideMap,
  teamRound,
  patchBoardResults,
  type TeamCtx,
  type TeamType,
} from "../api/altbach-day/06-helpers";
import { createWinnersKnockout, playOpenRounds, allRounds, type KoOptions } from "../api/altbach-day/07-helpers";

test.skip(process.env.E2E_DRIVER !== "sync", "only through ./e2e/run.sh --driver sync");
test.describe.configure({ mode: "serial" });

const HOSTED = process.env.E2E_SYNC_HOSTED_URL ?? "http://localhost:3610";
const OFFLINE = process.env.E2E_SYNC_OFFLINE_URL ?? "http://127.0.0.1:3611";
const ROOT = path.resolve(__dirname, "../../..");

interface Side {
  name: "offline" | "hosted";
  ctx: APIRequestContext;
  driver: ApiDriver;
}
let sides: [Side, Side];

/** The differences found, for the record (an annotation per comparison). */
const findings: { what: string; diff: string }[] = [];
/** What was compared, for the record: tournaments and answers. */
const tally = { tournaments: 0, answers: 0 };

test.beforeAll(async () => {
  const email = uniqueEmail("shadow");
  await createUserDirectly({ email, name: "Shadow Arbiter", password: "Shadow-e2e-1234", role: "ARBITER" });
  const hostedCtx = await playwrightRequest.newContext({ baseURL: HOSTED, extraHTTPHeaders: { Accept: "application/json" } });
  const hosted = new ApiDriver(hostedCtx, HOSTED);
  await hosted.login(email, "Shadow-e2e-1234");
  const dataDir = process.env.E2E_SYNC_OFFLINE_DATA_DIR;
  if (!dataDir) throw new Error("E2E_SYNC_OFFLINE_DATA_DIR not set (e2e/sync/run-sync.sh)");
  const yml = readFileSync(path.join(dataDir, "admin.yml"), "utf8");
  const owner = { email: /^email:\s*"?([^"\n]+)"?/m.exec(yml)?.[1]?.trim() ?? "", password: /^password:\s*"?([^"\n]+)"?/m.exec(yml)?.[1]?.trim() ?? "" };
  if (!owner.email || !owner.password) throw new Error("admin.yml of the offline server has no email / password");
  const offlineCtx = await playwrightRequest.newContext({ baseURL: OFFLINE, extraHTTPHeaders: { Accept: "application/json" } });
  const offline = new ApiDriver(offlineCtx, OFFLINE);
  await offline.login(owner.email, owner.password);
  // The owner's admin.yml password must be changed at its first password sign-in (mustChangePassword): changed here,
  // then signed in again with the new one (a fresh data directory per run; admin.yml wins again at the next start).
  const fresh = `Shadow-${uniqueId()}-Aa1!`;
  const changed = await offline.rawRequest("POST", "/api/account/change-password", { currentPassword: owner.password, newPassword: fresh });
  if (changed.status !== 200) throw new Error(`offline: password change ${changed.status} ${JSON.stringify(changed.body).slice(0, 200)}`);
  await offline.login(owner.email, fresh);
  for (const [name, d] of [["offline", offline], ["hosted", hosted]] as const) {
    const session = await d.rawRequest("GET", "/api/auth/session");
    if (!(session.body as { user?: unknown })?.user) throw new Error(`${name}: not signed in (${session.status} ${JSON.stringify(session.body).slice(0, 200)})`);
  }
  sides = [
    { name: "offline", ctx: offlineCtx, driver: offline },
    { name: "hosted", ctx: hostedCtx, driver: hosted },
  ];
});

test.afterAll(async () => {
  console.log(`shadow run: ${tally.tournaments} tournaments, ${tally.answers} answers compared between the two profiles`);
  if (findings.length) console.log(`shadow run: ${findings.length} difference(s)\n${findings.map((f) => `- ${f.what}: ${f.diff}`).join("\n")}`);
  for (const s of sides ?? []) await s.ctx.dispose();
});

// ─── Normalisation ────────────────────────────────────────────────────────

const ID = /^c[a-z0-9]{24}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
/** Keys whose values are clock times or per-server identities. */
const VOLATILE_KEY = /(^id$|Id$|^createdAt$|^updatedAt$|At$|^exportedAt$|^generatedAt$|^publicSlug$|^slug$|^etag$|^revision$|^token$|^version$|^createdBy$)/;
/** A UUID inside a text (the DWZ XML's file / tournament UUIDs are minted per server). */
const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/*
 * Findings 95–97 / 102: the tournament GET's player and team lists, the result ticker and the knockout bracket
 * snapshot were compared as sets (their order was not defined). The queries now have a defined order
 * (docs/plans/offline-single-binary.md, finding 102), so every list is compared in order, these three included.
 */

/** Labels for the ids of one tournament on one server: players / teams by name, rounds by number. */
async function idLabels(d: ApiDriver, tid: string): Promise<Map<string, string>> {
  const labels = new Map<string, string>([[tid, "<tournament>"]]);
  const players = await d.rawRequest("GET", `/api/tournaments/${tid}/players`);
  if (Array.isArray(players.body)) for (const p of players.body as { id: string; name: string }[]) labels.set(p.id, `P:${p.name}`);
  const teams = await d.rawRequest("GET", `/api/tournaments/${tid}/teams`);
  const teamList = Array.isArray(teams.body) ? teams.body : ((teams.body as { teams?: unknown[] })?.teams ?? []);
  for (const t of teamList as { id: string; name: string }[]) labels.set(t.id, `T:${t.name}`);
  return labels;
}

/** Ids → labels (an unknown id → "<id>"), clock times and per-server keys dropped. */
function normalize(value: unknown, labels: Map<string, string>, opts: { sortArrays?: boolean } = {}): unknown {
  if (typeof value === "string") {
    if (labels.has(value)) return labels.get(value);
    if (ID.test(value)) return "<id>";
    if (ISO_TIME.test(value)) return "<time>";
    let s = value;
    for (const [id, label] of labels) if (s.includes(id)) s = s.split(id).join(label);
    return s.replace(UUID_IN_TEXT, "<uuid>");
  }
  if (Array.isArray(value)) {
    const items = value.map((v) => normalize(v, labels, opts));
    // Arrays of rows a backup reads in id order: ids differ between servers, so the order does too (by design, not a profile difference).
    return opts.sortArrays ? items.map((v) => JSON.stringify(v)).sort().map((s) => JSON.parse(s) as unknown) : items;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    // Maps keyed by an id (scoresBefore: player id → score) keyed by the label instead.
    const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => [labels.get(k) ?? k, v] as const);
    for (const [k, v] of entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      if (VOLATILE_KEY.test(k)) {
        // A reference keeps its meaning through its label; a bare id or a time is dropped.
        if (typeof v === "string" && labels.has(v)) out[k] = labels.get(v);
        continue;
      }
      out[k] = normalize(v, labels, opts);
    }
    return out;
  }
  return value;
}

/** Text exports: the export date / time lines and ids out. */
function normalizeText(text: string, labels: Map<string, string>): string {
  let s = text;
  for (const [id, label] of labels) s = s.split(id).join(label);
  return s
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?\b/g, "<time>")
    .replace(/c[a-z0-9]{24}/g, "<id>")
    .replace(UUID_IN_TEXT, "<uuid>");
}

/** An .xlsx as its sheets' and shared strings' XML (the workbook's creation time out). */
async function xlsxContent(buf: Buffer, labels: Map<string, string>): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(buf);
  const out: Record<string, string> = {};
  for (const name of Object.keys(zip.files).sort()) {
    if (!/^xl\/(worksheets\/.*\.xml|sharedStrings\.xml)$/.test(name)) continue;
    out[name] = normalizeText(await zip.files[name].async("string"), labels);
  }
  return out;
}

interface Answer {
  status: number;
  body: unknown;
}

/** One probe's normalised answer on one side. */
async function probe(side: Side, p: { name: string; path: string; kind: string }, labels: Map<string, string>): Promise<Answer> {
  const res = await side.ctx.get(p.path, { headers: { cookie: side.driver.cookieHeader() } });
  const status = res.status();
  if (status !== 200) return { status, body: null };
  if (p.kind === "xlsx") return { status, body: await xlsxContent(await res.body(), labels) };
  if (p.kind === "html") return { status, body: null }; // pages carry build / nonce values: their status is compared, their data through the JSON probes
  if (p.kind === "text") {
    const text = await res.text();
    // A JSON answer probed as text (the DWZ export's JSON envelope): its UUIDs and times normalised the same way.
    return { status, body: normalizeText(text, labels) };
  }
  const json = (await res.json()) as unknown;
  return { status, body: normalize(json, labels, { sortArrays: /export\/backup|audit/.test(p.path) }) };
}

/** First line where two texts differ, for the record. */
function firstDiff(a: string, b: string): string {
  const la = a.split("\n");
  const lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i += 1) {
    if (la[i] !== lb[i]) return `line ${i + 1}: offline ${JSON.stringify(la[i]?.slice(0, 160))} vs hosted ${JSON.stringify(lb[i]?.slice(0, 160))}`;
  }
  return "";
}

type Probe = { name: string; path: string; kind: string };

/** Every probe of the tournament on both servers, compared; soft assertions, each difference recorded. */
async function compareTournament(label: string, ids: [string, string], probes: [Probe[], Probe[]]): Promise<number> {
  const labels = await Promise.all(sides.map((s, i) => idLabels(s.driver, ids[i])));
  let compared = 0;
  for (let i = 0; i < probes[0].length; i += 1) {
    const [po, ph] = [probes[0][i], probes[1][i]];
    if (po.name === "audit") continue; // the audit log holds who did it: the arbiter differs by design
    const [a, b] = [await probe(sides[0], po, labels[0]), await probe(sides[1], ph, labels[1])];
    const ja = JSON.stringify(a.body, null, 1);
    const jb = JSON.stringify(b.body, null, 1);
    if (a.status !== b.status || ja !== jb) {
      const diff = a.status !== b.status ? `status ${a.status} vs ${b.status}` : firstDiff(ja, jb);
      findings.push({ what: `${label} — ${po.name}`, diff });
      test.info().annotations.push({ type: "shadow-difference", description: `${label} — ${po.name}: ${diff}` });
    }
    expect.soft(a.status, `${label} — ${po.name}: status`).toBe(b.status);
    expect.soft(ja, `${label} — ${po.name}`).toBe(jb);
    compared += 1;
  }
  return compared;
}

/** The probe list of a tournament (sweepProbes: JSON, exports, Excel reports, public JSON, kiosk snapshots, pages). */
async function probesOf(d: ApiDriver, tid: string, publicSlug: string, type: "SWISS" | "WAM"): Promise<Probe[]> {
  const rounds = (await roundNumbersOf(d, tid)).map((roundNumber) => ({ roundNumber }));
  const ctx = {
    tournamentId: tid,
    publicSlug,
    eventId: null,
    fixture: { type, rounds: (Array.isArray(rounds) ? rounds : []).map((r) => ({ number: r.roundNumber, games: [], byes: [], absent: [] })) },
  } as unknown as AltbachContext;
  return sweepProbes(ctx).map((p) => ({ name: p.name, path: p.path, kind: p.kind }));
}

async function publish(d: ApiDriver, tid: string): Promise<string> {
  const slug = `shadow-${uniqueId()}`.toLowerCase();
  const res = await d.rawRequest("PUT", `/api/tournaments/${tid}`, { publicSlug: slug, isPublished: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return ((res.body as { publicSlug?: string }).publicSlug ?? slug) as string;
}

/** Plays `play` on both servers with the same name, then compares everything. */
async function shadow(label: string, play: (d: ApiDriver, name: string) => Promise<{ id: string; publicSlug?: string; type?: "SWISS" | "WAM" }>) {
  const name = `Shadow ${label} ${uniqueId()}`;
  const made: { id: string; publicSlug?: string; type?: "SWISS" | "WAM" }[] = [];
  for (const s of sides) made.push(await play(s.driver, name));
  const slugs: string[] = [];
  for (let i = 0; i < 2; i += 1) slugs.push(made[i].publicSlug || (await publish(sides[i].driver, made[i].id)));
  const probes = (await Promise.all(sides.map((s, i) => probesOf(s.driver, made[i].id, slugs[i], made[i].type ?? "SWISS")))) as [Probe[], Probe[]];
  expect(probes[0].map((p) => p.name)).toEqual(probes[1].map((p) => p.name));
  const n = await compareTournament(label, [made[0].id, made[1].id], probes);
  tally.tournaments += 1;
  tally.answers += n;
  test.info().annotations.push({ type: "shadow", description: `${label}: ${n} answers compared` });
}

// ─── Individual results without a recorded game: deterministic ────────────

interface Pairing {
  id: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
}

/** White wins when its starting rank is the better one; neighbours in the ranking draw. */
async function rankResults(d: ApiDriver, tid: string, pairings: readonly Pairing[]): Promise<{ pairingId: string; result: string }[]> {
  const players = (await d.rawRequest("GET", `/api/tournaments/${tid}/players`)).body as { id: string; startingRank: number }[];
  const rank = new Map(players.map((p) => [p.id, p.startingRank]));
  return pairings
    .filter((p) => p.blackPlayerId && p.result === "NOT_PLAYED")
    .map((p) => {
      const w = rank.get(p.whitePlayerId) ?? 0;
      const b = rank.get(p.blackPlayerId!) ?? 0;
      return { pairingId: p.id, result: Math.abs(w - b) === 1 ? "DRAW" : w < b ? "WHITE_WIN" : "BLACK_WIN" };
    });
}

async function enterResults(d: TournamentDriver, tid: string, n: number, results: { pairingId: string; result: string }[]) {
  if (results.length === 0) return;
  const res = await d.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, { results });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** The tournament's round numbers (the tournament GET's round list: every type). */
async function roundNumbersOf(d: ApiDriver, tid: string): Promise<number[]> {
  return (((await d.getTournament(tid)).roundsList ?? []) as { roundNumber: number }[]).map((r) => r.roundNumber);
}

// ─── The tests ────────────────────────────────────────────────────────────

test.describe("@shadow offline (PGlite) and hosted (PostgreSQL): the same tournaments, the same answers", () => {
  test.setTimeout(900_000);

  test("Altbach: the five Swiss tournaments and the WAM, every round as recorded", async () => {
    for (const id of [...ALTBACH_SWISS_IDS, "wam"] as AltbachTournamentId[]) {
      await test.step(id, async () => {
        await shadow(`altbach ${id} forced`, async (d, name) => {
          const fixture = loadAltbach(id);
          const ctx = await createAltbachTournament(d, fixture, { name });
          for (const r of fixture.rounds) {
            await replayRound(d, ctx, r.number, { mode: "forced" });
            if (fixture.type !== "WAM") await applyWithdrawals(d, ctx, r.number);
          }
          return { id: ctx.tournamentId, type: fixture.type === "WAM" ? "WAM" : "SWISS" };
        });
      });
    }
  });

  test("Altbach Swiss fields paired by the app: bbpPairings and JaVaFo, seeded results, the same pairings every round", async () => {
    const runs: [AltbachTournamentId, "BBP_PAIRINGS" | "JAVAFO"][] = [
      ["wjpt-u10", "BBP_PAIRINGS"],
      ["wjpt-u12", "JAVAFO"],
    ];
    for (const [id, engine] of runs) {
      await test.step(`${id} ${engine}`, async () => {
        await shadow(`altbach ${id} engine ${engine}`, async (d, name) => {
          const fixture = loadAltbach(id);
          // Unrated players sorted to the end, as e2e/tests/api/altbach-day/02-swiss-chaos.spec.ts plays this field.
          const ctx = await createAltbachTournament(d, fixture, { name, builder: (b) => b.withEngine(engine), fields: { unratedHandling: "SORT_TO_END" } });
          for (const r of fixture.rounds) await replayRound(d, ctx, r.number, { mode: "engine", seed: 2026 });
          return { id: ctx.tournamentId };
        });
      });
    }
  });

  test("ROUND_ROBIN: a real field (Altbach U08), the Berger schedule, results by rank", async () => {
    await shadow("round robin", async (d, name) => {
      const fixture = loadAltbach("wjpt-u08");
      const ctx = await createAltbachTournament(d, fixture, { name, builder: (b) => b.roundRobin().withRounds(fixture.players.length - 1 + (fixture.players.length % 2)) });
      const res = await postRound(d, ctx.tournamentId, { ack: ["PARTICIPANTS_NOT_SORTED"] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const rounds = (await d.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/rounds`)).body as { roundNumber: number }[];
      for (const r of rounds) {
        const round = await d.getRound(ctx.tournamentId, r.roundNumber);
        await enterResults(d, ctx.tournamentId, r.roundNumber, await rankResults(d, ctx.tournamentId, (round.pairings ?? []) as Pairing[]));
      }
      return { id: ctx.tournamentId };
    });
  });

  test("KNOCKOUT: the group winners — single elimination, double elimination with a single final, with a bracket reset", async () => {
    const configs: [string, KoOptions][] = [
      ["single", { bracketFormat: "SINGLE_ELIMINATION", thirdPlaceMatch: true }],
      ["double single-final", { bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "SINGLE_FINAL" }],
      ["double bracket-reset", { bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" }],
    ];
    for (const [label, opts] of configs) {
      await test.step(label, async () => {
        await shadow(`knockout ${label}`, async (d, name) => {
          const ctx = await createWinnersKnockout(d, { ...opts, label, fields: { name } });
          for (let i = 0; i < 12; i += 1) {
            const open = (await allRounds(d, ctx)).filter((r) => r.status === "PAIRED" || r.status === "IN_PROGRESS");
            if (open.length === 0) {
              const res = await postRound(d, ctx.tournamentId, { ack: ["PARTICIPANTS_NOT_SORTED"] });
              if (res.status !== 201) break; // the bracket is decided
              continue;
            }
            await playOpenRounds(d, ctx);
          }
          return { id: ctx.tournamentId };
        });
      });
    }
  });

  test("SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM: the Altbach club teams, results from the real games and the ratings", async () => {
    const plays: [TeamType, number][] = [
      ["SWISS_TEAM", 5],
      ["RR_TEAM", 7],
      ["KNOCKOUT_TEAM", 3],
    ];
    for (const [type, rounds] of plays) {
      await test.step(type, async () => {
        await shadow(`team ${type}`, async (d, name) => {
          const ctx = await createDerivedTeamTournament(d, type, { rounds, fields: { name } });
          for (let n = 1; n <= rounds; n += 1) {
            const existing = await roundNumbersOf(d, ctx.tid);
            if (!existing.includes(n)) {
              const res = await postRound(d, ctx.tid, { ack: ["PARTICIPANTS_NOT_SORTED"] });
              if (res.status !== 201) break; // a knockout decided early, or a schedule written in one go
            }
            if (type === "KNOCKOUT_TEAM") await playKnockoutTeamRound(d, ctx, n);
            else await playRound(d, ctx, n, 2026 + n);
          }
          return { id: ctx.tid };
        });
      });
    }
  });

  test("real producers' files: every TRF and .SWT fixture imported on both", async () => {
    const trfDirs = ["swisschess", "lichess", "javafo", "echecs-trf"].map((p) => path.join(ROOT, "src/lib/trf/__tests__/fixtures/real", p));
    const files: { file: string; route: string }[] = [];
    for (const dir of trfDirs) for (const f of readdirSync(dir).filter((x) => /\.trf$/i.test(x)).sort()) files.push({ file: path.join(dir, f), route: "/api/tournaments/trf-import" });
    const swtDir = path.join(ROOT, "src/lib/parsers/swt/__tests__/fixtures/real/swisschess");
    for (const f of readdirSync(swtDir).filter((x) => /\.swt$/i.test(x)).sort()) files.push({ file: path.join(swtDir, f), route: "/api/tournaments/swt-import" });
    let imported = 0;
    for (const { file, route } of files) {
      await test.step(path.basename(file), async () => {
        const answers: { status: number; body: unknown }[] = [];
        const made: { id: string; publicSlug: string }[] = [];
        for (const s of sides) {
          const res = await s.ctx.post(route, {
            headers: { cookie: s.driver.cookieHeader() },
            multipart: { file: { name: path.basename(file), mimeType: "application/octet-stream", buffer: readFileSync(file) } },
          });
          const body = (await res.json().catch(() => null)) as { id?: string; publicSlug?: string } | null;
          answers.push({ status: res.status(), body: normalize(body, new Map()) });
          if (res.status() === 201 && body?.id) made.push({ id: body.id, publicSlug: body.publicSlug ?? "" });
        }
        // A refused file is refused on both, with the same explanation.
        expect.soft(answers[0], `${path.basename(file)}: import answer`).toEqual(answers[1]);
        if (made.length !== 2) return;
        imported += 1;
        const slugs: string[] = [];
        for (let i = 0; i < 2; i += 1) slugs.push(made[i].publicSlug || (await publish(sides[i].driver, made[i].id)));
        const probes = (await Promise.all(sides.map((s, i) => probesOf(s.driver, made[i].id, slugs[i], "SWISS")))) as [Probe[], Probe[]];
        tally.answers += await compareTournament(`import ${path.basename(file)}`, [made[0].id, made[1].id], probes);
        tally.tournaments += 1;
      });
    }
    test.info().annotations.push({ type: "shadow", description: `${imported} of ${files.length} real files imported on both and compared` });
    console.log(`shadow run: ${imported} of ${files.length} real producer files imported on both and compared`);
    expect(imported).toBeGreaterThan(10);
  });
});

/** A knockout team round: the favourite team (better summed board ratings, then its name) wins every board — no level match to resolve. */
async function playKnockoutTeamRound(d: ApiDriver, ctx: TeamCtx, n: number) {
  const round = await teamRound(d, ctx, n);
  const side = await sideMap(d, ctx);
  const teams = await d.getTeams(ctx.tid);
  const nameOf = new Map(teams.map((t) => [t.id, t.name]));
  const results: { boardPairingId: string; result: string }[] = [];
  for (const m of round.teamPairings) {
    if (!m.awayTeamId) continue;
    const fav = [m.homeTeamId, m.awayTeamId].sort((a, b) => (nameOf.get(a) ?? a).localeCompare(nameOf.get(b) ?? b))[0];
    for (const b of m.boardPairings) {
      if (!b.blackPlayerId || b.result !== "NOT_PLAYED") continue;
      results.push({ boardPairingId: b.id, result: side.get(b.whitePlayerId) === fav ? "WHITE_WIN" : "BLACK_WIN" });
    }
  }
  if (results.length) {
    const res = await patchBoardResults(d, ctx, n, results);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
}
