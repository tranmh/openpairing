// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * The lineup dialog of a league match (team leagues, Phase 4): both sides'
 * squads from the GET, one pick per board, the single-team rules checked in
 * the browser, the PUT with the picks, and a server rule breach (an explained
 * block) accepted and resent with its acknowledgement.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
// The harness translator, kept stable per namespace as real next-intl's is:
// the dialog loads in an effect that depends on `t`, so a translator that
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

import { renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";
import { LineupDialog } from "../../lineup-dialog";

const URL_GET = "/api/tournaments/d1/team-matches/m1/lineups";
const URL_PUT_HOME = "/api/tournaments/d1/team-matches/m1/lineups/home";

const squadEntry = (prefix: string, rank: number, teamNumber: number | null = 1) => ({
  id: `${prefix}${rank}`,
  rank,
  name: `${prefix.toUpperCase()}-Player ${rank}`,
  teamNumber,
  reserveTeamNumber: null,
  reserveRank: null,
  isGuest: false,
  status: "APPROVED",
  validFrom: null,
  validUntil: null,
  ratingNational: 2000 - rank * 10,
  ratingInternational: 0,
  title: null,
  appearances: { byTeam: {}, total: 0, forfeits: 0 },
});

const side = (prefix: string, teamName: string, teamId: string) => ({
  team: { id: teamId, name: teamName, clubTeamNumber: 1, leagueClubId: `club-${prefix}`, active: true },
  squadSource: "live",
  squad: [squadEntry(prefix, 1), squadEntry(prefix, 2), squadEntry(prefix, 3, null)],
  players: [{ id: `${prefix}-out`, name: `${prefix.toUpperCase()}-Outsider`, squadEntryId: null, active: true, ratingNational: 0, teamId, boardNumber: 9 }],
  lineup: null as null | { entries: { board: number; squadEntryId: string | null; playerId: string | null }[]; acceptedRules: string[]; openBlocks: string[]; submittedAt: string },
  violations: [] as unknown[],
});

function lineups() {
  return {
    matchId: "m1",
    roundNumber: 1,
    roundStatus: "PAIRED",
    matchDate: null,
    boardCount: 2,
    bye: false,
    tiebreakRound: false,
    lockedBoard: null,
    boardsBuilt: false,
    crossTeamScope: "season",
    rules: ["boardOrder", "emptyNotLast", "duplicate", "notApproved", "notInSquad"],
    crossTeamRules: ["forfeitCap", "lockIn", "sameDay"],
    settings: { minPlayers: null, forfeitCap: null, guestQuota: null, lockInAppearances: null },
    home: side("h", "Club A", "team-a"),
    away: side("a", "Club B", "team-b"),
    matchViolations: [],
  };
}

/** The GET's answer after the home lineup of `entries` was saved. */
function savedHome(entries: { board: number; squadEntryId: string }[]) {
  const next = lineups();
  next.home.lineup = {
    entries: entries.map((e) => ({ ...e, playerId: null })),
    acceptedRules: [],
    openBlocks: [],
    submittedAt: "2026-12-19T10:00:00.000Z",
  };
  return next;
}

const sameDayBlock = {
  code: "LINEUP_SAME_DAY",
  reason: "H-Player 1 already plays for another team on this day.",
  consequence: "The lineup is saved as it is.",
  overridable: true,
  ack: "LINEUP_SAME_DAY",
  workarounds: [],
};

function renderDialog() {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const r = renderDom(
    <LineupDialog tournamentId="d1" match={{ id: "m1", home: "Club A", away: "Club B" }} readOnly={false} onClose={onClose} onSaved={onSaved} />,
  );
  return { ...r, onSaved, onClose };
}

const board = (n: number) => screen.findByTestId(`lineup-board-${n}`) as Promise<HTMLSelectElement>;
const optionTexts = (select: HTMLSelectElement) => Array.from(select.querySelectorAll("option")).map((o) => o.textContent ?? "");

describe("LineupDialog", () => {
  it("names the rules a captain's lineup left open for the director (Phase 5)", async () => {
    const data = savedHome([{ board: 1, squadEntryId: "h-1" }, { board: 2, squadEntryId: "h-2" }]);
    data.home.lineup!.openBlocks = ["LINEUP_BOARD_ORDER"];
    fakeApi().on("GET", URL_GET, json(200, data));
    renderDialog();
    const note = await screen.findByTestId("lineup-open-blocks");
    expect(note.textContent).toBe(`lineups.openBlocks${JSON.stringify({ rules: "lineups.rule.boardOrder" })}`);
  });

  it("shows both sides' squads and one row per board from the GET", async () => {
    const api = fakeApi().on("GET", URL_GET, json(200, lineups()));
    const { user } = renderDialog();

    const dialog = await screen.findByTestId("lineup-dialog");
    expect(within(dialog).getByText(`lineups.title${JSON.stringify({ home: "Club A", away: "Club B" })}`)).toBeTruthy();
    const home = await screen.findByTestId("lineup-side-home");
    const away = screen.getByTestId("lineup-side-away");
    expect(home.textContent).toBe("Club A");
    expect(away.textContent).toBe("Club B");
    expect(home.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("lineup-boards-state").textContent).toBe("lineups.boardsPending");

    const form = screen.getByTestId("lineup-form-home");
    expect(within(form).getAllByRole("combobox")).toHaveLength(2);
    expect(screen.queryByTestId("lineup-board-3")).toBeNull();
    const regular = `lineups.regularOf${JSON.stringify({ team: 1 })}`;
    expect(optionTexts(await board(1))).toEqual([
      "lineups.empty",
      `1. H-Player 1 · ${regular}`,
      `2. H-Player 2 · ${regular}`,
      "3. H-Player 3 · lineups.onNoTeam",
      "H-Outsider",
    ]);
    expect(screen.getByTestId("lineup-violations").textContent).toBe("lineups.noViolations");

    await user.click(away);
    await waitFor(() => expect(screen.getByTestId("lineup-form-away")).toBeTruthy());
    expect(screen.getByTestId("lineup-side-away").getAttribute("aria-selected")).toBe("true");
    expect(optionTexts(await board(1))).toEqual([
      "lineups.empty",
      `1. A-Player 1 · ${regular}`,
      `2. A-Player 2 · ${regular}`,
      "3. A-Player 3 · lineups.onNoTeam",
      "A-Outsider",
    ]);
    expect(api.sent("GET", URL_GET)).toHaveLength(1);
  });

  it("shows a board-order breach of the picks before saving, and clears it when the order is right", async () => {
    fakeApi().on("GET", URL_GET, json(200, lineups()));
    const { user } = renderDialog();

    await user.selectOptions(await board(1), "s:h2");
    await user.selectOptions(await board(2), "s:h1");
    expect((await board(1)).value).toBe("s:h2");
    expect((await board(2)).value).toBe("s:h1");
    await waitFor(() => expect(screen.getByTestId("lineup-violations").textContent).toContain("lineups.rule.boardOrder"));
    expect(screen.getByTestId("lineup-violations").textContent).toContain("lineups.violationsDraft");

    await user.selectOptions(await board(1), "s:h1");
    await user.selectOptions(await board(2), "s:h2");
    await waitFor(() => expect(screen.getByTestId("lineup-violations").textContent).toBe("lineups.noViolations"));
  });

  it("saves the picks with a PUT and reports success", async () => {
    const api = fakeApi()
      .on("GET", URL_GET, json(200, lineups()))
      .on("PUT", URL_PUT_HOME, json(200, savedHome([{ board: 1, squadEntryId: "h1" }])));
    const { user, onSaved } = renderDialog();

    await user.selectOptions(await board(1), "s:h1");
    await user.selectOptions(await board(2), "p:h-out");
    await user.click(screen.getByTestId("lineup-save"));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("lineups.saved"));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(api.sent("PUT", URL_PUT_HOME).map((r) => r.body)).toEqual([
      {
        entries: [
          { board: 1, squadEntryId: "h1" },
          { board: 2, playerId: "h-out" },
        ],
        acknowledge: [],
      },
    ]);
    // The stored lineup is the form's new state; the side's tab marks it.
    await waitFor(() => expect(screen.getByTestId("lineup-side-home").textContent).toBe("Club A ✓"));
    expect((await board(1)).value).toBe("s:h1");
    expect(screen.getByTestId("lineup-withdraw")).toBeTruthy();
  });

  it("shows a server rule breach as an explained block; accepting resends with its acknowledgement", async () => {
    const api = fakeApi()
      .on("GET", URL_GET, json(200, lineups()))
      .once("PUT", URL_PUT_HOME, json(409, { error: "Same day", code: "LINEUP_SAME_DAY", block: sameDayBlock }))
      .on("PUT", URL_PUT_HOME, json(200, savedHome([{ board: 1, squadEntryId: "h1" }, { board: 2, squadEntryId: "h2" }])));
    const { user, onSaved } = renderDialog();

    await user.selectOptions(await board(1), "s:h1");
    await user.selectOptions(await board(2), "s:h2");
    await user.click(screen.getByTestId("lineup-save"));

    await waitFor(() => expect(screen.getByTestId("blocked-action-dialog")).toBeTruthy());
    expect(screen.getByTestId("blocked-action-reason").textContent).toBe(sameDayBlock.reason);
    expect(screen.getByTestId("blocked-action-consequence").textContent).toBe(sameDayBlock.consequence);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("blocked-action-accept"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("lineups.saved"));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    const entries = [
      { board: 1, squadEntryId: "h1" },
      { board: 2, squadEntryId: "h2" },
    ];
    expect(api.sent("PUT", URL_PUT_HOME).map((r) => r.body)).toEqual([
      { entries, acknowledge: [] },
      { entries, acknowledge: ["LINEUP_SAME_DAY"] },
    ]);
    await waitFor(() => expect(screen.queryByTestId("blocked-action-dialog")).toBeNull());
  });
});
