/**
 * Finding 91 (docs/plans/offline-single-binary.md, Phase 5): a re-issued or
 * revoked access slip ends EVERY identity derived from it at once — the slip
 * session, the walk-in cookie set by the walk-in link (bound to its slip),
 * the online-play seat they give, and an open game stream (its seat watch
 * closes it). Both profiles: PostgreSQL (DATABASE_URL) and PGlite. Real
 * route handlers (issue / revoke, the walk-in exchange), real slip rows.
 *
 * Runs only under `npm run test:integration`.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  client: null as unknown,
  user: { id: "", role: "ARBITER" },
  jar: new Map<string, string>(),
}));

vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, key) => (hoisted.client as Record<string | symbol, unknown>)[key] }),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ session: { user: hoisted.user, expires: "2099-01-01" }, permission: "OWNER", authKind: "cookie" })),
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({
    get: (name: string) => (hoisted.jar.has(name) ? { name, value: hoisted.jar.get(name) } : undefined),
    getAll: () => [...hoisted.jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => hoisted.jar.has(name),
    set: (name: string, value: string) => void hoisted.jar.set(name, value),
    delete: (name: string) => void hoisted.jar.delete(name),
  })),
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn, updateTag: vi.fn() }));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: vi.fn() }));
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaPGlite } from "pglite-prisma-adapter";
import type { PGlite } from "@electric-sql/pglite";
import { PrismaClient } from "@/generated/prisma/client";
import { wrapOfflineClient } from "@/lib/offline/client";
import { applyMigrations, readMigrationsDir } from "@/lib/offline/migrate";
import { offlineMigrationsDir } from "@/lib/offline/paths";
import { openPGlite, pgliteMigrationExecutor } from "@/lib/offline/pglite";
import { SYNC_COLUMNS_OMIT } from "@/lib/offline/sync-columns";
import * as slips from "@/app/api/tournaments/[id]/walkin-slips/route";
import * as walkIn from "@/app/api/public/tournaments/[slugOrId]/portal/walk-in/route";
import * as portal from "@/app/api/public/tournaments/[slugOrId]/portal/route";
import { getPortalPlayerId } from "@/lib/portal-auth";
import { playerIdsOfIdentity, readVisitorIdentity, resolveVisitorPlayerIds } from "@/lib/online/visitor";
import { watchVisitorSeat } from "@/lib/online/seat-watch";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Device = Map<string, string>;

const haveDb = !!process.env.DATABASE_URL;

async function call(handler: unknown, params: Record<string, string>, init: { method?: string; body?: unknown; ip?: string; device?: Device } = {}) {
  if (init.device) hoisted.jar = init.device;
  const req = new Request("http://test.local/x", {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", "x-forwarded-for": init.ip ?? "10.42.0.1" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve(params) });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {}, headers: res.headers };
}

interface Backend {
  name: string;
  skip: boolean;
  profile: Record<string, string>;
  open(): Promise<{ client: PrismaClient; close(): Promise<void> }>;
}

const backends: Backend[] = [
  {
    name: "hosted profile on PostgreSQL",
    skip: !haveDb,
    profile: { OPENPAIRING_PROFILE: "" },
    async open() {
      const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), omit: SYNC_COLUMNS_OMIT } as never) as unknown as PrismaClient;
      return { client, close: () => client.$disconnect() };
    },
  },
  {
    name: "offline profile on PGlite",
    skip: false,
    profile: { OPENPAIRING_PROFILE: "offline", OPENPAIRING_LAN: "", PORT: "3000" },
    async open() {
      const dir = mkdtempSync(path.join(os.tmpdir(), "p4-slips-"));
      const pg: PGlite = await openPGlite(path.join(dir, "db"));
      await applyMigrations(pgliteMigrationExecutor(pg), await readMigrationsDir(offlineMigrationsDir()));
      const client = wrapOfflineClient(
        new PrismaClient({
          adapter: { provider: "postgres", adapterName: "@electric-sql/pglite", connect: async () => new PrismaPGlite(pg).connect() },
          omit: SYNC_COLUMNS_OMIT,
        } as never),
      ) as unknown as PrismaClient;
      return {
        client,
        async close() {
          await client.$disconnect();
          await pg.close();
          rmSync(dir, { recursive: true, force: true });
        },
      };
    },
  },
];

for (const backend of backends) {
  describe.skipIf(backend.skip)(`finding 91: a revoked / re-issued slip ends every identity derived from it — ${backend.name}`, () => {
    let client: PrismaClient;
    let close: () => Promise<void>;
    const tag = randomUUID().slice(0, 8);
    let tid = "";
    let slug = "";
    let p1 = "";
    let p2 = "";

    beforeAll(async () => {
      vi.stubEnv("AUTH_SECRET", "p5-integration-secret");
      for (const [k, v] of Object.entries(backend.profile)) vi.stubEnv(k, v);
      ({ client, close } = await backend.open());
      hoisted.client = client;
      const user = await client.user.create({ data: { email: `p5-arbiter-${tag}@example.test`, name: "Arbiter", role: "ARBITER" } });
      hoisted.user = { id: user.id, role: "ARBITER" };
      const t = await client.tournament.create({
        data: {
          name: `P5 walk-in ${tag}`,
          publicSlug: `p5-walkin-${tag}`,
          type: "SWISS",
          rounds: 5,
          status: "IN_PROGRESS",
          dateFrom: new Date(Date.now() - 86_400_000),
          dateTo: new Date(Date.now() + 2 * 86_400_000),
          createdById: user.id,
        },
      });
      tid = t.id;
      slug = t.publicSlug!;
      p1 = (await client.player.create({ data: { tournamentId: tid, name: "Anna Alpha", startingRank: 1 } })).id;
      p2 = (await client.player.create({ data: { tournamentId: tid, name: "Bert Beta", startingRank: 2 } })).id;
    }, 240_000);

    afterAll(async () => {
      if (tid) await client.tournament.delete({ where: { id: tid } }).catch(() => undefined);
      if (hoisted.user.id) await client.user.delete({ where: { id: hoisted.user.id } }).catch(() => undefined);
      // Only this file's counters (its tournament, its own 10.42.x.x addresses — no other file uses them):
      // the files run in parallel against one database. Finding 99: this clean-up once matched
      // slip-lifecycle.integration.test.ts's addresses (both used 10.9.1.x) and deleted its counter mid-request.
      await client.rateLimitEntry.deleteMany({
        where: { key: { startsWith: "slip-" }, OR: [{ key: { endsWith: `:${tid}` } }, { key: { contains: ":10.42." } }] },
      });
      await close?.();
      vi.unstubAllEnvs();
    });

    /** Issues p1's slip + walk-in link, opens the link on a fresh device; returns the device. */
    async function openWalkInLink(ip: string): Promise<Device> {
      const r = await call(slips.POST, { id: tid }, { method: "POST", body: { only: "selected", playerIds: [p1] } });
      expect(r.status).toBe(200);
      const url = new URL((r.body.slips as Array<{ walkInUrl: string }>)[0].walkInUrl);
      const device: Device = new Map();
      hoisted.jar = device;
      const res = await (walkIn.GET as unknown as Handler)(
        new Request(`http://test.local/api/public/tournaments/${slug}/portal/walk-in?t=${url.searchParams.get("t")}`, { headers: { "x-forwarded-for": ip } }),
        { params: Promise.resolve({ slugOrId: slug }) },
      );
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe(`/public/tournaments/${slug}/portal`);
      return device;
    }

    async function asDevice<T>(device: Device, fn: () => Promise<T>): Promise<T> {
      hoisted.jar = device;
      return fn();
    }

    test("the walk-in link seats the player (cookie bound to the slip); a revoke ends the walk-in identity, the slip session and the seat at once", async () => {
      const phone = await openWalkInLink("10.42.1.1");
      expect([...phone.keys()].sort()).toEqual([`__portal_${tid}`, `__portal_slip_${tid}`].sort());
      expect(await asDevice(phone, () => getPortalPlayerId(tid))).toBe(p1);
      expect(await asDevice(phone, () => resolveVisitorPlayerIds(tid, null))).toEqual(new Set([p1]));
      expect((await call(portal.GET, { slugOrId: slug }, { device: phone })).status).toBe(200);

      expect((await call(slips.DELETE, { id: tid }, { method: "DELETE", body: { playerIds: [p1] } })).status).toBe(200);

      // The cookies are still in the jar (a browser keeps them for 24 h) — and speak for nobody.
      expect(phone.has(`__portal_${tid}`)).toBe(true);
      expect(await asDevice(phone, () => getPortalPlayerId(tid))).toBeNull();
      expect(await asDevice(phone, () => resolveVisitorPlayerIds(tid, null))).toEqual(new Set());
      expect((await call(portal.GET, { slugOrId: slug }, { device: phone })).status).toBe(401);
    });

    test("a re-issue (new slip, new link) ends the identity of the old link's cookie; the new link works", async () => {
      const oldPhone = await openWalkInLink("10.42.1.2");
      expect(await asDevice(oldPhone, () => resolveVisitorPlayerIds(tid, null))).toEqual(new Set([p1]));
      const newPhone = await openWalkInLink("10.42.1.3"); // the arbiter prints the slip again
      expect(await asDevice(oldPhone, () => getPortalPlayerId(tid))).toBeNull();
      expect(await asDevice(oldPhone, () => resolveVisitorPlayerIds(tid, null))).toEqual(new Set());
      expect(await asDevice(newPhone, () => resolveVisitorPlayerIds(tid, null))).toEqual(new Set([p1]));
    });

    test("an open game stream's seat watch: closed at once when the slip is revoked (not after 24 h)", async () => {
      const phone = await openWalkInLink("10.42.1.4");
      const identity = await asDevice(phone, () => readVisitorIdentity(tid, null));
      expect(await playerIdsOfIdentity(tid, identity)).toEqual(new Set([p1]));
      let lost = 0;
      const stop = watchVisitorSeat({ tournamentId: tid, identity, game: { whitePlayerId: p1, blackPlayerId: p2 }, seat: "WHITE", onLost: () => (lost += 1), intervalMs: 3_600_000 });
      try {
        // Another tournament's slips changing does not touch it; p2's re-issue re-checks it and keeps it.
        await call(slips.POST, { id: tid }, { method: "POST", body: { only: "selected", playerIds: [p2] } });
        await new Promise((r) => setTimeout(r, 300));
        expect(lost).toBe(0);
        await call(slips.DELETE, { id: tid }, { method: "DELETE", body: { playerIds: [p1] } });
        for (let i = 0; i < 50 && lost === 0; i += 1) await new Promise((r) => setTimeout(r, 20));
        expect(lost).toBe(1);
      } finally {
        stop();
      }
    });

    test("a walk-in cookie without a slip binding keeps its earlier meaning (its player, 24 h)", async () => {
      const { setPortalWalkInCookie } = await import("@/lib/portal-auth");
      const device: Device = new Map();
      await asDevice(device, () => setPortalWalkInCookie(tid, p2));
      expect(await asDevice(device, () => getPortalPlayerId(tid))).toBe(p2);
      await call(slips.DELETE, { id: tid }, { method: "DELETE", body: {} });
      expect(await asDevice(device, () => getPortalPlayerId(tid))).toBe(p2);
    });
  });
}
