import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// FideImport is stateful (useState/useRef); zero prior coverage.
// Source-scan style, same technique as national-import-behavior.test.ts.
const source = readFileSync(resolve(__dirname, "..", "fide-import.tsx"), "utf8");

describe("FideImport — server-side pull (per rating type)", () => {
  it("all three FIDE rating types (standard/rapid/blitz) get their own pull button", () => {
    expect(source).toMatch(
      /\(\["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"\] as const\)\.map\(\(type\) =>/,
    );
  });

  it("every pull/upload control is disabled while ANY import is in flight (importing !== null)", () => {
    expect(source).toMatch(/const isImporting = importing !== null;/);
    // Both the per-type pull buttons and the Browse button share the gate.
    const disabledMatches = source.match(/disabled=\{isImporting\}/g) ?? [];
    expect(disabledMatches.length).toBeGreaterThanOrEqual(2);
  });

  it("a failed server pull surfaces the server error message, falling back to a generic one", () => {
    const fnStart = source.indexOf("async function handleFideImport(type: string)");
    const fnBody = source.slice(fnStart, source.indexOf("\n  }", fnStart));
    // apiFetch call (docs/plans/client-api-fetch-sweep-guide.md): the server
    // error arrives as `res.error`.
    expect(fnBody).toMatch(/throw new Error\(res\.error \|\| t\("failedImport"\)\);/);
    expect(fnBody).toMatch(/setError\(e instanceof Error \? e\.message : t\("failedImportFide"\)\);/);
  });
});

describe("FideImport — manual file upload", () => {
  it("uploads as multipart FormData with the currently-selected fileType", () => {
    const fnStart = source.indexOf("async function handleFileUpload");
    const fnBody = source.slice(fnStart, source.indexOf("\n  }", fnStart));
    expect(fnBody).toMatch(/formData\.append\("type", fileType\)/);
    expect(fnBody).toMatch(/formData\.append\("file", file\)/);
  });

  it("clears the file input value in the finally block (so re-selecting the same file re-fires onChange)", () => {
    const fnStart = source.indexOf("async function handleFileUpload");
    const fnBody = source.slice(fnStart, source.indexOf("\n  }", fnStart));
    const finallyIdx = fnBody.indexOf("finally");
    expect(fnBody.slice(finallyIdx)).toMatch(/fileInputRef\.current\.value = "";/);
  });

  it("does nothing (no request, no state change) when no file was actually selected", () => {
    const fnStart = source.indexOf("async function handleFileUpload");
    const fnBody = source.slice(fnStart, fnStart + 150);
    expect(fnBody).toMatch(/if \(!file\) return;/);
  });

  it("the file input is visually hidden and triggered only via the Browse button", () => {
    expect(source).toMatch(/style=\{\{ display: "none" \}\}/);
    expect(source).toMatch(/onClick=\{\(\) => fileInputRef\.current\?\.click\(\)\}/);
  });

  it("accepts only .zip and .xml files", () => {
    expect(source).toMatch(/accept="\.zip,\.xml"/);
  });
});
