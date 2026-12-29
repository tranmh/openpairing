import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";

const mockFindUnique = vi.fn();
const mockCreate = vi.fn();
const mockUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      create: (...args: unknown[]) => mockCreate(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn().mockResolvedValue("hashed-password"),
    compare: vi.fn().mockResolvedValue(false),
  },
}));

describe("bootstrapAdmin", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.clearAllMocks();
    mockFindUnique.mockResolvedValue(null);
    mockCreate.mockResolvedValue({});
    mockUpdate.mockResolvedValue({});
    // Default: pretend admin.yml does NOT exist on disk so existing tests
    // exercise the random-password / write-yml branch.
    vi.spyOn(fs, "existsSync").mockReturnValue(false);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it("creates admin when row is missing, marked as SUPER_ADMIN + isSystemAdmin", async () => {
    vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    mockFindUnique.mockResolvedValue(null);

    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockCreate).toHaveBeenCalledOnce();
    const createArg = mockCreate.mock.calls[0][0];
    // The bootstrap row is the only one that may carry SUPER_ADMIN at
    // create-time. Every other code path that produces SUPER_ADMIN must
    // first authenticate as one.
    expect(createArg.data.role).toBe("SUPER_ADMIN");
    expect(createArg.data.name).toBe("Admin");
    expect(createArg.data.email).toBe("admin@openpairing2.local");
    expect(createArg.data.passwordHash).toBe("hashed-password");
    expect(createArg.data.isSystemAdmin).toBe(true);
    // The bootstrap password lives in admin.yml (or was auto-generated and
    // written there) — the admin MUST be forced onto a self-chosen credential
    // before using the account. A silent `false` here would leave the
    // file-stored password as the permanent super-admin credential.
    expect(createArg.data.mustChangePassword).toBe(true);

    consoleSpy.mockRestore();
  });

  it("re-syncs the password when the stored hash is garbage (bcrypt.compare throws)", async () => {
    process.env.ADMIN_EMAIL = "admin@openpairing2.local";
    vi.spyOn(fs, "existsSync").mockReturnValue(true);
    vi.spyOn(fs, "readFileSync").mockReturnValue(
      "email: admin@openpairing2.local\npassword: HealMe123\n",
    );
    vi.spyOn(console, "log").mockImplementation(() => {});
    mockFindUnique.mockResolvedValue({
      email: "admin@openpairing2.local",
      role: "SUPER_ADMIN",
      isSystemAdmin: true,
      passwordHash: "not-a-bcrypt-hash",
    });
    const bcryptMod = await import("bcryptjs");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (bcryptMod.default.compare as any).mockRejectedValueOnce(
      new Error("Invalid hash"),
    );

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    // A corrupted hash must be treated as "needs sync", not crash bootstrap.
    expect(mockUpdate).toHaveBeenCalledOnce();
    expect(mockUpdate.mock.calls[0][0].data.passwordHash).toBe("hashed-password");
  });

  it("self-heals an existing row that lost isSystemAdmin", async () => {
    process.env.ADMIN_EMAIL = "admin@openpairing2.local";
    mockFindUnique.mockResolvedValue({
      email: "admin@openpairing2.local",
      role: "SUPER_ADMIN",
      isSystemAdmin: false,
    });

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { email: "admin@openpairing2.local" },
      data: { isSystemAdmin: true, role: "SUPER_ADMIN" },
    });
  });

  it("self-heals an existing row that was demoted to a non-admin role", async () => {
    mockFindUnique.mockResolvedValue({
      email: "admin@openpairing2.local",
      role: "ARBITER",
      isSystemAdmin: true,
    });

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledOnce();
    expect(mockUpdate.mock.calls[0][0].data).toEqual({
      isSystemAdmin: true,
      role: "SUPER_ADMIN",
    });
  });

  it("self-heals a legacy ADMIN row to SUPER_ADMIN", async () => {
    // Regression: rows seeded before the SUPER_ADMIN role existed will
    // carry isSystemAdmin=true but role='ADMIN'. The data migration sweeps
    // those, but the heal path must catch the case where someone manually
    // toggled the role back.
    mockFindUnique.mockResolvedValue({
      email: "admin@openpairing2.local",
      role: "ADMIN",
      isSystemAdmin: true,
    });

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledOnce();
    expect(mockUpdate.mock.calls[0][0].data).toEqual({
      isSystemAdmin: true,
      role: "SUPER_ADMIN",
    });
  });

  it("is a no-op when the existing row is already healthy (SUPER_ADMIN)", async () => {
    mockFindUnique.mockResolvedValue({
      email: "admin@openpairing2.local",
      role: "SUPER_ADMIN",
      isSystemAdmin: true,
    });

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("recreates the admin even when other users exist (self-healing after re-seed)", async () => {
    // Regression: previous behaviour gated on userCount === 0 and silently
    // skipped recreation when other users existed (e.g. after `npm run seed`
    // populated the DB but the bootstrap admin row was missing).
    vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    mockFindUnique.mockResolvedValue(null);

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockCreate).toHaveBeenCalledOnce();
  });

  it("uses ADMIN_EMAIL env var when set", async () => {
    process.env.ADMIN_EMAIL = "custom-admin@example.com";
    vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { email: "custom-admin@example.com" },
    });
    const createArg = mockCreate.mock.calls[0][0];
    expect(createArg.data.email).toBe("custom-admin@example.com");
  });

  it("writes admin.yml to cwd on success", async () => {
    const writeSpy = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(writeSpy).toHaveBeenCalledOnce();
    const [filePath, content] = writeSpy.mock.calls[0];
    expect(filePath).toBe(path.join(process.cwd(), "admin.yml"));
    expect(content).toContain("email: admin@openpairing2.local");
    expect(content).toContain("password: ");

    writeSpy.mockRestore();
  });

  it("does NOT log the cleartext password when admin.yml write fails", async () => {
    // Security: a cleartext admin password printed to stdout/container logs
    // is recoverable by anyone with log-read access. The bootstrap routine
    // must instruct the operator to set ADMIN_PASSWORD via env or fix the
    // file permission — never echo the secret.
    vi.spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw new Error("Permission denied");
    });
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleErrSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    expect(mockCreate).toHaveBeenCalledOnce();
    const passwordSent = (mockCreate.mock.calls[0]?.[0] as { data: { passwordHash: string } }).data.passwordHash;
    expect(passwordSent).toBeTruthy();

    const loggedText = [
      ...consoleSpy.mock.calls.map((c) => c.join(" ")),
      ...consoleErrSpy.mock.calls.map((c) => c.join(" ")),
    ].join(" ");
    // Operator-facing guidance is allowed.
    expect(loggedText).toMatch(/admin\.yml|ADMIN_PASSWORD/i);
    // The actual cleartext password must NOT appear anywhere in console output.
    // Since bootstrap-admin generates a random password each run, we look for
    // any suspicious leakage of the literal token "Password:" followed by
    // something that looks like a base64url string.
    expect(loggedText).not.toMatch(/Password:\s+\S+/);

    consoleSpy.mockRestore();
    consoleErrSpy.mockRestore();
  });

  it("generates a password of reasonable length", async () => {
    const writeSpy = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    await bootstrapAdmin();

    const content = writeSpy.mock.calls[0][1] as string;
    const match = content.match(/password: (.+)/);
    expect(match).not.toBeNull();
    // 12 bytes base64url = 16 chars
    expect(match![1].length).toBeGreaterThanOrEqual(16);

    writeSpy.mockRestore();
  });

  it("accepts an injected client (used by prisma seed)", async () => {
    const customFindUnique = vi.fn().mockResolvedValue(null);
    const customCreate = vi.fn().mockResolvedValue({});
    const injected = {
      user: {
        findUnique: customFindUnique,
        create: customCreate,
        update: vi.fn(),
      },
    };
    vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});

    vi.resetModules();
    const { bootstrapAdmin } = await import("../bootstrap-admin");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await bootstrapAdmin(injected as any);

    expect(customFindUnique).toHaveBeenCalledOnce();
    expect(customCreate).toHaveBeenCalledOnce();
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  describe("with admin.yml present", () => {
    function mockYml(content: string) {
      vi.spyOn(fs, "existsSync").mockReturnValue(true);
      vi.spyOn(fs, "readFileSync").mockReturnValue(content);
    }

    it("creates the admin from admin.yml when the row is missing — uses email + hashed password from the file", async () => {
      mockYml("email: from-yml@example.com\npassword: SuperSecret123\n");
      const writeSpy = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
      vi.spyOn(console, "log").mockImplementation(() => {});
      mockFindUnique.mockResolvedValue(null);

      vi.resetModules();
      const { bootstrapAdmin } = await import("../bootstrap-admin");
      await bootstrapAdmin();

      expect(mockFindUnique).toHaveBeenCalledWith({
        where: { email: "from-yml@example.com" },
      });
      expect(mockCreate).toHaveBeenCalledOnce();
      const createArg = mockCreate.mock.calls[0][0];
      expect(createArg.data.email).toBe("from-yml@example.com");
      expect(createArg.data.passwordHash).toBe("hashed-password");
      expect(createArg.data.isSystemAdmin).toBe(true);
      // Must NOT overwrite the user's admin.yml when reading from it.
      expect(writeSpy).not.toHaveBeenCalled();

      const bcryptMod = await import("bcryptjs");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((bcryptMod.default.hash as any)).toHaveBeenCalledWith(
        "SuperSecret123",
        12,
      );
    });

    it("re-syncs the password into the DB when admin.yml differs from the stored hash", async () => {
      mockYml("email: admin@openpairing2.local\npassword: NewPassword456\n");
      vi.spyOn(console, "log").mockImplementation(() => {});
      mockFindUnique.mockResolvedValue({
        email: "admin@openpairing2.local",
        role: "SUPER_ADMIN",
        isSystemAdmin: true,
        passwordHash: "old-hash",
      });
      const bcryptMod = await import("bcryptjs");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (bcryptMod.default.compare as any).mockResolvedValueOnce(false);

      vi.resetModules();
      const { bootstrapAdmin } = await import("../bootstrap-admin");
      await bootstrapAdmin();

      expect(mockUpdate).toHaveBeenCalledOnce();
      const updateArg = mockUpdate.mock.calls[0][0];
      expect(updateArg.where).toEqual({ email: "admin@openpairing2.local" });
      expect(updateArg.data.passwordHash).toBe("hashed-password");
      expect(updateArg.data.role).toBe("SUPER_ADMIN");
      expect(updateArg.data.isSystemAdmin).toBe(true);
    });

    it("syncs the password when the stored hash is null (passwordless admin row)", async () => {
      mockYml("email: admin@openpairing2.local\npassword: SyncMe789\n");
      vi.spyOn(console, "log").mockImplementation(() => {});
      mockFindUnique.mockResolvedValue({
        email: "admin@openpairing2.local",
        role: "SUPER_ADMIN",
        isSystemAdmin: true,
        passwordHash: null,
      });
      const bcryptMod = await import("bcryptjs");
      const compareSpy = bcryptMod.default.compare as unknown as ReturnType<
        typeof vi.fn
      >;

      vi.resetModules();
      const { bootstrapAdmin } = await import("../bootstrap-admin");
      await bootstrapAdmin();

      expect(compareSpy).not.toHaveBeenCalled();
      expect(mockUpdate).toHaveBeenCalledOnce();
      const updateArg = mockUpdate.mock.calls[0][0];
      expect(updateArg.data.passwordHash).toBe("hashed-password");
    });

    it("is a no-op when the stored hash already matches admin.yml's password", async () => {
      mockYml("email: admin@openpairing2.local\npassword: AlreadyMatches\n");
      vi.spyOn(console, "log").mockImplementation(() => {});
      mockFindUnique.mockResolvedValue({
        email: "admin@openpairing2.local",
        role: "SUPER_ADMIN",
        isSystemAdmin: true,
        passwordHash: "matching-hash",
      });
      const bcryptMod = await import("bcryptjs");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (bcryptMod.default.compare as any).mockResolvedValueOnce(true);

      vi.resetModules();
      const { bootstrapAdmin } = await import("../bootstrap-admin");
      await bootstrapAdmin();

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(mockCreate).not.toHaveBeenCalled();
    });

    it("falls back to the env / default email when admin.yml is malformed", async () => {
      mockYml("not: a valid admin entry\n");
      const writeSpy = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {});
      vi.spyOn(console, "log").mockImplementation(() => {});
      mockFindUnique.mockResolvedValue(null);

      vi.resetModules();
      const { bootstrapAdmin } = await import("../bootstrap-admin");
      await bootstrapAdmin();

      const createArg = mockCreate.mock.calls[0][0];
      expect(createArg.data.email).toBe("admin@openpairing2.local");
      // Random password path → admin.yml gets written.
      expect(writeSpy).toHaveBeenCalledOnce();
    });

    it("supports the nested `admin: { email, password }` shape", async () => {
      mockYml("admin:\n  email: nested@example.com\n  password: NestedPass789\n");
      vi.spyOn(console, "log").mockImplementation(() => {});
      mockFindUnique.mockResolvedValue(null);

      vi.resetModules();
      const { bootstrapAdmin } = await import("../bootstrap-admin");
      await bootstrapAdmin();

      const createArg = mockCreate.mock.calls[0][0];
      expect(createArg.data.email).toBe("nested@example.com");
    });
  });
});
