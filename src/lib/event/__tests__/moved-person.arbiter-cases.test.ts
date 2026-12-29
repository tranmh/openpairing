/**
 * Arbiter cases: one person, two rows in one event after a move
 * (moved-out.ts) and the reinstatement of a row whose person plays elsewhere
 * (active-elsewhere.ts). Expectations follow the module docs: strong ids
 * decide, an account / e-mail needs the same name, any differing id or birth
 * date means two people; in a person's event cluster exactly one row is not
 * moved out (the active one, or the latest withdrawn).
 */
import { describe, expect, it, vi } from "vitest";
import {
  countWithoutMovedOut,
  findMovedOutRows,
  isSamePerson,
  movedOutRowSql,
  type EventPlayerRow,
} from "../moved-out";
import {
  activeElsewhereBlock,
  alreadyInTargetBlock,
  findActiveElsewhere,
  loadActiveElsewhere,
  loadActiveInTarget,
  moveLinksFromAudits,
} from "../active-elsewhere";

const id = (over: Partial<EventPlayerRow> = {}) => ({
  name: "Anna Beispiel",
  birthDate: null,
  userId: null,
  fideId: null,
  nationalId: null,
  pkz: null,
  dwzIndex: null,
  email: null,
  ...over,
});

describe("isSamePerson — the identity rule", () => {
  it.each([
    ["same PKZ and DWZ index", { pkz: "C123", dwzIndex: 5 }, { pkz: "C123", dwzIndex: 5 }, true],
    ["same PKZ, other DWZ index → two people", { pkz: "C123", dwzIndex: 5 }, { pkz: "C123", dwzIndex: 6 }, false],
    ["same PKZ, DWZ index on one side only → no strong key, no account → not the same", { pkz: "C123", dwzIndex: 5 }, { pkz: "C123", dwzIndex: null }, false],
    ["DWZ index 0 is a value (not missing)", { pkz: "C1", dwzIndex: 0 }, { pkz: "C1", dwzIndex: 0 }, true],
    ["ids whitespace-only count as missing", { fideId: "  " }, { fideId: "  " }, false],
    ["FIDE ids equal after trimming", { fideId: " 4100018" }, { fideId: "4100018 " }, true],
    ["e-mail match is case-insensitive (with the same name)", { email: "Anna@Club.DE" }, { email: "anna@club.de " }, true],
    ["e-mail match with another name: two people (a family address)", { email: "fam@x.de" }, { email: "fam@x.de", name: "Ben Beispiel" }, false],
    ["account matches, e-mails differ: still the person (an e-mail is no id)", { userId: "u", email: "a@x" }, { userId: "u", email: "b@x" }, true],
    ["FIDE id equal, national id differs: two people", { fideId: "1", nationalId: "N1" }, { fideId: "1", nationalId: "N2" }, false],
    ["FIDE id equal, account differs: two people", { fideId: "1", userId: "u1" }, { fideId: "1", userId: "u2" }, false],
    ["FIDE id on one side only, same account and name: the person", { fideId: "1", userId: "u" }, { userId: "u" }, true],
    ["same account, names differ only by umlaut case", { userId: "u", name: "ÄRGER, ÖZIL" }, { userId: "u", name: "ärger, özil" }, true],
    ["same account, names differ by tabs / newlines", { userId: "u", name: "Anna\t Beispiel\n" }, { userId: "u" }, true],
    ["same account, both names empty: not enough", { userId: "u", name: "" }, { userId: "u", name: "  " }, false],
    ["nothing shared at all", {}, {}, false],
  ] as const)("%s", (_l, a, b, same) => {
    expect(isSamePerson(id(a), id(b))).toBe(same);
    // The rule is symmetric.
    expect(isSamePerson(id(b), id(a))).toBe(same);
  });

  it("a differing birth date overrides an equal FIDE id", () => {
    expect(
      isSamePerson(id({ fideId: "1", birthDate: new Date("2000-01-01") }), id({ fideId: "1", birthDate: new Date("2000-01-02") })),
    ).toBe(false);
  });

  it("a birth date on one side only is no contradiction", () => {
    expect(isSamePerson(id({ fideId: "1", birthDate: new Date("2000-01-01") }), id({ fideId: "1" }))).toBe(true);
  });
});

const ev = (over: Partial<EventPlayerRow> & { id: string }): EventPlayerRow => ({
  ...id({ fideId: "F1" }),
  active: true,
  tournamentId: "tA",
  eventId: "E",
  withdrawnAt: null,
  ...over,
});

