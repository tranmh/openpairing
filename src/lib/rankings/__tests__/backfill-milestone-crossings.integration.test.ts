import "dotenv/config";
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { backfillMilestoneCrossings } from "../backfill-milestone-crossings";
import { db } from "@/lib/db";

// Hits the local Postgres. Verifies the change-log reconstruction of first
// milestone crossings AND — the reason this suite exists — that a re-run
// CORRECTS a stale crossing recorded before older history arrived (the
// Portal64 legacy-import scenario: prod holds 2026-dated placeholder
// crossings whose true first crossing is a decade earlier). A plain
// ON CONFLICT DO NOTHING can never fix those.
//
// Isolation strategy on a shared full-scale dev DB:
//  - History months live in a RANDOM year in 2000–2012 (real history starts
//    2026; sibling suites use 1972–1999), keyed by a RUN-prefixed subjectKey.
//  - The backfill itself is global per type — assertions therefore only ever
//    inspect OUR subject rows, never global counts.

const haveDb = Boolean(process.env.DATABASE_URL);

const BACKFILL_TIMEOUT = 5 * 60 * 1000;

const RUN = `MB${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const subj = (s: string) => `${RUN}${s}`;

const YEAR = 2000 + Math.floor(Math.random() * 13);
const m1 = new Date(Date.UTC(YEAR, 2, 15, 12));
const m2 = new Date(Date.UTC(YEAR, 5, 15, 12));
const m3 = new Date(Date.UTC(YEAR, 9, 15, 12));

describe.runIf(haveDb)("backfillMilestoneCrossings", () => {
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);

  async function ours() {
    return db.milestoneCrossing.findMany({
      where: { type: "DWZ", subjectKey: { startsWith: RUN } },
      orderBy: [{ subjectKey: "asc" }, { threshold: "asc" }],
    });
  }

  beforeAll(async () => {
    // Clear debris from crashed runs of this suite.
    await db.ratingHistorySnapshot.deleteMany({
      where: { subjectKey: { startsWith: "MB" } },
    });
    await db.milestoneCrossing.deleteMany({
      where: { subjectKey: { startsWith: "MB" } },
    });

    // Change-log for subject A: first-ever snapshot 1450 at m1 (crosses 1200
    // and 1400, both censored — they coincide with the first observation),
    // then 1650 at m2 (crosses 1600, uncensored).
    await db.ratingHistorySnapshot.createMany({
      data: [
        { type: "DWZ", subjectKey: subj("A"), rating: 1450, observedAt: m1 },
        { type: "DWZ", subjectKey: subj("A"), rating: 1650, observedAt: m2 },
      ],
    });

    // The stale row: a placeholder crossing for A@1400 recorded much later
    // (and uncensored) — exactly what the ongoing capture wrote before the
    // legacy history existed. The backfill must correct it to m1/censored.
    await db.milestoneCrossing.create({
      data: {
        type: "DWZ",
        subjectKey: subj("A"),
        threshold: 1400,
        observedAt: m3,
        censored: false,
      },
    });
  });

  afterAll(async () => {
    await db.ratingHistorySnapshot.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
    await db.milestoneCrossing.deleteMany({
      where: { subjectKey: { startsWith: RUN } },
    });
  });

  test("reconstructs first crossings and corrects the stale placeholder", { timeout: BACKFILL_TIMEOUT }, async () => {
    const staleBefore = await ours();
    expect(staleBefore).toHaveLength(1);
    const staleId = staleBefore[0].id;

    await backfillMilestoneCrossings(log);

    const rows = await ours();
    const byThreshold = new Map(rows.map((r) => [r.threshold, r]));
    expect(rows).toHaveLength(3);

    // Fresh inserts from the change-log.
    expect(byThreshold.get(1200)!.observedAt).toEqual(m1);
    expect(byThreshold.get(1200)!.censored).toBe(true);
    expect(byThreshold.get(1600)!.observedAt).toEqual(m2);
    expect(byThreshold.get(1600)!.censored).toBe(false);

    // The stale placeholder is CORRECTED in place (same row, new truth).
    const corrected = byThreshold.get(1400)!;
    expect(corrected.id).toBe(staleId);
    expect(corrected.observedAt).toEqual(m1);
    expect(corrected.censored).toBe(true);
  });

  test("re-run changes nothing once the history is settled", { timeout: BACKFILL_TIMEOUT }, async () => {
    const before = await ours();
    await backfillMilestoneCrossings(log);
    expect(await ours()).toEqual(before);
  });
});
