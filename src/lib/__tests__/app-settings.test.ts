import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    appSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import {
  APP_SETTINGS,
  APP_SETTINGS_CACHE_TTL_MS,
  UnknownAppSettingError,
  getAppSetting,
  isAdminNotifyEnabled,
  readSettingState,
  readStoredSetting,
  resetAppSettingsCache,
  resolveSetting,
  setAppSetting,
  writeSetting,
} from "@/lib/app-settings";

const TEST_KEY = "test.someSetting";

const findUnique = vi.mocked(db.appSetting.findUnique);
const upsert = vi.mocked(db.appSetting.upsert);
const deleteMany = vi.mocked(db.appSetting.deleteMany);

beforeEach(() => {
  vi.clearAllMocks();
  // vitest.config.ts turns database reads of the settings off for every test
  // file; this one is about them.
  vi.stubEnv("APP_SETTINGS_DATABASE_READS", "on");
});
afterEach(() => vi.unstubAllEnvs());

describe("getAppSetting", () => {
  test("returns the stored value", async () => {
    findUnique.mockResolvedValue({ value: "rest" } as never);
    expect(await getAppSetting(TEST_KEY)).toBe("rest");
    expect(findUnique).toHaveBeenCalledWith({
      where: { key: TEST_KEY },
    });
  });

  test("returns null when the key was never written", async () => {
    findUnique.mockResolvedValue(null as never);
    expect(await getAppSetting("missing.key")).toBeNull();
  });
});

describe("setAppSetting", () => {
  test("upserts create+update on the key", async () => {
    upsert.mockResolvedValue({} as never);
    await setAppSetting(TEST_KEY, "csv");
    expect(upsert).toHaveBeenCalledWith({
      where: { key: TEST_KEY },
      create: { key: TEST_KEY, value: "csv" },
      update: { value: "csv" },
    });
  });
});

// ─── The key registry and the resolved value ───────────────────────────────

const ENV = "ADMIN_NOTIFICATION_ENABLED";

