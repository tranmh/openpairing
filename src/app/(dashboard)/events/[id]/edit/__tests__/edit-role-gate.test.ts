import { describe, it, expect, vi, beforeEach } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { EventForm } from "@/components/event/event-form";
import { findElement, rendered, runPage } from "@/test/server-page";
import EditEventPage from "../page";

/**
 * The /events/[id]/edit page's access gate: checkOwnership() — the same
 * semantics as requireEventAccess on PUT /api/events/[id]: the admin tier
 * (SUPER_ADMIN included) always passes, an ARBITER must own the event.
 */
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));

const params = Promise.resolve({ id: "e1" });
const event = { id: "e1", name: "Festival", publicSlug: "festival", createdById: "owner", tournaments: [] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(db.event.findUnique).mockResolvedValue(event as never);
});

async function visitAs(role: string, userId: string) {
  vi.mocked(auth).mockResolvedValue({ user: { id: userId, role } } as never);
  return runPage(() => EditEventPage({ params }));
}

describe("/events/[id]/edit page — access gate", () => {
  it("redirects unauthenticated visitors to /login", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect(await runPage(() => EditEventPage({ params }))).toEqual({ redirect: "/login" });
  });

  it("returns notFound for an unknown event", async () => {
    vi.mocked(db.event.findUnique).mockResolvedValue(null);
    expect(await visitAs("ADMIN", "u1")).toEqual({ notFound: true });
  });

  it("lets the owning ARBITER edit and bounces any other ARBITER or PLAYER to /events", async () => {
    const page = rendered(await visitAs("ARBITER", "owner"));
    expect(findElement(page, EventForm).props.mode).toBe("edit");
    expect(await visitAs("ARBITER", "someone-else")).toEqual({ redirect: "/events" });
    expect(await visitAs("PLAYER", "someone-else")).toEqual({ redirect: "/events" });
  });

  it.each(["ADMIN", "SUPER_ADMIN"])("lets %s edit any event (no bare ADMIN-or-owner check)", async (role) => {
    expect("rendered" in (await visitAs(role, "someone-else"))).toBe(true);
  });
});
