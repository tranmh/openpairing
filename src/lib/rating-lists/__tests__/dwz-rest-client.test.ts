import { describe, it, expect, vi } from "vitest";
import { DwzRestClient } from "../dwz-rest-client";

interface FakeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  arrayBuffer?: () => Promise<ArrayBuffer>;
}

function res(status: number, body: unknown): FakeResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const baseConfig = {
  apiBaseUrl: "https://wp.example.de/api/",
};

function makeClient(fetchFn: ReturnType<typeof vi.fn>) {
  return new DwzRestClient({
    ...baseConfig,
    fetchFn: fetchFn as unknown as typeof fetch,
  });
}

describe("DwzRestClient (public API — no authentication since 2026-06)", () => {
  describe("JSON calls", () => {
    it("sends an anonymous GET and returns status + body, resolving relative paths", async () => {
      const fetchFn = vi.fn().mockResolvedValue(res(200, [{ vkz: "C0101" }]));
      const client = makeClient(fetchFn);

      const out = await client.callApi("/dwz/dwzliste/clubs");
      expect(out.status).toBe(200);
      expect(out.body).toEqual([{ vkz: "C0101" }]);

      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe("https://wp.example.de/api/dwz/dwzliste/clubs");
      expect(init.method).toBe("GET");
      const headers = init.headers as Record<string, string>;
      expect(headers.Accept).toBe("application/json");
      // The DWZ-Liste API is public — no Authorization header is sent.
      expect(headers.Authorization).toBeUndefined();
    });

    it("passes absolute URLs through unchanged", async () => {
      const fetchFn = vi.fn().mockResolvedValue(res(200, {}));
      const client = makeClient(fetchFn);

      await client.callApi("https://other.example.de/x");
      expect(fetchFn.mock.calls[0][0]).toBe("https://other.example.de/x");
    });

    it("getJson throws on a non-2xx response", async () => {
      const fetchFn = vi.fn().mockResolvedValue(res(500, { error: "boom" }));
      const client = makeClient(fetchFn);
      await expect(client.getJson("/z")).rejects.toThrow(/HTTP 500/);
    });

    it("getJson returns the parsed body on 2xx", async () => {
      const fetchFn = vi.fn().mockResolvedValue(res(200, { items: [1, 2] }));
      const client = makeClient(fetchFn);
      await expect(client.getJson("/y")).resolves.toEqual({ items: [1, 2] });
    });
  });

  describe("binary downloads", () => {
    const ZIP_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x2a]);

    function binRes(status: number, bytes: Uint8Array = ZIP_BYTES) {
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => ({}),
        arrayBuffer: async () => bytes.buffer.slice(0),
      };
    }

    it("downloads bytes anonymously with a zip accept header", async () => {
      const fetchFn = vi.fn().mockResolvedValueOnce(binRes(200));
      const client = makeClient(fetchFn);

      const buffer = await client.downloadZip(
        "/dwz/dwzliste/download/LV-0-dwzliste.zip",
      );
      expect(Buffer.compare(buffer, Buffer.from(ZIP_BYTES))).toBe(0);

      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe(
        "https://wp.example.de/api/dwz/dwzliste/download/LV-0-dwzliste.zip",
      );
      expect(init.method).toBe("GET");
      const headers = init.headers as Record<string, string>;
      expect(headers.Accept).toBe("application/zip");
      expect(headers.Authorization).toBeUndefined();
    });

    it("throws on a non-2xx download status without retrying", async () => {
      const fetchFn = vi.fn().mockResolvedValueOnce(binRes(503));
      const client = makeClient(fetchFn);
      await expect(client.downloadZip("/x.zip")).rejects.toThrow(/HTTP 503/);
      // A non-2xx is a definitive answer from the server, not a dropped
      // stream — no point retrying it.
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it("retries a dropped stream (undici 'terminated') and succeeds", async () => {
      // The DSB Wertungsportal's CDN intermittently cancels the HTTP/2 stream
      // mid-body on a cache MISS, which undici surfaces as TypeError: terminated.
      const fetchFn = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("terminated"))
        .mockResolvedValueOnce(binRes(200));
      const client = new DwzRestClient({
        ...baseConfig,
        fetchFn: fetchFn as unknown as typeof fetch,
        retryDelayMs: 0,
      });

      const buffer = await client.downloadZip("/x.zip");
      expect(Buffer.compare(buffer, Buffer.from(ZIP_BYTES))).toBe(0);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    it("retries a stream that drops while reading the body, then succeeds", async () => {
      // The drop can also happen during arrayBuffer() (the response headers
      // arrive, then the body stream is cancelled).
      const droppedBody = {
        ok: true,
        status: 200,
        json: async () => ({}),
        arrayBuffer: async () => {
          throw new TypeError("terminated");
        },
      };
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(droppedBody)
        .mockResolvedValueOnce(binRes(200));
      const client = new DwzRestClient({
        ...baseConfig,
        fetchFn: fetchFn as unknown as typeof fetch,
        retryDelayMs: 0,
      });

      const buffer = await client.downloadZip("/x.zip");
      expect(Buffer.compare(buffer, Buffer.from(ZIP_BYTES))).toBe(0);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    it("gives up after the configured attempts and reports the count", async () => {
      const fetchFn = vi.fn().mockRejectedValue(new TypeError("terminated"));
      const client = new DwzRestClient({
        ...baseConfig,
        fetchFn: fetchFn as unknown as typeof fetch,
        retryDelayMs: 0,
        downloadMaxAttempts: 3,
      });

      await expect(client.downloadZip("/x.zip")).rejects.toThrow(
        /after 3 attempts[\s\S]*terminated/,
      );
      expect(fetchFn).toHaveBeenCalledTimes(3);
    });

    it("strips trailing slashes from the base URL exactly once", async () => {
      const fetchFn = vi.fn().mockResolvedValueOnce(binRes(200));
      const client = new DwzRestClient({
        apiBaseUrl: "https://wp.example.de/api///",
        fetchFn: fetchFn as unknown as typeof fetch,
      });
      await client.downloadZip("x.zip");
      expect(fetchFn.mock.calls[0][0]).toBe("https://wp.example.de/api/x.zip");
    });
  });
});
