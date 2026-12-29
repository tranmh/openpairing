import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import sharp from "sharp";

/**
 * Regression test for the Board Grid contrast bug: ghost / outline buttons
 * rendered inside a dark band (`.bg-top`, `.bg-hero`) used to inherit a dark
 * `color` and disappear into the dark background. See
 * `docs/plans/dark-band-button-contrast.md`.
 *
 * Covers:
 *   - "Bearbeiten" pill in the public tournament hero (owner view).
 *   - "Verwalten" toggle in the public navbar (authenticated view).
 *   - Landing-hero "View Pairings" ghost button.
 *
 * Asserts (1) the computed text color resolves to the cream foreground —
 * not the dark ink that would be invisible — and (2) axe-core reports zero
 * serious/critical WCAG 2 AA violations on the dark-band region.
 */

const CREAM_RGBS = new Set([
  // var(--bg-inv) = #eae6dd
  "rgb(234, 230, 221)",
  // White fallback (acceptable for kiosk surfaces).
  "rgb(255, 255, 255)",
]);

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 800 },
  { name: "desktop", width: 1280, height: 900 },
];

test.describe("Dark-band button contrast (UI)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  for (const vp of VIEWPORTS) {
    test(`tournament hero "Bearbeiten" pill is readable on dark band (${vp.name})`, async ({
      driver,
      page,
    }) => {
      const tournament = await driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
      );

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/public/tournaments/${tournament.publicSlug}`);

      const editPill = page.getByRole("link", { name: /bearbeiten|edit/i });
      await expect(editPill).toBeVisible();

      const color = await editPill.evaluate(
        (el) => window.getComputedStyle(el).color,
      );
      expect(
        CREAM_RGBS.has(color),
        `Edit pill text color resolved to ${color}; expected cream foreground — the .bg-btn.ghost.on-dark modifier is missing.`,
      ).toBe(true);

      const axe = await new AxeBuilder({ page })
        .include(".bg-hero")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      const blocking = axe.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      if (blocking.length > 0) {
        console.error(
          "Axe violations on .bg-hero region:",
          JSON.stringify(blocking, null, 2),
        );
      }
      expect(blocking).toHaveLength(0);

      await expect(editPill).toHaveScreenshot(
        `edit-pill-${vp.name}.png`,
        { maxDiffPixelRatio: 0.05 },
      );
    });

    test(`navbar "Verwalten" toggle is readable on dark band (${vp.name})`, async ({
      driver,
      page,
    }) => {
      const tournament = await driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
      );

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/public/tournaments/${tournament.publicSlug}`);

      const toggle = page.getByRole("link", { name: /verwalten|manage/i });
      // The toggle is an icon-only link named by its aria-label. Its wrapper
      // is `hidden md:flex`, so below md (768 px) it is not rendered visibly
      // at all; the mobile cell's visibility expectation cannot hold there.
      await expect(toggle).toBeVisible();

      const color = await toggle.evaluate(
        (el) => window.getComputedStyle(el).color,
      );
      expect(
        CREAM_RGBS.has(color),
        `Manage toggle text color resolved to ${color}; expected cream foreground.`,
      ).toBe(true);
    });
  }

  // Regression: the hero status bar of a running tournament was --bg-live
  // (#b3400e) on the dark band (#1c1c1a) = 2.97:1. It now uses
  // --bg-live-on-dark; the setup / completed variants have on-dark tokens
  // too (globals.css, pinned in src/app/__tests__/globals-css.test.ts).
  // The same axe run caught the hero breadcrumb link: colour-only, 1.84:1
  // against the crumb text (link-in-text-block).
  for (const vp of VIEWPORTS) {
    test(`IN_PROGRESS status in the tournament hero meets WCAG 2 AA (${vp.name})`, async ({
      driver,
      page,
    }) => {
      const tournament = await driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
      );
      await driver.addPlayersBulk(tournament.id, generatePlayers(4));
      await driver.generateRound(tournament.id);

      await page.setViewportSize({ width: vp.width, height: vp.height });
      // The arbiter's tournament hero (tournament-hero.tsx) shows the status
      // as coloured text; the public hero shows it as a filled live tag.
      for (const path of [`/tournaments/${tournament.id}`, `/public/tournaments/${tournament.publicSlug}`]) {
        await page.goto(path);
        await expect(page.locator(".bg-hero:visible").first()).toBeVisible();
        if (!path.startsWith("/public/")) {
          const status = page.locator(".bg-hero .bg-status-bar.in-progress");
          await expect(status, `${path}: in-progress status in the hero`).toBeVisible();
          const color = await status.evaluate((el) => getComputedStyle(el).color);
          expect.soft(color, `${path}: status text must not be the light-surface --bg-live`).not.toBe("rgb(179, 64, 14)");
        }

        const axe = await new AxeBuilder({ page })
          .include(".bg-hero")
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        if (axe.violations.length > 0) {
          console.error(`Axe violations on ${path} .bg-hero:`, JSON.stringify(axe.violations, null, 2));
        }
        expect(axe.violations.map((v) => v.id), `${path}: axe on .bg-hero`).toEqual([]);
      }
    });
  }

  // Regression: a custom banner is painted under the hero text with only a
  // 45 % -> 75 % black scrim. Over a white banner the status text fell to
  // ~1.2:1 and the breadcrumb link to ~1.7:1 — and axe cannot see it (it
  // reports text over a background image as "incomplete", not as a
  // violation). So this cell measures the real rendered backdrop: it paints
  // the hero's text transparent, screenshots the hero, and checks every
  // text box's colour against the LIGHTEST pixel behind it.
  for (const vp of VIEWPORTS) {
    test(`hero text over a pure white banner meets WCAG 2 AA (${vp.name})`, async ({
      driver,
      page,
    }) => {
      test.setTimeout(120_000);
      const tournament = await driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
      );
      await driver.addPlayersBulk(tournament.id, generatePlayers(4));
      await driver.generateRound(tournament.id);
      const white = await sharp({
        create: { width: 1600, height: 500, channels: 3, background: { r: 255, g: 255, b: 255 } },
      })
        .jpeg({ quality: 95 })
        .toBuffer();
      const upload = await page.request.post(`/api/tournaments/${tournament.id}/images`, {
        multipart: { file: { name: "white.jpg", mimeType: "image/jpeg", buffer: white }, kind: "BANNER" },
      });
      expect(upload.status(), "white BANNER upload").toBe(201);

      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const path of [`/tournaments/${tournament.id}`, `/public/tournaments/${tournament.publicSlug}`]) {
        await page.goto(path);
        const hero = page.locator(".bg-hero:visible").first();
        await expect(hero).toBeVisible();
        await expect
          .poll(() => hero.evaluate((el) => getComputedStyle(el).backgroundImage), {
            message: `${path}: the banner is painted into the hero`,
          })
          .toContain("/images/");
        await page.waitForLoadState("load");

        const failures = await heroTextContrastFailures(page);
        expect.soft(failures, `${path} @ ${vp.width}px: hero text below WCAG 2 AA over a white banner`).toEqual([]);

        const axe = await new AxeBuilder({ page })
          .include(".bg-hero")
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        if (axe.violations.length > 0) {
          console.error(`Axe violations on ${path} .bg-hero (white banner):`, JSON.stringify(axe.violations, null, 2));
        }
        expect.soft(axe.violations.map((v) => v.id), `${path} @ ${vp.width}px: axe on .bg-hero`).toEqual([]);
      }
    });
  }

  test("landing-hero ghost CTA is readable on dark band", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");

    // The hero only renders a "View Pairings" ghost button when a featured
    // tournament is in progress. If the landing has no live tournament,
    // skip — the contrast rule still holds, just nothing to assert against.
    const pairingsLink = page.getByRole("link", {
      name: /pairings|paarungen/i,
    });
    if ((await pairingsLink.count()) === 0) {
      test.skip(true, "Landing hero has no live tournament to feature.");
    }

    const cta = pairingsLink.first();
    await expect(cta).toBeVisible();

    const color = await cta.evaluate(
      (el) => window.getComputedStyle(el).color,
    );
    expect(
      CREAM_RGBS.has(color),
      `Landing CTA text color resolved to ${color}; expected cream foreground.`,
    ).toBe(true);
  });
});

