/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/import — edges beyond the role gate + KO field
 * fidelity suites:
 *
 *   - JSON null body → 400 invalidBackupFormat (safeParse, no crash)
 *   - identity resets on the imported tournament: " (Imported)" name suffix,
 *     fresh slug, invite-only OFF, registrationToken cleared, caller becomes
 *     the owner (a shared backup file must never carry the source's
 *     invite/registration secrets or ownership into the copy)
 *   - ghost references degrade to skips/nulls instead of crashing mid-import
 *   - post-commit status reconciliation is best-effort (its failure does not
 *     fail the already-committed import)
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));

vi.mock("@/lib/api-error", () => ({
  errorResponse: (status: number, message: string) =>
    Response.json({ error: message }, { status }),
}));

vi.mock("@/lib/backup", () => ({
  buildTournamentData: vi.fn((t: Record<string, unknown>) => ({ ...t })),
  healStagesAfterRestore: vi.fn(async () => {}),
}));

vi.mock("@/lib/slug", () => ({
  generateSlug: vi.fn((name: string) => `${name}-slug-fresh`),
}));

vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => undefined),
}));

const tournamentCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data }));
/** Rows each model's `createMany` received (the import writes in batches). */
const created: Record<string, Array<Record<string, unknown>>> = {};

const fakeTx = new Proxy({ tournament: { create: tournamentCreate } } as Record<string, unknown>, {
  get(target, model) {
    if (typeof model !== "string") return undefined;
    if (model in target) return target[model];
    return {
      createMany: async (args: { data: Array<Record<string, unknown>> }) => {
        (created[model] ??= []).push(...args.data);
        return { count: args.data.length };
      },
    };
  },
});

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: (cb: (tx: typeof fakeTx) => unknown) => cb(fakeTx),
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);

function req(body: unknown) {
  return new Request("http://localhost/api/tournaments/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const baseTournament = {
  name: "Vereinsmeisterschaft",
  type: "SWISS",
  status: "IN_PROGRESS",
  timeControlType: "STANDARD",
  rounds: 3,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  // Secrets that MUST NOT survive the import:
  isInviteOnly: true,
  registrationToken: "secret-token",
  publicSlug: "source-slug",
};

function backup(overrides: Record<string, unknown> = {}) {
  return {
    version: "1.0",
    exportedAt: new Date().toISOString(),
    tournament: baseTournament,
    players: [
      { startingRank: 1, name: "Alice", active: true },
      { startingRank: 2, name: "Bob", active: true },
    ],
    teams: [],
    rounds: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(created)) delete created[k];
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "importer-1", role: "ARBITER", email: "u@x", name: "U" } as never,
  });
});

describe("body validation", () => {
  test("JSON null body → 400 invalidBackupFormat with details", async () => {
    const res = await POST(req(null));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalidBackupFormat");
    expect(body.details).toBeDefined();
    expect(tournamentCreate).not.toHaveBeenCalled();
  });

  test("invalid backup → details is the Zod issues array", async () => {
    const res = await POST(req(null));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Array.isArray(body.details)).toBe(true);
  });

  test("malformed JSON body → 400 invalidJson, nothing created", async () => {
    const res = await POST(
      new Request("http://localhost/api/tournaments/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not-json",
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalidJson" });
    expect(tournamentCreate).not.toHaveBeenCalled();
  });

  test("players missing → 400, nothing created", async () => {
    const res = await POST(req({ version: "1.0", tournament: baseTournament }));
    expect(res.status).toBe(400);
    expect(tournamentCreate).not.toHaveBeenCalled();
  });
});

describe("identity resets (shared backup files carry no source secrets)", () => {
  test("name suffixed, fresh slug, invite-only off, token cleared, importer owns the copy", async () => {
    const res = await POST(req(backup()));
    expect(res.status).toBe(201);
    const data = tournamentCreate.mock.calls[0]![0].data;
    expect(await res.json()).toEqual({ id: data.id });

    expect(data.name).toBe("Vereinsmeisterschaft (Imported)");
    expect(data.isInviteOnly).toBe(false);
    expect(data.registrationToken).toBeNull();
    expect(data.createdById).toBe("importer-1");
    // BUG-008 regression surface: the slug must be freshly derived, never the
    // source's publicSlug (unique column).
    expect(data.publicSlug).toBe("Vereinsmeisterschaft-slug-fresh");
    expect(data.publicSlug).not.toBe("source-slug");
  });
});

describe("ghost references degrade instead of crashing", () => {
  test("pairing whose whitePlayerRank matches no player is skipped; ghost black becomes a bye-null", async () => {
    const res = await POST(
      req(
        backup({
          rounds: [
            {
              roundNumber: 1,
              status: "COMPLETED",
              pairings: [
                // ghost white (rank 99) → whole pairing dropped
                { boardNumber: 1, whitePlayerRank: 99, blackPlayerRank: 2, result: "WHITE_WIN", isManual: false },
                // ghost black (rank 98) → blackPlayerId null
                { boardNumber: 2, whitePlayerRank: 1, blackPlayerRank: 98, result: "BYE", isManual: false },
              ],
              teamPairings: [],
            },
          ],
        }),
      ),
    );
    expect(res.status).toBe(201);
    const pairings = created.pairing ?? [];
    expect(pairings).toHaveLength(1);
    const alice = (created.player ?? []).find((p) => p.startingRank === 1)!.id;
    expect(pairings[0]).toMatchObject({ boardNumber: 2, whitePlayerId: alice, blackPlayerId: null });
  });
});

describe("status reconciliation is best-effort", () => {
  test("syncTournamentStatus runs on the new id; its failure does not fail the import", async () => {
    vi.mocked(syncTournamentStatus).mockRejectedValueOnce(new Error("sync hiccup"));
    const res = await POST(req(backup()));
    expect(res.status).toBe(201);
    expect(vi.mocked(syncTournamentStatus).mock.calls[0]![0]).toBe(tournamentCreate.mock.calls[0]![0].data.id);
  });

  // docs/plans/player-journey-bundle.md, D2: a backup import that lands on
  // COMPLETED is not a tournament finishing — no completion hook (badges).
  test("the import is synced as an import (no completion clock, no completion hook)", async () => {
    await POST(req(backup()));
    expect(vi.mocked(syncTournamentStatus).mock.calls[0]![2]).toEqual({ imported: true });
  });
});
