import { describe, expect, it, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import { fetchPlayers, setPlayerActive } from "../player-table-api";
import { INITIAL_PLAYERS, mountPlayerActions, settle } from "./player-actions-probe";

/**
 * Reinstating a withdrawn player while a Swiss round is paired (Altbach
 * FINDING-13): the PATCH answers the explained notice REINSTATED_OPEN_ROUND
 * (setPlayerActive reads the success body, player-table-api.test.ts); the
 * player list shows its reason next to the success toast.
 */
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock("../player-table-api", () => ({ fetchPlayers: vi.fn(), setPlayerActive: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchPlayers).mockResolvedValue({ ok: true, data: [] } as never);
});

describe("players: the reinstatement notice", () => {
  it("handleToggleActive shows the notice's reason after a reinstatement", async () => {
    vi.mocked(setPlayerActive).mockResolvedValue({
      ok: true,
      data: { notice: { code: "REINSTATED_OPEN_ROUND", reason: "Pair Anna by hand or give a bye" } },
    } as never);
    const { actions } = mountPlayerActions();
    await actions.handleToggleActive(INITIAL_PLAYERS[0]);
    await settle();

    expect(setPlayerActive).toHaveBeenCalledWith("t1", "p1", true, { acknowledge: [] });
    expect(toast.success).toHaveBeenCalledWith("player.playerReactivated");
    expect(toast.warning).toHaveBeenCalledWith("Pair Anna by hand or give a bye", { duration: 15000 });
  });

  it("shows no notice without one, and none when withdrawing", async () => {
    vi.mocked(setPlayerActive).mockResolvedValue({ ok: true, data: {} } as never);
    const { actions } = mountPlayerActions();
    await actions.handleToggleActive(INITIAL_PLAYERS[0]);

    vi.mocked(setPlayerActive).mockResolvedValue({
      ok: true,
      data: { notice: { code: "REINSTATED_OPEN_ROUND", reason: "irrelevant" } },
    } as never);
    await actions.handleToggleActive({ ...INITIAL_PLAYERS[0], active: true });
    await settle();

    expect(toast.success).toHaveBeenLastCalledWith("player.playerWithdrawn");
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
