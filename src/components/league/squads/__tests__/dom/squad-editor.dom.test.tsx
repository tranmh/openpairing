// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * The squad list editor of a league season (team leagues, Phase 4): a club's
 * entries in rank order, adding an entry through the form (and a late entry
 * accepted through its explained block), approving and reordering entries.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
// The harness translator, kept stable per namespace as real next-intl's is:
// the editor loads in an effect that depends on `t`, so a translator that
// changes identity on every render would reload without end.
vi.mock("next-intl", async () => {
  const intl = (await import("@/test/dom/mocks")).intlModule();
  const byNamespace = new Map<string | undefined, ReturnType<typeof intl.useTranslations>>();
  const useTranslations = (namespace?: string) => {
    if (!byNamespace.has(namespace)) byNamespace.set(namespace, intl.useTranslations(namespace));
    return byNamespace.get(namespace)!;
  };
  return { ...intl, useTranslations };
});

import { dialogClosed, renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { SquadEditor } from "../../squad-editor";

const URL_SQUADS = "/api/league/seasons/s1/squads";

const entry = (id: string, clubId: string, rank: number, name: string, extra: object = {}) => ({
  id,
  rank,
  name,
  teamNumber: 1,
  reserveTeamNumber: null,
  reserveRank: null,
  isGuest: false,
  status: "APPROVED",
  validFrom: null,
  validUntil: null,
  ratingNational: 0,
  ratingInternational: 0,
  title: null,
  fideId: null,
  nationalId: null,
  pkz: null,
  dwzIndex: null,
  birthDate: null,
  federation: null,
  sex: null,
  email: null,
  leagueClubId: clubId,
  lateEntry: false,
  approvedAt: null,
  appearances: { byTeam: {}, total: 0, forfeits: 0 },
  ...extra,
});

const team = (id: string, name: string, list: string[] = []) => ({
  id,
  name,
  secondLeagueClubId: null,
  list,
  regulars: list.length,
  tournamentId: "d1",
  divisionName: "Landesliga",
  clubTeamNumber: 1,
  active: true,
  participationConfirmedAt: null,
});

function squads() {
  return {
    season: { id: "s1", squadDeadline: "2026-09-01", participationDeadline: null },
    divisions: [
      {
        id: "d1",
        name: "Landesliga",
        leagueLineups: true,
        boardCount: 8,
        maxSize: 16,
        youthExtraPlaces: 0,
        regularsRequired: 8,
        guestMax: 0,
        started: false,
        windowOpen: true,
        windowMode: "UNTIL_NTH_LAST_ROUND",
      },
    ],
    clubs: [
      { id: "c1", name: "SV Alpha", shortName: null, teams: [team("tm1", "SV Alpha", ["e1", "e2"])] },
      { id: "c2", name: "SV Beta", shortName: null, teams: [team("tm2", "SV Beta", ["b1"])] },
    ],
    // Stored out of rank order, and mixed with the other club's entries.
    entries: [
      entry("e3", "c1", 3, "Carla", { teamNumber: null }),
      entry("b1", "c2", 1, "Bert"),
      entry("e1", "c1", 1, "Anna", { ratingNational: 2100 }),
      entry("e2", "c1", 2, "Ben", { status: "PENDING", isGuest: true }),
    ],
  };
}

const afterDeadlineBlock = {
  code: "SQUAD_AFTER_DEADLINE",
  reason: "The squad deadline (2026-09-01) has passed.",
  consequence: "The entry is marked as a late entry.",
  overridable: true,
  ack: "SQUAD_AFTER_DEADLINE",
  workarounds: [],
};

async function renderEditor(api: FakeApi) {
  api.on("GET", URL_SQUADS, json(200, squads()));
  const r = renderDom(<SquadEditor seasonId="s1" />);
  await screen.findByTestId("squad-table");
  return r;
}

const rowNames = () =>
  screen.getAllByTestId("squad-row").map((row) => {
    const cells = row.querySelectorAll("td");
    return [cells[0].textContent, cells[1].textContent];
  });

/** Fill the add form with a regular guest of team 2. */
async function fillNewEntry(user: Awaited<ReturnType<typeof renderEditor>>["user"]) {
  await user.click(screen.getByTestId("squad-add"));
  const dialog = await screen.findByTestId("squad-entry-dialog");
  expect(within(dialog).getByText("squads.addTitle")).toBeTruthy();
  await user.type(within(dialog).getByTestId("squad-entry-name"), "Dora");
  await user.type(within(dialog).getByTestId("squad-entry-ratingNational"), "1850");
  await user.type(within(dialog).getByTestId("squad-entry-teamNumber"), "2");
  await user.click(within(dialog).getByTestId("squad-entry-guest"));
  return dialog;
}

const newEntryBody = {
  name: "Dora",
  birthDate: null,
  fideId: null,
  nationalId: null,
  ratingNational: 1850,
  teamNumber: 2,
  reserveTeamNumber: null,
  reserveRank: null,
  isGuest: true,
  validFrom: null,
  validUntil: null,
  leagueClubId: "c1",
  approve: true,
};

describe("SquadEditor", () => {
  it("shows the first club's entries in rank order; another club shows its own", async () => {
    const api = fakeApi();
    const { user } = await renderEditor(api);

    expect((screen.getByTestId("squads-club") as HTMLSelectElement).value).toBe("c1");
    expect(rowNames()).toEqual([
      ["1", "Anna (2100)"],
      ["2", "Bensquads.guest"],
      ["3", "Carla"],
    ]);
    expect(screen.getAllByTestId("squad-status").map((c) => c.textContent)).toEqual([
      "squads.status.APPROVED",
      "squads.status.PENDING",
      "squads.status.APPROVED",
    ]);
    // Only the entry not yet approved offers the approval.
    expect(screen.getAllByTestId("squad-approve")).toHaveLength(1);
    expect(screen.getByText(`squads.listTitle${JSON.stringify({ club: "SV Alpha" })}`)).toBeTruthy();

    await user.selectOptions(screen.getByTestId("squads-club"), "c2");
    await waitFor(() => expect(rowNames()).toEqual([["1", "Bert"]]));
    expect(api.sent("GET", URL_SQUADS)).toHaveLength(1);
  });

  it("adds an entry through the form with the entered fields", async () => {
    const api = fakeApi().on("POST", URL_SQUADS, json(201, { id: "e4" }));
    const { user } = await renderEditor(api);

    const dialog = await fillNewEntry(user);
    await user.click(within(dialog).getByTestId("squad-entry-save"));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("squads.added"));
    expect(api.sent("POST", URL_SQUADS).map((r) => r.body)).toEqual([{ ...newEntryBody, acknowledge: [] }]);
    await dialogClosed("squads.addTitle");
    // The lists are read again after the change.
    await waitFor(() => expect(api.sent("GET", URL_SQUADS)).toHaveLength(2));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows a late entry's explained block; accepting resends with its acknowledgement", async () => {
    const api = fakeApi()
      .once("POST", URL_SQUADS, json(409, { error: "After the deadline", code: "SQUAD_AFTER_DEADLINE", block: afterDeadlineBlock }))
      .on("POST", URL_SQUADS, json(201, { id: "e4" }));
    const { user } = await renderEditor(api);

    const dialog = await fillNewEntry(user);
    await user.click(within(dialog).getByTestId("squad-entry-save"));

    await waitFor(() => expect(screen.getByTestId("blocked-action-dialog")).toBeTruthy());
    expect(screen.getByTestId("blocked-action-reason").textContent).toBe(afterDeadlineBlock.reason);
    expect(screen.getByTestId("blocked-action-consequence").textContent).toBe(afterDeadlineBlock.consequence);
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("blocked-action-accept"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("squads.added"));
    expect(api.sent("POST", URL_SQUADS).map((r) => r.body)).toEqual([
      { ...newEntryBody, acknowledge: [] },
      { ...newEntryBody, acknowledge: ["SQUAD_AFTER_DEADLINE"] },
    ]);
    await dialogClosed("squads.addTitle");
    await waitFor(() => expect(screen.queryByTestId("blocked-action-dialog")).toBeNull());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("approves a pending entry with a PATCH", async () => {
    const api = fakeApi().on("PATCH", `${URL_SQUADS}/e2`, json(200, entry("e2", "c1", 2, "Ben", { status: "APPROVED" })));
    const { user } = await renderEditor(api);

    await user.click(screen.getByTestId("squad-approve"));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("squads.statusSet.APPROVED"));
    expect(api.mutations().map((r) => [r.method, r.url, r.body])).toEqual([
      ["PATCH", `${URL_SQUADS}/e2`, { status: "APPROVED", acknowledge: [] }],
    ]);
    await waitFor(() => expect(api.sent("GET", URL_SQUADS)).toHaveLength(2));
  });

  it("moves an entry down: the club's new rank order is sent", async () => {
    const api = fakeApi().on("PUT", `${URL_SQUADS}/order`, json(200, { ok: true }));
    const { user } = await renderEditor(api);

    // The first entry cannot move up, the last cannot move down.
    expect(screen.getByRole("button", { name: `squads.moveUp${JSON.stringify({ name: "Anna" })}` })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: `squads.moveDown${JSON.stringify({ name: "Carla" })}` })).toHaveProperty("disabled", true);

    await user.click(screen.getByRole("button", { name: `squads.moveDown${JSON.stringify({ name: "Anna" })}` }));

    await waitFor(() =>
      expect(api.sent("PUT", `${URL_SQUADS}/order`).map((r) => r.body)).toEqual([{ leagueClubId: "c1", entryIds: ["e2", "e1", "e3"] }]),
    );
    await waitFor(() => expect(api.sent("GET", URL_SQUADS)).toHaveLength(2));
    expect(toast.error).not.toHaveBeenCalled();
  });
});
