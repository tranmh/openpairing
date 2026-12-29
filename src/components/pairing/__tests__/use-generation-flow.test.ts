import { beforeEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "@/test/component-harness";
import { generateRound } from "../round-api";
import { createSortWarningActions } from "../sort-warning-actions";
import type { BlockedOffer } from "@/components/blocks/use-blocked-action";
import { useGenerationFlow, type GenerationFlow } from "../use-generation-flow";

/**
 * useGenerationFlow: the sequence in front of the rounds POST — sort warning →
 * the view's own refusal → unrated lottery → explained block → error with
 * "pair manually" — with each view's behaviour in its callbacks.
 */
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
vi.mock("../round-api", () => ({ generateRound: vi.fn() }));
vi.mock("../sort-warning-actions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../sort-warning-actions")>();
  return { ...actual, createSortWarningActions: vi.fn(actual.createSortWarningActions) };
});

type Options = Parameters<typeof useGenerationFlow<unknown>>[0];

const fail = (status: number, body: Record<string, unknown>) => ({ ok: false as const, status, error: body.error, body });
const LOTTERY_400 = fail(400, { error: "unrated", code: "NO_RATING_FOR_DISPLAY", count: 2, affectedNames: ["A", "B"] });

let presented: BlockedOffer[];

function mount(overrides: Partial<Options> = {}) {
  let flow!: GenerationFlow;
  const options: Options = {
    tournamentId: "t1",
    isTeam: false,
    rounds: [],
    unratedLottery: true,
    blocked: { present: (offer) => presented.push(offer) },
    pairManually: vi.fn(),
    onSuccess: vi.fn(),
    onError: vi.fn(),
    onThrow: vi.fn(),
    onSortError: vi.fn(),
    ...overrides,
  };
  function Probe(props: Options) {
    flow = useGenerationFlow<unknown>(props);
    return null;
  }
  const mounted = mountComponent(Probe, options);
  mounted.render();
  return {
    options,
    get flow() {
      return flow;
    },
    render: () => mounted.render(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  presented = [];
});

describe("useGenerationFlow", () => {
  it("success: the answer and the options go to onSuccess; generating while the POST runs", async () => {
    let release!: (v: unknown) => void;
    vi.mocked(generateRound).mockReturnValue(new Promise((r) => (release = r)) as never);
    const v = mount();
    const pending = v.flow.generate({ engine: "javafo" });
    v.render();
    expect(v.flow.generating).toBe(true);
    release({ ok: true, status: 201, data: { roundNumber: 1 } });
    await pending;
    v.render();
    expect(v.flow.generating).toBe(false);
    expect(generateRound).toHaveBeenCalledWith("t1", { engine: "javafo" });
    expect(v.options.onSuccess).toHaveBeenCalledWith({ roundNumber: 1 }, { engine: "javafo" });
  });

  it("409 PARTICIPANTS_NOT_SORTED: the sort warning, before the view's own refusal; nothing else", async () => {
    vi.mocked(generateRound).mockResolvedValue(fail(409, { code: "PARTICIPANTS_NOT_SORTED", error: "unsorted" }) as never);
    const onRefusal = vi.fn(() => true);
    const v = mount({ onRefusal });
    await v.flow.generate();
    v.render();
    expect(v.flow.sortWarning).not.toBeNull();
    expect(onRefusal).not.toHaveBeenCalled();
    expect(v.options.onError).not.toHaveBeenCalled();
  });

  it("the view's own refusal (knockout tied matches) comes before the block and the error", async () => {
    const block = { code: "X", reason: "r", workarounds: [] };
    vi.mocked(generateRound).mockResolvedValue(fail(409, { tiedMatches: [], roundNumber: 1, block }) as never);
    const onRefusal = vi.fn(() => true);
    const v = mount({ onRefusal });
    await v.flow.generate();
    expect(onRefusal).toHaveBeenCalledWith(409, { tiedMatches: [], roundNumber: 1, block });
    expect(presented).toHaveLength(0);
    expect(v.options.onError).not.toHaveBeenCalled();

    onRefusal.mockReturnValue(false);
    await v.flow.generate();
    expect(presented.map((o) => o.block.code)).toEqual(["X"]);
  });

  it("round 1 without ratings: the lottery; confirming generates with unratedLottery", async () => {
    vi.mocked(generateRound).mockResolvedValueOnce(LOTTERY_400 as never);
    const v = mount();
    await v.flow.generate();
    v.render();
    expect(v.flow.unratedWarning).toEqual({ count: 2, affectedNames: ["A", "B"], details: undefined });

    vi.mocked(generateRound).mockResolvedValueOnce({ ok: true, status: 201, data: {} } as never);
    await v.flow.handleUnratedLotteryConfirm();
    v.render();
    expect(v.flow.unratedWarning).toBeNull();
    expect(generateRound).toHaveBeenLastCalledWith("t1", { unratedLottery: true });
  });

  it("no lottery for a view without it, once a round was played, or for the lottery's own request", async () => {
    vi.mocked(generateRound).mockResolvedValue(LOTTERY_400 as never);
    const views = [
      mount({ unratedLottery: false }),
      mount({ rounds: [{ status: "COMPLETED" }] }),
      mount({ rounds: [{ status: "PENDING" }] }),
    ];
    await views[0].flow.generate();
    await views[1].flow.generate();
    await views[2].flow.generate({ unratedLottery: true });
    for (const v of views) {
      v.render();
      expect(v.flow.unratedWarning).toBeNull();
      expect(v.options.onError).toHaveBeenCalledTimes(1);
    }
    // A pending round alone is not a played one.
    await views[2].flow.generate();
    views[2].render();
    expect(views[2].flow.unratedWarning).not.toBeNull();
  });

  it("an explained block: the dialog with what was sent; its retry resends with the acknowledgements", async () => {
    const block = { code: "LATE_ENTRY", reason: "r", workarounds: [], overridable: true, ack: "LATE_ENTRY" };
    vi.mocked(generateRound).mockResolvedValueOnce(fail(409, { error: "late", block }) as never);
    const v = mount();
    await v.flow.generate({ force: true, acknowledge: ["A"] });
    expect(presented).toHaveLength(1);
    expect(presented[0].sent).toEqual(["A"]);
    vi.mocked(generateRound).mockResolvedValueOnce({ ok: true, status: 201, data: {} } as never);
    await presented[0].retry(["A", "LATE_ENTRY"]);
    expect(generateRound).toHaveBeenLastCalledWith("t1", { force: true, acknowledge: ["A", "LATE_ENTRY"] });
    expect(v.options.onError).not.toHaveBeenCalled();
  });

  it("an error: onError with the 'pair manually' action, which runs the view's round made by hand", async () => {
    const body = { error: "Engine failed", details: ["x"] };
    vi.mocked(generateRound).mockResolvedValue(fail(500, body) as never);
    const v = mount();
    await v.flow.generate();
    const [data, action] = vi.mocked(v.options.onError).mock.calls[0];
    expect(data).toEqual(body);
    expect(action?.label).toBe("pairing.pairManually");
    action!.onClick();
    expect(v.options.pairManually).toHaveBeenCalledTimes(1);
  });

  it("no 'pair manually' without the view's handler, or when the tournament changed meanwhile", async () => {
    vi.mocked(generateRound).mockResolvedValueOnce(fail(500, { error: "x" }) as never);
    const none = mount({ pairManually: undefined });
    await none.flow.generate();
    expect(vi.mocked(none.options.onError).mock.calls[0][1]).toBeUndefined();

    vi.mocked(generateRound).mockResolvedValueOnce(fail(409, { error: "x", code: "ROUNDS_CHANGED_DURING_GENERATION" }) as never);
    const changed = mount();
    await changed.flow.generate();
    expect(vi.mocked(changed.options.onError).mock.calls[0][1]).toBeUndefined();
  });

  it("a thrown request: onThrow, and generating ends", async () => {
    vi.mocked(generateRound).mockRejectedValue(new TypeError("fetch failed"));
    const v = mount();
    await v.flow.generate();
    v.render();
    expect(v.options.onThrow).toHaveBeenCalledTimes(1);
    expect(v.flow.generating).toBe(false);
  });

  it("the sort dialog's actions: the view's team flag and sort error; 'continue anyway' closes and forces", async () => {
    vi.mocked(generateRound).mockResolvedValueOnce(fail(409, { code: "PARTICIPANTS_NOT_SORTED" }) as never);
    const v = mount({ isTeam: true });
    await v.flow.generate();
    v.render();
    vi.mocked(generateRound).mockResolvedValueOnce({ ok: true, status: 201, data: {} } as never);
    await v.flow.handleContinueAnyway();
    v.render();
    expect(v.flow.sortWarning).toBeNull();
    expect(generateRound).toHaveBeenLastCalledWith("t1", { force: true });
    const args = vi.mocked(createSortWarningActions).mock.calls[0][0];
    expect(args).toMatchObject({ tournamentId: "t1", isTeam: true, onSortError: v.options.onSortError });
  });

  it("without a sort warning the dialog's actions do nothing", async () => {
    const v = mount();
    await v.flow.handleContinueAnyway();
    await v.flow.handleSortAndContinue();
    expect(generateRound).not.toHaveBeenCalled();
  });
});
