/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { tournamentAuditEvent: { findMany: vi.fn() } },
}));

import { db } from "@/lib/db";
import {
  parseAuditQuery,
  encodeCursor,
  listAuditEvents,
  AUDIT_PAGE_LIMIT,
  AUDIT_MAX_LIMIT,
} from "@/lib/audit/query";

const findMany = vi.mocked(db.tournamentAuditEvent.findMany);

describe("parseAuditQuery", () => {
  function p(qs: string) {
    return parseAuditQuery(new URLSearchParams(qs));
  }

  test("parses empty params to all-undefined", () => {
    expect(p("")).toEqual({
      severity: undefined,
      actorKind: undefined,
      actorUserId: undefined,
      entityType: undefined,
      entityId: undefined,
      from: undefined,
      to: undefined,
      cursor: undefined,
      limit: undefined,
    });
  });

  test("parses comma-separated severity list, dropping unknown values", () => {
    const q = p("severity=NOTICE,CRITICAL,BOGUS");
    expect(q.severity).toEqual(["NOTICE", "CRITICAL"]);
  });

  test("returns undefined for severity when only unknowns are passed", () => {
    expect(p("severity=BOGUS").severity).toBeUndefined();
  });

  test("parses actorKind list", () => {
    expect(p("actorKind=USER,SYSTEM").actorKind).toEqual(["USER", "SYSTEM"]);
  });

  test("parses entity filters and actorUserId", () => {
    const q = p("entityType=player&entityId=p1&actorUserId=u9");
    expect(q.entityType).toBe("player");
    expect(q.entityId).toBe("p1");
    expect(q.actorUserId).toBe("u9");
  });

  test("parses ISO date range; drops invalid dates silently", () => {
    const q = p("from=2026-05-01T00:00:00Z&to=junk");
    expect(q.from?.toISOString()).toBe("2026-05-01T00:00:00.000Z");
    expect(q.to).toBeUndefined();
  });

  test("parses cursor in 'iso|id' shape; drops malformed", () => {
    const q = p("cursor=2026-05-01T10:00:00Z|abc");
    expect(q.cursor?.id).toBe("abc");
    expect(q.cursor?.createdAt.toISOString()).toBe("2026-05-01T10:00:00.000Z");

    expect(p("cursor=junk").cursor).toBeUndefined();
    expect(p("cursor=2026-05-01T00:00:00Z").cursor).toBeUndefined();
  });

  test("parses limit as number", () => {
    expect(p("limit=20").limit).toBe(20);
  });
});

describe("encodeCursor", () => {
  test("formats as 'iso|id' for round-trip with parseAuditQuery", () => {
    const encoded = encodeCursor({ createdAt: "2026-05-01T10:00:00.000Z", id: "ev1" });
    expect(encoded).toBe("2026-05-01T10:00:00.000Z|ev1");
    const round = parseAuditQuery(new URLSearchParams(`cursor=${encoded}`));
    expect(round.cursor?.id).toBe("ev1");
    expect(round.cursor?.createdAt.toISOString()).toBe("2026-05-01T10:00:00.000Z");
  });

  test("returns null for null input", () => {
    expect(encodeCursor(null)).toBeNull();
  });
});

