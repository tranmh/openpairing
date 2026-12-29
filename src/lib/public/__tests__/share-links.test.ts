/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import {
  pickPrimaryShareRating,
  playerProfileUrl,
  ratingShareLabel,
  whatsappShareUrl,
  xShareUrl,
} from "../share-links";

describe("pickPrimaryShareRating", () => {
  test("returns null for an empty ratings map", () => {
    expect(pickPrimaryShareRating({})).toBeNull();
  });

  test("prefers DWZ by default", () => {
    expect(
      pickPrimaryShareRating({ DWZ: 1874, FIDE_STANDARD: 1902 }),
    ).toEqual({ type: "DWZ", value: 1874 });
  });

  test("falls back Standard → Rapid → Blitz when no DWZ", () => {
    expect(pickPrimaryShareRating({ FIDE_RAPID: 2100, FIDE_BLITZ: 2050 })).toEqual({
      type: "FIDE_RAPID",
      value: 2100,
    });
    expect(pickPrimaryShareRating({ FIDE_BLITZ: 2050 })).toEqual({
      type: "FIDE_BLITZ",
      value: 2050,
    });
  });

  test("prefers FIDE Standard when prefer=FIDE, with DWZ as last resort", () => {
    expect(
      pickPrimaryShareRating({ DWZ: 1874, FIDE_STANDARD: 1902 }, "FIDE"),
    ).toEqual({ type: "FIDE_STANDARD", value: 1902 });
    expect(pickPrimaryShareRating({ DWZ: 1874 }, "FIDE")).toEqual({
      type: "DWZ",
      value: 1874,
    });
  });

  test("skips null / undefined / non-finite entries", () => {
    expect(
      pickPrimaryShareRating({ DWZ: null, FIDE_STANDARD: undefined, FIDE_RAPID: NaN, FIDE_BLITZ: 1999 }),
    ).toEqual({ type: "FIDE_BLITZ", value: 1999 });
  });
});

describe("ratingShareLabel", () => {
  test("labels each type", () => {
    expect(ratingShareLabel({ type: "DWZ", value: 1874 })).toBe("DWZ 1874");
    expect(ratingShareLabel({ type: "FIDE_STANDARD", value: 2412 })).toBe("Elo 2412");
    expect(ratingShareLabel({ type: "FIDE_RAPID", value: 2388 })).toBe("Elo Rapid 2388");
    expect(ratingShareLabel({ type: "FIDE_BLITZ", value: 2301 })).toBe("Elo Blitz 2301");
  });
});

describe("playerProfileUrl", () => {
  test("joins origin and encoded slug", () => {
    expect(playerProfileUrl("https://openpairing.org", "max-mustermann")).toBe(
      "https://openpairing.org/public/players/max-mustermann",
    );
  });

  test("strips trailing slashes from the origin", () => {
    expect(playerProfileUrl("https://openpairing.org/", "dsb-10-029-5")).toBe(
      "https://openpairing.org/public/players/dsb-10-029-5",
    );
  });

  test("URL-encodes exotic keys", () => {
    expect(playerProfileUrl("http://localhost:3000", "nat/1 2")).toBe(
      "http://localhost:3000/public/players/nat%2F1%202",
    );
  });
});

describe("whatsappShareUrl", () => {
  test("bundles text + newline + url, fully encoded", () => {
    const href = whatsappShareUrl("Max – DWZ 1874 auf OpenPairing", "https://openpairing.org/public/players/max");
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    const decoded = decodeURIComponent(href.slice("https://wa.me/?text=".length));
    expect(decoded).toBe(
      "Max – DWZ 1874 auf OpenPairing\nhttps://openpairing.org/public/players/max",
    );
  });

  test("encodes characters that would break the query string", () => {
    const href = whatsappShareUrl("A & B?", "https://x.test/?a=1&b=2");
    expect(href).not.toContain(" ");
    expect(href.split("text=")[1]).not.toContain("&b=2"); // & must be escaped
  });
});

describe("xShareUrl", () => {
  test("builds a tweet intent with separate text and url params", () => {
    const href = xShareUrl("Max – DWZ 1874 auf OpenPairing", "https://openpairing.org/public/players/max");
    const parsed = new URL(href);
    expect(parsed.origin + parsed.pathname).toBe("https://twitter.com/intent/tweet");
    expect(parsed.searchParams.get("text")).toBe("Max – DWZ 1874 auf OpenPairing");
    expect(parsed.searchParams.get("url")).toBe("https://openpairing.org/public/players/max");
  });
});
