/**
 * The follow set a spectator's device registers for a tournament, and the
 * subscription keys it sends — the arbiter's tournament must only ever be
 * followed by its own players / teams, and the server must only POST to
 * real push services.
 */
import { describe, it, expect } from "vitest";
import { MAX_PUSH_FOLLOW_TARGETS, validatePushFollowTargets, type PushFollowTarget } from "../follows";
import {
  base64UrlByteLength,
  extraPushEndpointHosts,
  isValidAuthSecret,
  isValidP256dh,
  MAX_PUSH_ENDPOINT_LENGTH,
  pushEndpointProblem,
} from "../endpoint";

const tournament = {
  playerIds: new Set(["p1", "p2", "p3"]),
  teamIds: new Set(["t1", "t2"]),
};

describe("validatePushFollowTargets", () => {
  it("the whole tournament alone is valid", () => {
    expect(validatePushFollowTargets([{ tournament: true }], tournament)).toBeNull();
  });

  it("the whole tournament listed twice is a duplicate", () => {
    expect(validatePushFollowTargets([{ tournament: true }, { tournament: true }], tournament)).toEqual({
      code: "follow.duplicate",
      params: {},
    });
  });

  it("the same player twice among others is a duplicate", () => {
    const set: PushFollowTarget[] = [{ playerId: "p1" }, { teamId: "t1" }, { playerId: "p1" }];
    expect(validatePushFollowTargets(set, tournament)?.code).toBe("follow.duplicate");
  });

  it("player ids are case-sensitive (cuids): 'P1' is not 'p1'", () => {
    expect(validatePushFollowTargets([{ playerId: "P1" }], tournament)?.code).toBe("follow.unknownPlayer");
  });

  it("a team id used as a player id is an unknown player", () => {
    expect(validatePushFollowTargets([{ playerId: "t1" }], tournament)?.code).toBe("follow.unknownPlayer");
  });

  it("a player id used as a team id is an unknown team", () => {
    expect(validatePushFollowTargets([{ teamId: "p1" }], tournament)?.code).toBe("follow.unknownTeam");
  });

  it("an individual tournament (no teams) refuses any team target", () => {
    expect(
      validatePushFollowTargets([{ teamId: "t1" }], { playerIds: tournament.playerIds, teamIds: new Set() })?.code,
    ).toBe("follow.unknownTeam");
  });

  it("too many targets wins over unknown ids (the count is checked first) and names the maximum", () => {
    const set = Array.from({ length: MAX_PUSH_FOLLOW_TARGETS + 1 }, (_, i) => ({ playerId: `x${i}` }));
    expect(validatePushFollowTargets(set, tournament)).toEqual({ code: "follow.tooMany", params: { max: 20 } });
  });

  it("the first problem in list order is reported: a duplicate before a later unknown player", () => {
    const set: PushFollowTarget[] = [{ playerId: "p1" }, { playerId: "p1" }, { playerId: "nope" }];
    expect(validatePushFollowTargets(set, tournament)?.code).toBe("follow.duplicate");
  });

  it("an unknown player before a later duplicate is reported as unknown", () => {
    const set: PushFollowTarget[] = [{ playerId: "nope" }, { playerId: "p1" }, { playerId: "p1" }];
    expect(validatePushFollowTargets(set, tournament)?.code).toBe("follow.unknownPlayer");
  });

  it("all three players, both teams and the tournament (6 targets) are valid", () => {
    const set: PushFollowTarget[] = [
      { playerId: "p1" },
      { playerId: "p2" },
      { playerId: "p3" },
      { teamId: "t1" },
      { teamId: "t2" },
      { tournament: true },
    ];
    expect(validatePushFollowTargets(set, tournament)).toBeNull();
  });
});

