import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * The public bracket page (/public/tournaments/[slug]/bracket).
 *
 * Phase 3 (docs/plans/arbiter-flexibility.md): "convert to knockout" mid-event
 * appends a KNOCKOUT(_TEAM) stage and keeps `tournament.type` (stage 0's system),
 * exactly like every Swiss → KO pipeline. The page decides on "has a knockout
 * stage", not on the type alone; a classic knockout keeps working as before and
 * a tournament without any bracket still 404s.
 */

const mockStageCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { stage: { count: (...a: unknown[]) => mockStageCount(...a) } },
}));

const mockLoadChromeData = vi.fn();
vi.mock("@/lib/public/chrome-data", () => ({
  loadChromeData: (...a: unknown[]) => mockLoadChromeData(...a),
}));

const mockLoadPublicBracket = vi.fn();
vi.mock("@/lib/knockout/load-public-bracket", () => ({
  loadPublicBracket: (...a: unknown[]) => mockLoadPublicBracket(...a),
}));

vi.mock("@/components/public/public-tournament-chrome", () => ({
  PublicTournamentChrome: () => null,
}));
vi.mock("@/components/public/public-bracket", () => ({ PublicBracket: () => null }));
vi.mock("@/components/public/page-refresher", () => ({ PageRefresher: () => null }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/metadata/tournament-meta", () => ({
  getTournamentMeta: vi.fn(),
  getPublicTournamentMeta: vi.fn(),
  tournamentContexts: vi.fn(),
}));

import PublicBracketPage from "../page";
import { PublicBracketSection } from "@/components/public/public-bracket-section";
import { findElement } from "@/test/server-page";

function chrome(type: string) {
  return {
    tournament: { id: "t1", type },
    basePath: "/public/tournaments/open",
    currentRound: 4,
    roundsPlayed: 3,
    event: null,
    editHref: undefined,
    playerCount: 8,
    hasBroadcastGames: false,
  };
}

const render = () => PublicBracketPage({ params: Promise.resolve({ slugOrId: "open" }) });

beforeEach(() => {
  vi.clearAllMocks();
  mockLoadPublicBracket.mockResolvedValue({ bracket: { winnerRounds: 0, sections: [] }, team: false });
});

describe("public bracket page", () => {
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("a classic %s draws its bracket", async (type) => {
    mockLoadChromeData.mockResolvedValue(chrome(type));
    expect(findElement(await render(), PublicBracketSection).props.tournamentId).toBe("t1");
  });

  test.each(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"])(
    "a %s converted to knockout (a knockout stage exists) draws the stage's bracket",
    async (type) => {
      mockLoadChromeData.mockResolvedValue(chrome(type));
      mockStageCount.mockResolvedValue(1);
      expect(findElement(await render(), PublicBracketSection).props.tournamentId).toBe("t1");
    },
  );

  test("a classic Swiss without a knockout stage is 404", async () => {
    mockLoadChromeData.mockResolvedValue(chrome("SWISS"));
    mockStageCount.mockResolvedValue(0);
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockLoadPublicBracket).not.toHaveBeenCalled();
  });
});
