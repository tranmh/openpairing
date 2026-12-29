/**
 * Phase 4 A in the launcher (docs/plans/offline-single-binary.md): --lan /
 * --no-lan, the fixed port, the server's environment with the LAN on, and
 * what the console says (addresses, firewall hint on Windows).
 */
import { describe, expect, it } from "vitest";
import { parseArgs } from "../launcher/args";
import { firstPort, lanConsoleLines, lanEnabled, terminalQr } from "../launcher/lan";
import { helpText, MESSAGES } from "../launcher/messages";
import { buildServerEnv } from "../launcher/server-env";
import { DEFAULT_LAN_SETTINGS } from "../../src/lib/offline/lan-settings";

describe("--lan / --no-lan", () => {
  it("parses, and absent leaves the stored switch to decide", () => {
    expect(parseArgs(["--lan"])).toMatchObject({ command: "run", lan: true });
    expect(parseArgs(["--no-lan"])).toMatchObject({ command: "run", lan: false });
    expect(parseArgs([])).not.toHaveProperty("lan");
    for (const lang of ["en", "de"] as const) {
      expect(helpText("1", "/l", lang)).toContain("--lan");
      expect(helpText("1", "/l", lang)).toContain("--no-lan");
    }
  });

  it("the flag wins over the stored switch", () => {
    const on = { ...DEFAULT_LAN_SETTINGS, allowOtherDevices: true };
    expect(lanEnabled(undefined, on)).toBe(true);
    expect(lanEnabled(false, on)).toBe(false);
    expect(lanEnabled(true, DEFAULT_LAN_SETTINGS)).toBe(true);
    expect(lanEnabled(undefined, DEFAULT_LAN_SETTINGS)).toBe(false);
  });

  it("port: --port, else the stored LAN port, else 3000", () => {
    const stored = { ...DEFAULT_LAN_SETTINGS, port: 3456 };
    expect(firstPort(4000, true, stored, 3000)).toBe(4000);
    expect(firstPort(undefined, true, stored, 3000)).toBe(3456);
    expect(firstPort(undefined, true, DEFAULT_LAN_SETTINGS, 3000)).toBe(3000);
    expect(firstPort(undefined, false, stored, 3000)).toBe(3000);
  });
});

describe("server environment with the LAN on", () => {
  const base = { parent: { PATH: "/bin" }, platform: "linux" as const, appDir: "/h/app-1", dataDir: "/h/data", tmpDir: "/h/tmp", port: 3000 };
  it("binds every interface, sets OPENPAIRING_LAN, leaves NEXTAUTH_URL / APP_URL out (links follow the guarded Host)", () => {
    const env = buildServerEnv({ ...base, lan: true });
    expect(env.HOSTNAME).toBe("0.0.0.0");
    expect(env.OPENPAIRING_LAN).toBe("1");
    expect(env.NEXTAUTH_URL).toBeUndefined();
    expect(env.APP_URL).toBeUndefined();
  });
  it("LAN off: loopback as before, no OPENPAIRING_LAN", () => {
    const env = buildServerEnv(base);
    expect(env.HOSTNAME).toBe("127.0.0.1");
    expect(env.NEXTAUTH_URL).toBe("http://127.0.0.1:3000");
    expect(env.OPENPAIRING_LAN).toBeUndefined();
  });
  it("a parent's OPENPAIRING_LAN never leaks in", () => {
    expect(buildServerEnv({ ...base, parent: { PATH: "/bin", OPENPAIRING_LAN: "1" } }).OPENPAIRING_LAN).toBeUndefined();
  });
});

describe("console", () => {
  const addresses = [
    { address: "192.168.1.5", interfaceName: "wlan0", virtual: false },
    { address: "172.17.0.1", interfaceName: "docker0", virtual: true },
  ];
  for (const lang of ["en", "de"] as const) {
    const t = MESSAGES[lang];
    it(`${lang}: addresses (preferred first), the plain-http warning; Windows: the firewall steps and the netsh command`, () => {
      const linux = lanConsoleLines({ t, port: 3000, wantedPort: 3000, addresses, preferred: null, platform: "linux", exe: "/x/openpairing", qr: "QR" });
      expect(linux.join("\n")).toContain("http://192.168.1.5:3000");
      expect(linux.join("\n")).toContain("http://172.17.0.1:3000");
      expect(linux.join("\n").indexOf("192.168.1.5")).toBeLessThan(linux.join("\n").indexOf("172.17.0.1"));
      expect(linux).toContain("QR");
      expect(linux.join("\n")).not.toContain("netsh");
      const win = lanConsoleLines({ t, port: 3000, wantedPort: 3000, addresses, preferred: "172.17.0.1", platform: "win32", exe: "C:\\OP\\openpairing.exe", qr: "" });
      expect(win.join("\n").indexOf("172.17.0.1")).toBeLessThan(win.join("\n").indexOf("192.168.1.5"));
      expect(win.join("\n")).toContain('program="C:\\OP\\openpairing.exe"');
      expect(win.join("\n")).toContain("netsh advfirewall firewall add rule");
    });
    it(`${lang}: a port fallback is said, and no address is explained`, () => {
      const lines = lanConsoleLines({ t, port: 3001, wantedPort: 3000, addresses: [], preferred: null, platform: "linux", exe: "x", qr: "" });
      expect(lines[0]).toContain("3001");
      expect(lines).toContain(t.lanNoAddress);
    });
  }

  it("draws a terminal QR code", async () => {
    expect((await terminalQr("http://192.168.1.5:3000")).split("\n").length).toBeGreaterThan(10);
  });
});
