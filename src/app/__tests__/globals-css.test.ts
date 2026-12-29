/// <reference types="vitest/globals" />
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(
  path.join(__dirname, "..", "globals.css"),
  "utf8",
);

describe("globals.css — Board Grid button rules", () => {
  it("defines the default light-context ghost button", () => {
    expect(css).toMatch(/\.bg-btn\.ghost\s*\{[^}]*color:\s*var\(--bg-ink\)/);
  });

  // Regression guard for the cream-on-dark / ink-on-dark bug the user hit on
  // `/public/tournaments/...` — `<Link className="bg-btn ghost sm">` inside
  // a `.bg-hero` band rendered dark text on dark background. The fix is the
  // `.on-dark` modifier; if anyone reverts the rule, the user-reported bug
  // returns silently. See docs/plans/dark-band-button-contrast.md.
  it("defines the .on-dark ghost variant with inverted foreground", () => {
    const rule = css.match(
      /\.bg-btn\.ghost\.on-dark\s*\{([^}]+)\}/,
    );
    expect(rule, "missing .bg-btn.ghost.on-dark rule").toBeTruthy();
    expect(rule![1]).toMatch(/color:\s*var\(--bg-inv\)/);
    expect(rule![1]).toMatch(/border-color:/);
  });

  it("defines a hover state for .on-dark", () => {
    expect(css).toMatch(/\.bg-btn\.ghost\.on-dark:hover\s*\{[^}]*border-color:/);
  });
});

/** The light-theme value of a `--bg-*` token in `:root`. */
function token(name: string): string {
  const m = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token --${name} not found`);
  return m[1];
}

/** WCAG 2 relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The `background` / `color` tokens one rule declares. */
function pair(selector: string): { bg: string; fg: string } {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]+)\\}`));
  if (!rule) throw new Error(`rule ${selector} not found`);
  const bg = rule[1].match(/background:\s*var\(--([\w-]+)\)/);
  const fg = rule[1].match(/(?:^|;)\s*color:\s*var\(--([\w-]+)\)/);
  if (!bg || !fg) throw new Error(`rule ${selector} lacks a background/color token`);
  return { bg: bg[1], fg: fg[1] };
}

// Status tags and the round chips are 10-12 px text: WCAG 2 AA asks 4.5:1.
// Regression: `.bg-tag.live` ("Läuft" on /admin/jobs, live badges on the
// public/kiosk pages) was #eae6dd on #b8420f = 4.41:1, an axe failure
// whenever a job was RUNNING.
describe("globals.css — Board Grid tag contrast (WCAG 2 AA, light theme)", () => {
  for (const selector of [
    ".bg-tag",
    ".bg-tag.live",
    ".bg-tag.warn",
    ".bg-tag.ok",
    ".bg-tag.err",
    ".bg-tag.muted",
    ".bg-rounds .r.now",
  ]) {
    it(`${selector} text is at least 4.5:1 against its background`, () => {
      const { bg, fg } = pair(selector);
      const ratio = contrast(token(fg), token(bg));
      expect(ratio, `${selector}: --${fg} on --${bg} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    });
  }
});

/** The `color` token of the rule whose selector list contains `selector`. */
function colorTokenOf(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = m[1].split(",").map((s) => s.replace(/\/\*[\s\S]*?\*\//g, "").trim());
    if (!selectors.includes(selector)) continue;
    const fg = m[2].match(/(?:^|;)\s*color:\s*var\(--([\w-]+)\)/);
    if (fg) return fg[1];
  }
  throw new Error(`no rule with a color token for ${selector}`);
}

function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

// Status text (10 px mono) inside the dark bands: 4.5:1 against both dark
// surface tokens. Regression: the in-progress status in the tournament hero
// was --bg-live (#b3400e) on --bg-dark (#1c1c1a) = 2.97:1; setup
// (--bg-warn) and completed (--bg-muted) were 2.63 and 2.52:1. The
// light-surface tokens stay as they are; dark bands get *-on-dark tokens.
describe("globals.css — status text on dark bands (WCAG 2 AA)", () => {
  // StatusBar renders in the tournament hero (tournament-hero.tsx); the
  // kiosk header (.bg-kiosk-head) shows its own live dot, not StatusBar.
  for (const band of [".bg-hero"]) {
    for (const status of ["in-progress", "setup", "completed"]) {
      const selector = `${band} .bg-status-bar.${status}`;
      it(`${selector} text is at least 4.5:1 on --bg-dark and --bg-dark2`, () => {
        const fg = colorTokenOf(selector);
        for (const bg of ["bg-dark", "bg-dark2"]) {
          const ratio = contrast(token(fg), token(bg));
          expect(ratio, `${selector}: --${fg} on --${bg} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }

  it("has on-dark status rules only for dark bands that render StatusBar", () => {
    // Dead-selector guard: the kiosk once got .bg-kiosk-head .bg-status-bar.*
    // rules although no kiosk component renders StatusBar. If a kiosk
    // component starts rendering it, the on-dark rules (and the contrast
    // cells above) must come back for that band.
    const kioskDirs = ["src/components/kiosk", "src/app/public/kiosk"];
    const kioskSources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "__tests__") walk(p);
        } else if (/\.tsx?$/.test(entry.name)) {
          kioskSources.push(fs.readFileSync(p, "utf8"));
        }
      }
    };
    for (const d of kioskDirs) walk(path.join(__dirname, "..", "..", "..", d));
    expect(kioskSources.length).toBeGreaterThan(0);
    const kioskRendersStatusBar = kioskSources.some((src) => /\bStatusBar\b|bg-status-bar/.test(src));
    expect(
      css.includes(".bg-kiosk-head .bg-status-bar"),
      `kiosk renders StatusBar: ${kioskRendersStatusBar}`,
    ).toBe(kioskRendersStatusBar);
  });

  it("--bg-live-on-dark is a lighter shade of the --bg-live hue", () => {
    const live = token("bg-live");
    const onDark = token("bg-live-on-dark");
    expect(Math.abs(hue(onDark) - hue(live))).toBeLessThanOrEqual(5);
    expect(luminance(onDark)).toBeGreaterThan(luminance(live));
  });
});

