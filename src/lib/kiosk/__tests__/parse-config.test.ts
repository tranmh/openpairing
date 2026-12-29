import { describe, it, expect } from "vitest";
import {
  parseKioskConfig,
  DEFAULT_KIOSK_CONFIG,
  type KioskConfig,
} from "@/lib/kiosk/parse-config";

function toRecord(qs: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(qs)) out[k] = v;
  return out;
}

function b64url(s: string): string {
  return Buffer.from(s, "utf8").toString("base64url");
}

describe("parseKioskConfig", () => {
  it("returns defaults when no params are given", () => {
    expect(parseKioskConfig(new URLSearchParams())).toEqual(DEFAULT_KIOSK_CONFIG);
    expect(parseKioskConfig({})).toEqual(DEFAULT_KIOSK_CONFIG);
  });

  it("parses standard built-in view tokens in order", () => {
    const cfg = parseKioskConfig(toRecord("views=pairings,standings,crosstable"));
    expect(cfg.views).toEqual([
      { kind: "builtin", token: "pairings" },
      { kind: "builtin", token: "standings" },
      { kind: "builtin", token: "crosstable" },
    ]);
  });

  it("dedupes repeated tokens, preserving first occurrence", () => {
    const cfg = parseKioskConfig(toRecord("views=standings,pairings,standings"));
    expect(cfg.views).toEqual([
      { kind: "builtin", token: "standings" },
      { kind: "builtin", token: "pairings" },
    ]);
  });

  it("drops unknown view tokens silently", () => {
    const cfg = parseKioskConfig(toRecord("views=standings,garbage,pairings"));
    expect(cfg.views).toEqual([
      { kind: "builtin", token: "standings" },
      { kind: "builtin", token: "pairings" },
    ]);
  });

  it("falls back to default views when none are valid", () => {
    const cfg = parseKioskConfig(toRecord("views=garbage,unknown"));
    expect(cfg.views).toEqual(DEFAULT_KIOSK_CONFIG.views);
  });

  it("parses an external URL view (ext:<base64url>)", () => {
    const url = "https://example.com/sponsor";
    const cfg = parseKioskConfig(toRecord(`views=standings,ext:${b64url(url)}`));
    expect(cfg.views).toEqual([
      { kind: "builtin", token: "standings" },
      { kind: "external", url },
    ]);
  });

  it("rejects malformed external URLs (invalid base64 or non-http URL)", () => {
    const bad1 = parseKioskConfig(toRecord("views=ext:not!base64!"));
    expect(bad1.views.some((v) => v.kind === "external")).toBe(false);

    const ftp = parseKioskConfig(toRecord(`views=ext:${b64url("ftp://example.com")}`));
    expect(ftp.views.some((v) => v.kind === "external")).toBe(false);

    const noProto = parseKioskConfig(toRecord(`views=ext:${b64url("example.com")}`));
    expect(noProto.views.some((v) => v.kind === "external")).toBe(false);
  });

  it("rejects oversize external URLs (>2KB)", () => {
    const giantUrl = "https://example.com/" + "x".repeat(2100);
    const cfg = parseKioskConfig(toRecord(`views=ext:${b64url(giantUrl)}`));
    expect(cfg.views.some((v) => v.kind === "external")).toBe(false);
  });

  it("parses rotate flag (1 = true, 0 = false)", () => {
    expect(parseKioskConfig(toRecord("rotate=1")).rotate).toBe(true);
    expect(parseKioskConfig(toRecord("rotate=0")).rotate).toBe(false);
    expect(parseKioskConfig(toRecord("rotate=garbage")).rotate).toBe(
      DEFAULT_KIOSK_CONFIG.rotate
    );
  });

  it("clamps interval to [5,600]; garbage falls back to default", () => {
    expect(parseKioskConfig(toRecord("interval=10")).interval).toBe(10);
    expect(parseKioskConfig(toRecord("interval=4")).interval).toBe(5);
    expect(parseKioskConfig(toRecord("interval=9999")).interval).toBe(600);
    expect(parseKioskConfig(toRecord("interval=garbage")).interval).toBe(
      DEFAULT_KIOSK_CONFIG.interval
    );
    expect(parseKioskConfig(toRecord("interval=-3")).interval).toBe(5);
  });

  it("ignores `locale` query param (v1: translations follow NEXT_LOCALE cookie)", () => {
    const cfg = parseKioskConfig(toRecord("locale=de"));
    expect("locale" in cfg).toBe(false);
  });

  it("truncates title at 80 chars (no throw)", () => {
    const long = "x".repeat(120);
    const cfg = parseKioskConfig(toRecord(`title=${encodeURIComponent(long)}`));
    expect(cfg.title?.length).toBeLessThanOrEqual(80);
  });

  it("preserves a normal title verbatim", () => {
    const cfg = parseKioskConfig(toRecord(`title=${encodeURIComponent("Round 5")}`));
    expect(cfg.title).toBe("Round 5");
  });

  it("parses submit flag", () => {
    expect(parseKioskConfig(toRecord("submit=1")).submit).toBe(true);
    expect(parseKioskConfig(toRecord("submit=0")).submit).toBe(false);
    expect(parseKioskConfig(toRecord("")).submit).toBe(false);
  });

  it("parses showHeader flag (default true)", () => {
    expect(parseKioskConfig(toRecord("showHeader=0")).showHeader).toBe(false);
    expect(parseKioskConfig(toRecord("showHeader=1")).showHeader).toBe(true);
    expect(parseKioskConfig(toRecord("")).showHeader).toBe(true);
  });

  it("accepts Next.js searchParams shape (array values use first)", () => {
    const cfg = parseKioskConfig({
      views: ["standings,pairings", "ignored"],
      interval: ["20"],
      rotate: undefined,
    } as Record<string, string | string[] | undefined>);
    expect(cfg.views).toEqual([
      { kind: "builtin", token: "standings" },
      { kind: "builtin", token: "pairings" },
    ]);
    expect(cfg.interval).toBe(20);
    expect(cfg.rotate).toBe(DEFAULT_KIOSK_CONFIG.rotate);
  });

  it("returns a config that survives JSON round-trip (no Map/Set)", () => {
    const cfg = parseKioskConfig(
      toRecord(`views=standings,ext:${b64url("https://example.com")}&interval=15`)
    );
    expect(JSON.parse(JSON.stringify(cfg))).toEqual(cfg);
  });

  it("never throws on garbage input", () => {
    const inputs = [
      "views=&interval=&rotate=&locale=&title=&submit=&showHeader=",
      "views=,,,,,",
      "views=ext:" + b64url(""),
      "interval=NaN",
      "interval=Infinity",
    ];
    for (const qs of inputs) {
      expect(() => parseKioskConfig(toRecord(qs))).not.toThrow();
    }
  });

  it("at least one valid view is always present", () => {
    const cfg: KioskConfig = parseKioskConfig(toRecord("views=&interval=10"));
    expect(cfg.views.length).toBeGreaterThan(0);
  });
});
