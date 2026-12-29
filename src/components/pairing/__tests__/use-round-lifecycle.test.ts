import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { mountComponent } from "@/test/component-harness";
import { deleteLaterRound, deleteRound, reopenRound } from "../round-api";
import { forceCompleteRound } from "@/components/blocks/blocks-api";
import { runWithBlocks, type BlockedOffer } from "@/components/blocks/use-blocked-action";
import { useRoundLifecycle, type RoundDeletionMode, type RoundLifecycle } from "../use-round-lifecycle";

/**
 * useRoundLifecycle: reopen, delete, delete a later round and force-complete,
 * with the options that reproduce each pairing view (PairingsView,
 * TeamPairingsView, KnockoutView). The requests are mocked at the request
 * module; the hook is mounted with the shared component harness.
 */
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../round-api", () => ({
  deleteRound: vi.fn(),
  deleteLaterRound: vi.fn(),
  reopenRound: vi.fn(),
  patchResult: vi.fn(),
}));
vi.mock("@/components/blocks/blocks-api", () => ({ forceCompleteRound: vi.fn() }));

const PAIRINGS_VIEW: RoundDeletionMode = { confirm: false, throughBlocks: true, fideBreakGlass: true, busy: false };
const TEAM_VIEW: RoundDeletionMode = { confirm: false, throughBlocks: true, fideBreakGlass: false, busy: false };
const KNOCKOUT_VIEW: RoundDeletionMode = { confirm: true, throughBlocks: false, fideBreakGlass: false, busy: true };

type Options = Parameters<typeof useRoundLifecycle>[0];

const ok = <T>(data: T) => ({ ok: true as const, status: 200, data });
const fail = (status: number, body: Record<string, unknown>) => ({ ok: false as const, status, error: body.error as string | undefined, body });

let presented: BlockedOffer[];
let calls: string[];