// The hero breadcrumb link (#bdb6a3) sits in #8a8474 crumb text: 1.84:1
// between link and text, so colour alone does not mark it as a link (axe
// link-in-text-block, WCAG 1.4.1). It needs an underline.
describe("globals.css — hero breadcrumb links", () => {
  it(".bg-hero .crumbs a is underlined", () => {
    const rule = css.match(/\.bg-hero \.crumbs a\s*\{([^}]+)\}/);
    expect(rule, "missing .bg-hero .crumbs a rule").toBeTruthy();
    expect(rule![1]).toMatch(/text-decoration(-line)?:\s*underline/);
  });
});

// ─── Hero text over a custom banner ─────────────────────────────────────
//
// A tournament banner (uploaded BANNER image or heroImageUrl) is painted
// into the dark hero under a black scrim. The scrim alone (45 % -> 75 %)
// leaves a white banner at ~#8c8c8c behind the top of the hero: the status
// text (--bg-live-on-dark) fell to ~1.2:1 and the breadcrumb link to
// ~1.7:1. Text contrast must not depend on the image, so the worst case —
// a pure white image — is composited here: white, then the lightest stop
// of every hero scrim, then the backdrop behind the text block (the plate),
// and every text colour of the hero is checked against the result.

type Rgba = { r: number; g: number; b: number; a: number };

function parseColor(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const fn = value.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (fn) {
    const alpha = fn[4] === undefined ? 1 : fn[4].endsWith("%") ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
    return { r: +fn[1], g: +fn[2], b: +fn[3], a: alpha };
  }
  const v = value.match(/^var\(--([\w-]+)\)$/);
  if (v) return parseColor(token(v[1]));
  throw new Error(`unsupported colour ${value}`);
}

function over(top: Rgba, bottom: Rgba): Rgba {
  const mix = (t: number, b: number) => Math.round(t * top.a + b * (1 - top.a));
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

const toHex = ({ r, g, b }: Rgba) =>
  `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;

const read = (rel: string) => fs.readFileSync(path.join(__dirname, "..", "..", "..", rel), "utf8");
const HERO_SOURCES = [
  "src/app/globals.css",
  "src/components/tournament/tournament-hero.tsx",
  "src/components/public/public-tournament-chrome.tsx",
];

/** Alpha of the lightest stop of every black scrim drawn over a hero banner, wherever it is declared. */
function lightestScrimAlpha(): number {
  const alphas: number[] = [];
  for (const rel of HERO_SOURCES) {
    for (const m of read(rel).matchAll(/linear-gradient\(\s*to bottom\s*,((?:\s*rgba\([^)]*\)\s*,?)+)\)/g)) {
      for (const stop of m[1].matchAll(/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([\d.]+)\s*\)/g)) {
        alphas.push(parseFloat(stop[1]));
      }
    }
  }
  if (alphas.length === 0) throw new Error("no hero scrim found");
  return Math.min(...alphas);
}

/** Background declared by the rule for `selector` (exact selector text), or null. */
function backgroundOf(selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]+)\\}`));
  return rule?.[1].match(/background(?:-color)?:\s*([^;]+);/)?.[1].trim() ?? null;
}

