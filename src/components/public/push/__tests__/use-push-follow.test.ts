/**
 * The page-load half of usePushFollow (docs/plans/web-push-notifications.md §6):
 * `syncDeviceFollows`, the hook's async step after it found a subscription,
 * with every browser / network edge injected. No jsdom in this project, so
 * the hook itself is exercised through this extracted part (the click flow is
 * e2e/tests/ui/push/notify-me.spec.ts).
 */
import { describe, expect, it, vi } from "vitest";
import { syncDeviceFollows } from "../use-push-follow";
import { FOLLOW_CACHE_MAX_AGE_MS, type FollowCacheEntry, type PushFollowTargetView } from "../push-logic";
import type { FollowsResult } from "../push-api";

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
const CACHED: PushFollowTargetView[] = [{ playerId: "p1", name: "Anna" }];
const SERVER: PushFollowTargetView[] = [{ tournament: true }];

function deps(entry: FollowCacheEntry | null, opts: { endpoint?: string; permission?: NotificationPermission | null } = {}) {
  return {
    entry,
    endpoint: opts.endpoint ?? "https://e/1",
    permission: opts.permission === undefined ? ("granted" as NotificationPermission) : opts.permission,
    now: NOW,
    query: vi.fn(async (): Promise<FollowsResult> => ({ kind: "ok", targets: SERVER })),
    resave: vi.fn(async (targets: PushFollowTargetView[]): Promise<FollowsResult> => ({ kind: "ok", targets })),
    show: vi.fn(),
    store: vi.fn(),
  };
}

describe("syncDeviceFollows", () => {
  it("fresh entry: shows it and sends nothing (hall-friendly)", async () => {
    const d = deps({ endpoint: "https://e/1", targets: CACHED, checkedAt: NOW - 60_000 });
    expect(await syncDeviceFollows(d)).toBe("use");
    expect(d.show).toHaveBeenCalledWith(CACHED);
    expect(d.query).not.toHaveBeenCalled();
    expect(d.resave).not.toHaveBeenCalled();
    expect(d.store).not.toHaveBeenCalled();
  });

  it("stale entry: shows it at once, then one query replaces cache and button", async () => {
    const d = deps({ endpoint: "https://e/1", targets: CACHED, checkedAt: NOW - FOLLOW_CACHE_MAX_AGE_MS - 1 });
    expect(await syncDeviceFollows(d)).toBe("revalidate");
    expect(d.query).toHaveBeenCalledTimes(1);
    expect(d.show.mock.calls).toEqual([[CACHED], [SERVER]]);
    expect(d.store).toHaveBeenCalledWith(SERVER);
  });

  it("stale entry, the server forgot the device: the button goes back to not following", async () => {
    const d = deps({ endpoint: "https://e/1", targets: CACHED, checkedAt: null });
    d.query.mockResolvedValue({ kind: "ok", targets: [] });
    await syncDeviceFollows(d);
    expect(d.show).toHaveBeenLastCalledWith([]);
    expect(d.store).toHaveBeenCalledWith([]);
  });

  it("stale entry, the query fails: the cached state stays, nothing stored", async () => {
    const d = deps({ endpoint: "https://e/1", targets: CACHED, checkedAt: null });
    d.query.mockRejectedValue(new TypeError("offline"));
    await syncDeviceFollows(d);
    expect(d.show.mock.calls).toEqual([[CACHED]]);
    expect(d.store).not.toHaveBeenCalled();
  });

  it("rotated subscription: one PUT of the cached targets with the new one, then cache and button", async () => {
    const d = deps({ endpoint: "https://e/old", targets: CACHED, checkedAt: NOW }, { endpoint: "https://e/new" });
    expect(await syncDeviceFollows(d)).toBe("resave");
    expect(d.resave).toHaveBeenCalledTimes(1);
    expect(d.resave).toHaveBeenCalledWith(CACHED);
    expect(d.query).not.toHaveBeenCalled();
    expect(d.show).toHaveBeenLastCalledWith(CACHED);
    expect(d.store).toHaveBeenCalledWith(CACHED);
  });

  it.each([
    [{ kind: "failed", status: 500 } as FollowsResult, false],
    [{ kind: "rateLimited" } as FollowsResult, false],
    [{ kind: "invalid", code: "follow.unknownPlayer" } as FollowsResult, true],
    [{ kind: "unavailable" } as FollowsResult, true],
  ])("rotated, the re-save answers %o: not following; a refused set is dropped from the cache", async (result, dropped) => {
    const d = deps({ endpoint: "https://e/old", targets: CACHED, checkedAt: NOW }, { endpoint: "https://e/new" });
    d.resave.mockResolvedValue(result);
    await syncDeviceFollows(d);
    expect(d.show).not.toHaveBeenCalledWith(CACHED);
    if (dropped) expect(d.store).toHaveBeenCalledWith(null);
    else expect(d.store).not.toHaveBeenCalled();
  });

  it("rotated, the re-save throws (offline): not following, cache kept for the next load", async () => {
    const d = deps({ endpoint: "https://e/old", targets: CACHED, checkedAt: NOW }, { endpoint: "https://e/new" });
    d.resave.mockRejectedValue(new TypeError("offline"));
    await syncDeviceFollows(d);
    expect(d.show).not.toHaveBeenCalledWith(CACHED);
    expect(d.store).not.toHaveBeenCalled();
  });

  it("rotated without granted permission: no PUT, the server is asked about the new endpoint", async () => {
    const d = deps({ endpoint: "https://e/old", targets: CACHED, checkedAt: NOW }, { endpoint: "https://e/new", permission: "default" });
    expect(await syncDeviceFollows(d)).toBe("query");
    expect(d.resave).not.toHaveBeenCalled();
    expect(d.query).toHaveBeenCalledTimes(1);
  });

  it("no entry: one query, shown and stored", async () => {
    const d = deps(null);
    expect(await syncDeviceFollows(d)).toBe("query");
    expect(d.show).toHaveBeenCalledWith(SERVER);
    expect(d.store).toHaveBeenCalledWith(SERVER);
  });
});
