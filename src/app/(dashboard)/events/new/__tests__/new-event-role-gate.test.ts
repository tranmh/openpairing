import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { EventForm } from "@/components/event/event-form";
import { findElements, rendered, runPage } from "@/test/server-page";
import NewEventPage from "../page";

/**
 * The /events/new page's role gate (decision 2026-12-13, open-issues A10):
 * the same answers as its sibling /tournaments/new — a visitor who is not
 * signed in goes to /login and back to the form, a signed-in user who may
 * not manage tournaments to /tournaments (the target of the dashboard's
 * other role refusals: /tournaments/new, /tournaments/new/expert, /admin).
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
});

async function visitAs(role: string | undefined) {
  vi.mocked(auth).mockResolvedValue({ user: { id: "u1", role } } as never);
  return runPage(() => NewEventPage());
}

describe("(dashboard)/events/new/page.tsx — role gate", () => {
  it("redirects unauthenticated visitors to /login, returning to the form afterwards", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => NewEventPage())).toEqual({ redirect: "/login?next=/events/new" });
  });

  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("%s gets the form", async (role) => {
    expect(findElements(rendered(await visitAs(role)), EventForm)).toHaveLength(1);
  });

  it.each(["PLAYER", "VIEWER", "", undefined])("role %j is redirected to /tournaments, like /tournaments/new", async (role) => {
    expect(await visitAs(role)).toEqual({ redirect: "/tournaments" });
  });
});
