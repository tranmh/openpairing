import { describe, it, expect } from "vitest";
import { isBenignResponseStreamError } from "../response-stream-errors";

/** Build an Error carrying Next.js's `__NEXT_ERROR_CODE` marker, matching how
 *  `pipe-readable.js` tags E180 / E321. */
function nextError(message: string, code: string, cause?: unknown): Error {
  const err = new Error(message, cause !== undefined ? { cause } : undefined);
  Object.defineProperty(err, "__NEXT_ERROR_CODE", { value: code, enumerable: false });
  return err;
}

function codeError(message: string, code: string): Error {
  const err = new Error(message);
  (err as Error & { code: string }).code = code;
  return err;
}

describe("isBenignResponseStreamError", () => {
  it("matches the real E180 → E321 → ECONNRESET chain from a client disconnect", () => {
    const socket = codeError("aborted", "ECONNRESET");
    const e321 = nextError("failed to write chunk to response", "E321", socket);
    const e180 = nextError("failed to pipe response", "E180", e321);
    expect(isBenignResponseStreamError(e180)).toBe(true);
  });

  it("matches E321 on its own (res.write always means the socket went away)", () => {
    expect(isBenignResponseStreamError(nextError("failed to write chunk to response", "E321"))).toBe(true);
  });

  it("matches a ResponseAborted error", () => {
    const err = new Error("aborted");
    err.name = "ResponseAborted";
    expect(isBenignResponseStreamError(err)).toBe(true);
  });

  it("matches a plain AbortError", () => {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    expect(isBenignResponseStreamError(err)).toBe(true);
  });

  it.each([
    "ERR_STREAM_PREMATURE_CLOSE",
    "ERR_STREAM_DESTROYED",
    "ERR_STREAM_WRITE_AFTER_END",
    "ECONNRESET",
    "EPIPE",
    "ECONNABORTED",
  ])("matches Node stream/socket code %s", (code) => {
    expect(isBenignResponseStreamError(codeError("boom", code))).toBe(true);
  });

  it("matches by message text when no code/name is present (e.g. EPIPE in message)", () => {
    expect(isBenignResponseStreamError(new Error("write EPIPE"))).toBe(true);
    expect(isBenignResponseStreamError(new Error("socket hang up"))).toBe(true);
  });

  it("does NOT match a genuine render bug wrapped as E180 (real 5xx must still alert)", () => {
    const realBug = new TypeError("Cannot read properties of undefined (reading 'width')");
    const e180 = nextError("failed to pipe response", "E180", realBug);
    expect(isBenignResponseStreamError(e180)).toBe(false);
  });

  it("does NOT match an ordinary application error", () => {
    expect(isBenignResponseStreamError(new Error("Player not found"))).toBe(false);
    expect(isBenignResponseStreamError(codeError("db down", "P2024"))).toBe(false);
  });

  it("handles null / undefined / non-object input without throwing", () => {
    expect(isBenignResponseStreamError(null)).toBe(false);
    expect(isBenignResponseStreamError(undefined)).toBe(false);
    expect(isBenignResponseStreamError("failed to pipe response")).toBe(false);
    expect(isBenignResponseStreamError(42)).toBe(false);
  });

  it("does not infinite-loop on a self-referential cause chain", () => {
    const a = new Error("a") as Error & { cause?: unknown };
    const b = new Error("b") as Error & { cause?: unknown };
    a.cause = b;
    b.cause = a;
    expect(isBenignResponseStreamError(a)).toBe(false);
  });
});
