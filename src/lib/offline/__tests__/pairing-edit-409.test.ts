/**
 * Finding 12 (docs/plans/offline-single-binary.md): the two routes that read
 * player names from inside their transaction — the pairing editor's save
 * (PATCH …/pairings, a result entered while the edit waited for the round
 * lock) and the colour swap (POST …/pairings/swap-colors, an online game
 * started while the swap waited) — answer their explained 409 on PGlite's one
 * session, not `QueryInsideTransactionError` (a 500).
 *
 * Real Prisma on a real PGlite with every migration applied; only the session
 * guard, translations, the auto-backup and push are stubbed. "Meanwhile" is
 * played by a hook in front of the round lock: it writes the concurrent change
 * through the transaction client just before the route takes the lock, so
 * the route's pre-read saw the old state and the re-read under the lock sees
 * the new one — the exact path of the two 409s.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Prisma } from "@/generated/prisma/client";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-offline-409-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

type Tx = Prisma.TransactionClient;
const hook: { beforeLock: ((tx: Tx) => Promise<void>) | null } = { beforeLock: null };

vi.mock("@/lib/rounds/lock", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rounds/lock")>();
  return {
    ...actual,
    lockRound: async (tx: Tx, roundId: string) => {
      const meanwhile = hook.beforeLock;
      hook.beforeLock = null;
      if (meanwhile) await meanwhile(tx);
      return actual.lockRound(tx, roundId);
    },
  };
});
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    session: { user: { id: "u1", role: "ADMIN" } },
    permission: "OWNER",
  })),
  requireConfigPermission: vi.fn(async () => null),
}));
// The key and its parameters, so the names the block reads show in the body.
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string, params?: unknown) => (params ? `${key} ${JSON.stringify(params)}` : key)),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => undefined) }));
vi.mock("@/lib/push/change", () => ({ snapshotRoundPush: vi.fn(async () => null), fireRoundChanged: vi.fn() }));
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));

const { db } = await import("@/lib/db");
const { PATCH } = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/route");
const { POST } = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/swap-colors/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let seq = 0;
async function seedRound() {
  seq += 1;
  await db.user.upsert({ where: { id: "u1" }, update: {}, create: { id: "u1", email: "o@x.test", name: "Owner" } });
  const t = await db.tournament.create({
    data: { name: `T${seq}`, publicSlug: `t-409-${seq}`, createdById: "u1", type: "SWISS", rounds: 5 },
  });
  const [a, b, c, d] = await Promise.all(
    ["Alice", "Bob", "Carol", "Dave"].map((name, i) =>
      db.player.create({ data: { tournamentId: t.id, name, startingRank: i + 1 } }),
    ),
  );
  const round = await db.round.create({ data: { tournamentId: t.id, roundNumber: 1, status: "PAIRED" } });
  const p1 = await db.pairing.create({
    data: { roundId: round.id, boardNumber: 1, whitePlayerId: a.id, blackPlayerId: b.id },
  });
  const p2 = await db.pairing.create({
    data: { roundId: round.id, boardNumber: 2, whitePlayerId: c.id, blackPlayerId: d.id },
  });
  return { tournamentId: t.id, roundId: round.id, p1, p2 };
}

function jsonRequest(method: string, url: string, body: unknown): Request {
  return new Request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("explained 409s from inside the transaction, offline (finding 12)", () => {
  it("pairing editor: a result entered while the edit waited → 409 PAIRING_HAS_RESULT, rolled back", async () => {
    const { tournamentId, roundId, p1 } = await seedRound();
    hook.beforeLock = async (tx) => {
      await tx.pairing.update({ where: { id: p1.id }, data: { result: "WHITE_WIN" } });
    };
    const res = await PATCH(
      jsonRequest("PATCH", `http://localhost/api/tournaments/${tournamentId}/rounds/1/pairings`, {
        updates: [],
        deletions: [p1.id],
        additions: [],
      }),
      { params: Promise.resolve({ id: tournamentId, roundNumber: "1" }) },
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code).toBe("PAIRING_HAS_RESULT");
    // The names came from the read inside the transaction.
    expect(JSON.stringify(body)).toContain("Alice");
    // The block rolled the transaction back: the concurrent write with it, the pairing still there.
    const after = await db.pairing.findMany({ where: { roundId }, orderBy: { boardNumber: "asc" } });
    expect(after.map((p) => [p.id, p.result])).toEqual([
      [p1.id, "NOT_PLAYED"],
      [after[1].id, "NOT_PLAYED"],
    ]);
  }, 120_000);

  it("colour swap: an online game started while the swap waited → 409 PAIRING_HAS_RESULT, rolled back", async () => {
    const { tournamentId, roundId, p2 } = await seedRound();
    hook.beforeLock = async (tx) => {
      await tx.onlineGame.create({
        data: {
          tournamentId,
          roundId,
          pairingId: p2.id,
          status: "ACTIVE",
          startFen: "startpos",
          currentFen: "startpos",
          whiteMs: 60_000,
          blackMs: 60_000,
          incrementMs: 0,
        },
      });
    };
    const res = await POST(
      jsonRequest("POST", `http://localhost/api/tournaments/${tournamentId}/rounds/1/pairings/swap-colors`, {
        pairingIds: [p2.id],
      }),
      { params: Promise.resolve({ id: tournamentId, roundNumber: "1" }) },
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("PAIRING_HAS_RESULT");
    expect(JSON.stringify(body)).toContain("Carol");
    const swapped = await db.pairing.findUniqueOrThrow({ where: { id: p2.id } });
    expect(swapped.whitePlayerId).toBe(p2.whitePlayerId);
    await expect(db.onlineGame.count({ where: { pairingId: p2.id } })).resolves.toBe(0);
  }, 120_000);
});
