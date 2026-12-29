import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { loadStagePipelineSummary } from "@/lib/stages/manage-surface";
import { PairingsView } from "@/components/pairing/pairings-view";
import { TeamPairingsView } from "@/components/pairing/team-pairings-view";
import { KnockoutView } from "@/components/pairing/knockout-view";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import { READ_ONLY_ACCESS, dashboardAccess, findElements, rendered, runPage } from "@/test/server-page";
import PairingsPage from "../page";

/**
 * The pairings page's access wiring: `readOnly` (fail-closed) and
 * `canReopenRound` (config tier, fail-closed — stricter than !readOnly) from
 * getTournamentAccess, threaded into every pairing view: individual, team,
 * and both knockout branches (the team bracket's nested team result entry
 * included).
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));
vi.mock("@/lib/stages/manage-surface", () => ({ loadStagePipelineSummary: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const tournament = (type: string) => ({
  id: "t1",
  name: "Open",
  type,
  status: "IN_PROGRESS",
  publicSlug: null,
  rounds: 7,
  chess960: false,
  isTestCopy: false,
  roundsList: [],
  players: [],
  roundSchedules: [],
  _count: { players: 0, teams: 0 },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament("SWISS") as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
  vi.mocked(loadStagePipelineSummary).mockResolvedValue({
    multiStage: false,
    stages: [],
    activeStageId: null,
    transitionReady: null,
    entrantNames: [],
  } as never);
});

type ViewProps = { readOnly: boolean; canReopenRound: boolean };

/** Every pairing view the page renders for `type`, nested ones included. */
async function views(type: string) {
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament(type) as never);
  const page = rendered(await runPage(() => PairingsPage({ params })));
  return [PairingsView, TeamPairingsView, KnockoutView].flatMap((view) =>
    findElements<ViewProps>(page, view).map((el) => el.props),
  );
}

describe("/tournaments/[id]/pairings page — access wiring", () => {
  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => PairingsPage({ params }))).toEqual({ notFound: true });
  });

  it("renders a view for every tournament type, the team bracket with its nested team view", async () => {
    for (const type of TOURNAMENT_TYPES) {
      expect((await views(type)).length, type).toBe(type === "KNOCKOUT_TEAM" ? 2 : 1);
    }
  });

  it.each(TOURNAMENT_TYPES)("%s: readOnly and canReopenRound are threaded into every view", async (type) => {
    // The owner: editable, may reopen.
    for (const props of await views(type)) {
      expect(props).toMatchObject({ readOnly: false, canReopenRound: true });
    }
    // An OPERATIONS collaborator edits but may not reopen (config tier).
    vi.mocked(getTournamentAccess).mockResolvedValue(
      dashboardAccess({ access: "OPERATIONS", canAccessConfig: false }),
    );
    for (const props of await views(type)) {
      expect(props).toMatchObject({ readOnly: false, canReopenRound: false });
    }
    // A foreign arbiter: read only.
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    for (const props of await views(type)) {
      expect(props).toMatchObject({ readOnly: true, canReopenRound: false });
    }
  });

  it("fails closed when access is absent: readOnly true, canReopenRound false", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    for (const type of TOURNAMENT_TYPES) {
      for (const props of await views(type)) {
        expect(props).toMatchObject({ readOnly: true, canReopenRound: false });
      }
    }
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
  });
});
