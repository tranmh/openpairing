import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { loadEventsPage } from "../loader";
import { rendered, runPage, textOf } from "@/test/server-page";
import EventsListPage from "../page";

/** The admin Events list page's empty state. */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("../loader", () => ({ loadEventsPage: vi.fn(), EVENTS_PAGE_SIZE: 24 }));

const searchParams = Promise.resolve({});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
  vi.mocked(loadEventsPage).mockResolvedValue({ items: [], total: 0 } as never);
});

describe("/events list page", () => {
  it("shows the dedicated 'no events yet' message, not the members.empty one", async () => {
    // Bug from initial implementation: when no events exist the page used
    // t("members.empty") which translates to "No tournaments attached yet."
    // — meaningless on a page listing events themselves.
    const text = textOf(rendered(await runPage(() => EventsListPage({ searchParams }))));
    expect(text).toContain("event.noneYet");
    expect(text).not.toContain("members.empty");
  });
});
