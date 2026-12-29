/**
 * Finding 79: a rating-list download over a real HTTP connection, cut at
 * every point the network can cut it, end to end:
 *
 *   server: the production stream (`ratingListStream`, gzip NDJSON with a
 *           checkpoint after every batch) over `node:http`, served from an
 *           in-memory entry table, behind a fault injector that does to the
 *           connection what a venue network does (reset after the headers,
 *           after N bytes, inside a gzip member, just before the footer;
 *           stall; corrupt bytes; "a download is still running" for a
 *           resume that arrives before the server noticed the cut);
 *   laptop: the production client (`SyncClient` + real `fetch`) and importer
 *           (`importRemoteRatingList`) on a real PGlite database with every
 *           migration (the offline profile), the player search of the app
 *           (`searchRatingEntries`).
 *
 * For every cut: no uncaughtException / unhandledRejection anywhere in the
 * process (server and laptop share it), the download resumes from the last
 * verified entry and completes with the footer's hash verified, nothing is
 * inserted twice, the search sees the old copy until the swap and the new one
 * after it, no staging rows remain, and the server released its download
 * slot for every request.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-rating-faults-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const { SyncClient } = await import("../sync-client");
const { importRemoteRatingList, readListRecords, RatingListImportError } = await import("../binary-rating-lists");
const { ratingListStream } = await import("../rating-list-serve");
const { searchRatingEntries } = await import("@/lib/rating-lists/search-query");
import type { RemoteListInfo, WireEntryRow } from "../rating-list-transfer";

const BATCH = 100;
const N = 1_037; // ten full batches and a short one

type Fault =
  | { kind: "ok" }
  | { kind: "afterHeaders" }
  | { kind: "afterBytes"; bytes: number }
  | { kind: "beforeFooter" }
  | { kind: "stall"; bytes: number }
  | { kind: "corrupt" }
  | { kind: "busy" }
  | { kind: "serverError" };

function entries(listId: string, generation: string): WireEntryRow[] {
  return Array.from({ length: N }, (_, i) => ({
    id: `${listId}-${String(i).padStart(5, "0")}`,
    name: `${generation} Spieler${i}, Jörg`,
    title: null,
    rating: 1000 + i,
    fideId: null,
    nationalId: `${generation}${String(i).padStart(5, "0")}`,
    birthDate: null,
    federation: "GER",
    sex: null,
    club: i % 3 ? "SK Ä" : null,
    kFactor: null,
    pkz: null,
    dwzIndex: null,
    membershipActive: null,
  }));
}

/** The online side: one list, its entries, a fault plan per request. */
class FaultServer {
  server: Server;
  port = 0;
  plan: Fault[] = [];
  requests: { after: string | null; fault: Fault["kind"] }[] = [];
  openStreams = 0;
  rows: WireEntryRow[] = [];
  info!: RemoteListInfo;
  generation = "";
  private readonly sockets = new Set<import("node:net").Socket>();

  constructor() {
    this.server = createServer((req, res) => void this.handle(req.url ?? "", res));
    this.server.on("connection", (s) => {
      this.sockets.add(s);
      s.on("close", () => this.sockets.delete(s));
    });
  }

  load(listId: string, generation: string, importedAt: string) {
    this.rows = entries(listId, generation);
    // One DWZ list of one period, imported again online: each import a new list id (what the server does).
    this.info = { id: listId, type: "DWZ", validityPeriod: "2026-12", importedAt, entryCount: N, contentHash: generation, approxBytes: N * 200 };
    this.generation = generation;
  }

  listen(): Promise<void> {
    return new Promise((r) =>
      this.server.listen(0, "127.0.0.1", () => {
        this.port = (this.server.address() as { port: number }).port;
        r();
      }),
    );
  }

  close(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    return new Promise((r) => this.server.close(() => r()));
  }

  private client() {
    const rows = this.rows;
    return {
      ratingListEntry: {
        findMany: async (args: { where: { id?: { gt: string } }; take: number }) => {
          const gt = args.where.id?.gt;
          return rows.filter((r) => !gt || r.id > gt).slice(0, args.take);
        },
      },
    } as never;
  }

