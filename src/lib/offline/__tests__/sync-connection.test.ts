/**
 * The binary's stored connection (Phase 3b, A.3): the token sealed with
 * AES-256-GCM under the data directory's key; the installation id and the
 * key file created once with mode 0600 (src/lib/offline/installation.ts).
 */
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { installationId, isInstallationId, offlineAppVersion, offlineOs, syncClientInfo, syncFiles, syncKey } from "../installation";
import {
  CONNECTION_SETTING_KEY,
  deleteConnection,
  openToken,
  publicConnection,
  readConnection,
  sealToken,
  writeConnection,
  type StoredConnection,
} from "../sync-connection";

const dirs: string[] = [];
const tempEnv = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "p3b-conn-"));
  dirs.push(dir);
  return { OPENPAIRING_DATA_DIR: dir } as unknown as NodeJS.ProcessEnv;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("token sealing", () => {
  const key = Buffer.alloc(32, 7);
  it("round-trips; a fresh IV each time; the ciphertext does not contain the token", () => {
    const a = sealToken("opk_abcdefghijklmnop", key);
    const b = sealToken("opk_abcdefghijklmnop", key);
    expect(openToken(a, key)).toBe("opk_abcdefghijklmnop");
    expect(a.iv).not.toBe(b.iv);
    expect(JSON.stringify(a)).not.toContain("opk_");
  });

  it("another key, a changed byte or a changed tag opens nothing", () => {
    const s = sealToken("opk_abcdefghijklmnop", key);
    expect(openToken(s, Buffer.alloc(32, 8))).toBeNull();
    const data = Buffer.from(s.data, "base64");
    data[0] ^= 1;
    expect(openToken({ ...s, data: data.toString("base64") }, key)).toBeNull();
    expect(openToken({ ...s, tag: Buffer.alloc(16).toString("base64") }, key)).toBeNull();
  });

  it("refuses a key of the wrong size", () => {
    expect(() => sealToken("x", Buffer.alloc(16))).toThrow();
  });
});

describe("the stored connection", () => {
  function fakeSettings() {
    const rows = new Map<string, string>();
    return {
      rows,
      appSetting: {
        findUnique: async ({ where }: { where: { key: string } }) => (rows.has(where.key) ? { key: where.key, value: rows.get(where.key)! } : null),
        upsert: async ({ where, create }: { where: { key: string }; create: { value: string } }) => void rows.set(where.key, create.value),
        deleteMany: async ({ where }: { where: { key: string } }) => ({ count: Number(rows.delete(where.key)) }),
      },
    };
  }
  const key = Buffer.alloc(32, 3);
  const stored: StoredConnection = {
    baseUrl: "https://openpairing.example",
    token: sealToken("opk_tokentokentoken", key),
    account: { id: "u1", name: "A", email: null, role: "ARBITER" },
    connectedAt: "2026-01-01T00:00:00.000Z",
  };

  it("writes, reads, and disconnect deletes the token", async () => {
    const s = fakeSettings();
    const client = s as never;
    await writeConnection(client, stored);
    expect(s.rows.get(CONNECTION_SETTING_KEY)).not.toContain("opk_");
    const back = await readConnection(client);
    expect(back && openToken(back.token, key)).toBe("opk_tokentokentoken");
    await deleteConnection(client);
    expect(await readConnection(client)).toBeNull();
  });

  it("a damaged row reads as no connection; the public view has no token", async () => {
    const s = fakeSettings();
    s.rows.set(CONNECTION_SETTING_KEY, "{not json");
    expect(await readConnection(s as never)).toBeNull();
    expect(JSON.stringify(publicConnection(stored))).not.toContain("tag");
  });
});

describe("installation files", () => {
  it("creates the installation id and the key once, mode 0600, and reads them back", () => {
    const env = tempEnv();
    const id = installationId(env);
    expect(isInstallationId(id)).toBe(true);
    expect(installationId(env)).toBe(id);
    const k = syncKey(env);
    expect(k.length).toBe(32);
    expect(syncKey(env).equals(k)).toBe(true);
    if (process.platform !== "win32") {
      expect(statSync(syncFiles(env).syncKey).mode & 0o777).toBe(0o600);
      expect(statSync(syncFiles(env).installationId).mode & 0o777).toBe(0o600);
    }
    expect(readFileSync(syncFiles(env).syncKey, "utf8").trim()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("a damaged file is an error, never silently replaced", () => {
    const env = tempEnv();
    syncKey(env);
    writeFileSync(syncFiles(env).syncKey, "garbage");
    expect(() => syncKey(env)).toThrow(/damaged/);
    writeFileSync(syncFiles(env).installationId, "not-a-uuid");
    expect(() => installationId(env)).toThrow(/damaged/);
  });

  it("names the OS and the version as the download page does", () => {
    expect(offlineOs("linux", "x64")).toBe("linux-x64");
    expect(offlineOs("win32", "x64")).toBe("win-x64");
    expect(offlineOs("darwin", "arm64")).toBe("other");
    expect(offlineAppVersion({ OPENPAIRING_VERSION: " 1.4.0 " } as unknown as NodeJS.ProcessEnv)).toBe("1.4.0");
    expect(offlineAppVersion({} as unknown as NodeJS.ProcessEnv)).toBe("dev");
    const env = tempEnv();
    expect(syncClientInfo(env)).toEqual({ installationId: installationId(env), appVersion: "dev", os: offlineOs() });
  });
});
