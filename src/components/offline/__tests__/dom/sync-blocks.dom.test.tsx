// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Finding 73 (docs/plans/offline-single-binary.md): a sync refusal with a
 * way out is shown in the app's `BlockedActionDialog`, the way out as its
 * button — released online → "Upload as a new tournament" (which still asks
 * first), outdated app → the server's download page, busy → the same action
 * again, revision conflict → the server's status. A network failure stays a
 * quiet toast (no dialog).
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import userEvent from "@testing-library/user-event";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import type { LocalSyncEntry } from "@/lib/offline/binary-sync";
import { LocalSyncList } from "../../local-sync-list";
import { TakeOfflineList } from "../../take-offline-list";
import { syncWorkaroundIds, serverDownloadUrl } from "../../sync-logic";
import type { SyncActionOutcome } from "../../use-offline-sync";
import { renderDom, screen, waitFor } from "@/test/dom";
import { toast } from "@/test/dom/mocks";
import { fakeApi, json } from "@/test/fake-api";

const entry = (patch: Partial<LocalSyncEntry> = {}): LocalSyncEntry => ({
  kind: "tournament",
  id: "c000000000000000000000001",
  name: "Club Open",
  status: "checked-out-clean",
  actions: ["push", "checkin"],
  demo: false,
  eventId: null,
  remoteBaseUrl: "https://openpairing.org",
  remoteRevision: 3,
  lastPushAt: null,
  lastError: null,
  released: null,
  pendingRegistrations: 0,
  ...patch,
});

const block = (code: string, workaround: string): BlockPayload =>
  ({
    code,
    reason: `reason of ${code}`,
    consequence: null,
    overridable: false,
    ack: null,
    workarounds: [{ id: workaround, kind: "action", label: `label ${workaround}` }],
  }) as unknown as BlockPayload;

