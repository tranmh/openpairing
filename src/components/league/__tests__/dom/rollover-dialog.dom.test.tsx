// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { findDialog, renderDom, router, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { planSeasonRollover, type RolloverDivisionInput } from "@/lib/league/rollover";
import { RolloverDialog } from "../../rollover-dialog";

const URL = "/api/league/seasons/s1/rollover";
const season = { id: "s1", name: "Liga 2026/27", seasonLabel: "2026/27" };

function division(id: string, level: number, parent: string | null, extra: Partial<RolloverDivisionInput> = {}): RolloverDivisionInput {
  const teams = [1, 2, 3].map((n) => ({ id: `${id}${n}`, name: `${id.toUpperCase()} ${n}`, shortName: null, leagueClubId: null, clubTeamNumber: null }));
  return {
    id,
    name: id.toUpperCase(),
    type: "RR_TEAM",
    status: "COMPLETED",
    leagueLevel: level,
    promotionSlots: 1,
    relegationSlots: 1,
    parentDivisionId: parent,
    teams,
    standings: teams.map((t, i) => ({ teamId: t.id, rank: i + 1 })),
    ...extra,
  };
}

const plan = (divisions: RolloverDivisionInput[], relegationTargets?: Record<string, string>, declinedPromotions?: string[]) =>
  planSeasonRollover({ season: { id: "s1", kind: "LEAGUE_SEASON", hasNextSeason: false }, divisions, relegationTargets, declinedPromotions });

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
});

async function openDialog() {
  const rendered = renderDom(<RolloverDialog season={season} />);
  await rendered.user.click(screen.getByTestId("rollover-open"));
  const dialog = await findDialog(/leagueRollover\.title/);
  return { ...rendered, dialog };
}

