/**
 * Phase 4 A: which addresses other devices use, the stored switches, and the
 * peer stamp (the socket's address on every request, client-sent forwarded
 * headers removed) — also against a real http server.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { lanUrl, ownHostnames, preferredLanAddress, rankLanAddresses } from "../lan-addresses";
import { DEFAULT_LAN_SETTINGS, parseLanSettings, readLanSettings, writeLanSettings } from "../lan-settings";
import { CLIENT_FORWARDED_HEADERS, installPeerStamp, stampPeer } from "../peer-stamp";
import { PEER_HEADER } from "../request-guard";

const v4 = (address: string, internal = false) => ({ address, family: "IPv4", internal });
const v6 = (address: string) => ({ address, family: "IPv6", internal: false });

describe("rankLanAddresses", () => {
  it("private IPv4 of physical adapters first; virtual adapters listed last; loopback and link-local left out", () => {
    const ranked = rankLanAddresses({
      lo: [v4("127.0.0.1", true)],
      docker0: [v4("172.17.0.1")],
      tailscale0: [v4("100.101.1.2")],
      "vEthernet (WSL)": [v4("172.29.80.1")],
      eth0: [v4("10.0.0.5")],
      wlp2s0: [v4("192.168.178.23"), v6("fe80::1")],
      "Ethernet 2": [v4("169.254.10.10")],
    });
    expect(ranked.slice(0, 2).map((a) => a.address)).toEqual(["192.168.178.23", "10.0.0.5"]);
    expect(ranked.slice(2).map((a) => a.address).sort()).toEqual(["100.101.1.2", "172.17.0.1", "172.29.80.1"]);
    expect(ranked.at(-1)?.address).toBe("100.101.1.2");
    expect(ranked.filter((a) => a.virtual).map((a) => a.interfaceName).sort()).toEqual(["docker0", "tailscale0", "vEthernet (WSL)"].sort());
  });

  it("Windows adapter names", () => {
    const ranked = rankLanAddresses({ "VirtualBox Host-Only Network": [v4("192.168.56.1")], "WLAN": [v4("192.168.0.12")] });
    expect(ranked[0]).toEqual({ address: "192.168.0.12", interfaceName: "WLAN", virtual: false });
    expect(ranked[1].virtual).toBe(true);
  });

  it("no network: empty", () => {
    expect(rankLanAddresses({ lo: [v4("127.0.0.1", true)] })).toEqual([]);
  });

  it("the preferred address wins while it exists", () => {
    const list = rankLanAddresses({ wlan0: [v4("192.168.1.5")], eth0: [v4("10.1.1.1")] });
    expect(preferredLanAddress(list, "10.1.1.1")).toBe("10.1.1.1");
    expect(preferredLanAddress(list, "10.9.9.9")).toBe("192.168.1.5");
    expect(preferredLanAddress([], null)).toBeNull();
    expect(lanUrl("192.168.1.5", 3000)).toBe("http://192.168.1.5:3000");
  });

  it("own host names: every address, the host name and its .local", () => {
    const names = ownHostnames({ lo: [v4("127.0.0.1", true)], wlan0: [v4("192.168.1.5"), v6("fe80::abcd%wlan0")] }, "Turnier-PC");
    expect(names.sort()).toEqual(["192.168.1.5", "[fe80::abcd]", "turnier-pc", "turnier-pc.local"].sort());
  });
});

describe("lan.json", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "p4-lan-"));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("defaults when absent or malformed, field by field", () => {
    expect(readLanSettings(dir)).toEqual(DEFAULT_LAN_SETTINGS);
    expect(parseLanSettings({ allowOtherDevices: "yes", port: 80, preferredAddress: "evil", arbiterSignIn: true })).toEqual({
      allowOtherDevices: false,
      port: null,
      arbiterSignIn: true,
      preferredAddress: null,
    });
  });

  it("writes atomically with mode 0600 and merges", () => {
    writeLanSettings(dir, { allowOtherDevices: true });
    const merged = writeLanSettings(dir, { port: 3000 });
    expect(merged).toMatchObject({ allowOtherDevices: true, port: 3000, arbiterSignIn: false });
    expect(readLanSettings(dir)).toEqual(merged);
    if (process.platform !== "win32") expect(fs.statSync(path.join(dir, "lan.json")).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(dir)).toEqual(["lan.json"]);
  });
});

describe("peer stamp", () => {
  it("another device: drops every client-sent forwarded header and writes the socket's address", () => {
    const headers: Record<string, string> = Object.fromEntries(CLIENT_FORWARDED_HEADERS.map((h) => [h, "6.6.6.6"]));
    const req = { headers: { ...headers, host: "x" } as http.IncomingHttpHeaders, socket: { remoteAddress: "::ffff:192.168.1.33" } };
    stampPeer(req);
    expect(req.headers[PEER_HEADER]).toBe("192.168.1.33");
    expect(req.headers["x-forwarded-for"]).toBe("192.168.1.33");
    for (const h of CLIENT_FORWARDED_HEADERS) if (h !== PEER_HEADER && h !== "x-forwarded-for") expect(req.headers[h]).toBeUndefined();
    expect(req.headers.host).toBe("x");
  });

  it("a loopback peer keeps the X-Forwarded-For it sent (rate-limit dimension of local clients); the stamp stays the socket's", () => {
    const local = { headers: { "x-forwarded-for": "198.18.0.7, 10.0.0.1" } as http.IncomingHttpHeaders, socket: { remoteAddress: "127.0.0.1" } };
    stampPeer(local);
    expect(local.headers["x-forwarded-for"]).toBe("198.18.0.7");
    expect(local.headers[PEER_HEADER]).toBe("127.0.0.1");
    const junk = { headers: { "x-forwarded-for": "<script>" } as http.IncomingHttpHeaders, socket: { remoteAddress: "::1" } };
    stampPeer(junk);
    expect(junk.headers["x-forwarded-for"]).toBe("::1");
  });

  it("no socket address: 'unknown' (never loopback)", () => {
    const req = { headers: {} as http.IncomingHttpHeaders, socket: null };
    stampPeer(req);
    expect(req.headers[PEER_HEADER]).toBe("unknown");
  });

  it("on a real server, before any handler: the stamp is the socket's whatever the client sends", async () => {
    installPeerStamp();
    installPeerStamp(); // idempotent
    const server = http.createServer((req, res) => {
      res.end(JSON.stringify({ peer: req.headers[PEER_HEADER], xff: req.headers["x-forwarded-for"], real: req.headers["x-real-ip"] ?? null }));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}/`, { headers: { "x-forwarded-for": "8.8.8.8", "x-real-ip": "8.8.8.8", [PEER_HEADER]: "10.0.0.9" } });
      expect(await res.json()).toEqual({ peer: "127.0.0.1", xff: "8.8.8.8", real: null });
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe("readLanSettingsCached across module instances (the proxy's bundle and a route's)", () => {
  it("a write through one instance is seen at once by another's cached read", async () => {
    const { vi } = await import("vitest");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lan-cache-"));
    try {
      vi.resetModules();
      const proxyCopy = await import("../lan-settings");
      expect(proxyCopy.readLanSettingsCached(dir).arbiterSignIn).toBe(false); // cached now
      vi.resetModules();
      const routeCopy = await import("../lan-settings");
      expect(routeCopy).not.toBe(proxyCopy);
      routeCopy.writeLanSettings(dir, { arbiterSignIn: true });
      expect(proxyCopy.readLanSettingsCached(dir).arbiterSignIn).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
