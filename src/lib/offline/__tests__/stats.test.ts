/**
 * The pure parts of the offline statistics (Phase 3c). The sync routes' count
 * (`recordSync` through `tracked`) is covered in ./activity.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const executeRaw = vi.fn();
const resolveSetting = vi.fn();
vi.mock("@/lib/db", () => ({ db: { $executeRaw: (...a: unknown[]) => executeRaw(...a) } }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));

import {
  HELLO_RATE_LIMIT,
  HELLO_RATE_LIMIT_PREFIX,
  INSTALLATION_RETENTION_MONTHS,
  addressKey,
  helloBodySchema,
  isDownloadStart,
  isLikelyBot,
  syncCallerOf,
  utcDay,
} from "../stats";
import {
  OFFLINE_HELLO_RATE_LIMIT_PREFIX,
  OFFLINE_HELLO_RATE_LIMIT_WINDOW_MS,
  OFFLINE_INSTALLATION_RETENTION_MONTHS,
  offlineInstallationCutoff,
} from "@/lib/jobs/offline-stats-prune";
import { dailyWindowStart } from "../stats-read";
import { randomUUID } from "node:crypto";

const ID = "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d";
const headers = { "x-openpairing-installation": ID, "x-openpairing-app-version": "0.3.0-abc1234", "x-openpairing-os": "linux-x64" };

beforeEach(() => {
  executeRaw.mockResolvedValue(1);
  resolveSetting.mockResolvedValue(true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("constants shared with the prune job (it does not import the offline code)", () => {
  it("are equal", () => {
    expect(OFFLINE_INSTALLATION_RETENTION_MONTHS).toBe(INSTALLATION_RETENTION_MONTHS);
    expect(OFFLINE_HELLO_RATE_LIMIT_PREFIX).toBe(HELLO_RATE_LIMIT_PREFIX);
    expect(OFFLINE_HELLO_RATE_LIMIT_WINDOW_MS).toBe(HELLO_RATE_LIMIT.windowMs);
  });
  it("the cutoff is 24 UTC months back", () => {
    expect(offlineInstallationCutoff(new Date("2028-12-15T03:00:00Z")).toISOString()).toBe("2026-12-15T03:00:00.000Z");
  });
  it("the 90-day window starts at a UTC midnight", () => {
    expect(dailyWindowStart(new Date("2026-12-17T23:30:00Z")).toISOString()).toBe("2026-09-19T00:00:00.000Z");
    expect(utcDay(new Date("2026-12-17T23:30:00-02:00"))).toBe("2026-12-18");
  });
});

describe("helloBodySchema", () => {
  it("accepts what the binary sends, an id as the binary makes it", () => {
    expect(helloBodySchema.safeParse({ installationId: randomUUID() /* what installation.ts makes */, appVersion: "0.3.0-abc1234", os: "win-x64", locale: "ar" }).success).toBe(true);
  });
  it.each([
    [{ installationId: ID, appVersion: "0.3.0", os: "win-x64" }],
    [{ installationId: ID.toUpperCase(), appVersion: "0.3.0", os: "win-x64", locale: "de" }],
    [{ installationId: ID, appVersion: "", os: "win-x64", locale: "de" }],
    [{ installationId: ID, appVersion: "0.3.0", os: "linux-x64", locale: "de", userId: "u" }],
  ])("refuses %j", (body) => {
    expect(helloBodySchema.safeParse(body).success).toBe(false);
  });
});

describe("syncCallerOf", () => {
  it("reads the installation headers of the sync client", () => {
    expect(syncCallerOf(new Headers(headers))).toEqual({ installationId: ID, appVersion: "0.3.0-abc1234", os: "linux-x64" });
  });
  it.each([
    { ...headers, "x-openpairing-installation": "x" },
    { ...headers, "x-openpairing-os": "mac" },
    { ...headers, "x-openpairing-app-version": "a b" },
    {},
  ])("null for unusable headers %j", (h) => {
    expect(syncCallerOf(new Headers(h))).toBeNull();
  });
});

describe("download counter filters", () => {
  it("isDownloadStart", () => {
    expect(isDownloadStart(null)).toBe(true);
    expect(isDownloadStart("bytes=0-")).toBe(true);
    expect(isDownloadStart("bytes=0-1023")).toBe(true);
    expect(isDownloadStart("bytes=1024-")).toBe(false);
    expect(isDownloadStart("bytes=-500")).toBe(false);
  });
  it("isLikelyBot: browsers pass, robots and libraries do not", () => {
    expect(isLikelyBot("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe(false);
    expect(isLikelyBot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe(false);
    for (const ua of [null, " ", "bingbot/2.0", "Slackbot-LinkExpanding 1.0", "HeadlessChrome/120", "Go-http-client/1.1", "node-fetch/1.0", "UptimeRobot/2.0"]) expect(isLikelyBot(ua)).toBe(true);
  });
  it("addressKey hides the address and changes with the day", () => {
    const a = addressKey("203.0.113.7", new Date("2026-12-17T10:00:00Z"));
    expect(a).not.toContain("203");
    expect(a).toBe(addressKey("203.0.113.7", new Date("2026-12-17T23:00:00Z")));
    expect(a).not.toBe(addressKey("203.0.113.7", new Date("2026-12-18T00:00:00Z")));
    expect(a).not.toBe(addressKey("203.0.113.8", new Date("2026-12-17T10:00:00Z")));
  });
});