function mount(overrides: Partial<Options> = {}) {
  let hook!: RoundLifecycle;
  const options: Options = {
    tournamentId: "t1",
    rounds: [
      { roundNumber: 1, status: "COMPLETED" },
      { roundNumber: 2, status: "PAIRED" },
    ],
    reopenTarget: 1,
    deleteTarget: 2,
    blocked: { run: (attempt, handlers) => runWithBlocks(attempt, handlers, (offer) => presented.push(offer)) },
    reloadReadiness: () => calls.push("reloadReadiness"),
    deletion: PAIRINGS_VIEW,
    ...overrides,
  };
  function Probe(props: Options) {
    hook = useRoundLifecycle(props);
    return null;
  }
  const mounted = mountComponent(Probe, options);
  mounted.render();
  return {
    get hook() {
      return hook;
    },
    render: () => mounted.render(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  presented = [];
  calls = [];
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.mocked(toast.success).mockImplementation((...args) => {
    calls.push(`toast.success:${String(args[0])}`);
    return 1;
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("reopen", () => {
  it("asks, PATCHes the target round, hands the answer over, then refreshes the page", async () => {
    const data = { id: "r1", roundNumber: 1, status: "IN_PROGRESS", pairings: [] };
    vi.mocked(reopenRound).mockResolvedValue(ok(data) as never);
    const onReopened = vi.fn(() => calls.push("onReopened"));
    const v = mount({ onReopened, refreshPage: () => calls.push("refreshPage") });

    await v.hook.handleReopenRound();

    expect(confirm).toHaveBeenCalledWith("pairing.reopenRoundConfirm");
    expect(reopenRound).toHaveBeenCalledWith("t1", 1);
    expect(onReopened).toHaveBeenCalledWith(data, 1);
    expect(calls).toEqual(["onReopened", "refreshPage"]);
  });

  it("is busy while the request runs", async () => {
    let release!: (v: unknown) => void;
    vi.mocked(reopenRound).mockReturnValue(new Promise((r) => (release = r)) as never);
    const v = mount();
    const pending = v.hook.handleReopenRound();
    v.render();
    expect(v.hook.busy).toBe(true);
    release(ok({ roundNumber: 1, status: "IN_PROGRESS" }));
    await pending;
    v.render();
    expect(v.hook.busy).toBe(false);
  });

  it("nothing to reopen, or declined: no request", async () => {
    await mount({ reopenTarget: null }).hook.handleReopenRound();
    expect(confirm).not.toHaveBeenCalled();
    vi.mocked(confirm).mockReturnValue(false);
    await mount().hook.handleReopenRound();
    expect(reopenRound).not.toHaveBeenCalled();
  });

  it("a refusal toasts its message, else failedReopenRound; a thrown request failedReopenRound", async () => {
    const onReopened = vi.fn();
    vi.mocked(reopenRound).mockResolvedValueOnce(fail(409, { error: "Nope" }) as never);
    vi.mocked(reopenRound).mockResolvedValueOnce(fail(500, {}) as never);
    vi.mocked(reopenRound).mockRejectedValueOnce(new TypeError("fetch failed"));
    const v = mount({ onReopened });
    await v.hook.handleReopenRound();
    await v.hook.handleReopenRound();
    await v.hook.handleReopenRound();
    expect(vi.mocked(toast.error).mock.calls).toEqual([["Nope"], ["pairing.failedReopenRound"], ["pairing.failedReopenRound"]]);
    expect(onReopened).not.toHaveBeenCalled();
  });
});

describe("delete the round on show", () => {
  it("PairingsView: through the blocked dialog, no confirm; the answer's scope goes to onDeleted", async () => {
    vi.mocked(deleteRound).mockResolvedValue(ok({ success: true, scope: "package" }) as never);
    const onDeleted = vi.fn();
    const v = mount({ onDeleted });
    await v.hook.handleDeleteRound();
    expect(confirm).not.toHaveBeenCalled();
    expect(deleteRound).toHaveBeenCalledWith("t1", 2, false, undefined, []);
    expect(onDeleted).toHaveBeenCalledWith(2, "package", "shown");
  });

  it("PairingsView: an explained block asks; accepting resends with the acknowledgement", async () => {
    const block = { code: "DELETE_SCHEDULE_WITH_RESULTS", reason: "r", workarounds: [], overridable: true, ack: "DELETE_SCHEDULE_WITH_RESULTS" };
    vi.mocked(deleteRound).mockResolvedValueOnce(fail(409, { error: "x", block }) as never);
    vi.mocked(deleteRound).mockResolvedValueOnce(ok({ scope: "single" }) as never);
    const onDeleted = vi.fn();
    const v = mount({ onDeleted });
    await v.hook.handleDeleteRound();
    expect(presented).toHaveLength(1);
    await presented[0].retry(["DELETE_SCHEDULE_WITH_RESULTS"]);
    expect(vi.mocked(deleteRound).mock.calls[1]).toEqual(["t1", 2, false, undefined, ["DELETE_SCHEDULE_WITH_RESULTS"]]);
    expect(onDeleted).toHaveBeenCalledWith(2, "single", "shown");
  });

  it("PairingsView: FIDE mode opens the break-glass state (no toast); confirming resends with breakGlass", async () => {
    vi.mocked(deleteRound).mockResolvedValueOnce(fail(409, { error: "locked", code: "FIDE_MODE_LOCKED" }) as never);
    const v = mount();
    await v.hook.handleDeleteRound();
    v.render();
    expect(v.hook.fideDeleteBreakGlassOpen).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    vi.mocked(deleteRound).mockResolvedValueOnce(ok({}) as never);
    await v.hook.handleDeleteRound(true);
    expect(vi.mocked(deleteRound).mock.calls[1]).toEqual(["t1", 2, true, undefined, []]);
  });

  it("PairingsView: a refusal toasts its message, else failedDeleteRound; a thrown request failedDeleteRound", async () => {
    vi.mocked(deleteRound).mockResolvedValueOnce(fail(400, { error: "Nope" }) as never);
    vi.mocked(deleteRound).mockResolvedValueOnce(fail(500, {}) as never);
    vi.mocked(deleteRound).mockRejectedValueOnce(new TypeError("fetch failed"));
    const v = mount();
    await v.hook.handleDeleteRound();
    await v.hook.handleDeleteRound();
    await v.hook.handleDeleteRound();
    expect(vi.mocked(toast.error).mock.calls).toEqual([["Nope"], ["pairing.failedDeleteRound"], ["pairing.failedDeleteRound"]]);
  });

  it("TeamPairingsView: FIDE lock is a plain toast; a thrown request failedDeleteRound", async () => {
    vi.mocked(deleteRound).mockResolvedValueOnce(fail(409, { error: "locked", code: "FIDE_MODE_LOCKED" }) as never);
    const v = mount({ deletion: TEAM_VIEW });
    await v.hook.handleDeleteRound();
    v.render();
    expect(v.hook.fideDeleteBreakGlassOpen).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("locked");
    vi.mocked(deleteRound).mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(v.hook.handleDeleteRound()).resolves.toBeUndefined();
    expect(vi.mocked(toast.error).mock.calls).toEqual([["locked"], ["pairing.failedDeleteRound"]]);
  });

  it("KnockoutView: confirms first, one plain DELETE, busy meanwhile, then refreshes the page", async () => {
    let release!: (v: unknown) => void;
    vi.mocked(deleteRound).mockReturnValue(new Promise((r) => (release = r)) as never);
    const refreshPage = vi.fn();
    const v = mount({ deletion: KNOCKOUT_VIEW, refreshPage });
    const pending = v.hook.handleDeleteRound();
    v.render();
    expect(v.hook.busy).toBe(true);
    release(ok({ scope: "single" }));
    await pending;
    v.render();
    expect(v.hook.busy).toBe(false);
    expect(confirm).toHaveBeenCalledWith("pairing.deleteRoundConfirm");
    expect(deleteRound).toHaveBeenCalledWith("t1", 2, false, undefined, []);
    expect(presented).toHaveLength(0);
    expect(refreshPage).toHaveBeenCalledTimes(1);
  });

  it("KnockoutView: declined, or nothing to delete: no request; a block answer is a plain toast", async () => {
    vi.mocked(confirm).mockReturnValueOnce(false);
    await mount({ deletion: KNOCKOUT_VIEW }).hook.handleDeleteRound();
    await mount({ deletion: KNOCKOUT_VIEW, deleteTarget: null }).hook.handleDeleteRound();
    expect(deleteRound).not.toHaveBeenCalled();
    const block = { code: "X", reason: "r", workarounds: [] };
    vi.mocked(deleteRound).mockResolvedValueOnce(fail(409, { error: "Blocked", block }) as never);
    const refreshPage = vi.fn();
    await mount({ deletion: KNOCKOUT_VIEW, refreshPage }).hook.handleDeleteRound();
    expect(presented).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith("Blocked");
    expect(refreshPage).not.toHaveBeenCalled();
  });
});

describe("delete a later round (the deleteRound way out)", () => {
  it("confirms, reopens a completed round first, hands over the scope as 'later', refreshes", async () => {
    vi.mocked(deleteLaterRound).mockResolvedValue(ok({ scope: "single" }) as never);
    const onDeleted = vi.fn(() => calls.push("onDeleted"));
    const v = mount({ onDeleted, refreshPage: () => calls.push("refreshPage") });
    await v.hook.handleDeleteLaterRound(1);
    expect(confirm).toHaveBeenCalledWith("pairing.deleteRoundConfirm");
    expect(deleteLaterRound).toHaveBeenCalledWith("t1", 1, true, false);
    await v.hook.handleDeleteLaterRound(2);
    expect(deleteLaterRound).toHaveBeenLastCalledWith("t1", 2, false, false);
    expect(onDeleted).toHaveBeenCalledWith(1, "single", "later");
    expect(calls).toEqual(["onDeleted", "refreshPage", "onDeleted", "refreshPage"]);
  });

  it("declined: nothing; refused or thrown: failedDeleteRound (or the message); busy only with deletion.busy", async () => {
    vi.mocked(confirm).mockReturnValueOnce(false);
    await mount().hook.handleDeleteLaterRound(2);
    expect(deleteLaterRound).not.toHaveBeenCalled();

    vi.mocked(deleteLaterRound).mockResolvedValueOnce(fail(409, { error: "Nope" }) as never);
    vi.mocked(deleteLaterRound).mockRejectedValueOnce(new TypeError("fetch failed"));
    const v = mount();
    await v.hook.handleDeleteLaterRound(2);
    await v.hook.handleDeleteLaterRound(2);
    expect(vi.mocked(toast.error).mock.calls).toEqual([["Nope"], ["pairing.failedDeleteRound"]]);

    let release!: (v: unknown) => void;
    vi.mocked(deleteLaterRound).mockReturnValue(new Promise((r) => (release = r)) as never);
    const plain = mount();
    const p1 = plain.hook.handleDeleteLaterRound(2);
    plain.render();
    expect(plain.hook.busy).toBe(false);
    release(ok({}));
    await p1;
    const ko = mount({ deletion: KNOCKOUT_VIEW });
    const p2 = ko.hook.handleDeleteLaterRound(2);
    ko.render();
    expect(ko.hook.busy).toBe(true);
    release(ok({}));
    await p2;
  });
});

describe("review F7(a): the later-round way out under FIDE mode", () => {
  it("a FIDE lock opens the break-glass state (no toast); confirming deletes the later round with breakGlass, not reopened again", async () => {
    vi.mocked(deleteLaterRound).mockResolvedValueOnce(fail(403, { error: "locked", code: "FIDE_MODE_LOCKED" }) as never);
    const onDeleted = vi.fn();
    const v = mount({ onDeleted });
    await v.hook.handleDeleteLaterRound(1);
    v.render();
    expect(v.hook.fideDeleteBreakGlassOpen).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    vi.mocked(deleteLaterRound).mockResolvedValueOnce(ok({ scope: "single" }) as never);
    await v.hook.confirmFideBreakGlass();
    expect(vi.mocked(deleteLaterRound).mock.calls[1]).toEqual(["t1", 1, false, true]);
    expect(deleteRound).not.toHaveBeenCalled();
    expect(onDeleted).toHaveBeenCalledWith(1, "single", "later");
  });

  it("the round on show: confirming resends its DELETE with breakGlass, as before", async () => {
    vi.mocked(deleteRound).mockResolvedValueOnce(fail(409, { error: "locked", code: "FIDE_MODE_LOCKED" }) as never);
    vi.mocked(deleteRound).mockResolvedValueOnce(ok({}) as never);
    const v = mount();
    await v.hook.handleDeleteRound();
    v.render();
    await v.hook.confirmFideBreakGlass();
    expect(vi.mocked(deleteRound).mock.calls[1]).toEqual(["t1", 2, true, undefined, []]);
    expect(deleteLaterRound).not.toHaveBeenCalled();
  });

  it("a view without the break-glass (TeamPairingsView): a FIDE lock on the later round is a toast", async () => {
    vi.mocked(deleteLaterRound).mockResolvedValueOnce(fail(403, { error: "locked", code: "FIDE_MODE_LOCKED" }) as never);
    const v = mount({ deletion: TEAM_VIEW });
    await v.hook.handleDeleteLaterRound(2);
    v.render();
    expect(v.hook.fideDeleteBreakGlassOpen).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("locked");
  });
});

describe("force-complete", () => {
  it("through the blocked dialog: the view's update, the readiness reload, the toast, then the page refresh", async () => {
    vi.mocked(forceCompleteRound).mockResolvedValue({ ok: true, status: 200, data: undefined } as never);
    const v = mount({
      onForceCompleted: (n) => calls.push(`onForceCompleted:${n}`),
      refreshPage: () => calls.push("refreshPage"),
    });
    await v.hook.handleForceComplete(2);
    expect(forceCompleteRound).toHaveBeenCalledWith("t1", 2, []);
    expect(calls).toEqual(["onForceCompleted:2", "reloadReadiness", "toast.success:blocks.forceCompleted", "refreshPage"]);
  });

  it("a refusal toasts its message, else blocks.dialog.failed; a block asks first", async () => {
    vi.mocked(forceCompleteRound).mockResolvedValueOnce(fail(500, { error: "Nope" }) as never);
    vi.mocked(forceCompleteRound).mockResolvedValueOnce(fail(500, {}) as never);
    const block = { code: "FORCE_COMPLETE_ROUND", reason: "r", workarounds: [], overridable: true, ack: "FORCE_COMPLETE_ROUND" };
    vi.mocked(forceCompleteRound).mockResolvedValueOnce(fail(409, { error: "x", block }) as never);
    const v = mount();
    await v.hook.handleForceComplete(2);
    await v.hook.handleForceComplete(2);
    await v.hook.handleForceComplete(2);
    expect(vi.mocked(toast.error).mock.calls).toEqual([["Nope"], ["blocks.dialog.failed"]]);
    expect(presented.map((o) => o.block.code)).toEqual(["FORCE_COMPLETE_ROUND"]);
  });
});
