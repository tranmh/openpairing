// Consent filtering + key-dispatch edges of findPlayersForProfileKey.
// The consent gate is the profile module's PRIVACY boundary (every profile
// surface — public page, export, split, OG summary — goes through it), yet
// no existing test exercised it (audit batch 11).

import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    player: { findMany: vi.fn() },
    pairing: { findMany: vi.fn(), count: vi.fn() },
    boardPairing: { findMany: vi.fn(), count: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));

import { findPlayersForProfileKey } from "../aggregate";
import { derivePlayerProfileKey } from "../key";

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "Anna Example",
    fideId: "123",
    pkz: null,
    dwzIndex: null,
    nationalId: null,
    email: null,
    profileConsent: "OPT_IN",
    tournamentId: "t1",
    ratingNational: 1500,
    tournament: {
      id: "t1",
      name: "Test Open",
      dateFrom: new Date("2026-01-10"),
      profileVisibilityDefault: true,
    },
    ...overrides,
  };
}

function withDefault(visible: boolean, overrides: Record<string, unknown> = {}) {
  return candidate({
    tournament: {
      id: "t1",
      name: "Test Open",
      dateFrom: new Date("2026-01-10"),
      profileVisibilityDefault: visible,
    },
    ...overrides,
  });
}

beforeEach(() => {
  dbMock.player.findMany.mockReset();
  dbMock.player.findMany.mockResolvedValue([]);
});

describe("findPlayersForProfileKey — consent gate", () => {
  it("excludes OPT_OUT rows even when the tournament default is visible", async () => {
    dbMock.player.findMany.mockResolvedValue([
      withDefault(true, { id: "in", profileConsent: "OPT_IN" }),
      withDefault(true, { id: "out", profileConsent: "OPT_OUT" }),
    ]);
    const rows = await findPlayersForProfileKey("fide-123");
    expect(rows.map((r) => r.id)).toEqual(["in"]);
  });

  it("NONE follows the tournament default: visible=true included, visible=false excluded", async () => {
    dbMock.player.findMany.mockResolvedValue([
      withDefault(true, { id: "none-visible", profileConsent: "NONE" }),
      withDefault(false, { id: "none-hidden", profileConsent: "NONE" }),
    ]);
    const rows = await findPlayersForProfileKey("fide-123");
    expect(rows.map((r) => r.id)).toEqual(["none-visible"]);
  });

  it("OPT_IN overrides a hidden tournament default", async () => {
    dbMock.player.findMany.mockResolvedValue([
      withDefault(false, { id: "optin-hidden-default", profileConsent: "OPT_IN" }),
    ]);
    const rows = await findPlayersForProfileKey("fide-123");
    expect(rows.map((r) => r.id)).toEqual(["optin-hidden-default"]);
  });
});

describe("findPlayersForProfileKey — key dispatch edges", () => {
  it("returns [] without querying for an unknown key prefix", async () => {
    const rows = await findPlayersForProfileKey("bogus-123");
    expect(rows).toEqual([]);
    expect(dbMock.player.findMany).not.toHaveBeenCalled();
  });

  it("returns [] without querying for an empty-bodied key ('fide-')", async () => {
    const rows = await findPlayersForProfileKey("fide-");
    expect(rows).toEqual([]);
    expect(dbMock.player.findMany).not.toHaveBeenCalled();
  });

  it("email key matches ONLY players whose derived key IS the email key (id precedence)", async () => {
    const emailKey = derivePlayerProfileKey({ email: "anna@example.com" })!;
    dbMock.player.findMany.mockResolvedValue([
      // Same mailbox, but carries a FIDE id → derived key is fide-…, so the
      // email profile must NOT absorb this row (a parent registering kids
      // from one mailbox would otherwise cross-link their profiles).
      candidate({ id: "has-fide", fideId: "999", email: "anna@example.com" }),
      candidate({ id: "email-only", fideId: null, email: "anna@example.com" }),
      candidate({ id: "other-mailbox", fideId: null, email: "bob@example.com" }),
    ]);

    const rows = await findPlayersForProfileKey(emailKey);
    expect(rows.map((r) => r.id)).toEqual(["email-only"]);
    // The email branch scans players with a non-null email.
    expect(dbMock.player.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: { not: null }, tournament: { isTestCopy: false } } }),
    );
  });

  it("email matching is case/whitespace-insensitive via the derived hash", async () => {
    const emailKey = derivePlayerProfileKey({ email: "Anna@Example.COM" })!;
    dbMock.player.findMany.mockResolvedValue([
      candidate({ id: "lower", fideId: null, email: "anna@example.com" }),
    ]);
    const rows = await findPlayersForProfileKey(emailKey);
    expect(rows.map((r) => r.id)).toEqual(["lower"]);
  });
});
