/**
 * The checkout lock over EVERY mutating route of a tournament, by behaviour
 * (docs/plans/offline-single-binary.md, Phase 3a, "Writer table"): the routes
 * are enumerated from the MCP catalogue (`API_CATALOG` + `EXCLUDED_ROUTES`,
 * pinned against the route files on disk by its completeness test), and each
 * is called in-process on a checked-out, published tournament:
 *
 * - an arbiter route answers 409 TOURNAMENT_CHECKED_OUT (an explained block,
 *   not acknowledgeable) unless `ARBITER_ROUTE_EXCEPTIONS` lists it;
 * - a portal route must be listed in `PORTAL_ROUTE_RULES`: "blocked" answers
 *   409 TOURNAMENT_CHECKED_OUT ("run on site"), "allowed" / "notApplicable"
 *   never does;
 * - a player move INTO a checked-out tournament is refused too.
 *
 * A new route fails here until it is blocked or classified with its reason.
 * Runs only under `npm run test:integration` with DATABASE_URL set to a
 * throwaway database with the migrations applied.
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const session = { user: { id: "", role: "ADMIN" } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.user.id ? { ...session, expires: "2099-01-01" } : null)) }));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn, updateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} })),
}));
vi.mock("@/lib/app-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-settings")>()),
  resolveSetting: vi.fn(async (key: string) => key === "offline.syncEnabled"),
}));

import { db } from "@/lib/db";
import { API_CATALOG, EXCLUDED_ROUTES } from "@/lib/mcp/api-catalog";
import { isMutatingMethod } from "@/lib/api-token/scope";
import { ARBITER_PREFIX, ARBITER_ROUTE_EXCEPTIONS, PORTAL_PREFIX, PORTAL_ROUTE_RULES } from "../checkout-routes";
import { checkoutTx } from "../checkout";
import { buildBackupJson } from "@/lib/backup";
import { callRoute, inProcessDriver, resolveRoute } from "./helpers/in-process-api";
import { TournamentBuilder } from "../../../../e2e/data/tournament-builder";
import { generatePlayers } from "../../../../e2e/data/player-builder";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-sync-routes-${Date.now()}`;
const driver = inProcessDriver();
const created: string[] = [];
const METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;

/** Every mutating (method, template) under a tournament, from the catalogue. */
async function mutatingRoutes(): Promise<{ method: string; path: string }[]> {
  const out = new Map<string, { method: string; path: string }>();
  const add = (method: string, path: string) => out.set(`${method} ${path}`, { method, path });
  const inScope = (path: string) => path === "/api/tournaments/{id}" || path.startsWith(ARBITER_PREFIX) || path.startsWith(PORTAL_PREFIX);
  for (const e of API_CATALOG) if (isMutatingMethod(e.method) && inScope(e.path)) add(e.method, e.path);
  for (const e of EXCLUDED_ROUTES) {
    if (!inScope(e.path)) continue;
    if (e.method) {
      if (isMutatingMethod(e.method)) add(e.method, e.path);
      continue;
    }
    // Every exported method of the route file.
    const { file } = resolveRoute(e.path.replace(/\{(\w+)\}/g, "x"));
    const mod = (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
    for (const m of METHODS) if (typeof mod[m] === "function") add(m, e.path);
  }
  return [...out.values()].sort((a, b) => `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`));
}

