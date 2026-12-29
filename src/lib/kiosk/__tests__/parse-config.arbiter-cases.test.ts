/**
 * The kiosk URL an arbiter sets up for the screen in the playing hall:
 * every view token, interval boundaries, titles with long / emoji / RTL text,
 * external slides, and the round trip setup form → URL → screen.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_KIOSK_CONFIG, parseKioskConfig, type KioskConfig } from "../parse-config";
import { buildKioskUrl, serializeKioskConfig } from "../url-builder";
import { KIOSK_VIEW_TOKENS, kioskConfigSchema } from "@/lib/validations/kiosk-config";

const parse = (qs: string) => parseKioskConfig(new URLSearchParams(qs));
const ext = (url: string) => "ext:" + Buffer.from(url, "utf8").toString("base64url");

describe("view tokens", () => {
  it.each(KIOSK_VIEW_TOKENS)("the single view '%s' is accepted", (token) => {
    expect(parse(`views=${token}`).views).toEqual([{ kind: "builtin", token }]);
  });

  it("all seven tokens in reverse order keep that order", () => {
    const reversed = [...KIOSK_VIEW_TOKENS].reverse();
    expect(parse(`views=${reversed.join(",")}`).views.map((v) => (v.kind === "builtin" ? v.token : ""))).toEqual(reversed);
  });

  it("tokens are case-sensitive: 'Standings' is unknown", () => {
    expect(parse("views=Standings,pairings").views).toEqual([{ kind: "builtin", token: "pairings" }]);
  });

  it("blanks around tokens (also '+' as a space) are ignored", () => {
    expect(parse("views=+standings+,%20latest").views).toEqual([
      { kind: "builtin", token: "standings" },
      { kind: "builtin", token: "latest" },
    ]);
  });

  it("empty segments (',,') are skipped", () => {
    expect(parse("views=,,ko-bracket,,").views).toEqual([{ kind: "builtin", token: "ko-bracket" }]);
  });

  it("an empty views parameter gives the defaults", () => {
    expect(parse("views=").views).toEqual(DEFAULT_KIOSK_CONFIG.views);
  });

  it("the same external slide twice is shown once", () => {
    const e = ext("https://club.example/sponsor");
    expect(parse(`views=${e},standings,${e}`).views).toHaveLength(2);
  });

  it("an external URL with umlauts and a query string round-trips", () => {
    const url = "https://verein.example/Ergebnisse?runde=3&gruppe=Jugend%20U12&ort=München";
    expect(parse(`views=${ext(url)}`).views).toEqual([{ kind: "external", url }]);
  });

  it.each([
    ["javascript:alert(1)"],
    ["file:///etc/passwd"],
    ["data:text/html,<b>x</b>"],
    ["ftp://files.example/a"],
    ["//no-scheme.example"],
  ])("an external slide %s is refused", (url) => {
    expect(parse(`views=${ext(url)}`).views).toEqual(DEFAULT_KIOSK_CONFIG.views);
  });

  it("an 'ext:' token with standard-base64 padding is refused", () => {
    const padded = "ext:" + Buffer.from("https://a.example/x").toString("base64");
    expect(padded.endsWith("=")).toBe(true);
    expect(parse(`views=${encodeURIComponent(padded)}`).views).toEqual(DEFAULT_KIOSK_CONFIG.views);
  });

  it("a bare 'ext:' is refused", () => {
    expect(parse("views=ext:,latest").views).toEqual([{ kind: "builtin", token: "latest" }]);
  });

  it("an external URL of exactly 2048 characters is accepted, 2049 refused", () => {
    const base = "https://a.example/";
    const ok = base + "x".repeat(2048 - base.length);
    expect(parse(`views=${ext(ok)}`).views).toEqual([{ kind: "external", url: ok }]);
    expect(parse(`views=${ext(ok + "x")}`).views).toEqual(DEFAULT_KIOSK_CONFIG.views);
  });
});

describe("interval", () => {
  it.each([
    ["5", 5],
    ["4", 5],
    ["4.9", 5],
    ["600", 600],
    ["601", 600],
    ["59.99", 59],
    ["-30", 5],
    ["0", 5],
    ["1e2", 100],
    [" 45 ", 45],
    ["abc", 30],
    ["Infinity", 30],
    ["NaN", 30],
  ])("interval=%j → %i seconds", (raw, expected) => {
    expect(parse(`interval=${encodeURIComponent(raw)}`).interval).toBe(expected);
  });

  it("every parsed interval satisfies the config schema", () => {
    for (const raw of ["-1e9", "1e9", "3.5", "600.9", "5.0"]) {
      expect(kioskConfigSchema.safeParse(parse(`interval=${raw}`)).success).toBe(true);
    }
  });
});

describe("flags and title", () => {
  it.each([
    ["rotate", "true", true],
    ["rotate", "0", false],
    ["submit", "true", false],
    ["submit", "1", true],
    ["showHeader", "no", true],
    ["showHeader", "0", false],
  ] as const)("%s=%s → %s (only '1' / '0' count)", (key, raw, expected) => {
    expect(parse(`${key}=${raw}`)[key]).toBe(expected);
  });

  it("an empty title is no title", () => {
    expect(parse("title=").title).toBeNull();
  });

  it("an 80-character title is kept whole, an 81-character one is cut to 80", () => {
    expect(parse(`title=${"a".repeat(80)}`).title).toHaveLength(80);
    expect(parse(`title=${"a".repeat(81)}`).title).toBe("a".repeat(80));
  });

  it("an emoji straddling the 80-character cap is dropped whole, never split into a lone surrogate", () => {
    const title = "a".repeat(79) + "♞🏆";
    // 79 + 1 ("♞" is one code unit) + 2 ("🏆" is two) = 82 code units: cap falls inside "🏆".
    const raw = "a".repeat(79) + "🏆" + "x";
    const out = parse(`title=${encodeURIComponent(raw)}`).title!;
    expect(out).toBe("a".repeat(79));
    expect(out.isWellFormed()).toBe(true);
    expect(parse(`title=${encodeURIComponent(title)}`).title).toBe("a".repeat(79) + "♞");
  });

  it("an emoji that ends exactly at position 80 is kept", () => {
    const raw = "a".repeat(78) + "🏆" + "zzz";
    expect(parse(`title=${encodeURIComponent(raw)}`).title).toBe("a".repeat(78) + "🏆");
  });

  it("an Arabic title passes through unchanged", () => {
    expect(parse(`title=${encodeURIComponent("بطولة الشطرنج")}`).title).toBe("بطولة الشطرنج");
  });

  it("a cut title still satisfies the config schema", () => {
    const raw = "🏆".repeat(60);
    const config = parse(`title=${encodeURIComponent(raw)}`);
    expect(config.title).toBe("🏆".repeat(40));
    expect(kioskConfigSchema.safeParse(config).success).toBe(true);
  });
});

describe("setup form → URL → screen", () => {
  const roundTrip = (config: KioskConfig) => parse(serializeKioskConfig(config).toString());

  it("the default config gives the bare kiosk path", () => {
    expect(buildKioskUrl("/public/kiosk/open-2026", DEFAULT_KIOSK_CONFIG)).toBe("/public/kiosk/open-2026");
  });

  it("the default views in another order are written out", () => {
    const views = [...DEFAULT_KIOSK_CONFIG.views].reverse();
    const qs = serializeKioskConfig({ ...DEFAULT_KIOSK_CONFIG, views });
    expect(qs.get("views")).toBe("latest,pairings,standings");
  });

  it("a team-event kiosk (team standings, pairings, ko-bracket) with a sponsor slide round-trips", () => {
    const config: KioskConfig = {
      views: [
        { kind: "builtin", token: "team-standings" },
        { kind: "builtin", token: "pairings" },
        { kind: "builtin", token: "ko-bracket" },
        { kind: "external", url: "https://sponsor.example/a,b?c=1" },
      ],
      rotate: false,
      interval: 600,
      title: "Mannschafts-Blitz — Endrunde",
      submit: true,
      showHeader: false,
    };
    expect(roundTrip(config)).toEqual(config);
  });

  it("an empty-string title is not written and reads back as no title", () => {
    const qs = serializeKioskConfig({ ...DEFAULT_KIOSK_CONFIG, title: "" });
    expect(qs.has("title")).toBe(false);
  });

  it("a title with '&', '#' and '=' survives the URL", () => {
    const config = { ...DEFAULT_KIOSK_CONFIG, title: "Blitz & Schnell #1 = Spaß" };
    expect(roundTrip(config).title).toBe("Blitz & Schnell #1 = Spaß");
  });

  it("parse → serialize → parse is stable for a messy URL", () => {
    const first = parse("views=pairings,,bogus,pairings,latest&interval=3&rotate=x&title=" + "t".repeat(100));
    expect(roundTrip(first)).toEqual(first);
  });
});
