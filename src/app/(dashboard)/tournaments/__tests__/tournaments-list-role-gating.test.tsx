import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * Role gating, scope tabs, pagination and the read-only badge of the
 * /tournaments list page, rendered for real (Server Component called as a
 * function, markup rendered statically).
 *
 * The page shows the same shell to every role; the manage affordances (the
 * five import dialogs, "New tournament", the empty-state "Create your first")
 * are gated on canManageTournaments(role), so PLAYER / VIEWER never see them
 * while ARBITER and the admin tier do. The list itself, the scope and the
 * counts come from loadTournamentsPage (mocked here).
 */

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
vi.mock("@/lib/db", () => ({ db: {} }));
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
    _count: { players: 0 },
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

  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])(
    "%s sees every import dialog and the New tournament link",
    async (role) => {
      const html = await render(role);
      for (const dialog of DIALOGS) expect(html).toContain(`data-testid="${dialog}"`);
      expect(hrefs(html)).toContain("/tournaments/new");
      expect(html).toContain("tournament.newTournament");
    },
  );

  it.each(["PLAYER", "VIEWER", undefined])(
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

  it("the empty-state Create-your-first button is shown to ARBITER only, not to PLAYER", async () => {
    loadMock.mockResolvedValue(loaderResult({ items: [], total: 0 }));
    const arbiter = await render("ARBITER");
    expect(arbiter).toContain("tournament.noTournaments");
    expect(arbiter).toContain("tournament.createFirst");

    const player = await render("PLAYER");
    expect(player).toContain("tournament.noTournaments");
    expect(player).not.toContain("tournament.createFirst");
    expect(hrefs(player)).not.toContain("/tournaments/new");
  });
});

describe("/tournaments list page — scope tabs", () => {
  it.each([
    [{ scope: "all" }, "all"],
    [{ scope: "mine" }, "mine"],
    [{ scope: "other" }, undefined],
    [{ scope: ["all", "mine"] }, undefined],
    [{}, undefined],
  ])("passes searchParams %j to the loader as scope %s", async (sp, scope) => {
    await render("ADMIN", sp as Record<string, string | string[]>);
    expect(loadMock).toHaveBeenCalledWith({ role: "ADMIN", userId: "me", page: 1, scope });
  });

  it("renders no tab control when the loader says canSeeAll is false", async () => {
    const html = await render("PLAYER");
    expect(html).not.toContain("tournament.tabMyTournaments");
    expect(html).not.toContain("tournament.tabAllTournaments");
    expect(hrefs(html)).not.toContain("/tournaments?scope=all");
  });

  it("renders both tabs with their counts and aria-current on the active one", async () => {
    loadMock.mockResolvedValue(
      loaderResult({ canSeeAll: true, scope: "all", mineCount: 3, allCount: 42 }),
    );
    const tabs = anchors(await render("ARBITER", { scope: "all" }));
    expect(tabs.find((a) => a.href === "/tournaments?scope=mine")).toEqual({
      href: "/tournaments?scope=mine",
      current: null,
      text: "tournament.tabMyTournaments (3)",
    });
    expect(tabs.find((a) => a.href === "/tournaments?scope=all")).toEqual({
      href: "/tournaments?scope=all",
      current: "page",
      text: "tournament.tabAllTournaments (42)",
    });

    loadMock.mockResolvedValue(
      loaderResult({ canSeeAll: true, scope: "mine", mineCount: 3, allCount: 42 }),
    );
    const mine = anchors(await render("ARBITER"));
    expect(mine.find((a) => a.href === "/tournaments?scope=mine")?.current).toBe("page");
    expect(mine.find((a) => a.href === "/tournaments?scope=all")?.current).toBeNull();
  });
});

describe("/tournaments list page — pagination", () => {
  // TOURNAMENTS_PAGE_SIZE is mocked to 2: 6 rows are 3 pages, page 2 has both links.
  it("prev / next keep the active scope when tabs are available", async () => {
    loadMock.mockResolvedValue(loaderResult({ total: 6, canSeeAll: true, scope: "all" }));
    const links = hrefs(await render("ADMIN", { scope: "all", page: "2" }));
    expect(links).toContain("/tournaments?scope=all&page=1");
    expect(links).toContain("/tournaments?scope=all&page=3");
    expect(links.filter((h) => h.startsWith("/tournaments?page="))).toEqual([]);
    expect(loadMock).toHaveBeenCalledWith(expect.objectContaining({ page: 2, scope: "all" }));
  });

  it("prev / next are plain ?page= links when there are no tabs", async () => {
    loadMock.mockResolvedValue(loaderResult({ total: 6 }));
    const links = hrefs(await render("PLAYER", { page: "2" }));
    expect(links).toContain("/tournaments?page=1");
    expect(links).toContain("/tournaments?page=3");
  });
});

describe("/tournaments list page — read-only badge", () => {
  const BADGE = "tournament.readOnlyBadge";

  it("marks a foreign arbiter's card in the all scope", async () => {
    loadMock.mockResolvedValue(loaderResult({ scope: "all", canSeeAll: true }));
    expect(await render("ARBITER", { scope: "all" })).toContain(BADGE);
  });

  it.each([
    ["the mine scope", "ARBITER", "mine", row()],
    ["an admin viewer", "ADMIN", "all", row()],
    ["the creator", "ARBITER", "all", row({ createdById: "me" })],
    ["a collaborator", "ARBITER", "all", row({ collaborators: [{ permission: "FULL" }] })],
  ])("no badge for %s", async (_label, role, scope, item) => {
    loadMock.mockResolvedValue(loaderResult({ scope, canSeeAll: true, items: [item] }));
    expect(await render(role, { scope })).not.toContain(BADGE);
  });
});
