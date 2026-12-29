import { describe, test, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/**
 * Which built-in views the kiosk setup offers.
 *
 * Phase 3 (docs/plans/arbiter-flexibility.md): "convert to knockout" mid-event
 * appends a KNOCKOUT(_TEAM) stage and keeps `tournament.type` (stage 0's system),
 * exactly like every Swiss → KO pipeline. The KO-bracket view is offered when a
 * knockout stage exists, not only for a knockout type; its snapshot
 * (`getKoBracketSnapshot`) draws the bracket stage's rounds only.
 */

const mockStageCount = vi.fn();
const mockEventFind = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    broadcastSource: { count: async () => 0 },
    stage: { count: (...a: unknown[]) => mockStageCount(...a) },
    event: { findUnique: (...a: unknown[]) => mockEventFind(...a) },
  },
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => mockResolve(...a),
}));

function KioskSetupFormStub(props: { supportedBuiltins: string[] }) {
  void props;
  return null;
}
vi.mock("@/components/kiosk/setup-form", () => ({ KioskSetupForm: KioskSetupFormStub }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/lib/metadata/tournament-meta", () => ({
  getTournamentMeta: vi.fn(),
  getPublicTournamentMeta: vi.fn(),
  tournamentContexts: vi.fn(),
}));

import KioskSetupPage from "../page";

function findForm(node: unknown): ReactElement<{ supportedBuiltins: string[] }> | null {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findForm(n);
      if (hit) return hit;
    }
    return null;
  }
  const el = node as ReactElement<{ children?: unknown; supportedBuiltins: string[] }>;
  if (el.type === KioskSetupFormStub) return el;
  return findForm(el.props?.children);
}

async function builtins(type: string, eventId: string | null = null): Promise<string[]> {
  mockResolve.mockResolvedValue({ id: "t1", name: "Open", publicSlug: "open", type, eventId });
  const out = await KioskSetupPage({ params: Promise.resolve({ slugOrId: "open" }) });
  return findForm(out)!.props.supportedBuiltins;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockStageCount.mockResolvedValue(0);
  mockEventFind.mockResolvedValue(null);
});

describe("kiosk setup: the KO-bracket view", () => {
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("a classic %s offers it", async (type) => {
    expect(await builtins(type)).toContain("ko-bracket");
  });

  test.each(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"])(
    "a %s converted to knockout (a knockout stage exists) offers it",
    async (type) => {
      mockStageCount.mockResolvedValue(1);
      expect(await builtins(type)).toContain("ko-bracket");
    },
  );

  test("a classic Swiss does not", async () => {
    expect(await builtins("SWISS")).not.toContain("ko-bracket");
  });
});

describe("kiosk setup: the match day view (team leagues, Phase 6 item 8)", () => {
  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("a %s division of a league season offers it", async (type) => {
    mockEventFind.mockResolvedValue({ kind: "LEAGUE_SEASON" });
    expect(await builtins(type, "e1")).toContain("matchday");
  });

  test("a team tournament of another event does not", async () => {
    mockEventFind.mockResolvedValue({ kind: "STANDARD" });
    expect(await builtins("RR_TEAM", "e1")).not.toContain("matchday");
  });

  test.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])(
    "a %s outside an event does not (no event read)",
    async (type) => {
      expect(await builtins(type)).not.toContain("matchday");
      expect(mockEventFind).not.toHaveBeenCalled();
    },
  );
});
