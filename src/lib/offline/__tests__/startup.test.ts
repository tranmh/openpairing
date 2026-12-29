/**
 * The offline start-up (src/lib/offline/startup.ts) and its one call from
 * src/instrumentation.ts: the hosted start-up does not run in the profile.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const order = vi.hoisted(() => [] as string[]);
const hosted = vi.hoisted(() => ({ loaded: [] as string[] }));
const link = vi.hoisted(() => ({ value: { email: "admin@openpairing2.local", url: "http://localhost:3100/api/auth/email-link/verify?token=t" } as unknown }));

vi.mock("@/lib/db", () => ({ db: { $connect: vi.fn(async () => order.push("connect")) } }));
vi.mock("@/lib/bootstrap-admin", () => ({ bootstrapAdmin: vi.fn(async () => order.push("bootstrap")) }));
vi.mock("../sign-in-link", () => ({ issueOwnerSignInLink: vi.fn(async () => (order.push("link"), link.value)) }));
vi.mock("@/lib/jobs/reap-stale-runs", () => ({ reapStaleRunningJobs: vi.fn(async () => (order.push("reap"), 0)) }));
vi.mock("@/lib/online/sweeper", () => ({ startOnlineSweeper: vi.fn(() => order.push("sweeper")) }));

// What the hosted start-up loads: none of it may be loaded in the profile.
for (const mod of [
  "@/lib/rating-lists/dwz-cron-config",
  "@/lib/rating-lists/fide-cron-config",
  "@/lib/clubs/club-refresh-startup",
  "@/lib/rankings/ranking-refresh-startup",
  "@/lib/rankings/percentile-startup",
  "@/lib/rankings/milestone-startup",
  "@/lib/backup-purge-cron",
  "@/lib/jobs/push-prune",
  "@/lib/notify/backup-watchdog-cron",
  "@/lib/notify/daily-summary-cron",
  "@/lib/jobs/tournament-reminders",
  "@/lib/jobs/profile-erasure-cron",
  "@/lib/broadcast/poller",
  "@/lib/ingest/ingest-cron-config",
]) {
  vi.doMock(mod, () => {
    hosted.loaded.push(mod);
    return {};
  });
}

let tmp: string;
let onSpy: ReturnType<typeof vi.spyOn>;
let logs: string[];

beforeEach(() => {
  vi.resetModules();
  order.length = 0;
  hosted.loaded.length = 0;
  tmp = mkdtempSync(path.join(os.tmpdir(), "op-offline-start-"));
  vi.stubEnv("OPENPAIRING_PROFILE", "offline");
  vi.stubEnv("OPENPAIRING_DATA_DIR", path.join(tmp, "data"));
  vi.stubEnv("AUTH_SECRET", "");
  vi.stubEnv("NEXTAUTH_SECRET", "");
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  delete process.env.AUTH_TRUST_HOST;
  onSpy = vi.spyOn(process, "on").mockImplementation(() => process);
  logs = [];
  vi.spyOn(console, "info").mockImplementation((...a: unknown[]) => void logs.push(a.join(" ")));
  vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => void logs.push(a.join(" ")));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete process.env.AUTH_TRUST_HOST;
  rmSync(tmp, { recursive: true, force: true });
});

describe("startOfflineProfile", () => {
  it("lays out the data directory, makes the secret, then connects, bootstraps, prints the link, starts the sweeper", async () => {
    const { startOfflineProfile } = await import("../startup");
    await startOfflineProfile();
    const root = path.join(tmp, "data");
    for (const d of ["db", "images", "backups", "logs"]) expect(statSync(path.join(root, d)).isDirectory(), d).toBe(true);
    expect(readFileSync(path.join(root, "auth-secret"), "utf8").trim()).toBe(process.env.AUTH_SECRET);
    expect(process.env.AUTH_TRUST_HOST).toBe("true");
    expect(order).toEqual(["connect", "bootstrap", "link", "reap", "sweeper"]);
    expect(logs.join("\n")).toContain("http://localhost:3100/api/auth/email-link/verify?token=t");
    expect(onSpy).toHaveBeenCalledWith("unhandledRejection", expect.any(Function));
    expect(onSpy).toHaveBeenCalledWith("uncaughtException", expect.any(Function));
    expect(hosted.loaded).toEqual([]);
  });

  it("restricts the owner's admin.yml to its owner", async () => {
    const { startOfflineProfile } = await import("../startup");
    const yml = path.join(tmp, "data", "admin.yml");
    const { bootstrapAdmin } = await import("@/lib/bootstrap-admin");
    vi.mocked(bootstrapAdmin).mockImplementationOnce(async () => {
      writeFileSync(yml, "email: a\npassword: b\n", { mode: 0o644 });
    });
    await startOfflineProfile();
    expect(existsSync(yml)).toBe(true);
    if (process.platform !== "win32") expect(statSync(yml).mode & 0o777).toBe(0o600);
  });

  it("points at the password file when no link could be made", async () => {
    link.value = null;
    try {
      const { startOfflineProfile } = await import("../startup");
      await startOfflineProfile();
      expect(logs.join("\n")).toMatch(/No sign-in link could be created; use the password in .*admin\.yml/);
    } finally {
      link.value = { email: "a", url: "u" };
    }
  });

  it("under the launcher: hands the link over and answers the launcher's requests for new links (finding 25)", async () => {
    vi.stubEnv("OPENPAIRING_LAUNCHER", "1");
    const hadSend = "send" in process;
    const send = process.send;
    process.send = (() => true) as typeof process.send;
    try {
      const { startOfflineProfile } = await import("../startup");
      await startOfflineProfile();
      const root = path.join(tmp, "data");
      expect(readFileSync(path.join(root, "sign-in-link"), "utf8").trim()).toBe(String((link.value as { url: string }).url));
      const handler = onSpy.mock.calls.find(([event]: unknown[]) => event === "message")?.[1] as ((m: unknown) => void) | undefined;
      expect(handler).toBeTypeOf("function");
      handler!({ type: "sign-in-link", id: "0123456789abcdef0123456789abcdef" });
      const answer = path.join(root, "sign-in-link.0123456789abcdef0123456789abcdef");
      for (let i = 0; i < 50 && !existsSync(answer); i += 1) await new Promise((r) => setTimeout(r, 10));
      expect(readFileSync(answer, "utf8").trim()).toBe(String((link.value as { url: string }).url));
      const { issueOwnerSignInLink } = await import("../sign-in-link");
      expect(vi.mocked(issueOwnerSignInLink)).toHaveBeenLastCalledWith({ keepRecentMs: 60_000 });
    } finally {
      if (hadSend) process.send = send;
      else delete (process as { send?: unknown }).send;
    }
  });

  it("does not ask for DATABASE_URL", async () => {
    const { startOfflineProfile } = await import("../startup");
    await expect(startOfflineProfile()).resolves.toBeUndefined();
  });
});

describe("src/instrumentation.ts in the offline profile", () => {
  it("runs the offline start-up and none of the hosted one", async () => {
    const start = vi.fn(async () => undefined);
    vi.doMock("../startup", () => ({ startOfflineProfile: start }));
    const hostedEntry = vi.fn();
    vi.doMock("@/lib/env-validation", () => (hostedEntry("env-validation"), { validateEnv: () => [] }));
    const { register } = await import("@/instrumentation");
    await register();
    expect(start).toHaveBeenCalledTimes(1);
    expect(hostedEntry).not.toHaveBeenCalled();
    expect(hosted.loaded).toEqual([]);
    vi.doUnmock("../startup");
    vi.doUnmock("@/lib/env-validation");
  });
});
