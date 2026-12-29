/**
 * Detector behind the source-text ratchet (src/test/__tests__/source-text-ratchet.test.ts,
 * docs/plans/entropy-refactoring-round-2.md, Issue 1).
 *
 * A "source-text test" is a vitest file that reads production `.ts` / `.tsx`
 * source as text and asserts on it, instead of running the code. Such tests
 * pin where code lives and how it is spelled, so every move of that code has
 * to edit them as well.
 *
 * The decision is made on the test file's syntax tree (comments are ignored):
 *
 * - "helper": it calls a helper that reads source files —
 *   `readComponentSources` / `readScanSource` (src/test/read-component-sources.ts)
 *   or `readHandlerSource` (src/test/route-source.ts). The other route-source
 *   helpers take source text, so a file using them reads it itself and is
 *   caught by the next rule; a file that runs them on inline strings is not a
 *   source-text test. Aliases count (`import { readComponentSources as src }`).
 *   A test that imports a local helper module which reads source (a non-test
 *   file under `__tests__/` or `src/test/`, see `readingHelperModules`) is a
 *   "helper" case too.
 * - "raw-import": it loads a repository `.ts` / `.tsx` module as text through
 *   the bundler — `import src from "../page.tsx?raw"` (also without the
 *   extension, and as a dynamic `import()`), or `import.meta.glob(patterns,
 *   { query: "?raw" })` / `{ as: "raw" }`.
 * - "shell-read": it runs `grep` / `rg` / `cat` / … through `child_process`
 *   (`execSync`, `spawnSync`, `execFileSync`, … — imported, aliased or as a
 *   namespace member) with an argument naming `src` or a `.ts` / `.tsx` file.
 * - "function-source": it matches the text of an imported function as text —
 *   `expect(Navbar.toString()).toContain(…)`, or the same through a local —
 *   where `Navbar` is imported from a repository module (relative or `@/`).
 *   Other `.toString()` calls (errors, buffers, URLs, package values, an
 *   equality check) do not count.
 * - "read-ts-path": it calls `readFileSync` / `readFile` (bare, as a member,
 *   e.g. `fs.readFileSync`, or under an alias: `import { readFileSync as read }`,
 *   `const read = fs.readFileSync`) AND names a `.ts` / `.tsx` path somewhere —
 *   a string or template part without whitespace that ends in `.ts` / `.tsx`
 *   (`"../page.tsx"`, `` `${base}.ts` ``, `".ts"` in an `endsWith` filter), a
 *   regular expression that matches that extension (`/\.tsx?$/`,
 *   `/\.(ts|tsx)$/`), or a repository module resolved by `require.resolve` /
 *   `import.meta.resolve` (`require.resolve("../navbar")`). Tests built that
 *   way read source files: by literal path, by a path joined from parts, or by
 *   scanning a directory. Strings with whitespace (assertion messages) and
 *   test titles (`describe("navbar.tsx")`) never count, so a test that only
 *   reads `messages/*.json`, fixtures, `.md`, `.prisma`, `.mjs` or CSS is not
 *   a source-text test even when its titles mention a `.ts` file.
 * - "dir-scan": it calls a reader AND lists a source directory —
 *   `readdirSync` / `readdir` (aliases count) of a `src` path or of one joined
 *   from `__dirname` / `process.cwd()` / `import.meta.dirname` that names no
 *   `fixtures` / `messages` / `migrations` / `docs` / `public` directory — and
 *   nothing in the file restricts the files to another type (no literal
 *   ending in `.json`, `.sql`, `.swt`, … and no regex anchored on such an
 *   extension). Every entry of such a directory, `.ts` / `.tsx` included, is
 *   read.
 */
import { posix } from "node:path";
import ts from "typescript";

export type SourceTextReason =
  | "helper"
  | "raw-import"
  | "shell-read"
  | "function-source"
  | "read-ts-path"
  | "dir-scan";

/** Helpers that read production source files themselves. */
const READING_HELPERS = new Set(["readComponentSources", "readScanSource", "readHandlerSource"]);

/** `fs` readers. */
const FILE_READERS = new Set(["readFileSync", "readFile"]);

