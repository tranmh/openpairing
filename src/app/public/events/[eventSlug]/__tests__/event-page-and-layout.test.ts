import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/**
 * The public event route had only one prior test (layout-admin-tier.test.ts
 * — a source-scan pinning that the edit affordance uses isAdminTier(), not a
 * bare ADMIN comparison). Zero coverage of:
 *  - page.tsx's own composition (does it hand the resolved event to EventHub
 *    at all?);
 *  - layout.tsx's generateMetadata (missing-event ⇒ {} vs. found ⇒ a titled
 *    Metadata object);
 *  - layout.tsx's actual isOwner/isAdmin ⇒ editHref dispatch (the admin-tier
 *    test only checked *which helper* is used, not that the three visitor
 *    classes — foreign visitor, event owner, admin-tier user — each resolve
 *    to the right `editHref`).
 */

const mockResolvePublicEvent = vi.fn();
const mockCountEventParticipants = vi.fn();
vi.mock("@/lib/public/resolve-event", () => ({
  resolvePublicEvent: (...a: unknown[]) => mockResolvePublicEvent(...a),
  countEventParticipants: (...a: unknown[]) => mockCountEventParticipants(...a),
}));

const mockAuth = vi.fn();
vi.mock("@/lib/auth", () => ({
  auth: (...a: unknown[]) => mockAuth(...a),
}));

const mockEventFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findFirst: (...a: unknown[]) => mockEventFindFirst(...a),
    },
  },
}));

vi.mock("@/components/public/event-hub", () => ({
  EventHub: () => null,
}));

import PublicEventPage from "../page";
import PublicEventLayout, { generateMetadata } from "../layout";
import { EventHub } from "@/components/public/event-hub";
import { buildPageTitle } from "@/lib/metadata/page-title";

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(null);
});

const baseEvent = {
  id: "e1",
  name: "Summer Open Series",
  createdById: "owner-1",
};

describe("PublicEventPage", () => {
  it("resolves the event by slug and passes it straight through to EventHub", async () => {
    mockResolvePublicEvent.mockResolvedValue(baseEvent);
    const el = (await PublicEventPage({
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(mockResolvePublicEvent).toHaveBeenCalledWith("summer-open");
    expect(el.type).toBe(EventHub);
    expect((el.props as { event: unknown }).event).toBe(baseEvent);
  });

  it("hands EventHub the participant count that counts a player moved within the event once", async () => {
    const event = { ...baseEvent, tournaments: [{ id: "tA", _count: { players: 10 } }] };
    mockResolvePublicEvent.mockResolvedValue(event);
    mockCountEventParticipants.mockResolvedValue(9);
    const el = (await PublicEventPage({
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(mockCountEventParticipants).toHaveBeenCalledWith(event.tournaments);
    expect((el.props as { participantCount: unknown }).participantCount).toBe(9);
  });
});

describe("PublicEventLayout — generateMetadata", () => {
  it("returns an empty Metadata object when the event can't be resolved (e.g. bad slug)", async () => {
    mockEventFindFirst.mockResolvedValue(null);
    const meta = await generateMetadata({
      params: Promise.resolve({ eventSlug: "does-not-exist" }),
    });
    expect(meta).toEqual({});
  });

  it("builds the title from the event name via buildPageTitle({ contexts })", async () => {
    mockEventFindFirst.mockResolvedValue({ id: "e1", name: "Summer Open Series" });
    const meta = await generateMetadata({
      params: Promise.resolve({ eventSlug: "summer-open" }),
    });
    expect(meta.title).toBe(buildPageTitle({ contexts: ["Summer Open Series"] }));
  });
});

describe("PublicEventLayout — editHref visitor-class dispatch", () => {
  it("a signed-out visitor sees no edit affordance", async () => {
    mockResolvePublicEvent.mockResolvedValue(baseEvent);
    mockAuth.mockResolvedValue(null);
    const el = (await PublicEventLayout({
      children: null,
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(JSON.stringify(el)).not.toContain("/events/e1/edit");
  });

  it("a foreign PLAYER/ARBITER (not the owner, not admin-tier) sees no edit affordance", async () => {
    mockResolvePublicEvent.mockResolvedValue(baseEvent);
    mockAuth.mockResolvedValue({ user: { id: "someone-else", role: "ARBITER" } });
    const el = (await PublicEventLayout({
      children: null,
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(JSON.stringify(el)).not.toContain("/events/e1/edit");
  });

  it("the event's own creator sees the edit affordance even without an admin-tier role", async () => {
    mockResolvePublicEvent.mockResolvedValue(baseEvent);
    mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "ARBITER" } });
    const el = (await PublicEventLayout({
      children: null,
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(JSON.stringify(el)).toContain("/events/e1/edit");
  });

  it("an ADMIN sees the edit affordance even though they didn't create the event", async () => {
    mockResolvePublicEvent.mockResolvedValue(baseEvent);
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
    const el = (await PublicEventLayout({
      children: null,
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(JSON.stringify(el)).toContain("/events/e1/edit");
  });

  it("a SUPER_ADMIN also sees the edit affordance (isAdminTier covers both admin roles)", async () => {
    mockResolvePublicEvent.mockResolvedValue(baseEvent);
    mockAuth.mockResolvedValue({ user: { id: "super-1", role: "SUPER_ADMIN" } });
    const el = (await PublicEventLayout({
      children: null,
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(JSON.stringify(el)).toContain("/events/e1/edit");
  });

  it("always renders the /help footer link regardless of visitor class", async () => {
    mockResolvePublicEvent.mockResolvedValue(baseEvent);
    mockAuth.mockResolvedValue(null);
    const el = (await PublicEventLayout({
      children: null,
      params: Promise.resolve({ eventSlug: "summer-open" }),
    })) as ReactElement;
    expect(JSON.stringify(el)).toContain('"/help"');
  });
});
