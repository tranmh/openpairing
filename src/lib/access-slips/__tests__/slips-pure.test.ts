/**
 * Access slips, pure parts (docs/plans/offline-single-binary.md, Phase 4 C/D):
 * the code, its hash, the expiry, the session cookie, the identity rules.
 */
import { describe, expect, it } from "vitest";
import { formatSlipCode, generateSlipCode, normalizeSlipCode, SLIP_ALPHABET, slipAccessPath, slipCodeHash, slipSecret } from "../code";
import { playersToIssue, SLIP_LIMITS, slipExpiry, slipSessionExpiry } from "../policy";
import { parseSlipCookie, signSlipCookie } from "../session";
import { usableSlip } from "../store";
import { identityActor, identityIsSubmitter, identityOwnsPlayer, identitySubmitter } from "../portal-identity";

describe("code", () => {
  it("8 Crockford symbols from 40 random bits, uniformly", () => {
    expect(SLIP_ALPHABET).toHaveLength(32);
    expect(generateSlipCode(() => Buffer.alloc(5, 0))).toBe("00000000");
    expect(generateSlipCode(() => Buffer.alloc(5, 0xff))).toBe("ZZZZZZZZ");
    expect(generateSlipCode(() => Buffer.from([0x08, 0x86, 0x42, 0x98, 0xe8]))).toBe("12345678");
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) for (const ch of generateSlipCode()) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    expect(counts.size).toBe(32);
    for (const n of counts.values()) expect(n).toBeGreaterThan(700); // 1000 expected each
  });

  it("typing: case, dashes, spaces and look-alikes do not matter", () => {
    expect(normalizeSlipCode("abcd-efgh")).toBe("ABCDEFGH");
    expect(normalizeSlipCode(" o1il  zz-99 ")).toBe("0111ZZ99");
    expect(normalizeSlipCode("ABCD-EFGU")).toBeNull(); // U is not a symbol
    expect(normalizeSlipCode("ABCDEFG")).toBeNull();
    expect(normalizeSlipCode("ABCDEFGHJ")).toBeNull();
    expect(normalizeSlipCode("x".repeat(100))).toBeNull();
    expect(formatSlipCode("ABCDEFGH")).toBe("ABCD-EFGH");
  });

  it("the stored hash is keyed and bound to the tournament", () => {
    const a = slipCodeHash("ABCDEFGH", "t1", "secret-a");
    expect(a).toMatch(/^slip:[0-9a-f]{64}$/);
    expect(slipCodeHash("ABCDEFGH", "t2", "secret-a")).not.toBe(a);
    expect(slipCodeHash("ABCDEFGH", "t1", "secret-b")).not.toBe(a);
    expect(a).not.toContain("ABCDEFGH");
    expect(() => slipSecret({} as NodeJS.ProcessEnv)).toThrow(/AUTH_SECRET/);
  });

  it("the link carries the code in the fragment only", () => {
    expect(slipAccessPath("open-2026", "ABCDEFGH")).toBe("/public/tournaments/open-2026/portal/access#code=ABCD-EFGH");
    expect(slipAccessPath("open-2026")).toBe("/public/tournaments/open-2026/portal/access");
  });
});

describe("policy", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  it("expiry: the last day's end + 2 days, at least 1 day, at most 90 days", () => {
    expect(slipExpiry({ dateFrom: new Date("2026-12-17"), dateTo: new Date("2026-12-19") }, now).toISOString()).toBe("2026-12-22T00:00:00.000Z");
    expect(slipExpiry({ dateFrom: new Date("2026-12-20"), dateTo: null }, now).toISOString()).toBe("2026-12-23T00:00:00.000Z");
    expect(slipExpiry({ dateFrom: null, dateTo: null }, now).toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(slipExpiry({ dateFrom: null, dateTo: new Date("2020-01-01") }, now).toISOString()).toBe("2026-12-18T10:00:00.000Z");
    expect(slipExpiry({ dateFrom: null, dateTo: new Date("2028-01-01") }, now).toISOString()).toBe("2027-03-17T10:00:00.000Z");
  });

  it("a session lives 12 hours, never past its slip", () => {
    expect(slipSessionExpiry(new Date("2026-12-30T00:00:00Z"), now).toISOString()).toBe("2026-12-17T22:00:00.000Z");
    expect(slipSessionExpiry(new Date("2026-12-17T12:00:00Z"), now).toISOString()).toBe("2026-12-17T12:00:00.000Z");
  });

  it("the limits make guessing hopeless (threat model numbers)", () => {
    const space = 32 ** 8;
    const perDay = SLIP_LIMITS.failuresPerTournament.max * (86_400_000 / SLIP_LIMITS.failuresPerTournament.windowMs);
    expect(space).toBe(2 ** 40);
    expect(perDay).toBe(172_800);
    expect((perDay * 365 * 500) / space).toBeLessThan(0.03);
  });

  it("missing = only players without a valid slip", () => {
    expect(playersToIssue(["a", "b", "c"], "missing", new Set(["b"]))).toEqual(["a", "c"]);
    expect(playersToIssue(["a", "b"], "all", new Set(["b"]))).toEqual(["a", "b"]);
  });
});

