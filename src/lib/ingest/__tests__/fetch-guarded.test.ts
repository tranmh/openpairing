import { describe, test, expect, vi } from "vitest";
import {
  assertAllowedIngestUrl,
  fetchText,
  IngestFetchError,
} from "../fetch-guarded";

describe("assertAllowedIngestUrl", () => {
  test.each([
    "http://example.com/t.trf",
    "https://lichess.org/swiss/abc.trf",
    "https://sub.example.co.uk/path?x=1",
  ])("allows public URL %s", (url) => {
    expect(() => assertAllowedIngestUrl(url)).not.toThrow();
  });

  test.each([
    ["ftp://example.com/t.trf", "scheme"],
    ["file:///etc/passwd", "scheme"],
    ["not a url", "invalid"],
  ])("rejects bad scheme / malformed: %s", (url) => {
    expect(() => assertAllowedIngestUrl(url)).toThrow(IngestFetchError);
  });

  test("rejects credentials in URL", () => {
    expect(() => assertAllowedIngestUrl("https://user:pass@example.com/t")).toThrow(
      /credentials/,
    );
  });

  test.each([
    "http://127.0.0.1/t",
    "http://127.5.5.5/t",
    "http://localhost/t",
    "http://sub.localhost/t",
    "http://10.0.0.5/t",
    "http://172.16.9.9/t",
    "http://172.31.0.1/t",
    "http://192.168.1.1/t",
    "http://169.254.169.254/latest/meta-data", // cloud metadata
    "http://0.0.0.0/t",
    "http://[::1]/t",
    "http://[fe80::1]/t",
    "http://[fc00::1]/t",
    "http://metadata.google.internal/t",
  ])("blocks private / loopback / link-local host: %s", (url) => {
    expect(() => assertAllowedIngestUrl(url)).toThrow(/private|loopback|link-local|blocked/i);
  });

  test("allows a public 172.x that is NOT in the private /12 range", () => {
    expect(() => assertAllowedIngestUrl("http://172.15.0.1/t")).not.toThrow();
    expect(() => assertAllowedIngestUrl("http://172.32.0.1/t")).not.toThrow();
  });

  test("enforces an explicit allowlist", () => {
    expect(() => assertAllowedIngestUrl("https://evil.com/t", ["example.com"])).toThrow(
      /allowlist/i,
    );
    expect(() => assertAllowedIngestUrl("https://example.com/t", ["example.com"])).not.toThrow();
    // ".example.com" matches subdomains and the apex.
    expect(() =>
      assertAllowedIngestUrl("https://api.example.com/t", [".example.com"]),
    ).not.toThrow();
  });
});

describe("fetchText", () => {
  function response(body: string, init?: ResponseInit): Response {
    return new Response(body, init);
  }

  test("returns text on 200", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response("012 Hello TRF", { status: 200, headers: { "content-type": "text/plain" } }),
    );
    const res = await fetchText("https://example.com/t.trf", { fetchImpl });
    expect(res.text).toBe("012 Hello TRF");
    expect(res.contentType).toBe("text/plain");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  test("throws HTTP_ERROR on non-ok", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response("nope", { status: 404 }));
    await expect(fetchText("https://example.com/t", { fetchImpl })).rejects.toMatchObject({
      code: "HTTP_ERROR",
    });
  });

  test("throws TOO_LARGE when content-length exceeds cap", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response("x", { status: 200, headers: { "content-length": "999999999" } }),
    );
    await expect(
      fetchText("https://example.com/t", { fetchImpl, maxBytes: 1024 }),
    ).rejects.toMatchObject({ code: "TOO_LARGE" });
  });

  test("throws TOO_LARGE when the streamed body exceeds cap", async () => {
    const big = "a".repeat(5000);
    const fetchImpl = vi.fn().mockResolvedValue(response(big, { status: 200 }));
    await expect(
      fetchText("https://example.com/t", { fetchImpl, maxBytes: 1000 }),
    ).rejects.toMatchObject({ code: "TOO_LARGE" });
  });

  test("maps an AbortSignal timeout to TIMEOUT", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(
      new DOMException("aborted", "TimeoutError"),
    );
    await expect(fetchText("https://example.com/t", { fetchImpl })).rejects.toMatchObject({
      code: "TIMEOUT",
    });
  });

  test("maps other network errors to NETWORK", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(fetchText("https://example.com/t", { fetchImpl })).rejects.toMatchObject({
      code: "NETWORK",
    });
  });

  test("never fetches a blocked URL", async () => {
    const fetchImpl = vi.fn();
    await expect(fetchText("http://169.254.169.254/", { fetchImpl })).rejects.toMatchObject({
      code: "BLOCKED_URL",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
