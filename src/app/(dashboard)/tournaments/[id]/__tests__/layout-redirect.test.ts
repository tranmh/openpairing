import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { READ_ONLY_ACCESS, dashboardAccess, findElements, rendered, runPage } from "@/test/server-page";
import TournamentLayout from "../layout";

/**
 * The tournament-detail layout's redirect-on-no-access.
 *
 * Original bug: non-collaborator visits to `/tournaments/{id}` rendered the
 * arbiter shell (incl. config tabs that 403 on submit) with permission=null.
 * The fix redirects to the public view at that point.
 *
 * Access resolves through the request-cached `getTournamentAccess` helper:
 * PLAYER/VIEWER (null access) still redirect to the public view, while a
 * foreign ARBITER resolves to READ_ONLY and renders the dashboard shell with
 * edit controls hidden.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournament-access", () => ({ getTournamentAccess: vi.fn() }));

const params = Promise.resolve({ id: "t1" });
const Child = () => null;
const children = createElement(Child);
const tournament = (patch: Record<string, unknown> = {}) => ({
  id: "t1",
  name: "Open",
  type: "SWISS",
  status: "SETUP",
  publicSlug: null,
  isTestCopy: false,
  testCopyOf: null,
  roundsList: [],
  ...patch,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament() as never);
  vi.mocked(getTournamentAccess).mockResolvedValue(dashboardAccess());
});

describe("/tournaments/[id] layout redirect-on-no-access", () => {
  it("redirects a visitor without a session to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => TournamentLayout({ children, params }))).toEqual({ redirect: "/login" });
  });

  it("resolves access through the request-cached getTournamentAccess helper", async () => {
    await runPage(() => TournamentLayout({ children, params }));
    expect(getTournamentAccess).toHaveBeenCalledWith("t1");
  });

  it("redirects to /public/tournaments/<slugOrId> when access is null", async () => {
    // PLAYER/VIEWER (no dashboard tier) must still land on the public view:
    // the publicSlug when there is one, the tournament id otherwise.
    vi.mocked(getTournamentAccess).mockResolvedValue(null);
    expect(await runPage(() => TournamentLayout({ children, params }))).toEqual({
      redirect: "/public/tournaments/t1",
    });
    vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament({ publicSlug: "open-2026" }) as never);
    expect(await runPage(() => TournamentLayout({ children, params }))).toEqual({
      redirect: "/public/tournaments/open-2026",
    });
  });

  it("does NOT redirect read-only arbiters: the shell renders the page", async () => {
    // Foreign arbiters get READ_ONLY access and must render the shell —
    // only the operational sub-pages (activity, backups, registrations,
    // check-in, disputes) redirect them back to the overview.
    vi.mocked(getTournamentAccess).mockResolvedValue(READ_ONLY_ACCESS);
    const shell = rendered(await runPage(() => TournamentLayout({ children, params })));
    expect(findElements(shell, Child)).toHaveLength(1);
  });
});
