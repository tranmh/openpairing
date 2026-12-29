/**
 * Access slips end to end on a real database (docs/plans/offline-single-
 * binary.md, Phase 4 C/D), in BOTH profiles: the hosted one on PostgreSQL
 * (DATABASE_URL) and the offline one on PGlite (every migration applied,
 * the binary's client wrapper). The real route handlers — issue / status /
 * revoke (arbiter), slip sign-in / sign-out, the portal view, result submit,
 * check-in — with a cookie jar per "device".
 *
 * Lifecycle: issue → sign in (typed, two devices) → portal shows exactly one
 * player → result submit / check-in for that player only → re-issue ends the
 * old slip and its sessions at once → revoke ends the new one → expiry,
 * withdrawal and a finished tournament end it → brute force locked out (per
 * address and per tournament) → one answer for every invalid code (no
 * enumeration) → no code in the database or the audit log.
 *
 * Runs only under `npm run test:integration` (PGlite always; PostgreSQL with
 * DATABASE_URL set).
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
import * as slipSignIn from "@/app/api/public/tournaments/[slugOrId]/portal/slip/route";
import * as portal from "@/app/api/public/tournaments/[slugOrId]/portal/route";
import * as results from "@/app/api/public/tournaments/[slugOrId]/results/route";
import * as checkIn from "@/app/api/public/tournaments/[slugOrId]/check-in/route";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Device = Map<string, string>;

const haveDb = !!process.env.DATABASE_URL;

async function call(handler: unknown, params: Record<string, string>, init: { method?: string; body?: unknown; ip?: string; device?: Device } = {}) {
  if (init.device) hoisted.jar = init.device;
  const req = new Request("http://test.local/x", {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", "x-forwarded-for": init.ip ?? "10.9.0.1" },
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
  describe.skipIf(backend.skip)(`access slips — ${backend.name}`, () => {
    let client: PrismaClient;
    let close: () => Promise<void>;
    const tag = randomUUID().slice(0, 8);
    let tid = "";
    let slug = "";
    let p1 = "";
    let p2 = "";
    let pairingId = "";
    const codes = new Map<string, string>();

    beforeAll(async () => {
      vi.stubEnv("AUTH_SECRET", "p4-integration-secret");
      for (const [k, v] of Object.entries(backend.profile)) vi.stubEnv(k, v);
      ({ client, close } = await backend.open());
      hoisted.client = client;
      const user = await client.user.create({ data: { email: `p4-arbiter-${tag}@example.test`, name: "Arbiter", role: "ARBITER" } });
      hoisted.user = { id: user.id, role: "ARBITER" };
      const t = await client.tournament.create({
        data: {
          name: `P4 slips ${tag}`,
          publicSlug: `p4-slips-${tag}`,
          type: "SWISS",
          rounds: 5,
          status: "IN_PROGRESS",
          checkInEnabled: true,
          resultEntryMode: "DIRECT_SUBMIT",
          dateFrom: new Date(Date.now() - 86_400_000),
          dateTo: new Date(Date.now() + 2 * 86_400_000),
          createdById: user.id,
        },
      });
      tid = t.id;
      slug = t.publicSlug!;
      const a = await client.player.create({ data: { tournamentId: tid, name: "Anna Alpha", startingRank: 1, email: "anna@example.test" } });
      const b = await client.player.create({ data: { tournamentId: tid, name: "Bert Beta", startingRank: 2 } });
      p1 = a.id;
      p2 = b.id;
      const round = await client.round.create({ data: { tournamentId: tid, roundNumber: 1, status: "PAIRED" } });
      pairingId = (await client.pairing.create({ data: { roundId: round.id, boardNumber: 1, whitePlayerId: p1, blackPlayerId: p2 } })).id;
    });

    afterAll(async () => {
      if (tid) await client.tournament.delete({ where: { id: tid } }).catch(() => undefined);
      if (hoisted.user.id) await client.user.delete({ where: { id: hoisted.user.id } }).catch(() => undefined);
      await client.rateLimitEntry.deleteMany({ where: ownCounters() });
      await close?.();
      vi.unstubAllEnvs();
    });

    const P = () => ({ slugOrId: slug });
    /**
     * This file's slip counters only: its tournament and its own addresses (10.9 / 10.8 / 10.7 / 10.6;
     * walk-in-revocation.integration.test.ts uses 10.42). The files run in parallel against one
     * database; a blanket `startsWith: "slip-"` deleted the other file's counters (finding 99).
     */
    const ownCounters = () => ({
      key: { startsWith: "slip-" },
      OR: [{ key: { endsWith: `:${tid}` } }, ...["10.9.", "10.8.", "10.7.", "10.6."].map((a) => ({ key: { contains: `:${a}` } }))],
    });

    test("issue: a code per active player, stored only as a keyed hash; the audit names no code", async () => {
      const r = await call(slips.POST, { id: tid }, { method: "POST", body: { only: "all" } });
      expect(r.status).toBe(200);
      const list = r.body.slips as Array<{ playerId: string; code: string; accessUrl: string; walkInUrl: string; expiresAt: string }>;
      expect(list.map((s) => s.playerId).sort()).toEqual([p1, p2].sort());
      for (const s of list) {
        expect(s.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
        expect(s.accessUrl).toContain(`/portal/access#code=${s.code}`);
        expect(s.accessUrl).not.toContain("openpairing.org");
        codes.set(s.playerId, s.code);
      }
      if (backend.profile.OPENPAIRING_PROFILE === "offline") expect(r.body.link).toEqual({ reachable: false, reason: "lanOff" });
      else expect(r.body.link).toMatchObject({ reachable: true });
      const rows = await client.magicLinkToken.findMany({ where: { tournamentId: tid } });
      const dump = JSON.stringify(rows);
      for (const code of codes.values()) {
        expect(dump).not.toContain(code);
        expect(dump).not.toContain(code.replace("-", ""));
      }
      expect(rows.filter((x) => x.tokenHash.startsWith("slip:"))).toHaveLength(2);
      const audit = await client.tournamentAuditEvent.findMany({ where: { tournamentId: tid, type: "ACCESS_SLIP_ISSUED" } });
      expect(audit).toHaveLength(1);
      const auditDump = JSON.stringify(audit);
      for (const code of codes.values()) expect(auditDump).not.toContain(code.replace("-", ""));
      const status = await call(slips.GET, { id: tid });
      expect((status.body.slips as unknown[]).length).toBe(2);
    });

    test("sign in by a typed code (any case, no dash) on two devices; the portal shows exactly that player", async () => {
      const phone: Device = new Map();
      const tablet: Device = new Map();
      const typed = codes.get(p1)!.toLowerCase().replace("-", " ");
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: typed }, device: phone })).status).toBe(200);
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: codes.get(p1) }, device: tablet, ip: "10.9.0.2" })).status).toBe(200);
      for (const device of [phone, tablet]) {
        const view = await call(portal.GET, P(), { device });
        expect(view.status).toBe(200);
        expect(view.body.access).toBe("slip");
        expect(view.body.email).toBeNull();
        expect(view.body.registrations).toEqual([]);
        expect((view.body.players as Array<{ id: string }>).map((p) => p.id)).toEqual([p1]);
      }
    });

    test("result submit and check-in: for that player only", async () => {
      const phone: Device = new Map();
      await call(slipSignIn.POST, P(), { method: "POST", body: { code: codes.get(p1) }, device: phone, ip: "10.9.0.3" });
      expect((await call(checkIn.POST, P(), { method: "POST", body: { playerId: p2 }, device: phone })).status).toBe(403);
      expect((await call(checkIn.POST, P(), { method: "POST", body: { playerId: p1 }, device: phone })).status).toBeLessThan(300);
      expect((await call(results.POST, P(), { method: "POST", body: { pairingId, claimedResult: "WHITE_WIN", playerId: p2 }, device: phone })).status).toBe(403);
      const ok = await call(results.POST, P(), { method: "POST", body: { pairingId, claimedResult: "WHITE_WIN", playerId: p1 }, device: phone });
      expect(ok.status).toBe(201);
      const sub = await client.resultSubmission.findFirstOrThrow({ where: { pairingId } });
      expect(sub.submittedByEmail).toBe(`slip:${p1}`);
      expect((await client.pairing.findUniqueOrThrow({ where: { id: pairingId } })).result).toBe("WHITE_WIN");
    });

    test("re-issue ends the old slip and its sessions at once; the new code works", async () => {
      const phone: Device = new Map();
      await call(slipSignIn.POST, P(), { method: "POST", body: { code: codes.get(p1) }, device: phone, ip: "10.9.0.4" });
      const r = await call(slips.POST, { id: tid }, { method: "POST", body: { only: "selected", playerIds: [p1] } });
      const fresh = (r.body.slips as Array<{ code: string }>)[0].code;
      expect((await call(portal.GET, P(), { device: phone })).status).toBe(401);
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: codes.get(p1) }, ip: "10.9.0.4", device: new Map() })).status).toBe(401);
      codes.set(p1, fresh);
      const again: Device = new Map();
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: fresh }, ip: "10.9.0.4", device: again })).status).toBe(200);
      expect((await call(portal.GET, P(), { device: again })).status).toBe(200);
      // "missing" issues nobody now: both hold a valid slip.
      expect(((await call(slips.POST, { id: tid }, { method: "POST", body: { only: "missing" } })).body.slips as unknown[]).length).toBe(0);
    });

    test("revoke one, then all: sessions end at once; audited", async () => {
      const phone: Device = new Map();
      await call(slipSignIn.POST, P(), { method: "POST", body: { code: codes.get(p1) }, ip: "10.9.0.5", device: phone });
      expect((await call(slips.DELETE, { id: tid }, { method: "DELETE", body: { playerIds: [p1] } })).body.revoked).toBe(1);
      expect((await call(portal.GET, P(), { device: phone })).status).toBe(401);
      expect((await call(slips.DELETE, { id: tid }, { method: "DELETE", body: {} })).body.revoked).toBe(1);
      expect(await client.magicLinkToken.count({ where: { tournamentId: tid, tokenHash: { startsWith: "slip:" } } })).toBe(0);
      expect(await client.tournamentAuditEvent.count({ where: { tournamentId: tid, type: "ACCESS_SLIP_REVOKED" } })).toBe(2);
    });

    test("expiry, withdrawal and a finished tournament end a slip; one answer for every invalid code", async () => {
      const r = await call(slips.POST, { id: tid }, { method: "POST" }); // no body: every active player (the MCP tool)
      const list = r.body.slips as Array<{ playerId: string; code: string; walkInUrl: string }>;
      expect(list).toHaveLength(2);
      expect(list[0].walkInUrl).toContain("/portal/access?t=");
      const code1 = list.find((s) => s.playerId === p1)!.code;
      const code2 = list.find((s) => s.playerId === p2)!.code;
      const unknown = await call(slipSignIn.POST, P(), { method: "POST", body: { code: "ZZZZ-ZZZZ" }, ip: "10.9.1.1", device: new Map() });
      await client.magicLinkToken.updateMany({ where: { playerId: p1, tokenHash: { startsWith: "slip:" } }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const expired = await call(slipSignIn.POST, P(), { method: "POST", body: { code: code1 }, ip: "10.9.1.2", device: new Map() });
      expect(expired.status).toBe(401);
      expect(expired.body).toEqual(unknown.body);
      await client.player.update({ where: { id: p2 }, data: { active: false } });
      const withdrawn = await call(slipSignIn.POST, P(), { method: "POST", body: { code: code2 }, ip: "10.9.1.3", device: new Map() });
      expect(withdrawn.status).toBe(401);
      expect(withdrawn.body).toEqual(unknown.body);
      await client.player.update({ where: { id: p2 }, data: { active: true } });
      const phone: Device = new Map();
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: code2 }, ip: "10.9.1.4", device: phone })).status).toBe(200);
      await client.tournament.update({ where: { id: tid }, data: { status: "COMPLETED", completedAt: new Date() } });
      expect((await call(portal.GET, P(), { device: phone })).status).toBe(401);
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: code2 }, ip: "10.9.1.4", device: new Map() })).status).toBe(401);
      expect((await call(slips.POST, { id: tid }, { method: "POST" })).status).toBe(409);
      await client.tournament.update({ where: { id: tid }, data: { status: "IN_PROGRESS", completedAt: null } });
    });

    test("brute force: 10 attempts a minute per address, lockout after 30 failures, 120 failures a minute per tournament", async () => {
      const valid = ((await call(slips.POST, { id: tid }, { method: "POST", body: { only: "selected", playerIds: [p1] } })).body.slips as Array<{ code: string }>)[0].code;
      const statuses: number[] = [];
      for (let i = 0; i < 11; i += 1) statuses.push((await call(slipSignIn.POST, P(), { method: "POST", body: { code: "0000-0000" }, ip: "10.8.0.1", device: new Map() })).status);
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      const limited = await call(slipSignIn.POST, P(), { method: "POST", body: { code: valid }, ip: "10.8.0.1", device: new Map() });
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      // Lockout: 30 failures within 15 minutes (counter set as 3 minutes of guessing would leave it).
      await client.rateLimitEntry.upsert({ where: { key: "slip-fail:10.8.0.2" }, update: { count: 30, windowStart: new Date() }, create: { key: "slip-fail:10.8.0.2", count: 30, windowStart: new Date() } });
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: valid }, ip: "10.8.0.2", device: new Map() })).status).toBe(429);
      // Per tournament: 120 failures a minute from many addresses lock every address out.
      await client.rateLimitEntry.deleteMany({ where: { key: `slip-fail-t:${tid}` } });
      for (let i = 0; i < 120; i += 1) await call(slipSignIn.POST, P(), { method: "POST", body: { code: "1111-1111" }, ip: `10.7.${i >> 8}.${i & 255}`, device: new Map() });
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: valid }, ip: "10.6.0.1", device: new Map() })).status).toBe(429);
      await client.rateLimitEntry.deleteMany({ where: ownCounters() });
      expect((await call(slipSignIn.POST, P(), { method: "POST", body: { code: valid }, ip: "10.6.0.1", device: new Map() })).status).toBe(200);
    }, 60_000); // ~130 sign-ins: 5 s alone, past the default 5 s timeout under the full suite's load (Phase 5 gate)

    test("sign-out ends the session on that device only", async () => {
      const valid = ((await call(slips.POST, { id: tid }, { method: "POST", body: { only: "selected", playerIds: [p1] } })).body.slips as Array<{ code: string }>)[0].code;
      const a: Device = new Map();
      const b: Device = new Map();
      await call(slipSignIn.POST, P(), { method: "POST", body: { code: valid }, ip: "10.5.0.1", device: a });
      await call(slipSignIn.POST, P(), { method: "POST", body: { code: valid }, ip: "10.5.0.2", device: b });
      await call(slipSignIn.DELETE, P(), { method: "DELETE", device: a });
      expect((await call(portal.GET, P(), { device: a })).status).toBe(401);
      expect((await call(portal.GET, P(), { device: b })).status).toBe(200);
    });
  });
}