const refused = (b: BlockPayload | null, code: string): SyncActionOutcome => ({ ok: false, error: `text ${code}`, code, serverMessage: null, block: b });

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("LocalSyncList — explained refusals", () => {
  it("released online: the dialog explains it; its way out asks first, then uploads as a new tournament", async () => {
    const onAction = vi
      .fn<(a: string, k: string, id: string) => Promise<SyncActionOutcome>>()
      .mockResolvedValueOnce(refused(block("SYNC_CHECKOUT_RELEASED", "uploadAsNew"), "CHECKOUT_RELEASED"))
      .mockResolvedValueOnce({ ok: true });
    const user = userEvent.setup();
    renderDom(<LocalSyncList entries={[entry()]} busy={null} onAction={onAction as never} serverUrl="https://openpairing.org" />);
    await user.click(screen.getByRole("button", { name: "offlineBinary.action.push" }));
    await waitFor(() => expect(screen.getByTestId("blocked-action-dialog")).toBeTruthy());
    expect(screen.getByTestId("blocked-action-reason").textContent).toBe("reason of SYNC_CHECKOUT_RELEASED");
    expect(toast.error).not.toHaveBeenCalled();
    // axe on the open dialog (structure and names; contrast needs layout: e2e).
    const axe = (await import("axe-core")).default;
    const result = await axe.run(screen.getByTestId("blocked-action-dialog"), { rules: { "color-contrast": { enabled: false } } });
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    await user.click(screen.getByTestId("blocked-workaround-uploadAsNew"));
    // The confirmation of "Upload as a new tournament", as from its own button.
    await waitFor(() => expect(screen.getByText("offlineBinary.confirm.uploadAsNew.title")).toBeTruthy());
    expect(screen.queryByTestId("blocked-action-dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "offlineBinary.action.uploadAsNew" }));
    await waitFor(() => expect(onAction).toHaveBeenLastCalledWith("uploadAsNew", "tournament", entry().id));
    expect(toast.success).toHaveBeenCalledWith("offlineBinary.done.uploadAsNew");
  });

  it("busy: the way out runs the same action again", async () => {
    const onAction = vi
      .fn<(a: string, k: string, id: string) => Promise<SyncActionOutcome>>()
      .mockResolvedValueOnce(refused(block("SYNC_UNIT_BUSY", "retrySyncAction"), "UNIT_BUSY"))
      .mockResolvedValueOnce({ ok: true });
    const user = userEvent.setup();
    renderDom(<LocalSyncList entries={[entry()]} busy={null} onAction={onAction as never} />);
    await user.click(screen.getByRole("button", { name: "offlineBinary.action.push" }));
    await user.click(await screen.findByTestId("blocked-workaround-retrySyncAction"));
    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(2));
    expect(onAction.mock.calls[1]).toEqual(["push", "tournament", entry().id]);
  });

  it("revision conflict: the way out fetches the server's status", async () => {
    const onAction = vi
      .fn<(a: string, k: string, id: string) => Promise<SyncActionOutcome>>()
      .mockResolvedValueOnce(refused(block("SYNC_REVISION_MISMATCH", "fetchSyncStatus"), "SYNC_REVISION_MISMATCH"))
      .mockResolvedValueOnce({ ok: true });
    const user = userEvent.setup();
    renderDom(<LocalSyncList entries={[entry()]} busy={null} onAction={onAction as never} />);
    await user.click(screen.getByRole("button", { name: "offlineBinary.action.push" }));
    await user.click(await screen.findByTestId("blocked-workaround-fetchSyncStatus"));
    await waitFor(() => expect(onAction.mock.calls[1]).toEqual(["fetchStatus", "tournament", entry().id]));
  });

  it("outdated app: the way out opens the connected server's /download; without a connection it is not offered", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const onAction = vi.fn(async () => refused(block("SYNC_APP_OUTDATED", "openDownload"), "OFFLINE_APP_OUTDATED"));
    const user = userEvent.setup();
    const { unmount } = renderDom(<LocalSyncList entries={[entry()]} busy={null} onAction={onAction as never} serverUrl="https://openpairing.org" />);
    await user.click(screen.getByRole("button", { name: "offlineBinary.action.push" }));
    await user.click(await screen.findByTestId("blocked-workaround-openDownload"));
    expect(open).toHaveBeenCalledWith("https://openpairing.org/download", "_blank", "noopener,noreferrer");
    unmount();
    renderDom(<LocalSyncList entries={[entry()]} busy={null} onAction={onAction as never} serverUrl={null} />);
    await user.click(screen.getByRole("button", { name: "offlineBinary.action.push" }));
    await waitFor(() => expect(screen.getByTestId("blocked-action-dialog")).toBeTruthy());
    expect(screen.queryByTestId("blocked-workaround-openDownload")).toBeNull();
  });

  it("a network failure stays a quiet toast: no dialog", async () => {
    const onAction = vi.fn(async () => refused(null, "NETWORK"));
    const user = userEvent.setup();
    renderDom(<LocalSyncList entries={[entry()]} busy={null} onAction={onAction as never} />);
    await user.click(screen.getByRole("button", { name: "offlineBinary.action.push" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("text NETWORK"));
    expect(screen.queryByTestId("blocked-action-dialog")).toBeNull();
  });
});

describe("TakeOfflineList — explained refusals", () => {
  it("outdated app on take offline: the dialog offers the download page", async () => {
    fakeApi().on("GET", /^\/api\/offline\/local\/remote\?/, json(200, {
      items: [{ id: "c000000000000000000000009", name: "Spring Cup", detail: "SWISS", status: "SETUP", state: "available", heldDevice: null }],
      page: 1,
      pageSize: 20,
      total: 1,
    }));
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const onAction = vi.fn(async () => refused(block("SYNC_APP_OUTDATED", "openDownload"), "OFFLINE_APP_OUTDATED"));
    const user = userEvent.setup();
    renderDom(<TakeOfflineList busy={null} onAction={onAction as never} serverUrl="https://openpairing.org/" />);
    await user.click(await screen.findByRole("button", { name: /offlineBinary.remote.action.takeOffline/ }));
    await user.click(await screen.findByTestId("blocked-workaround-openDownload"));
    expect(open).toHaveBeenCalledWith("https://openpairing.org/download", "_blank", "noopener,noreferrer");
  });
});

describe("pure parts", () => {
  it("the offered ways out are exactly the handlers given", () => {
    expect(syncWorkaroundIds({ uploadAsNew: () => {}, retrySyncAction: undefined })).toEqual(["uploadAsNew"]);
    expect(syncWorkaroundIds({})).toEqual([]);
  });
  it("the download page of the connected server", () => {
    expect(serverDownloadUrl("https://openpairing.org")).toBe("https://openpairing.org/download");
    expect(serverDownloadUrl("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000/download");
    expect(serverDownloadUrl(null)).toBeNull();
    expect(serverDownloadUrl("not a url")).toBeNull();
  });
});