type TextBox = { text: string; color: [number, number, number]; large: boolean; x: number; y: number; w: number; h: number };

function luminance([r, g, b]: number[]): number {
  const [R, G, B] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/**
 * Every visible text run inside the first visible `.bg-hero` whose colour
 * is below 4.5:1 (3:1 for large text) against the lightest pixel rendered
 * behind it. The text is made transparent for the screenshot, so the pixels
 * are the backdrop alone (banner, scrim, plates, pill backgrounds).
 */
async function heroTextContrastFailures(page: Page): Promise<string[]> {
  const hero = page.locator(".bg-hero:visible").first();
  const boxes: TextBox[] = await hero.evaluate((root) => {
    const origin = root.getBoundingClientRect();
    const out: TextBox[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el || !el.checkVisibility()) continue;
      const cs = getComputedStyle(el);
      const rgb = cs.color.match(/\d+(\.\d+)?/g)!.map(Number);
      const size = parseFloat(cs.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width < 2 || r.height < 2) continue;
        out.push({
          text: text.slice(0, 30),
          color: [rgb[0], rgb[1], rgb[2]],
          large,
          x: r.left - origin.left,
          y: r.top - origin.top,
          w: r.width,
          h: r.height,
        });
      }
    }
    return out;
  });
  expect(boxes.length, "hero text runs").toBeGreaterThan(0);

  const style = await page.addStyleTag({
    content:
      ".bg-hero, .bg-hero * { color: transparent !important; text-decoration-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }",
  });
  const png = await hero.screenshot({ animations: "disabled" });
  await style.evaluate((el) => (el as Element).remove());
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const box = (await hero.boundingBox())!;
  const scale = info.width / box.width;

  const failures: string[] = [];
  for (const t of boxes) {
    let lightest = [0, 0, 0];
    let lightestL = -1;
    const x0 = Math.max(0, Math.floor((t.x + 1) * scale));
    const y0 = Math.max(0, Math.floor((t.y + 1) * scale));
    const x1 = Math.min(info.width, Math.ceil((t.x + t.w - 1) * scale));
    const y1 = Math.min(info.height, Math.ceil((t.y + t.h - 1) * scale));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * info.width + x) * info.channels;
        const px = [data[i], data[i + 1], data[i + 2]];
        const l = luminance(px);
        if (l > lightestL) {
          lightestL = l;
          lightest = px;
        }
      }
    }
    if (lightestL < 0) continue;
    const fg = luminance(t.color);
    const ratio = (Math.max(fg, lightestL) + 0.05) / (Math.min(fg, lightestL) + 0.05);
    const min = t.large ? 3 : 4.5;
    if (ratio < min) {
      failures.push(`"${t.text}" rgb(${t.color.join(",")}) on rgb(${lightest.join(",")}) = ${ratio.toFixed(2)}:1 (< ${min})`);
    }
  }
  return [...new Set(failures)];
}