describe("findMovedOutRows — corner cases", () => {
  it("A → B → C (two moves): A and B are moved out, both pointing at C", () => {
    const rows = [
      ev({ id: "a", tournamentId: "tA", active: false, withdrawnAt: new Date("2026-01-01") }),
      ev({ id: "b", tournamentId: "tB", active: false, withdrawnAt: new Date("2026-01-02") }),
      ev({ id: "c", tournamentId: "tC", active: true }),
    ];
    const out = findMovedOutRows(rows);
    expect([...out.keys()].sort()).toEqual(["a", "b"]);
    expect(out.get("a")?.id).toBe("c");
    expect(out.get("b")?.id).toBe("c");
    expect(countWithoutMovedOut(rows)).toBe(1);
  });

  it("everyone withdrawn, one without a withdrawal time: the dated (later) row counts", () => {
    const rows = [
      ev({ id: "a", tournamentId: "tA", active: false, withdrawnAt: null }),
      ev({ id: "b", tournamentId: "tB", active: false, withdrawnAt: new Date("2026-03-01") }),
    ];
    expect([...findMovedOutRows(rows).keys()]).toEqual(["a"]);
  });

  it("two withdrawn rows in the SAME tournament (a duplicate entry) are not moved out by each other", () => {
    const rows = [
      ev({ id: "a", tournamentId: "tA", active: false, withdrawnAt: new Date("2026-01-01") }),
      ev({ id: "b", tournamentId: "tA", active: false, withdrawnAt: new Date("2026-01-02") }),
    ];
    expect(findMovedOutRows(rows).size).toBe(0);
  });

  it("a withdrawn row and an active namesake WITHOUT a shared id: the withdrawn row still counts", () => {
    const rows = [
      ev({ id: "a", tournamentId: "tA", active: false, fideId: null }),
      ev({ id: "b", tournamentId: "tB", active: true, fideId: null }),
    ];
    expect(findMovedOutRows(rows).size).toBe(0);
  });

  it("rows of two events are judged per event", () => {
    const rows = [
      ev({ id: "a", eventId: "E1", tournamentId: "t1", active: false }),
      ev({ id: "b", eventId: "E2", tournamentId: "t2", active: true }),
    ];
    expect(findMovedOutRows(rows).size).toBe(0);
  });

  it("the same id passed twice is not its own keeper", () => {
    const r = ev({ id: "a", tournamentId: "tA", active: false });
    expect(findMovedOutRows([r, { ...r }]).size).toBe(0);
  });

  it("empty input: nothing moved out, count 0", () => {
    expect(findMovedOutRows([]).size).toBe(0);
    expect(countWithoutMovedOut([])).toBe(0);
  });

  // Invariant over seeded random events: per person, the rows that count are
  // max(1, number of active rows) — never 0, never a withdrawn one beside an active one.
  it("invariant: per person and event, max(1, #active) rows count (seeded random clusters)", () => {
    let seed = 20261215;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let trial = 0; trial < 200; trial++) {
      const persons = 1 + Math.floor(rand() * 4);
      const rows: EventPlayerRow[] = [];
      const byPerson = new Map<string, EventPlayerRow[]>();
      for (let p = 0; p < persons; p++) {
        const tCount = 1 + Math.floor(rand() * 4);
        for (let t = 0; t < tCount; t++) {
          const active = rand() < 0.3;
          const r = ev({
            id: `p${p}t${t}`,
            fideId: `F${p}`,
            name: `Person ${p}`,
            tournamentId: `t${t}`,
            active,
            withdrawnAt: active ? null : rand() < 0.2 ? null : new Date(2026, 0, 1 + Math.floor(rand() * 3)),
          });
          rows.push(r);
          byPerson.set(`F${p}`, [...(byPerson.get(`F${p}`) ?? []), r]);
        }
      }
      const out = findMovedOutRows(rows);
      for (const list of byPerson.values()) {
        const counting = list.filter((r) => !out.has(r.id));
        const actives = list.filter((r) => r.active !== false).length;
        expect(counting.length).toBe(Math.max(1, actives));
        if (actives > 0) expect(counting.every((r) => r.active !== false)).toBe(true);
        // A keeper is always a row of the same person in another tournament.
        for (const r of list) {
          const k = out.get(r.id);
          if (k) {
            expect(k.fideId).toBe(r.fideId);
            expect(k.tournamentId).not.toBe(r.tournamentId);
          }
        }
      }
    }
  });
});

