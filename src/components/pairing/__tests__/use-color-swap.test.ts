import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { mountComponent } from "@/test/component-harness";
import { swapPairingColors } from "../round-api";
import type { RoundData, RoundSummary } from "../pairing-types";
import { useColorSwap, type ColorSwap } from "../use-color-swap";

/**
 * useColorSwap: the staged game of the confirmation dialog, the swap request,
 * the answer into the cache / view / status chip, and the FIDE break-glass.
 */
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../round-api", () => ({ swapPairingColors: vi.fn() }));

const ROUND = { id: "r2", roundNumber: 2, status: "PAIRED", pairings: [] } as unknown as RoundData;

function mount(roundData: RoundData | null = ROUND) {
  let hook!: ColorSwap;
  let rounds: RoundSummary[] = [
    { id: "r1", roundNumber: 1, status: "COMPLETED" },
    { id: "r2", roundNumber: 2, status: "PAIRED" },
  ] as RoundSummary[];
  const cache = new Map<number, RoundData>();
  const shown: RoundData[] = [];
  const round = {
    roundData,
    roundCache: { current: cache },
    claimRound: vi.fn(() => true),
    setRoundData: (d: RoundData | null) => void (d && shown.push(d)),
    setRounds: (update: RoundSummary[] | ((prev: RoundSummary[]) => RoundSummary[])) => {
      rounds = typeof update === "function" ? update(rounds) : update;
    },
  };
  function Probe() {
    hook = useColorSwap({ tournamentId: "t1", round: round as never });
    return null;
  }
  const mounted = mountComponent(Probe, {});
  mounted.render();
  return {
    get hook() {
      return hook;
    },
    get rounds() {
      return rounds;
    },
    cache,
    shown,
    render: () => mounted.render(),
  };
}

beforeEach(() => vi.clearAllMocks());

describe("useColorSwap", () => {
  it("stages a game for the confirmation dialog", () => {
    const v = mount();
    v.hook.requestColorSwap("g1");
    v.render();
    expect(v.hook.colorSwapPairingId).toBe("g1");
  });

  it("swaps: the answer goes into the cache, the view and the status chip", async () => {
    const answer = { ...ROUND, status: "COMPLETED" };
    vi.mocked(swapPairingColors).mockResolvedValue({ ok: true, status: 200, data: answer } as never);
    const v = mount();
    await v.hook.submitColorSwap("g1");
    expect(swapPairingColors).toHaveBeenCalledWith("t1", 2, "g1", false);
    expect(v.cache.get(2)).toBe(answer);
    expect(v.shown).toEqual([answer]);
    expect(v.rounds.map((r) => r.status)).toEqual(["COMPLETED", "COMPLETED"]);
  });

  it("FIDE mode: the break-glass dialog for that game, no toast; a refusal toasts; nothing without a round", async () => {
    vi.mocked(swapPairingColors).mockResolvedValueOnce({ ok: false, status: 409, body: { code: "FIDE_MODE_LOCKED" } } as never);
    vi.mocked(swapPairingColors).mockResolvedValueOnce({ ok: false, status: 400, body: {} } as never);
    vi.mocked(swapPairingColors).mockRejectedValueOnce(new TypeError("fetch failed"));
    const v = mount();
    await v.hook.submitColorSwap("g1");
    v.render();
    expect(v.hook.fideColorSwapBreakGlassOpen).toBe(true);
    expect(v.hook.colorSwapBreakGlassId).toBe("g1");
    await v.hook.submitColorSwap("g1", true);
    await v.hook.submitColorSwap("g1");
    expect(vi.mocked(swapPairingColors).mock.calls[1]).toEqual(["t1", 2, "g1", true]);
    expect(vi.mocked(toast.error).mock.calls).toEqual([["pairing.failedSwapColors"], ["pairing.failedSwapColors"]]);
    v.render();
    expect(v.hook.colorSwapping).toBe(false);

    await mount(null).hook.submitColorSwap("g1");
    expect(swapPairingColors).toHaveBeenCalledTimes(3);
  });
});
