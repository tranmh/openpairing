import { describe, it, expect } from "vitest";
import {
  kioskConfigSchema,
  kioskViewSchema,
  KIOSK_VIEW_TOKENS,
} from "../kiosk-config";
import { categoryConfigPutSchema } from "../category";
import {
  broadcastTestConnectionSchema,
  broadcastRelayIngestSchema,
  broadcastSourceFormSchema,
  broadcastSourceFormDefaults,
  boardMappingSchema,
  BROADCAST_UPLOAD_MAX_BYTES,
} from "../broadcast";

// Edge pins for the config-shaped schemas whose existing suites covered only
// one slice (kiosk: external URL scheme; category: RATING minValue;
// broadcast: source/update basics).

describe("kioskConfigSchema", () => {
  const valid = {
    views: [{ kind: "builtin", token: "standings" }],
    rotate: false,
    interval: 30,
    title: null,
    submit: false,
    showHeader: true,
  };

  it("accepts a minimal valid config and every builtin token", () => {
    expect(kioskConfigSchema.safeParse(valid).success).toBe(true);
    for (const token of KIOSK_VIEW_TOKENS) {
      expect(kioskViewSchema.safeParse({ kind: "builtin", token }).success).toBe(true);
    }
  });

  it("rejects an unknown builtin token and an unknown kind", () => {
    expect(kioskViewSchema.safeParse({ kind: "builtin", token: "prizes" }).success).toBe(false);
    expect(kioskViewSchema.safeParse({ kind: "iframe", url: "https://x.example" }).success).toBe(false);
  });

  it("requires at least one view", () => {
    expect(kioskConfigSchema.safeParse({ ...valid, views: [] }).success).toBe(false);
  });

  it("pins interval boundaries 5..600 (int seconds)", () => {
    expect(kioskConfigSchema.safeParse({ ...valid, interval: 5 }).success).toBe(true);
    expect(kioskConfigSchema.safeParse({ ...valid, interval: 4 }).success).toBe(false);
    expect(kioskConfigSchema.safeParse({ ...valid, interval: 600 }).success).toBe(true);
    expect(kioskConfigSchema.safeParse({ ...valid, interval: 601 }).success).toBe(false);
    expect(kioskConfigSchema.safeParse({ ...valid, interval: 30.5 }).success).toBe(false);
  });

  it("title: null or ≤80 chars; the key itself is required (union, not optional)", () => {
    expect(kioskConfigSchema.safeParse({ ...valid, title: "x".repeat(80) }).success).toBe(true);
    expect(kioskConfigSchema.safeParse({ ...valid, title: "x".repeat(81) }).success).toBe(false);
    const { title: _t, ...noTitle } = valid;
    expect(kioskConfigSchema.safeParse(noTitle).success).toBe(false);
  });
});

describe("categoryConfigPutSchema — beyond RATING minValue", () => {
  const age = (extra: Record<string, unknown>) => ({
    categories: [
      { type: "AGE", name: "U18", maxValue: 2008, priority: 1, ...extra },
    ],
  });

  it("genderFilter: empty string normalizes to null; omitted stays undefined", () => {
    const fromEmpty = categoryConfigPutSchema.parse(age({ genderFilter: "" }));
    expect(fromEmpty.categories[0].genderFilter).toBeNull();
    const omitted = categoryConfigPutSchema.parse(age({}));
    expect(omitted.categories[0].genderFilter).toBeUndefined();
    expect(categoryConfigPutSchema.parse(age({ genderFilter: "F" })).categories[0].genderFilter).toBe("F");
    expect(categoryConfigPutSchema.safeParse(age({ genderFilter: "X" })).success).toBe(false);
  });

  it("AGE/AGE_MIN maxValue is a birth-year in 1920..current (boundaries pinned)", () => {
    const year = new Date().getFullYear();
    expect(categoryConfigPutSchema.safeParse(age({ maxValue: 1920 })).success).toBe(true);
    expect(categoryConfigPutSchema.safeParse(age({ maxValue: 1919 })).success).toBe(false);
    expect(categoryConfigPutSchema.safeParse(age({ maxValue: year })).success).toBe(true);
    expect(categoryConfigPutSchema.safeParse(age({ maxValue: year + 1 })).success).toBe(false);
    expect(
      categoryConfigPutSchema.safeParse({
        categories: [{ type: "AGE_MIN", name: "S50", maxValue: 1919, priority: 1 }],
      }).success,
    ).toBe(false);
  });

  it("RATING maxValue caps at the 9999 women-preset sentinel", () => {
    const rating = (maxValue: number) => ({
      categories: [{ type: "RATING", name: "Band", maxValue, priority: 1 }],
    });
    expect(categoryConfigPutSchema.safeParse(rating(9999)).success).toBe(true);
    expect(categoryConfigPutSchema.safeParse(rating(10000)).success).toBe(false);
  });

  it("duplicate type+name rejected; same name across types allowed", () => {
    const dup = categoryConfigPutSchema.safeParse({
      categories: [
        { type: "AGE", name: "U18", maxValue: 2008, priority: 1 },
        { type: "AGE", name: "U18", maxValue: 2010, priority: 2 },
      ],
    });
    expect(dup.success).toBe(false);
    const crossType = categoryConfigPutSchema.safeParse({
      categories: [
        { type: "AGE", name: "Open", maxValue: 2008, priority: 1 },
        { type: "RATING", name: "Open", maxValue: 2000, priority: 2 },
      ],
    });
    expect(crossType.success).toBe(true);
  });

  it("name capped at 50 chars", () => {
    expect(categoryConfigPutSchema.safeParse(age({ name: "x".repeat(50) })).success).toBe(true);
    expect(categoryConfigPutSchema.safeParse(age({ name: "x".repeat(51) })).success).toBe(false);
  });
});

