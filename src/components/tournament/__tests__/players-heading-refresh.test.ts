import { describe, expect, it, vi, beforeEach } from "vitest";
import { useRouter } from "next/navigation";
import { deletePlayer, fetchPlayers, setAllPlayersActive, setPlayerActive } from "../player-table-api";
import { INITIAL_PLAYERS, mountPlayerActions, settle } from "./player-actions-probe";

/**
 * The players page's server-rendered counts ("14 active / 14 total", the
 * hero's player count) follow every change of the list (altbach-day
 * FINDING-42): after a successful reload of the list the page is refreshed.
 */
const refresh = vi.fn();
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock("../player-table-api", () => ({
  fetchPlayers: vi.fn(),
  setPlayerActive: vi.fn(),
  deletePlayer: vi.fn(),
  setAllPlayersActive: vi.fn(),
}));

const reloaded = [{ id: "p1", name: "Anna", active: true, startingRank: 1 }];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useRouter).mockReturnValue({ refresh } as never);
  vi.mocked(fetchPlayers).mockResolvedValue({ ok: true, data: reloaded } as never);
  vi.mocked(setPlayerActive).mockResolvedValue({ ok: true, data: {} } as never);
  vi.mocked(deletePlayer).mockResolvedValue({ ok: true, data: null } as never);
  vi.mocked(setAllPlayersActive).mockResolvedValue({ ok: true, data: { count: 1 } } as never);
});

describe("players: the counts follow the list", () => {
  it("refreshPlayers refreshes the server-rendered page after a successful reload of the list", async () => {
    const { actions, playersSet } = mountPlayerActions();
    await actions.handleDelete("p2");
    await settle();
    expect(fetchPlayers).toHaveBeenCalledWith("t1");
    expect(playersSet()).toEqual([reloaded]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not refresh the page when the reload failed", async () => {
    vi.mocked(fetchPlayers).mockResolvedValue({ ok: false, status: 500, error: "x" } as never);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { actions, playersSet } = mountPlayerActions();
    await actions.handleDelete("p2");
    await settle();
    expect(playersSet()).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it.each([
    ["the toggle", (a: ReturnType<typeof mountPlayerActions>["actions"]) => a.handleToggleActive(INITIAL_PLAYERS[0])],
    ["the bulk action", (a: ReturnType<typeof mountPlayerActions>["actions"]) => a.handleBulkActive(true)],
    ["the deletion", (a: ReturnType<typeof mountPlayerActions>["actions"]) => a.handleDelete("p2")],
  ])("%s goes through refreshPlayers", async (_name, act) => {
    const { actions, playersSet } = mountPlayerActions();
    await act(actions);
    await settle();
    expect(playersSet()).toEqual([reloaded]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
