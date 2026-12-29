import { describe, it, expect, vi } from "vitest";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { intlKeyOnly } from "../intl";
import { auditMock } from "../audit";
import { backupMock } from "../backup";
import { notifyAdminMock } from "../notify-admin";

// The documented form: a dynamic import inside the hoisted factory.
vi.mock("next-intl/server", async () => (await import("@/test/mocks/intl")).intlKeyOnly());
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/backup", async () => (await import("@/test/mocks/backup")).backupMock("backup-1"));
vi.mock("@/lib/notify/notify-admin", async () =>
  (await import("@/test/mocks/notify-admin")).notifyAdminMock(),
);

describe("factories used through vi.mock", () => {
  it("intlKeyOnly replaces the global namespace.key translator with a bare-key one", async () => {
    const t = await getTranslations("tournamentApi");
    expect(t("notFound")).toBe("notFound");
    expect(vi.mocked(getTranslations)).toHaveBeenCalledWith("tournamentApi");
  });

  it("auditMock records logAudit calls and returns the default actor", async () => {
    const actor = userActor({ user: { id: "someone" } });
    expect(actor).toEqual({ kind: "USER", id: "u1" });
    await expect(logAudit({ type: "X" } as never)).resolves.toBeUndefined();
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith({ type: "X" });
  });

  it("backupMock resolves createAutoBackup to the given id", async () => {
    await expect(createAutoBackup("t1", "ROUND_DELETE")).resolves.toBe("backup-1");
    expect(vi.mocked(createAutoBackup)).toHaveBeenCalledWith("t1", "ROUND_DELETE");
  });

  it("notifyAdminMock resolves without side effects", async () => {
    await expect(notifyAdmin({ category: "X" } as never)).resolves.toBeUndefined();
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledTimes(1);
  });
});

describe("factories called directly", () => {
  it("intlKeyOnly defines getTranslations only, ignoring namespace and params", async () => {
    const mod = intlKeyOnly();
    expect(Object.keys(mod)).toEqual(["getTranslations"]);
    const t = await mod.getTranslations();
    expect(t("a.b")).toBe("a.b");
    expect(vi.isMockFunction(mod.getTranslations)).toBe(true);
  });

  it("each call builds fresh mock functions", () => {
    expect(intlKeyOnly().getTranslations).not.toBe(intlKeyOnly().getTranslations);
    expect(auditMock().logAudit).not.toBe(auditMock().logAudit);
    expect(backupMock().createAutoBackup).not.toBe(backupMock().createAutoBackup);
    expect(notifyAdminMock().notifyAdmin).not.toBe(notifyAdminMock().notifyAdmin);
  });

  it("auditMock takes the actor userActor returns", () => {
    const mod = auditMock({ actor: { kind: "USER", userId: "u9" } });
    expect(Object.keys(mod).sort()).toEqual(["logAudit", "userActor"]);
    expect(mod.userActor("u9")).toEqual({ kind: "USER", userId: "u9" });
  });

  it("backupMock resolves to undefined by default and to null when asked", async () => {
    await expect(backupMock().createAutoBackup("t1", "x")).resolves.toBeUndefined();
    await expect(backupMock(null).createAutoBackup("t1", "x")).resolves.toBeNull();
  });

  it("notifyAdminMock defines notifyAdmin only", async () => {
    const mod = notifyAdminMock();
    expect(Object.keys(mod)).toEqual(["notifyAdmin"]);
    await expect(mod.notifyAdmin({})).resolves.toBeUndefined();
  });
});