/** `color:` of the rule for `selector` (exact selector text). */
function colorOf(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]+)\\}`));
  const c = rule?.[1].match(/(?:^|;)\s*color:\s*([^;]+);/)?.[1].trim();
  if (!c) throw new Error(`no color for ${selector}`);
  return c;
}

const PLATE_SELECTOR = ".bg-hero.has-banner .bg-hero-plate";

function worstCaseBackdrop(): string {
  const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
  const scrim = over({ r: 0, g: 0, b: 0, a: lightestScrimAlpha() }, white);
  const plate = backgroundOf(PLATE_SELECTOR);
  return toHex(plate ? over(parseColor(plate), scrim) : scrim);
}

describe("globals.css — hero text over a pure white banner (WCAG 2 AA)", () => {
  const texts: Array<{ label: string; color: string; min: number }> = [
    { label: "title / meta values (.bg-hero color)", color: colorOf(".bg-hero"), min: 4.5 },
    { label: "breadcrumb text", color: colorOf(".bg-hero .crumbs"), min: 4.5 },
    { label: "breadcrumb link", color: colorOf(".bg-hero .crumbs a"), min: 4.5 },
    { label: "public meta labels (.bg-meta.dark .l)", color: colorOf(".bg-meta.dark div .l"), min: 4.5 },
    { label: "ghost pill (.bg-btn.ghost.on-dark)", color: colorOf(".bg-btn.ghost.on-dark"), min: 4.5 },
    ...["in-progress", "setup", "completed"].map((s) => ({
      label: `status ${s}`,
      color: `var(--${colorTokenOf(`.bg-hero .bg-status-bar.${s}`)})`,
      min: 4.5,
    })),
    // Inline label / value colours of the dashboard hero's stat line. The
    // #6a6557 middle dot is a decorative separator (and a pill border).
    ...[...new Set(
      [...read("src/components/tournament/tournament-hero.tsx").matchAll(/color:\s*"(#[0-9a-fA-F]{6})"/g)]
        .map((m) => m[1].toLowerCase())
        .filter((c) => c !== "#6a6557"),
    )].map((c) => ({ label: `dashboard hero stat text ${c}`, color: c, min: 4.5 })),
  ];

  it("there is a plate behind the hero text block when a banner is shown", () => {
    expect(backgroundOf(PLATE_SELECTOR), `missing ${PLATE_SELECTOR} { background: … }`).not.toBeNull();
  });

  for (const { label, color, min } of texts) {
    it(`${label} (${color}) is >= ${min}:1 on the worst-case backdrop`, () => {
      const backdrop = worstCaseBackdrop();
      const ratio = contrast(toHex(parseColor(color)), backdrop);
      expect(ratio, `${label}: ${color} on ${backdrop} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
    });
  }

  it("both hero components mark banner heroes and wrap their text in the plate", () => {
    for (const rel of HERO_SOURCES.slice(1)) {
      const src = read(rel);
      expect(src, `${rel}: has-banner class`).toMatch(/has-banner/);
      expect(src, `${rel}: bg-hero-plate wrapper`).toMatch(/className="bg-hero-plate"/);
    }
  });
});

/**
 * RTL (`ar`): the markers before / beside text keep their gap on the text's
 * side in both directions, so they use logical margins (review finding 7 of
 * A12: the `h3` of every group table carries the `.bg-h3::before` square).
 */
describe("globals.css — logical margins for inline markers (RTL)", () => {
  const rule = (selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`));
    if (!m) throw new Error(`rule ${selector} not found`);
    return m[1];
  };

  it.each([
    [".bg-h3::before", "margin-inline-end"],
    [".bg-table-pairings tbody td[data-label]::before", "margin-inline-end"],
    [".bg-chip .n", "margin-inline-start"],
  ])("%s uses %s, no physical left/right margin", (selector, logical) => {
    const body = rule(selector);
    expect(body).toMatch(new RegExp(`${logical}:`));
    expect(body).not.toMatch(/margin-(left|right):/);
  });
});
