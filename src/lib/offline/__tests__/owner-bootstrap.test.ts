/**
 * The local owner through the hosted bootstrap (src/lib/bootstrap-admin.ts):
 * in the profile an ADMIN (never SUPER_ADMIN), admin.yml in the data
 * directory; without it the hosted behaviour (pinned by
 * src/lib/__tests__/bootstrap-admin.test.ts).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const user = vi.hoisted(() => ({ findUnique: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user } }));
vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn().mockResolvedValue("hashed"), compare: vi.fn().mockResolvedValue(true) },
}));

let tmp: string;
beforeEach(() => {
  vi.clearAllMocks();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "op-owner-"));
  vi.stubEnv("OPENPAIRING_PROFILE", "offline");
  vi.stubEnv("OPENPAIRING_DATA_DIR", tmp);
  vi.stubEnv("ADMIN_EMAIL", undefined);
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("local owner bootstrap", () => {
  it("creates an ADMIN system account and writes admin.yml into the data directory, not the working directory", async () => {
    user.findUnique.mockResolvedValue(null);
    const write = vi.spyOn(fs, "writeFileSync");
    const { bootstrapAdmin, readAdminYml } = await import("@/lib/bootstrap-admin");
    await bootstrapAdmin();
    expect(user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ role: "ADMIN", isSystemAdmin: true, email: "admin@openpairing2.local" }),
    });
    expect(fs.existsSync(path.join(tmp, "admin.yml"))).toBe(true);
    expect(write.mock.calls.map((c) => c[0])).toEqual([path.join(tmp, "admin.yml")]);
    // The self-heal in src/lib/auth.ts reads the same file.
    expect(readAdminYml()?.email).toBe("admin@openpairing2.local");
  });

  it("heals the owner row to ADMIN (never SUPER_ADMIN) and keeps isSystemAdmin", async () => {
    fs.writeFileSync(path.join(tmp, "admin.yml"), "email: owner@club.de\npassword: pw\n");
    user.findUnique.mockResolvedValue({ email: "owner@club.de", passwordHash: "h", isSystemAdmin: true, role: "SUPER_ADMIN" });
    const { bootstrapAdmin } = await import("@/lib/bootstrap-admin");
    await bootstrapAdmin();
    expect(user.update).toHaveBeenCalledWith({
      where: { email: "owner@club.de" },
      data: { isSystemAdmin: true, role: "ADMIN" },
    });
  });

  it("leaves an owner row that is already ADMIN alone", async () => {
    fs.writeFileSync(path.join(tmp, "admin.yml"), "email: owner@club.de\npassword: pw\n");
    user.findUnique.mockResolvedValue({ email: "owner@club.de", passwordHash: "h", isSystemAdmin: true, role: "ADMIN" });
    const { bootstrapAdmin } = await import("@/lib/bootstrap-admin");
    await bootstrapAdmin();
    expect(user.update).not.toHaveBeenCalled();
    expect(user.create).not.toHaveBeenCalled();
  });
});
