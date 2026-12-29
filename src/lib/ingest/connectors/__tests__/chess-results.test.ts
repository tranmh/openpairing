import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/ingest/fetch-guarded", () => ({ fetchText: vi.fn() }));

import { fetchText } from "@/lib/ingest/fetch-guarded";
import { chessResultsConnector } from "../chess-results";

const mockFetchText = vi.mocked(fetchText);

beforeEach(() => vi.clearAllMocks());

describe("chess-results connector", () => {
  test("does NOT enumerate (no crawl)", () => {
    expect(chessResultsConnector.canEnumerate).toBe(false);
    expect(chessResultsConnector.list).toBeUndefined();
  });

  test("fetches a TRF from the provided URL and hashes it", async () => {
    mockFetchText.mockResolvedValue({ text: "012 T", contentType: "text/plain", lastModified: null });
    const raw = await chessResultsConnector.fetch({
      source: "CHESS_RESULTS",
      externalRef: "https://chess-results.com/export/t.trf",
    });
    expect(mockFetchText).toHaveBeenCalledWith(
      "https://chess-results.com/export/t.trf",
      expect.anything(),
    );
    expect(raw.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