describe("movedOutRowSql — the alias guard (aliases are spliced into SQL)", () => {
  it.each([
    ["p", "t", true],
    ["player_1", "tour_2", true],
    ["P", "t", false],
    ["1p", "t", false],
    ["p", 't"; DROP TABLE "Player', false],
    ["p.x", "t", false],
    ["", "t", false],
  ])("player %j, tournament %j → accepted %s", (p, t, ok) => {
    if (ok) expect(() => movedOutRowSql({ player: p, tournament: t })).not.toThrow();
    else expect(() => movedOutRowSql({ player: p, tournament: t })).toThrow(/bad alias/);
  });
});

describe("moveLinksFromAudits — reading the recorded moves", () => {
  it.each([
    ["no payloads", [], []],
    ["null / non-object payloads", [null, 3, "x"], []],
    ["moves not an array", [{ meta: { moves: { a: 1 } } }], []],
    ["a non-string id is skipped", [{ meta: { moves: [{ sourcePlayerId: 1, targetPlayerId: "b" }] } }], []],
    ["a null move entry is skipped", [{ meta: { moves: [null, { sourcePlayerId: "a", targetPlayerId: "b", mode: "copied" }] } }], [{ sourcePlayerId: "a", targetPlayerId: "b" }]],
    ["a reactivation links", [{ meta: { moves: [{ sourcePlayerId: "b", targetPlayerId: "a", mode: "reactivated" }] } }], [{ sourcePlayerId: "b", targetPlayerId: "a" }]],
    ["a re-point never links (even with distinct ids)", [{ meta: { moves: [{ sourcePlayerId: "a", targetPlayerId: "b", mode: "repointed" }] } }], []],
    ["same ids without a mode: no link", [{ meta: { moves: [{ sourcePlayerId: "a", targetPlayerId: "a" }] } }], []],
  ] as const)("%s", (_l, payloads, links) => {
    expect(moveLinksFromAudits(payloads as readonly unknown[])).toEqual(links);
  });
});

const other = (rowId: string, tournamentId: string, over: Partial<EventPlayerRow> = {}) => ({
  ...id(over),
  id: rowId,
  tournamentId,
  tournamentName: `Name ${tournamentId}`,
});

describe("findActiveElsewhere — corner cases", () => {
  it("the move link beats an identity match in another tournament", () => {
    const found = findActiveElsewhere({
      rows: [{ ...id({ fideId: "F" }), id: "a" }],
      others: [other("c", "tC", { fideId: "F" }), other("b", "tB", { name: "Renamed", fideId: null })],
      links: [{ sourcePlayerId: "a", targetPlayerId: "b" }],
    });
    expect(found.get("a")).toMatchObject({ otherPlayerId: "b", tournamentId: "tB", tournamentName: "Name tB" });
  });

  it("a link to a row no longer active: the identity rule still finds the person", () => {
    const found = findActiveElsewhere({
      rows: [{ ...id({ fideId: "F" }), id: "a" }],
      others: [other("c", "tC", { fideId: "F" })],
      links: [{ sourcePlayerId: "a", targetPlayerId: "gone" }],
    });
    expect(found.get("a")?.otherPlayerId).toBe("c");
  });

  it("a chain through a row that is active: the first active row reached counts", () => {
    const found = findActiveElsewhere({
      rows: [{ ...id(), id: "a" }],
      others: [other("b", "tB"), other("c", "tC")],
      links: [
        { sourcePlayerId: "a", targetPlayerId: "b" },
        { sourcePlayerId: "b", targetPlayerId: "c" },
      ],
    });
    expect(found.get("a")?.otherPlayerId).toBe("b");
  });

  it("several withdrawn rows: each found on its own", () => {
    const found = findActiveElsewhere({
      rows: [
        { ...id({ fideId: "1" }), id: "a1" },
        { ...id({ fideId: "2", name: "Ben" }), id: "a2" },
        { ...id({ fideId: "3", name: "Cem" }), id: "a3" },
      ],
      others: [other("b1", "tB", { fideId: "1" }), other("c2", "tC", { fideId: "2", name: "Ben" })],
      links: [],
    });
    expect([...found.keys()]).toEqual(["a1", "a2"]);
    expect(found.get("a2")?.tournamentId).toBe("tC");
  });

  it("nobody elsewhere: empty", () => {
    expect(findActiveElsewhere({ rows: [{ ...id(), id: "a" }], others: [], links: [] }).size).toBe(0);
  });
});

