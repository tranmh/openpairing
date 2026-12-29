/**
 * Raw-fetch guard (docs/plans/maintainability-refactoring.md Issue 5;
 * conventions: src/components/CLAUDE.md, "Client data access").
 *
 * Client code (src/components/** and src/app/** outside src/app/api) calls this
 * app's API through apiFetch() from @/lib/client/api-fetch. The ESLint rule
 * client-api/no-raw-fetch (eslint.config.mjs) reports every raw call at error;
 * both it and this test take the definition of a raw call from
 * ../raw-fetch-seam.mjs. This test additionally keeps the exemption list
 * (raw-fetch-exemptions.json) honest: every raw call left in a client file sits
 * under `// eslint-disable-next-line client-api/no-raw-fetch -- <reason>`, and
 * the files that carry such a disable are exactly the listed ones.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import exemptions from "./raw-fetch-exemptions.json";
import { GLOBAL_FETCH_OBJECTS, isInjectedFetchSeam } from "../raw-fetch-seam.mjs";

/** How the nearest binding of `fetch` is declared (see ../raw-fetch-seam.mjs). */
type FetchBindingKind =
  | "parameter"
  | "destructured-parameter"
  | "variable"
  | "import"
  | "function"
  | "class"
  | "catch"
  | "global";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const SCAN_ROOTS = ["src/components", "src/app"];

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : walk(full);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [full] : [];
  });
}

const rel = (abs: string) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");

const clientFiles = SCAN_ROOTS.flatMap((r) => walk(path.join(REPO_ROOT, r)))
  .map(rel)
  .filter((f) => !f.startsWith("src/app/api/"))
  .sort();

const disabledCalls = exemptions.disabledCalls as Record<string, string>;

const DISABLE = /eslint-disable-next-line\s+client-api\/no-raw-fetch\b/;
const DISABLE_WITH_REASON = /eslint-disable-next-line\s+client-api\/no-raw-fetch\s+--\s*\S/;

interface RawCall {
  line: number;
  text: string;
  disabled: boolean;
  reason: boolean;
}

const isFetchName = (name: ts.Node | undefined): boolean => !!name && ts.isIdentifier(name) && name.text === "fetch";

/** True when a binding name (identifier or destructuring pattern) binds `fetch`. */
function bindsFetch(name: ts.BindingName): boolean {
  if (ts.isIdentifier(name)) return name.text === "fetch";
  return name.elements.some((el) => !ts.isOmittedExpression(el) && bindsFetch(el.name));
}

/** How `node` itself binds the name `fetch` for its own scope, or null. */
function ownFetchBinding(node: ts.Node): FetchBindingKind | null {
  if (ts.isFunctionLike(node)) {
    for (const p of node.parameters) {
      if (ts.isIdentifier(p.name) && p.name.text === "fetch") return "parameter";
      if (!ts.isIdentifier(p.name) && bindsFetch(p.name)) return "destructured-parameter";
    }
    return null;
  }
  if (ts.isCatchClause(node)) {
    return node.variableDeclaration && bindsFetch(node.variableDeclaration.name) ? "catch" : null;
  }
  if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) {
    const init = node.initializer;
    return init && ts.isVariableDeclarationList(init) && init.declarations.some((d) => bindsFetch(d.name))
      ? "variable"
      : null;
  }
  if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isModuleBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
    for (const st of node.statements) {
      if (ts.isVariableStatement(st) && st.declarationList.declarations.some((d) => bindsFetch(d.name))) return "variable";
      if (ts.isFunctionDeclaration(st) && isFetchName(st.name)) return "function";
      if (ts.isClassDeclaration(st) && isFetchName(st.name)) return "class";
      if (ts.isImportDeclaration(st) && st.importClause) {
        const { name, namedBindings } = st.importClause;
        if (isFetchName(name)) return "import";
        if (namedBindings && ts.isNamespaceImport(namedBindings) && isFetchName(namedBindings.name)) return "import";
        if (namedBindings && ts.isNamedImports(namedBindings) && namedBindings.elements.some((el) => isFetchName(el.name))) {
          return "import";
        }
      }
    }
  }
  return null;
}

/** The nearest binding of `fetch` around `node` ("global" when nothing binds it). */
function fetchBindingKind(node: ts.Node): FetchBindingKind {
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    const kind = ownFetchBinding(p);
    if (kind) return kind;
  }
  return "global";
}

/**
 * Raw fetch calls, found with the TypeScript parser (so comments and strings
 * never count): `window|globalThis|self.fetch(…)`, and a bare `fetch(…)` that
 * isn't an injected seam per ../raw-fetch-seam.mjs.
 */