  private async handle(url: string, res: ServerResponse) {
    const u = new URL(url, "http://x");
    const after = u.searchParams.get("after");
    const fault = this.plan.shift() ?? { kind: "ok" };
    this.requests.push({ after, fault: fault.kind });
    if (fault.kind === "busy") {
      res.writeHead(429, { "content-type": "application/json" }).end(JSON.stringify({ error: "running", code: "DOWNLOAD_RUNNING" }));
      return;
    }
    if (fault.kind === "serverError") {
      res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: "down" }));
      return;
    }
    this.openStreams++;
    const stream = ratingListStream(this.client(), this.info, after, () => this.openStreams--, BATCH);
    const reader = stream.getReader();
    // As Next does with a route's body stream: a client that goes away (the laptop's idle timeout of
    // 400 ms fires on a slow, healthy stream under load) cancels the stream. Without it the loop
    // below waited for a "drain" that never comes and the stream stayed open (the Phase 5 gate
    // fixes: `openStreams` 1 in every full-folder run with the default worker count).
    res.once("close", () => {
      if (!res.writableFinished) void reader.cancel().catch(() => undefined);
      res.emit("drain");
    });
    res.writeHead(200, { "content-type": "application/x-ndjson", "content-encoding": "gzip" });
    const reset = async () => {
      await reader.cancel().catch(() => undefined);
      res.socket?.resetAndDestroy();
    };
    if (fault.kind === "afterHeaders") {
      res.flushHeaders();
      setTimeout(() => void reset(), 20);
      return;
    }
    if (fault.kind === "beforeFooter" || fault.kind === "corrupt") {
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      const all = Buffer.concat(chunks);
      if (fault.kind === "beforeFooter") {
        res.write(all.subarray(0, all.length - 12));
        setTimeout(() => res.socket?.resetAndDestroy(), 20);
      } else {
        all[Math.floor(all.length / 2)] ^= 0xff;
        res.end(all);
      }
      return;
    }
    let sent = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((fault.kind === "afterBytes" || fault.kind === "stall") && sent + value.byteLength >= fault.bytes) {
        res.write(value.subarray(0, fault.bytes - sent));
        if (fault.kind === "afterBytes") setTimeout(() => void reset(), 20);
        else setTimeout(() => void reader.cancel().catch(() => undefined), 10); // the server gives up its side; the socket stays open, silent
        return;
      }
      sent += value.byteLength;
      if (!res.write(value)) await new Promise((r) => res.once("drain", r));
    }
    res.end();
  }
}

const srv = new FaultServer();
const uncaught: unknown[] = [];
const onUncaught = (e: unknown) => uncaught.push(e);
const waits: number[] = [];

function syncClient() {
  return new SyncClient({ baseUrl: `http://127.0.0.1:${srv.port}`, token: "opk_test_token_0000",
    info: { installationId: "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d", appVersion: "test", os: "linux-x64" },
    streamIdleTimeoutMs: 400,
  });
}

function deps() {
  return { client: db, sync: syncClient(), freeBytes: async () => 10e9, yieldBetweenBatches: async () => undefined, sleep: async (ms: number) => void waits.push(ms) };
}

/** Does the app's player search find `q` (a name prefix of one generation)? */
const finds = async (q: string) => (await searchRatingEntries({ q, club: "", type: "DWZ", limit: 5, offset: 0 })).entries.length > 0;

beforeAll(async () => {
  process.on("uncaughtException", onUncaught);
  process.on("unhandledRejection", onUncaught);
  await srv.listen();
  // The copy already here: generation A.
  srv.load("listA", "A", "2026-11-01T00:00:00.000Z");
  await importRemoteRatingList(deps(), srv.info);
}, 180_000);

