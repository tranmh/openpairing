import { describe, expect, it } from "vitest";
import {
  FALLBACK_TITLE,
  NOTIFICATION_BADGE,
  NOTIFICATION_ICON,
  buildNotification,
  chooseClickTarget,
  notificationClickUrl,
  parsePushPayload,
  sanitizeNotificationUrl,
} from "../push";

const ORIGIN = "https://openpairing.example";

describe("parsePushPayload", () => {
  it("reads a well-formed payload", () => {
    const text = JSON.stringify({
      title: "Runde 3 ist ausgelost",
      body: "Brett 4: Weiß gegen Müller",
      tag: "t1:r3:p7",
      url: "/public/tournaments/open-2026/pairings?round=3",
    });
    expect(parsePushPayload(text, ORIGIN)).toEqual({
      title: "Runde 3 ist ausgelost",
      body: "Brett 4: Weiß gegen Müller",
      tag: "t1:r3:p7",
      url: "/public/tournaments/open-2026/pairings?round=3",
    });
  });

  it.each([
    ["no payload", null],
    ["an empty payload", ""],
    ["non-JSON text", "round 3 is out"],
    ["a JSON array", "[1,2]"],
    ["JSON null", "null"],
    ["a JSON string", '"hello"'],
    ["a JSON number", "42"],
  ])("falls back for %s without throwing", (_label, text) => {
    expect(parsePushPayload(text, ORIGIN)).toEqual({
      title: FALLBACK_TITLE,
      body: "",
      tag: "",
      url: "/",
    });
  });

  it("fills fields of the wrong type with fallbacks", () => {
    const text = JSON.stringify({ title: 7, body: { x: 1 }, tag: null, url: 3 });
    expect(parsePushPayload(text, ORIGIN)).toEqual({
      title: FALLBACK_TITLE,
      body: "",
      tag: "",
      url: "/",
    });
  });

  it("uses the fallback title for a blank title", () => {
    const text = JSON.stringify({ title: "   ", body: "b", tag: "t", url: "/x" });
    expect(parsePushPayload(text, ORIGIN).title).toBe(FALLBACK_TITLE);
  });

  it("sanitises the url", () => {
    const text = JSON.stringify({ title: "t", url: "https://evil.example/phish" });
    expect(parsePushPayload(text, ORIGIN).url).toBe("/");
  });
});

describe("buildNotification", () => {
  it("builds the showNotification arguments with icon, badge, renotify and data.url", () => {
    expect(
      buildNotification({ title: "T", body: "B", tag: "tag-1", url: "/public/tournaments/a" }),
    ).toEqual({
      title: "T",
      options: {
        body: "B",
        tag: "tag-1",
        renotify: true,
        icon: NOTIFICATION_ICON,
        badge: NOTIFICATION_BADGE,
        data: { url: "/public/tournaments/a" },
      },
    });
  });

  it("leaves out tag and renotify without a tag (renotify without a tag throws in browsers)", () => {
    const { options } = buildNotification({ title: "T", body: "", tag: "", url: "/" });
    expect(options).not.toHaveProperty("tag");
    expect(options).not.toHaveProperty("renotify");
  });

  it("points at icons that exist in public/", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    for (const src of [NOTIFICATION_ICON, NOTIFICATION_BADGE]) {
      expect(existsSync(join(process.cwd(), "public", src))).toBe(true);
    }
  });
});

