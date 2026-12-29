// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * The captain's match page (team leagues, Phase 5): the report as the server
 * page hands it in — the entering side's result form (every board before it
 * sends), the other side's confirm / dispute, a refusal in words, the
 * opponent's lineup as the release flag allows, and a mail recipient who
 * sees but does not act.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { renderDom, router, screen, toast, waitFor } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";
import type { CaptainMatchView } from "@/lib/league/captain-view";
import { CaptainMatch } from "../../captain-match";

const REPORT = "/api/league/teams/team-a/matches/m1/report";

function view(over: { report?: Partial<CaptainMatchView["report"]>; side?: "HOME" | "AWAY"; opponentEntries?: { board: number; name: string }[] | null } = {}): CaptainMatchView {
  return {
    division: { id: "d1", name: "Kreisliga", leagueMode: true },
    match: {
      id: "m1",
      roundNumber: 2,
      roundStatus: "IN_PROGRESS",
      side: over.side ?? "HOME",
      home: { id: "team-a", name: "Club A" },
      away: { id: "team-b", name: "Club B" },
      homeScore: 0,
      awayScore: 0,
      facts: null,
    },
    lineup: {
      own: {
        team: { id: "team-a", name: "Club A" },
        squadSource: "live",
        squad: [
          { id: "s1", rank: 1, name: "A One" },
          { id: "s2", rank: 2, name: "A Two" },
        ],
        players: [],
        lineup: { entries: [{ board: 1, squadEntryId: "s1", playerId: null }, { board: 2, squadEntryId: "s2", playerId: null }], openBlocks: [] },
        violations: [],
      },
      opponent: { team: { id: "team-b", name: "Club B" }, submitted: true, visible: over.opponentEntries !== null, entries: over.opponentEntries === undefined ? [{ board: 1, name: "B One" }, { board: 2, name: "B Two" }] : over.opponentEntries },
      boardCount: 2,
      boardsBuilt: true,
      lockedBoard: null,
      rules: [],
      settings: {},
      bye: false,
      tiebreakRound: false,
    },
    boards: [
      { id: "b1", boardNumber: 1, whiteIsHome: true, white: "A One", black: "B One", seated: true, result: "NOT_PLAYED", officialResult: null },
      { id: "b2", boardNumber: 2, whiteIsHome: false, white: "B Two", black: "A Two", seated: true, result: "NOT_PLAYED", officialResult: null },
    ],
    report: {
      status: "OPEN",
      reportedSide: null,
      reportedBy: null,
      reportedAt: null,
      late: false,
      confirmedBy: null,
      confirmedAt: null,
      approvedBy: null,
      approvedAt: null,
      allowed: ["enter"],
      role: "CAPTAIN",
      windowEndsAt: null,
      ...over.report,
    },
    disputes: [],
    trail: [],
    postponements: [],
  } as unknown as CaptainMatchView;
}

