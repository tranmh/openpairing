import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    arbiterAlias: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { db } from "@/lib/db";

beforeEach(() => {
  vi.mocked(db.arbiterAlias.findUnique).mockReset();
  vi.mocked(db.arbiterAlias.create).mockReset();
  vi.mocked(db.arbiterAlias.update).mockReset();
  vi.mocked(db.arbiterAlias.findFirst).mockReset();
  vi.mocked(db.arbiterAlias.findFirst).mockResolvedValue(null);
});

describe("upsertArbiterAlias", () => {
  test("returns null for null/empty/whitespace input", async () => {
    expect(await upsertArbiterAlias(null)).toBeNull();
    expect(await upsertArbiterAlias(undefined)).toBeNull();
    expect(await upsertArbiterAlias("")).toBeNull();
    expect(await upsertArbiterAlias("   ")).toBeNull();
    expect(db.arbiterAlias.findUnique).not.toHaveBeenCalled();
  });

  test("returns null when normalisation produces empty (no letter or digit)", async () => {
    expect(await upsertArbiterAlias("– / –")).toBeNull();
    expect(db.arbiterAlias.findUnique).not.toHaveBeenCalled();
  });

  test("creates a new alias row when none exists", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.arbiterAlias.create).mockResolvedValueOnce({
      id: "a1",
      normalizedName: "mueller-martin",
      rawNames: ["Müller, Martin"],
    } as never);

    const result = await upsertArbiterAlias("Müller, Martin");

    expect(db.arbiterAlias.findUnique).toHaveBeenCalledWith({
      where: { normalizedName: "mueller-martin" },
      select: { id: true, rawNames: true, userId: true },
    });
    expect(db.arbiterAlias.create).toHaveBeenCalledWith({
      data: { normalizedName: "mueller-martin", rawNames: ["Müller, Martin"] },
    });
    expect(result).not.toBeNull();
  });

  test("appends a new raw form to an existing alias", async () => {
    vi.mocked(db.arbiterAlias.findUnique)
      .mockResolvedValueOnce({
        id: "a1",
        rawNames: ["Müller, Martin"],
        userId: null,
      } as never)
      .mockResolvedValueOnce({ id: "a1" } as never);
    vi.mocked(db.arbiterAlias.update).mockResolvedValueOnce({
      id: "a1",
    } as never);

    await upsertArbiterAlias("MULLER, MARTIN");

    expect(db.arbiterAlias.update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { rawNames: { push: "MULLER, MARTIN" } },
    });
  });

  test("does not append when the raw form is already present", async () => {
    vi.mocked(db.arbiterAlias.findUnique)
      .mockResolvedValueOnce({
        id: "a1",
        rawNames: ["Müller, Martin"],
        userId: null,
      } as never)
      .mockResolvedValueOnce({ id: "a1" } as never);

    await upsertArbiterAlias("Müller, Martin");

    expect(db.arbiterAlias.update).not.toHaveBeenCalled();
  });

  test("trims whitespace before storing the raw form", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.arbiterAlias.create).mockResolvedValueOnce({
      id: "a1",
    } as never);

    await upsertArbiterAlias("   Müller, Martin   ");

    expect(db.arbiterAlias.create).toHaveBeenCalledWith({
      data: { normalizedName: "mueller-martin", rawNames: ["Müller, Martin"] },
    });
  });

  test("normalisation strips arbiter title prefix when keying", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.arbiterAlias.create).mockResolvedValueOnce({
      id: "a1",
    } as never);

    await upsertArbiterAlias("IA Smith, John");

    expect(db.arbiterAlias.create).toHaveBeenCalledWith({
      data: {
        normalizedName: "smith-john",
        rawNames: ["IA Smith, John"],
      },
    });
  });
});
