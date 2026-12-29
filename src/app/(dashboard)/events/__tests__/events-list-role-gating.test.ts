import { describe, it, expect, vi, beforeEach } from "vitest";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { loadEventsPage } from "../loader";
import { findElements, rendered, runPage } from "@/test/server-page";
import EventsListPage from "../page";

/**
 * The /events list page's role gating: the "Create new event" link shows for
 * the roles canManageTournaments() allows (ARBITER, ADMIN, SUPER_ADMIN) and
 * for no one else.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("../loader", () => ({ loadEventsPage: vi.fn(), EVENTS_PAGE_SIZE: 24 }));

const searchParams = Promise.resolve({});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadEventsPage).mockResolvedValue({ items: [], total: 0 } as never);
});

async function createLinks(role: string | undefined) {
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role } } as never);
  const page = rendered(await runPage(() => EventsListPage({ searchParams })));
  return findElements<{ href: string; children?: unknown }>(page, Link).filter((l) => l.props.href === "/events/new");
}

describe("/events list page — role gating", () => {
  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("%s sees the 'Create new event' link", async (role) => {
    const links = await createLinks(role);
    expect(links).toHaveLength(1);
    expect(JSON.stringify(links[0].props.children)).toContain("event.createNew");
  });

  it.each(["PLAYER", "VIEWER", undefined])("%s does not", async (role) => {
    expect(await createLinks(role)).toHaveLength(0);
  });

  it("redirects a visitor without a session to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => EventsListPage({ searchParams }))).toEqual({ redirect: "/login" });
  });
});
