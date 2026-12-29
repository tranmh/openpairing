/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * POST /api/tournaments (collection create) — previously untested handler.
 * Runs the REAL auth-helpers (requireArbiterOrAdmin + assertEventAttachable;
 * only @/lib/auth and @/lib/db mocked):
 *
 *   - role gate: 401 / 403 for the non-manage tiers
 *   - Zod-invalid body → 400 { error: validationFailed, details }, incl. a
 *     Date-unparseable dateFrom (BUG-006 route level for the CREATE path)
 *   - event attach: foreign ARBITER cannot attach to someone else's event,
 *     ADMIN can; nonexistent event → 404
 *   - default tiebreak seeding: individual vs team triples
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

vi.mock("@/lib/arbiter/upsert-alias", () => ({
  upsertArbiterAlias: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    event: { findUnique: vi.fn() },
    tournament: { create: vi.fn(), findMany: vi.fn() },
    tiebreakConfig: { createMany: vi.fn() },
    // Stage pipeline: creation materializes the implicit stage 0 synchronously
    // (docs/plans/multi-stage-pipeline.md — the rounds-route self-heal stays as
    // the safety net for copy/split/restore/import).
    stage: { count: vi.fn(), create: vi.fn() },
    stageSlot: { createMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    round: { updateMany: vi.fn() },
    // lockTournamentRounds before the implicit stage stamps the rounds.
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";

const mockAuth = vi.mocked(auth);
const mockUserFindUnique = vi.mocked(db.user.findUnique);
const mockEventFindUnique = vi.mocked(db.event.findUnique);
const mockTournamentCreate = vi.mocked(db.tournament.create);
const mockTiebreakCreateMany = vi.mocked(db.tiebreakConfig.createMany);

type MockResponse = { status: number; body: Record<string, unknown> };

function loginAs(role: string, id = "caller-id") {
  mockAuth.mockResolvedValue({ user: { id, role, email: "c@x", name: "C" } } as never);
  mockUserFindUnique.mockResolvedValue({ id, role, email: "c@x", name: "C" } as never);
}

function jsonRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as unknown as Request;
}

import { getTranslations } from "next-intl/server";
import { bundleTranslator } from "@/test/bundle-translator";
import deBundle from "../../../../../messages/de.json";
import enBundle from "../../../../../messages/en.json";

async function callPost(body: unknown): Promise<MockResponse> {
  const { POST } = await import("../route");
  return (await POST(jsonRequest(body))) as unknown as MockResponse;
}

const VALID_BODY = {
  name: "Open 2026",
  type: "SWISS",
  timeControlType: "STANDARD",
  rounds: 5,
  sortingDisplay: "NAT_THEN_INT_RATING",
  colorForHome: "WHITE",
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
};

const mockStageCount = vi.mocked(db.stage.count);
const mockStageCreate = vi.mocked(db.stage.create);
const mockStageSlotCreateMany = vi.mocked(db.stageSlot.createMany);
const mockTransaction = vi.mocked(db.$transaction);

beforeEach(() => {
  vi.clearAllMocks();
  loginAs("ARBITER", "caller-id");
  mockEventFindUnique.mockResolvedValue(null as never);
  // `status` is a Prisma column default, so the real create() returns it even
  // though the route never sends it — the implicit-stage mirror reads it.
  mockTournamentCreate.mockImplementation(((args: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: "t-new", status: "SETUP", ...args.data })) as never);
  mockTiebreakCreateMany.mockResolvedValue({ count: 3 } as never);
  mockStageCount.mockResolvedValue(0 as never);
  mockStageCreate.mockImplementation(((args: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: "stage-new", ...args.data })) as never);
  vi.mocked(db.player.findMany).mockResolvedValue([] as never);
  vi.mocked(db.team.findMany).mockResolvedValue([] as never);
  vi.mocked(db.round.updateMany).mockResolvedValue({ count: 0 } as never);
  mockTransaction.mockImplementation(((cb: (tx: unknown) => Promise<unknown>) =>
    cb(db)) as never);
});

describe("role gate (real requireArbiterOrAdmin)", () => {
  test("unauthenticated → 401 unauthorized", async () => {
    mockAuth.mockResolvedValue(null as never);
    const res = await callPost(VALID_BODY);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "unauthorized" });
  });

  test.each(["PLAYER", "VIEWER"])("%s → 403 forbidden, nothing created", async (role) => {
    loginAs(role);
    const res = await callPost(VALID_BODY);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "forbidden" });
    expect(mockTournamentCreate).not.toHaveBeenCalled();
  });
});