describe("pushEndpointProblem — further corners", () => {
  const env = (hosts: string) => ({ PUSH_EXTRA_ENDPOINT_HOSTS: hosts });

  it("an extra host is matched case-insensitively and trimmed", () => {
    expect(pushEndpointProblem("https://push.example.org/x", env("  Push.Example.ORG , other.example "))).toBeNull();
    expect(pushEndpointProblem("https://other.example/x", env("  Push.Example.ORG , other.example "))).toBeNull();
  });

  it("an extra host does not admit its subdomains (exact host only)", () => {
    expect(pushEndpointProblem("https://a.push.example.org/x", env("push.example.org"))).toBe("host");
  });

  it("empty entries in the extra host list add nothing", () => {
    expect([...extraPushEndpointHosts(env(",, ,"))]).toEqual([]);
  });

  it("an extra host still needs https and the default port", () => {
    expect(pushEndpointProblem("http://push.example.org/x", env("push.example.org"))).toBe("notHttps");
    expect(pushEndpointProblem("https://push.example.org:444/x", env("push.example.org"))).toBe("port");
  });

  it("a deep subdomain of push.apple.com is accepted", () => {
    expect(pushEndpointProblem("https://a.b.web.push.apple.com/x", {})).toBeNull();
  });

  it("an endpoint exactly at the length cap is not refused for length", () => {
    const prefix = "https://fcm.googleapis.com/fcm/send/";
    const url = prefix + "a".repeat(MAX_PUSH_ENDPOINT_LENGTH - prefix.length);
    expect(url.length).toBe(MAX_PUSH_ENDPOINT_LENGTH);
    expect(pushEndpointProblem(url, {})).toBeNull();
    expect(pushEndpointProblem(url + "a", {})).toBe("tooLong");
  });

  it("the length check comes first, even for a non-URL", () => {
    expect(pushEndpointProblem("x".repeat(MAX_PUSH_ENDPOINT_LENGTH + 1), {})).toBe("tooLong");
  });

  it("a data: or javascript: endpoint is not https", () => {
    expect(pushEndpointProblem("javascript:alert(1)", {})).toBe("notHttps");
    expect(pushEndpointProblem("data:text/plain,hi", {})).toBe("notHttps");
  });
});

describe("subscription keys", () => {
  const b64 = (bytes: number[]) => Buffer.from(bytes).toString("base64url");

  it.each([
    ["", null],
    ["A", null],
    ["AA", 1],
    ["AAA", 2],
    ["AAAA", 3],
    ["AAAAA", null],
    ["AA==", 1],
    ["AAA=", 2],
    ["A+B/", null],
    ["AA===", null],
  ])("base64UrlByteLength(%j) = %j", (value, expected) => {
    expect(base64UrlByteLength(value)).toBe(expected);
  });

  it("a P-256 key of 65 bytes starting with 0x04 is valid, padded or not", () => {
    const key = b64([0x04, ...Array(64).fill(7)]);
    expect(isValidP256dh(key)).toBe(true);
    expect(isValidP256dh(key + "=")).toBe(true);
  });

  it("a compressed P-256 key (0x02, 33 bytes) is refused", () => {
    expect(isValidP256dh(b64([0x02, ...Array(32).fill(1)]))).toBe(false);
  });

  it("65 bytes not starting with 0x04 are refused", () => {
    expect(isValidP256dh(b64([0x05, ...Array(64).fill(7)]))).toBe(false);
  });

  it("64 and 66 bytes are refused", () => {
    expect(isValidP256dh(b64([0x04, ...Array(63).fill(7)]))).toBe(false);
    expect(isValidP256dh(b64([0x04, ...Array(65).fill(7)]))).toBe(false);
  });

  it("an auth secret of 15 or 17 bytes is refused, 16 accepted", () => {
    expect(isValidAuthSecret(b64(Array(15).fill(9)))).toBe(false);
    expect(isValidAuthSecret(b64(Array(16).fill(9)))).toBe(true);
    expect(isValidAuthSecret(b64(Array(17).fill(9)))).toBe(false);
  });

  it("a standard-base64 auth secret with '+' or '/' is refused", () => {
    const std = Buffer.from(Array(16).fill(0xfb)).toString("base64");
    expect(std).toMatch(/[+/]/);
    expect(isValidAuthSecret(std)).toBe(false);
  });
});