describe("listAuditEvents (db mocked)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([]);
  });

  test("scopes the where clause to the tournament and orders newest-first with an id tiebreaker", async () => {
    await listAuditEvents({ tournamentId: "t1" });

    const arg = findMany.mock.calls[0][0] as {
      where: { tournamentId: string };
      orderBy: unknown;
      include: unknown;
    };
    expect(arg.where.tournamentId).toBe("t1");
    expect(arg.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
    expect(arg.include).toEqual({ actor: { select: { id: true, name: true, email: true } } });
  });

  test("applies every optional filter only when provided", async () => {
    await listAuditEvents({
      tournamentId: "t1",
      severity: ["CRITICAL"],
      actorKind: ["USER"],
      actorUserId: "u1",
      entityType: "player",
      entityId: "p1",
      type: ["PLAYER_ADDED"],
      from: new Date("2026-01-01"),
      to: new Date("2026-02-01"),
    });

    const arg = findMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(arg.where).toMatchObject({
      tournamentId: "t1",
      severity: { in: ["CRITICAL"] },
      actorKind: { in: ["USER"] },
      actorUserId: "u1",
      entityType: "player",
      entityId: "p1",
      type: { in: ["PLAYER_ADDED"] },
      createdAt: { gte: new Date("2026-01-01"), lte: new Date("2026-02-01") },
    });
  });

  test("omits filters that were not supplied (no empty-array/undefined leakage into the where clause)", async () => {
    await listAuditEvents({ tournamentId: "t1" });

    const arg = findMany.mock.calls[0][0] as { where: Record<string, unknown> };
    for (const key of ["severity", "actorKind", "actorUserId", "entityType", "entityId", "type", "createdAt"]) {
      expect(arg.where).not.toHaveProperty(key);
    }
  });

  test("publicOnly restricts `type` to the registry's publicVisible set when no explicit type filter is given", async () => {
    await listAuditEvents({ tournamentId: "t1", publicOnly: true });

    const arg = findMany.mock.calls[0][0] as { where: { type: { in: string[] } } };
    expect(arg.where.type.in).toContain("ROUND_GENERATED"); // publicVisible: true
    expect(arg.where.type.in).not.toContain("COLLABORATOR_ADDED"); // publicVisible: false
  });

  test("publicOnly leaves out a captain report's entries, corrections and disputes (entity teamPairing) — team leagues, final review B1", async () => {
    await listAuditEvents({ tournamentId: "t1", publicOnly: true });
    const arg = findMany.mock.calls[0][0] as { where: { AND: unknown[] } };
    expect(arg.where.AND).toContainEqual({
      OR: [{ entityType: null }, { entityType: { not: "teamPairing" } }, { type: { notIn: ["RESULT_ENTERED", "RESULT_OVERRIDDEN", "DISPUTE_OPENED"] } }],
    });
    findMany.mockClear();
    await listAuditEvents({ tournamentId: "t1" });
    expect((findMany.mock.calls[0][0] as { where: Record<string, unknown> }).where).not.toHaveProperty("AND");
  });

  test("publicOnly does not override an explicit `type` filter", async () => {
    await listAuditEvents({ tournamentId: "t1", publicOnly: true, type: ["COLLABORATOR_ADDED"] });

    const arg = findMany.mock.calls[0][0] as { where: { type: { in: string[] } } };
    // Caller's explicit filter wins even though COLLABORATOR_ADDED isn't publicVisible —
    // publicOnly only fills in a default, it never narrows an existing filter.
    expect(arg.where.type).toEqual({ in: ["COLLABORATOR_ADDED"] });
  });

  test("defaults to AUDIT_PAGE_LIMIT and requests one extra row to detect more pages", async () => {
    await listAuditEvents({ tournamentId: "t1" });
    const arg = findMany.mock.calls[0][0] as { take: number };
    expect(arg.take).toBe(AUDIT_PAGE_LIMIT + 1);
  });

  test("clamps an oversized limit to AUDIT_MAX_LIMIT", async () => {
    await listAuditEvents({ tournamentId: "t1", limit: 10_000 });
    const arg = findMany.mock.calls[0][0] as { take: number };
    expect(arg.take).toBe(AUDIT_MAX_LIMIT + 1);
  });

  test("hasMore/nextCursor: strips the lookahead row and derives the cursor from the last kept item", async () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({
      id: `e${i}`,
      createdAt: new Date(`2026-05-0${3 - i}T00:00:00Z`),
    }));
    findMany.mockResolvedValueOnce(rows as never);

    const { items, nextCursor } = await listAuditEvents({ tournamentId: "t1", limit: 2 });

    expect(items).toHaveLength(2); // the 3rd (lookahead) row is stripped
    expect(items.map((r) => r.id)).toEqual(["e0", "e1"]);
    expect(nextCursor).toEqual({ createdAt: "2026-05-02T00:00:00.000Z", id: "e1" });
  });

  test("no lookahead row present → hasMore is false and nextCursor is null", async () => {
    const rows = [{ id: "e0", createdAt: new Date("2026-05-01T00:00:00Z") }];
    findMany.mockResolvedValueOnce(rows as never);

    const { items, nextCursor } = await listAuditEvents({ tournamentId: "t1", limit: 5 });

    expect(items).toHaveLength(1);
    expect(nextCursor).toBeNull();
  });

  test("cursor filter requires rows strictly older than (createdAt, id) on the desc ordering", async () => {
    const cursor = { createdAt: new Date("2026-05-01T10:00:00Z"), id: "cursor-id" };
    await listAuditEvents({ tournamentId: "t1", cursor });

    const arg = findMany.mock.calls[0][0] as {
      where: { AND: { OR: Record<string, unknown>[] }[] };
    };
    expect(arg.where.AND).toEqual([
      {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { AND: [{ createdAt: cursor.createdAt }, { id: { lt: cursor.id } }] },
        ],
      },
    ]);
  });
});
