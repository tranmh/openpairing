/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * PUT /players/[playerId] — explicit re-freeze of the tournament-start rating.
 *
 * User report (Muster/Max): a player added AFTER round 1 gets his atStart
 * snapshot stamped at insert from the rating-list value. When the arbiter
 * then corrects the DWZ manually, `syncAtStartOnUpdate` refuses the write
 * (frozen once > 0), so the Rangliste keeps computing the DWZ-Entwicklung
 * from the wrong, list-derived value — with no repair path.
 *
 * The PUT now accepts `refreezeAtStart: true` (checkbox in the edit sheet)
 * which explicitly overwrites both atStart columns with the new live values,
 * audited via RATING_UPDATED_MANUALLY.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: { update: vi.fn(), findUnique: vi.fn() },
    round: { count: vi.fn() },
    // FIDE-mode guard on rating/title edits reads tournament.fideMode.
    tournament: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockUpdate = vi.mocked(db.player.update);
const mockFindUnique = vi.mocked(db.player.findUnique);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1", playerId: "p1" });

const EXISTING = {
  name: "Muster,Max",
  email: null,
  title: null,
  ratingNational: 1500, // wrong list-derived value
  ratingInternational: 0,
  fideId: null,
  nationalId: "C0327-9009",
  federation: null,
  sex: null,
  club: null,
  clubNumber: null,
  klassenstufe: null,
  pkz: null,
  dwzIndex: null,
  kFactor: null,
  group: null,
  type: null,
  pointsAdd: 0,
  active: true,
  birthDate: null,
  ratingNationalAtStart: 1500, // frozen at insert (late entry)
  ratingInternationalAtStart: null,
};

function makeRequest(body: unknown): Request {
  return { json: () => Promise.resolve(body) } as Request;
}

async function callPut(body: Record<string, unknown>) {
  const { PUT } = await import("../[playerId]/route");
  return PUT(makeRequest(body), { params }) as Promise<{
    body: unknown;
    status: number;
  }>;
}

function updateData() {
  return (mockUpdate.mock.calls[0]![0] as { data: Record<string, unknown> })
    .data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockFindUnique.mockResolvedValue(EXISTING as never);
  mockRoundCount.mockResolvedValue(3 as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({
    fideMode: "NONE",
  } as never);
  mockUpdate.mockResolvedValue({ id: "p1", name: "Muster,Max" } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({ player: { update: mockUpdate } });
  });
});

describe("PUT with refreezeAtStart", () => {
  test("refreezeAtStart: true overwrites the FROZEN atStart snapshot with the corrected live ratings", async () => {
    const res = await callPut({
      name: "Muster,Max",
      ratingNational: 1743, // the arbiter's manual correction
      ratingInternational: 0,
      refreezeAtStart: true,
    });
    expect(res.status).toBe(200);
    const data = updateData();
    expect(data.ratingNationalAtStart).toBe(1743);
    expect(data.ratingInternationalAtStart).toBe(0);
    // The flag itself is not a Player column and must never reach Prisma.
    expect(data).not.toHaveProperty("refreezeAtStart");
  });

  test("audit payload records the explicit re-freeze", async () => {
    await callPut({
      name: "Muster,Max",
      ratingNational: 1743,
      ratingInternational: 0,
      refreezeAtStart: true,
    });
    const audits = vi.mocked(logAudit).mock.calls.map((c) => c[0] as { type: string; payload?: Record<string, unknown> });
    const manual = audits.find((a) => a.type === "RATING_UPDATED_MANUALLY");
    expect(manual).toBeTruthy();
    expect(manual!.payload).toMatchObject({
      refreezeAtStart: true,
      atStart: {
        ratingNationalAtStart: { old: 1500, new: 1743 },
      },
    });
  });

  test("without the flag, a frozen (>0) atStart stays untouched — set-once policy unchanged", async () => {
    await callPut({
      name: "Muster,Max",
      ratingNational: 1743,
      ratingInternational: 0,
    });
    const data = updateData();
    expect(data).not.toHaveProperty("ratingNationalAtStart");
    expect(data).not.toHaveProperty("refreezeAtStart");
  });
});

/**
 * "Link an existing player to the rating database" (edit sheet → rating-list
 * picker → Select → Save). The picker only PREFILLS form fields; the save is
 * the very same PUT, so the frozen tournament-start snapshot must stay put.
 *
 * This route is a *new caller* of that logic, so pin it: an arbiter linking a
 * TRF-imported player mid-tournament must not silently re-seed the ratings
 * that pairings and tiebreaks read.
 */
describe("PUT after linking to a rating-list entry", () => {
  const LINKED = {
    name: "Muster,Max",
    // Identity the picker filled in — the whole point of linking.
    nationalId: "C0327-9009",
    fideId: "24680",
    pkz: "PKZ7",
    dwzIndex: 87,
    federation: "GER",
    club: "SF Plochingen",
    title: "FM",
    // Ratings the arbiter opted in to sync from the matched entry.
    ratingNational: 1743,
    ratingInternational: 2100,
  };

  test("a frozen ratingNationalAtStart survives the link-then-save round trip", async () => {
    const res = await callPut(LINKED);
    expect(res.status).toBe(200);
    const data = updateData();
    expect(data).not.toHaveProperty("ratingNationalAtStart");
    // The identity fields DID land — linking actually did its job.
    expect(data).toMatchObject({
      nationalId: "C0327-9009",
      fideId: "24680",
      pkz: "PKZ7",
      dwzIndex: 87,
    });
    // …and the live rating was updated, unlike the frozen snapshot.
    expect(data.ratingNational).toBe(1743);
  });

  test("an UNSET international atStart still initializes once (existing set-once rule)", async () => {
    // EXISTING.ratingInternationalAtStart is null, so the first >0 live value
    // seeds it — that is the documented set-once behavior, not a regression.
    await callPut(LINKED);
    expect(updateData().ratingInternationalAtStart).toBe(2100);
  });

  test("linking without a rating change leaves both atStart columns frozen", async () => {
    await callPut({ ...LINKED, ratingNational: 1500, ratingInternational: 0 });
    const data = updateData();
    expect(data).not.toHaveProperty("ratingNationalAtStart");
    expect(data).not.toHaveProperty("ratingInternationalAtStart");
  });
});
