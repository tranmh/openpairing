// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Ligenplan's division editor (team leagues, Phase 2; review finding 15
 * and the component tests the review asked for): the division above offers
 * neither the division itself nor one below it, numbers outside the settings
 * form's bounds are refused in place (nothing sent), a server refusal is
 * shown and the editor stays open.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
vi.mock("../../rollover-dialog", () => ({ RolloverDialog: () => null }));

import { renderDom, router, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { SeasonPanel } from "../../season-panel";
import type { SeasonDivision } from "../../season-logic";

const d = (id: string, level: number, parent: string | null): SeasonDivision => ({
  id,
  name: id.toUpperCase(),
  type: "RR_TEAM",
  status: "SETUP",
  leagueLevel: level,
  promotionSlots: 1,
  relegationSlots: 2,
  parentDivisionId: parent,
  teamCount: 8,
});
// OL above LL above BK; KK beside.
const divisions = [d("ol", 1, null), d("ll", 2, "ol"), d("bk", 3, "ll"), d("kk", 4, null)];

let api: FakeApi;
beforeEach(() => {
  api = fakeApi().on("PUT", "/api/tournaments/ll", json(200, {}));
});

async function editLl() {
  const r = renderDom(<SeasonPanel season={{ id: "s1", name: "Liga", seasonLabel: "2026/27" }} divisions={divisions} previousSeason={null} nextSeason={null} />);
  const row = screen.getAllByTestId("division-row").find((el) => el.textContent?.includes("LL"))!;
  await r.user.click(within(row).getByRole("button", { name: "league.ligenplan.edit" }));
  return { ...r, editor: screen.getByTestId("division-editor") };
}

describe("SeasonPanel — the division editor", () => {
  it("the division above offers neither LL itself nor BK below it", async () => {
    const { editor } = await editLl();
    const parent = within(editor).getByLabelText(/^league\.division\.parentDivision/) as HTMLSelectElement;
    expect(Array.from(parent.options, (o) => o.value).sort()).toEqual(["", "kk", "ol"]);
    expect(parent.value).toBe("ol");
  });

  it("numbers outside the bounds are refused in place, nothing is sent", async () => {
    const { user, editor } = await editLl();
    const up = within(editor).getByLabelText(/^league\.division\.promotionSlots/);
    await user.clear(up);
    await user.type(up, "99");
    const level = within(editor).getByLabelText(/^league\.division\.leagueLevel/);
    await user.clear(level);
    await user.type(level, "0");
    await user.click(within(editor).getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(within(editor).getByTestId("division-editor-promotionSlots-error")).toBeTruthy());
    expect(within(editor).getByTestId("division-editor-leagueLevel-error").textContent).toContain('"min":1');
    expect(up.getAttribute("aria-invalid")).toBe("true");
    expect(api.sent("PUT", "/api/tournaments/ll")).toHaveLength(0);
  });

  it("saves the partial settings PUT; a server refusal is shown and the editor stays open", async () => {
    const { user, editor } = await editLl();
    const down = within(editor).getByLabelText(/^league\.division\.relegationSlots/);
    await user.clear(down);
    await user.type(down, "3");
    await user.selectOptions(within(editor).getByLabelText(/^league\.division\.parentDivision/), "kk");
    api.on("PUT", "/api/tournaments/ll", json(400, { error: "Die übergeordnete Staffel muss zur selben Saison gehören." }));
    await user.click(within(editor).getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Die übergeordnete Staffel muss zur selben Saison gehören."));
    expect(api.sent("PUT", "/api/tournaments/ll")[0].body).toEqual({
      leagueLevel: 2,
      promotionSlots: 1,
      relegationSlots: 3,
      parentDivisionId: "kk",
      playoffDivisionId: null,
    });
    expect(screen.getByTestId("division-editor")).toBeTruthy();
    expect(router.refresh).not.toHaveBeenCalled();

    api.on("PUT", "/api/tournaments/ll", json(200, {}));
    await user.click(within(editor).getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("league.ligenplan.saved");
    expect(screen.queryByTestId("division-editor")).toBeNull();
  });
});

describe("SeasonPanel — the regulation preset (review finding 15)", () => {
  // The picker sits in the division editor (LL's).
  const renderPanel = () => editLl();
  const picker = () => screen.getByTestId("regulation-preset-picker");

  it("HESSEN / NRW are marked unverified in the option list and in the help; SVW is not", async () => {
    const { user } = await renderPanel();
    const select = within(picker()).getByTestId("regulation-preset-select") as HTMLSelectElement;
    const labels = Array.from(select.options, (o) => o.textContent);
    expect(labels.filter((l) => l?.startsWith("league.regulationPresets.optionUnverified"))).toHaveLength(2);
    expect(labels).toContain("league.regulationPresets.SVW.name");
    await user.selectOptions(select, "HESSEN");
    expect(within(picker()).getByTestId("regulation-preset-unverified")).toBeTruthy();
    await user.selectOptions(select, "SVW");
    expect(within(picker()).queryByTestId("regulation-preset-unverified")).toBeNull();
  });

  it("applying asks in a dialog; a block (rounds with results) is explained and accepting resends with its ack", async () => {
    const block = {
      code: "REGULATION_PRESET_AFTER_RESULTS",
      reason: "3 rounds have results.",
      consequence: "The table of the played rounds changes.",
      overridable: true,
      ack: "REGULATION_PRESET_AFTER_RESULTS",
      workarounds: [],
    };
    api.on("POST", "/api/tournaments/ll/league-regulation", json(409, { error: "x", code: block.code, block }));
    const { user } = await renderPanel();
    await user.selectOptions(within(picker()).getByTestId("regulation-preset-select"), "SVW");
    await user.click(within(picker()).getByTestId("regulation-preset-apply"));
    expect(api.sent("POST", "/api/tournaments/ll/league-regulation")).toHaveLength(0);
    await user.click(screen.getByTestId("regulation-preset-confirm-button"));
    await waitFor(() => expect(screen.getByTestId("blocked-action-dialog")).toBeTruthy());
    expect(screen.getByTestId("blocked-action-reason").textContent).toBe("3 rounds have results.");
    api.on("POST", "/api/tournaments/ll/league-regulation", json(200, {}));
    await user.click(screen.getByTestId("blocked-action-accept"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(api.sent("POST", "/api/tournaments/ll/league-regulation").map((r) => r.body)).toEqual([
      { preset: "SVW" },
      { preset: "SVW", acknowledge: ["REGULATION_PRESET_AFTER_RESULTS"] },
    ]);
    expect(toast.success).toHaveBeenCalledWith("league.regulationPresets.applied");
  });
});
