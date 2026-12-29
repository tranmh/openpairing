/**
 * Finding 99 (docs/plans/offline-single-binary.md): `consumeRateLimit` on a
 * real database, in BOTH profiles — the hosted one on PostgreSQL
 * (DATABASE_URL) and the offline one on PGlite (every migration applied, the
 * binary's client wrapper).
 *
 * - N parallel consumes at the limit boundary: exactly the remaining budget
 *   passes (the old read-then-write let several through at `max - 1`).
 * - A row deleted while the consume runs is a fresh window, never a 500
 *   (Prisma P2025). PostgreSQL: deterministic — a second session holds the
 *   row locked, the consume is seen WAITING on that lock (pg_stat_activity,
 *   polled, no sleep), then the holder deletes the row and commits. The old
 *   code threw P2025 exactly there. PGlite is one session (no interleaving
 *   inside a statement): the delete between two consumes.
 *
 * Runs only under `npm run test:integration` (PGlite always; PostgreSQL with
 * DATABASE_URL set). Keys carry a per-run tag, so parallel files never touch
 * them.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get: (_t, key) => (hoisted.client as Record<string | symbol, unknown>)[key] }),
}));

import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaPGlite } from "pglite-prisma-adapter";
import type { PGlite } from "@electric-sql/pglite";
import { PrismaClient } from "@/generated/prisma/client";
import { wrapOfflineClient } from "@/lib/offline/client";
import { applyMigrations, readMigrationsDir } from "@/lib/offline/migrate";
import { offlineMigrationsDir } from "@/lib/offline/paths";
import { openPGlite, pgliteMigrationExecutor } from "@/lib/offline/pglite";
import { consumeRateLimit, isRateLimited } from "@/lib/rate-limit";

const haveDb = !!process.env.DATABASE_URL;
const WINDOW = 60_000;

interface Backend {
  name: string;
  skip: boolean;
  postgres: boolean;
  open(): Promise<{ client: PrismaClient; close(): Promise<void> }>;
}

const backends: Backend[] = [
  {
    name: "PostgreSQL",
    skip: !haveDb,
    postgres: true,
    async open() {
      const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) } as never) as unknown as PrismaClient;
      return { client, close: () => client.$disconnect() };
    },
  },
  {
    name: "PGlite",
    skip: false,
    postgres: false,
    async open() {
      const dir = mkdtempSync(path.join(os.tmpdir(), "p5-ratelimit-"));
      const lite: PGlite = await openPGlite(path.join(dir, "db"));
      await applyMigrations(pgliteMigrationExecutor(lite), await readMigrationsDir(offlineMigrationsDir()));
      const client = wrapOfflineClient(
        new PrismaClient({ adapter: { provider: "postgres", adapterName: "@electric-sql/pglite", connect: async () => new PrismaPGlite(lite).connect() } } as never),
      ) as unknown as PrismaClient;
      return {
        client,
        async close() {
          await client.$disconnect();
          await lite.close();
          rmSync(dir, { recursive: true, force: true });
        },
      };
    },
  },
];

for (const backend of backends) {
  describe.skipIf(backend.skip)(`consumeRateLimit — ${backend.name}`, () => {
    let client: PrismaClient;
    let close: () => Promise<void>;
    const tag = `rl-it-${randomUUID().slice(0, 8)}`;
    const key = (name: string) => `${tag}:${name}`;

    beforeAll(async () => {
      const opened = await backend.open();
      client = opened.client;
      close = opened.close;
      hoisted.client = client;
    }, 240_000);

    afterAll(async () => {
      await client?.rateLimitEntry.deleteMany({ where: { key: { startsWith: `${tag}:` } } });
      await close?.();
    });

    test("semantics: max attempts pass, the next is refused without counting, retryAfterMs is the window's rest", async () => {
      const k = key("seq");
      const results = [];
      for (let i = 0; i < 4; i += 1) results.push(await consumeRateLimit(k, 3, WINDOW));
      expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
      expect(results[3].retryAfterMs).toBeGreaterThan(WINDOW - 5_000);
      expect(results[3].retryAfterMs).toBeLessThanOrEqual(WINDOW);
      const row = await client.rateLimitEntry.findUnique({ where: { key: k } });
      expect(row?.count).toBe(3); // a refused attempt does not count
      expect((await isRateLimited(k, 3, WINDOW)).limited).toBe(true);
    });

    test("an expired window restarts at 1 with windowStart = now", async () => {
      const k = key("expired");
      await client.rateLimitEntry.create({ data: { key: k, count: 99, windowStart: new Date(Date.now() - 2 * WINDOW) } });
      const before = Date.now();
      expect(await consumeRateLimit(k, 3, WINDOW)).toEqual({ allowed: true, retryAfterMs: 0 });
      const row = await client.rateLimitEntry.findUnique({ where: { key: k } });
      expect(row?.count).toBe(1);
      // timestamp(3) in UTC: the stored start is this call's clock, not shifted by a session time zone.
      expect(Math.abs(row!.windowStart.getTime() - before)).toBeLessThan(5_000);
    });

    test("N parallel consumes at the limit boundary: exactly the remaining budget passes", async () => {
      for (const [preset, max, n] of [[4, 5, 12], [0, 5, 20]] as const) {
        const k = key(`burst-${preset}`);
        if (preset > 0) await client.rateLimitEntry.create({ data: { key: k, count: preset, windowStart: new Date() } });
        const results = await Promise.all(Array.from({ length: n }, () => consumeRateLimit(k, max, WINDOW)));
        expect(results.filter((r) => r.allowed)).toHaveLength(max - preset);
        expect((await client.rateLimitEntry.findUnique({ where: { key: k } }))?.count).toBe(max);
      }
    });

    test("a row deleted between two consumes is a fresh window", async () => {
      const k = key("deleted");
      expect((await consumeRateLimit(k, 3, WINDOW)).allowed).toBe(true);
      expect((await consumeRateLimit(k, 3, WINDOW)).allowed).toBe(true);
      await client.rateLimitEntry.deleteMany({ where: { key: k } });
      expect(await consumeRateLimit(k, 3, WINDOW)).toEqual({ allowed: true, retryAfterMs: 0 });
      expect((await client.rateLimitEntry.findUnique({ where: { key: k } }))?.count).toBe(1);
    });

    test.skipIf(!backend.postgres)("a row deleted WHILE the consume runs (it read the row, then waits on its lock) is a fresh window, no P2025", async () => {
      const k = key("racing-delete");
      await client.rateLimitEntry.create({ data: { key: k, count: 2, windowStart: new Date() } });
      const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await holder.connect();
      try {
        await holder.query("BEGIN");
        await holder.query(`SELECT 1 FROM "RateLimitEntry" WHERE key = $1 FOR UPDATE`, [k]);
        // The consume reads the row (count 2 < 5: not refused by the read), then its write blocks on the lock.
        const pending = consumeRateLimit(k, 5, WINDOW).then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        );
        await waitUntilBlocked(holder, k);
        await holder.query(`DELETE FROM "RateLimitEntry" WHERE key = $1`, [k]);
        await holder.query("COMMIT");
        const outcome = await pending;
        expect(outcome).toEqual({ value: { allowed: true, retryAfterMs: 0 } });
        expect((await client.rateLimitEntry.findUnique({ where: { key: k } }))?.count).toBe(1);
      } finally {
        await holder.query("ROLLBACK").catch(() => undefined);
        await holder.end();
      }
    }, 30_000);
  });
}

/** Polls until another backend waits on a lock while running a statement on RateLimitEntry (bounded, no fixed sleep). */
async function waitUntilBlocked(holder: pg.Client, key: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const { rows } = await holder.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query LIKE '%RateLimitEntry%' AND datname = current_database()`,
    );
    if (rows[0].n > 0) return;
    if (Date.now() > deadline) throw new Error(`the consume of ${key} never waited on the row lock`);
    await new Promise((r) => setImmediate(r));
  }
}
