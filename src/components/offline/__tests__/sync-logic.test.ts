import type { LocalSyncEntry } from "@/lib/offline/binary-sync";
import type { LocalSyncStatus } from "@/lib/offline/sync";
import { CONFIRMED_ACTIONS, downloadPercent, formatMegabytes, orderedActions, ratingListsNeedArbiter, remoteRowAction, syncStatusTone, visibleEntries } from "../sync-logic";
import { OFFLINE_NAV_LINK, withOfflineNavLink } from "../offline-nav";
import { getDashboardLinks } from "@/components/nav/nav-links";

afterEach(() => vi.unstubAllEnvs());

const entry = (p: Partial<LocalSyncEntry>): LocalSyncEntry => ({
  kind: "tournament",
  id: "t",
  name: "T",
  status: "local-only",
  actions: [],
  demo: false,
  eventId: null,
  remoteBaseUrl: null,
  remoteRevision: null,
  lastPushAt: null,
  lastError: null,
  released: null,
  pendingRegistrations: 0,
  ...p,
});

describe("sync-logic", () => {
  it("every state has a dot colour; problems red, pending amber", () => {
    const all: LocalSyncStatus[] = ["local-only", "checked-out-clean", "checked-out-dirty", "pushing", "conflict", "released-by-server", "checked-in"];
    for (const s of all) expect(syncStatusTone(s).dot).toMatch(/^bg-/);
    expect(syncStatusTone("conflict").dot).toBe("bg-red-600");
    expect(syncStatusTone("checked-out-dirty").dot).toBe("bg-amber-500");
  });

  it("orders the actions, main one first; ending actions ask first", () => {
    expect(orderedActions(["forget", "uploadAsNew"])).toEqual(["uploadAsNew", "forget"]);
    expect(orderedActions(["checkin", "push"])).toEqual(["push", "checkin"]);
    expect([...CONFIRMED_ACTIONS].sort()).toEqual(["checkin", "forget", "uploadAsNew"]);
  });

  it("a remote row's action", () => {
    expect(remoteRowAction("available")).toBe("takeOffline");
    expect(remoteRowAction("held-here-missing")).toBe("downloadAgain");
    expect(remoteRowAction("held-here")).toBe("open");
    expect(remoteRowAction("held-by-other")).toBeNull();
  });

  it("a tournament synced inside a linked event is shown as the event's row", () => {
    const list = [
      entry({ kind: "event", id: "e1", status: "checked-out-clean" }),
      entry({ id: "t1", eventId: "e1" }),
      entry({ kind: "event", id: "e2", status: "checked-in" }),
      entry({ id: "t2", eventId: "e2" }),
      entry({ id: "t3" }),
    ];
    expect(visibleEntries(list).map((e) => e.id)).toEqual(["e1", "e2", "t2", "t3"]);
  });

  it("percent and megabytes", () => {
    expect(downloadPercent(0, 0)).toBe(0);
    expect(downloadPercent(50, 200)).toBe(25);
    expect(downloadPercent(300, 200)).toBe(100);
    expect(formatMegabytes(1_234_567)).toBe("1.2");
    expect(formatMegabytes(45_600_000)).toBe("46");
  });
});

describe("withOfflineNavLink", () => {
  const links = [{ labelKey: "tournaments", href: "/tournaments", group: "primary" as const }];
  it("the same array outside the profile", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    expect(withOfflineNavLink(links, "ADMIN")).toBe(links);
  });
  it("in the profile: appended in More for the local owner only", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect(withOfflineNavLink(links, "ADMIN")).toEqual([...links, OFFLINE_NAV_LINK]);
    expect(withOfflineNavLink(links, "ARBITER")).toEqual(links);
    expect(OFFLINE_NAV_LINK.group).toBe("more");
  });
  it("in the profile the club directory (hosted only) is left out; outside it stays (team leagues, finding 16)", () => {
    const arbiter = getDashboardLinks("ARBITER");
    expect(arbiter.some((l) => l.href === "/league/clubs")).toBe(true);
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    expect(withOfflineNavLink(arbiter, "ARBITER").some((l) => l.href === "/league/clubs")).toBe(true);
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect(withOfflineNavLink(arbiter, "ARBITER").some((l) => l.href === "/league/clubs")).toBe(false);
    expect(withOfflineNavLink(getDashboardLinks("ADMIN"), "ADMIN").some((l) => l.href === "/league/clubs")).toBe(false);
  });
});

describe("ratingListsNeedArbiter (docs/plans/offline-arbiter-activity.md)", () => {
  it("known before any request from the stored account, else from the refusal of the list or a download", () => {
    expect(ratingListsNeedArbiter({ connected: true, arbiterAccount: false })).toBe(true);
    expect(ratingListsNeedArbiter({ connected: true, arbiterAccount: true, remoteErrorCode: "ARBITER_ACCOUNT_REQUIRED" })).toBe(true);
    expect(ratingListsNeedArbiter({ connected: true, arbiterAccount: true, failedCode: "ARBITER_ACCOUNT_REQUIRED" })).toBe(true);
    expect(ratingListsNeedArbiter({ connected: true, arbiterAccount: true, remoteErrorCode: "NETWORK", failedCode: "VERIFY_FAILED" })).toBe(false);
    expect(ratingListsNeedArbiter({ connected: false, arbiterAccount: false })).toBe(false);
  });
});