describe.skipIf(!haveDb)("the checkout lock over every mutating tournament route", () => {
  let tid = "";
  let slug = "";
  let other = "";
  const BODIES: Record<string, () => unknown> = {
    "POST /api/tournaments/{id}/players/move": () => ({ destinationTournamentId: other, playerIds: ["zzunknown0000000000000000"] }),
  };

  // Nothing written: the whole tournament (backup with row ids, the sync
  // columns) is the same after the sweep (finding 53).
  const state = async () => {
    const { exportedAt: _e, ...rest } = (await buildBackupJson(tid, { syncIds: true })) as unknown as Record<string, unknown>;
    void _e;
    const lock = await db.tournament.findUniqueOrThrow({
      where: { id: tid },
      select: { checkedOutAt: true, checkedOutById: true, syncRevision: true, syncState: true, updatedAt: true },
    });
    return { rest, lock };
  };

  beforeAll(async () => {
    session.user.id = (await db.user.create({ data: { email: `${RUN}@example.invalid`, name: "Owner", role: "ADMIN" } })).id;
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).published().build());
    tid = t.id;
    created.push(tid);
    await driver.addPlayersBulk(tid, generatePlayers(6, { withEmails: true }));
    expect((await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`)).status).toBe(201);
    await db.tournament.update({ where: { id: tid }, data: { visibility: "PUBLISHED", registrationOpen: true } });
    slug = (await db.tournament.findUniqueOrThrow({ where: { id: tid } })).publicSlug ?? tid;
    const o = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    other = o.id;
    created.push(other);
    await driver.addPlayersBulk(other, generatePlayers(2));
    const out = await db.$transaction((tx) => checkoutTx(tx, { tournamentId: tid, userId: session.user.id, device: "venue" }));
    expect(out.kind).toBe("checkedOut");
  }, 60_000);

  afterAll(async () => {
    const { deleteTournamentChildren } = await import("@/lib/backup-restore");
    for (const id of created) {
      await db
        .$transaction(async (tx) => {
          await deleteTournamentChildren(tx, id);
          await tx.tournamentBackup.deleteMany({ where: { tournamentId: id } });
          await tx.tournamentAuditEvent.deleteMany({ where: { tournamentId: id } });
          await tx.tournament.delete({ where: { id } });
        })
        .catch(() => {});
    }
    await db.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });

  test("every arbiter route is blocked (409 TOURNAMENT_CHECKED_OUT) unless listed with its reason", async () => {
    const routes = (await mutatingRoutes()).filter((r) => !r.path.startsWith(PORTAL_PREFIX));
    expect(routes.length).toBeGreaterThan(80);
    const unblocked: string[] = [];
    const before = await state();
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      if (ARBITER_ROUTE_EXCEPTIONS[key]) continue;
      const url = r.path.replace("{id}", tid).replace("{roundNumber}", "1").replace(/\{\w+\}/g, "zzunknown0000000000000000");
      // A route that reads its body before its guard gets a well-formed one.
      const body0 = BODIES[key]?.() ?? {};
      const res = await callRoute(r.method, `http://localhost${url}?confirmSlug=${slug}`, body0);
      const body = (await res.json().catch(() => ({}))) as { code?: string; block?: { overridable?: boolean } };
      if (!(res.status === 409 && body.code === "TOURNAMENT_CHECKED_OUT" && body.block?.overridable === false)) {
        unblocked.push(`${key} → ${res.status} ${JSON.stringify(body).slice(0, 160)}`);
      }
    }
    expect(unblocked, "a mutating tournament route the checkout does not block: guard it or list it in ARBITER_ROUTE_EXCEPTIONS").toEqual([]);
    expect(await state(), "a refused route wrote to the checked-out tournament").toEqual(before);
    // No stale exception.
    const keys = new Set(routes.map((r) => `${r.method} ${r.path}`));
    for (const key of Object.keys(ARBITER_ROUTE_EXCEPTIONS)) expect(keys.has(key), key).toBe(true);
  }, 120_000);

  test("every portal route is classified; the blocked ones answer \"run on site\", the others never do", async () => {
    const routes = (await mutatingRoutes()).filter((r) => r.path.startsWith(PORTAL_PREFIX));
    const keys = routes.map((r) => `${r.method} ${r.path}`);
    expect(keys.filter((k) => !PORTAL_ROUTE_RULES[k]), "classify the portal route in PORTAL_ROUTE_RULES").toEqual([]);
    expect(Object.keys(PORTAL_ROUTE_RULES).filter((k) => !keys.includes(k)), "stale PORTAL_ROUTE_RULES entry").toEqual([]);
    const before = await state();
    for (const r of routes) {
      const rule = PORTAL_ROUTE_RULES[`${r.method} ${r.path}`];
      const url = r.path.replace("{slugOrId}", slug).replace(/\{\w+\}/g, "zzunknown0000000000000000");
      const res = await callRoute(r.method, `http://localhost${url}`, {});
      const body = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
      const refused = res.status === 409 && body.code === "TOURNAMENT_CHECKED_OUT";
      expect(refused, `${r.method} ${r.path} (${rule.kind}) → ${res.status} ${JSON.stringify(body).slice(0, 160)}`).toBe(rule.kind === "blocked");
      expect(res.status, `${r.method} ${r.path}`).toBeLessThan(500);
      if (refused) expect(body.error).toMatch(/tournamentRunOnSite$/);
    }
    // The sweep sends empty bodies: no route wrote (the blocked ones never get that far).
    expect(await state(), "a portal route wrote to the checked-out tournament").toEqual(before);
  }, 120_000);

  test("a player move INTO the checked-out tournament is refused (both tournaments are guarded)", async () => {
    const [p] = await driver.getPlayers(other);
    const res = await callRoute("POST", `http://localhost/api/tournaments/${other}/players/move`, { playerIds: [p.id], destinationTournamentId: tid });
    const body = (await res.json()) as { code?: string };
    expect(res.status).toBe(409);
    expect(body.code).toBe("TOURNAMENT_CHECKED_OUT");
  });
});
