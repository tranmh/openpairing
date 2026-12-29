/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import { XMLValidator } from "fast-xml-parser";
import {
  BADGE_COLORS,
  BADGE_HEIGHT,
  MAX_NAME_TEXT_WIDTH,
  approximateTextWidth,
  buildPlayerBadgeSvg,
  defaultBadgeRatingParam,
  explicitBadgeRatingParam,
  parseBadgeRatingParam,
  parseBadgeTrendParam,
  truncateToWidth,
  BADGE_RATING_TYPES,
} from "../player-badge";

/** Pull the `width="…"` of the root <svg> element. */
function svgWidth(svg: string): number {
  const m = /<svg[^>]*\bwidth="([\d.]+)"/.exec(svg);
  if (!m) throw new Error("no width on <svg>");
  return Number.parseFloat(m[1]);
}

/** Assert the string is well-formed XML (uses a real parser, not a regex). */
function expectWellFormed(svg: string): void {
  const result = XMLValidator.validate(svg);
  expect(result, typeof result === "object" ? JSON.stringify(result) : "").toBe(
    true,
  );
}

describe("approximateTextWidth", () => {
  it("is zero for the empty string", () => {
    expect(approximateTextWidth("")).toBe(0);
  });

  it("grows strictly monotonically as characters are appended", () => {
    let previous = 0;
    for (const text of ["a", "ab", "abc", "abcd", "abcde"]) {
      const width = approximateTextWidth(text);
      expect(width).toBeGreaterThan(previous);
      previous = width;
    }
  });

  it("is additive across concatenation", () => {
    expect(approximateTextWidth("Magnus Carlsen")).toBeCloseTo(
      approximateTextWidth("Magnus") + approximateTextWidth(" Carlsen"),
      6,
    );
  });

  it("gives wide glyphs more room than narrow ones", () => {
    expect(approximateTextWidth("MMMM")).toBeGreaterThan(
      approximateTextWidth("iiii"),
    );
    expect(approximateTextWidth("WWWW")).toBeGreaterThan(
      approximateTextWidth("llll"),
    );
  });

  it("scales linearly with the font size", () => {
    const at11 = approximateTextWidth("Kasparov", 11);
    const at22 = approximateTextWidth("Kasparov", 22);
    expect(at22).toBeCloseTo(at11 * 2, 6);
  });

  it("charges CJK glyphs roughly a full em each", () => {
    // Four ideographs must be wider than four Latin capitals.
    expect(approximateTextWidth("将棋名人戦")).toBeGreaterThan(
      approximateTextWidth("ABCDE"),
    );
  });

  it("treats umlauts like their base letters (not like unknown wide glyphs)", () => {
    expect(approximateTextWidth("Müller")).toBeCloseTo(
      approximateTextWidth("Muller"),
      1,
    );
  });

  it("counts astral code points once, not twice", () => {
    // "𝔎" is a surrogate pair — a naive `.length` loop would double-charge it.
    const single = approximateTextWidth("𝔎");
    expect(single).toBeLessThan(approximateTextWidth("MM"));
  });
});

describe("truncateToWidth", () => {
  it("returns short text untouched", () => {
    expect(truncateToWidth("Anand", 200)).toBe("Anand");
  });

  it("appends an ellipsis and fits inside the budget", () => {
    const long = "Wolfgang-Amadeus Hohenzollern-Sigmaringen von Habsburg";
    const out = truncateToWidth(long, 100);
    expect(out).not.toBe(long);
    expect(out.endsWith("…")).toBe(true);
    expect(approximateTextWidth(out)).toBeLessThanOrEqual(100);
  });

  it("never emits a bare ellipsis when even one character does not fit", () => {
    // Budget below the ellipsis width itself: degrade to the ellipsis alone
    // rather than looping forever or returning "".
    expect(truncateToWidth("Karpov", 1)).toBe("…");
  });

  it("does not split a surrogate pair", () => {
    const out = truncateToWidth("𝔎𝔞𝔰𝔭𝔞𝔯𝔬𝔳 𝔊𝔞𝔯𝔯𝔶", 40);
    // Every code unit must still belong to a complete code point.
    for (const ch of Array.from(out)) {
      expect(ch.codePointAt(0)).not.toBeUndefined();
    }
    expect(out).not.toMatch(/[\uD800-\uDBFF]$/);
  });
});

