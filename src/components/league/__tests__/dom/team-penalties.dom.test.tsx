// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * The point deductions panel (team leagues, Phase 2b): removing a deduction
 * asks in a dialog, not `window.confirm` (review finding 15).
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { renderDom, router, screen, toast, waitFor } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";
import { TeamPenaltiesPanel } from "../../team-penalties";

const penalty = {
  id: "p1",
  teamId: "t1",
  teamName: "SV Wernau",
  matchPoints: 2,
  boardPoints: 0,
  reason: "No-show",
  decidedOn: new Date("2026-11-02"),
  fromRound: null,
};

describe("TeamPenaltiesPanel — removing a deduction", () => {
  it("asks in a dialog; cancelling sends nothing, confirming deletes and refreshes", async () => {
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal("confirm", confirmSpy);
    const api = fakeApi().on("DELETE", "/api/tournaments/d1/team-penalties/p1", json(200, {}));
    const { user } = renderDom(
      <TeamPenaltiesPanel tournamentId="d1" teams={[{ id: "t1", name: "SV Wernau" }]} penalties={[penalty]} readOnly={false} />,
    );
    await user.click(screen.getByTestId("team-penalty-remove"));
    expect(screen.getByTestId("team-penalty-remove-confirm").textContent).toContain("league.penalties.confirmDelete");
    await user.click(screen.getByRole("button", { name: "common.cancel" }));
    await waitFor(() => expect(screen.queryByTestId("team-penalty-remove-confirm")).toBeNull());
    expect(api.sent("DELETE", "/api/tournaments/d1/team-penalties/p1")).toHaveLength(0);

    await user.click(screen.getByTestId("team-penalty-remove"));
    await user.click(screen.getByTestId("team-penalty-remove-confirm-button"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(api.sent("DELETE", "/api/tournaments/d1/team-penalties/p1")).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith("league.penalties.deleted");
    expect(confirmSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
