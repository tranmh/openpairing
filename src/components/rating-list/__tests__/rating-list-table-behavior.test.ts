import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// RatingListTable is stateful (useState per-row delete/resync); zero prior
// coverage (only rating-list-tabs.tsx, a sibling, has role-gating coverage).
// Source-scan style.
const source = readFileSync(resolve(__dirname, "..", "rating-list-table.tsx"), "utf8");

function fnBody(signature: string): string {
  const start = source.indexOf(signature);
  expect(start).toBeGreaterThan(-1);
  // naive brace-matching from the first '{' after the signature
  const braceStart = source.indexOf("{", start + signature.length);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error("unbalanced braces");
}

describe("RatingListTable — FIDE resync gating", () => {
  it("tagVariant marks any of the three FIDE list types 'ok', everything else 'muted'", () => {
    expect(source).toMatch(/const FIDE_TYPES = new Set\(\["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"\]\);/);
    const tagVariantBody = fnBody("function tagVariant(type: string)");
    expect(tagVariantBody).toMatch(/if \(FIDE_TYPES\.has\(type\)\) return "ok";/);
    expect(tagVariantBody).toMatch(/return "muted";/);
  });

  it("the resync button only renders for admins AND only for FIDE-type lists (both conditions, not either)", () => {
    expect(source).toMatch(/\{isAdmin && FIDE_TYPES\.has\(list\.type\) && \(/);
  });

  it("isAdmin recognizes ADMIN and SUPER_ADMIN only (not ARBITER/PLAYER)", () => {
    expect(source).toMatch(/const isAdmin = userRole === "ADMIN" \|\| userRole === "SUPER_ADMIN";/);
  });

  it("resync is disabled while ANY resync is already in flight (not just this row's)", () => {
    expect(source).toMatch(/disabled=\{resyncing !== null\}/);
  });
});

describe("RatingListTable — resync outcome branches", () => {
  const body = fnBody("async function handleResync(type: string)");

  it("a skipped resync shows an info toast (not success/error)", () => {
    expect(body).toMatch(/if \(json\?\.skipped\) \{\s*toast\.info\(t\("fideSyncSkipped"\)\);/);
  });

  it("a completed resync shows the imported player count in the success toast", () => {
    expect(body).toMatch(/toast\.success\(t\("fideSyncDone", \{ count: json\.playerCount \?\? 0 \}\)\);/);
  });

  it("a failed resync (non-ok response) shows an error toast and returns WITHOUT calling onRefresh", () => {
    const failIdx = body.indexOf("if (!res.ok)");
    const successIdx = body.indexOf("if (json?.skipped)");
    const failBranch = body.slice(failIdx, successIdx);
    expect(failBranch).toMatch(/toast\.error\(json\.error \|\| t\("fideSyncFailed"\)\);/);
    expect(failBranch).toMatch(/return;/);
  });
});

describe("RatingListTable — delete flow", () => {
  const body = fnBody("async function handleDelete(id: string)");

  it("a network/thrown error shows a generic networkError message (distinct from the server-error path)", () => {
    const catchIdx = body.indexOf("catch");
    expect(body.slice(catchIdx)).toMatch(/setDeleteError\(tc\("networkError"\)\);/);
  });

  it("clears the deleting flag in a finally block regardless of outcome", () => {
    const finallyIdx = body.indexOf("finally");
    expect(body.slice(finallyIdx)).toMatch(/setDeleting\(null\);/);
  });

  it("the delete confirm action is disabled only for the specific row being deleted (not all rows)", () => {
    expect(source).toMatch(/disabled=\{deleting === list\.id\}/);
  });
});

describe("RatingListTable — empty state", () => {
  it("renders a dedicated empty-state card instead of an empty table when there are no lists", () => {
    expect(source).toMatch(/if \(lists\.length === 0\) \{/);
    expect(source).toMatch(/\{t\("noLists"\)\}/);
  });
});
