import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { Button } from "@/components/ui/button";
import { DwzExportButton } from "@/components/tournament/dwz-export-button";
import { dashboardAccess, findElements, rendered, runPage, textOf } from "@/test/server-page";
import TournamentDetailPage from "../page";

/**
 * The overview's DWZ export on a test copy (docs/plans/arbiter-flexibility.md,
 * Phase 6): a test copy is never exported for rating, so the page shows a
 * disabled button with the reason instead of the export.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const tournament = (isTestCopy: boolean) => ({
  id: "t1",
  name: "Open",
  type: "SWISS",
  status: "SETUP",
  isTestCopy,
  publicSlug: null,
  rounds: 7,
  dateFrom: null,
  dateTo: null,
  _count: { players: 0, teams: 0, categoryConfigs: 0 },
  players: [],
  roundsList: [],
  roundSchedules: [],
  createdBy: { name: "Ann" },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

async function overview(isTestCopy: boolean) {
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament(isTestCopy) as never);
  return rendered(await runPage(() => TournamentDetailPage({ params })));
}

/** The DWZ export buttons that are rendered disabled. */
function disabledDwzButtons(page: unknown) {
  return findElements<{ disabled?: boolean }>(page, Button).filter(
    (b) => b.props.disabled && textOf(b) === "tournament.exportDwz",
  );
}

describe("/tournaments/[id] overview — DWZ export of a test copy", () => {
  it("renders a disabled button with the reason on a test copy, no export", async () => {
    const page = await overview(true);
    expect(findElements(page, DwzExportButton)).toHaveLength(0);
    expect(disabledDwzButtons(page)).toHaveLength(1);
    const reasons = findElements<{ title?: string }>(page, "span").filter(
      (s) => s.props.title === "blocks.reason.TEST_COPY_RATING_EXPORT",
    );
    expect(reasons).toHaveLength(1);
    expect(textOf(reasons[0])).toContain("blocks.reason.TEST_COPY_RATING_EXPORT");
    const hrefs = findElements<{ href?: string }>(page, "a").map((a) => a.props.href ?? "");
    expect(hrefs.filter((href) => href.includes("export/dwz"))).toEqual([]);
  });

  it("renders the DWZ export otherwise", async () => {
    const page = await overview(false);
    expect(findElements(page, DwzExportButton)).toHaveLength(1);
    expect(disabledDwzButtons(page)).toHaveLength(0);
  });
});
