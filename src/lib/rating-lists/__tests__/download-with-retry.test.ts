import { describe, it, expect, vi, afterEach } from "vitest";
import { EnvHttpProxyAgent } from "undici";
import {
  downloadWithRetry,
  classifyDownloadError,
  getEnvProxyDispatcher,
  RATING_SYNC_USER_AGENT,
} from "../download-with-retry";

function okResponse(bytes = 4) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(bytes)),
  } as unknown as Response;
}

function connectionError(code = "ECONNREFUSED") {
  // Node/undici wraps connect-level failures as TypeError("fetch failed")
  // with the syscall error on .cause — mirror that shape.
  return new TypeError("fetch failed", {
    cause: new Error(`connect ${code} 62.171.184.225:443`),
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("downloadWithRetry", () => {
  it("returns the body as a Buffer on first-attempt success", async () => {
    const fetchFn = vi.fn().mockResolvedValue(okResponse(8));
    const buf = await downloadWithRetry("https://x.test/a.zip", {
      label: "[T]",
      fetchFn,
    });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBe(8);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("sends the rating-sync User-Agent by default", async () => {
    const fetchFn = vi.fn().mockResolvedValue(okResponse());
    await downloadWithRetry("https://x.test/a.zip", { label: "[T]", fetchFn });
    const [, init] = fetchFn.mock.calls[0];
    const headers = init.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(RATING_SYNC_USER_AGENT);
    expect(RATING_SYNC_USER_AGENT).toContain("openpairing.org");
  });

  it("merges caller headers over the defaults without dropping the User-Agent", async () => {
    const fetchFn = vi.fn().mockResolvedValue(okResponse());
    await downloadWithRetry("https://x.test/a.zip", {
      label: "[T]",
      fetchFn,
      headers: { Accept: "application/zip" },
    });
    const [, init] = fetchFn.mock.calls[0];
    const headers = init.headers as Record<string, string>;
    expect(headers.Accept).toBe("application/zip");
    expect(headers["User-Agent"]).toBe(RATING_SYNC_USER_AGENT);
  });

  it("lets the caller override the User-Agent", async () => {
    const fetchFn = vi.fn().mockResolvedValue(okResponse());
    await downloadWithRetry("https://x.test/a.zip", {
      label: "[T]",
      fetchFn,
      headers: { "User-Agent": "custom/1" },
    });
    const [, init] = fetchFn.mock.calls[0];
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe(
      "custom/1",
    );
  });

  it("throws immediately on a non-2xx status without retrying", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
    } as unknown as Response);
    await expect(
      downloadWithRetry("https://x.test/a.zip", {
        label: "[T] GET /a.zip",
        fetchFn,
        maxAttempts: 4,
      }),
    ).rejects.toThrow(/HTTP 503/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("retries a dropped stream (undici 'terminated') and succeeds", async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("terminated"))
      .mockResolvedValueOnce(okResponse());
    const buf = await downloadWithRetry("https://x.test/a.zip", {
      label: "[T]",
      fetchFn,
      retryDelayMs: 0,
    });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("exhausts attempts on stream errors with the attempt count in the message", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError("terminated"));
    await expect(
      downloadWithRetry("https://x.test/a.zip", {
        label: "[T] GET /a.zip",
        fetchFn,
        maxAttempts: 3,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/after 3 attempts[\s\S]*terminated/);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("reports a likely IP block when connection-level errors exhaust retries", async () => {
    const fetchFn = vi.fn().mockRejectedValue(connectionError());
    await expect(
      downloadWithRetry("https://ratings.fide.com/x.zip", {
        label: "[FIDE Sync FIDE_STANDARD] Download",
        fetchFn,
        maxAttempts: 2,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/may be blocking our IP[\s\S]*curl -v https:\/\/ratings\.fide\.com\/x\.zip/);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("classifies an abort timeout as a connection failure", async () => {
    const timeoutError = new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
    const fetchFn = vi.fn().mockRejectedValue(timeoutError);
    await expect(
      downloadWithRetry("https://x.test/a.zip", {
        label: "[T]",
        fetchFn,
        maxAttempts: 2,
        retryDelayMs: 0,
      }),
    ).rejects.toThrow(/may be blocking our IP/);
  });

  it("waits linearly between attempts (retryDelayMs * attempt)", async () => {
    vi.useFakeTimers();
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("terminated"))
      .mockRejectedValueOnce(new TypeError("terminated"))
      .mockResolvedValueOnce(okResponse());
    const promise = downloadWithRetry("https://x.test/a.zip", {
      label: "[T]",
      fetchFn,
      retryDelayMs: 1000,
    });
    // attempt 1 fails → 1000ms wait
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    // attempt 2 fails → 2000ms wait
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    await expect(promise).resolves.toBeInstanceOf(Buffer);
  });

  it("forwards an explicit dispatcher into the fetch init", async () => {
    const fetchFn = vi.fn().mockResolvedValue(okResponse());
    const dispatcher = { fake: true } as never;
    await downloadWithRetry("https://x.test/a.zip", {
      label: "[T]",
      fetchFn,
      dispatcher,
    });
    const [, init] = fetchFn.mock.calls[0];
    expect((init as { dispatcher?: unknown }).dispatcher).toBe(dispatcher);
  });

  it("does not set a dispatcher key when no proxy env is configured", async () => {
    const fetchFn = vi.fn().mockResolvedValue(okResponse());
    await downloadWithRetry("https://x.test/a.zip", { label: "[T]", fetchFn });
    const [, init] = fetchFn.mock.calls[0];
    expect("dispatcher" in (init as object)).toBe(false);
  });

  it("preserves the original error as cause on exhaustion", async () => {
    const original = new TypeError("terminated");
    const fetchFn = vi.fn().mockRejectedValue(original);
    const err = await downloadWithRetry("https://x.test/a.zip", {
      label: "[T]",
      fetchFn,
      maxAttempts: 2,
      retryDelayMs: 0,
    }).catch((e) => e);
    expect(err.cause).toBe(original);
  });
});

describe("classifyDownloadError", () => {
  it("classifies HTTP-status errors as http", () => {
    expect(classifyDownloadError(new Error("[T] failed: HTTP 503"))).toBe(
      "http",
    );
  });

  it("classifies undici 'fetch failed' as connection", () => {
    expect(classifyDownloadError(new TypeError("fetch failed"))).toBe(
      "connection",
    );
  });

  it("finds connection syscall codes in the cause chain", () => {
    expect(classifyDownloadError(connectionError("ETIMEDOUT"))).toBe(
      "connection",
    );
    expect(classifyDownloadError(connectionError("EHOSTUNREACH"))).toBe(
      "connection",
    );
  });

  it("classifies TimeoutError aborts as connection", () => {
    const err = new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
    expect(classifyDownloadError(err)).toBe("connection");
  });

  it("classifies mid-body drops as stream", () => {
    expect(classifyDownloadError(new TypeError("terminated"))).toBe("stream");
    expect(classifyDownloadError(new Error("read ECONNRESET"))).toBe("stream");
  });

  it("falls back to other for unrecognized errors", () => {
    expect(classifyDownloadError(new Error("boom"))).toBe("other");
    expect(classifyDownloadError("weird")).toBe("other");
  });
});

describe("getEnvProxyDispatcher", () => {
  it("returns undefined when no proxy variables are set", () => {
    expect(getEnvProxyDispatcher({})).toBeUndefined();
    expect(getEnvProxyDispatcher({ HTTPS_PROXY: "" })).toBeUndefined();
  });

  it("returns an EnvHttpProxyAgent when HTTPS_PROXY is set", () => {
    const agent = getEnvProxyDispatcher({
      HTTPS_PROXY: "http://proxy.test:3128",
    });
    expect(agent).toBeInstanceOf(EnvHttpProxyAgent);
    void agent?.close();
  });

  it("honors lowercase http_proxy too", () => {
    const agent = getEnvProxyDispatcher({
      http_proxy: "http://proxy.test:3128",
    });
    expect(agent).toBeInstanceOf(EnvHttpProxyAgent);
    void agent?.close();
  });
});
