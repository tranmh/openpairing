import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * BUG-009/BUG-013-class sweep for the public JSON download family: player
 * rows and tournament rows must be *projected* onto the documented public
 * envelope — contact PII (email, registeredBy), credentials (claimCode,
 * registrationToken), and internal fields (databaseKey) must never appear in
 * a public download even if the DB layer hands them over. The builders in
 * src/lib/export/public-json.ts project explicitly; these tests pin that
 * contract at the route level so a widened select or a lazy spread can't
 * silently start leaking.
 */

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-tournament", () => ({
  resolvePublicTournament: (...a: unknown[]) => mockResolve(...a),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

const mockStandings = vi.fn();
const mockPairings = vi.fn();
const mockCrosstable = vi.fn();
const mockBracket = vi.fn();
vi.mock("@/lib/kiosk/snapshots", () => ({
  getStandingsSnapshot: (...a: unknown[]) => mockStandings(...a),
  getPairingsSnapshot: (...a: unknown[]) => mockPairings(...a),
  getCrosstableSnapshot: (...a: unknown[]) => mockCrosstable(...a),
  getKoBracketSnapshot: (...a: unknown[]) => mockBracket(...a),
}));

const mockPlayerFindMany = vi.fn();
const mockRoundFindMany = vi.fn();
const mockScheduleFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: (...a: unknown[]) => mockPlayerFindMany(...a) },
    round: { findMany: (...a: unknown[]) => mockRoundFindMany(...a) },
    roundSchedule: { findMany: (...a: unknown[]) => mockScheduleFindMany(...a) },
    // hasKnockoutBracket: no knockout stage.
    stage: { count: async () => 0 },
  },
}));

import { GET as playersGET } from "../players.json/route";
import { GET as infoGET } from "../info.json/route";
import { GET as tournamentGET } from "../tournament.json/route";

/** Full tournament row as resolvePublicTournament actually returns it —
 *  including the fields that must never surface in a public download. */
function tournamentRow() {
  return {
    id: "t1",
    publicSlug: "spring-open",
    name: "Spring Open",
    type: "SWISS",
    status: "IN_PROGRESS",
    organizer: "BCC",
    chiefArbiter: null,
    director: null,
    federation: null,
    location: null,
    timeControl: null,
    timeControlType: "CLASSICAL",
    ratedFide: false,
    ratedNational: false,
    rounds: 5,
    remarks: null,
    dateFrom: null,
    dateTo: null,
    descriptionDe: null,
    descriptionEn: null,
    // Never-public fields present on the real row:
    email: "organizer-contact@example.com",
    registrationToken: "secret-registration-token",
    databaseKey: "internal-db-key",
    createdById: "user-1",
  };
}

/** Player row carrying every field the projection must drop. */
function playerRow() {
  return {
    id: "p1",
    startingRank: 1,
    name: "Alice Example",
    title: null,
    ratingInternational: 2000,
    ratingNational: 1950,
    federation: "GER",
    club: "SC Test",
    active: true,
    // Never-public fields (would only appear if the select were widened):
    email: "alice-private@example.com",
    registeredBy: "Parent Name <parent@example.com>",
    claimCode: "ABC123",
    birthDate: new Date("2010-04-01"),
    staffRemark: "staff-only: owes the entry fee",
    // Public by design.
    publicRemark: "Arrives in round 2",
  };
}

const ctx = { params: Promise.resolve({ slugOrId: "spring-open" }) };

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue(tournamentRow());
  mockStandings.mockResolvedValue({ variant: "individual", rows: [] });
  mockPairings.mockResolvedValue({ variant: "individual", pairings: [] });
  mockCrosstable.mockResolvedValue({ variant: "individual", rows: [] });
  mockBracket.mockResolvedValue({ tournamentName: "Spring Open", rounds: [] });
  mockPlayerFindMany.mockResolvedValue([playerRow()]);
  mockRoundFindMany.mockResolvedValue([]);
  mockScheduleFindMany.mockResolvedValue([]);
});

const FORBIDDEN_STRINGS = [
  "alice-private@example.com",
  "parent@example.com",
  "registeredBy",
  "claimCode",
  "ABC123",
  "birthDate",
  "organizer-contact@example.com",
  "registrationToken",
  "secret-registration-token",
  "databaseKey",
  "internal-db-key",
  "createdById",
  "staffRemark",
  "owes the entry fee",
];

describe("players.json — player projection", () => {
  it("selects only the public player columns from the DB", async () => {
    await playersGET(new Request("http://x"), ctx);
    const arg = mockPlayerFindMany.mock.calls[0]![0] as {
      select: Record<string, unknown>;
      where: Record<string, unknown>;
    };
    // No active filter: deactivated pre-registrations stay visible, flagged
    // via the (non-PII) `active` column.
    expect(arg.where).toEqual({ tournamentId: "t1" });
    expect(Object.keys(arg.select).sort()).toEqual(
      [
        "active",
        "club",
        "federation",
        "id",
        "name",
        "publicRemark",
        "ratingInternational",
        "ratingNational",
        "startingRank",
        "title",
      ].sort(),
    );
  });

  it("drops PII/credential fields even when the DB row carries them", async () => {
    const res = await playersGET(new Request("http://x"), ctx);
    const text = await res.text();
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(text).not.toContain(forbidden);
    }
    const body = JSON.parse(text);
    expect(body.data.players[0]).toEqual({
      id: "p1",
      startingRank: 1,
      name: "Alice Example",
      title: null,
      ratingInternational: 2000,
      ratingNational: 1950,
      federation: "GER",
      club: "SC Test",
      active: true,
      publicRemark: "Arrives in round 2",
    });
  });
});

describe("info.json — tournament projection", () => {
  it("drops the tournament's contact email, registration token and internal keys", async () => {
    const res = await infoGET(new Request("http://x"), ctx);
    const text = await res.text();
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(text).not.toContain(forbidden);
    }
    const body = JSON.parse(text);
    expect(body.data.name).toBe("Spring Open");
    expect(body.data.organizer).toBe("BCC");
  });
});

describe("tournament.json (bundle) — full-archive projection", () => {
  it("contains no PII/credential field anywhere in the bundle", async () => {
    const res = await tournamentGET(new Request("http://x"), ctx);
    const text = await res.text();
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(text).not.toContain(forbidden);
    }
    const body = JSON.parse(text);
    expect(body.data.players.players).toHaveLength(1);
    expect(body.data.info.organizer).toBe("BCC");
  });
});