/** A path-like literal (no whitespace) ending in `.ts` / `.tsx`. */
const TS_PATH_LITERAL = /^\S*\.tsx?$/;

/** A regular expression literal that matches the `.ts` / `.tsx` extension. */
const TS_EXTENSION_REGEX = /\\\.\(?(?:[a-z]+\|)*tsx?\b/;

function calleeName(expression: ts.Expression): string | null {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return null;
}

/** A local name bound by an import or a `require` destructuring. */
interface ImportBinding {
  /** The module specifier as written (`"node:fs"`, `"../navbar"`). */
  from: string;
  /** The exported name, `"default"` for a default import, `"*"` for a namespace. */
  imported: string;
}

function requiredModule(expression: ts.Expression | undefined): string | null {
  if (
    expression &&
    ts.isCallExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === "require" &&
    expression.arguments.length === 1 &&
    ts.isStringLiteral(expression.arguments[0])
  ) {
    return expression.arguments[0].text;
  }
  return null;
}

/**
 * Every top-level-or-nested name the file binds to an import:
 * `import { a as b } from "m"`, `import d from "m"`, `import * as ns from "m"`,
 * `const { a: b } = require("m")`, `const ns = require("m")`.
 */
function importBindings(file: ts.SourceFile): Map<string, ImportBinding> {
  const bindings = new Map<string, ImportBinding>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.importClause) {
      const specifier = node.moduleSpecifier.text;
      const clause = node.importClause;
      if (clause.name) bindings.set(clause.name.text, { from: specifier, imported: "default" });
      const named = clause.namedBindings;
      if (named && ts.isNamespaceImport(named)) bindings.set(named.name.text, { from: specifier, imported: "*" });
      if (named && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          bindings.set(element.name.text, { from: specifier, imported: (element.propertyName ?? element.name).text });
        }
      }
    } else if (ts.isVariableDeclaration(node)) {
      const required = requiredModule(node.initializer);
      if (required !== null) {
        if (ts.isIdentifier(node.name)) bindings.set(node.name.text, { from: required, imported: "*" });
        if (ts.isObjectBindingPattern(node.name)) {
          for (const element of node.name.elements) {
            if (!ts.isIdentifier(element.name)) continue;
            const imported = element.propertyName && ts.isIdentifier(element.propertyName)
              ? element.propertyName.text
              : element.name.text;
            bindings.set(element.name.text, { from: required, imported });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return bindings;
}

/**
 * The names under which the file can call one of `names`: the names
 * themselves, aliases bound by an import or `require` destructuring
 * (`{ readFileSync as read }`), and locals assigned from one
 * (`const read = fs.readFileSync`).
 */
function callableNames(
  file: ts.SourceFile,
  bindings: Map<string, ImportBinding>,
  names: ReadonlySet<string>,
): Set<string> {
  const callable = new Set(names);
  for (const [local, binding] of bindings) if (names.has(binding.imported)) callable.add(local);
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const source = calleeName(node.initializer);
      if (source && callable.has(source)) callable.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return callable;
}

/** A module specifier of this repository (relative, absolute or `@/`), not a package. */
const LOCAL_SPECIFIER = /^(?:\.{1,2}(?:\/|$)|\/|@\/)/;

/**
 * True when the module specifier or glob `spec` (query stripped) can name a
 * `.ts` / `.tsx` file of this repository: it ends in `.ts` / `.tsx`, a glob
 * brace lists `ts` / `tsx`, or its last segment has no extension at all
 * (`../navbar`, `./*`), which the resolver completes with `.ts` / `.tsx`.
 */
function mayNameSource(spec: string): boolean {
  const path = spec.replace(/^!/, "").split("?")[0];
  if (!LOCAL_SPECIFIER.test(path)) return false;
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (/\.tsx?$/.test(last) || /\.\{[^}]*\btsx?\b[^}]*\}$/.test(last)) return true;
  return !/\.[^.*]+$/.test(last);
}

/** True when the query of `spec` asks for the file as text (`?raw`, `?raw&…`). */
function hasRawQuery(spec: string): boolean {
  return /\?(?:[^#]*&)?raw(?:[&=#]|$)/.test(spec);
}

function stringArguments(node: ts.Expression | undefined): string[] {
  if (!node) return [];
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((element) => stringArguments(element));
  return [];
}

function isImportMeta(node: ts.Expression): boolean {
  return ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword && node.name.text === "meta";
}

/**
 * True when `call` loads a source file as text through the bundler:
 * `import("./x.ts?raw")` or `import.meta.glob(patterns, { query: "?raw" })`
 * (`{ as: "raw" }`, or a `?raw` pattern).
 */
function isRawLoad(call: ts.CallExpression): boolean {
  if (call.expression.kind === ts.SyntaxKind.ImportKeyword) {
    return stringArguments(call.arguments[0]).some((spec) => hasRawQuery(spec) && mayNameSource(spec));
  }
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "glob" || !isImportMeta(callee.expression)) {
    return false;
  }
  const patterns = stringArguments(call.arguments[0]);
  let raw = patterns.some(hasRawQuery);
  const options = call.arguments[1];
  if (options && ts.isObjectLiteralExpression(options)) {
    for (const property of options.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) continue;
      const [value] = stringArguments(property.initializer);
      if (property.name.text === "query" && value !== undefined && hasRawQuery(value)) raw = true;
      if (property.name.text === "as" && value === "raw") raw = true;
    }
  }
  return raw && patterns.some((pattern) => !pattern.startsWith("!") && mayNameSource(pattern));
}

/** The specifier passed to `require.resolve(…)` / `import.meta.resolve(…)`, or null. */
function resolvedSpecifier(call: ts.CallExpression): string | null {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "resolve") return null;
  const target = callee.expression;
  const resolver = (ts.isIdentifier(target) && target.text === "require") || isImportMeta(target);
  if (!resolver) return null;
  return stringArguments(call.arguments[0])[0] ?? null;
}

