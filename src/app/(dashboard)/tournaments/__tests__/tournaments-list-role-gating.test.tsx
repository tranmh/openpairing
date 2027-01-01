import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * Role gating, scope tabs and pagination of the
 * /tournaments list page, rendered for real (Server Component called as a
 * function, markup rendered statically).
 *
 * Every account sees the manage affordances (the five import dialogs, "New
 * tournament", the empty-state "Create your first"); an unknown role does
 * not. The list itself, the scope and the counts come from
 * loadTournamentsPage (mocked here).
 */

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
vi.mock("@/lib/db", () => ({ db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
   } }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));

const loadMock = vi.fn();
vi.mock("@/lib/tournaments/load-tournaments-page", () => ({
  TOURNAMENTS_PAGE_SIZE: 2,
  loadTournamentsPage: (...a: unknown[]) => loadMock(...a),
}));

// The import dialogs are client components with their own state; only their
// presence is under test here.
vi.mock("@/components/tournament/trf-import-dialog", () => ({
  TrfImportDialog: () => <i data-testid="TrfImportDialog" />,
}));
vi.mock("@/components/tournament/swi-import-dialog", () => ({
  SwiImportDialog: () => <i data-testid="SwiImportDialog" />,
}));
vi.mock("@/components/tournament/swt-import-dialog", () => ({
  SwtImportDialog: () => <i data-testid="SwtImportDialog" />,
}));
vi.mock("@/components/tournament/import-url-dialog", () => ({
  ImportUrlDialog: () => <i data-testid="ImportUrlDialog" />,
}));
vi.mock("@/components/tournament/import-backup-dialog", () => ({
  ImportBackupDialog: () => <i data-testid="ImportBackupDialog" />,
}));

import TournamentsPage from "../page";

const DIALOGS = [
  "TrfImportDialog",
  "SwiImportDialog",
  "SwtImportDialog",
  "ImportUrlDialog",
  "ImportBackupDialog",
];

type Row = {
  id: string;
  name: string;
  createdById: string;
  collaborators: { permission: string }[];
};

function row(over: Partial<Row> = {}) {
  return {
    id: "t1",
    name: "Open",
    status: "SETUP",
    type: "SWISS",
    isTestCopy: false,
    location: null,
    dateFrom: null,
    rounds: 7,
    createdById: "other",
    createdBy: { name: "Other" },
    collaborators: [],
    players: [] as { id: string; name: string }[],
    publicSlug: "open",
    _count: { players: 0 },
    openStage: { id: over.id ?? "t1" },
    ...over,
  };
}

function loaderResult(over: Record<string, unknown> = {}) {
  return {
    items: [row()],
    total: 1,
    scope: "mine",
    canSeeAll: false,
    mineCount: 0,
    playingCount: 0,
    allCount: 0,
    ...over,
  };
}

async function render(
  role: string | undefined,
  searchParams: Record<string, string | string[] | undefined> = {},
  userId = "me",
) {
  authMock.mockResolvedValue({ user: { id: userId, role } });
  const el = await TournamentsPage({ searchParams: Promise.resolve(searchParams) });
  return renderToStaticMarkup(el);
}

const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

/** Every `<a>` of the markup: its href, aria-current and text (comments stripped). */
function anchors(html: string) {
  return [...html.matchAll(/<a ([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, body]) => ({
    href: /href="([^"]*)"/.exec(attrs)?.[1].replace(/&amp;/g, "&") ?? null,
    current: /aria-current="([^"]*)"/.exec(attrs)?.[1] ?? null,
    text: body.replace(/<!-- -->/g, "").replace(/<[^>]*>/g, ""),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  loadMock.mockResolvedValue(loaderResult());
});

