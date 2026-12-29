/**
 * Contract sweep for the API route helpers (docs/plans/maintainability-refactoring.md
 * Issue 2; conventions: src/app/api/CLAUDE.md).
 *
 * Every src/app/api/**\/route.ts that is not exempt, and every handler module
 * in a route's private `_actions` folder, must use the helper set in
 * src/lib/api/route.ts, which means its source contains none of the
 * hand-written patterns the helpers replace:
 *   - `.flatten()`                     → `validate()` / `parseBody()` (details = issues)
 *   - a literal `status: 500`          → the route() catch / `errorResponse()` (admin alert)
 *   - `"error" in authResult`          → `authed(await requireX(...))`
 *   - an inline `P2002`                → `isUniqueViolation(err)`
 *   - an inline `"P2025"`              → `isRecordNotFound(err)`
 *   - `export async function GET(...)` → `export const GET = route(...)`
 *
 * The exempt list (with reasons) lives in route-helper-exempt.json, shared with
 * the ESLint route block in eslint.config.mjs.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import exemptList from "./route-helper-exempt.json";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const API_ROOT = path.join(REPO_ROOT, "src/app/api");

/**
 * route.ts files, and every .ts module in a private `_actions` folder beside a
 * route (its handlers, docs/plans/entropy-refactoring-round-2.md, Issue 3).
 */
function walk(dir: string, inActions = false): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : walk(full, inActions || e.name === "_actions");
    return e.name === "route.ts" || (inActions && e.name.endsWith(".ts")) ? [full] : [];
  });
}

const rel = (abs: string) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");

/** Drop comments so prose such as "maps P2002 to 409" does not count. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const RULES: { name: string; re: RegExp; fix: string }[] = [
  { name: ".flatten()", re: /\.flatten\(\)/, fix: "validate()/parseBody() — details is the Zod issues array" },
  { name: "literal status: 500", re: /\bstatus:\s*500\b/, fix: "let route() catch it, or errorResponse(500, …)" },
  { name: '"error" in guard unwrap', re: /["']error["']\s+in\s/, fix: "authed(await requireX(...))" },
  { name: "inline P2002", re: /P2002/, fix: "isUniqueViolation(err)" },
  { name: "inline P2025", re: /["']P2025["']/, fix: "isRecordNotFound(err)" },
  {
    name: "export async function <METHOD>",
    re: /export\s+(?:async\s+)?function\s+(?:GET|POST|PUT|PATCH|DELETE)\b/,
    fix: 'export const GET = route("GET /api/…", { ns }, async (request, params) => …)',
  },
];

const routeFiles = walk(API_ROOT).map(rel).sort();
const exempt = exemptList.exempt as Record<string, string>;

describe("API route contract sweep", () => {
  it("discovers the route files", () => {
    expect(routeFiles.length).toBeGreaterThan(200);
  });

  it("discovers the handler modules of the routes' _actions folders", () => {
    expect(routeFiles).toContain("src/app/api/tournaments/[id]/_actions/set-status.ts");
  });

  it("the exempt list names existing route files", () => {
    expect(Object.keys(exempt).filter((f) => !routeFiles.includes(f))).toEqual([]);
  });

  it("every exemption carries a reason", () => {
    for (const [file, reason] of Object.entries(exempt)) {
      expect(reason.length, file).toBeGreaterThan(20);
    }
  });

  it("route files contain none of the hand-written patterns", () => {
    const violations: string[] = [];
    for (const file of routeFiles) {
      if (file in exempt) continue;
      const code = stripComments(fs.readFileSync(path.join(REPO_ROOT, file), "utf8"));
      for (const rule of RULES) {
        if (rule.re.test(code)) violations.push(`${file}: ${rule.name} → ${rule.fix}`);
      }
    }
    expect(violations).toEqual([]);
  });
});
