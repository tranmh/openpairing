import { describe, expect, it } from "vitest";
import {
  canPick,
  detectPushState,
  filterPlayers,
  followCacheKey,
  hasTarget,
  initialSelection,
  iosVersion,
  isInAppBrowser,
  isIOS,
  isLimitReached,
  matchesPlayerQuery,
  MAX_PUSH_FOLLOW_TARGETS,
  cacheAction,
  FOLLOW_CACHE_MAX_AGE_MS,
  readFollowCacheEntry,
  serializeFollowCache,
  readFollowParam,
  sameTargets,
  stripNames,
  subscriptionBody,
  subscriptionKeyMatches,
  targetKey,
  toggleTarget,
  urlBase64ToUint8Array,
  type PushCapabilities,
  type PushFollowTargetView,
} from "../push-logic";

const UA = {
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  desktopFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  iphone17:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  iphone16_3:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0.0",
  androidWhatsApp:
    "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 WhatsApp/2.24",
};

function caps(overrides: Partial<PushCapabilities> = {}): PushCapabilities {
  return {
    userAgent: UA.androidChrome,
    maxTouchPoints: 5,
    standalone: false,
    secureContext: true,
    hasServiceWorker: true,
    hasPushManager: true,
    hasNotification: true,
    permission: "default",
    ...overrides,
  };
}

describe("iOS detection", () => {
  it("finds iPhone and iPad user agents", () => {
    expect(isIOS(UA.iphone17, 5)).toBe(true);
    expect(isIOS(UA.iphoneChrome, 5)).toBe(true);
  });

  it("finds an iPad on iPadOS that reports itself as a Mac with touch", () => {
    expect(isIOS(UA.macSafari, 5)).toBe(true);
    expect(isIOS(UA.macSafari, 0)).toBe(false);
  });

  it("is false for Android and desktop", () => {
    expect(isIOS(UA.androidChrome, 5)).toBe(false);
    expect(isIOS(UA.desktopFirefox, 0)).toBe(false);
  });

  it("reads the iOS version", () => {
    expect(iosVersion(UA.iphone17)).toBeCloseTo(17.04);
    expect(iosVersion(UA.iphone16_3)).toBeCloseTo(16.03);
    expect(iosVersion(UA.macSafari)).toBeCloseTo(17.04);
    expect(iosVersion("nothing")).toBeNull();
  });

  it("recognises in-app browsers", () => {
    expect(isInAppBrowser(UA.iphoneInstagram)).toBe(true);
    expect(isInAppBrowser(UA.androidWhatsApp)).toBe(true);
    expect(isInAppBrowser(UA.androidChrome)).toBe(false);
  });
});

describe("detectPushState", () => {
  it("Android Chrome: ready, subscribed with a granted subscription", () => {
    expect(detectPushState(caps(), false)).toBe("ready");
    expect(detectPushState(caps({ permission: "granted" }), true)).toBe("subscribed");
    // A subscription without permission (reset by the user): ready, Save asks again.
    expect(detectPushState(caps({ permission: "default" }), true)).toBe("ready");
  });

  it("denied wins over a subscription", () => {
    expect(detectPushState(caps({ permission: "denied" }), true)).toBe("denied");
  });

  it("iPhone in a Safari tab (no PushManager there): ios-needs-install", () => {
    expect(
      detectPushState(caps({ userAgent: UA.iphone17, hasPushManager: false, hasNotification: false }), false),
    ).toBe("ios-needs-install");
  });

  it("iPad posing as a Mac, not standalone: ios-needs-install", () => {
    expect(detectPushState(caps({ userAgent: UA.macSafari, maxTouchPoints: 5 }), false)).toBe("ios-needs-install");
  });

  it("iPhone from the home screen: ready", () => {
    expect(detectPushState(caps({ userAgent: UA.iphone17, standalone: true }), false)).toBe("ready");
  });

  it("iPhone before iOS 16.4: unsupported, even from the home screen", () => {
    expect(detectPushState(caps({ userAgent: UA.iphone16_3, standalone: true }), false)).toBe("unsupported");
  });

  it("in-app browsers: unsupported (iOS: no home-screen step either)", () => {
    expect(detectPushState(caps({ userAgent: UA.iphoneInstagram, hasPushManager: false }), false)).toBe("unsupported");
    expect(detectPushState(caps({ userAgent: UA.androidWhatsApp, hasPushManager: false }), false)).toBe("unsupported");
  });

  it("missing APIs or an insecure context: unsupported", () => {
    expect(detectPushState(caps({ hasPushManager: false }), false)).toBe("unsupported");
    expect(detectPushState(caps({ hasServiceWorker: false }), false)).toBe("unsupported");
    expect(detectPushState(caps({ hasNotification: false, permission: null }), false)).toBe("unsupported");
    expect(detectPushState(caps({ secureContext: false }), false)).toBe("unsupported");
  });

  it("desktop Firefox and Mac Safari without touch: ready", () => {
    expect(detectPushState(caps({ userAgent: UA.desktopFirefox, maxTouchPoints: 0 }), false)).toBe("ready");
    expect(detectPushState(caps({ userAgent: UA.macSafari, maxTouchPoints: 0 }), false)).toBe("ready");
  });

  it("only ready and subscribed show the picker", () => {
    expect(canPick("ready")).toBe(true);
    expect(canPick("subscribed")).toBe(true);
    expect(canPick("denied")).toBe(false);
    expect(canPick("unsupported")).toBe(false);
    expect(canPick("ios-needs-install")).toBe(false);
  });
});

