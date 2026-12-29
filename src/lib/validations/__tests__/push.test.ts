import { describe, expect, it } from "vitest";
import {
  MAX_PUSH_TARGETS_IN_BODY,
  normalizePushLocale,
  pushFollowsPutSchema,
  pushFollowsQuerySchema,
} from "../push";

const P256DH = Buffer.from([0x04, ...Array.from({ length: 64 }, (_, i) => i)]).toString("base64url");
const AUTH = Buffer.from(Array.from({ length: 16 }, (_, i) => i + 1)).toString("base64url");
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc:APA91b";

function body(overrides: Record<string, unknown> = {}) {
  return {
    subscription: { endpoint: ENDPOINT, keys: { p256dh: P256DH, auth: AUTH } },
    locale: "en",
    targets: [{ playerId: "p1" }, { teamId: "t1" }, { tournament: true }],
    ...overrides,
  };
}

describe("normalizePushLocale", () => {
  it.each([
    ["en", "en"],
    ["en-US", "en"],
    ["FR-ca", "fr"],
    ["xx", "de"],
    ["", "de"],
    [null, "de"],
    [undefined, "de"],
  ])("%s → %s", (input, expected) => {
    expect(normalizePushLocale(input)).toBe(expected);
  });
});

describe("pushFollowsPutSchema", () => {
  it("parses a browser subscription and drops extra members", () => {
    const parsed = pushFollowsPutSchema.parse(
      body({ subscription: { endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: P256DH, auth: AUTH } } }),
    );
    expect(parsed).toEqual({
      subscription: { endpoint: ENDPOINT, keys: { p256dh: P256DH, auth: AUTH } },
      locale: "en",
      targets: [{ playerId: "p1" }, { teamId: "t1" }, { tournament: true }],
    });
  });

  it("normalises the locale and defaults a missing one", () => {
    expect(pushFollowsPutSchema.parse(body({ locale: "en-GB" })).locale).toBe("en");
    expect(pushFollowsPutSchema.parse(body({ locale: "tlh" })).locale).toBe("de");
    const { locale: _locale, ...withoutLocale } = body();
    expect(pushFollowsPutSchema.parse(withoutLocale).locale).toBe("de");
  });

  it("accepts an empty target list (unfollow)", () => {
    expect(pushFollowsPutSchema.parse(body({ targets: [] })).targets).toEqual([]);
  });

  it.each([
    ["a disallowed host", { subscription: { endpoint: "https://evil.example/x", keys: { p256dh: P256DH, auth: AUTH } } }],
    ["plain http", { subscription: { endpoint: "http://fcm.googleapis.com/x", keys: { p256dh: P256DH, auth: AUTH } } }],
    ["a short p256dh", { subscription: { endpoint: ENDPOINT, keys: { p256dh: AUTH, auth: AUTH } } }],
    ["a long auth", { subscription: { endpoint: ENDPOINT, keys: { p256dh: P256DH, auth: P256DH } } }],
    ["missing keys", { subscription: { endpoint: ENDPOINT } }],
    ["a target with two ids", { targets: [{ playerId: "p1", teamId: "t1" }] }],
    ["tournament: false", { targets: [{ tournament: false }] }],
    ["an empty id", { targets: [{ playerId: "" }] }],
    ["an unknown target", { targets: [{ roundId: "r1" }] }],
    ["too many targets", { targets: Array.from({ length: MAX_PUSH_TARGETS_IN_BODY + 1 }, (_, i) => ({ playerId: `p${i}` })) }],
    ["no targets array", { targets: undefined }],
  ])("refuses %s", (_label, overrides) => {
    expect(pushFollowsPutSchema.safeParse(body(overrides)).success).toBe(false);
  });
});

describe("pushFollowsQuerySchema", () => {
  it("takes any endpoint string up to the cap", () => {
    expect(pushFollowsQuerySchema.parse({ endpoint: "https://evil.example/x" })).toEqual({ endpoint: "https://evil.example/x" });
    expect(pushFollowsQuerySchema.safeParse({ endpoint: "" }).success).toBe(false);
    expect(pushFollowsQuerySchema.safeParse({ endpoint: "x".repeat(2049) }).success).toBe(false);
    expect(pushFollowsQuerySchema.safeParse({}).success).toBe(false);
  });
});
