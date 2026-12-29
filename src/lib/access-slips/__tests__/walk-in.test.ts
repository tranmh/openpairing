/**
 * The walk-in link's token exchange (findings 80 / 85): one answer for every
 * failure, the limits first, the token never in a redirect target.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyWalkInToken = vi.fn();
const slipAttemptGate = vi.fn();
const recordSlipFailure = vi.fn();
vi.mock("@/lib/magic-link", () => ({ verifyWalkInToken: (...a: unknown[]) => verifyWalkInToken(...a) }));
vi.mock("../sign-in", () => ({
  slipAttemptGate: (...a: unknown[]) => slipAttemptGate(...a),
  recordSlipFailure: (...a: unknown[]) => recordSlipFailure(...a),
}));

const { exchangeWalkInToken, walkInExchangePath, walkInRedirectPath, WALK_IN_TOKEN_RE } = await import("../walk-in");

const TOKEN = "ab".repeat(48);

beforeEach(() => {
  verifyWalkInToken.mockReset();
  slipAttemptGate.mockReset().mockResolvedValue(null);
  recordSlipFailure.mockReset().mockResolvedValue(undefined);
});

describe("walk-in exchange", () => {
  it("a valid token of this tournament: the player, checked against the tournament, no failure counted", async () => {
    verifyWalkInToken.mockResolvedValue({ playerId: "p1", tournamentId: "t1" });
    expect(await exchangeWalkInToken({ tournamentId: "t1", token: TOKEN.toUpperCase(), address: "10.0.0.5" })).toEqual({ ok: true, playerId: "p1" });
    expect(verifyWalkInToken).toHaveBeenCalledWith(TOKEN, { tournamentId: "t1" });
    expect(recordSlipFailure).not.toHaveBeenCalled();
  });

  it("unknown / used / expired / another tournament's token: the same answer, a failure counted", async () => {
    verifyWalkInToken.mockResolvedValue(null);
    expect(await exchangeWalkInToken({ tournamentId: "t1", token: TOKEN, address: "10.0.0.5" })).toEqual({ ok: false, reason: "invalid" });
    expect(recordSlipFailure).toHaveBeenCalledWith("10.0.0.5", "t1");
  });

  it("a malformed or missing token: the same answer without a database read", async () => {
    for (const token of [null, "", "abc", `${TOKEN}0`, "zz".repeat(48), `slip:${TOKEN}`]) {
      expect(await exchangeWalkInToken({ tournamentId: "t1", token, address: "a" })).toEqual({ ok: false, reason: "invalid" });
    }
    expect(verifyWalkInToken).not.toHaveBeenCalled();
    expect(recordSlipFailure).toHaveBeenCalledTimes(6);
  });

  it("over the limits: refused before the token is looked at (so it is not used up)", async () => {
    slipAttemptGate.mockResolvedValue(42);
    expect(await exchangeWalkInToken({ tournamentId: "t1", token: TOKEN, address: "a" })).toEqual({ ok: false, reason: "limited", retryAfterSeconds: 42 });
    expect(verifyWalkInToken).not.toHaveBeenCalled();
  });

  it("the token shape is generateToken's (48 bytes hex)", () => {
    expect(WALK_IN_TOKEN_RE.test(TOKEN)).toBe(true);
    expect(WALK_IN_TOKEN_RE.test(TOKEN.slice(2))).toBe(false);
  });
});

describe("redirect targets", () => {
  it("never carry the token; success = the clean portal; every failure = the access page with one explanation", () => {
    expect(walkInRedirectPath("open-2026", { ok: true, playerId: "p" })).toBe("/public/tournaments/open-2026/portal");
    expect(walkInRedirectPath("open-2026", { ok: false, reason: "invalid" })).toBe("/public/tournaments/open-2026/portal/access?walkIn=invalid");
    expect(walkInRedirectPath("open-2026", { ok: false, reason: "limited", retryAfterSeconds: 5 })).toBe("/public/tournaments/open-2026/portal/access?walkIn=limited");
    expect(walkInRedirectPath("a/b", { ok: true, playerId: "p" })).toBe("/public/tournaments/a%2Fb/portal");
  });

  it("the access page forwards a ?t= to the exchange route", () => {
    expect(walkInExchangePath("open-2026", TOKEN)).toBe(`/api/public/tournaments/open-2026/portal/walk-in?t=${TOKEN}`);
    expect(walkInExchangePath("x", "a&b=c")).toBe("/api/public/tournaments/x/portal/walk-in?t=a%26b%3Dc");
  });
});
