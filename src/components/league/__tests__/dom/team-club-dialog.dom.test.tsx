// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The team-club dialog (team leagues, Phase 2; review findings 14 / 15): a
 * new search that does not list the picked club keeps it selectable and
 * selected, so Save sends what the select shows; the form runs on
 * React Hook Form + `teamClubFormSchema`.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { findDialog, renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { TeamClubDialog } from "../../team-club-dialog";

const SAVE = "/api/tournaments/d1/teams/t1/club";
const wernau = { id: "c1", name: "SV Wernau", shortName: null, zps: "C0327" };
const stuttgart = { id: "c2", name: "SF Stuttgart", shortName: null, zps: null };
const esslingen = { id: "c3", name: "SC Esslingen", shortName: null, zps: null };

let api: FakeApi;
beforeEach(() => {
  api = fakeApi()
    .on("GET", /\/api\/league\/clubs\?page=1$/, json(200, { clubs: [wernau, stuttgart], total: 2, page: 1, pageSize: 50 }))
    .on("GET", /\/api\/league\/clubs\?page=1&q=Ess/, json(200, { clubs: [esslingen], total: 1, page: 1, pageSize: 50 }))
    .on("PUT", SAVE, (req) => json(200, { id: "t1", ...(req.body as object), club: null }));
});

const select = (dialog: HTMLElement) => within(dialog).getByTestId("team-club-select") as HTMLSelectElement;

describe("TeamClubDialog", () => {
  it("a club picked before a new search stays selected and is what Save sends", async () => {
    const onSaved = vi.fn();
    const { user } = renderDom(
      <TeamClubDialog tournamentId="d1" team={{ id: "t1", name: "Team A", leagueClubId: null, clubTeamNumber: null }} onClose={vi.fn()} onSaved={onSaved} />,
    );
    const dialog = await findDialog(/league\.teamClub\.title/);
    await waitFor(() => expect(within(select(dialog)).getByRole("option", { name: /^SF Stuttgart/ })).toBeTruthy());
    await user.selectOptions(select(dialog), "c2");
    await user.selectOptions(within(dialog).getByLabelText(/^league\.teamClub\.number/), "2");

    await user.type(within(dialog).getByLabelText("league.teamClub.search"), "Ess");
    await waitFor(() => expect(within(select(dialog)).getByRole("option", { name: /^SC Esslingen/ })).toBeTruthy());
    // Stuttgart is not among the matches but stays the selected option.
    expect(select(dialog).value).toBe("c2");
    expect(within(select(dialog)).getByRole("option", { name: /^SF Stuttgart/ })).toBeTruthy();

    await user.click(within(dialog).getByTestId("team-club-save"));
    await waitFor(() => expect(api.sent("PUT", SAVE)).toHaveLength(1));
    expect(api.sent("PUT", SAVE)[0].body).toEqual({ leagueClubId: "c2", clubTeamNumber: 2, clubAdminsDelegated: false, secondLeagueClubId: null });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("league.teamClub.saved");
  });

  it("the team's own club is an option before any search lists it; 'no club' drops the number", async () => {
    const { user } = renderDom(
      <TeamClubDialog
        tournamentId="d1"
        team={{ id: "t1", name: "Team A", leagueClubId: "c3", clubTeamNumber: 3, leagueClub: esslingen }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    const dialog = await findDialog(/league\.teamClub\.title/);
    expect(select(dialog).value).toBe("c3");
    await user.selectOptions(select(dialog), "");
    await user.click(within(dialog).getByTestId("team-club-save"));
    await waitFor(() => expect(api.sent("PUT", SAVE)).toHaveLength(1));
    expect(api.sent("PUT", SAVE)[0].body).toEqual({ leagueClubId: null, clubTeamNumber: null, clubAdminsDelegated: false, secondLeagueClubId: null });
  });

  it("the director's delegation to the club's admins is sent as ticked, and kept from the team (final review B3)", async () => {
    api.on("PUT", SAVE, json(200, { id: "t1" }));
    const { user } = renderDom(
      <TeamClubDialog
        tournamentId="d1"
        team={{ id: "t1", name: "Team A", leagueClubId: "c1", clubTeamNumber: 2, clubAdminsDelegated: true, leagueClub: wernau }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    const dialog = await findDialog(/league\.teamClub\.title/);
    const box = within(dialog).getByTestId("team-club-delegate") as HTMLInputElement;
    expect(box.checked).toBe(true);
    await user.click(box);
    await user.click(within(dialog).getByTestId("team-club-save"));
    await waitFor(() => expect(api.sent("PUT", SAVE)).toHaveLength(1));
    expect(api.sent("PUT", SAVE)[0].body).toEqual({ leagueClubId: "c1", clubTeamNumber: 2, clubAdminsDelegated: false, secondLeagueClubId: null });
  });

  it("a joint team (SVW WTO § 7): the second club is sent; the division's refusal is an explained block the director accepts", async () => {
    const block = { code: "SQUAD_JOINT_TEAM_NOT_ALLOWED", reason: "r", consequence: "c", overridable: true, ack: "SQUAD_JOINT_TEAM_NOT_ALLOWED", workarounds: [] };
    api.once("PUT", SAVE, json(409, { error: "x", code: block.code, block })).on("PUT", SAVE, json(200, { id: "t1" }));
    const { user } = renderDom(
      <TeamClubDialog
        tournamentId="d1"
        team={{ id: "t1", name: "Team A", leagueClubId: "c1", clubTeamNumber: 2, leagueClub: wernau }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    const dialog = await findDialog(/league\.teamClub\.title/);
    const second = within(dialog).getByTestId("team-club-second") as HTMLSelectElement;
    await waitFor(() => expect(within(second).getByRole("option", { name: /^SF Stuttgart/ })).toBeTruthy());
    await user.selectOptions(second, "c2");
    await user.click(within(dialog).getByTestId("team-club-save"));
    await waitFor(() => expect(api.sent("PUT", SAVE)).toHaveLength(1));
    expect(api.sent("PUT", SAVE)[0].body).toMatchObject({ leagueClubId: "c1", clubTeamNumber: 2, secondLeagueClubId: "c2" });
    await waitFor(() => expect(screen.getByTestId("blocked-action-dialog")).toBeTruthy());
    await user.click(screen.getByTestId("blocked-action-accept"));
    await waitFor(() => expect(api.sent("PUT", SAVE)).toHaveLength(2));
    expect(api.sent("PUT", SAVE)[1].body).toMatchObject({ secondLeagueClubId: "c2", acknowledge: ["SQUAD_JOINT_TEAM_NOT_ALLOWED"] });
  });

  it("a 409 from the server is shown, the dialog stays open", async () => {
    api.on("PUT", SAVE, json(409, { error: "SV Wernau II spielt schon" }));
    const onClose = vi.fn();
    const { user } = renderDom(
      <TeamClubDialog tournamentId="d1" team={{ id: "t1", name: "Team A", leagueClubId: "c1", clubTeamNumber: 2, leagueClub: wernau }} onClose={onClose} onSaved={vi.fn()} />,
    );
    const dialog = await findDialog(/league\.teamClub\.title/);
    await user.click(within(dialog).getByTestId("team-club-save"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("SV Wernau II spielt schon"));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("team-club-dialog")).toBeTruthy();
  });
});
