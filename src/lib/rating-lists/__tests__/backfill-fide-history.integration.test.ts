import "dotenv/config";
import JSZip from "jszip";
import { describe, test, expect, afterEach } from "vitest";
import { backfillFideHistory } from "../backfill-fide-history";
import { db } from "@/lib/db";

// Hits the local Postgres (docker compose service `db`). Verifies the
// backfill's change-log semantics end-to-end through the real COPY + INSERT
// path: baseline month, changed-only vs the PRECEDING month, correctness when
// newer live snapshots already exist underneath, and idempotent reruns.
// Skipped without DATABASE_URL.

const haveDb = Boolean(process.env.DATABASE_URL);

// Unique-ish subject keys per run — the snapshot table is global.
const RUN = `BF${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const fide = (s: string) => `${RUN}${s}`;

async function craftZip(
  period: string,
  players: Array<{ fideId: string; rating: number }>,
): Promise<Buffer> {
  const rows = players
    .map(
      (p, i) =>
        `<player><fideid>${p.fideId}</fideid><name>Player ${i}</name><rating>${p.rating}</rating></player>`,
    )
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><playerslist period="${period}">${rows}</playerslist>`;
  const zip = new JSZip();
  zip.file("players_list_xml.xml", xml);
  return zip.generateAsync({ type: "nodebuffer" });
}

function zipServer(files: Record<string, Buffer>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const name = url.slice(url.lastIndexOf("/") + 1);
    const body = files[name];
    if (!body) return new Response("not found", { status: 404 });
    return new Response(new Uint8Array(body));
  }) as typeof fetch;
}

const snapshots = (subjectKey: string) =>
  db.ratingHistorySnapshot.findMany({
    where: { type: "FIDE_STANDARD", subjectKey },
    orderBy: { observedAt: "asc" },
  });

describe.runIf(haveDb)("backfillFideHistory — end-to-end change-log semantics", () => {
  afterEach(async () => {
    await db.ratingHistorySnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
  });

  test("baseline month + changed-only follow-up months against the PRECEDING month", async () => {
    const a = fide("A");
    const b = fide("B");
    const fetchFn = zipServer({
      "standard_jan20frl_xml.zip": await craftZip("2020-01", [
        { fideId: a, rating: 2000 },
        { fideId: b, rating: 1850 },
      ]),
      "standard_feb20frl_xml.zip": await craftZip("2020-02", [
        { fideId: a, rating: 2010 }, // changed
        { fideId: b, rating: 1850 }, // unchanged → no row
      ]),
      "standard_mar20frl_xml.zip": await craftZip("2020-03", [
        { fideId: a, rating: 2010 }, // unchanged → no row
        { fideId: b, rating: 1900 }, // changed
      ]),
    });

    const result = await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-03",
      delayMs: 0,
      log: () => {},
      fetchFn,
    });

    expect(result.monthsProcessed).toBe(3);
    expect(result.inserted).toBe(4); // 2 baseline + 1 (Feb) + 1 (Mar)

    expect((await snapshots(a)).map((r) => [r.validityPeriod, r.rating])).toEqual([
      ["2020-01", 2000],
      ["2020-02", 2010],
    ]);
    expect((await snapshots(b)).map((r) => [r.validityPeriod, r.rating])).toEqual([
      ["2020-01", 1850],
      ["2020-03", 1900],
    ]);
  });

  test("newer live snapshots never poison the compare, and stay untouched", async () => {
    const a = fide("C");
    // A live capture already wrote 2026-07 with the same rating the 2020
    // archives carry. captureRatingHistory's "global latest" compare would
    // classify the 2020 months as unchanged; the backfill must not.
    await db.ratingHistorySnapshot.create({
      data: {
        type: "FIDE_STANDARD",
        subjectKey: a,
        rating: 2000,
        validityPeriod: "2026-07",
        observedAt: new Date(Date.UTC(2026, 6, 1)),
      },
    });

    const fetchFn = zipServer({
      "standard_jan20frl_xml.zip": await craftZip("2020-01", [
        { fideId: a, rating: 2000 },
      ]),
      "standard_feb20frl_xml.zip": await craftZip("2020-02", [
        { fideId: a, rating: 1980 },
      ]),
    });

    await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-02",
      delayMs: 0,
      log: () => {},
      fetchFn,
    });

    expect((await snapshots(a)).map((r) => [r.validityPeriod, r.rating])).toEqual([
      ["2020-01", 2000],
      ["2020-02", 1980],
      ["2026-07", 2000], // live row untouched
    ]);
  });

  test("a rerun over the same range downloads nothing and inserts nothing", async () => {
    const a = fide("D");
    const files = {
      "standard_jan20frl_xml.zip": await craftZip("2020-01", [
        { fideId: a, rating: 2000 },
      ]),
    };

    const first = await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-01",
      delayMs: 0,
      log: () => {},
      fetchFn: zipServer(files),
    });
    expect(first).toMatchObject({ monthsProcessed: 1, inserted: 1 });

    // Second run: any download attempt hits the empty server and would throw.
    const second = await backfillFideHistory({
      types: ["FIDE_STANDARD"],
      from: "2020-01",
      to: "2020-01",
      delayMs: 0,
      log: () => {},
      fetchFn: zipServer({}),
    });
    expect(second).toEqual({ monthsProcessed: 0, monthsSkipped: 1, inserted: 0 });
    expect(await snapshots(a)).toHaveLength(1);
  });
});