describe("validation", () => {
  test("missing name → 400 { error: validationFailed, details }", async () => {
    const res = await callPost({ ...VALID_BODY, name: undefined });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(res.body.details).toBeDefined();
    expect(mockTournamentCreate).not.toHaveBeenCalled();
  });

  test("Date-unparseable dateFrom → 400, not 500 (BUG-006 route level on CREATE)", async () => {
    const res = await callPost({ ...VALID_BODY, dateFrom: "not a date at all" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(mockTournamentCreate).not.toHaveBeenCalled();
  });

  test("JSON null body → 400, not 500", async () => {
    const res = await callPost(null);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
  });

  test("Zod failure details is the issues array", async () => {
    const res = await callPost({ ...VALID_BODY, name: undefined });
    expect(res.status).toBe(400);
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("malformed JSON body → 400 invalidJson, nothing created", async () => {
    const { POST } = await import("../route");
    const malformed = {
      json: () => Promise.reject(new SyntaxError("Unexpected token")),
    } as unknown as Request;
    const res = (await POST(malformed)) as unknown as MockResponse;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(mockTournamentCreate).not.toHaveBeenCalled();
  });
});

describe("unexpected errors", () => {
  test("a DB failure → 500 internalServerError with an admin alert", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockTournamentCreate.mockRejectedValueOnce(new Error("db down"));
    const res = await callPost(VALID_BODY);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ route: "POST /api/tournaments", status: 500 }),
      }),
    );
    spy.mockRestore();
  });
});

describe("event attach (real assertEventAttachable)", () => {
  test("nonexistent event → 404 eventNotFound, nothing created", async () => {
    const res = await callPost({ ...VALID_BODY, eventId: "ghost-event" });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "eventNotFound" });
    expect(mockTournamentCreate).not.toHaveBeenCalled();
  });

  test("foreign ARBITER cannot attach to someone else's event → 403 eventNotOwned", async () => {
    mockEventFindUnique.mockResolvedValue({ createdById: "someone-else" } as never);
    const res = await callPost({ ...VALID_BODY, eventId: "event-1" });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "eventNotOwned" });
    expect(mockTournamentCreate).not.toHaveBeenCalled();
  });

  test("event owner attaches fine (201)", async () => {
    mockEventFindUnique.mockResolvedValue({ createdById: "caller-id" } as never);
    const res = await callPost({ ...VALID_BODY, eventId: "event-1" });
    expect(res.status).toBe(201);
  });

  test("ADMIN attaches to anyone's event (201)", async () => {
    loginAs("ADMIN", "admin-id");
    mockEventFindUnique.mockResolvedValue({ createdById: "someone-else" } as never);
    const res = await callPost({ ...VALID_BODY, eventId: "event-1" });
    expect(res.status).toBe(201);
  });
});

describe("team leagues: the division above (review finding 4)", () => {
  const DIVISION = { ...VALID_BODY, type: "RR_TEAM", boardCount: 4, pairingsAccordingTo: "MATCH_POINTS_2_1_0", eventId: "season-1" };

  test("an unknown parent id → 400 divisionParentNotInSeason, nothing created (no FK 500)", async () => {
    mockEventFindUnique.mockResolvedValue({ createdById: "caller-id" } as never);
    vi.mocked(db.tournament.findMany).mockResolvedValue([{ id: "ol", type: "RR_TEAM", parentDivisionId: null }] as never);
    const res = await callPost({ ...DIVISION, parentDivisionId: "ghost" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "divisionParentNotInSeason" });
    expect(mockTournamentCreate).not.toHaveBeenCalled();
  });

  test("another organizer's tournament (not in this season) as the parent → 400", async () => {
    mockEventFindUnique.mockResolvedValue({ createdById: "caller-id" } as never);
    // The season's divisions: the foreign tournament is not among them.
    vi.mocked(db.tournament.findMany).mockResolvedValue([{ id: "ol", type: "RR_TEAM", parentDivisionId: null }] as never);
    const res = await callPost({ ...DIVISION, parentDivisionId: "foreign-division" });
    expect(res.status).toBe(400);
    expect(vi.mocked(db.tournament.findMany).mock.calls[0]![0]).toMatchObject({ where: { eventId: "season-1" } });
  });

  test("a division of the same season → 201; a parent deleted before the insert (FK) → 400", async () => {
    mockEventFindUnique.mockResolvedValue({ createdById: "caller-id" } as never);
    vi.mocked(db.tournament.findMany).mockResolvedValue([{ id: "ol", type: "RR_TEAM", parentDivisionId: null }] as never);
    expect((await callPost({ ...DIVISION, parentDivisionId: "ol" })).status).toBe(201);

    mockTournamentCreate.mockRejectedValueOnce(
      Object.assign(new Error("fk"), { code: "P2003", meta: { field_name: "Tournament_parentDivisionId_fkey (index)" } }) as never,
    );
    const raced = await callPost({ ...DIVISION, parentDivisionId: "ol" });
    expect(raced.status).toBe(400);
    expect(raced.body).toMatchObject({ error: "divisionParentNotInSeason" });
  });
});