export function rawFetchCalls(source: string, fileName = "file.tsx"): RawCall[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const lines = source.split("\n");
  const calls: RawCall[] = [];

  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const bare = ts.isIdentifier(callee) && callee.text === "fetch" && !isInjectedFetchSeam(fetchBindingKind(node));
      const viaGlobal =
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "fetch" &&
        ts.isIdentifier(callee.expression) &&
        GLOBAL_FETCH_OBJECTS.includes(callee.expression.text);
      if (bare || viaGlobal) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
        const previous = line > 0 ? lines[line - 1] : "";
        calls.push({
          line: line + 1,
          text: lines[line].trim(),
          disabled: DISABLE.test(previous),
          reason: DISABLE_WITH_REASON.test(previous),
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return calls;
}

describe("rawFetchCalls (self-test)", () => {
  it("finds global calls and ignores seams, comments and strings without a call", () => {
    const src = [
      'await fetch("/api/a");',
      'await window.fetch("/api/b");',
      'await args.fetch("/api/c");',
      'const g = (fetch: typeof globalThis.fetch) => fetch("/api/seam");',
      "// fetch(\"/api/d\") in a comment",
      "/* fetch(",
      "   still a comment */",
      'throw new Error("Failed to fetch layouts");',
      'const x = await apiFetch("/api/e");',
      "// eslint-disable-next-line client-api/no-raw-fetch -- streaming download",
      'await fetch("/api/f");',
      "// eslint-disable-next-line client-api/no-raw-fetch",
      'await fetch("/api/g");',
    ].join("\n");
    expect(rawFetchCalls(src).map(({ line, disabled, reason }) => ({ line, disabled, reason }))).toEqual([
      { line: 1, disabled: false, reason: false },
      { line: 2, disabled: false, reason: false },
      { line: 11, disabled: true, reason: true },
      { line: 13, disabled: true, reason: false },
    ]);
  });
});

describe("isInjectedFetchSeam (shared with the ESLint rule)", () => {
  it("only a parameter binding, plain or destructured, is a seam", () => {
    expect(isInjectedFetchSeam("parameter")).toBe(true);
    expect(isInjectedFetchSeam("destructured-parameter")).toBe(true);
    for (const kind of ["variable", "import", "function", "class", "catch", "global"] as const) {
      expect(isInjectedFetchSeam(kind), kind).toBe(false);
    }
  });

  it("the global fetch objects are window, globalThis and self", () => {
    expect([...GLOBAL_FETCH_OBJECTS]).toEqual(["window", "globalThis", "self"]);
  });
});

describe("rawFetchCalls — binding cases (same definition as client-api/no-raw-fetch)", () => {
  const reported = (src: string) => rawFetchCalls(src).length > 0;

  it.each([
    ["a plain parameter", 'const g = (fetch: typeof globalThis.fetch) => fetch("/api/x");'],
    ["a parameter with a default", 'function g(fetch = globalThis.fetch) { return fetch("/api/x"); }'],
    ["a destructured parameter", 'function g({ fetch }: { fetch: typeof globalThis.fetch }) { return fetch("/api/x"); }'],
    ["a renamed destructured prop", 'const g = ({ fetchImpl: fetch }: Io) => fetch("/api/x");'],
    ["a closure over a parameter", 'function g(fetch: F) { const run = () => fetch("/api/x"); return run; }'],
    ["a parameter shadowing a module const", 'const fetch = make();\nfunction g(fetch: F) { return fetch("/api/x"); }'],
  ])("%s is an injected seam (not reported)", (_label, src) => {
    expect(reported(src)).toBe(false);
  });

  it.each([
    ["the global", 'fetch("/api/x");'],
    ["window.fetch", 'window.fetch("/api/x");'],
    ["a module-level const", 'const fetch = make();\nfetch("/api/x");'],
    ["an import named fetch", 'import fetch from "cross-fetch";\nfetch("/api/x");'],
    ["a named import aliased to fetch", 'import { request as fetch } from "./io";\nfetch("/api/x");'],
    ["a block-level const", 'function g() { const fetch = make(); return fetch("/api/x"); }'],
    ["a function named fetch", 'function fetch(u: string) { return u; }\nfetch("/api/x");'],
  ])("%s is reported", (_label, src) => {
    expect(reported(src)).toBe(true);
  });

  it("a member call on another object and fetch passed as a value are not calls of the global", () => {
    expect(reported('args.fetch("/api/x");')).toBe(false);
    expect(reported("createResortActions({ fetch });")).toBe(false);
  });
});

describe("raw-fetch guard", () => {
  it("discovers the client files", () => {
    expect(clientFiles.length).toBeGreaterThan(300);
  });

  it("every raw call in a client file sits under a disable comment with a reason", () => {
    const violations: string[] = [];
    for (const file of clientFiles) {
      for (const call of rawFetchCalls(fs.readFileSync(path.join(REPO_ROOT, file), "utf8"), file)) {
        if (!call.disabled) violations.push(`${file}:${call.line} ${call.text}`);
        else if (!call.reason) violations.push(`${file}:${call.line} disable comment without "-- <reason>"`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("the files with a disabled raw call are exactly the listed exemptions, each with its reason", () => {
    const withDisable = clientFiles.filter((file) =>
      rawFetchCalls(fs.readFileSync(path.join(REPO_ROOT, file), "utf8"), file).some((c) => c.disabled),
    );
    expect(withDisable).toEqual(Object.keys(disabledCalls).sort());
    for (const [file, reason] of Object.entries(disabledCalls)) {
      expect(fs.readFileSync(path.join(REPO_ROOT, file), "utf8"), file).toContain(`client-api/no-raw-fetch -- ${reason}`);
    }
  });
});
