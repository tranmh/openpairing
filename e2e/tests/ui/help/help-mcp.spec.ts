/**
 * Public help page, MCP section (/help/dev#mcp; the old /help#mcp leads there): copy-and-paste MCP client
 * configuration for anonymous visitors, plus the API-token variant.
 *
 * Per locale (DE default, EN, RTL ar, CJK ja) the section runs an axe WCAG 2
 * A/AA gate, a no-horizontal-page-scroll check at 375 / 768 / 1280 / 1920 px (long
 * code lines wrap inside their block, fully visible) and saves screenshots under
 * test-results/qa-help-mcp/. The site header gets its own axe gate at each of
 * those widths, since it changes shape per breakpoint (hamburger vs inline
 * links, icon-only controls). Checklist: docs/qa/help-mcp.md.
 *
 * Run: ./e2e/run.sh --driver ui -- tests/ui/help/
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
  // Wide enough for the inline nav row, so the header scan covers it too.
  { name: "wide", width: 1920, height: 1080 },
] as const;

const LOCALES = ["de", "en", "ar", "ja"] as const;

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

async function openHelp(page: Page, locale: string) {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
  await page.goto(`${BASE_URL}/help#mcp`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#mcp")).toBeVisible();
}

/** Horizontal page overflow in px. */
async function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.describe("/help#mcp", () => {
  for (const locale of LOCALES) {
    test(`${locale}: snippets, axe and no page overflow`, async ({ page }) => {
      await openHelp(page, locale);
      const section = page.locator("#mcp");
      const blocks = section.getByTestId("help-code");
      await expect(blocks).toHaveCount(6);

      // Snippets always point at the canonical public server, never the dev host.
      const texts = await blocks.allTextContents();
      for (const text of texts) {
        expect(text).toContain("https://openpairing.org/api/mcp");
        expect(text).not.toContain("{origin}");
        expect(text).not.toContain("localhost");
      }
      // Anonymous JSON config parses and points at the public endpoint.
      const anon = JSON.parse(texts[1]) as { mcpServers: { openpairing2: { url: string } } };
      expect(anon.mcpServers.openpairing2.url).toBe("https://openpairing.org/api/mcp");
      // Code is always LTR, also in RTL locales.
      await expect(blocks.first().locator("xpath=..")).toHaveAttribute("dir", "ltr");

      await expect(section.locator('a[href="/account/tokens"]')).toBeVisible();

      const axe = await new AxeBuilder({ page })
        .include("#mcp")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      if (axe.violations.length > 0) {
        console.error(`Axe violations on /help#mcp (${locale}):`, JSON.stringify(axe.violations, null, 2));
      }
      expect(axe.violations, `axe must report zero WCAG 2 A/AA violations on /help#mcp (${locale})`).toHaveLength(0);

      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        expect(await pageOverflow(page), `/help (${locale}) @ ${vp.width}px must not scroll horizontally`).toBeLessThanOrEqual(1);
        // The section scan above is scoped to #mcp; the header is scanned
        // here, per width, because its controls differ per breakpoint.
        const headerAxe = await new AxeBuilder({ page })
          .include("header.bg-top")
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        if (headerAxe.violations.length > 0) {
          console.error(
            `Axe violations in the /help header (${locale}) @ ${vp.width}px:`,
            JSON.stringify(headerAxe.violations, null, 2),
          );
        }
        expect(
          headerAxe.violations,
          `axe must report zero WCAG 2 A/AA violations in the /help header (${locale}) @ ${vp.width}px`,
        ).toHaveLength(0);
        await section.screenshot({ path: `test-results/qa-help-mcp/${locale}-${vp.name}.png` });
      }

      // At 375px the long token command wraps inside its block: fully visible,
      // no inner horizontal scrolling, and it spans more than one line.
      await page.setViewportSize({ width: 375, height: 812 });
      const inner = await blocks.nth(5).evaluate((el) => ({
        scroll: el.scrollWidth,
        client: el.clientWidth,
        whiteSpace: getComputedStyle(el).whiteSpace,
        height: el.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(el).lineHeight) || 16,
      }));
      expect(inner.whiteSpace).toBe("pre-wrap");
      expect(inner.scroll).toBeLessThanOrEqual(inner.client + 1);
      expect(inner.height).toBeGreaterThan(inner.lineHeight * 2);
    });
  }

  test("copy button puts the resolved snippet on the clipboard", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openHelp(page, "en");
    const section = page.locator("#mcp");
    const block = section.getByTestId("help-code").nth(1);
    const expected = await block.textContent();
    await section.getByRole("button", { name: /^Copy: Config file for HTTP clients$/ }).click();
    await expect(page.getByText("Copied to clipboard")).toBeVisible();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toBe(expected);
    expect(() => JSON.parse(clip)).not.toThrow();
  });
});
