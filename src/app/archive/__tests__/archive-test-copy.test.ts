import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The public archive (`/archive`, `/archive/[year]`) lists completed
 * tournaments. A test copy (docs/plans/arbiter-flexibility.md, Phase 6) is a
 * rehearsal with random results — it must never appear there, neither in the
 * list nor as the earliest year of the year navigation.
 */

const mockFindMany = vi.fn();
const mockFindFirst = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
    },
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
  getLocale: vi.fn(async () => "en"),
}));
vi.mock("@/components/nav/navbar", () => ({ Navbar: () => null }));

import ArchivePage from "../page";
import ArchiveYearPage from "../[year]/page";

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockFindFirst.mockResolvedValue(null);
});

describe("public archive skips test copies and drafts", () => {
  it("/archive: the list and the earliest-year lookup", async () => {
    await ArchivePage();
    expect(mockFindMany.mock.calls[0][0].where).toMatchObject({ isTestCopy: false, visibility: "PUBLISHED" });
    expect(mockFindFirst.mock.calls[0][0].where).toMatchObject({ isTestCopy: false, visibility: "PUBLISHED" });
  });

  it("/archive/[year]: the list and the earliest-year lookup", async () => {
    const year = new Date().getFullYear() - 1;
    await ArchiveYearPage({ params: Promise.resolve({ year: String(year) }) });
    expect(mockFindMany.mock.calls[0][0].where).toMatchObject({ isTestCopy: false, visibility: "PUBLISHED" });
    expect(mockFindFirst.mock.calls[0][0].where).toMatchObject({ isTestCopy: false, visibility: "PUBLISHED" });
  });
});
