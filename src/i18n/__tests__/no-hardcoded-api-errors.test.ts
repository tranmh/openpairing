import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

/**
 * Regression guard: every API error response must be translated.
 *
 * Scans every `.ts` file under `src/app/api/` and `src/lib/auth-helpers.ts`
 * for hardcoded English error strings inside `NextResponse.json({ error: ... })`
 * or `errorResponse(status, "...", ...)`. Fails with file:line of any literal.
 *
 * Permitted forms:
 *   - `error: tc("key")` / `tApi("key")` / `tE("key")` / any translator call
 *   - `error: err.message` / `error: data.error` (member access — caught/forwarded)
 *   - `error: someVariable` (variable, e.g. from a structured error helper)
 *   - lowercase machine-readable codes ("unauthorized", "split_to_self", etc.)
 *     consumed programmatically by the client — the heuristic is "starts with
 *     a capital letter," so lowercase tokens fall through naturally
 *
 * Files explicitly exempted (with reason):
 *   - `internal/backup-status/route.ts` — monitoring endpoint authenticated by
 *     BACKUP_STATUS_SECRET, called by `db-backup.sh`; errors are read by ops
 *     tooling, not humans, and stay English on purpose.
 *   - `internal/fide-import/route.ts` — same contract: authenticated by
 *     FIDE_IMPORT_SECRET, called by `elo_fetch.sh`; ops-facing English.
 */

const REPO_ROOT = path.resolve(__dirname, "../../..");
const API_ROOT = path.join(REPO_ROOT, "src/app/api");
const AUTH_HELPERS = path.join(REPO_ROOT, "src/lib/auth-helpers.ts");

const EXEMPT_RELATIVE_PATHS = new Set<string>([
  // Internal monitoring; consumed by ops tooling.
  "src/app/api/internal/backup-status/route.ts",
  // Internal FIDE zip import; consumed by scripts/elo_fetch.sh.
  "src/app/api/internal/fide-import/route.ts",
]);

function listSourceFiles(): string[] {
  const out: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "__tests__" || entry.name === "node_modules") continue;
        walk(full);
      } else if (
        (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
        !entry.name.endsWith(".d.ts")
      ) {
        out.push(full);
      }
    }
  }
  walk(API_ROOT);
  out.push(AUTH_HELPERS);
  return out;
}

function isCommentLine(line: string): boolean {
  const trimmed = line.trimStart();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*")
  );
}

interface Violation {
  file: string;
  line: number;
  match: string;
}

/**
 * Capture string-literal `error:` values that look like English (start with an
 * uppercase ASCII letter). Lowercase machine codes ("unauthorized",
 * "split_to_self") fall through.
 */
const ERROR_LITERAL = /\berror:\s*"([A-Z][^"]*)"/g;

/**
 * Capture template-literal `error:` values that don't contain a translator
 * placeholder. We assume any backtick that wraps `${...t(...)}` is fine.
 */
const ERROR_TEMPLATE = /\berror:\s*`([^`]*)`/g;

/**
 * Capture `errorResponse(status, "English", ...)` — the second positional arg.
 */
const ERROR_RESPONSE_POSITIONAL = /\berrorResponse\(\s*\d+\s*,\s*"([A-Z][^"]*)"/g;

function findViolations(file: string, source: string): Violation[] {
  const violations: Violation[] = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isCommentLine(line)) continue;

    let m: RegExpExecArray | null;

    ERROR_LITERAL.lastIndex = 0;
    while ((m = ERROR_LITERAL.exec(line)) !== null) {
      violations.push({ file, line: i + 1, match: m[0] });
    }

    ERROR_TEMPLATE.lastIndex = 0;
    while ((m = ERROR_TEMPLATE.exec(line)) !== null) {
      const tpl = m[1];
      // Allow templates whose dynamic parts come from translator calls or
      // member access — the literal-text portions still need to be empty or
      // pure punctuation. We approximate by requiring the template to be
      // composed entirely of `${...}` substitutions.
      const stripped = tpl.replace(/\$\{[^}]*\}/g, "").trim();
      if (stripped.length > 0 && /[A-Z]/.test(stripped)) {
        violations.push({ file, line: i + 1, match: m[0] });
      }
    }

    ERROR_RESPONSE_POSITIONAL.lastIndex = 0;
    while ((m = ERROR_RESPONSE_POSITIONAL.exec(line)) !== null) {
      violations.push({ file, line: i + 1, match: m[0] });
    }
  }
  return violations;
}

describe("no hardcoded English errors in API routes / auth-helpers", () => {
  const files = listSourceFiles();

  it("scans a meaningful number of files", () => {
    // Sanity: if this drops dramatically, the scanner regressed.
    expect(files.length).toBeGreaterThan(80);
  });

  it("every error response goes through a translator", () => {
    const allViolations: Violation[] = [];
    for (const file of files) {
      const rel = path.relative(REPO_ROOT, file);
      if (EXEMPT_RELATIVE_PATHS.has(rel)) continue;
      const source = fs.readFileSync(file, "utf-8");
      const v = findViolations(rel, source);
      allViolations.push(...v);
    }

    if (allViolations.length > 0) {
      const lines = allViolations.map(
        (v) => `  ${v.file}:${v.line}  ${v.match}`,
      );
      throw new Error(
        `Hardcoded English error strings found — wrap in t("key") instead:\n${lines.join("\n")}`,
      );
    }
  });
});
