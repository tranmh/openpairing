import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { TournamentForm } from "@/components/tournament/tournament-form";
import { READ_ONLY_ACCESS, dashboardAccess, findElement, rendered, runPage } from "@/test/server-page";
import { rowFromSelect } from "./edit-page-fixture";
import EditTournamentPage from "../page";

/**
 * The edit (settings) page's access gate: no access → the tournament list,
 * OPERATIONS collaborators → the overview (config is OWNER / FULL, and a
 * view-only render for READ_ONLY), and what a read-only viewer must not get.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(db.tournament.findUnique).mockImplementation((async (args: {
    select: Record<string, unknown>;
  }) => rowFromSelect(args.select, { id: "t1", registrationToken: "secret-token" })) as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

async function formProps() {
  const page = rendered(await runPage(() => EditTournamentPage({ params })));
  return findElement(page, TournamentForm).props;
}

describe("/tournaments/[id]/edit page — access gate", () => {
  it("returns notFound for a nonexistent tournament", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    expect(await runPage(() => EditTournamentPage({ params }))).toEqual({ notFound: true });
  });

  it("redirects to the public view when there is no access at all", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => EditTournamentPage({ params }))).toEqual({ redirect: "/public/tournaments/t1" });
  });

  it("redirects OPERATIONS collaborators to the tournament overview (config is OWNER/FULL/READ_ONLY-view only)", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(
      dashboardAccess({ access: "OPERATIONS", canAccessConfig: false }),
    );
    expect(await runPage(() => EditTournamentPage({ params }))).toEqual({
      redirect: "/tournaments/t1",
    });
  });

  it("derives isOwner strictly from access.access === OWNER (FULL collaborators are not owners)", async () => {
    expect((await formProps()).isOwner).toBe(true);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess({ access: "FULL" }));
    expect((await formProps()).isOwner).toBe(false);
  });

  it("never serializes the registration token into the RSC payload for a read-only viewer", async () => {
    expect((await formProps()).registrationToken).toBe("secret-token");
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    expect((await formProps()).registrationToken).toBeNull();
  });

  it("passes readOnly through to <TournamentForm> rather than redirecting READ_ONLY away", async () => {
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    const props = await formProps();
    expect(props.readOnly).toBe(true);
    expect(props.isOwner).toBe(false);
    vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
    expect((await formProps()).readOnly).toBe(false);
  });
});
