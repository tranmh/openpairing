/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";
import { getTranslations } from "next-intl/server";

/**
 * The public event hub must not list DRAFT tournaments: a DRAFT tournament
 * 404s on every public URL (resolvePublicTournament filters on
 * PUBLISHED_TOURNAMENT_WHERE), so listing it leaks its name and links to a
 * 404. The hub, its counts and the sibling strip all use the same rule.
 *
 * The db fake applies the nested `tournaments.where` like Prisma would
 * (simple equality per field), so a loader that forgets the filter returns
 * the DRAFT row and the test fails.
 */

type Row = Record<string, unknown> & { visibility: string };
let eventRow: Record<string, unknown> & { tournaments: Row[] };

function applyNestedWhere(args: {
  include?: { tournaments?: { where?: Record<string, unknown> } };
  select?: { tournaments?: { where?: Record<string, unknown> } };
}) {
  const where = args.include?.tournaments?.where ?? args.select?.tournaments?.where;
  const tournaments = eventRow.tournaments.filter(
    (t) => !where || Object.entries(where).every(([k, v]) => k === "followUpOf" || t[k] === v),
  );
  return { ...eventRow, tournaments };
}

const mockFindFirst = vi.fn();
const mockFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    event: {
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
    },
    // countEventParticipants: no withdrawn row → the sum of the visible counts.
    player: { count: async () => 0, findMany: async () => [] },
  },
}));

import { countEventParticipants, resolvePublicEvent } from "../resolve-event";
import { LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";
import { loadEventSiblings } from "@/lib/event/siblings";
import { EventHub } from "@/components/public/event-hub";

const trn = (id: string, name: string, visibility: string, players: number): Row => ({
  id,
  name,
  visibility,
  isTestCopy: false,
  type: "SWISS",
  status: "SETUP",
  publicSlug: id,
  dateFrom: null,
  dateTo: null,
  location: null,
  registrationOpen: false,
  checkInEnabled: false,
  timeControlType: "STANDARD",
  rounds: 5,
  _count: { players },
});

beforeEach(() => {
  vi.clearAllMocks();
  mockFindFirst.mockImplementation(async (args) => applyNestedWhere(args));
  mockFindUnique.mockImplementation(async (args) => applyNestedWhere(args));
  eventRow = {
    id: "ev1",
    name: "Summer Series",
    publicSlug: "summer",
    createdById: "owner",
    organizer: null,
    location: null,
    website: null,
    email: null,
    description: null,
    dateFrom: null,
    dateTo: null,
    tournaments: [
      trn("pub", "Published Open", "PUBLISHED", 12),
      trn("draft", "Secret Draft Cup", "DRAFT", 30),
    ],
  };
});

/** Renders the hub's translation calls with their params, so counts are visible. */
function captureTranslations() {
  vi.mocked(getTranslations).mockImplementation((async (ns?: unknown) =>
    (key: string, params?: Record<string, unknown>) =>
      `${String(ns)}.${key}${params ? JSON.stringify(params) : ""}`) as never);
}

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join("");
  if (typeof node === "object" && "props" in (node as object)) {
    return flatten((node as { props?: { children?: unknown } }).props?.children);
  }
  return "";
}

describe("public event hub — DRAFT tournaments", () => {
  it("resolvePublicEvent returns only the non-DRAFT tournament", async () => {
    const event = await resolvePublicEvent("summer");
    expect(event.tournaments.map((t) => t.id)).toEqual(["pub"]);
  });

  it("hub and sibling strip share one visibility rule (LISTED_TOURNAMENT_WHERE)", async () => {
    await resolvePublicEvent("summer");
    await loadEventSiblings("ev1", "public");
    expect(mockFindFirst.mock.calls[0][0].include.tournaments.where).toEqual(
      LISTED_TOURNAMENT_WHERE,
    );
    expect(mockFindUnique.mock.calls[0][0].select.tournaments.where).toEqual(
      LISTED_TOURNAMENT_WHERE,
    );
  });

  it("hub counts match the visible list (sections + players exclude the DRAFT one)", async () => {
    captureTranslations();
    const event = await resolvePublicEvent("summer");
    const participantCount = await countEventParticipants(event.tournaments);
    const out = flatten(await EventHub({ event, participantCount }));
    expect(out).toContain('event.public.sectionsSummary{"sections":1,"players":12}');
    expect(out).toContain('event.public.sections{"count":1}');
    expect(out).not.toContain("Secret Draft Cup");
  });

  it("an all-DRAFT event resolves (no 404, no crash) and shows the empty state without names", async () => {
    eventRow.tournaments = [
      trn("d1", "Hidden One", "DRAFT", 4),
      trn("d2", "Hidden Two", "DRAFT", 6),
    ];
    captureTranslations();
    const event = await resolvePublicEvent("summer");
    expect(event.tournaments).toEqual([]);
    const out = flatten(await EventHub({ event, participantCount: await countEventParticipants(event.tournaments) }));
    expect(out).toContain("event.public.empty");
    expect(out).toContain('event.public.sectionsSummary{"sections":0,"players":0}');
    expect(out).not.toContain("Hidden One");
    expect(out).not.toContain("Hidden Two");
  });
});
