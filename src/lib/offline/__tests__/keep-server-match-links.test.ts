/**
 * A sync push keeps the server's club links of a league division's matches
 * and central rounds (the binary has no club tables) — but a venue link only
 * while the pushed snapshot still names the server's venue (team leagues,
 * Phase 3 review finding 19): the pages show a linked venue's live row, which
 * would hide a venue cleared or retyped offline.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
const { keepServerMatchLinks } = await import("../push-apply");

const kept = {
  matchLinks: [{ id: "m1", venueId: "v1", venueName: "Hall", hostClubId: "c1" }],
  centralVenues: [{ roundNumber: 2, centralVenueId: "v2", centralVenueName: "Central" }],
};

type Row = Record<string, unknown>;
const run = (tp: Row, rs: Row) => {
  const plan: { teamPairing: Row[]; roundSchedule: Row[] } = { teamPairing: [{ id: "m1", ...tp }], roundSchedule: [{ roundNumber: 2, ...rs }] };
  keepServerMatchLinks(kept as never, plan as never);
  return { tp: plan.teamPairing[0], rs: plan.roundSchedule[0] };
};

describe("keepServerMatchLinks", () => {
  it("keeps the links when the snapshot still names the server's venue", () => {
    const { tp, rs } = run({ venueName: "Hall" }, { isCentral: true, centralVenueName: "Central" });
    expect(tp).toMatchObject({ venueId: "v1", hostClubId: "c1" });
    expect(rs.centralVenueId).toBe("v2");
  });

  it("a venue cleared or retyped offline drops the venue link (the host club stays)", () => {
    expect(run({ venueName: null }, {}).tp).toMatchObject({ venueId: null, hostClubId: "c1" });
    expect(run({ venueName: "Gym (offline)" }, {}).tp).toMatchObject({ venueId: null, hostClubId: "c1" });
  });

  it("a central round retyped or no longer central offline drops its link", () => {
    expect(run({}, { isCentral: true, centralVenueName: "Other" }).rs.centralVenueId).toBeNull();
    expect(run({}, { isCentral: false, centralVenueName: "Central" }).rs.centralVenueId).toBeNull();
  });

  it("a match the server does not know gets no link", () => {
    const plan = { teamPairing: [{ id: "new", venueName: "Hall" }], roundSchedule: [] };
    keepServerMatchLinks(kept as never, plan as never);
    expect(plan.teamPairing[0]).toMatchObject({ venueId: null, hostClubId: null });
  });
});
