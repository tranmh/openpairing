import { describe, it, expect } from "vitest";
import { ApiCallError } from "../api-client";
import {
  MCP_MAX_FILE_BYTES,
  apiErrorResult,
  apiResult,
  base64ByteLength,
  errorResult,
  fileResult,
  jsonResult,
  textResult,
} from "../result";
import { binary, empty, json, resultJson, resultText, text } from "./helpers";

describe("basic results", () => {
  it("jsonResult pretty-prints", () => {
    expect(resultJson(jsonResult({ a: 1 }))).toEqual({ a: 1 });
    expect(resultText(jsonResult(undefined))).toBe("null");
  });

  it("textResult carries an optional mime type", () => {
    expect(textResult("x")).toEqual({ content: [{ type: "text", text: "x" }] });
    expect(textResult("x", "text/csv")._meta).toEqual({ mimeType: "text/csv" });
  });

  it("errorResult sets isError and structuredContent only when given", () => {
    expect(errorResult("boom")).toEqual({ isError: true, content: [{ type: "text", text: "boom" }] });
    expect(errorResult("boom", { code: "X" }).structuredContent).toEqual({ code: "X" });
  });
});

describe("fileResult", () => {
  it("embeds the blob as an openpairing://files resource with a text line", () => {
    const b64 = Buffer.from("hello").toString("base64");
    const r = fileResult({ base64: b64, mimeType: "application/pdf", filename: "Report 1.pdf" });
    expect(r.isError).toBeUndefined();
    expect(r.content[0]).toMatchObject({ type: "text" });
    expect(resultText(r)).toContain("5 bytes");
    expect(r.content[1]).toEqual({
      type: "resource",
      resource: { uri: "openpairing://files/Report_1.pdf", mimeType: "application/pdf", blob: b64 },
    });
  });

  it("refuses files over 4 MB and names the REST path", () => {
    const big = Buffer.alloc(MCP_MAX_FILE_BYTES + 1).toString("base64");
    const r = fileResult({ base64: big, mimeType: "application/zip", filename: "x.zip", restPath: "/api/x" });
    expect(r.isError).toBe(true);
    expect(resultText(r)).toContain("GET /api/x");
    expect(r.structuredContent).toMatchObject({ code: "fileTooLarge", restPath: "/api/x", restMethod: "GET" });
  });

  it("names the real REST method in the too-large hint", () => {
    const big = Buffer.alloc(MCP_MAX_FILE_BYTES + 1).toString("base64");
    const r = fileResult({
      base64: big,
      mimeType: "application/zip",
      filename: "x.zip",
      restPath: "/api/tournaments/t1/export",
      restMethod: "POST",
    });
    expect(resultText(r)).toContain("POST /api/tournaments/t1/export");
    expect(resultText(r)).not.toContain("GET ");
    expect(r.structuredContent).toMatchObject({ restMethod: "POST" });
  });

  it("computes decoded base64 length", () => {
    for (const s of ["", "a", "ab", "abc", "abcd", "hello world"]) {
      expect(base64ByteLength(Buffer.from(s).toString("base64"))).toBe(s.length);
    }
  });
});

describe("apiResult", () => {
  it("maps a JSON error body to isError + structuredContent", () => {
    const r = apiResult(json({ error: "Not allowed", code: "apiTokenReadOnly", details: [{ path: ["x"] }] }, 403));
    expect(r.isError).toBe(true);
    expect(resultText(r)).toMatch(/^HTTP 403: Not allowed/);
    expect(resultText(r)).toContain("Details:");
    expect(r.structuredContent).toEqual({
      status: 403,
      error: "Not allowed",
      code: "apiTokenReadOnly",
      details: [{ path: ["x"] }],
    });
  });

  // Final review, finding 10: an explained block (409 { error, code, block })
  // reaches the agent with its reason, whether it can be accepted (and with
  // which acknowledgement) and its ways out — not only the legacy error.
  it("surfaces an explained block: reason, acknowledgement, ways out", () => {
    const block = {
      code: "CONVERT_FIDE_MODE",
      reason: "FIDE mode is on.",
      consequence: "FIDE mode is revoked for good.",
      overridable: true,
      ack: "FIDE_MODE_LOCKED",
      workarounds: [{ id: "openSettings", kind: "link", label: "Open the tournament settings", href: "/tournaments/t1/edit" }],
    };
    const r = apiResult(json({ error: "legacy", code: "CONVERT_FIDE_MODE", block }, 409));
    expect(r.isError).toBe(true);
    const text = resultText(r);
    expect(text).toMatch(/^HTTP 409: legacy/);
    expect(text).toContain("FIDE mode is on.");
    expect(text).toContain("FIDE mode is revoked for good.");
    expect(text).toContain("acknowledge: [\"FIDE_MODE_LOCKED\"]");
    expect(text).toContain("Open the tournament settings (/tournaments/t1/edit)");
    expect(r.structuredContent).toMatchObject({ status: 409, code: "CONVERT_FIDE_MODE", block });

    const ii = apiResult(
      json({ error: "legacy", code: "KO_BRACKET_LOCKED", block: { ...block, code: "KO_BRACKET_LOCKED", overridable: false, ack: null, consequence: null } }, 409),
    );
    expect(resultText(ii)).toContain("cannot be acknowledged");
  });

  it("maps text and bodiless errors", () => {
    expect(apiResult(text("Bad Gateway", "text/plain", 502)).structuredContent).toMatchObject({
      status: 502,
      error: "Bad Gateway",
      code: null,
      details: null,
    });
    expect(resultText(apiResult(empty(500)))).toBe("HTTP 500: HTTP 500");
  });

  it("returns JSON (trimmed when asked)", () => {
    expect(resultJson(apiResult(json({ a: 1, b: 2 })))).toEqual({ a: 1, b: 2 });
    expect(resultJson(apiResult(json({ a: 1, b: 2 }), { trim: (j) => ({ a: (j as { a: number }).a }) }))).toEqual({
      a: 1,
    });
  });

  it("returns text as text and empty as ok", () => {
    expect(resultText(apiResult(text("012 trf", "text/plain")))).toBe("012 trf");
    expect(resultJson(apiResult(empty(204)))).toEqual({ ok: true, status: 204 });
  });

  it("returns binary as an embedded file, falling back to the given filename", () => {
    const b64 = Buffer.from("xlsx").toString("base64");
    const r = apiResult(binary(b64, "application/vnd.ms-excel; charset=binary"), { filename: "t.xlsx" });
    expect(r.content[1]).toMatchObject({
      type: "resource",
      resource: { uri: "openpairing://files/t.xlsx", mimeType: "application/vnd.ms-excel", blob: b64 },
    });
    const named = apiResult(binary(b64, "application/pdf", "server.pdf"), { filename: "t.pdf" });
    expect(named.content[1]).toMatchObject({ resource: { uri: "openpairing://files/server.pdf" } });
  });
});

describe("apiErrorResult", () => {
  it("maps thrown dispatcher errors", () => {
    const r = apiErrorResult(new ApiCallError(504, "Request timed out after 55000 ms", undefined, "timeout"));
    expect(r.isError).toBe(true);
    expect(resultText(r)).toBe("HTTP 504: Request timed out after 55000 ms");
    expect(r.structuredContent).toEqual({
      status: 504,
      error: "Request timed out after 55000 ms",
      code: "timeout",
      details: null,
    });
  });
});