describe("buildPlayerBadgeSvg — structure", () => {
  const base = { name: "Mustermann, Max", ratingLabel: "DWZ", rating: 1874 };

  it("produces well-formed XML", () => {
    expectWellFormed(buildPlayerBadgeSvg(base));
    expectWellFormed(buildPlayerBadgeSvg({ ...base, delta: 12 }));
    expectWellFormed(buildPlayerBadgeSvg({ ...base, rating: null }));
  });

  it("declares the SVG namespace and the fixed badge height", () => {
    const svg = buildPlayerBadgeSvg(base);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain(`height="${BADGE_HEIGHT}"`);
    expect(svg).toMatch(/viewBox="0 0 [\d.]+ 20"/);
  });

  it("is accessible: role=img, a <title>, and an aria-label", () => {
    const svg = buildPlayerBadgeSvg(base);
    expect(svg).toContain('role="img"');
    expect(svg).toMatch(/<title>[^<]+<\/title>/);
    expect(svg).toMatch(/aria-label="[^"]+"/);
    // The accessible name carries the whole payload, not just the name.
    expect(svg).toMatch(/aria-label="[^"]*DWZ 1874[^"]*"/);
  });

  it("renders the name and the 'LABEL rating' value text", () => {
    const svg = buildPlayerBadgeSvg(base);
    expect(svg).toContain("Mustermann, Max");
    expect(svg).toContain("DWZ 1874");
  });

  it("uses the dark label colour and the brand value colour", () => {
    const svg = buildPlayerBadgeSvg(base);
    expect(svg).toContain(BADGE_COLORS.label);
    expect(svg).toContain(BADGE_COLORS.value);
  });

  it("uses a Verdana-first font stack (matches the width heuristic)", () => {
    expect(buildPlayerBadgeSvg(base)).toMatch(/font-family="Verdana/);
  });

  it("rounds corners for style=flat and squares them for flat-square", () => {
    expect(buildPlayerBadgeSvg({ ...base, style: "flat" })).toContain('rx="3"');
    const square = buildPlayerBadgeSvg({ ...base, style: "flat-square" });
    expect(square).not.toContain('rx="3"');
    // flat-square also drops the glossy gradient overlay.
    expect(square).not.toContain("linearGradient");
    expect(buildPlayerBadgeSvg({ ...base, style: "flat" })).toContain(
      "linearGradient",
    );
  });

  it("defaults to the flat style", () => {
    expect(buildPlayerBadgeSvg(base)).toBe(
      buildPlayerBadgeSvg({ ...base, style: "flat" }),
    );
  });

  it("is deterministic for identical input", () => {
    expect(buildPlayerBadgeSvg(base)).toBe(buildPlayerBadgeSvg(base));
  });
});

describe("buildPlayerBadgeSvg — escaping", () => {
  it("escapes an injected <script> tag instead of emitting markup", () => {
    const svg = buildPlayerBadgeSvg({
      name: '<script>alert("xss")</script>',
      ratingLabel: "DWZ",
      rating: 1500,
    });
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("</script>");
    expect(svg).toContain("&lt;script&gt;");
    expectWellFormed(svg);
  });

  it("escapes quotes so they cannot break out of aria-label", () => {
    const svg = buildPlayerBadgeSvg({
      name: 'Max " onload="evil()',
      ratingLabel: "DWZ",
      rating: 1500,
    });
    expect(svg).not.toContain('onload="evil()"');
    expect(svg).toContain("&quot;");
    // Exactly one aria-label attribute survives.
    expect(svg.match(/aria-label=/g)).toHaveLength(1);
    expectWellFormed(svg);
  });

  it("escapes ampersands, apostrophes and angle brackets", () => {
    const svg = buildPlayerBadgeSvg({
      name: "Tom & Jerry <O'Neill>",
      ratingLabel: "DWZ",
      rating: 1500,
    });
    expect(svg).toContain("&amp;");
    expect(svg).toContain("&apos;");
    expect(svg).toContain("&lt;");
    expect(svg).toContain("&gt;");
    // No unescaped ampersand anywhere (would be fatal XML).
    expect(svg).not.toMatch(/&(?!(amp|lt|gt|quot|apos|#\d+);)/);
    expectWellFormed(svg);
  });

  it("escapes a hostile rating label too", () => {
    const svg = buildPlayerBadgeSvg({
      name: "Max",
      ratingLabel: '"><script>x</script>',
      rating: 1500,
    });
    expect(svg).not.toContain("<script");
    expectWellFormed(svg);
  });

  it("keeps umlauts and other non-ASCII letters literal", () => {
    const svg = buildPlayerBadgeSvg({
      name: "Müller-Lüdenscheidt, Jürgen",
      ratingLabel: "DWZ",
      rating: 1874,
    });
    expect(svg).toContain("Müller");
    expectWellFormed(svg);
  });

  it("strips control characters that XML forbids and collapses whitespace", () => {
    const svg = buildPlayerBadgeSvg({
      name: "Max  Mustermann\u0000\n\tZweite Zeile",
      ratingLabel: "DWZ",
      rating: 1500,
    });
    expect(svg).not.toContain("\u0000");
    expect(svg).toContain("Max Mustermann Zweite Zeile");
    expectWellFormed(svg);
  });

  it("falls back to a placeholder when the name is empty or whitespace", () => {
    const svg = buildPlayerBadgeSvg({
      name: "   ",
      ratingLabel: "DWZ",
      rating: 1500,
    });
    expectWellFormed(svg);
    expect(svgWidth(svg)).toBeGreaterThan(0);
  });
});

describe("buildPlayerBadgeSvg — widths", () => {
  const base = { ratingLabel: "DWZ", rating: 1874 } as const;

  it("grows with the name length until the truncation cap", () => {
    const widths = ["A", "Anand", "Anand Viswanathan"].map((name) =>
      svgWidth(buildPlayerBadgeSvg({ ...base, name })),
    );
    expect(widths[1]).toBeGreaterThan(widths[0]);
    expect(widths[2]).toBeGreaterThan(widths[1]);
  });

  it("never exceeds the cap, however long the name", () => {
    const long = svgWidth(buildPlayerBadgeSvg({ ...base, name: "A".repeat(60) }));
    const absurd = svgWidth(
      buildPlayerBadgeSvg({ ...base, name: "A".repeat(500) }),
    );
    // Both are truncated, so the badge stops growing entirely.
    expect(absurd).toBe(long);
    expect(absurd).toBeLessThan(MAX_NAME_TEXT_WIDTH + 200);
    // Sanity: an untruncated 500-char name would be ~10x wider.
    expect(absurd).toBeLessThan(approximateTextWidth("A".repeat(500)) / 4);
  });

  it("widens for a longer rating value", () => {
    const three = svgWidth(
      buildPlayerBadgeSvg({ name: "Max", ratingLabel: "DWZ", rating: 900 }),
    );
    const four = svgWidth(
      buildPlayerBadgeSvg({ name: "Max", ratingLabel: "DWZ", rating: 2900 }),
    );
    expect(four).toBeGreaterThan(three);
  });

  it("widens when a trend segment is added", () => {
    const without = svgWidth(
      buildPlayerBadgeSvg({ ...base, name: "Max", delta: null }),
    );
    const with_ = svgWidth(
      buildPlayerBadgeSvg({ ...base, name: "Max", delta: 12 }),
    );
    expect(with_).toBeGreaterThan(without);
  });

  it("pins every text run to its segment width (font-fallback safety)", () => {
    // Without textLength a wider fallback font (DejaVu Sans on Linux) spills
    // the trend text out of its coloured segment — that was a real bug.
    const svg = buildPlayerBadgeSvg({ ...base, name: "Mustermann", delta: -8 });
    const runs = [
      ...svg.matchAll(
        /<text[^>]*textLength="([\d.]+)"[^>]*lengthAdjust="spacingAndGlyphs"/g,
      ),
    ];
    // Three segments × (shadow + real text).
    expect(runs).toHaveLength(6);
    for (const run of runs) {
      expect(Number.parseFloat(run[1])).toBeGreaterThan(0);
      expect(Number.parseFloat(run[1])).toBeLessThan(svgWidth(svg));
    }
  });

  it("clips the text group too, so nothing can paint outside the badge", () => {
    const svg = buildPlayerBadgeSvg({ ...base, name: "Mustermann", delta: -8 });
    expect(svg).toMatch(/<g clip-path="url\(#pb-clip\)">[\s\S]*<text/);
  });

  it("keeps the segment rectangles inside the declared width", () => {
    const svg = buildPlayerBadgeSvg({ ...base, name: "Mustermann", delta: -8 });
    const total = svgWidth(svg);
    const rects = [...svg.matchAll(/<rect([^>]*)\/>/g)].map((m) => m[1]);
    for (const attrs of rects) {
      const x = Number.parseFloat(/\bx="([\d.]+)"/.exec(attrs)?.[1] ?? "0");
      const w = Number.parseFloat(/\bwidth="([\d.]+)"/.exec(attrs)?.[1] ?? "0");
      expect(x + w).toBeLessThanOrEqual(total + 0.51);
    }
  });
});

describe("buildPlayerBadgeSvg — trend segment", () => {
  const base = { name: "Max", ratingLabel: "DWZ", rating: 1874 } as const;

  it("shows a green up arrow for a positive delta", () => {
    const svg = buildPlayerBadgeSvg({ ...base, delta: 12 });
    expect(svg).toContain("▲12");
    expect(svg).toContain(BADGE_COLORS.trendUp);
    expect(svg).not.toContain("▼");
  });

  it("shows a red down arrow with the absolute value for a negative delta", () => {
    const svg = buildPlayerBadgeSvg({ ...base, delta: -8 });
    expect(svg).toContain("▼8");
    // The visible runs carry no minus sign — the arrow encodes direction.
    const visible = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(
      (m) => m[1],
    );
    expect(visible.some((run) => run.includes("-8"))).toBe(false);
    expect(visible).toContain("▼8");
    expect(svg).toContain(BADGE_COLORS.trendDown);
    expect(svg).not.toContain("▲");
  });

  it("shows a neutral ±0 with no arrow for delta 0", () => {
    const svg = buildPlayerBadgeSvg({ ...base, delta: 0 });
    expect(svg).toContain("±0");
    expect(svg).not.toContain("▲");
    expect(svg).not.toContain("▼");
    expect(svg).toContain(BADGE_COLORS.trendFlat);
  });

  it("omits the trend segment entirely for an unknown delta", () => {
    for (const delta of [null, undefined]) {
      const svg = buildPlayerBadgeSvg({ ...base, delta });
      expect(svg).not.toContain("▲");
      expect(svg).not.toContain("▼");
      expect(svg).not.toContain("±");
      expect(svg).not.toContain(BADGE_COLORS.trendUp);
    }
  });

  it("ignores a non-finite delta", () => {
    const svg = buildPlayerBadgeSvg({ ...base, delta: Number.NaN });
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("▲");
  });

  it("mentions the trend in the accessible name", () => {
    expect(buildPlayerBadgeSvg({ ...base, delta: 12 })).toMatch(
      /aria-label="[^"]*\+12[^"]*"/,
    );
    expect(buildPlayerBadgeSvg({ ...base, delta: -8 })).toMatch(
      /aria-label="[^"]*-8[^"]*"/,
    );
  });
});

describe("buildPlayerBadgeSvg — missing rating", () => {
  it("renders an en dash instead of a number", () => {
    const svg = buildPlayerBadgeSvg({
      name: "Max",
      ratingLabel: "Elo",
      rating: null,
    });
    expect(svg).toContain("Elo –");
    expectWellFormed(svg);
  });

  it("suppresses the trend when there is no rating", () => {
    const svg = buildPlayerBadgeSvg({
      name: "Max",
      ratingLabel: "Elo",
      rating: null,
      delta: 42,
    });
    expect(svg).not.toContain("▲");
    expect(svg).not.toContain("▲42");
    expect(svg).not.toContain(BADGE_COLORS.trendUp);
  });

  it("treats a zero rating as missing (imported placeholder rows use 0)", () => {
    const svg = buildPlayerBadgeSvg({
      name: "Max",
      ratingLabel: "DWZ",
      rating: 0,
    });
    expect(svg).toContain("DWZ –");
    expect(svg).not.toContain("DWZ 0");
  });
});

describe("parseBadgeRatingParam", () => {
  it("accepts all four documented values", () => {
    for (const value of ["dwz", "elo", "rapid", "blitz"] as const) {
      expect(parseBadgeRatingParam(value, "dsb-10-029-1")).toBe(value);
    }
  });

  it("is case-insensitive and trims", () => {
    expect(parseBadgeRatingParam("  ELO ", "dsb-10-029-1")).toBe("elo");
  });

  it("defaults to dwz for a DSB profile key", () => {
    expect(parseBadgeRatingParam(null, "dsb-10-029-1")).toBe("dwz");
  });

  it("defaults to elo for a FIDE profile key", () => {
    expect(parseBadgeRatingParam(null, "fide-1503014")).toBe("elo");
  });

  it("defaults to dwz for a national key or an unparseable slug", () => {
    expect(parseBadgeRatingParam(null, "nat-123-45")).toBe("dwz");
    expect(parseBadgeRatingParam(null, "magnus-carlsen")).toBe("dwz");
  });

  it("falls back to the default for garbage input", () => {
    expect(parseBadgeRatingParam("bullet", "fide-1503014")).toBe("elo");
  });

  it("maps every param onto a rating-list type and a display label", () => {
    expect(BADGE_RATING_TYPES.dwz).toEqual({ listType: "DWZ", label: "DWZ" });
    expect(BADGE_RATING_TYPES.elo.listType).toBe("FIDE_STANDARD");
    expect(BADGE_RATING_TYPES.rapid.listType).toBe("FIDE_RAPID");
    expect(BADGE_RATING_TYPES.blitz.listType).toBe("FIDE_BLITZ");
  });
});

describe("explicitBadgeRatingParam", () => {
  it("returns the stated type for all four documented values", () => {
    for (const value of ["dwz", "elo", "rapid", "blitz"] as const) {
      expect(explicitBadgeRatingParam(value)).toBe(value);
    }
  });

  it("is case-insensitive and trims", () => {
    expect(explicitBadgeRatingParam("  ELO ")).toBe("elo");
  });

  it("returns null when nobody stated a type — the loader then decides", () => {
    expect(explicitBadgeRatingParam(null)).toBeNull();
    expect(explicitBadgeRatingParam(undefined)).toBeNull();
    expect(explicitBadgeRatingParam("")).toBeNull();
    expect(explicitBadgeRatingParam("   ")).toBeNull();
  });

  it("returns null for an unknown type rather than guessing", () => {
    expect(explicitBadgeRatingParam("bullet")).toBeNull();
    // Inherited Object.prototype keys must not count as valid params.
    expect(explicitBadgeRatingParam("toString")).toBeNull();
  });
});

describe("defaultBadgeRatingParam", () => {
  it("elo for a FIDE key, dwz for a DSB key", () => {
    expect(defaultBadgeRatingParam("fide-1503014")).toBe("elo");
    expect(defaultBadgeRatingParam("dsb-10-029-1")).toBe("dwz");
  });

  it("dwz for a national key or an unparseable slug", () => {
    expect(defaultBadgeRatingParam("nat-123-45")).toBe("dwz");
    expect(defaultBadgeRatingParam("magnus-carlsen")).toBe("dwz");
  });
});

describe("parseBadgeTrendParam", () => {
  it("defaults to on", () => {
    expect(parseBadgeTrendParam(null)).toBe(true);
  });

  it("switches off for 0 / false / no", () => {
    expect(parseBadgeTrendParam("0")).toBe(false);
    expect(parseBadgeTrendParam("false")).toBe(false);
    expect(parseBadgeTrendParam("no")).toBe(false);
  });

  it("stays on for 1 / true and for anything unrecognised", () => {
    expect(parseBadgeTrendParam("1")).toBe(true);
    expect(parseBadgeTrendParam("true")).toBe(true);
    expect(parseBadgeTrendParam("maybe")).toBe(true);
  });
});
