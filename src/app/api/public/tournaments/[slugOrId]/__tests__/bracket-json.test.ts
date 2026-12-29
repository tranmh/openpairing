import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/public/tournaments/[slugOrId]/bracket.json — the public JSON download
 * of the knockout bracket.
 *
 * Phase 3 (docs/plans/arbiter-flexibility.md): "convert to knockout" mid-event
 * appends a KNOCKOUT(_TEAM) stage and keeps `tournament.type` (stage 0's system),
 * exactly like every Swiss → KO pipeline. The download is served whenever a
 * knockout stage exists; a tournament without any bracket still answers 404.
 */

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => mockResolve(...a),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

const mockBracket = vi.fn();
vi.mock("@/lib/kiosk/snapshots", () => ({
  getKoBracketSnapshot: (...a: unknown[]) => mockBracket(...a),
}));

const mockStageCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { stage: { count: (...a: unknown[]) => mockStageCount(...a) } },
}));

import { GET } from "../bracket.json/route";

function tournament(type: string) {
  return { id: "t1", publicSlug: "open", name: "Open", type, status: "IN_PROGRESS" };
}

async function get() {
  return GET(new Request("http://localhost/api/public/tournaments/open/bracket.json") as never, {
    params: Promise.resolve({ slugOrId: "open" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockBracket.mockResolvedValue({ tournamentName: "Open", rounds: [] });
  mockStageCount.mockResolvedValue(0);
});

describe("bracket.json", () => {
  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("a classic %s downloads its bracket", async (type) => {
    mockResolve.mockResolvedValue(tournament(type));
    const res = await get();
    expect(res.status).toBe(200);
    expect(mockBracket).toHaveBeenCalledWith("t1");
  });

  it.each(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"])(
    "a %s converted to knockout (a knockout stage exists) downloads the stage's bracket",
    async (type) => {
      mockResolve.mockResolvedValue(tournament(type));
      mockStageCount.mockResolvedValue(1);
      const res = await get();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.data).toEqual({ tournamentName: "Open", rounds: [] });
      expect(mockBracket).toHaveBeenCalledWith("t1");
    },
  );

  it("a classic Swiss without a knockout stage is 404", async () => {
    mockResolve.mockResolvedValue(tournament("SWISS"));
    const res = await get();
    expect(res.status).toBe(404);
    expect(mockBracket).not.toHaveBeenCalled();
  });
});
