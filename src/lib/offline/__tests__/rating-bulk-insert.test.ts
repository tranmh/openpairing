/**
 * The rating-list bulk load in the offline profile: `bulkInsertRatingEntries`
 * hands over to the PGlite path, which runs the same statements (COPY from a
 * blob) on a real PGlite with every migration applied — including the
 * skip-duplicates rule of the partial unique indexes and NULL / quoting.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BulkRatingEntry } from "@/lib/rating-lists/bulk-insert";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-offline-bulk-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
vi.stubEnv("DATABASE_URL", "");

const { bulkInsertRatingEntries } = await import("@/lib/rating-lists/bulk-insert");
const { getOfflinePGlite } = await import("../prisma-adapter");

afterAll(async () => {
  await (await getOfflinePGlite()).close();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function entry(listId: string, over: Partial<BulkRatingEntry>): BulkRatingEntry {
  return {
    ratingListId: listId,
    name: "Muster, Max",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: "GER",
    sex: "M",
    club: null,
    kFactor: null,
    pkz: null,
    dwzIndex: null,
    membershipActive: null,
    ...over,
  };
}

describe("bulkInsertRatingEntries in the offline profile", () => {
  it("loads through PGlite without DATABASE_URL, keeping NULLs, empty strings and quoted fields", async () => {
    const pg = await getOfflinePGlite();
    const list = await pg.query<{ id: string }>(
      `INSERT INTO "RatingList" ("id", "type") VALUES ('rl1', 'FIDE_STANDARD') RETURNING "id"`,
    );
    expect(list.rows[0].id).toBe("rl1");
    await bulkInsertRatingEntries([
      entry("rl1", { name: 'O"Brien, Pat', fideId: "1001", club: "SC \"Turm\", Nord", title: "" }),
      entry("rl1", { name: "Zweite, Eva", fideId: "1002", sex: null, membershipActive: true, kFactor: 20 }),
    ]);
    const { rows } = await pg.query<Record<string, unknown>>(
      `SELECT "name", "fideId", "club", "title", "sex", "membershipActive", "kFactor" FROM "RatingListEntry" ORDER BY "fideId"`,
    );
    expect(rows).toEqual([
      { name: 'O"Brien, Pat', fideId: "1001", club: 'SC "Turm", Nord', title: "", sex: "M", membershipActive: null, kFactor: null },
      { name: "Zweite, Eva", fideId: "1002", club: null, title: null, sex: null, membershipActive: true, kFactor: 20 },
    ]);
  }, 120_000);

  it("skips duplicates of the membership key like the hosted load (ON CONFLICT DO NOTHING)", async () => {
    const pg = await getOfflinePGlite();
    await bulkInsertRatingEntries([entry("rl1", { name: "Again", fideId: "1001" }), entry("rl1", { fideId: "1003" })]);
    const { rows } = await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM "RatingListEntry"`);
    expect(rows[0].n).toBe(3);
  }, 60_000);

  it("does nothing for an empty batch", async () => {
    await expect(bulkInsertRatingEntries([])).resolves.toBeUndefined();
  });
});