describe("broadcast — LiveChess address forms", () => {
  const ok = (url: string) => broadcastTestConnectionSchema.safeParse({ url }).success;

  it("accepts bare hosts, host:port, and ws(s):// URLs", () => {
    expect(ok("dgt-caster.local")).toBe(true);
    expect(ok("192.168.1.50")).toBe(true);
    expect(ok("192.168.1.50:8080")).toBe(true);
    expect(ok("ws://192.168.1.50:1982/api")).toBe(true);
    expect(ok("wss://caster.example")).toBe(true);
  });

  it("rejects http(s) URLs, paths on bare hosts, and spaces", () => {
    expect(ok("http://192.168.1.50")).toBe(false);
    expect(ok("https://caster.example")).toBe(false);
    expect(ok("host/path")).toBe(false);
    expect(ok("two words")).toBe(false);
    expect(ok("host:notaport")).toBe(false);
  });

  it("current behavior: 6-digit ports rejected by the \\d{1,5} bound, 5-digit junk like 99999 accepted", () => {
    expect(ok("host:123456")).toBe(false);
    expect(ok("host:99999")).toBe(true); // > 65535 — regex only bounds digits, noted
  });
});

describe("broadcast — form, relay and board mapping", () => {
  it("broadcastSourceFormSchema validates URL scheme per kind", () => {
    const base = { ...broadcastSourceFormDefaults };
    expect(
      broadcastSourceFormSchema.safeParse({ ...base, url: "https://x.example/games.pgn" }).success,
    ).toBe(true);
    // ws:// is a LIVECHESS scheme, not a PGN_URL one
    expect(
      broadcastSourceFormSchema.safeParse({ ...base, url: "ws://x.example" }).success,
    ).toBe(false);
    expect(
      broadcastSourceFormSchema.safeParse({
        ...base,
        kind: "LIVECHESS",
        url: "ws://caster.local:1982",
      }).success,
    ).toBe(true);
  });

  it("relay ingest bounds the PGN payload at the shared 2 MiB cap", () => {
    expect(broadcastRelayIngestSchema.safeParse({ pgn: "" }).success).toBe(false);
    expect(broadcastRelayIngestSchema.safeParse({ pgn: "x" }).success).toBe(true);
    expect(
      broadcastRelayIngestSchema.safeParse({ pgn: "x".repeat(BROADCAST_UPLOAD_MAX_BYTES) }).success,
    ).toBe(true);
    expect(
      broadcastRelayIngestSchema.safeParse({ pgn: "x".repeat(BROADCAST_UPLOAD_MAX_BYTES + 1) })
        .success,
    ).toBe(false);
  });

  it("boardMappingSchema pins offset ±500 and digit-keyed manual map", () => {
    expect(boardMappingSchema.safeParse({ offset: -500 }).success).toBe(true);
    expect(boardMappingSchema.safeParse({ offset: 500 }).success).toBe(true);
    expect(boardMappingSchema.safeParse({ offset: -501 }).success).toBe(false);
    expect(boardMappingSchema.safeParse({ offset: 501 }).success).toBe(false);
    expect(boardMappingSchema.safeParse({ manual: { "007": "pairing-1" } }).success).toBe(true);
    expect(boardMappingSchema.safeParse({ manual: { "1.5": "pairing-1" } }).success).toBe(false);
    expect(boardMappingSchema.safeParse({ manual: { "1": "" } }).success).toBe(false);
  });
});
