/**
 * The "off in the profile" seams in hosted files, each driven through the
 * hosted function itself: with the profile the feature is off; without it the
 * function behaves as before (the hosted suites of those files pin the rest).
 */
import path from "node:path";

const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail: vi.fn(async () => ({ response: "250 ok" })) })));
vi.mock("nodemailer", () => ({ default: { createTransport } }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const VAPID = {
  VAPID_PUBLIC_KEY: "pub",
  VAPID_PRIVATE_KEY: "priv",
  VAPID_SUBJECT: "mailto:a@b.c",
};

describe("web push (src/lib/push/config.ts)", () => {
  it("is not configured in the profile, even with all three VAPID variables", async () => {
    const { getPushConfig, pushEnabled } = await import("@/lib/push/config");
    expect(getPushConfig({ ...VAPID, OPENPAIRING_PROFILE: "offline" })).toBeNull();
    expect(pushEnabled({ ...VAPID, OPENPAIRING_PROFILE: "offline" })).toBe(false);
    expect(getPushConfig(VAPID)).toEqual({ publicKey: "pub", privateKey: "priv", subject: "mailto:a@b.c" });
  });
});

describe("mail (src/lib/email.ts)", () => {
  it("opens no SMTP transport in the profile, even with SMTP_HOST; not sent, nothing logged (finding 11)", async () => {
    vi.stubEnv("SMTP_HOST", "smtp.example.org");
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { sendEmail } = await import("@/lib/email");
    await expect(sendEmail({ to: "a@b.c", subject: "Hi", html: "<p>x</p>" })).resolves.toEqual({ ok: false });
    expect(createTransport).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("uses the transport without the profile", async () => {
    vi.stubEnv("SMTP_HOST", "smtp.example.org");
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { sendEmail } = await import("@/lib/email");
    await sendEmail({ to: "a@b.c", subject: "Hi", html: "<p>x</p>" });
    expect(createTransport).toHaveBeenCalledTimes(1);
  });
});

describe("object storage (src/lib/storage/index.ts)", () => {
  it("is never S3 in the profile: the filesystem mode in <data dir>/images", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_BUCKET", "b");
    vi.stubEnv("S3_ACCESS_KEY", "k");
    vi.stubEnv("S3_SECRET_KEY", "s");
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("OPENPAIRING_DATA_DIR", "/tmp/op-data");
    const { createStorageProvider } = await import("@/lib/storage");
    const { FilesystemStorageProvider } = await import("@/lib/storage/fs-provider");
    const provider = createStorageProvider();
    expect(provider).toBeInstanceOf(FilesystemStorageProvider);
    expect((provider as unknown as { root: string }).root).toBe(path.resolve("/tmp/op-data/images"));
  });

  it("still picks S3 without the profile", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_BUCKET", "b");
    vi.stubEnv("S3_ACCESS_KEY", "k");
    vi.stubEnv("S3_SECRET_KEY", "s");
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    const { createStorageProvider } = await import("@/lib/storage");
    const { S3StorageProvider } = await import("@/lib/storage/s3-provider");
    expect(createStorageProvider()).toBeInstanceOf(S3StorageProvider);
  });
});

describe("server base URL (src/lib/url/server-base-url.ts)", () => {
  it("is this machine in the profile, also in a production build", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("PORT", "3100");
    const { getServerBaseUrl } = await import("@/lib/url/server-base-url");
    expect(getServerBaseUrl()).toBe("http://localhost:3100");
  });

  it("stays the hard-coded public URL in a hosted production build", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:9999");
    const { getServerBaseUrl, PRODUCTION_BASE_URL } = await import("@/lib/url/server-base-url");
    expect(getServerBaseUrl()).toBe(PRODUCTION_BASE_URL);
  });
});

describe("environment validation (src/lib/env-validation.ts)", () => {
  it("needs no DATABASE_URL in the profile, still AUTH_SECRET", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("AUTH_SECRET", "s".repeat(40));
    const { validateEnv } = await import("@/lib/env-validation");
    expect(validateEnv()).toEqual([]);
    vi.stubEnv("AUTH_SECRET", "");
    expect(validateEnv()).toEqual(["AUTH_SECRET"]);
  });

  it("still needs DATABASE_URL without the profile", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("AUTH_SECRET", "x");
    const { validateEnv } = await import("@/lib/env-validation");
    expect(validateEnv()).toEqual(["DATABASE_URL"]);
  });
});
