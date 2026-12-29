import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureAuthSecret, ensureDataLayout, generateAuthSecret, restrictToOwner } from "../data-dir";
import { offlineDataLayout } from "../paths";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), "op-offline-dd-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const layoutIn = (dir: string) => offlineDataLayout({ OPENPAIRING_DATA_DIR: path.join(dir, "data") });

describe("ensureDataLayout", () => {
  it("creates the root and every sub-directory, and is idempotent", () => {
    const l = layoutIn(tmp);
    ensureDataLayout(l);
    ensureDataLayout(l);
    for (const d of [l.root, l.db, l.images, l.backups, l.logs]) expect(statSync(d).isDirectory(), d).toBe(true);
  });
});

describe("ensureAuthSecret", () => {
  it("keeps a secret already in the environment and writes nothing", () => {
    const l = layoutIn(tmp);
    ensureDataLayout(l);
    const env: Record<string, string | undefined> = { AUTH_SECRET: "from-env" };
    expect(ensureAuthSecret(l, env)).toBe("environment");
    expect(env.AUTH_SECRET).toBe("from-env");
    expect(existsSync(l.authSecret)).toBe(false);
    expect(ensureAuthSecret(l, { NEXTAUTH_SECRET: "v4" })).toBe("environment");
  });

  it("generates one into the data directory (mode 0600), then reuses it across starts", () => {
    const l = layoutIn(tmp);
    ensureDataLayout(l);
    const first: Record<string, string | undefined> = {};
    expect(ensureAuthSecret(l, first)).toBe("generated");
    expect(first.AUTH_SECRET!.length).toBeGreaterThanOrEqual(43);
    if (process.platform !== "win32") expect(statSync(l.authSecret).mode & 0o777).toBe(0o600);
    const second: Record<string, string | undefined> = {};
    expect(ensureAuthSecret(l, second)).toBe("data-dir");
    expect(second.AUTH_SECRET).toBe(first.AUTH_SECRET);
  });

  it("refuses a stored secret that is too short", () => {
    const l = layoutIn(tmp);
    ensureDataLayout(l);
    writeFileSync(l.authSecret, "short\n");
    expect(() => ensureAuthSecret(l, {})).toThrow(/no usable secret/);
  });

  it("gives a different secret each time it generates", () => {
    expect(generateAuthSecret()).not.toBe(generateAuthSecret());
  });
});

describe("restrictToOwner", () => {
  it("sets mode 0600 on an existing file and ignores a missing one", () => {
    const f = path.join(tmp, "admin.yml");
    writeFileSync(f, "x", { mode: 0o644 });
    restrictToOwner(f);
    if (process.platform !== "win32") expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(readFileSync(f, "utf8")).toBe("x");
    expect(() => restrictToOwner(path.join(tmp, "missing"))).not.toThrow();
  });
});
