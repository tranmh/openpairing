import { describe, expect, it } from "vitest";
import {
  assertAllowedBroadcastUrl,
  BroadcastFetchError,
  fetchPgn,
  PGN_FETCH_MAX_BYTES,
} from "../fetch-pgn";

function code(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    if (err instanceof BroadcastFetchError) return err.code;
    throw err;
  }
}

describe("assertAllowedBroadcastUrl", () => {
  it("allows public http(s) URLs", () => {
    expect(assertAllowedBroadcastUrl("https://lichess.org/api/x.pgn").hostname).toBe("lichess.org");
    expect(assertAllowedBroadcastUrl("http://example.com/games.pgn")).toBeInstanceOf(URL);
  });

  it("allows RFC-1918 venue-LAN hosts (documented trade-off)", () => {
    expect(assertAllowedBroadcastUrl("http://192.168.1.50:8080/games.pgn")).toBeInstanceOf(URL);
    expect(assertAllowedBroadcastUrl("http://10.0.0.5/pgn")).toBeInstanceOf(URL);
  });

  it("rejects non-http(s) schemes", () => {
    expect(code(() => assertAllowedBroadcastUrl("ftp://example.com/x.pgn"))).toBe("BLOCKED_URL");
    expect(code(() => assertAllowedBroadcastUrl("file:///etc/passwd"))).toBe("BLOCKED_URL");
  });

  it("rejects credentials in the URL", () => {
    expect(code(() => assertAllowedBroadcastUrl("http://user:pass@example.com/x.pgn"))).toBe("BLOCKED_URL");
    expect(code(() => assertAllowedBroadcastUrl("http://user@example.com/x.pgn"))).toBe("BLOCKED_URL");
  });

  it("rejects link-local and metadata hosts", () => {
    expect(code(() => assertAllowedBroadcastUrl("http://169.254.169.254/latest/meta-data"))).toBe("BLOCKED_URL");
    expect(code(() => assertAllowedBroadcastUrl("http://169.254.1.1/x.pgn"))).toBe("BLOCKED_URL");
    expect(code(() => assertAllowedBroadcastUrl("http://[fe80::1]/x.pgn"))).toBe("BLOCKED_URL");
    expect(code(() => assertAllowedBroadcastUrl("http://metadata.google.internal/x"))).toBe("BLOCKED_URL");
  });

  it("rejects garbage URLs", () => {
    expect(code(() => assertAllowedBroadcastUrl("not a url"))).toBe("INVALID_URL");
  });

  it("enforces the allowlist when present (exact + .suffix entries)", () => {
    const allow = ["lichess.org", ".livechesscloud.com"];
    expect(assertAllowedBroadcastUrl("https://lichess.org/x.pgn", allow)).toBeInstanceOf(URL);
    expect(assertAllowedBroadcastUrl("https://1.pool.livechesscloud.com/x", allow)).toBeInstanceOf(URL);
    expect(assertAllowedBroadcastUrl("https://livechesscloud.com/x", allow)).toBeInstanceOf(URL);
    expect(code(() => assertAllowedBroadcastUrl("https://evil.org/x.pgn", allow))).toBe("BLOCKED_URL");
    expect(code(() => assertAllowedBroadcastUrl("https://notlichess.org/x.pgn", allow))).toBe("BLOCKED_URL");
  });
});

describe("fetchPgn", () => {
  const url = "https://example.com/games.pgn";

  it("returns the body text and last-modified on 200", async () => {
    const result = await fetchPgn(url, {
      fetchImpl: async () =>
        new Response("1. e4 *", {
          status: 200,
          headers: { "Last-Modified": "Wed, 10 Jun 2026 10:00:00 GMT" },
        }),
    });
    expect(result).toEqual({
      status: "ok",
      text: "1. e4 *",
      lastModified: "Wed, 10 Jun 2026 10:00:00 GMT",
    });
  });

  it("sends If-Modified-Since and maps 304 to not-modified", async () => {
    let sentHeader: string | null = null;
    const result = await fetchPgn(url, {
      ifModifiedSince: "Wed, 10 Jun 2026 10:00:00 GMT",
      fetchImpl: async (_input, init) => {
        sentHeader = (init?.headers as Record<string, string>)["If-Modified-Since"];
        return new Response(null, { status: 304 });
      },
    });
    expect(sentHeader).toBe("Wed, 10 Jun 2026 10:00:00 GMT");
    expect(result).toEqual({ status: "not-modified" });
  });

  it("rejects oversized responses via content-length", async () => {
    await expect(
      fetchPgn(url, {
        fetchImpl: async () =>
          new Response("x", {
            status: 200,
            headers: { "Content-Length": String(PGN_FETCH_MAX_BYTES + 1) },
          }),
      }),
    ).rejects.toMatchObject({ code: "TOO_LARGE" });
  });

  it("rejects oversized bodies while streaming", async () => {
    await expect(
      fetchPgn(url, {
        maxBytes: 8,
        fetchImpl: async () => new Response("123456789", { status: 200 }),
      }),
    ).rejects.toMatchObject({ code: "TOO_LARGE" });
  });

  it("maps HTTP errors", async () => {
    await expect(
      fetchPgn(url, { fetchImpl: async () => new Response("nope", { status: 500 }) }),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
  });

  it("maps timeouts", async () => {
    await expect(
      fetchPgn(url, {
        fetchImpl: async () => {
          throw new DOMException("aborted", "TimeoutError");
        },
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("maps network failures", async () => {
    await expect(
      fetchPgn(url, {
        fetchImpl: async () => {
          throw new TypeError("fetch failed");
        },
      }),
    ).rejects.toMatchObject({ code: "NETWORK" });
  });

  it("validates the URL before fetching", async () => {
    await expect(
      fetchPgn("http://169.254.169.254/x", {
        fetchImpl: async () => new Response("never", { status: 200 }),
      }),
    ).rejects.toMatchObject({ code: "BLOCKED_URL" });
  });
});
