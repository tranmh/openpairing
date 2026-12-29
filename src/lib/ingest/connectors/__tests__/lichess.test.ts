import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/ingest/fetch-guarded", () => ({ fetchText: vi.fn() }));

import { fetchText } from "@/lib/ingest/fetch-guarded";
import { lichessConnector, lichessSwissTrfUrl } from "../lichess";

const mockFetchText = vi.mocked(fetchText);

beforeEach(() => vi.clearAllMocks());

describe("lichessSwissTrfUrl", () => {
  test("builds the .trf export URL and encodes the id", () => {
    expect(lichessSwissTrfUrl("abc123")).toBe("https://lichess.org/swiss/abc123.trf");
  });
});

describe("lichess connector — fetch", () => {
  test("fetches the swiss TRF and hashes it", async () => {
    mockFetchText.mockResolvedValue({ text: "012 T", contentType: "text/plain", lastModified: "d" });
    const raw = await lichessConnector.fetch({ source: "LICHESS", externalRef: "abc123" });
    expect(mockFetchText).toHaveBeenCalledWith(
      "https://lichess.org/swiss/abc123.trf",
      expect.anything(),
    );
    expect(raw.bytes).toBe("012 T");
    expect(raw.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(raw.sourceRevision).toBe("d");
  });
});

describe("lichess connector — list (enumeration)", () => {
  test("parses ndjson into refs with fetch URLs", async () => {
    const ndjson = [
      JSON.stringify({ id: "s1", name: "Jan Swiss", startsAt: "2026-01-15T10:00:00Z" }),
      "",
      JSON.stringify({ id: "s2", name: "Feb Swiss", startsAt: "2026-02-15T10:00:00Z" }),
      "{ malformed",
    ].join("\n");
    mockFetchText.mockResolvedValue({ text: ndjson, contentType: "application/x-ndjson", lastModified: null });

    const { refs } = await lichessConnector.list!({ seed: "myteam" });
    expect(mockFetchText).toHaveBeenCalledWith(
      "https://lichess.org/api/team/myteam/swiss?max=100",
      expect.anything(),
    );
    expect(refs.map((r) => r.externalRef)).toEqual(["s1", "s2"]); // malformed line skipped
    expect(refs[0]).toMatchObject({
      source: "LICHESS",
      fetchUrl: "https://lichess.org/swiss/s1.trf",
      title: "Jan Swiss",
    });
  });

  test("applies the date-range filter", async () => {
    const ndjson = [
      JSON.stringify({ id: "old", startsAt: "2025-06-01T00:00:00Z" }),
      JSON.stringify({ id: "new", startsAt: "2026-03-01T00:00:00Z" }),
    ].join("\n");
    mockFetchText.mockResolvedValue({ text: ndjson, contentType: "application/x-ndjson", lastModified: null });

    const { refs } = await lichessConnector.list!({
      seed: "myteam",
      since: new Date("2026-01-01T00:00:00Z"),
    });
    expect(refs.map((r) => r.externalRef)).toEqual(["new"]);
  });

  test("throws without a team seed", async () => {
    await expect(lichessConnector.list!({})).rejects.toThrow(/team id/);
  });
});
