import { describe, it, expect, vi, afterEach } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import {
  COMPONENT_SOURCES,
  REPO_ROOT,
  STANDALONE_SIBLINGS,
  componentSourceFiles,
  isComponentEntry,
  readComponentSources,
  readScanSource,
  toRepoRelative,
} from "../read-component-sources";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("COMPONENT_SOURCES manifest", () => {
  const entries = Object.entries(COMPONENT_SOURCES);

  it("covers the six components the split touches and the push button", () => {
    expect(Object.keys(COMPONENT_SOURCES).sort()).toEqual([
      "src/components/pairing/knockout-view.tsx",
      "src/components/pairing/pairings-view.tsx",
      "src/components/pairing/team-pairings-view.tsx",
      "src/components/public/push/notify-button.tsx",
      "src/components/tournament/player-table.tsx",
      "src/components/tournament/tournament-form.tsx",
      "src/components/tournament/tournament-wizard.tsx",
    ]);
  });

  it.each(entries)("%s lists itself first", (entry, files) => {
    expect(files[0]).toBe(entry);
  });

  it.each(entries)("%s lists no file twice", (_entry, files) => {
    expect(new Set(files).size).toBe(files.length);
  });

  it.each(entries)("every file listed for %s exists", (_entry, files) => {
    for (const file of files) expect(existsSync(join(REPO_ROOT, file)), file).toBe(true);
  });

  // A module shared by several components (round-api.ts runs in all three
  // pairing views, form/field-helpers.tsx in the form and the wizard) is
  // listed under each of them; an entry file itself never is.
  it("never lists one entry's entry file under another entry", () => {
    for (const [entry, files] of entries) {
      for (const file of files.slice(1)) {
        expect(Object.prototype.hasOwnProperty.call(COMPONENT_SOURCES, file), `${file} listed under ${entry}`).toBe(false);
      }
    }
  });
});

describe("readComponentSources", () => {
  it("resolves the repository root", () => {
    expect(existsSync(join(REPO_ROOT, "package.json"))).toBe(true);
    expect(existsSync(join(REPO_ROOT, "src/test/read-component-sources.ts"))).toBe(true);
  });

  it.each(Object.entries(COMPONENT_SOURCES))(
    "returns the concatenation of the listed files for %s",
    (entry, files) => {
      const expected = files.map((f) => readFileSync(join(REPO_ROOT, f), "utf-8")).join("\n");
      expect(readComponentSources(entry)).toBe(expected);
    },
  );

  it("is exactly the entry file's text while the list holds only the entry", () => {
    for (const [entry, files] of Object.entries(COMPONENT_SOURCES)) {
      if (files.length !== 1) continue;
      expect(readComponentSources(entry)).toBe(readFileSync(join(REPO_ROOT, entry), "utf-8"));
    }
  });

  it("accepts an absolute path", () => {
    const entry = "src/components/pairing/pairings-view.tsx";
    expect(readComponentSources(resolve(REPO_ROOT, entry))).toBe(readComponentSources(entry));
  });

  it("accepts a ./-prefixed repo-relative path", () => {
    expect(toRepoRelative("./src/components/pairing/knockout-view.tsx")).toBe(
      "src/components/pairing/knockout-view.tsx",
    );
  });

  it("throws for a file that is not in the manifest", () => {
    expect(() => readComponentSources("src/components/tournament/team-table.tsx")).toThrow(
      /not listed in COMPONENT_SOURCES/,
    );
    expect(() => componentSourceFiles("src/components/pairing/nope.tsx")).toThrow();
  });

  it("readScanSource expands manifest entries and reads any other file as-is", () => {
    const entry = "src/components/tournament/player-table.tsx";
    expect(isComponentEntry(entry)).toBe(true);
    expect(isComponentEntry(resolve(REPO_ROOT, entry))).toBe(true);
    expect(readScanSource(entry)).toBe(readComponentSources(entry));
    const other = "src/components/tournament/team-table.tsx";
    expect(isComponentEntry(other)).toBe(false);
    expect(readScanSource(other)).toBe(readFileSync(join(REPO_ROOT, other), "utf-8"));
    expect(readScanSource(resolve(REPO_ROOT, other))).toBe(readScanSource(other));
  });

  it("concatenates entry first, then the extracted files in list order, joined by one newline", async () => {
    // Exercise the multi-file path with a temporary manifest entry.
    const mod = await import("../read-component-sources");
    const manifest = mod.COMPONENT_SOURCES as Record<string, readonly string[]>;
    const entry = "src/components/pairing/knockout-view.tsx";
    const original = manifest[entry];
    manifest[entry] = [entry, "src/components/pairing/score-before.tsx"];
    try {
      const text = mod.readComponentSources(entry);
      const a = readFileSync(join(REPO_ROOT, entry), "utf-8");
      const b = readFileSync(join(REPO_ROOT, "src/components/pairing/score-before.tsx"), "utf-8");
      expect(text).toBe(`${a}\n${b}`);
      expect(text.indexOf(a)).toBe(0);
    } finally {
      manifest[entry] = original;
    }
  });
});

