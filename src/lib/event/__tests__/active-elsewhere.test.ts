import { describe, expect, it, vi } from "vitest";
import { findActiveElsewhere, loadActiveElsewhere, moveLinksFromAudits } from "../active-elsewhere";

/**
 * A withdrawn row whose person is active in another tournament of the event
 * (docs/plans/arbiter-flexibility.md, Phase 4 — final review): reinstating it
 * would enter one person twice. Found by the recorded move link (followed
 * through a chain of moves) or by the moved-out identity rule.
 */

const person = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: "Anna Berg",
  birthDate: null,
  userId: null,
  fideId: null,
  nationalId: null,
  pkz: null,
  dwzIndex: null,
  email: null,
  ...extra,
});
const other = (id: string, tournamentId: string, extra: Record<string, unknown> = {}) => ({
  ...person(id, extra),
  tournamentId,
  tournamentName: `Name of ${tournamentId}`,
});

describe("moveLinksFromAudits", () => {
  it("reads the move links of PLAYER_MOVED payloads; a re-point is no link", () => {
    expect(
      moveLinksFromAudits([
        { meta: { moves: [{ sourcePlayerId: "a", targetPlayerId: "b", mode: "copied" }] } },
        { meta: { moves: [{ sourcePlayerId: "c", targetPlayerId: "c", mode: "repointed" }] } },
        { meta: { moves: [{ sourcePlayerId: "b", targetPlayerId: "a", mode: "reactivated" }] } },
        { meta: {} },
        null,
        "garbage",
      ]),
    ).toEqual([
      { sourcePlayerId: "a", targetPlayerId: "b" },
      { sourcePlayerId: "b", targetPlayerId: "a" },
    ]);
  });
});

describe("findActiveElsewhere", () => {
  it("the recorded move link to an active row of another tournament (a name-only player)", () => {
    const found = findActiveElsewhere({
      rows: [person("a1")],
      others: [other("b1", "tB")],
      links: [{ sourcePlayerId: "a1", targetPlayerId: "b1" }],
    });
    expect(found.get("a1")).toEqual({
      playerId: "a1",
      name: "Anna Berg",
      otherPlayerId: "b1",
      tournamentId: "tB",
      tournamentName: "Name of tB",
    });
  });

  it("follows a chain of moves (A → B → C): the person is active in C", () => {
    const found = findActiveElsewhere({
      rows: [person("a1")],
      // B's row is withdrawn (not among the active others), C's is active.
      others: [other("c1", "tC")],
      links: [
        { sourcePlayerId: "a1", targetPlayerId: "b1" },
        { sourcePlayerId: "b1", targetPlayerId: "c1" },
      ],
    });
    expect(found.get("a1")).toMatchObject({ otherPlayerId: "c1", tournamentId: "tC" });
  });

  it("a cycle of links ends (A → B → A) without a hit when nobody is active", () => {
    const found = findActiveElsewhere({
      rows: [person("a1")],
      others: [],
      links: [
        { sourcePlayerId: "a1", targetPlayerId: "b1" },
        { sourcePlayerId: "b1", targetPlayerId: "a1" },
      ],
    });
    expect(found.size).toBe(0);
  });

  it("without a link: the moved-out identity rule (same FIDE id) finds the active row", () => {
    const found = findActiveElsewhere({
      rows: [person("a1", { fideId: "123" })],
      others: [other("x", "tB", { name: "Someone Else", fideId: "999" }), other("b1", "tB", { fideId: "123" })],
      links: [],
    });
    expect(found.get("a1")).toMatchObject({ otherPlayerId: "b1" });
  });

  it("a namesake without any shared id is not the same person", () => {
    const found = findActiveElsewhere({ rows: [person("a1")], others: [other("b1", "tB")], links: [] });
    expect(found.size).toBe(0);
  });

  it("a differing id means two people, even with the same name and account", () => {
    const found = findActiveElsewhere({
      rows: [person("a1", { userId: "u", fideId: "1" })],
      others: [other("b1", "tB", { userId: "u", fideId: "2" })],
      links: [],
    });
    expect(found.size).toBe(0);
  });
});

describe("loadActiveElsewhere", () => {
  function client(opts: { eventId: string | null; rows?: unknown[]; others?: unknown[]; audits?: unknown[] }) {
    return {
      tournament: {
        findUnique: vi.fn(async () => ({ eventId: opts.eventId })),
        findMany: vi.fn(async () => [
          { id: "tA", name: "Open A" },
          { id: "tB", name: "Open B" },
        ]),
      },
      player: {
        findMany: vi.fn(async (a: { where: { tournamentId: unknown } }) =>
          typeof a.where.tournamentId === "string" ? (opts.rows ?? []) : (opts.others ?? []),
        ),
      },
      tournamentAuditEvent: { findMany: vi.fn(async (_args: unknown) => opts.audits ?? []) },
    };
  }

  it("a tournament without an event: nothing to check, no further reads", async () => {
    const c = client({ eventId: null });
    expect((await loadActiveElsewhere(c as never, "tA")).size).toBe(0);
    expect(c.player.findMany).not.toHaveBeenCalled();
  });

  it("reads the withdrawn rows asked about, the active rows of the other tournaments and the move links of the event", async () => {
    const c = client({
      eventId: "e1",
      rows: [person("a1")],
      others: [{ ...person("b1"), tournamentId: "tB" }],
      audits: [{ payload: { meta: { moves: [{ sourcePlayerId: "a1", targetPlayerId: "b1", mode: "copied" }] } } }],
    });
    const found = await loadActiveElsewhere(c as never, "tA", { playerIds: ["a1"] });
    expect(found.get("a1")).toMatchObject({ otherPlayerId: "b1", tournamentId: "tB", tournamentName: "Open B" });
    expect(c.player.findMany.mock.calls[0][0]).toMatchObject({ where: { tournamentId: "tA", active: false, id: { in: ["a1"] } } });
    expect(c.player.findMany.mock.calls[1][0]).toMatchObject({ where: { tournamentId: { in: ["tB"] }, active: true } });
    expect(c.tournamentAuditEvent.findMany.mock.calls[0][0]).toMatchObject({
      where: { tournamentId: { in: ["tA", "tB"] }, type: "PLAYER_MOVED" },
    });
  });
});
