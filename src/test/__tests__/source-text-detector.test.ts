import { describe, it, expect } from "vitest";
import { isSourceTextTest, readingHelperModules, sourceTextReason } from "../source-text-detector";

describe("sourceTextReason", () => {
  describe("detects", () => {
    it.each([
      [
        "a literal relative path",
        `const SRC = readFileSync(resolve(__dirname, "../page.tsx"), "utf-8");`,
      ],
      [
        "a path joined from parts",
        `const src = readFileSync(join(ROOT, "src", "app", "api", "[id]", "copy", "route.ts"), "utf-8");`,
      ],
      [
        "a path in a constant, read via a member call",
        `const FILE = "src/lib/stages/close-plan.ts";\nconst src = fs.readFileSync(FILE, "utf8");`,
      ],
      [
        "a template path",
        `const read = (base: string) => readFileSync(\`\${dir}/\${base}.tsx\`, "utf8");`,
      ],
      [
        "a directory scan with an endsWith filter",
        `for (const f of readdirSync(DIR).filter((n) => n.endsWith(".ts"))) readFileSync(join(DIR, f));`,
      ],
      [
        "a directory scan with an extension regex",
        `if (/\\.tsx?$/.test(entry.name)) sources.push(readFileSync(p, "utf8"));`,
      ],
      [
        "a directory scan with an alternation regex",
        `if (/\\.(mjs|ts|tsx)$/.test(name)) ids.add(readFileSync(file, "utf-8"));`,
      ],
      [
        "fs/promises readFile",
        `const src = await readFile(join(here, "route.ts"), "utf8");`,
      ],
      [
        "an it.each table of paths (the table is not a title)",
        `it.each(["src/lib/a.ts"])("reads %s", (f) => {\n  expect(readFileSync(f, "utf8")).toContain("x");\n});`,
      ],
    ])("%s", (_label, code) => {
      expect(sourceTextReason(code)).toBe("read-ts-path");
    });

    it.each([
      [
        "an aliased named import",
        `import { readFileSync as read } from "node:fs";\nconst src = read("../page.tsx", "utf8");`,
      ],
      [
        "an aliased fs/promises import",
        `import { readFile as load } from "fs/promises";\nconst src = await load(join(here, "route.ts"), "utf8");`,
      ],
      [
        "a namespace import",
        `import * as f from "fs";\nconst src = f.readFileSync("../navbar.tsx", "utf8");`,
      ],
      [
        "a renamed destructured require",
        `const { readFileSync: slurp } = require("node:fs");\nconst src = slurp("./x.ts", "utf8");`,
      ],
      [
        "a reader copied into a local",
        `import fs from "node:fs";\nconst read = fs.readFileSync;\nconst src = read("./x.tsx", "utf8");`,
      ],
    ])("an aliased reader: %s", (_label, code) => {
      expect(sourceTextReason(code)).toBe("read-ts-path");
    });

    it.each([
      ["a ?raw import of a .tsx file", `import src from "../page.tsx?raw";\nexpect(src).toContain("x");`],
      ["a ?raw import without an extension", `import src from "../navbar?raw";`],
      ["a ?raw import through the alias", `import src from "@/lib/slug.ts?raw";`],
      ["a dynamic ?raw import", `const { default: src } = await import("./route.ts?raw");`],
      [
        "import.meta.glob with query ?raw",
        `const files = import.meta.glob("../*.tsx", { query: "?raw", import: "default", eager: true });`,
      ],
      ["import.meta.glob with as: raw", `const files = import.meta.glob(["./**/*.ts"], { as: "raw" });`],
      ["import.meta.glob of a ?raw pattern", `const files = import.meta.glob("./*.ts?raw");`],
    ])("a raw import: %s", (_label, code) => {
      expect(sourceTextReason(code)).toBe("raw-import");
    });

    it.each([
      ["require.resolve", `const src = readFileSync(require.resolve("../navbar"), "utf8");`],
      ["import.meta.resolve", `const src = readFileSync(new URL(import.meta.resolve("./route")), "utf8");`],
      ["a resolved .tsx path", `const src = fs.readFileSync(require.resolve("@/components/nav/navbar.tsx"));`],
    ])("a reader on a resolved module: %s", (_label, code) => {
      expect(sourceTextReason(code)).toBe("read-ts-path");
    });

    it.each([
      [
        "grep over src (bcrypt-cost)",
        `import { execSync } from "child_process";\n` +
          `const out = execSync('grep -rn "bcrypt\\\\.hash" src --include="*.ts" || true', { cwd, encoding: "utf-8" });`,
      ],
      [
        "rg with an argument array",
        `import { spawnSync } from "node:child_process";\nconst r = spawnSync("rg", ["-n", "useSession", "src/components"]);`,
      ],
      [
        "git grep",
        `import * as cp from "node:child_process";\nconst r = cp.execFileSync("git", ["grep", "-n", "x", "--", "src"]);`,
      ],
      [
        "cat of a .tsx file through a command in a constant",
        `const { execSync: run } = require("child_process");\nconst CMD = \`cat src/components/nav/navbar.tsx\`;\nconst src = run(CMD).toString();`,
      ],
    ])("a shell read of source: %s", (_label, code) => {
      expect(sourceTextReason(code)).toBe("shell-read");
    });

    it.each([
      [
        "a directory next to the test",
        `const DIR = join(__dirname, "..");\nfor (const f of readdirSync(DIR)) text += readFileSync(join(DIR, f), "utf8");`,
      ],
      [
        "a src/ literal",
        `for (const f of readdirSync("src/lib/tiebreak")) all.push(readFileSync(\`src/lib/tiebreak/\${f}\`, "utf8"));`,
      ],
      [
        "a recursive walk from the working directory",
        `const root = path.join(process.cwd(), "src", "app");\n` +
          `const files = fs.readdirSync(root, { recursive: true }) as string[];\n` +
          `for (const f of files) expect(fs.readFileSync(path.join(root, f), "utf8")).not.toMatch(/console\\.log/);`,
      ],
      [
        "fs/promises readdir from import.meta.dirname",
        `import { readdir, readFile } from "node:fs/promises";\n` +
          `const names = await readdir(import.meta.dirname);\n` +
          `for (const n of names) await readFile(join(import.meta.dirname, n), "utf8");`,
      ],
    ])("a source directory scan without an extension filter: %s", (_label, code) => {
      expect(sourceTextReason(code)).toBe("dir-scan");
    });

    it.each([
      [
        "an imported component's text matched directly",
        `import { Navbar } from "../navbar";\nexpect(Navbar.toString()).toContain("useSession");`,
      ],
      [
        "an imported function's text kept in a local",
        `import buildPlan from "@/lib/plan";\nconst text = buildPlan.toString();\nexpect(text).toMatch(/tx\\.round\\.create/);`,
      ],
      [
        "a negated match",
        `import { GET } from "../route";\nexpect(GET.toString()).not.toContain("requireTournamentAccess");`,
      ],
    ])("an imported function's source asserted as text: %s", (_label, code) => {
      expect(sourceTextReason(code)).toBe("function-source");
    });

    it("an aliased source-reading helper", () => {
      const code =
        `import { readComponentSources as sources } from "@/test/read-component-sources";\n` +
        `const src = sources("src/components/pairing/pairings-view.tsx");`;
      expect(sourceTextReason(code)).toBe("helper");
    });

    it.each([
      [`const src = readComponentSources("src/components/pairing/pairings-view.tsx");`],
      [`for (const f of FILES) text += readScanSource(f);`],
      [`const put = readHandlerSource(ROUTE, "PUT");`],
    ])("a source-reading helper: %s", (code) => {
      expect(sourceTextReason(code)).toBe("helper");
    });

    it("parses .tsx test files with JSX", () => {
      const code = `const SRC = readFileSync("x/dialog.tsx", "utf8");\nconst el = <div>{SRC}</div>;`;
      expect(sourceTextReason(code, "a.test.tsx")).toBe("read-ts-path");
    });
  });

  describe("ignores", () => {
    it.each([
      [
        "a messages bundle",
        `const en = JSON.parse(readFileSync(join(process.cwd(), "messages", "en.json"), "utf-8"));`,
      ],
      ["a fixture", `const xml = readFileSync(join(CRAFTED_DIR, "swi-malformed.xml"), "utf-8");`],
      ["a .mjs module", `const seam = readFileSync(join(ROOT, "src/lib/client/raw-fetch-seam.mjs"), "utf8");`],
      ["the Prisma schema", `const schema = readFileSync(join(ROOT, "prisma", "schema.prisma"), "utf-8");`],
      ["a stylesheet", `const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");`],
      [
        ".ts named only in a title and a message",
        `const schema = readFileSync(SCHEMA, "utf8");\nit("derives tiers from scope.ts", () => {\n  expect(x, "classify it in backup-fields.ts").toBe(1);\n});`,
      ],
      ["a .ts path that is never read", `vi.mock("../route.ts");\nconst name = "route.ts";`],
      [".ts path and read call only in comments", `// readFileSync("../page.tsx")\n/* readFileSync("x.ts") */\nconst a = 1;`],
      ["a mocked readFileSync", `vi.spyOn(fs, "readFileSync").mockReturnValue("route.ts");`],
      [
        "route-source helpers run on inline strings",
        `import { handlerSource } from "../route-source";\nexpect(handlerSource(SAMPLE, "GET")).toContain("x");`,
      ],
      ["a regex for another extension", `if (/\\.json$/.test(name)) readFileSync(name);\nconst t = /\\.tsv/;`],
      [
        "a pairing engine binary",
        `import { spawnSync } from "node:child_process";\nconst r = spawnSync(BBP, ["--dutch", trfPath, "-p"]);`,
      ],
      [
        "grep over a temporary file",
        `import { execSync } from "child_process";\nconst n = execSync(\`grep -c ERROR \${tmpFile}\`);`,
      ],
      ["pg_dump", `import { execFileSync } from "child_process";\nexecFileSync("pg_dump", ["--version"]);`],
      ["a regex exec", `const m = /grep src/.exec("grep src");`],
      [
        "a messages scan with a .json filter",
        `const dir = join(__dirname, "../../../messages");\n` +
          `for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) JSON.parse(readFileSync(join(dir, f), "utf8"));`,
      ],
      [
        "a fixture scan that reads named fixture files",
        `const REAL = join(__dirname, "fixtures/real");\n` +
          `for (const p of readdirSync(REAL)) JSON.parse(readFileSync(join(REAL, p, "expectations.json"), "utf-8"));`,
      ],
      [
        "a migrations lookup",
        `const MIG = path.join(process.cwd(), "prisma", "migrations");\n` +
          `const dir = readdirSync(MIG).find((d) => d.endsWith("_add_stage_pipeline"));\n` +
          `const sql = readFileSync(path.join(MIG, dir!, "migration.sql"), "utf-8");`,
      ],
      [
        "a temporary directory",
        `for (const n of await readdir(tmpdir())) if (n.startsWith("x")) await readFile(join(tmpdir(), n));`,
      ],
      [
        "a scan with an extension regex for another type",
        `const D = join(__dirname, "data");\nfor (const f of readdirSync(D)) if (/\\.swt$/i.test(f)) parse(readFileSync(join(D, f)));`,
      ],
      ["a listing without a read", `const names = readdirSync(join(__dirname, ".."));\nexpect(names).toContain("x");`],
      ["an error's text", `expect(err.toString()).toContain("boom");`],
      ["a buffer's text", `const out = execSync(cmd);\nexpect(out.toString()).toContain("ok");`],
      ["a URL's text", `const url = new URL(href);\nexpect(url.toString()).toMatch(/page=2/);`],
      [
        "an imported value's text compared for equality",
        `import { MAX_ROUNDS } from "../limits";\nexpect(MAX_ROUNDS.toString()).toBe("11");`,
      ],
      [
        "an imported package value",
        `import Decimal from "decimal.js";\nexpect(Decimal.toString()).toContain("Decimal");`,
      ],
      [
        "an imported value's text used as input",
        `import { ID } from "../ids";\nconst key = ID.toString();\nexpect(build(key)).toContain(key);`,
      ],
      ["a ?raw import of a stylesheet", `import css from "./globals.css?raw";`],
      ["a ?raw import of a fixture", `import xml from "./fixtures/a.xml?raw";\nimport md from "../../README.md?raw";`],
      ["import.meta.glob of modules (not raw)", `const mods = import.meta.glob("./*.ts", { eager: true });`],
      ["import.meta.glob of raw fixtures", `const f = import.meta.glob("./fixtures/*.json", { query: "?raw" });`],
      ["a resolved package file", `const pkg = readFileSync(require.resolve("next/package.json"), "utf8");`],
      ["a resolved package entry", `const main = readFileSync(require.resolve("bcryptjs"), "utf8");`],
      ["path.resolve is not module resolution", `const md = readFileSync(path.resolve(__dirname, "../plan"), "utf8");`],
      [
        ".ts named only in describe / it / test titles",
        `const schema = readFileSync(SCHEMA, "utf8");\n` +
          `describe("navbar.tsx", () => {\n` +
          `  it("page.tsx", () => {});\n` +
          `  it.each([1, 2])("route.ts", () => {});\n` +
          `  test.skip(\`\${name}.ts\`, () => {});\n` +
          `  describe.each([[1]])("dialog.tsx", () => {});\n` +
          `  it.concurrent.only("x.ts", () => {});\n` +
          `});`,
      ],
    ])("%s", (_label, code) => {
      expect(sourceTextReason(code)).toBeNull();
      expect(isSourceTextTest(code)).toBe(false);
    });
  });

  describe("local helper modules that read source", () => {
    const TEST = "src/lib/stages/__tests__/close.test.ts";
    const HELPERS = new Set(["src/lib/stages/__tests__/helpers/scan", "src/test/source-scan"]);

    it.each([
      ["a relative import", `import { scan } from "./helpers/scan";\nexpect(scan("x")).toContain("y");`],
      ["a relative import with an extension", `import { scan } from "./helpers/scan.ts";`],
      ["an @/ import", `import { scanAll } from "@/test/source-scan";`],
      ["a relative import out of the directory", `import * as s from "../../../test/source-scan";`],
      ["vi.importActual", `const m = await vi.importActual("./helpers/scan");`],
      ["a dynamic import", `const m = await import("@/test/source-scan");`],
    ])("an import of one counts as a helper: %s", (_label, code) => {
      expect(sourceTextReason(code, TEST, { readingModules: HELPERS })).toBe("helper");
    });

    it.each([
      ["another module", `import { scan } from "./helpers/other";`],
      ["a package", `import { scan } from "source-scan";`],
      ["a type-only import", `import type { Scan } from "./helpers/scan";`],
    ])("ignores %s", (_label, code) => {
      expect(sourceTextReason(code, TEST, { readingModules: HELPERS })).toBeNull();
    });

    it("collects helpers that read source, and helpers that import them", () => {
      const modules = new Map([
        ["src/lib/x/__tests__/helpers/scan.ts", `export const scan = (f: string) => readFileSync(\`src/\${f}.ts\`, "utf8");`],
        ["src/lib/x/__tests__/helpers/all.ts", `import { scan } from "./scan";\nexport const all = () => scan("a");`],
        ["src/test/raw.ts", `import page from "@/app/page.tsx?raw";\nexport default page;`],
        ["src/lib/x/__tests__/helpers/fixtures.ts", `export const xml = readFileSync("a.xml", "utf8");`],
        ["src/test/mocks/db.ts", `export const db = { round: { findMany: vi.fn() } };`],
      ]);
      expect([...readingHelperModules(modules)].sort()).toEqual([
        "src/lib/x/__tests__/helpers/all",
        "src/lib/x/__tests__/helpers/scan",
        "src/test/raw",
      ]);
    });

    it("leaves out the helpers the detector already knows by name", () => {
      const modules = new Map([
        ["src/test/read-component-sources.ts", `export const read = (f: string) => readFileSync(\`\${f}.ts\`);`],
        ["src/test/route-source.ts", `export const readHandlerSource = (f: string) => readFileSync(\`\${f}.ts\`);`],
      ]);
      expect([...readingHelperModules(modules)]).toEqual([]);
    });
  });
});
