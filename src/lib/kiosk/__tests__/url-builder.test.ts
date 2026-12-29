import { describe, it, expect } from "vitest";
import { parseKioskConfig, DEFAULT_KIOSK_CONFIG } from "@/lib/kiosk/parse-config";
import { buildKioskUrl, serializeKioskConfig } from "@/lib/kiosk/url-builder";

function toRecord(qs: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(qs)) out[k] = v;
  return out;
}

describe("buildKioskUrl", () => {
  it("returns a relative path joined with the kiosk slug", () => {
    const url = buildKioskUrl("/public/kiosk/my-tournament", DEFAULT_KIOSK_CONFIG);
    expect(url.startsWith("/public/kiosk/my-tournament")).toBe(true);
  });

  it("omits default values from the URL (compact)", () => {
    const url = buildKioskUrl("/public/kiosk/x", DEFAULT_KIOSK_CONFIG);
    expect(url.includes("rotate=")).toBe(false);
    expect(url.includes("interval=")).toBe(false);
    expect(url.includes("showHeader=")).toBe(false);
    expect(url.includes("submit=")).toBe(false);
  });

  it("includes only non-default fields", () => {
    const cfg = {
      ...DEFAULT_KIOSK_CONFIG,
      interval: 10,
      submit: true,
    };
    const url = buildKioskUrl("/public/kiosk/x", cfg);
    expect(url).toContain("interval=10");
    expect(url).toContain("submit=1");
    expect(url).not.toContain("rotate=");
  });
});

describe("parse ↔ build round-trip", () => {
  const cases = [
    DEFAULT_KIOSK_CONFIG,
    {
      ...DEFAULT_KIOSK_CONFIG,
      rotate: false,
      interval: 60,
      title: "Tournament Hall A",
      submit: true,
    },
    {
      ...DEFAULT_KIOSK_CONFIG,
      views: [
        { kind: "builtin", token: "ko-bracket" } as const,
        { kind: "external", url: "https://example.org/sponsors" } as const,
        { kind: "builtin", token: "standings" } as const,
      ],
      interval: 45,
    },
    {
      ...DEFAULT_KIOSK_CONFIG,
      views: [{ kind: "builtin", token: "team-standings" } as const],
      showHeader: false,
    },
  ];

  for (const [i, cfg] of cases.entries()) {
    it(`round-trips case ${i}`, () => {
      const url = buildKioskUrl("/public/kiosk/x", cfg);
      const qs = url.split("?")[1] ?? "";
      const parsed = parseKioskConfig(toRecord(qs));
      expect(parsed).toEqual(cfg);
    });
  }
});

describe("serializeKioskConfig", () => {
  it("returns URLSearchParams that round-trip", () => {
    const params = serializeKioskConfig({
      ...DEFAULT_KIOSK_CONFIG,
      interval: 15,
      submit: true,
    });
    const parsed = parseKioskConfig(params);
    expect(parsed.interval).toBe(15);
    expect(parsed.submit).toBe(true);
  });
});
