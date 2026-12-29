/**
 * The checkout lock inside `requireTournamentAccess`
 * (docs/plans/offline-single-binary.md, Phase 3a; isolation rule 4):
 * no extra query and no translation when the tournament is not checked out;
 * the explained, never acknowledgeable 409 TOURNAMENT_CHECKED_OUT for every
 * caller when it is — the holder's own edits included — except the sync
 * routes (`{ offlineSync: true }`).
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: { json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status })) },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string, params?: Record<string, unknown>) =>
    `${ns}.${key}${params ? JSON.stringify(params) : ""}`),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
const method = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers(method.value ? { "x-openpairing-method": method.value } : {})),
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
  },
}));

import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { BLOCKS } from "@/lib/blocks/definitions";
import { checkedOutBlock } from "../checkout-guard";

const since = new Date("2026-12-17T08:00:00Z");
const userRow = { id: "owner", role: "ARBITER", email: "o@example.com", name: "Owner" };

function signIn(id = "owner", role = "ARBITER") {
  vi.mocked(auth).mockResolvedValue({ user: { id, role }, expires: "" } as never);
  vi.mocked(db.user.findUnique).mockImplementation((async (args: { where: { id: string } }) =>
    args.where.id === "holder" ? { name: "Hanna Holder" } : { ...userRow, id, role }) as never);
}

const calls = () =>
  vi.mocked(db.user.findUnique).mock.calls.length +
  vi.mocked(db.tournament.findUnique).mock.calls.length +
  vi.mocked(db.tournamentCollaborator.findUnique).mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  method.value = null;
  signIn();
});

describe("requireTournamentAccess — not checked out", () => {
  test("reads the checkout columns with the row it loads anyway: no extra query, no translation of a block", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t1", createdById: "owner", checkedOutAt: null, checkedOutById: null, checkedOutDevice: null,
    } as never);
    const result = await requireTournamentAccess("t1");
    if ("error" in result) throw new Error("expected success");
    expect(result.permission).toBe("OWNER");
    // The tournament keeps its old shape for every caller.
    expect(result.tournament).toEqual({ id: "t1", createdById: "owner" });
    expect(vi.mocked(db.tournament.findUnique).mock.calls[0][0]).toEqual({
      where: { id: "t1" },
      select: { id: true, createdById: true, checkedOutAt: true, checkedOutById: true, checkedOutDevice: true },
    });
    // One user read (the role) + one tournament read: the same two queries as before the feature.
    expect(calls()).toBe(2);
    expect(vi.mocked(getTranslations).mock.calls.map((c) => c[0])).not.toContain("blocks");
  });
});

describe("requireTournamentAccess — checked out", () => {
  beforeEach(() => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({
      id: "t1", createdById: "owner", checkedOutAt: since, checkedOutById: "holder", checkedOutDevice: "Venue laptop",
    } as never);
  });

  test("refuses with the explained 409 naming who, the device and since when", async () => {
    const result = await requireTournamentAccess("t1");
    if (!("error" in result)) throw new Error("expected the block");
    const res = result.error as unknown as { status: number; body: Record<string, unknown> };
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TOURNAMENT_CHECKED_OUT");
    const block = res.body.block as Record<string, unknown>;
    expect(block.code).toBe("TOURNAMENT_CHECKED_OUT");
    expect(block.overridable).toBe(false);
    expect(String(block.reason)).toContain("Hanna Holder");
    expect(String(block.reason)).toContain("Venue laptop");
    expect(res.body.checkedOut).toMatchObject({ holderId: "holder", holder: "Hanna Holder", device: "Venue laptop", since: since.toISOString() });
  });

  test("an admin and the holder themself are refused too (one writer: the laptop)", async () => {
    for (const [id, role] of [["admin", "ADMIN"], ["holder", "ARBITER"]] as const) {
      signIn(id, role);
      if (id === "holder") {
        vi.mocked(db.tournament.findUnique).mockResolvedValue({
          id: "t1", createdById: "holder", checkedOutAt: since, checkedOutById: "holder", checkedOutDevice: "Venue laptop",
        } as never);
      }
      const result = await requireTournamentAccess("t1");
      expect("error" in result, `${role} ${id}`).toBe(true);
    }
  });

  test("a user without access still gets the 403, not the block (no information leak)", async () => {
    signIn("stranger", "ARBITER");
    vi.mocked(db.tournamentCollaborator.findUnique).mockResolvedValue(null as never);
    const result = await requireTournamentAccess("t1");
    if (!("error" in result)) throw new Error("expected 403");
    expect((result.error as unknown as { status: number }).status).toBe(403);
  });

  test("a read passes: GET / HEAD routes that use the mutation guard as their owner check (registrations, backups, audit, export) — a mutating method or no method stamp is refused", async () => {
    for (const m of ["GET", "HEAD"]) {
      method.value = m;
      expect("error" in (await requireTournamentAccess("t1")), m).toBe(false);
    }
    for (const m of ["POST", "PUT", "PATCH", "DELETE", null]) {
      method.value = m;
      expect("error" in (await requireTournamentAccess("t1")), String(m)).toBe(true);
    }
  });

  test("a copy reads only this tournament: passes with { readsOnlyThisTournament: true }", async () => {
    method.value = "POST";
    expect("error" in (await requireTournamentAccess("t1", { readsOnlyThisTournament: true }))).toBe(false);
  });

  test("the sync routes pass with { offlineSync: true }", async () => {
    const result = await requireTournamentAccess("t1", { offlineSync: true });
    expect("error" in result).toBe(false);
  });
});

describe("the block definition", () => {
  test("is class ii: never acknowledgeable, no ack, no workaround that lifts it", () => {
    const def = BLOCKS.TOURNAMENT_CHECKED_OUT;
    expect(def.overridable).toBe(false);
    expect(def.ack).toBeNull();
  });

  test("checkedOutBlock carries the params the message names", () => {
    expect(checkedOutBlock({ checkedOutAt: since, checkedOutById: "h", checkedOutDevice: null }, null).params).toEqual({
      holder: "?",
      device: "?",
      since: since.toISOString(),
    });
  });
});
