/**
 * Characterization of the FIDE-mode rules of POST /api/tournaments (the
 * create route, src/app/api/tournaments/route.ts), which Issue 3 moves into
 * src/lib/tournament-settings/fide-mode-rules.ts together with the settings
 * PUT's (docs/plans/entropy-refactoring-round-2.md), plus the create's writes
 * they guard.
 *
 * Type variants: the route rules only run for fideMode ACTIVE / REVOKED; the
 * form schema refuses ACTIVE on any type but SWISS first (ROUND_ROBIN and
 * SWISS_TEAM pinned as the individual / team representatives). A plain
 * create (fideMode NONE) is pinned for SWISS and KNOCKOUT_TEAM (a type with
 * its own defaults and recommended tiebreaks).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());

import { characterize, linesOf, resetWorld, session, world } from "./harness";
import { seedUsers } from "./tournament-fixtures";
import { tournamentDefaults } from "@/lib/validations/tournament";
import { POST } from "../../../route";

const create = (body: Record<string, unknown>) =>
  characterize(POST, {
    method: "POST",
    url: "/api/tournaments",
    // The wizard sends the form defaults with the user's values over them.
    body: { ...tournamentDefaults, name: "Spring Open", type: "SWISS", rounds: 5, publicSlug: "spring-open", ...body },
    params: {},
  });

beforeEach(() => {
  resetWorld();
  seedUsers();
});

describe("POST /api/tournaments — FIDE mode rules", () => {
  test("ACTIVE on a Dutch Swiss: created (tournament, tiebreaks, implicit stage)", async () => {
    const res = await create({ fideMode: "ACTIVE" });
    expect(res.status).toBe(201);
    expect(world.rows("tournament")[0].fideMode).toBe("ACTIVE");
    expect(res).toMatchSnapshot();
  });

  test("ACTIVE with BAKU acceleration and DUTCH named: created", async () => {
    const res = await create({ fideMode: "ACTIVE", pairingAlgorithm: "DUTCH", accelerationType: "BAKU" });
    expect(res.status).toBe(201);
  });

  test("REVOKED can never be created: 400 fideModeRevokedPermanent, nothing written", async () => {
    const res = await create({ fideMode: "REVOKED" });
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(world.rows("tournament")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test.each([
    ["Burstein pairing", { pairingAlgorithm: "BURSTEIN" }],
    ["club protection", { clubProtection: true }],
    ["STANDARD acceleration", { accelerationType: "STANDARD" }],
  ])("ACTIVE refused (%s): 400 fideModeEnableRequirements, nothing written", async (_n, body) => {
    const res = await create({ fideMode: "ACTIVE", ...body });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "tournamentApi.fideModeEnableRequirements" });
    expect(res.log).toEqual([]);
  });

  test.each(["ROUND_ROBIN", "SWISS_TEAM"])("ACTIVE on %s: the form schema refuses (400 validationFailed + details)", async (type) => {
    const res = await create({ fideMode: "ACTIVE", type });
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("the FIDE rules run before the event check (a foreign event + REVOKED: 400, not 403)", async () => {
    const res = await create({ fideMode: "REVOKED", eventId: "e2" });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/tournaments — the guarded writes", () => {
  test.each([
    ["SWISS", {}],
    ["KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" }],
  ])("%s without FIDE mode: created", async (type, extra) => {
    const res = await create({ type, ...extra });
    expect(res.status).toBe(201);
    expect(res).toMatchSnapshot();
  });

  test("a foreign event: 403 eventNotOwned, nothing written", async () => {
    const res = await create({ eventId: "e2" });
    expect(res.status).toBe(403);
    expect(res.log).toEqual([]);
  });

  test("a chief arbiter: the alias is recorded after the stage", async () => {
    const res = await create({ chiefArbiter: "Erika Musterfrau" });
    expect(linesOf(res.log, "db.arbiterAlias")).toHaveLength(1);
    expect(res).toMatchSnapshot();
  });

  test("an unknown role may not create: 403", async () => {
    session.userId = "u3";
    const res = await create({});
    expect(res.status).toBe(403);
    expect(res.log).toEqual([]);
  });
});

describe("POST /api/tournaments — duplicate publicSlug", () => {
  test("a slug another tournament holds: 409 PUBLIC_SLUG_TAKEN, no alert, nothing created", async () => {
    world.seed("tournament", [{ id: "t9", name: "Other", publicSlug: "spring-open", createdById: "u2" }]);
    const res = await create({});
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "apiError.slugAlreadyInUse", code: "PUBLIC_SLUG_TAKEN" });
    expect(linesOf(res.log, "notifyAdmin")).toEqual([]);
    expect(world.rows("tournament").map((t) => t.id)).toEqual(["t9"]);
  });
});
