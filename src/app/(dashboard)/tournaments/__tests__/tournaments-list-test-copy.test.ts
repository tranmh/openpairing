import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { loadTournamentsPage } from "@/lib/tournaments/load-tournaments-page";
import { CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { findElements, rendered, runPage, textOf } from "@/test/server-page";
import TournamentsPage from "../page";

/** The /tournaments list marks a test copy with a badge (and its title) inside the card title. */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/tournaments/load-tournaments-page", () => ({
  loadTournamentsPage: vi.fn(),
  TOURNAMENTS_PAGE_SIZE: 24,
}));

const item = (id: string, name: string, isTestCopy: boolean) => ({
  id,
  name,
  isTestCopy,
  type: "SWISS",
  status: "SETUP",
  dateFrom: null,
  dateTo: null,
  location: null,
  rounds: 7,
  createdById: "u1",
  createdBy: { name: "Ann" },
  collaborators: [],
  _count: { players: 0 },
  openStage: { id },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(loadTournamentsPage).mockResolvedValue({
    items: [item("t1", "Real Open", false), item("t2", "Copy of Open", true)],
    total: 2,
    scope: "mine",
    canSeeAll: false,
    mineCount: 2,
    allCount: 2,
  } as never);
});

describe("/tournaments list page — test-copy badge", () => {
  it("renders the badge text with its title inside the card title, only for a test copy", async () => {
    const page = rendered(await runPage(() => TournamentsPage({ searchParams: Promise.resolve({}) })));
    const titles = findElements(page, CardTitle);
    const real = titles.find((el) => textOf(el).includes("Real Open"))!;
    const copy = titles.find((el) => textOf(el).includes("Copy of Open"))!;

    expect(findElements(real, Badge)).toHaveLength(0);
    const badges = findElements<{ title: string }>(copy, Badge);
    expect(badges).toHaveLength(1);
    expect(badges[0].props.title).toBe("testCopy.badgeTitle");
    expect(textOf(badges[0])).toBe("testCopy.badge");
  });
});
