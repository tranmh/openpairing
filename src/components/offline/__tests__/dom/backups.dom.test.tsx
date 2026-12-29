// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";

/**
 * Phase 5 A: the Backups card of the Offline & Sync page — the list, a
 * restore requested only after a confirmation naming what is lost, the
 * pending restore and its cancel, "Export everything". Real clicks against
 * a fake API; axe.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import userEvent from "@testing-library/user-event";
import { BackupsCard } from "../../backups-card";
import { findDialog, renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";
import type { BackupsView } from "@/lib/offline/backups/view";

const URL_ = "/api/offline/local/backups";
const b1 = { id: "20261218-100000-000-start", kind: "start" as const, createdAt: "2026-12-18T10:00:00.000Z", appVersion: "0.1.0", bytes: 40e6, bytesOwn: 3e6, clean: true };
const b2 = { id: "20261217-100000-000-pre-restore", kind: "pre-restore" as const, createdAt: "2026-12-17T10:00:00.000Z", appVersion: "0.1.0", bytes: 40e6, bytesOwn: 38e6, clean: false };
const view = (patch: Partial<BackupsView> = {}): BackupsView => ({ backups: [b1, b2], pending: null, diskBytes: 41e6, dir: "/data/backups", ...patch });

async function axeViolations(el: Element) {
  const axe = (await import("axe-core")).default;
  const result = await axe.run(el, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

describe("BackupsCard", () => {
  it("lists the backups (kind, version, own size, an unclean one marked), the disk use and the export link; axe clean", async () => {
    renderDom(<BackupsCard initial={view()} />);
    const rows = screen.getAllByTestId("sync-backup");
    expect(rows.map((r) => r.getAttribute("data-backup-id"))).toEqual([b1.id, b2.id]);
    expect(rows[0].textContent).toContain("offlineBackups.card.kind.start");
    expect(rows[1].textContent).toContain("offlineBackups.card.kind.preRestore");
    expect(rows[0].textContent).not.toContain("offlineBackups.card.unclean");
    expect(rows[1].textContent).toContain("offlineBackups.card.unclean");
    expect(screen.getByTestId("sync-backups-disk").textContent).toContain("/data/backups");
    expect(screen.getByTestId("sync-export-everything").getAttribute("href")).toBe("/api/offline/local/export-everything");
    expect(await axeViolations(screen.getByTestId("sync-backups"))).toEqual([]);
  });

  it("restore: nothing is sent before the confirmation (which names what is lost); then the request and the pending notice", async () => {
    const api = fakeApi().on("POST", URL_, json(200, { backups: view({ pending: { backupId: b1.id, requestedAt: "2026-12-18T11:00:00.000Z" } }) }));
    const user = userEvent.setup();
    renderDom(<BackupsCard initial={view()} />);
    await user.click(within(screen.getAllByTestId("sync-backup")[0]).getByTestId("sync-backup-restore"));
    const dialog = await findDialog(/offlineBackups.confirm.title/);
    expect(dialog.textContent).toContain("offlineBackups.confirm.body");
    expect(api.sent("POST", URL_)).toHaveLength(0);
    await user.click(within(dialog).getByTestId("sync-backup-restore-confirm"));
    await waitFor(() => expect(api.sent("POST", URL_)).toHaveLength(1));
    expect(api.sent("POST", URL_)[0].body).toEqual({ backupId: b1.id });
    await waitFor(() => expect(screen.getByTestId("sync-backups-pending").textContent).toContain("offlineBackups.card.pending"));
    expect(toast.success).toHaveBeenCalledWith("offlineBackups.requested");
  });

  it("the cancel of a pending restore; a refused request is shown", async () => {
    const api = fakeApi().on("DELETE", URL_, json(200, { backups: view() })).on("POST", URL_, json(404, { error: "gone", code: "BACKUP_NOT_FOUND" }));
    const user = userEvent.setup();
    renderDom(<BackupsCard initial={view({ pending: { backupId: b1.id, requestedAt: "2026-12-18T11:00:00.000Z" } })} />);
    await user.click(screen.getByTestId("sync-backups-cancel"));
    await waitFor(() => expect(api.sent("DELETE", URL_)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId("sync-backups-pending")).toBeNull());
    await user.click(within(screen.getAllByTestId("sync-backup")[1]).getByTestId("sync-backup-restore"));
    await user.click(within(await findDialog(/offlineBackups.confirm.title/)).getByTestId("sync-backup-restore-confirm"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("gone"));
  });

  it("no backup yet: says when the first one is made", () => {
    renderDom(<BackupsCard initial={view({ backups: [], diskBytes: 0 })} />);
    expect(screen.getByTestId("sync-backups").textContent).toContain("offlineBackups.card.empty");
  });
});