const CHILD_PROCESS_MODULES = new Set(["child_process", "node:child_process"]);

/** `child_process` functions that run a command. */
const CHILD_PROCESS_RUNNERS = new Set(["exec", "execSync", "execFile", "execFileSync", "spawn", "spawnSync"]);

/** Shell commands that print or search file contents. */
const SHELL_READERS = new Set([
  "grep", "egrep", "fgrep", "rg", "ag", "ack", "cat", "head", "tail", "sed", "awk", "wc", "find", "less", "more",
]);

/** A shell argument that names the source tree or a `.ts` / `.tsx` file (`src`, `src/lib`, `*.ts`). */
function namesSourceArgument(token: string): boolean {
  return /^(?:\.\/)?src(?:\/|$)/.test(token) || TS_PATH_LITERAL.test(token);
}

/** Every string / template literal text in `node`, following identifiers to their initializers. */
function literalTexts(node: ts.Node, initializers: Map<string, ts.Expression>, depth = 0): string[] {
  const texts: string[] = [];
  const visit = (child: ts.Node): void => {
    if (
      ts.isStringLiteral(child) ||
      ts.isNoSubstitutionTemplateLiteral(child) ||
      ts.isTemplateHead(child) ||
      ts.isTemplateMiddle(child) ||
      ts.isTemplateTail(child)
    ) {
      texts.push(child.text);
    } else if (ts.isIdentifier(child) && depth < 3) {
      const initializer = initializers.get(child.text);
      if (initializer && initializer !== node) texts.push(...literalTexts(initializer, initializers, depth + 1));
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return texts;
}

/** `const NAME = <initializer>` of every identifier-named declaration in the file. */
function constInitializers(file: ts.SourceFile): Map<string, ts.Expression> {
  const initializers = new Map<string, ts.Expression>();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      initializers.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return initializers;
}

/**
 * True when `call` runs a `child_process` command that prints or searches the
 * source tree (`execSync("grep -rn x src")`, `spawnSync("rg", ["x", "src/lib"])`).
 */
function isShellRead(
  call: ts.CallExpression,
  bindings: Map<string, ImportBinding>,
  initializers: Map<string, ts.Expression>,
): boolean {
  const callee = call.expression;
  let runs = false;
  if (ts.isIdentifier(callee)) {
    const binding = bindings.get(callee.text);
    runs = !!binding && CHILD_PROCESS_MODULES.has(binding.from) && CHILD_PROCESS_RUNNERS.has(binding.imported);
  } else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
    const binding = bindings.get(callee.expression.text);
    runs =
      !!binding &&
      CHILD_PROCESS_MODULES.has(binding.from) &&
      (binding.imported === "*" || binding.imported === "default") &&
      CHILD_PROCESS_RUNNERS.has(callee.name.text);
  }
  if (!runs) return false;
  const tokens = call.arguments
    .flatMap((argument) => literalTexts(argument, initializers))
    .flatMap((text) => text.split(/[\s"'`=]+/))
    .filter(Boolean);
  return tokens.some((token) => SHELL_READERS.has(token)) && tokens.some(namesSourceArgument);
}

/** `fs` directory listers. */
const DIR_LISTERS = new Set(["readdirSync", "readdir", "opendirSync", "opendir"]);

/** A path segment that names a directory without production source. */
const NON_SOURCE_DIR = /(?:^|[\\/])(?:fixtures|__fixtures__|messages|migrations|docs|public|node_modules)(?:[\\/]|$)/;

/** A path-like literal ending in an extension that is not `.ts` / `.tsx`. */
const NON_SOURCE_FILE =
  /^\S*\.(?:json|sql|swt|xml|md|mdx|css|scss|trf|txt|csv|tsv|pgn|html?|ya?ml|prisma|mjs|cjs|js|sh|pdf|xlsx?|xlsm|docx?|rtf|zip|gz|png|svg|jpe?g|dat|lst|tur|turx)$/i;

/** A regular expression literal anchored on an extension (`/\.json$/`, `/\.(swt|tur)$/i`). */
const EXTENSION_FILTER_REGEX = /\\\.\(?(?:[a-z0-9]+\|)*[a-z0-9]+\)?\$/i;

/** True when `node` (followed through constants) is anchored on the test's own location or the repository. */
function isAnchoredPath(node: ts.Node, initializers: Map<string, ts.Expression>, depth = 0): boolean {
  let anchored = false;
  const visit = (child: ts.Node): void => {
    if (anchored) return;
    if (ts.isIdentifier(child)) {
      if (child.text === "__dirname" || child.text === "__filename") anchored = true;
      const initializer = depth < 3 ? initializers.get(child.text) : undefined;
      if (initializer && initializer !== node && isAnchoredPath(initializer, initializers, depth + 1)) anchored = true;
    } else if (ts.isPropertyAccessExpression(child)) {
      const target = child.expression;
      if (ts.isIdentifier(target) && target.text === "process" && child.name.text === "cwd") anchored = true;
      if (isImportMeta(target) && ["dirname", "filename", "url"].includes(child.name.text)) anchored = true;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return anchored;
}

/**
 * True when `call` lists a directory that holds production source: a `src`
 * path, or one joined from `__dirname` / `process.cwd()` / `import.meta.dirname`
 * that names no fixtures, messages, migrations, docs or public directory.
 */
function listsSourceDirectory(call: ts.CallExpression, initializers: Map<string, ts.Expression>): boolean {
  const directory = call.arguments[0];
  if (!directory) return false;
  const texts = literalTexts(directory, initializers);
  if (texts.some((text) => NON_SOURCE_DIR.test(text))) return false;
  return texts.some((text) => /(?:^|\/)src(?:\/|$)/.test(text)) || isAnchoredPath(directory, initializers);
}

/** Matchers that assert on text. */
const TEXT_MATCHERS = new Set(["toContain", "toMatch", "toMatchSnapshot", "toMatchInlineSnapshot"]);

/** True when `value` is the subject of `expect(value)` followed by a text matcher (`.not` allowed). */
function isMatchedAsText(value: ts.Expression): boolean {
  const call = value.parent;
  if (!call || !ts.isCallExpression(call) || call.arguments[0] !== value) return false;
  if (!ts.isIdentifier(call.expression) || call.expression.text !== "expect") return false;
  let node: ts.Node = call;
  while (node.parent && ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node) {
    if (TEXT_MATCHERS.has(node.parent.name.text)) return true;
    node = node.parent;
  }
  return false;
}

/**
 * True when `call` is `X.toString()` on a binding imported from a repository
 * module and its result is matched as text — directly
 * (`expect(Navbar.toString()).toContain(…)`) or through a local
 * (`const text = Navbar.toString(); expect(text).toMatch(…)`). That is the
 * function's source text.
 */
function isFunctionSourceMatch(
  call: ts.CallExpression,
  bindings: Map<string, ImportBinding>,
  subjects: Map<string, ts.Identifier[]>,
): boolean {
  const callee = call.expression;
  if (call.arguments.length !== 0 || !ts.isPropertyAccessExpression(callee) || callee.name.text !== "toString") {
    return false;
  }
  if (!ts.isIdentifier(callee.expression)) return false;
  const binding = bindings.get(callee.expression.text);
  if (!binding || !LOCAL_SPECIFIER.test(binding.from)) return false;
  if (isMatchedAsText(call)) return true;
  const declaration = call.parent;
  if (declaration && ts.isVariableDeclaration(declaration) && ts.isIdentifier(declaration.name)) {
    return (subjects.get(declaration.name.text) ?? []).some(isMatchedAsText);
  }
  return false;
}

/** Every identifier passed to `expect(…)`, by name. */
function expectSubjects(file: ts.SourceFile): Map<string, ts.Identifier[]> {
  const subjects = new Map<string, ts.Identifier[]>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "expect" &&
      node.arguments[0] &&
      ts.isIdentifier(node.arguments[0])
    ) {
      const subject = node.arguments[0];
      subjects.set(subject.text, [...(subjects.get(subject.text) ?? []), subject]);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return subjects;
}

/** vitest functions whose first argument is a title. */
const TITLED = new Set(["describe", "it", "test", "suite", "bench"]);

/** Modifiers whose call takes something other than a title (`it.each(table)`, `it.skipIf(cond)`). */
const NOT_A_TITLE_CALL = new Set(["each", "for", "skipIf", "runIf"]);

/**
 * True when `call` is a vitest call whose first argument is a title:
 * `describe("…")`, `it.skip("…")`, `it.concurrent.only("…")`, `it.each(table)("…")`.
 */
function isTitledCall(call: ts.CallExpression): boolean {
  let callee: ts.Expression = call.expression;
  if (ts.isPropertyAccessExpression(callee) && NOT_A_TITLE_CALL.has(callee.name.text)) return false;
  for (;;) {
    if (ts.isIdentifier(callee)) return TITLED.has(callee.text);
    if (ts.isPropertyAccessExpression(callee) || ts.isCallExpression(callee)) callee = callee.expression;
    else return false;
  }
}

/**
 * The repository module a specifier names, as a repo-relative path without
 * extension (`src/test/source-scan`), or null for a package. `fromFile` is the
 * repo-relative path of the importing file.
 */
export function moduleId(specifier: string, fromFile: string): string | null {
  const path = specifier.split("?")[0];
  let id: string;
  if (path.startsWith("@/")) id = `src/${path.slice(2)}`;
  else if (/^\.{1,2}(?:\/|$)/.test(path)) id = posix.join(posix.dirname(fromFile.split("\\").join("/")), path);
  else return null;
  return posix.normalize(id).replace(/\.(?:tsx?|jsx?|mjs|cjs)$/, "").replace(/\/index$/, "");
}

/** The repository modules a file imports at run time (type-only imports left out). */
function importedModuleIds(file: ts.SourceFile, fileName: string): string[] {
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.isTypeOnly) specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const loads =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require") ||
        (ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === "vi" &&
          (callee.name.text === "importActual" || callee.name.text === "importMock"));
      if (loads) specifiers.push(...stringArguments(node.arguments[0]));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return specifiers.flatMap((specifier) => moduleId(specifier, fileName) ?? []);
}

export interface SourceTextOptions {
  /**
   * Local helper modules that read source (ids as returned by `moduleId`,
   * collected by `readingHelperModules`): a file importing one of them is a
   * source-text test ("helper").
   */
  readingModules?: ReadonlySet<string>;
}

/**
 * Why `code` (the text of a test file) is a source-text test, or `null` when
 * it is not. `fileName` (repo-relative) selects the parser's script kind
 * (`.tsx` → JSX) and resolves relative imports against `readingModules`.
 */
export function sourceTextReason(
  code: string,
  fileName = "test.ts",
  options: SourceTextOptions = {},
): SourceTextReason | null {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind);
  const bindings = importBindings(file);
  const helpers = callableNames(file, bindings, READING_HELPERS);
  const readers = callableNames(file, bindings, FILE_READERS);
  const initializers = constInitializers(file);
  const listers = callableNames(file, bindings, DIR_LISTERS);
  const subjects = expectSubjects(file);

  let callsHelper = false;
  let callsReader = false;
  let namesTsPath = false;
  let loadsRaw = false;
  let readsByShell = false;
  let listsSource = false;
  let matchesFunctionSource = false;
  let filtersOtherExtension = false;
  /** Literal parts of test titles: they name a file, they are not a path. */
  const titles = new Set<ts.Node>();

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (hasRawQuery(spec) && mayNameSource(spec)) loadsRaw = true;
    } else if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression);
      if (name && helpers.has(name)) callsHelper = true;
      if (name && readers.has(name)) callsReader = true;
      if (isRawLoad(node)) loadsRaw = true;
      if (isShellRead(node, bindings, initializers)) readsByShell = true;
      if (name && listers.has(name) && listsSourceDirectory(node, initializers)) listsSource = true;
      if (isFunctionSourceMatch(node, bindings, subjects)) matchesFunctionSource = true;
      const resolved = resolvedSpecifier(node);
      if (resolved !== null && mayNameSource(resolved)) namesTsPath = true;
      const title = node.arguments[0];
      if (title && isTitledCall(node)) {
        if (ts.isTemplateExpression(title)) {
          titles.add(title.head);
          for (const span of title.templateSpans) titles.add(span.literal);
        } else {
          titles.add(title);
        }
      }
    } else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      if (!titles.has(node) && TS_PATH_LITERAL.test(node.text)) namesTsPath = true;
      if (!titles.has(node) && NON_SOURCE_FILE.test(node.text)) filtersOtherExtension = true;
    } else if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      const text = (node as ts.RegularExpressionLiteral).text;
      if (TS_EXTENSION_REGEX.test(text)) namesTsPath = true;
      else if (EXTENSION_FILTER_REGEX.test(text)) filtersOtherExtension = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  const readingModules = options.readingModules;
  if (readingModules && importedModuleIds(file, fileName).some((id) => readingModules.has(id))) callsHelper = true;

  if (callsHelper) return "helper";
  if (loadsRaw) return "raw-import";
  if (readsByShell) return "shell-read";
  if (matchesFunctionSource) return "function-source";
  if (callsReader && namesTsPath) return "read-ts-path";
  if (callsReader && listsSource && !filtersOtherExtension) return "dir-scan";
  return null;
}