describe("creation + default tiebreak seeding", () => {
  test("SWISS create → 201, createdById = caller, individual tiebreak triple", async () => {
    const res = await callPost(VALID_BODY);
    expect(res.status).toBe(201);
    expect(mockTournamentCreate.mock.calls[0]![0]).toMatchObject({
      data: { createdById: "caller-id", type: "SWISS" },
    });
    expect(mockTiebreakCreateMany).toHaveBeenCalledWith({
      data: [
        { tournamentId: "t-new", tiebreakType: "POINTS", priority: 1 },
        { tournamentId: "t-new", tiebreakType: "BUCHHOLZ", priority: 2 },
        { tournamentId: "t-new", tiebreakType: "SONNEBORN_BERGER", priority: 3 },
      ],
    });
  });

  describe("the implicit stage's name is localized", () => {
    const BUNDLES = { en: enBundle, de: deBundle } as Record<string, Record<string, unknown>>;
    beforeEach(() => {
      // Request (cookie) locale en; an explicit { locale } picks that bundle.
      vi.mocked(getTranslations).mockImplementation((async (arg?: string | { locale: string; namespace?: string }) =>
        typeof arg === "object"
          ? bundleTranslator(BUNDLES[arg.locale], arg.namespace)
          : (key: string, values?: Record<string, string>) => {
              try {
                return bundleTranslator(BUNDLES.en, arg)(key, values);
              } catch {
                return key;
              }
            }) as never);
    });
    afterEach(() => {
      vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);
    });
    const stageName = () =>
      (mockStageCreate.mock.calls[0]?.[0] as { data: { name: string } } | undefined)?.data.name;

    test("an English creator gets an English stage name", async () => {
      const res = await callPost(VALID_BODY);
      expect(res.status).toBe(201);
      expect(stageName()).toBe("Main stage");
    });

    test("x-openpairing-name-locale de → the backfill's \"Hauptrunde\"", async () => {
      const { POST } = await import("../route");
      const request = {
        json: () => Promise.resolve(VALID_BODY),
        headers: new Headers({ "x-openpairing-name-locale": "de" }),
      } as unknown as Request;
      await POST(request);
      expect(stageName()).toBe("Hauptrunde");
    });
  });

  test("creates the implicit stage 0 (index 0, system = type, mirrored status)", async () => {
    // A German request: the stage keeps the backfill's name.
    vi.mocked(getTranslations).mockImplementation((async (ns?: string) =>
      ns === "stages"
        ? bundleTranslator(deBundle as Record<string, unknown>, "stages")
        : (key: string) => key) as never);
    const res = await callPost(VALID_BODY);
    expect(res.status).toBe(201);
    expect(mockStageCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tournamentId: "t-new",
        index: 0,
        name: "Hauptrunde",
        pairingSystem: "SWISS",
        status: "PENDING",
        rounds: 5,
        config: {},
        isPlayoff: false,
      }),
    });
    // Fresh tournament: no players yet, so no slots.
    expect(mockStageSlotCreateMany).not.toHaveBeenCalled();
    vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);
  });

  test("a failing stage materialization does not fail the creation (self-heal takes over)", async () => {
    mockTransaction.mockRejectedValue(new Error("db hiccup") as never);
    const res = await callPost(VALID_BODY);
    expect(res.status).toBe(201);
  });

  test("SWISS_TEAM create seeds the TEAM tiebreak triple instead", async () => {
    const res = await callPost({ ...VALID_BODY, type: "SWISS_TEAM" });
    expect(res.status).toBe(201);
    expect(mockTiebreakCreateMany).toHaveBeenCalledWith({
      data: [
        { tournamentId: "t-new", tiebreakType: "TEAM_MATCH_POINTS", priority: 1 },
        { tournamentId: "t-new", tiebreakType: "TEAM_GAME_POINTS", priority: 2 },
        { tournamentId: "t-new", tiebreakType: "TEAM_BUCHHOLZ", priority: 3 },
      ],
    });
  });
});