describe("/tournaments list page — role gating", () => {
  it("redirects to /login without a session", async () => {
    authMock.mockResolvedValue(null);
    await expect(TournamentsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "REDIRECT:/login",
    );
    expect(loadMock).not.toHaveBeenCalled();
  });

  it.each(["ARBITER", "PLAYER", "ADMIN", "SUPER_ADMIN"])(
    "%s sees every import dialog and the New tournament link",
    async (role) => {
      const html = await render(role);
      for (const dialog of DIALOGS) expect(html).toContain(`data-testid="${dialog}"`);
      expect(hrefs(html)).toContain("/tournaments/new");
      expect(html).toContain("tournament.newTournament");
    },
  );

  it.each(["UNKNOWN", undefined])(
    "%s sees no import dialog and no New tournament link",
    async (role) => {
      const html = await render(role);
      for (const dialog of DIALOGS) expect(html).not.toContain(`data-testid="${dialog}"`);
      expect(hrefs(html)).not.toContain("/tournaments/new");
      expect(html).not.toContain("tournament.newTournament");
      // The list itself is still shown.
      expect(html).toContain("Open");
    },
  );

  it("the empty-state Create-your-first button is shown to an account, not to an unknown role", async () => {
    loadMock.mockResolvedValue(loaderResult({ items: [], total: 0 }));
    const arbiter = await render("ARBITER");
    expect(arbiter).toContain("tournament.noTournaments");
    expect(arbiter).toContain("tournament.createFirst");

    const player = await render("UNKNOWN");
    expect(player).toContain("tournament.noTournaments");
    expect(player).not.toContain("tournament.createFirst");
    expect(hrefs(player)).not.toContain("/tournaments/new");
  });
});

describe("/tournaments list page — scope tabs", () => {
  it.each([
    [{ scope: "all" }, "all"],
    [{ scope: "mine" }, "mine"],
    [{ scope: "playing" }, "playing"],
    [{ scope: "other" }, undefined],
    [{ scope: ["all", "mine"] }, undefined],
    [{}, undefined],
  ])("passes searchParams %j to the loader as scope %s", async (sp, scope) => {
    await render("ADMIN", sp as Record<string, string | string[]>);
    expect(loadMock).toHaveBeenCalledWith({ role: "ADMIN", userId: "me", page: 1, scope });
  });

  it("shows \"I play\" and \"I run\" with their counts, no \"all\" tab without canSeeAll", async () => {
    loadMock.mockResolvedValue(loaderResult({ playingCount: 2, mineCount: 3 }));
    const tabs = anchors(await render("ARBITER"));
    expect(tabs.filter((a) => a.href?.startsWith("/tournaments?scope="))).toEqual([
      { href: "/tournaments?scope=playing", current: null, text: "tournament.tabPlaying (2)" },
      { href: "/tournaments?scope=mine", current: "page", text: "tournament.tabLeading (3)" },
    ]);
  });

  it("a tournament the account plays in opens its public page and names the player", async () => {
    const played = { ...row(), players: [{ id: "p1", name: "Anna" }] };
    loadMock.mockResolvedValue(loaderResult({ scope: "playing", playingCount: 1, items: [played] }));
    const card = anchors(await render("ARBITER")).find((a) => a.href === "/public/tournaments/open");
    expect(card?.text).toContain("Anna");
  });

  it("adds the 'all' tab for administrators, with their counts and aria-current on the active one", async () => {
    loadMock.mockResolvedValue(
      loaderResult({ canSeeAll: true, scope: "all", mineCount: 3, allCount: 42 }),
    );
    const tabs = anchors(await render("ADMIN", { scope: "all" }));
    expect(tabs.find((a) => a.href === "/tournaments?scope=mine")).toEqual({
      href: "/tournaments?scope=mine",
      current: null,
      text: "tournament.tabLeading (3)",
    });
    expect(tabs.find((a) => a.href === "/tournaments?scope=all")).toEqual({
      href: "/tournaments?scope=all",
      current: "page",
      text: "tournament.tabAllTournaments (42)",
    });

    loadMock.mockResolvedValue(
      loaderResult({ canSeeAll: true, scope: "mine", mineCount: 3, allCount: 42 }),
    );
    const mine = anchors(await render("ADMIN"));
    expect(mine.find((a) => a.href === "/tournaments?scope=mine")?.current).toBe("page");
    expect(mine.find((a) => a.href === "/tournaments?scope=all")?.current).toBeNull();
  });
});

describe("/tournaments list page — pagination", () => {
  // TOURNAMENTS_PAGE_SIZE is mocked to 2: 6 rows are 3 pages, page 2 has both links.
  it("prev / next keep the active scope", async () => {
    loadMock.mockResolvedValue(loaderResult({ total: 6, canSeeAll: true, scope: "all" }));
    const links = hrefs(await render("ADMIN", { scope: "all", page: "2" }));
    expect(links).toContain("/tournaments?scope=all&page=1");
    expect(links).toContain("/tournaments?scope=all&page=3");
    expect(links.filter((h) => h.startsWith("/tournaments?page="))).toEqual([]);
    expect(loadMock).toHaveBeenCalledWith(expect.objectContaining({ page: 2, scope: "all" }));
  });

});
