import { Writable } from "node:stream";
import JSZip from "jszip";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { backfillFideHistory } from "../backfill-fide-history";

// Wiring tests with pg + pg-copy-streams mocked and an injected fetch serving
// crafted in-memory zips (the XML format itself is covered against real
// producer fixtures by the fide-parser suite). Pins the properties the
// backfill's correctness rests on: skip-before-download, chronological
// processing, the "newest snapshot STRICTLY BEFORE the month" compare, and
// requested-month keying.

interface RecordedQuery {
  sql: string;
  params: unknown[] | undefined;
}

const queries: RecordedQuery[] = [];
const copyPayloads: string[] = [];
let selectOneImpl: (params: unknown[] | undefined) => number;

vi.mock("pg", () => ({
  Client: class {
    connect = vi.fn().mockResolvedValue(undefined);
    end = vi.fn().mockResolvedValue(undefined);
    query = vi.fn((sql: unknown, params?: unknown[]) => {
      // pg returns a submitted stream (our copy-stream mock) as-is.
      if (typeof sql !== "string") return sql;
      queries.push({ sql, params });
      if (/^\s*SELECT 1 FROM "RatingHistorySnapshot"/.test(sql)) {
        const hits = selectOneImpl(params);
        return Promise.resolve({ rowCount: hits, rows: hits ? [{ x: 1 }] : [] });
      }
      if (/INSERT INTO "RatingHistorySnapshot"/.test(sql)) {
        return Promise.resolve({ rowCount: 42, rows: [] });
      }
      return Promise.resolve({ rowCount: 0, rows: [] });
    });
  },
}));

vi.mock("pg-copy-streams", () => ({
  from: (text: string) => {
    let collected = "";
    const stream = new Writable({
      write(chunk, _enc, cb) {
        collected += chunk.toString();
        cb();
      },
      final(cb) {
        copyPayloads.push(collected);
        cb();
      },
    });
    (stream as Writable & { copyText: string }).copyText = text;
    return stream;
  },
}));

