/**
 * Page-health checks of the browser walk of the Altbach day
 * (`arbiter-day.spec.ts`): console errors, failed / ≥ 500 network answers,
 * untranslated i18n keys on screen, horizontal overflow and axe.
 *
 * Candidates for promotion to `e2e/helpers/` once a second UI scenario needs
 * them: `watchPageHealth`, `expectNoRawI18nKeys`, `expectNoHorizontalOverflow`,
 * `axeViolations`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";

// ─── Transient resets of the shared dev server ────────────────────────────

const RESET = /ECONNRESET|socket hang up|ECONNREFUSED/;

/**
 * Wrap a driver so its reads survive a transient connection reset of the
 * busy shared dev server (`page.request` reuses keep-alive sockets the
 * Turbopack server sometimes drops: "apiRequestContext.get: read
 * ECONNRESET"). Only reads are retried — the `get*` methods and `rawRequest`
 * with GET — so no write is ever sent twice.
 */
export function retryReads<T extends object>(inner: T): T {
  const retry = async <R>(call: () => Promise<R>): Promise<R> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await call();
      } catch (err) {
        if (attempt >= 3 || !RESET.test(String(err))) throw err;
        await new Promise((r) => setTimeout(r, 1_000 * attempt));
      }
    }
  };
  return new Proxy(inner, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      const fn = value.bind(target) as (...args: unknown[]) => Promise<unknown>;
      if (prop === "rawRequest") {
        return (method: string, ...rest: unknown[]) =>
          String(method).toUpperCase() === "GET" ? retry(() => fn(method, ...rest)) : fn(method, ...rest);
      }
      if (typeof prop === "string" && prop.startsWith("get")) return (...args: unknown[]) => retry(() => fn(...args));
      return fn;
    },
  });
}

// ─── Console / network ────────────────────────────────────────────────────

/** One problem the page reported. */
export interface HealthIssue {
  kind: "console" | "pageerror" | "http5xx" | "requestfailed";
  text: string;
  url: string;
}

/**
 * Console errors that are expected on this walk (documented allowlist):
 *
 * - The browser logs every non-2xx fetch as "Failed to load resource: … status
 *   of 4xx". The explained blocks (409), the unrated-lottery prompt (400
 *   NO_RATING_FOR_DISPLAY) and the DWZ export of a player without a birth year
 *   (400) answer 4xx by design. 5xx answers are tracked separately (`http5xx`).
 * - Turbopack dev server: HMR / fast-refresh chatter.
 */
const CONSOLE_ALLOWLIST: RegExp[] = [
  /Failed to load resource: the server responded with a status of 4\d\d/,
  /\[HMR\]|\[Fast Refresh\]|webpack-hmr|turbopack-hmr/i,
];

/** Requests that may be aborted without a problem (navigation cancels in-flight prefetches / RSC fetches). */
const ABORT_ALLOWLIST: RegExp[] = [/net::ERR_ABORTED/, /NS_BINDING_ABORTED/];

/**
 * Collects console errors, uncaught page errors, ≥ 500 answers and failed
 * requests of `page` from now on. `take()` returns and clears what was seen.
 */
export function watchPageHealth(page: Page) {
  let issues: HealthIssue[] = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (CONSOLE_ALLOWLIST.some((re) => re.test(text))) return;
    issues.push({ kind: "console", text: text.slice(0, 400), url: page.url() });
  });
  page.on("pageerror", (err) => {
    issues.push({ kind: "pageerror", text: `${err.name}: ${err.message}`.slice(0, 400), url: page.url() });
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      issues.push({ kind: "http5xx", text: `${res.status()} ${res.request().method()} ${res.url()}`, url: page.url() });
    }
  });
  page.on("requestfailed", (req) => {
    const failure = req.failure()?.errorText ?? "";
    if (ABORT_ALLOWLIST.some((re) => re.test(failure))) return;
    issues.push({ kind: "requestfailed", text: `${failure} ${req.method()} ${req.url()}`, url: page.url() });
  });
  return {
    take(): HealthIssue[] {
      const out = issues;
      issues = [];
      return out;
    },
    /** Assert nothing was reported since the last `take`/`expectClean`. */
    expectClean(label: string) {
      const out = issues;
      issues = [];
      expect(out, `${label}: console errors / page errors / 5xx / failed requests`).toEqual([]);
    },
  };
}