describe("sanitizeNotificationUrl", () => {
  it.each([
    ["/", "/"],
    ["/public/tournaments/abc", "/public/tournaments/abc"],
    ["/public/tournaments/abc/pairings?round=2", "/public/tournaments/abc/pairings?round=2"],
    ["/public/tournaments/abc#board-3", "/public/tournaments/abc#board-3"],
    ["  /public/tournaments/abc  ", "/public/tournaments/abc"],
    ["/public/../tournaments", "/tournaments"],
  ])("accepts the relative path %s", (raw, expected) => {
    expect(sanitizeNotificationUrl(raw, ORIGIN)).toBe(expected);
  });

  it.each([
    ["an absolute foreign URL", "https://evil.example/x"],
    ["an absolute same-origin URL", `${ORIGIN}/public/tournaments/abc`],
    ["a protocol-relative URL", "//evil.example/x"],
    ["a backslash URL", "/\\evil.example/x"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a data: URL", "data:text/html,<p>x</p>"],
    ["a relative path without a slash", "public/tournaments/abc"],
    ["an empty string", ""],
    ["a number", 5],
    ["undefined", undefined],
    ["null", null],
  ])("rejects %s", (_label, raw) => {
    expect(sanitizeNotificationUrl(raw, ORIGIN)).toBe("/");
  });
});

describe("notificationClickUrl", () => {
  it("reads data.url", () => {
    expect(notificationClickUrl({ url: "/public/tournaments/a" }, ORIGIN)).toBe(
      "/public/tournaments/a",
    );
  });

  it.each([null, undefined, "x", 3, {}, { url: "https://evil.example" }])(
    "falls back to / for %j",
    (data) => {
      expect(notificationClickUrl(data, ORIGIN)).toBe("/");
    },
  );
});

describe("chooseClickTarget", () => {
  const path = "/public/tournaments/abc/pairings?round=3";
  const win = (url: string) => ({ url });

  it("focuses a window already on the page", () => {
    const onPage = win(`${ORIGIN}${path}`);
    const target = chooseClickTarget(
      [win(`${ORIGIN}/public/tournaments/other`), onPage],
      path,
      ORIGIN,
    );
    expect(target).toEqual({ action: "focus", client: onPage });
  });

  it("ignores the hash when matching the page", () => {
    const onPage = win(`${ORIGIN}${path}#board-2`);
    expect(chooseClickTarget([onPage], path, ORIGIN)).toEqual({
      action: "focus",
      client: onPage,
    });
  });

  it("does not focus the same path with another query", () => {
    const other = win(`${ORIGIN}/tournaments/x`);
    expect(
      chooseClickTarget(
        [other, win(`${ORIGIN}/public/tournaments/abc/pairings?round=2`)],
        path,
        ORIGIN,
      ).action,
    ).toBe("navigate");
  });

  it("navigates a public window when none is on the page", () => {
    const publicWin = win(`${ORIGIN}/public/tournaments/abc/standings`);
    expect(
      chooseClickTarget([win(`${ORIGIN}/tournaments/abc`), publicWin], path, ORIGIN),
    ).toEqual({ action: "navigate", client: publicWin });
  });

  it("never navigates a window outside /public/ (unsaved arbiter forms)", () => {
    expect(
      chooseClickTarget(
        [
          win(`${ORIGIN}/tournaments/abc/players`),
          win(`${ORIGIN}/`),
          win(`${ORIGIN}/publicity`),
        ],
        path,
        ORIGIN,
      ),
    ).toEqual({ action: "open" });
  });

  it.each([
    "/public/tournaments/abc/register",
    "/public/tournaments/abc/portal",
    "/public/tournaments/abc/portal/access",
    "/public/tournaments/abc/manage",
    "/public/email-preferences?token=t",
    "/public/profile/claim",
  ])("never navigates a window on the personal page %s (form being filled in)", (page) => {
    expect(chooseClickTarget([win(`${ORIGIN}${page}`)], path, ORIGIN)).toEqual({
      action: "open",
    });
  });

  it("navigates another public window instead of one on a personal page", () => {
    const register = win(`${ORIGIN}/public/tournaments/abc/register`);
    const portal = win(`${ORIGIN}/public/tournaments/abc/portal`);
    const standings = win(`${ORIGIN}/public/tournaments/abc/players`);
    expect(chooseClickTarget([register, portal, standings], path, ORIGIN)).toEqual({
      action: "navigate",
      client: standings,
    });
  });

  it("ignores windows of another origin and unparsable urls", () => {
    expect(
      chooseClickTarget(
        [win(`https://evil.example${path}`), win("not a url")],
        path,
        ORIGIN,
      ),
    ).toEqual({ action: "open" });
  });

  it("opens a window when there is none", () => {
    expect(chooseClickTarget([], "/", ORIGIN)).toEqual({ action: "open" });
  });
});