describe("CaptainMatch", () => {
  it("enters the results: every board first, then the POST, a late entry said so", async () => {
    const api = fakeApi().on("POST", REPORT, json(200, { status: "ENTERED", late: true, score: "1½:½" }));
    const { user } = renderDom(<CaptainMatch teamId="team-a" view={view()} />);

    expect(screen.getByTestId("captain-report-status").textContent).toBe("captain.status.OPEN");
    await user.selectOptions(screen.getByTestId("captain-result-1"), "WHITE_WIN");
    await user.click(screen.getByTestId("captain-enter"));
    expect(toast.error).toHaveBeenCalledWith("captain.everyBoard");
    expect(api.mutations()).toHaveLength(0);

    await user.selectOptions(screen.getByTestId("captain-result-2"), "DRAW");
    await user.click(screen.getByTestId("captain-enter"));
    await waitFor(() => expect(api.sent("POST", REPORT)).toHaveLength(1));
    expect(api.sent("POST", REPORT)[0].body).toEqual({
      action: "enter",
      results: [
        { boardPairingId: "b1", result: "WHITE_WIN" },
        { boardPairingId: "b2", result: "DRAW" },
      ],
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("captain.enteredLate"));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("the other side confirms", async () => {
    const api = fakeApi().on("POST", REPORT, json(200, { status: "CONFIRMED", late: false, score: "2:0" }));
    const entered = view({ side: "AWAY", report: { status: "ENTERED", reportedSide: "HOME", reportedBy: "Captain A", reportedAt: "2026-12-19T10:00:00.000Z", allowed: ["confirm", "dispute"] } });
    entered.boards = entered.boards.map((b) => ({ ...b, result: "WHITE_WIN" }));
    const { user } = renderDom(<CaptainMatch teamId="team-a" view={entered} />);

    expect(screen.queryByTestId("captain-enter-form")).toBeNull();
    expect(screen.getByTestId("captain-boards")).toBeTruthy();
    await user.click(screen.getByTestId("captain-confirm"));
    await waitFor(() => expect(api.sent("POST", REPORT)[0]?.body).toEqual({ action: "confirm" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("captain.confirmed"));
  });

  it("disputes a board with a reason; without a changed board nothing is sent", async () => {
    const api = fakeApi().on("POST", REPORT, json(200, { status: "DISPUTED", late: false, score: "2:0" }));
    const entered = view({ side: "AWAY", report: { status: "ENTERED", reportedSide: "HOME", allowed: ["confirm", "dispute"] } });
    entered.boards = entered.boards.map((b) => ({ ...b, result: "WHITE_WIN" }));
    const { user } = renderDom(<CaptainMatch teamId="team-a" view={entered} />);

    await user.click(screen.getByTestId("captain-dispute-open"));
    await user.type(screen.getByTestId("captain-dispute-reason"), "Board 2 was drawn");
    await user.click(screen.getByTestId("captain-dispute-send"));
    expect(toast.error).toHaveBeenCalledWith("captain.disputeNeedsChange");
    expect(api.mutations()).toHaveLength(0);

    await user.selectOptions(screen.getByTestId("captain-claim-2"), "DRAW");
    await user.click(screen.getByTestId("captain-dispute-send"));
    await waitFor(() =>
      expect(api.sent("POST", REPORT)[0]?.body).toEqual({ action: "dispute", reason: "Board 2 was drawn", boards: [{ boardPairingId: "b2", claimedResult: "DRAW" }] }),
    );
  });

  it("a refusal is shown in words", async () => {
    fakeApi().on("POST", REPORT, json(409, { error: "The other team has entered the results: confirm or dispute them.", code: "REPORT_AWAITS_YOUR_ANSWER" }));
    const { user } = renderDom(<CaptainMatch teamId="team-a" view={view()} />);
    await user.selectOptions(screen.getByTestId("captain-result-1"), "DRAW");
    await user.selectOptions(screen.getByTestId("captain-result-2"), "DRAW");
    await user.click(screen.getByTestId("captain-enter"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The other team has entered the results: confirm or dispute them."));
  });

  it("the opponent's lineup: names when released, a note when not", () => {
    renderDom(<CaptainMatch teamId="team-a" view={view()} />);
    expect(screen.getByTestId("captain-opponent-lineup").textContent).toContain("B One");
    document.body.innerHTML = "";
    renderDom(<CaptainMatch teamId="team-a" view={view({ opponentEntries: null })} />);
    expect(screen.getByTestId("captain-opponent-hidden").textContent).toBe("captain.opponentHidden");
  });

  it("a mail recipient sees the match but has no action", () => {
    renderDom(<CaptainMatch teamId="team-a" view={view({ report: { role: "MAIL_RECIPIENT", allowed: [] } })} />);
    expect(screen.queryByTestId("captain-enter-form")).toBeNull();
    expect(screen.queryByTestId("captain-confirm-panel")).toBeNull();
    expect(screen.queryByTestId("captain-lineup-save")).toBeNull();
    expect(screen.getByText("captain.mailRecipientOnly")).toBeTruthy();
  });
});