async function craftZip(
  period: string,
  players: Array<{ fideId: string | null; rating: number }>,
): Promise<Buffer> {
  const rows = players
    .map(
      (p, i) =>
        `<player>${p.fideId === null ? "" : `<fideid>${p.fideId}</fideid>`}` +
        `<name>Player ${i}</name><rating>${p.rating}</rating></player>`,
    )
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><playerslist period="${period}">${rows}</playerslist>`;
  const zip = new JSZip();
  zip.file("players_list_xml.xml", xml);
  return zip.generateAsync({ type: "nodebuffer" });
}

/** fetch stub serving crafted zips keyed by archive file name. */
function zipServer(files: Record<string, Buffer>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const name = url.slice(url.lastIndexOf("/") + 1);
    const body = files[name];
    if (!body) return new Response("not found", { status: 404 });
    return new Response(new Uint8Array(body));
  }) as unknown as typeof fetch;
}

const insertQueries = () =>
  queries.filter((q) => q.sql.includes('INSERT INTO "RatingHistorySnapshot"'));

beforeEach(() => {
  queries.length = 0;
  copyPayloads.length = 0;
  selectOneImpl = () => 0;
  vi.stubEnv("DATABASE_URL", "postgresql://test:test@localhost:5432/test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("backfillFideHistory — happy path", () => {
  it("processes months chronologically and keys rows by the requested month", async () => {
    const fetchFn = zipServer({
      "standard_jan20frl_xml.zip": await craftZip("2020-01", [
        { fideId: "1001", rating: 2000 },
        { fideId: "1002", rating: 1850 },
      ]),
      "standard_feb20frl_xml.zip": await craftZip("2020-02", [
        { fideId: "1001", rating: 2010 },
        { fideId: "1002", rating: 1850 },
      ]),
    });

    const result = await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-02",
      delayMs: 0,
      log: () => {},
      fetchFn,
    });

    expect(result).toEqual({ monthsProcessed: 2, monthsSkipped: 0, inserted: 84 });

    const inserts = insertQueries();
    expect(inserts).toHaveLength(2);
    // Chronological: $2 (observedAt) ascends; $3 is the requested month label.
    expect(inserts.map((q) => (q.params?.[1] as Date).toISOString())).toEqual([
      "2020-01-01T00:00:00.000Z",
      "2020-02-01T00:00:00.000Z",
    ]);
    expect(inserts.map((q) => q.params?.[2])).toEqual(["2020-01", "2020-02"]);
    expect(inserts.map((q) => q.params?.[0])).toEqual([
      "FIDE_STANDARD",
      "FIDE_STANDARD",
    ]);
  });

  it("COPYies fideId,rating pairs and drops entries without a fideId", async () => {
    const fetchFn = zipServer({
      "standard_jan20frl_xml.zip": await craftZip("2020-01", [
        { fideId: "1001", rating: 2000 },
        { fideId: null, rating: 1500 },
        { fideId: "1002", rating: 1850 },
      ]),
    });

    await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-01",
      delayMs: 0,
      log: () => {},
      fetchFn,
    });

    expect(copyPayloads).toHaveLength(1);
    expect(copyPayloads[0]).toBe("1001,2000\n1002,1850\n");
  });

  it("compares against the newest snapshot STRICTLY BEFORE the month, not the global latest", async () => {
    const fetchFn = zipServer({
      "standard_jan20frl_xml.zip": await craftZip("2020-01", [
        { fideId: "1001", rating: 2000 },
      ]),
    });

    await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-01",
      delayMs: 0,
      log: () => {},
      fetchFn,
    });

    const [insert] = insertQueries();
    // The one property that makes backfilling UNDER newer live snapshots
    // correct — captureRatingHistory's "latest" CTE has no such bound.
    expect(insert.sql).toMatch(/"observedAt"\s*<\s*\$2/);
    expect(insert.sql).toMatch(/ON CONFLICT \("type", "subjectKey", "observedAt"\) DO NOTHING/);
    expect(insert.sql).toMatch(/IS DISTINCT FROM/);
  });

  it("runs the month inside one transaction (BEGIN … COMMIT, temp table ON COMMIT DROP)", async () => {
    const fetchFn = zipServer({
      "standard_jan20frl_xml.zip": await craftZip("2020-01", [
        { fideId: "1001", rating: 2000 },
      ]),
    });

    await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-01",
      delayMs: 0,
      log: () => {},
      fetchFn,
    });

    const sqls = queries.map((q) => q.sql.replace(/\s+/g, " ").trim());
    const begin = sqls.findIndex((s) => s === "BEGIN");
    const create = sqls.findIndex((s) => s.includes("CREATE TEMPORARY TABLE"));
    const insert = sqls.findIndex((s) => s.includes('INSERT INTO "RatingHistorySnapshot"'));
    const commit = sqls.findIndex((s) => s === "COMMIT");
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(begin).toBeLessThan(create);
    expect(create).toBeLessThan(insert);
    expect(insert).toBeLessThan(commit);
    expect(sqls[create]).toContain("ON COMMIT DROP");
  });
});

describe("backfillFideHistory — skip & resume", () => {
  it("skips months that already have snapshots without downloading them", async () => {
    const fetchFn = zipServer({
      "standard_feb20frl_xml.zip": await craftZip("2020-02", [
        { fideId: "1001", rating: 2010 },
      ]),
    });
    // January already present (previous run or live capture), February not.
    selectOneImpl = (params) =>
      (params?.[1] as Date).toISOString().startsWith("2020-01") ? 1 : 0;

    const result = await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-02",
      delayMs: 0,
      log: () => {},
      fetchFn,
    });

    expect(result.monthsSkipped).toBe(1);
    expect(result.monthsProcessed).toBe(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(fetchFn).mock.calls[0][0])).toContain(
      "standard_feb20frl_xml.zip",
    );
  });
});

describe("backfillFideHistory — dry run", () => {
  it("touches neither the network nor the database", async () => {
    const fetchFn = zipServer({});
    const lines: string[] = [];

    const result = await backfillFideHistory({
      types: ["FIDE_STANDARD", "FIDE_RAPID"],
      from: "2020-01",
      to: "2020-03",
      dryRun: true,
      log: (l) => lines.push(l),
      fetchFn,
    });

    expect(result).toEqual({ monthsProcessed: 0, monthsSkipped: 0, inserted: 0 });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(queries).toHaveLength(0);
    expect(lines.join("\n")).toContain("3 month(s) 2020-01 → 2020-03");
  });
});

describe("backfillFideHistory — input validation", () => {
  const base = { log: () => {}, delayMs: 0 };

  it("rejects malformed months", async () => {
    await expect(backfillFideHistory({ ...base, from: "2020-1" })).rejects.toThrow(
      /invalid month/,
    );
    await expect(backfillFideHistory({ ...base, to: "jan20" })).rejects.toThrow(
      /invalid month/,
    );
  });

  it("rejects a range before the archive starts", async () => {
    await expect(
      backfillFideHistory({ ...base, from: "2012-07", to: "2012-09" }),
    ).rejects.toThrow(/predates the FIDE XML archive/);
  });

  it("rejects an inverted range", async () => {
    await expect(
      backfillFideHistory({ ...base, from: "2020-05", to: "2020-04" }),
    ).rejects.toThrow(/before --from/);
  });

  it("requires DATABASE_URL outside dry runs", async () => {
    vi.stubEnv("DATABASE_URL", "");
    await expect(
      backfillFideHistory({ ...base, from: "2020-01", to: "2020-01" }),
    ).rejects.toThrow(/DATABASE_URL is not set/);
  });
});

describe("backfillFideHistory — failure handling", () => {
  it("refuses an archive that parses to 0 players and rolls the month back", async () => {
    const fetchFn = zipServer({
      "standard_jan20frl_xml.zip": await craftZip("2020-01", []),
    });

    await expect(
      backfillFideHistory({
        types: ["FIDE_STANDARD"],
        from: "2020-01",
        to: "2020-01",
        delayMs: 0,
        log: () => {},
        fetchFn,
      }),
    ).rejects.toThrow(/0 players/);

    const sqls = queries.map((q) => q.sql.trim());
    expect(sqls).toContain("ROLLBACK");
    expect(insertQueries()).toHaveLength(0);
  });

  it("warns when the file's declared period differs from the requested month", async () => {
    const fetchFn = zipServer({
      // Archive requested for 2020-01 but the file claims 2019-12.
      "standard_jan20frl_xml.zip": await craftZip("2019-12", [
        { fideId: "1001", rating: 2000 },
      ]),
    });
    const lines: string[] = [];

    await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-01",
      delayMs: 0,
      log: (l) => lines.push(l),
      fetchFn,
    });

    expect(lines.join("\n")).toMatch(/WARNING.*declares period 2019-12/);
    // Still keyed by the requested month — the grid must stay deterministic.
    const [insert] = insertQueries();
    expect(insert.params?.[2]).toBe("2020-01");
  });
});