describe("the blocks the arbiter reads", () => {
  const f = (playerId: string, name: string, tournamentId: string, tournamentName: string) => ({
    playerId,
    name,
    otherPlayerId: `o-${playerId}`,
    tournamentId,
    tournamentName,
  });

  it("PLAYER_ACTIVE_ELSEWHERE lists each person with their tournament; the way out names the first", () => {
    const b = activeElsewhereBlock([f("a", "Anna", "tB", "Blitz"), f("c", "Cem", "tC", "Senioren")]);
    expect(b.code).toBe("PLAYER_ACTIVE_ELSEWHERE");
    expect(b.params).toEqual({ list: "Anna (Blitz), Cem (Senioren)", name: "Anna", tournament: "Blitz" });
    expect(b.workaroundParams).toEqual({ moveBackInstead: { tournamentId: "tB", name: "Anna", tournament: "Blitz" } });
  });

  it("MOVE_ALREADY_IN_TARGET lists the names only and opens the target's players", () => {
    const b = alreadyInTargetBlock([f("a", "Anna", "tB", "Blitz"), f("c", "Cem", "tB", "Blitz")]);
    expect(b.params).toEqual({ list: "Anna, Cem", target: "Blitz" });
    expect(b.workaroundParams).toEqual({ openPlayers: { tournamentId: "tB" } });
    expect(b.error).toEqual({ ns: "blocks", key: "reason.MOVE_ALREADY_IN_TARGET", params: b.params });
  });
});

describe("loadActiveElsewhere / loadActiveInTarget — what they read", () => {
  it("loadActiveElsewhere with an empty id list reads nothing", async () => {
    const c = { tournament: { findUnique: vi.fn(), findMany: vi.fn() }, player: { findMany: vi.fn() }, tournamentAuditEvent: { findMany: vi.fn() } };
    expect((await loadActiveElsewhere(c as never, "tA", { playerIds: [] })).size).toBe(0);
    expect(c.tournament.findUnique).not.toHaveBeenCalled();
  });

  it("loadActiveElsewhere: the only tournament of its event has nobody elsewhere (no player read)", async () => {
    const c = {
      tournament: { findUnique: vi.fn(async () => ({ eventId: "E" })), findMany: vi.fn(async () => [{ id: "tA", name: "A" }]) },
      player: { findMany: vi.fn() },
      tournamentAuditEvent: { findMany: vi.fn() },
    };
    expect((await loadActiveElsewhere(c as never, "tA")).size).toBe(0);
    expect(c.player.findMany).not.toHaveBeenCalled();
  });

  it("loadActiveElsewhere: no withdrawn row → no read of the others or the audits", async () => {
    const c = {
      tournament: {
        findUnique: vi.fn(async () => ({ eventId: "E" })),
        findMany: vi.fn(async () => [
          { id: "tA", name: "A" },
          { id: "tB", name: "B" },
        ]),
      },
      player: { findMany: vi.fn(async () => []) },
      tournamentAuditEvent: { findMany: vi.fn() },
    };
    expect((await loadActiveElsewhere(c as never, "tA")).size).toBe(0);
    expect(c.player.findMany).toHaveBeenCalledTimes(1);
    expect(c.tournamentAuditEvent.findMany).not.toHaveBeenCalled();
  });

  it("loadActiveInTarget: a double-click repeat finds the copy through the move link and names the target", async () => {
    const c = {
      player: {
        findMany: vi.fn(async (a: { where: { active: boolean } }) =>
          a.where.active === false
            ? [{ ...id({ name: "Nur Name" }), id: "a1" }]
            : [{ ...id({ name: "Nur Name" }), id: "b9", tournamentId: "tB", tournament: { name: "B-Turnier" } }],
        ),
      },
      tournamentAuditEvent: {
        findMany: vi.fn(async () => [{ payload: { meta: { moves: [{ sourcePlayerId: "a1", targetPlayerId: "b9", mode: "copied" }] } } }]),
      },
    };
    const found = await loadActiveInTarget(c as never, { sourceTournamentId: "tA", targetTournamentId: "tB", playerIds: ["a1"] });
    expect(found.get("a1")).toEqual({ playerId: "a1", name: "Nur Name", otherPlayerId: "b9", tournamentId: "tB", tournamentName: "B-Turnier" });
  });

  it("loadActiveInTarget: no ids → no reads; no withdrawn mover → one read only", async () => {
    const c = { player: { findMany: vi.fn(async () => []) }, tournamentAuditEvent: { findMany: vi.fn() } };
    expect((await loadActiveInTarget(c as never, { sourceTournamentId: "a", targetTournamentId: "b", playerIds: [] })).size).toBe(0);
    expect(c.player.findMany).not.toHaveBeenCalled();
    expect((await loadActiveInTarget(c as never, { sourceTournamentId: "a", targetTournamentId: "b", playerIds: ["x"] })).size).toBe(0);
    expect(c.player.findMany).toHaveBeenCalledTimes(1);
    expect(c.tournamentAuditEvent.findMany).not.toHaveBeenCalled();
  });
});