describe("session cookie", () => {
  const p = { s: "slip1", p: "player1", t: "t1", x: 2_000 };
  it("round-trips; any change, another tournament, another key or expiry fails", () => {
    const v = signSlipCookie(p, "k");
    expect(parseSlipCookie(v, "t1", "k", 1_000)).toEqual(p);
    expect(parseSlipCookie(v, "t2", "k", 1_000)).toBeNull();
    expect(parseSlipCookie(v, "t1", "other", 1_000)).toBeNull();
    expect(parseSlipCookie(v, "t1", "k", 2_000)).toBeNull();
    const [body, sig] = v.split(".");
    const forged = Buffer.from(JSON.stringify({ ...p, p: "player2" })).toString("base64url");
    expect(parseSlipCookie(`${forged}.${sig}`, "t1", "k", 1_000)).toBeNull();
    expect(parseSlipCookie(`${body}.`, "t1", "k", 1_000)).toBeNull();
    expect(parseSlipCookie("garbage", "t1", "k", 1_000)).toBeNull();
    expect(parseSlipCookie(undefined, "t1", "k", 1_000)).toBeNull();
  });
});

describe("usableSlip", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  const row = { id: "r", playerId: "p", tournamentId: "t", scope: "WALK_IN_PORTAL", expiresAt: new Date("2026-12-20"), tournament: { status: "IN_PROGRESS" }, player: { active: true } };
  it("valid only while it exists, is unexpired, its tournament runs and its player is active", () => {
    expect(usableSlip(row, "t", now)).toEqual({ slipId: "r", playerId: "p", expiresAt: row.expiresAt });
    expect(usableSlip(null, "t", now)).toBeNull();
    expect(usableSlip(row, "other", now)).toBeNull();
    expect(usableSlip({ ...row, expiresAt: now }, "t", now)).toBeNull();
    expect(usableSlip({ ...row, tournament: { status: "COMPLETED" } }, "t", now)).toBeNull();
    expect(usableSlip({ ...row, player: { active: false } }, "t", now)).toBeNull();
    expect(usableSlip({ ...row, scope: "TOURNAMENT_PORTAL" }, "t", now)).toBeNull();
  });
});

describe("portal identity", () => {
  const slip = { kind: "slip" as const, playerId: "p1" };
  const email = { kind: "email" as const, email: "anna@x.org" };
  it("a slip speaks for exactly its player; an e-mail for every player with it", () => {
    expect(identityOwnsPlayer(slip, { id: "p1", email: null })).toBe(true);
    expect(identityOwnsPlayer(slip, { id: "p2", email: "anna@x.org" })).toBe(false);
    expect(identityOwnsPlayer(email, { id: "p2", email: "Anna@X.org" })).toBe(true);
    expect(identityOwnsPlayer(email, { id: "p1", email: null })).toBe(false);
  });
  it("submitter marks and the confirm rule", () => {
    expect(identitySubmitter(slip)).toBe("slip:p1");
    expect(identitySubmitter(email)).toBe("anna@x.org");
    expect(identityIsSubmitter(slip, "slip:p1", "p9")).toBe(true);
    expect(identityIsSubmitter(slip, "bob@x.org", "p1")).toBe(true);
    expect(identityIsSubmitter(slip, "bob@x.org", "p2")).toBe(false);
    expect(identityIsSubmitter(email, "ANNA@x.org", "p2")).toBe(true);
  });
  it("audit actor: never the code", () => {
    expect(identityActor(slip)).toEqual({ kind: "PORTAL_PLAYER", emailHash: "slip:p1" });
    expect(identityActor(email).kind).toBe("PORTAL_PLAYER");
  });
});