afterAll(async () => {
  process.off("uncaughtException", onUncaught);
  process.off("unhandledRejection", onUncaught);
  await srv.close();
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

beforeEach(() => {
  srv.requests = [];
  waits.length = 0;
});

/** Every list here: id, entry count, and whether the search may use it. */
async function lists() {
  return db.ratingList.findMany({ select: { id: true, playerCount: true }, orderBy: { importedAt: "asc" } });
}

/** The generation (name prefix) of the copy here. */
let current = "A";

/** Exactly one list here, complete and searchable, of `generation`; no staging rows anywhere. */
async function expectOnlyCopy(generation: string) {
  const all = await lists();
  expect(all).toHaveLength(1);
  expect(all[0].playerCount).toBe(N);
  expect(await db.ratingListEntry.count()).toBe(N);
  expect(await db.ratingListEntry.count({ where: { name: { startsWith: `${generation} ` } } })).toBe(N);
  current = generation;
}

const cuts: { name: string; plan: Fault[] }[] = [
  { name: "reset right after the headers", plan: [{ kind: "afterHeaders" }] },
  { name: "reset after 1500 bytes (inside the first batch's gzip member)", plan: [{ kind: "afterBytes", bytes: 1500 }] },
  { name: "reset after 9000 bytes (several batches in)", plan: [{ kind: "afterBytes", bytes: 9000 }] },
  { name: "reset just before the footer", plan: [{ kind: "beforeFooter" }] },
  { name: "stall: bytes stop, the connection stays open", plan: [{ kind: "stall", bytes: 5000 }] },
  { name: "cut, then the resume finds the old stream still running (429), then a 503", plan: [{ kind: "afterBytes", bytes: 6000 }, { kind: "busy" }, { kind: "serverError" }] },
];

describe("a rating-list download cut by the network (finding 79)", () => {
  let generation = 0;
  for (const cut of cuts) {
    it(`${cut.name}: resumes, verifies, swaps; the old copy is searchable until then; nothing uncaught`, async () => {
      const previous = { ...(await lists())[0], generation: current };
      const gen = `G${++generation}`;
      srv.load(`list${gen}`, gen, `2026-12-${String(generation).padStart(2, "0")}T00:00:00.000Z`);
      srv.plan = [...cut.plan];

      // At every progress report while the download runs: the search finds the previous copy, not the new one.
      const during: Promise<[boolean, boolean]>[] = [];
      const localId = await importRemoteRatingList(
        { ...deps(), onProgress: () => void during.push(Promise.all([finds(`${previous.generation} Spieler7`), finds(`${gen} Spieler7`)])) },
        srv.info,
      );
      const seen = await Promise.all(during);
      expect(seen.length).toBeGreaterThan(1);
      // The last report comes after the final batch, before the swap.
      expect(seen.every(([old, fresh]) => old && !fresh)).toBe(true);

      expect(srv.requests.length).toBeGreaterThan(1); // it was really cut and resumed
      // Each resume continues after an entry the laptop verified: `after` never goes back.
      const afters = srv.requests.map((r) => r.after ?? "");
      expect([...afters].sort()).toEqual(afters);
      await expectOnlyCopy(gen);
      expect(localId).not.toBe(previous.id);
      expect(await finds(`${gen} Spieler1036`)).toBe(true);
      expect(await finds(`${previous.generation} Spieler7`)).toBe(false);
      const ids = await db.ratingListEntry.findMany({ select: { nationalId: true } });
      expect(new Set(ids.map((r) => r.nationalId)).size).toBe(N); // nothing inserted twice
      expect((await readListRecords(db))[`list${gen}`]).toMatchObject({ localId, staging: null, resume: null, entryCount: N });
      // Every stream the server opened is closed; a stream the laptop gave up is cancelled on the
      // socket's close event, which may come just after the laptop finished (bounded wait).
      await expect.poll(() => srv.openStreams, { timeout: 5_000 }).toBe(0);
      expect(uncaught).toEqual([]);
    }, 60_000);
  }

  it("cut on every try: stops as INTERRUPTED with how far it got; the old copy stays the only one searchable; Resume continues there", async () => {
    const previous = { generation: current };
    srv.load("listR", "R", "2026-12-20T00:00:00.000Z");
    // First try: three batches arrive, then every try is cut right after the headers.
    srv.plan = [{ kind: "afterBytes", bytes: 9000 }, ...Array.from({ length: 10 }, () => ({ kind: "afterHeaders" }) as Fault)];
    const err = await importRemoteRatingList(deps(), srv.info).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RatingListImportError);
    const { code, params } = err as InstanceType<typeof RatingListImportError>;
    expect(code).toBe("INTERRUPTED");
    expect(params.total).toBe(N);
    const received = Number(params.received);
    expect(received).toBeGreaterThan(0);
    expect(received % BATCH).toBe(0); // only whole verified batches
    expect(waits.length).toBeGreaterThan(0);
    expect(Math.max(...waits)).toBeLessThanOrEqual(8000);

    // The staging copy is kept but invisible; the search sees the previous copy only.
    const rec = (await readListRecords(db)).listR;
    expect(rec).toMatchObject({ localId: null, resume: { received } });
    expect(await db.ratingListEntry.count({ where: { ratingListId: rec.staging! } })).toBe(received);
    expect(await finds(`${previous.generation} Spieler7`)).toBe(true);
    expect(await finds("R Spieler7")).toBe(false);

    // Resume: continues after the last verified entry (no entry requested twice).
    srv.plan = [];
    srv.requests = [];
    const localId = await importRemoteRatingList(deps(), srv.info, { resume: true });
    expect(srv.requests[0].after).toBe(`listR-${String(received - 1).padStart(5, "0")}`);
    expect(localId).toBe(rec.staging);
    await expectOnlyCopy("R");
    expect(uncaught).toEqual([]);
  }, 120_000);

  it("a staging copy of another import online is not resumed: Resume starts over", async () => {
    srv.load("listS", "S", "2026-12-21T00:00:00.000Z");
    srv.plan = [{ kind: "afterBytes", bytes: 4000 }, ...Array.from({ length: 10 }, () => ({ kind: "afterHeaders" }) as Fault)];
    await expect(importRemoteRatingList(deps(), srv.info)).rejects.toMatchObject({ code: "INTERRUPTED" });
    // The list was imported again online meanwhile.
    srv.load("listS", "S", "2026-12-22T00:00:00.000Z");
    srv.plan = [];
    srv.requests = [];
    await importRemoteRatingList(deps(), srv.info, { resume: true });
    expect(srv.requests[0].after).toBeNull();
    await expectOnlyCopy("S");
    expect(uncaught).toEqual([]);
  }, 120_000);

  it("corrupted bytes on the wire: the download either resumes to a verified copy or stops clean; never a half list, nothing uncaught", async () => {
    const before = current;
    srv.load("listC", "C", "2026-12-22T12:00:00.000Z");
    srv.plan = [{ kind: "corrupt" }];
    const outcome = await importRemoteRatingList(deps(), srv.info).then(
      () => "complete",
      (e: { code?: string }) => e.code,
    );
    if (outcome === "complete") await expectOnlyCopy("C");
    else {
      expect(outcome).toBe("VERIFY_FAILED");
      await expectOnlyCopy(before);
      expect((await readListRecords(db)).listC ?? null).toBeNull();
    }
    process.stderr.write(`[p3c] corrupted gzip bytes → ${outcome}\n`);
    expect(uncaught).toEqual([]);
  }, 60_000);

  it("a hash that does not match: VERIFY_FAILED at once, the staging rows go, the old copy stays", async () => {
    srv.load("listV", "V", "2026-12-23T00:00:00.000Z");
    const honest = srv.rows;
    // The server's checkpoint covers other bytes than it sends: a line changes after hashing.
    const client = { sync: syncClient() };
    const original = client.sync.ratingListStream.bind(client.sync);
    client.sync.ratingListStream = async (id, after) => {
      const res = await original(id, after);
      const text = new TextDecoder().decode(await new Response(res.body).arrayBuffer());
      const tampered = text.replace("V Spieler5, Jörg", "V Spieler5, Jorg");
      return new Response(tampered, { status: 200 });
    };
    await expect(importRemoteRatingList({ ...deps(), sync: client.sync }, srv.info)).rejects.toMatchObject({ code: "VERIFY_FAILED" });
    srv.rows = honest;
    await expectOnlyCopy(current);
    expect((await readListRecords(db)).listV ?? null).toBeNull();
    expect(uncaught).toEqual([]);
  }, 60_000);

  it("the server's stream: a query that fails errors the stream (the client resumes), a cancel mid-batch ends it; onEnd once each; nothing uncaught", async () => {
    srv.load("listQ", "Q", "2026-12-24T00:00:00.000Z");
    const rows = srv.rows;
    let calls = 0;
    const failing = {
      ratingListEntry: {
        findMany: async (args: { where: { id?: { gt: string } }; take: number }) => {
          if (++calls === 3) throw new Error("connection to the database lost");
          const gt = args.where.id?.gt;
          return rows.filter((r) => !gt || r.id > gt).slice(0, args.take);
        },
      },
    } as never;
    let ended = 0;
    const reader = ratingListStream(failing, srv.info, null, () => ended++, BATCH).getReader();
    const read = async () => {
      for (;;) if ((await reader.read()).done) return "done";
    };
    await expect(read()).rejects.toThrow("connection to the database lost");
    expect(ended).toBe(1);

    let ended2 = 0;
    const r2 = ratingListStream(srv["client"](), srv.info, null, () => ended2++, BATCH).getReader();
    await r2.read();
    await r2.cancel();
    await r2.cancel();
    expect(ended2).toBe(1);
    await new Promise((r) => setTimeout(r, 50));
    expect(uncaught).toEqual([]);
  });
});