/**
 * The helper modules the detector already follows by function name
 * (`READING_HELPERS`). Counting an import of them would also flag tests that
 * only take `REPO_ROOT` or run the route-source helpers on inline strings.
 */
const NAME_COVERED_MODULES = new Set(["src/test/read-component-sources", "src/test/route-source"]);

/**
 * Of `modules` (repo-relative path → text of a non-test helper module under
 * `__tests__/` or `src/test/`), the ids (`moduleId` form) of those that read
 * production source — by any rule of `sourceTextReason`, or by importing
 * another such helper. Helpers in `NAME_COVERED_MODULES` are left out.
 */
export function readingHelperModules(modules: ReadonlyMap<string, string>): Set<string> {
  const candidates = [...modules]
    .map(([path, code]) => ({ path, code, id: moduleId(`./${posix.basename(path)}`, path) }))
    .filter((module): module is { path: string; code: string; id: string } => module.id !== null)
    .filter((module) => !NAME_COVERED_MODULES.has(module.id));
  const reading = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const { path, code, id } of candidates) {
      if (reading.has(id) || sourceTextReason(code, path, { readingModules: reading }) === null) continue;
      reading.add(id);
      changed = true;
    }
  }
  return reading;
}

/** True when `code` (the text of a test file) reads production `.ts` / `.tsx` source as text. */
export function isSourceTextTest(code: string, fileName = "test.ts"): boolean {
  return sourceTextReason(code, fileName) !== null;
}
