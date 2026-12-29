import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * getTournamentAccessBatch (review F1) must equal getTournamentAccess per
 * tournament for every role, with a constant query count. Both run against
 * the same in-memory fake of the three tables they read.
 */

let session: { user: { id: string; role?: string } } | null = null;
vi.mock("@/lib/auth", () => ({ auth: async () => session }));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: vi.fn() }));

let users: Record<string, string> = {};
let tournaments: { id: string; createdById: string }[] = [];
let collabs: { tournamentId: string; userId: string; permission: string }[] = [];
let calls = 0;

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        calls++;
        return users[where.id] ? { role: users[where.id] } : null;
      },
    },
    tournament: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        calls++;
        const t = tournaments.find((x) => x.id === where.id);
        return t ? { createdById: t.createdById } : null;
      },
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        calls++;
        return tournaments
          .filter((t) => where.id.in.includes(t.id))
          .map((t) => ({ id: t.id, createdById: t.createdById }));
      },
    },
    tournamentCollaborator: {
      findUnique: async ({
        where,
      }: {
        where: { tournamentId_userId: { tournamentId: string; userId: string } };
      }) => {
        calls++;
        const k = where.tournamentId_userId;
        const r = collabs.find((c) => c.tournamentId === k.tournamentId && c.userId === k.userId);
        return r ? { permission: r.permission } : null;
      },
      findMany: async ({ where }: { where: { userId: string; tournamentId: { in: string[] } } }) => {
        calls++;
        return collabs
          .filter((c) => c.userId === where.userId && where.tournamentId.in.includes(c.tournamentId))
          .map((c) => ({ tournamentId: c.tournamentId, permission: c.permission }));
      },
    },
  },
}));

import { getTournamentAccess, getTournamentAccessBatch } from "../tournament-access";

const ME = "me";

beforeEach(() => {
  calls = 0;
  users = { [ME]: "ARBITER" };
  tournaments = [
    { id: "own", createdById: ME },
    { id: "full", createdById: "x" },
    { id: "ops", createdById: "y" },
    { id: "foreign", createdById: "z" },
  ];
  collabs = [
    { tournamentId: "full", userId: ME, permission: "FULL" },
    { tournamentId: "ops", userId: ME, permission: "OPERATIONS" },
    // Someone else's row must not leak into my access.
    { tournamentId: "foreign", userId: "other", permission: "FULL" },
  ];
  session = { user: { id: ME, role: "ARBITER" } };
});

const ids = () => tournaments.map((t) => t.id);

async function perTournament() {
  const out = new Map<string, unknown>();
  for (const t of tournaments) out.set(t.id, await getTournamentAccess(t.id));
  return out;
}

describe("getTournamentAccessBatch ≡ getTournamentAccess", () => {
  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN", "PLAYER", "VIEWER"])(
    "DB role %s: identical result for own / FULL / OPERATIONS / foreign",
    async (role) => {
      users[ME] = role;
      const batch = await getTournamentAccessBatch(ids());
      expect(batch).toEqual(await perTournament());
    },
  );

  it("the ARBITER mix covers every access tier (non-vacuous)", async () => {
    const batch = await getTournamentAccessBatch(ids());
    expect([...batch.values()].map((a) => (a as { access: string } | null)?.access)).toEqual([
      "OWNER",
      "FULL",
      "OPERATIONS",
      "READ_ONLY",
    ]);
  });

  it("uses the DB role, not a stale JWT claim (same as getTournamentAccess)", async () => {
    users[ME] = "ADMIN";
    session = { user: { id: ME, role: "ARBITER" } };
    const batch = await getTournamentAccessBatch(ids());
    expect(batch.get("foreign")).toMatchObject({ access: "OWNER" });
    expect(batch).toEqual(await perTournament());
  });

  it("no session or a deleted user → every entry null, like getTournamentAccess", async () => {
    session = null;
    expect(await getTournamentAccessBatch(ids())).toEqual(await perTournament());
    session = { user: { id: "ghost" } };
    expect(await getTournamentAccessBatch(ids())).toEqual(await perTournament());
  });

  it("an id that does not exist yields null, like getTournamentAccess for a deleted tournament", async () => {
    const batch = await getTournamentAccessBatch(["own", "missing"]);
    expect(batch.get("own")).toMatchObject({ access: "OWNER" });
    expect(batch.has("missing")).toBe(true);
    expect(batch.get("missing")).toBeNull();
    expect(batch.get("missing")).toEqual(await getTournamentAccess("missing"));
  });

  it("ownership comes from the DB, never from the caller (ids only)", async () => {
    // A foreign tournament stays READ_ONLY however the caller names it.
    const batch = await getTournamentAccessBatch(["foreign"]);
    expect(batch.get("foreign")).toMatchObject({ access: "READ_ONLY" });
    // The signature only takes ids — a { id, createdById } row is rejected.
    // @ts-expect-error caller-supplied ownership is not accepted
    void getTournamentAccessBatch([{ id: "foreign", createdById: ME }]);
  });

  it("costs at most three queries regardless of the number of tournaments", async () => {
    for (let i = 0; i < 20; i++) tournaments.push({ id: `extra-${i}`, createdById: `o-${i}` });
    calls = 0;
    await getTournamentAccessBatch(ids());
    // user role + tournament owners (findMany) + collaborators (findMany).
    expect(calls).toBeLessThanOrEqual(3);
  });

  it("skips the collaborator query when no tournament needs it (admin)", async () => {
    users[ME] = "ADMIN";
    calls = 0;
    await getTournamentAccessBatch(ids());
    expect(calls).toBe(2);
  });
});
