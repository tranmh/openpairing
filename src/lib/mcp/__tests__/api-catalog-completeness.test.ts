// Every exported method of every src/app/api/**/route.ts must be either
// catalogued in API_CATALOG or listed in EXCLUDED_ROUTES — never both,
// never neither (docs/plans/mcp-full-surface.md B4). Adding a route without
// deciding its MCP fate fails CI.

import fs from "node:fs";
import path from "node:path";
import {
  API_CATALOG,
  EXCLUDED_ROUTES,
  EXCLUSION_REASONS,
  isWellFormedTemplate,
  summarizeBody,
} from "../api-catalog";

const API_ROOT = path.resolve(__dirname, "../../../app/api");
const METHOD = "(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)";
const VALID_TIERS = new Set(["public", "player", "read", "write", "admin", "super_admin"]);

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return e.name === "route.ts" ? [full] : [];
  });
}

/** `[id]` → `{id}`, `[...nextauth]` → `{...nextauth}`, literals unchanged. */
function templateFor(routeFile: string): string {
  const rel = path.relative(API_ROOT, path.dirname(routeFile));
  const segs = rel
    .split(path.sep)
    .map((s) => s.replace(/^\[(\.\.\.)?([^\]]+)\]$/, (_m, dots: string | undefined, name: string) => `{${dots ?? ""}${name}}`));
  return `/api/${segs.join("/")}`;
}

/** Exported HTTP methods: function/const exports, destructured const exports, and `export { x as GET }`. */
function extractMethods(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const found = new Set<string>();
  for (const m of code.matchAll(new RegExp(`export\\s+(?:async\\s+)?function\\s+${METHOD}\\b`, "g"))) found.add(m[1]);
  for (const m of code.matchAll(new RegExp(`export\\s+const\\s+${METHOD}\\b`, "g"))) found.add(m[1]);
  for (const m of code.matchAll(/export\s+(?:const\s*)?\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && new RegExp(`^${METHOD}$`).test(name)) found.add(name);
    }
  }
  return [...found].sort();
}

const discovered = walk(API_ROOT).flatMap((file) => {
  const tpl = templateFor(file);
  return extractMethods(fs.readFileSync(file, "utf8")).map((method) => ({ method, path: tpl, file }));
});

const key = (method: string, p: string) => `${method} ${p}`;
const catalogKeys = new Set(API_CATALOG.map((e) => key(e.method, e.path)));

function isExcluded(method: string, p: string): boolean {
  return EXCLUDED_ROUTES.some((e) => e.path === p && (!e.method || e.method === method));
}

describe("API catalogue completeness", () => {
  it("discovers the route files", () => {
    expect(discovered.length).toBeGreaterThan(200);
    // Sanity: the extractor handles every export form in use.
    expect(discovered).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ method: "GET", path: "/api/auth/{...nextauth}" }),
        expect.objectContaining({ method: "POST", path: "/api/auth/{...nextauth}" }),
        expect.objectContaining({ method: "GET", path: "/api/tournaments" }),
        expect.objectContaining({ method: "GET", path: "/api/tournaments/{id}/disputes" }),
      ]),
    );
  });

  it("every (method, path) is catalogued xor excluded", () => {
    const missing: string[] = [];
    const both: string[] = [];
    for (const r of discovered) {
      const inCatalog = catalogKeys.has(key(r.method, r.path));
      const excluded = isExcluded(r.method, r.path);
      if (!inCatalog && !excluded) missing.push(key(r.method, r.path));
      if (inCatalog && excluded) both.push(key(r.method, r.path));
    }
    expect(missing).toEqual([]);
    expect(both).toEqual([]);
  });

  it("has no stale catalogue rows or exclusions", () => {
    const real = new Set(discovered.map((r) => key(r.method, r.path)));
    const realPaths = new Set(discovered.map((r) => r.path));
    expect(API_CATALOG.filter((e) => !real.has(key(e.method, e.path))).map((e) => key(e.method, e.path))).toEqual([]);
    expect(
      EXCLUDED_ROUTES.filter((e) => (e.method ? !real.has(key(e.method, e.path)) : !realPaths.has(e.path))).map(
        (e) => key(e.method ?? "*", e.path),
      ),
    ).toEqual([]);
  });

  it("has no duplicate catalogue rows", () => {
    const keys = API_CATALOG.map((e) => key(e.method, e.path));
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  it("uses well-formed path templates", () => {
    const bad = [...API_CATALOG.map((e) => e.path), ...EXCLUDED_ROUTES.map((e) => e.path)].filter(
      (p) => !isWellFormedTemplate(p),
    );
    expect(bad).toEqual([]);
  });

  it("gives every entry a description, a valid tier and a known response kind", () => {
    for (const e of API_CATALOG) {
      expect(e.description.trim().length, key(e.method, e.path)).toBeGreaterThan(0);
      expect(VALID_TIERS.has(e.tier), key(e.method, e.path)).toBe(true);
      expect(["json", "text", "binary", "empty"]).toContain(e.response);
      expect(typeof e.destructive).toBe("boolean");
    }
  });

  it("uses only the known exclusion reasons", () => {
    for (const e of EXCLUDED_ROUTES) expect(EXCLUSION_REASONS).toContain(e.reason);
  });

  it("never lets summarizeBody throw", () => {
    for (const e of API_CATALOG) {
      expect(() => summarizeBody(e), key(e.method, e.path)).not.toThrow();
    }
  });

  it("converts every Zod body to a JSON schema", () => {
    const unconvertible = API_CATALOG.filter(
      (e) => e.body !== undefined && e.body !== "none" && e.body !== "multipart" && summarizeBody(e) === null,
    ).map((e) => key(e.method, e.path));
    expect(unconvertible).toEqual([]);
  });

  it("never declares a body on GET routes", () => {
    for (const e of API_CATALOG.filter((x) => x.method === "GET")) {
      expect(e.body === undefined || e.body === "none", key(e.method, e.path)).toBe(true);
      expect(e.bodyHint, key(e.method, e.path)).toBeUndefined();
    }
  });
});