describe("VAPID key", () => {
  // 65 bytes: 0x04 then 0..63 — a P-256 public key's shape.
  const bytes = Uint8Array.from([0x04, ...Array.from({ length: 64 }, (_, i) => i)]);
  const key = Buffer.from(bytes).toString("base64url");

  it("decodes base64url without padding", () => {
    expect(Array.from(urlBase64ToUint8Array(key))).toEqual(Array.from(bytes));
    expect(Array.from(urlBase64ToUint8Array("-_8"))).toEqual([0xfb, 0xff]);
  });

  it("compares an existing subscription's key", () => {
    expect(subscriptionKeyMatches(bytes.buffer, key)).toBe(true);
    const other = Uint8Array.from(bytes);
    other[10] = 99;
    expect(subscriptionKeyMatches(other.buffer, key)).toBe(false);
    expect(subscriptionKeyMatches(new Uint8Array(3).buffer, key)).toBe(false);
    expect(subscriptionKeyMatches(null, key)).toBe(true);
  });

  it("builds the PUT body's subscription and refuses an incomplete one", () => {
    expect(subscriptionBody({ endpoint: "https://x/1", keys: { p256dh: "a", auth: "b" } })).toEqual({
      endpoint: "https://x/1",
      keys: { p256dh: "a", auth: "b" },
    });
    expect(subscriptionBody({ endpoint: "https://x/1" })).toBeNull();
    expect(subscriptionBody(null)).toBeNull();
  });
});

describe("follow set", () => {
  const anna: PushFollowTargetView = { playerId: "p1", name: "Anna" };
  const ben: PushFollowTargetView = { playerId: "p2", name: "Ben" };
  const team: PushFollowTargetView = { teamId: "t1", name: "SK Altbach" };
  const all: PushFollowTargetView = { tournament: true };

  it("keys targets like the server's duplicate check", () => {
    expect(targetKey(anna)).toBe("p:p1");
    expect(targetKey(team)).toBe("t:t1");
    expect(targetKey(all)).toBe("all");
    expect(hasTarget([anna, all], { tournament: true })).toBe(true);
    expect(hasTarget([anna], { playerId: "p2" })).toBe(false);
  });

  it("toggles on and off", () => {
    const on = toggleTarget([anna], ben);
    expect(on).toEqual({ targets: [anna, ben], refused: false });
    expect(toggleTarget(on.targets, { playerId: "p1", name: "Anna" })).toEqual({ targets: [ben], refused: false });
  });

  it("refuses the 21st target and still allows removing at the limit", () => {
    const full = Array.from({ length: MAX_PUSH_FOLLOW_TARGETS }, (_, i) => ({ playerId: `p${i}`, name: `P${i}` }));
    expect(isLimitReached(full)).toBe(true);
    expect(isLimitReached(full.slice(1))).toBe(false);
    const refused = toggleTarget(full, all);
    expect(refused.refused).toBe(true);
    expect(refused.targets).toHaveLength(MAX_PUSH_FOLLOW_TARGETS);
    expect(toggleTarget(full, full[0]).targets).toHaveLength(MAX_PUSH_FOLLOW_TARGETS - 1);
  });

  it("strips names for the strict request schema", () => {
    expect(stripNames([anna, team, all])).toEqual([{ playerId: "p1" }, { teamId: "t1" }, { tournament: true }]);
  });

  it("compares sets regardless of order and names", () => {
    expect(sameTargets([anna, all], [all, { playerId: "p1", name: "renamed" }])).toBe(true);
    expect(sameTargets([anna], [anna, ben])).toBe(false);
    expect(sameTargets([anna], [ben])).toBe(false);
    expect(sameTargets([], [])).toBe(true);
  });
});