// ─── Untranslated keys ────────────────────────────────────────────────────

const NAMESPACES = Object.keys(
  JSON.parse(readFileSync(resolve(__dirname, "..", "..", "..", "..", "messages", "en.json"), "utf8")) as Record<string, unknown>,
);
const KEY_RE = new RegExp(`\\b(?:${NAMESPACES.join("|")})\\.[a-z][A-Za-z0-9_]*(?:\\.[A-Za-z0-9_]+)*\\b`, "g");
const FILE_EXT = /\.(json|csv|xlsx|xls|pdf|trf|txt|html|js|png|svg)$/i;

/** Text on screen that looks like a raw next-intl key (`pairing.preview.title`) or a MISSING_MESSAGE marker. */
export async function rawI18nKeys(page: Page): Promise<string[]> {
  const text = await page.locator("body").innerText();
  const hits = (text.match(KEY_RE) ?? []).filter((k) => !FILE_EXT.test(k));
  for (const m of text.match(/MISSING_MESSAGE[^\n]*/g) ?? []) hits.push(m);
  return [...new Set(hits)];
}

export async function expectNoRawI18nKeys(page: Page, label: string) {
  expect(await rawI18nKeys(page), `${label}: untranslated i18n keys on screen`).toEqual([]);
}

// ─── Overflow ─────────────────────────────────────────────────────────────

/** How far the document is wider than the viewport (px), and the widest offenders. */
export async function horizontalOverflow(page: Page): Promise<{ overflow: number; offenders: string[] }> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const overflow = doc.scrollWidth - doc.clientWidth;
    const offenders: string[] = [];
    if (overflow > 1) {
      const vw = doc.clientWidth;
      for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
        const r = el.getBoundingClientRect();
        if (r.right <= vw + 1 || r.width === 0) continue;
        // Skip descendants of a horizontally scrollable container (a table wrapper is fine).
        let p: HTMLElement | null = el.parentElement;
        let scrolls = false;
        while (p) {
          const ox = getComputedStyle(p).overflowX;
          if (ox === "auto" || ox === "scroll" || ox === "hidden" || ox === "clip") {
            scrolls = true;
            break;
          }
          p = p.parentElement;
        }
        if (scrolls) continue;
        const cls = (el.getAttribute("class") ?? "").trim().split(/\s+/).slice(0, 3).join(".");
        offenders.push(`<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}> right=${Math.round(r.right)}`);
        if (offenders.length >= 5) break;
      }
    }
    return { overflow, offenders };
  });
}

export async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { overflow, offenders } = await horizontalOverflow(page);
  expect(overflow, `${label}: horizontal overflow at ${page.viewportSize()?.width}px — ${offenders.join(", ")}`).toBeLessThanOrEqual(1);
}

// ─── Axe ──────────────────────────────────────────────────────────────────

/** A compact axe violation: rule id and the first targets. */
export interface AxeHit {
  id: string;
  impact: string | null | undefined;
  targets: string[];
  /** The first node's failure summary (e.g. the measured contrast). */
  summary?: string;
}

/**
 * WCAG 2 A/AA violations inside `include` (default: the whole page), after
 * the page's animations settled. `allow` drops rule ids (the known
 * `nested-interactive` of the dnd-kit pairing editor, see
 * tests/ui/arbiter-flexibility/in-progress-edit.spec.ts).
 */
export async function axeViolations(
  page: Page,
  opts: { include?: string; exclude?: string[]; allow?: string[] } = {},
): Promise<AxeHit[]> {
  await waitForAnimationsToSettle(page);
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]);
  if (opts.include) builder = builder.include(opts.include);
  for (const ex of opts.exclude ?? []) builder = builder.exclude(ex);
  const res = await builder.analyze();
  return res.violations
    .filter((v) => !(opts.allow ?? []).includes(v.id))
    .map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.slice(0, 4).map((n) => n.target.join(" ")),
      summary: v.nodes[0]?.failureSummary?.split("\n").slice(0, 2).join(" ").slice(0, 200),
    }));
}

export async function expectNoAxeViolations(
  page: Page,
  label: string,
  opts: { include?: string; exclude?: string[]; allow?: string[] } = {},
) {
  expect(await axeViolations(page, opts), `${label}: axe WCAG 2 A/AA`).toEqual([]);
}
