/**
 * Review R1, finding 3: after a D5.8 migration conflict the row left under
 * its old key that holds the exact raw name is that arbiter, and it is
 * checked BEFORE the row under the new key, so a new import never appends
 * the name to another user's row.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { arbiterAlias: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() } },
}));

import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { db } from "@/lib/db";

// The migration conflict: s1 (old key "gro", {Groß, Gro}) claimed by U1,
// l1 (key "gross", {Gross}) claimed by U2; the migration left both alone.
const S1 = { id: "s1", normalizedName: "gro", rawNames: ["Groß", "Gro"], userId: "U1" };
const L1 = { id: "l1", normalizedName: "gross", rawNames: ["Gross"], userId: "U2" };

beforeEach(() => {
  vi.mocked(db.arbiterAlias.findUnique).mockReset();
  vi.mocked(db.arbiterAlias.findFirst).mockReset();
  vi.mocked(db.arbiterAlias.create).mockReset();
  vi.mocked(db.arbiterAlias.update).mockReset();
  vi.mocked(db.arbiterAlias.findFirst).mockImplementation((async (args: { where: { normalizedName: string; rawNames: { has: string } } }) =>
    args.where.normalizedName === S1.normalizedName && S1.rawNames.includes(args.where.rawNames.has) ? { id: S1.id } : null) as never);
  vi.mocked(db.arbiterAlias.findUnique).mockImplementation((async (args: { where: { id?: string; normalizedName?: string } }) => {
    if (args.where.id === "s1" || args.where.normalizedName === "gro") return S1;
    if (args.where.id === "l1" || args.where.normalizedName === "gross") return L1;
    return null;
  }) as never);
});

describe("a new tournament with chief arbiter 'Groß' after the conflict", () => {
  it("goes to U1's old-key row s1; U2's row l1 is not touched", async () => {
    const row = await upsertArbiterAlias("Groß");
    expect(row).toEqual(S1);
    expect(db.arbiterAlias.update).not.toHaveBeenCalled();
    expect(db.arbiterAlias.create).not.toHaveBeenCalled();
    // The new-key row "gross" is never read for this name.
    expect(vi.mocked(db.arbiterAlias.findUnique).mock.calls.map((c) => c[0].where)).toEqual([{ id: "s1" }]);
  });

  it("'Gross' (old key = new key 'gross') stays with l1", async () => {
    const row = await upsertArbiterAlias("Gross");
    expect(row).toEqual(L1);
    expect(db.arbiterAlias.findFirst).not.toHaveBeenCalled();
    expect(db.arbiterAlias.update).not.toHaveBeenCalled();
  });

  it("'GROß' (another raw spelling, not in s1) is appended to the new-key row, as any new spelling", async () => {
    vi.mocked(db.arbiterAlias.update).mockResolvedValueOnce({ id: "l1" } as never);
    await upsertArbiterAlias("GROß");
    expect(db.arbiterAlias.update).toHaveBeenCalledWith({ where: { id: "l1" }, data: { rawNames: { push: "GROß" } } });
  });
});
