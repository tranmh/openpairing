import path from "node:path";
import { isOfflineProfile, offlineBaseUrl, offlineRequiredEnvVars } from "../profile";
import { offlineAdminBootstrap, offlineDataLayout, offlineImageDir, offlineMigrationsDir } from "../paths";
import { OFFLINE_OFF_FEATURES, isOffInOfflineProfile } from "../features";
import { TestAidsRefusedError, testAidsConfig, testAidsRequested } from "../test-aids-config";

const OFF = { OPENPAIRING_PROFILE: "offline" };

describe("isOfflineProfile", () => {
  it("is true only for OPENPAIRING_PROFILE=offline exactly", () => {
    expect(isOfflineProfile(OFF)).toBe(true);
    for (const value of [undefined, "", "Offline", "offline ", "online", "1"]) {
      expect(isOfflineProfile({ OPENPAIRING_PROFILE: value }), String(value)).toBe(false);
    }
  });
});

describe("offlineRequiredEnvVars", () => {
  it("needs only AUTH_SECRET offline, and defers to the hosted list otherwise", () => {
    expect(offlineRequiredEnvVars(OFF)).toEqual(["AUTH_SECRET"]);
    expect(offlineRequiredEnvVars({})).toBeNull();
  });
});

describe("offlineBaseUrl", () => {
  it("is null outside the profile", () => {
    expect(offlineBaseUrl({ NEXTAUTH_URL: "http://x" })).toBeNull();
  });
  it("prefers NEXTAUTH_URL (without trailing slash), else localhost on PORT, else 3000", () => {
    expect(offlineBaseUrl({ ...OFF, NEXTAUTH_URL: "http://192.168.1.5:3100/" })).toBe("http://192.168.1.5:3100");
    expect(offlineBaseUrl({ ...OFF, PORT: "3456" })).toBe("http://localhost:3456");
    expect(offlineBaseUrl(OFF)).toBe("http://localhost:3000");
  });
});

describe("offline data layout", () => {
  it("puts everything under OPENPAIRING_DATA_DIR (default ./offline-data)", () => {
    const l = offlineDataLayout({ OPENPAIRING_DATA_DIR: "/data/op" }, "/cwd");
    expect(l).toEqual({
      root: "/data/op",
      db: "/data/op/db",
      images: "/data/op/images",
      backups: "/data/op/backups",
      logs: "/data/op/logs",
      tmp: "/data/op/tmp",
      authSecret: "/data/op/auth-secret",
      adminYml: "/data/op/admin.yml",
    });
    expect(offlineDataLayout({}, "/cwd").root).toBe(path.resolve("/cwd", "offline-data"));
    expect(offlineDataLayout({ OPENPAIRING_DATA_DIR: "rel" }, "/cwd").root).toBe("/cwd/rel");
  });

  it("names the owner bootstrap and the image directory only in the profile", () => {
    expect(offlineAdminBootstrap({})).toBeNull();
    expect(offlineImageDir({})).toBeNull();
    expect(offlineAdminBootstrap({ ...OFF, OPENPAIRING_DATA_DIR: "/d" })).toEqual({ ymlPath: "/d/admin.yml", role: "ADMIN" });
    expect(offlineImageDir({ ...OFF, OPENPAIRING_DATA_DIR: "/d" })).toBe("/d/images");
  });

  it("reads the migrations from OPENPAIRING_MIGRATIONS_DIR, else ./prisma/migrations", () => {
    expect(offlineMigrationsDir({}, "/cwd")).toBe("/cwd/prisma/migrations");
    expect(offlineMigrationsDir({ OPENPAIRING_MIGRATIONS_DIR: "/app/migrations" }, "/cwd")).toBe("/app/migrations");
  });
});

describe("isOffInOfflineProfile", () => {
  it("switches every listed feature off in the profile and none outside it", () => {
    for (const f of OFFLINE_OFF_FEATURES) {
      expect(isOffInOfflineProfile(f, OFF), f).toBe(true);
      expect(isOffInOfflineProfile(f, {}), f).toBe(false);
    }
  });
});

describe("test aids config", () => {
  it("asks for nothing when neither variable is set", () => {
    expect(testAidsRequested({})).toBe(false);
    expect(testAidsConfig({})).toEqual({ socketPort: null, traceSlowMs: null });
  });

  it("reads the port and the threshold", () => {
    const env = { OPENPAIRING_PGLITE_SOCKET_PORT: "55432", OPENPAIRING_PGLITE_TRACE_SLOW_MS: "1500" };
    expect(testAidsRequested(env)).toBe(true);
    expect(testAidsConfig(env)).toEqual({ socketPort: 55432, traceSlowMs: 1500 });
  });

  it("refuses both in production", () => {
    for (const name of ["OPENPAIRING_PGLITE_SOCKET_PORT", "OPENPAIRING_PGLITE_TRACE_SLOW_MS"]) {
      expect(() => testAidsConfig({ NODE_ENV: "production", [name]: "55432" }), name).toThrow(TestAidsRefusedError);
      expect(() => testAidsConfig({ NODE_ENV: "production", [name]: "55432" }, false), name).toThrow(TestAidsRefusedError);
    }
  });

  it("production: only a build made for the tests (inlined switch) accepts them; a run-time variable does not", () => {
    const env = { NODE_ENV: "production", OPENPAIRING_PGLITE_SOCKET_PORT: "55432" };
    expect(testAidsConfig(env, true)).toEqual({ socketPort: 55432, traceSlowMs: null });
    // The switch is a build-time value: the same name in the run-time environment changes nothing.
    expect(() => testAidsConfig({ ...env, OPENPAIRING_TEST_AIDS_BUILD: "1" }, false)).toThrow(TestAidsRefusedError);
  });

  it("refuses a malformed value", () => {
    expect(() => testAidsConfig({ OPENPAIRING_PGLITE_SOCKET_PORT: "abc" })).toThrow(/not a whole number/);
    expect(() => testAidsConfig({ OPENPAIRING_PGLITE_SOCKET_PORT: "70000" })).toThrow(TestAidsRefusedError);
    expect(() => testAidsConfig({ OPENPAIRING_PGLITE_TRACE_SLOW_MS: "0" })).toThrow(TestAidsRefusedError);
  });
});