describe("APP_SETTINGS / resolveSetting", () => {
  beforeEach(() => {
    resetAppSettingsCache();
    delete process.env[ENV];
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env[ENV];
  });

  test("the registry holds the one runtime setting", () => {
    expect(Object.keys(APP_SETTINGS)).toEqual(["notify.adminEnabled", "offline.syncEnabled", "offline.statsEnabled"]);
  });

  test("the database value wins over the environment variable (both ways)", async () => {
    process.env[ENV] = "true";
    findUnique.mockResolvedValue({ value: "false" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);

    resetAppSettingsCache();
    process.env[ENV] = "false";
    findUnique.mockResolvedValue({ value: "true" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(true);
    expect(findUnique).toHaveBeenCalledWith({ where: { key: "notify.adminEnabled" } });
  });

  test("without a database value the environment decides (unset = on, \"false\" = off)", async () => {
    findUnique.mockResolvedValue(null as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(true);
    resetAppSettingsCache();
    process.env[ENV] = "false";
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);
  });

  test("an unparsable database value falls back to the environment", async () => {
    process.env[ENV] = "false";
    findUnique.mockResolvedValue({ value: "maybe" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);
  });

  test("a failing read falls back to the environment and does not throw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    findUnique.mockRejectedValue(new Error("db down"));
    expect(await resolveSetting("notify.adminEnabled")).toBe(true);
    process.env[ENV] = "false";
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);
    warn.mockRestore();
  });

  test("an unknown key is refused", async () => {
    await expect(resolveSetting("notify.nope" as never)).rejects.toBeInstanceOf(UnknownAppSettingError);
    await expect(writeSetting("notify.nope" as never, true as never)).rejects.toBeInstanceOf(
      UnknownAppSettingError,
    );
    await expect(readSettingState("constructor" as never)).rejects.toBeInstanceOf(UnknownAppSettingError);
    expect(findUnique).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  test("a value read from the database is kept for the cache TTL (at most a minute)", async () => {
    vi.useFakeTimers();
    findUnique.mockResolvedValue({ value: "false" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);
    findUnique.mockResolvedValue({ value: "true" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(APP_SETTINGS_CACHE_TTL_MS).toBeLessThanOrEqual(60_000);
    vi.advanceTimersByTime(APP_SETTINGS_CACHE_TTL_MS + 1);
    expect(await resolveSetting("notify.adminEnabled")).toBe(true);
    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  test("a failed read is not cached: the next call reads again", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    findUnique.mockRejectedValueOnce(new Error("db down"));
    await resolveSetting("notify.adminEnabled");
    findUnique.mockResolvedValue({ value: "false" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);
    warn.mockRestore();
  });

  test("writeSetting stores the serialized value and takes effect at once in this process", async () => {
    findUnique.mockResolvedValue({ value: "true" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(true);
    upsert.mockResolvedValue({} as never);
    await writeSetting("notify.adminEnabled", false);
    expect(upsert).toHaveBeenCalledWith({
      where: { key: "notify.adminEnabled" },
      create: { key: "notify.adminEnabled", value: "false" },
      update: { value: "false" },
    });
    findUnique.mockResolvedValue({ value: "false" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(false);
  });

  test("readSettingState names where the value comes from", async () => {
    process.env[ENV] = "false";
    findUnique.mockResolvedValue(null as never);
    expect(await readSettingState("notify.adminEnabled")).toEqual({
      key: "notify.adminEnabled",
      value: false,
      source: "environment",
      environmentValue: false,
    });
    resetAppSettingsCache();
    findUnique.mockResolvedValue({ value: "true" } as never);
    expect(await readSettingState("notify.adminEnabled")).toEqual({
      key: "notify.adminEnabled",
      value: true,
      source: "database",
      environmentValue: false,
    });
  });

  test("isAdminNotifyEnabled resolves notify.adminEnabled", async () => {
    findUnique.mockResolvedValue({ value: "false" } as never);
    expect(await isAdminNotifyEnabled()).toBe(false);
  });
});

describe("the PUT schema's key list", () => {
  test("is exactly the registry's keys", async () => {
    const { APP_SETTING_KEY_LIST } = await import("@/lib/validations/app-settings");
    expect([...APP_SETTING_KEY_LIST]).toEqual(Object.keys(APP_SETTINGS));
  });
});

describe("the test seam APP_SETTINGS_DATABASE_READS", () => {
  beforeEach(() => {
    resetAppSettingsCache();
    delete process.env.ADMIN_NOTIFICATION_ENABLED;
  });

  test("vitest.config.ts turns the settings' database reads off by default", () => {
    vi.unstubAllEnvs();
    expect(process.env.APP_SETTINGS_DATABASE_READS).toBe("off");
  });

  test("off: the environment decides and the database is not read, even with a stored value", async () => {
    vi.stubEnv("APP_SETTINGS_DATABASE_READS", "off");
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    findUnique.mockResolvedValue({ value: "true" } as never);
    expect(await isAdminNotifyEnabled()).toBe(false);
    expect(await readSettingState("notify.adminEnabled")).toMatchObject({ source: "environment" });
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe("readStoredSetting / writeSetting(null)", () => {
  beforeEach(() => {
    resetAppSettingsCache();
    delete process.env.ADMIN_NOTIFICATION_ENABLED;
  });

  test("readStoredSetting reads the database, never the cache", async () => {
    findUnique.mockResolvedValue({ value: "false" } as never);
    expect(await resolveSetting("notify.adminEnabled")).toBe(false); // cached
    findUnique.mockResolvedValue({ value: "true" } as never);
    expect(await readStoredSetting("notify.adminEnabled")).toBe("true");
    findUnique.mockResolvedValue(null as never);
    expect(await readStoredSetting("notify.adminEnabled")).toBeNull();
  });

  test("readStoredSetting and writeSetting use the given client (a transaction)", async () => {
    const tx = {
      appSetting: {
        findUnique: vi.fn(async () => ({ value: "false" })),
        upsert: vi.fn(async () => ({})),
        deleteMany: vi.fn(async () => ({ count: 1 })),
      },
    };
    expect(await readStoredSetting("notify.adminEnabled", tx as never)).toBe("false");
    await writeSetting("notify.adminEnabled", true, tx as never);
    expect(tx.appSetting.upsert).toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  test("writeSetting(key, null) deletes the row: the environment decides again", async () => {
    deleteMany.mockResolvedValue({ count: 1 } as never);
    findUnique.mockResolvedValue({ value: "false" } as never);
    await resolveSetting("notify.adminEnabled");
    await writeSetting("notify.adminEnabled", null);
    expect(deleteMany).toHaveBeenCalledWith({ where: { key: "notify.adminEnabled" } });
    expect(upsert).not.toHaveBeenCalled();
    findUnique.mockResolvedValue(null as never);
    expect(await readSettingState("notify.adminEnabled")).toMatchObject({ source: "environment", value: true });
  });

  test("an unknown key is refused by readStoredSetting", async () => {
    await expect(readStoredSetting("x.y" as never)).rejects.toBeInstanceOf(UnknownAppSettingError);
  });
});