describe("player search", () => {
  const players = [
    { id: "1", name: "Müller, Anna", startingRank: 1 },
    { id: "2", name: "Weiß, Sabine", startingRank: 2 },
    { id: "3", name: "José García", startingRank: 3, teamName: "SK Altbach" },
    { id: "4", name: "Schmidt, Ben", startingRank: 12 },
  ];

  it("is case- and diacritics-insensitive, German folds included", () => {
    expect(matchesPlayerQuery(players[0], "muller")).toBe(true);
    expect(matchesPlayerQuery(players[0], "MUELLER")).toBe(true);
    expect(matchesPlayerQuery(players[0], "Müll")).toBe(true);
    expect(matchesPlayerQuery(players[1], "weiss")).toBe(true);
    expect(matchesPlayerQuery(players[2], "jose garcia")).toBe(true);
    expect(matchesPlayerQuery(players[3], "müller")).toBe(false);
  });

  it("a number matches the starting rank exactly", () => {
    expect(filterPlayers(players, "12").shown.map((p) => p.id)).toEqual(["4"]);
    expect(filterPlayers(players, "1").shown.map((p) => p.id)).toEqual(["1"]);
  });

  it("an empty query matches everyone", () => {
    expect(filterPlayers(players, "  ").total).toBe(4);
  });

  it("renders at most the limit and counts the rest (no silent cap)", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}` }));
    const result = filterPlayers(many, "player");
    expect(result.shown).toHaveLength(50);
    expect(result.total).toBe(120);
    expect(result.hidden).toBe(70);
    expect(filterPlayers(many, "player", 200).hidden).toBe(0);
  });
});

describe("?follow= and the opening selection", () => {
  const players = [
    { id: "p1", name: "Anna" },
    { id: "p2", name: "Ben" },
  ];

  it("reads a known player id only", () => {
    expect(readFollowParam(new URLSearchParams("follow=p2"), players)).toBe(players[1]);
    expect(readFollowParam(new URLSearchParams("follow=nope"), players)).toBeNull();
    expect(readFollowParam(new URLSearchParams("follow="), players)).toBeNull();
    expect(readFollowParam(new URLSearchParams(""), players)).toBeNull();
    expect(readFollowParam(null, players)).toBeNull();
  });

  it("adds the ?follow= player to what the device follows", () => {
    expect(initialSelection([{ tournament: true }], players[1])).toEqual({
      targets: [{ tournament: true }, { playerId: "p2", name: "Ben" }],
      refused: false,
    });
    expect(initialSelection([{ playerId: "p2", name: "Ben" }], players[1]).targets).toHaveLength(1);
    expect(initialSelection([], null)).toEqual({ targets: [], refused: false });
  });

  it("says so when the ?follow= player does not fit any more", () => {
    const full = Array.from({ length: MAX_PUSH_FOLLOW_TARGETS }, (_, i) => ({ playerId: `x${i}`, name: `X${i}` }));
    expect(initialSelection(full, players[0]).refused).toBe(true);
  });
});

describe("follow cache", () => {
  const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
  const A = [{ playerId: "p1", name: "A" }];

  it("is per tournament and keeps the endpoint, the targets and when the server was last asked", () => {
    expect(followCacheKey("stadt")).toBe("op2.push.follows.stadt");
    const raw = serializeFollowCache("https://e/1", A, NOW);
    expect(JSON.parse(raw)).toEqual({ endpoint: "https://e/1", targets: A, checkedAt: NOW });
    expect(readFollowCacheEntry(raw)).toEqual({ endpoint: "https://e/1", targets: A, checkedAt: NOW });
  });

  it("drops malformed targets and refuses garbage", () => {
    const raw = JSON.stringify({ endpoint: "https://e/1", targets: [...A, { bogus: 1 }], checkedAt: NOW });
    expect(readFollowCacheEntry(raw)?.targets).toEqual(A);
    expect(readFollowCacheEntry("not json")).toBeNull();
    expect(readFollowCacheEntry(null)).toBeNull();
    expect(readFollowCacheEntry(JSON.stringify({ targets: A }))).toBeNull();
    expect(readFollowCacheEntry(JSON.stringify({ endpoint: "https://e/1", targets: "x" }))).toBeNull();
  });

  it("an entry of the version without a timestamp reads with checkedAt null", () => {
    const raw = JSON.stringify({ endpoint: "https://e/1", targets: A });
    expect(readFollowCacheEntry(raw)).toEqual({ endpoint: "https://e/1", targets: A, checkedAt: null });
    const bad = JSON.stringify({ endpoint: "https://e/1", targets: A, checkedAt: "yesterday" });
    expect(readFollowCacheEntry(bad)?.checkedAt).toBeNull();
  });
});

describe("cacheAction (what a page load does with the cached follows)", () => {
  const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
  const A = [{ playerId: "p1", name: "A" }];
  const entry = (endpoint: string, checkedAt: number | null, targets = A) => ({ endpoint, targets, checkedAt });

  it("the stale limit is 30 minutes", () => {
    expect(FOLLOW_CACHE_MAX_AGE_MS).toBe(30 * 60 * 1000);
  });

  it("no entry: ask the server", () => {
    expect(cacheAction(null, "https://e/1", "granted", NOW)).toBe("query");
  });

  it("a fresh entry of this subscription: use it, no request", () => {
    expect(cacheAction(entry("https://e/1", NOW), "https://e/1", "granted", NOW)).toBe("use");
    expect(cacheAction(entry("https://e/1", NOW - FOLLOW_CACHE_MAX_AGE_MS + 1000), "https://e/1", "granted", NOW)).toBe("use");
  });

  it("an entry older than 30 minutes: show it, revalidate in the background", () => {
    expect(cacheAction(entry("https://e/1", NOW - FOLLOW_CACHE_MAX_AGE_MS - 1000), "https://e/1", "granted", NOW)).toBe(
      "revalidate",
    );
  });

  it("an entry without a timestamp (written by the earlier version) counts as stale", () => {
    expect(cacheAction(entry("https://e/1", null), "https://e/1", "granted", NOW)).toBe("revalidate");
  });

  it("a timestamp in the future (clock changed) counts as stale", () => {
    expect(cacheAction(entry("https://e/1", NOW + 60 * 60 * 1000), "https://e/1", "granted", NOW)).toBe("revalidate");
  });

  it("the browser rotated its subscription, permission still granted: re-save the targets with the new one", () => {
    expect(cacheAction(entry("https://e/old", NOW), "https://e/new", "granted", NOW)).toBe("resave");
    // Age does not matter: the old endpoint is dead either way.
    expect(cacheAction(entry("https://e/old", null), "https://e/new", "granted", NOW)).toBe("resave");
  });

  it.each(["default", "denied", null] as const)(
    "rotated, but permission %s: never re-save (no prompt outside the Save click), ask the server",
    (permission) => {
      expect(cacheAction(entry("https://e/old", NOW), "https://e/new", permission, NOW)).toBe("query");
    },
  );

  it("rotated with an empty cached set: nothing to re-save, ask the server", () => {
    expect(cacheAction(entry("https://e/old", NOW, []), "https://e/new", "granted", NOW)).toBe("query");
  });
});