describe("RolloverDialog", () => {
  it("shows the plan and creates the next season", async () => {
    const ok = plan([division("ol", 1, null), division("ll", 2, "ol")]);
    api.on("POST", URL, (req) =>
      (req.body as { preview?: boolean }).preview ? json(200, { plan: ok, season }) : json(201, { eventId: "s2", plan: ok }),
    );
    const { user, dialog } = await openDialog();
    await waitFor(() => expect(within(dialog).getByTestId("rollover-plan")).toBeTruthy());
    expect(within(dialog).getByText(/leagueRollover\.movement\.PROMOTED\{"team":"LL 1"\}/)).toBeTruthy();
    expect(within(dialog).getByText(/leagueRollover\.movement\.LEAVES_UP\{"team":"OL 1"\}/)).toBeTruthy();

    await user.type(within(dialog).getByLabelText("leagueRollover.nextName"), "Liga 2027/28");
    await user.click(within(dialog).getByTestId("rollover-apply"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/s2/edit"));
    const write = api.sent("POST", URL).find((r) => !(r.body as { preview?: boolean }).preview);
    expect(write?.body).toMatchObject({ name: "Liga 2027/28", seasonLabel: "" });
    expect(toast.success).toHaveBeenCalledWith("leagueRollover.applied");
  });

  it("lists every refusal and keeps the create button disabled", async () => {
    const refused = plan([division("ol", 1, null, { status: "IN_PROGRESS" }), division("ll", 2, "ol", { status: "IN_PROGRESS" })]);
    api.on("POST", URL, json(200, { plan: refused, season }));
    const { dialog } = await openDialog();
    const refusals = await within(dialog).findByTestId("rollover-refusals");
    expect(within(refusals).getAllByRole("listitem")).toHaveLength(2);
    expect(within(refusals).getByText(/leagueRollover\.refusal\.DIVISION_NOT_FINISHED\{"division":"OL"\}/)).toBeTruthy();
    expect((within(dialog).getByTestId("rollover-apply") as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks for the relegation target where a division has several below, and previews again with it", async () => {
    const divisions = [division("ol", 1, null, { promotionSlots: 0 }), division("la", 2, "ol", { promotionSlots: 0 }), division("lb", 2, "ol", { promotionSlots: 0 })];
    api.on("POST", URL, (req) => {
      const targets = (req.body as { relegationTargets?: Record<string, string> }).relegationTargets;
      return json(200, { plan: plan(divisions, targets), season });
    });
    const { user, dialog } = await openDialog();
    const select = await within(dialog).findByLabelText(/leagueRollover\.refusal\.RELEGATION_TARGET_NEEDED/);
    await user.selectOptions(select, "lb");
    await waitFor(() => expect(within(dialog).queryByTestId("rollover-refusals")).toBeNull());
    const last = api.sent("POST", URL).at(-1);
    expect(last?.body).toMatchObject({ preview: true, relegationTargets: { ol3: "lb" } });
    expect((within(dialog).getByTestId("rollover-apply") as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the club substitution and sends a promotion waiver, previewing again with it", async () => {
    // LL 1 is Club II, OL 2 is Club I: LL 1 does not come up, LL 2 does.
    const ol = division("ol", 1, null);
    const ll = division("ll", 2, "ol");
    const club = (team: RolloverDivisionInput["teams"][number], n: number) => ({ ...team, leagueClubId: "wernau", clubTeamNumber: n });
    const divisions = [
      { ...ol, teams: [ol.teams[0], club(ol.teams[1], 1), ol.teams[2]] },
      { ...ll, teams: [club(ll.teams[0], 2), ll.teams[1], ll.teams[2]] },
    ];
    api.on("POST", URL, (req) => {
      const body = req.body as { declinedPromotions?: string[]; declinedReprieves?: string[]; preview?: boolean };
      const next = planSeasonRollover({
        season: { id: "s1", kind: "LEAGUE_SEASON", hasNextSeason: false },
        divisions,
        declinedPromotions: body.declinedPromotions,
        declinedReprieves: body.declinedReprieves,
      });
      return json(200, { plan: next, season });
    });
    const { user, dialog } = await openDialog();
    const subs = await within(dialog).findByTestId("rollover-substitutions");
    expect(within(subs).getByText(/leagueRollover\.substitution\.CLUB_TEAM\{"team":"LL 1","division":"LL","other":"OL 2","target":"OL","substitute":"LL 2"\}/)).toBeTruthy();

    const declines = within(dialog).getByTestId("rollover-declines");
    const waiveLl2 = within(declines).getByLabelText(/leagueRollover\.declineTeam\{"team":"LL 2"/) as HTMLInputElement;
    expect(waiveLl2.checked).toBe(false);
    await user.click(waiveLl2);
    await waitFor(() => expect(api.sent("POST", URL).at(-1)?.body).toMatchObject({ preview: true, declinedPromotions: ["ll2"] }));
    // LL 2 waived as the next team up (passed over): SVW WTO § 11 (4) S. 2 — OL
    // relegates one team fewer, OL 3 stays; the director may let it waive staying.
    await waitFor(() =>
      expect(within(dialog).getByText(/leagueRollover\.substitution\.CLUB_TEAMReprieve\{"team":"LL 1"/)).toBeTruthy(),
    );
    const reprieves = within(dialog).getByTestId("rollover-reprieves");
    expect(within(reprieves).getByText(/leagueRollover\.reprieve\.kept\{"by":"LL 2","from":"LL","division":"OL","team":"OL 3"\}/)).toBeTruthy();
    await user.click(within(reprieves).getByLabelText(/leagueRollover\.reprieveTeam\{"team":"OL 3"/));
    await waitFor(() => expect(api.sent("POST", URL).at(-1)?.body).toMatchObject({ preview: true, declinedReprieves: ["ol3"] }));
    expect(within(dialog).getByText(/leagueRollover\.substitution\.passedOver\{"teams":"LL 2"\}/)).toBeTruthy();
    // The waived team stays listed, ticked.
    const again = within(within(dialog).getByTestId("rollover-declines")).getByLabelText(/leagueRollover\.declineTeam\{"team":"LL 2"/) as HTMLInputElement;
    expect(again.checked).toBe(true);
  });
});

describe("RolloverDialog: the director's review (league WTO port, phase 6)", () => {
  it("places a team by hand, counts teams from outside, and sends both with the preview and the create call", async () => {
    const divisions = [division("ol", 1, null, { targetSize: 3 }), division("ll", 2, "ol")];
    api.on("POST", URL, (req) => {
      const body = req.body as { preview?: boolean; placements?: { teamId: string; divisionId: string | null }[]; relegatedIn?: Record<string, number> };
      const next = planSeasonRollover({ season: { id: "s1", kind: "LEAGUE_SEASON", hasNextSeason: false }, divisions, placements: body.placements, relegatedIn: body.relegatedIn });
      return body.preview ? json(200, { plan: next, season }) : json(201, { eventId: "s2", plan: next });
    });
    const { user, dialog } = await openDialog();
    const review = await within(dialog).findByTestId("rollover-review");
    expect(within(review).getByTestId("rollover-size-ol").textContent).toContain("leagueRollover.sizeTarget");

    await user.selectOptions(within(review).getByTestId("rollover-place-ll2"), "__out");
    await waitFor(() => expect(api.sent("POST", URL).at(-1)?.body).toMatchObject({ preview: true, placements: [{ teamId: "ll2", divisionId: null }] }));
    await waitFor(() => expect(within(dialog).getByText(/leagueRollover\.notice\.NOT_ENTERED\{"team":"LL 2"/)).toBeTruthy());

    await user.clear(within(dialog).getByTestId("rollover-relegated-in-ll"));
    await user.type(within(dialog).getByTestId("rollover-relegated-in-ll"), "2");
    await waitFor(() => expect(api.sent("POST", URL).at(-1)?.body).toMatchObject({ preview: true, relegatedIn: { ll: 2 } }));

    await user.click(within(dialog).getByTestId("rollover-apply"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/s2/edit"));
    const write = api.sent("POST", URL).find((r) => !(r.body as { preview?: boolean }).preview);
    expect(write?.body).toMatchObject({ placements: [{ teamId: "ll2", divisionId: null }], relegatedIn: { ll: 2 }, carrySquads: true });
  });
});