/** Module specifiers of a file's static import / export-from declarations. */
function importSpecifiers(file: string): string[] {
  const source = readFileSync(join(REPO_ROOT, file), "utf-8");
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const specs: string[] = [];
  for (const st of sf.statements) {
    if (
      (ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) &&
      st.moduleSpecifier &&
      ts.isStringLiteral(st.moduleSpecifier)
    ) {
      specs.push(st.moduleSpecifier.text);
    }
  }
  return specs;
}

/** Repo-relative .ts/.tsx file a relative or `@/` specifier points at, else null. */
function resolveSpecifier(fromFile: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(REPO_ROOT, "src", spec.slice(2));
  else if (spec.startsWith("./") || spec.startsWith("../")) base = resolve(REPO_ROOT, dirname(fromFile), spec);
  else return null;
  for (const suffix of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const candidate = base + suffix;
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) {
      return relative(REPO_ROOT, candidate).split("\\").join("/");
    }
  }
  return null;
}

/**
 * Siblings an entry reaches through in-folder imports (its folder and the
 * folders below it, never src/components/ui), followed transitively through
 * the entry's own files, that are neither listed for the entry nor
 * STANDALONE_SIBLINGS. Other entries' entry files are not followed.
 */
function unlistedSiblings(entry: string, listed: readonly string[]): string[] {
  const folder = `${dirname(entry)}/`;
  const standalone = new Set(STANDALONE_SIBLINGS);
  const seen = new Set<string>([entry]);
  const queue = [entry];
  const missing: string[] = [];
  while (queue.length > 0) {
    const file = queue.shift()!;
    for (const spec of importSpecifiers(file)) {
      const target = resolveSpecifier(file, spec);
      if (!target || seen.has(target)) continue;
      if (!target.startsWith(folder) || target.startsWith("src/components/ui/")) continue;
      if (target !== entry && Object.prototype.hasOwnProperty.call(COMPONENT_SOURCES, target)) continue;
      seen.add(target);
      if (standalone.has(target)) continue;
      if (!listed.includes(target)) missing.push(`${target} (imported by ${file})`);
      queue.push(target);
    }
  }
  return missing;
}

describe("COMPONENT_SOURCES manifest guard", () => {
  it("resolves relative and @/ specifiers to repo files", () => {
    expect(resolveSpecifier("src/components/pairing/pairings-view.tsx", "./round-api")).toBe(
      "src/components/pairing/round-api.ts",
    );
    expect(resolveSpecifier("src/components/tournament/form/other-tab.tsx", "../fide-mode-break-glass-dialog")).toBe(
      "src/components/tournament/fide-mode-break-glass-dialog.tsx",
    );
    expect(resolveSpecifier("src/components/pairing/knockout-view.tsx", "@/components/pairing/sort-warning-dialog")).toBe(
      "src/components/pairing/sort-warning-dialog.tsx",
    );
    expect(resolveSpecifier("src/components/pairing/knockout-view.tsx", "next-intl")).toBeNull();
  });

  it("every standalone sibling exists and is not an extracted file of any entry", () => {
    const extracted = new Set(Object.values(COMPONENT_SOURCES).flat());
    for (const file of STANDALONE_SIBLINGS) {
      expect(existsSync(join(REPO_ROOT, file)), file).toBe(true);
      expect(extracted.has(file), `${file} is both standalone and in COMPONENT_SOURCES`).toBe(false);
    }
  });

  it.each(Object.entries(COMPONENT_SOURCES))(
    "%s lists every sibling it imports (transitively, within its folder)",
    (entry, files) => {
      expect(unlistedSiblings(entry, files)).toEqual([]);
    },
  );
});
