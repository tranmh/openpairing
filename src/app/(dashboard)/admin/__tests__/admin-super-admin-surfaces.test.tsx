import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

/**
 * The SUPER_ADMIN-only admin surfaces (docs/plans/role-separation.md).
 *
 * The admin layout admits the whole admin tier, so /admin/system (env-var
 * presence, raw DB errors, migration names) and /admin/audit (who
 * impersonated whom, every role change) gate themselves, before any DB query.
 * The System / Audit tabs and the backup-purge trigger (a requireSuperAdmin()
 * route) are hidden from a plain ADMIN.
 *
 * Every role here is DB-authoritative: the session (JWT) claim below always
 * says the opposite of the DB row, and the real getCurrentUserRole() must
 * follow the DB.
 */

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  $queryRaw: vi.fn(),
  jobRun: { findFirst: vi.fn(), findMany: vi.fn() },
  adminAuditEvent: { count: vi.fn(), findMany: vi.fn() },
  appSetting: { findUnique: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  usePathname: () => "/admin/jobs",
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import AdminSystemPage from "../system/page";
import AdminAuditPage from "../audit/page";
import AdminLayout from "../layout";
import AdminUsersPage from "../users/page";
import AdminJobsPage from "../jobs/page";
import { AdminTabs } from "@/components/admin/admin-tabs";
import { TriggerButtons } from "@/components/admin/trigger-buttons";
import { resetAppSettingsCache } from "@/lib/app-settings";

const STALE_JWT: Record<string, string> = { SUPER_ADMIN: "ADMIN", ADMIN: "SUPER_ADMIN" };

/** Signs in a user whose DB role is `dbRole`; the JWT claim disagrees. */
function signIn(dbRole: string | null) {
  authMock.mockResolvedValue({
    user: { id: "u1", role: dbRole ? STALE_JWT[dbRole] ?? "SUPER_ADMIN" : "SUPER_ADMIN" },
  });
  db.user.findUnique.mockResolvedValue(dbRole ? { role: dbRole } : null);
}

/** Every DB call other than the role lookup. */
function dataQueries() {
  return [
    db.$queryRaw,
    db.jobRun.findFirst,
    db.jobRun.findMany,
    db.adminAuditEvent.count,
    db.adminAuditEvent.findMany,
    db.user.findMany,
  ].reduce((n, fn) => n + fn.mock.calls.length, 0);
}

const hrefs = (html: string) =>
  [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

beforeEach(() => {
  vi.clearAllMocks();
  resetAppSettingsCache();
  // The runtime setting is read from the (mocked) database here.
  vi.stubEnv("APP_SETTINGS_DATABASE_READS", "on");
  delete process.env.ADMIN_NOTIFICATION_ENABLED;
  db.appSetting.findUnique.mockResolvedValue(null);
  db.$queryRaw.mockResolvedValue([]);
  db.jobRun.findFirst.mockResolvedValue(null);
  db.jobRun.findMany.mockResolvedValue([]);
  db.adminAuditEvent.count.mockResolvedValue(0);
  db.adminAuditEvent.findMany.mockResolvedValue([]);
  db.user.findMany.mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

describe("/admin/system — SUPER_ADMIN gate", () => {
  it.each(["ADMIN", "ARBITER", "PLAYER", null])(
    "DB role %s is redirected to /admin/jobs before any DB query",
    async (role) => {
      signIn(role);
      await expect(AdminSystemPage()).rejects.toThrow("REDIRECT:/admin/jobs");
      expect(dataQueries()).toBe(0);
    },
  );

  it("a SUPER_ADMIN (DB role; the JWT still says ADMIN) sees the diagnostics", async () => {
    signIn("SUPER_ADMIN");
    const html = renderToStaticMarkup(await AdminSystemPage());
    expect(html).toContain("admin.sectionDatabase");
    expect(html).toContain("admin.sectionEnvVars");
    expect(db.$queryRaw).toHaveBeenCalled();
  });
});

describe("/admin/system — runtime settings card", () => {
  it("a SUPER_ADMIN sees the admin-alerts toggle with the value in effect", async () => {
    signIn("SUPER_ADMIN");
    db.appSetting.findUnique.mockResolvedValue({ value: "false" });
    const html = renderToStaticMarkup(await AdminSystemPage());
    expect(html).toContain("admin.settings.title");
    expect(html).toContain("admin.settings.adminAlertsOff");
    expect(html).toContain("admin.settings.sourceDatabase");
  });
});

describe("admin layout — the admin-alerts-off banner", () => {
  const layoutHtml = async () =>
    renderToStaticMarkup(await AdminLayout({ children: <p>child</p> }));

  it("shown on every admin page while admin alerts are off", async () => {
    signIn("ADMIN");
    db.appSetting.findUnique.mockResolvedValue({ value: "false" });
    expect(await layoutHtml()).toContain("admin.settings.alertsOffBanner");
  });

  it("off through the environment alone shows it too", async () => {
    signIn("SUPER_ADMIN");
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    expect(await layoutHtml()).toContain("admin.settings.alertsOffBanner");
  });

  it("not shown while admin alerts are on", async () => {
    signIn("SUPER_ADMIN");
    db.appSetting.findUnique.mockResolvedValue({ value: "true" });
    expect(await layoutHtml()).not.toContain("admin.settings.alertsOffBanner");
  });
});

describe("/admin/audit — SUPER_ADMIN gate and pagination", () => {
  const page = (p?: string) => AdminAuditPage({ searchParams: Promise.resolve({ page: p }) });

  it.each(["ADMIN", "ARBITER", "PLAYER", null])(
    "DB role %s is redirected to /admin/jobs before any DB query",
    async (role) => {
      signIn(role);
      await expect(page()).rejects.toThrow("REDIRECT:/admin/jobs");
      expect(dataQueries()).toBe(0);
    },
  );

  it("a SUPER_ADMIN (DB role; the JWT still says ADMIN) sees the trail", async () => {
    signIn("SUPER_ADMIN");
    const html = renderToStaticMarkup(await page());
    expect(html).toContain("admin.auditEmpty");
    expect(db.adminAuditEvent.count).toHaveBeenCalled();
  });

  it("paginates instead of capping: page 2 skips the first page and links both ways", async () => {
    signIn("SUPER_ADMIN");
    db.adminAuditEvent.count.mockResolvedValue(120);
    const html = renderToStaticMarkup(await page("2"));
    expect(db.adminAuditEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 50, take: 50 }),
    );
    expect(hrefs(html)).toEqual(expect.arrayContaining(["/admin/audit?page=1", "/admin/audit?page=3"]));
  });
});

describe("AdminTabs — System and Audit tabs only for SUPER_ADMIN", () => {
  it("a plain ADMIN gets Jobs, Clubs, Users", () => {
    expect(hrefs(renderToStaticMarkup(<AdminTabs isSuperAdmin={false} />))).toEqual([
      "/admin/jobs",
      "/admin/clubs",
      "/admin/users",
    ]);
  });

  it("a SUPER_ADMIN also gets System and Audit", () => {
    expect(hrefs(renderToStaticMarkup(<AdminTabs isSuperAdmin />))).toEqual([
      "/admin/jobs",
      "/admin/clubs",
      "/admin/system",
      "/admin/users",
      "/admin/audit",
    ]);
  });
});

describe("/admin layout — passes the DB role's super-admin flag to the tabs", () => {
  const tabsOf = async () =>
    hrefs(renderToStaticMarkup(await AdminLayout({ children: <p>child</p> })));

  it("SUPER_ADMIN (the JWT still says ADMIN): System and Audit tabs", async () => {
    signIn("SUPER_ADMIN");
    expect(await tabsOf()).toEqual(expect.arrayContaining(["/admin/system", "/admin/audit"]));
  });

  it("ADMIN (the JWT still says SUPER_ADMIN): no System or Audit tab", async () => {
    signIn("ADMIN");
    const tabs = await tabsOf();
    expect(tabs).toContain("/admin/jobs");
    expect(tabs).not.toContain("/admin/system");
    expect(tabs).not.toContain("/admin/audit");
  });
});

describe("/admin/users — current-user role is DB-authoritative", () => {
  it.each(["SUPER_ADMIN", "ADMIN"])(
    "hands the DB role %s to UserTable, not the JWT claim",
    async (role) => {
      signIn(role);
      const el = (await AdminUsersPage()) as ReactElement<{ currentUserRole: string }>;
      expect(el.props.currentUserRole).toBe(role);
    },
  );
});

describe("TriggerButtons — backup-purge trigger only behind showBackupPurge", () => {
  it("hidden without the flag, shown with it", () => {
    expect(renderToStaticMarkup(<TriggerButtons showBackupPurge={false} />)).not.toContain(
      "admin.triggerBackupPurge",
    );
    const shown = renderToStaticMarkup(<TriggerButtons showBackupPurge />);
    expect(shown).toContain("admin.triggerBackupPurge");
    expect(shown).toContain("admin.triggerDbBackup");
  });
});

describe("/admin/jobs — the backup-purge trigger follows the DB role", () => {
  it("SUPER_ADMIN (the JWT still says ADMIN) gets the trigger", async () => {
    signIn("SUPER_ADMIN");
    expect(renderToStaticMarkup(await AdminJobsPage())).toContain("admin.triggerBackupPurge");
  });

  it("ADMIN (the JWT still says SUPER_ADMIN) does not", async () => {
    signIn("ADMIN");
    const html = renderToStaticMarkup(await AdminJobsPage());
    expect(html).toContain("admin.triggerDbBackup");
    expect(html).not.toContain("admin.triggerBackupPurge");
  });
});
