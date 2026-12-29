/**
 * What the offline start-up shares with the binary's launcher
 * (docs/plans/offline-single-binary.md, Phase 2): the hand-over files
 * (`handoff.ts`), the clean stop (`shutdown.ts`, `closeOfflinePGlite`) and
 * the fixed build id of the offline build (`build.ts`).
 */
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { offlineBuildConfig, OFFLINE_BUILD_ID_VAR } from "../build";
import {
  classifyStartError,
  clearHandoff,
  launcherHandoffRequested,
  readStartError,
  takeSignInLink,
  writeSignInLink,
  writeStartError,
} from "../handoff";
import { installOfflineShutdown, offlineOwnsSignals, SHUTDOWN_SIGNALS } from "../shutdown";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-handoff-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("hand-over files", () => {
  it("only when the launcher asks for it", () => {
    expect(launcherHandoffRequested({ OPENPAIRING_LAUNCHER: "1" })).toBe(true);
    expect(launcherHandoffRequested({})).toBe(false);
    expect(launcherHandoffRequested({ OPENPAIRING_LAUNCHER: "true" })).toBe(false);
  });

  it("the sign-in link: written owner-only, read once, then gone", () => {
    expect(takeSignInLink(dir)).toBeNull();
    writeSignInLink(dir, "http://127.0.0.1:3000/api/auth/email-link/verify?token=t");
    if (process.platform !== "win32") expect(statSync(path.join(dir, "sign-in-link")).mode & 0o777).toBe(0o600);
    expect(takeSignInLink(dir)).toBe("http://127.0.0.1:3000/api/auth/email-link/verify?token=t");
    expect(takeSignInLink(dir)).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("the start error round-trips; clearHandoff removes both files", () => {
    writeStartError(dir, { code: "UNKNOWN_MIGRATION_IN_DATABASE", migrations: ["m1"], message: "x" });
    writeSignInLink(dir, "http://x");
    expect(readStartError(dir)).toEqual({ code: "UNKNOWN_MIGRATION_IN_DATABASE", migrations: ["m1"], message: "x" });
    clearHandoff(dir);
    expect(readStartError(dir)).toBeNull();
    expect(existsSync(path.join(dir, "sign-in-link"))).toBe(false);
  });
});

describe("classifyStartError", () => {
  const refused = Object.assign(new Error("UNKNOWN_MIGRATION_IN_DATABASE: m9"), {
    name: "MigrationRefusedError",
    code: "UNKNOWN_MIGRATION_IN_DATABASE",
    migrations: ["m9"],
  });

  it("finds the migration runner's refusal, also wrapped by Prisma", () => {
    expect(classifyStartError(refused)).toMatchObject({ code: "UNKNOWN_MIGRATION_IN_DATABASE", migrations: ["m9"] });
    expect(classifyStartError(new Error("connect failed", { cause: new Error("adapter", { cause: refused }) }))).toMatchObject({
      code: "UNKNOWN_MIGRATION_IN_DATABASE",
    });
  });

  it("a failed migration and anything else", () => {
    const failed = Object.assign(new Error("syntax error"), { name: "MigrationFailedError", migration: "m3" });
    expect(classifyStartError(failed)).toEqual({ code: "MIGRATION_FAILED", migrations: ["m3"], message: "syntax error" });
    expect(classifyStartError(new Error("disk full"))).toEqual({ code: "START_FAILED", message: "disk full" });
    expect(classifyStartError("odd")).toEqual({ code: "START_FAILED", message: "odd" });
  });
});

describe("installOfflineShutdown", () => {
  function harness(close: () => Promise<void>, timeoutMs?: number) {
    const handlers = new Map<string, () => void>();
    const exits: number[] = [];
    const logs: string[] = [];
    const stop = installOfflineShutdown({
      close,
      exit: (code) => void exits.push(code),
      log: (m) => void logs.push(m),
      on: (signal, handler) => void handlers.set(signal, handler),
      timeoutMs,
    });
    return { handlers, exits, logs, stop };
  }

  it("listens to SIGINT, SIGTERM, SIGHUP; closes once, then exits 0", async () => {
    const close = vi.fn(async () => {});
    const h = harness(close);
    expect([...h.handlers.keys()]).toEqual([...SHUTDOWN_SIGNALS]);
    const first = h.stop("SIGTERM");
    const second = h.stop("SIGINT");
    await Promise.all([first, second]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(h.exits).toEqual([0]);
  });

  it("exits 1 when the close fails or hangs", async () => {
    const failing = harness(async () => {
      throw new Error("boom");
    });
    await failing.stop("SIGTERM");
    expect(failing.exits).toEqual([1]);
    const hanging = harness(() => new Promise(() => {}), 10);
    await hanging.stop("SIGHUP");
    expect(hanging.exits).toEqual([1]);
    expect(hanging.logs.at(-1)).toMatch(/did not close in time/);
  });

  it("owns the signals only when Next's handling is off", () => {
    expect(offlineOwnsSignals({ NEXT_MANUAL_SIG_HANDLE: "true" })).toBe(true);
    expect(offlineOwnsSignals({})).toBe(false);
  });
});

describe("closeOfflinePGlite", () => {
  const g = globalThis as unknown as { offlinePGlite: unknown };
  afterEach(() => {
    g.offlinePGlite = undefined;
  });

  it("closes the opened instance once; nothing opened → false", async () => {
    const { closeOfflinePGlite } = await import("../prisma-adapter");
    expect(await closeOfflinePGlite()).toBe(false);
    const pg = { closed: false, close: vi.fn(async () => void (pg.closed = true)) };
    g.offlinePGlite = Promise.resolve(pg);
    expect(await closeOfflinePGlite()).toBe(true);
    expect(pg.close).toHaveBeenCalledTimes(1);
    expect(g.offlinePGlite).toBeUndefined();
    expect(await closeOfflinePGlite()).toBe(false);
  });

  it("a failed open is nothing to close", async () => {
    const { closeOfflinePGlite } = await import("../prisma-adapter");
    const failed = Promise.reject(new Error("open failed"));
    failed.catch(() => {});
    g.offlinePGlite = failed;
    expect(await closeOfflinePGlite()).toBe(false);
  });
});

describe("the offline build's fixed build id", () => {
  it("set from OPENPAIRING_BUILD_ID for the offline build only", async () => {
    const offline = offlineBuildConfig({ OPENPAIRING_BUILD: "offline", [OFFLINE_BUILD_ID_VAR]: "0.1.0-abc" });
    expect(await offline.generateBuildId?.()).toBe("0.1.0-abc");
    expect(offlineBuildConfig({ OPENPAIRING_BUILD: "offline" }).generateBuildId).toBeUndefined();
    expect(offlineBuildConfig({ [OFFLINE_BUILD_ID_VAR]: "0.1.0-abc" }).generateBuildId).toBeUndefined();
  });
});
