import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiFetch } from "@/lib/client/api-fetch";
import type { LiveStanding } from "@/lib/landing/types";
import { LiveTicker } from "../live-ticker";

/**
 * LiveTicker polls the live-standings endpoint every 30 s, stops polling on
 * unmount, and renders nothing while there is nothing live.
 *
 * The component is called as a plain function with React's `useState` /
 * `useEffect` replaced: the effect runs at once and its cleanup is kept.
 */
const effects = vi.hoisted(() => ({ cleanups: [] as Array<() => void>, setItems: vi.fn() }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: <S,>(initial: S) => [initial, effects.setItems],
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) effects.cleanups.push(cleanup);
  },
}));
vi.mock("@/lib/client/api-fetch", () => ({ apiFetch: vi.fn() }));

const live = [{ tournamentId: "t1" }] as unknown as LiveStanding[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(apiFetch).mockReset();
  effects.setItems.mockReset();
  effects.cleanups.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LiveTicker", () => {
  it("polls the live-standings endpoint every 30000ms and shows the answer", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, data: live } as never);
    LiveTicker({ initial: [] });

    await vi.advanceTimersByTimeAsync(29_999);
    expect(apiFetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(apiFetch).mock.calls[0][0]).toBe("/api/public/live-standings");
    expect(effects.setItems).toHaveBeenCalledWith(live);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("clears the interval on cleanup", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, data: live } as never);
    LiveTicker({ initial: [] });
    expect(effects.cleanups).toHaveLength(1);
    effects.cleanups[0]();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("returns null when there are no items", () => {
    expect(LiveTicker({ initial: [] })).toBeNull();
  });
});
