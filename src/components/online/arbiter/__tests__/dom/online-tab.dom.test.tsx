// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { act } from "react";
import { findDialog, renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { gameView } from "../../../__tests__/fixtures";
import type { ArbiterGame, OnlineRoundInfo } from "../../arbiter-logic";
import { OnlineTab } from "../../online-tab";
import { FakeEventSource } from "../fake-event-source";

const BASE = "/api/tournaments/t1/online";

let api: FakeApi;

beforeEach(() => {
  api = fakeApi();
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

const game = (over: Partial<ArbiterGame> = {}): ArbiterGame => ({ ...gameView(), settled: false, ...over });

function serve(rounds: OnlineRoundInfo[], games: ArbiterGame[]) {
  api.on("GET", BASE, json(200, { rounds, games }));
}

const card = (id: string) => screen.getByTestId(`game-card-${id}`);

describe("OnlineTab", () => {
  it("starts a round after the confirmation and reads the overview again", async () => {
    serve([{ roundNumber: 1, status: "PAIRED", startable: 2 }], []);
    api.on("POST", `${BASE}/rounds/1/start`, json(200, { started: 2 }));
    const { user } = renderDom(<OnlineTab tournamentId="t1" readOnly={false} chatEnabled />);

    const start = await screen.findByRole("button", { name: /online\.arbiter\.startRound\{"count":2\}/ });
    expect(screen.getByTestId("no-games")).toBeTruthy();
    await user.click(start);
    const dialog = await findDialog(/online\.arbiter\.startTitle/);
    expect(within(dialog).getByText(/online\.arbiter\.startBody\{"count":2\}/)).toBeTruthy();
    expect(api.mutations()).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.startConfirm" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('online.arbiter.started{"count":2}'));
    expect(api.sent("POST", `${BASE}/rounds/1/start`).map((r) => r.body)).toEqual([{}]);
    await waitFor(() => expect(api.sent("GET", BASE)).toHaveLength(2));
  });

  it("toasts the server's refusal of a start", async () => {
    serve([{ roundNumber: 1, status: "PAIRED", startable: 1 }], []);
    api.on("POST", `${BASE}/rounds/1/start`, json(409, { error: "Runde nicht startbar", code: "ROUND_NOT_STARTABLE" }));
    const { user } = renderDom(<OnlineTab tournamentId="t1" readOnly={false} chatEnabled />);
    await user.click(await screen.findByRole("button", { name: /online\.arbiter\.startRound/ }));
    const dialog = await findDialog(/online\.arbiter\.startTitle/);
    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.startConfirm" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Runde nicht startbar"));
  });

  it("renders the round's boards in order with the summary, and follows the stream", async () => {
    serve(
      [
        { roundNumber: 1, status: "COMPLETED", startable: 0 },
        { roundNumber: 2, status: "IN_PROGRESS", startable: 1 },
      ],
      [
        game({ id: "old", roundNumber: 1, status: "FINISHED", result: "DRAW", termination: "AGREED", settled: true }),
        game({ id: "b2", roundNumber: 2, boardNumber: 2, white: "Clara", black: "Dirk" }),
        game({ id: "b1", roundNumber: 2, boardNumber: 1, status: "ABORTED", termination: null, turnStartedAt: null }),
      ],
    );
    renderDom(<OnlineTab tournamentId="t1" readOnly={false} chatEnabled />);

    await waitFor(() => expect(screen.getByTestId("game-grid")).toBeTruthy());
    const ids = Array.from(screen.getByTestId("game-grid").querySelectorAll("[data-testid^=game-card-]")).map((el) =>
      el.getAttribute("data-testid"),
    );
    expect(ids).toEqual(["game-card-b1", "game-card-b2"]);
    expect(screen.getByTestId("online-summary").textContent).toContain(
      '"running":1,"paused":0,"finished":0,"aborted":1,"notStarted":0',
    );
    expect(within(card("b2")).getByText("Clara")).toBeTruthy();
    expect(within(card("b2")).getByText("online.arbiter.status.ACTIVE")).toBeTruthy();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1)); // opened in an effect (finding 89)
    expect(FakeEventSource.instances[0].url).toBe(`${BASE}/stream`);

    const source = FakeEventSource.instances[0];
    act(() => {
      source.emit("open");
      source.emit("game", gameView({ id: "b2", roundNumber: 2, boardNumber: 2, white: "Clara", black: "Dirk", version: 2, status: "PAUSED", turnStartedAt: null }));
    });
    expect(within(card("b2")).getByText("online.arbiter.status.PAUSED")).toBeTruthy();
    // A late echo changes nothing.
    act(() => source.emit("game", gameView({ id: "b2", roundNumber: 2, boardNumber: 2, version: 1 })));
    expect(within(card("b2")).getByText("online.arbiter.status.PAUSED")).toBeTruthy();
  });

  it("marks a finished game whose result is not written yet", async () => {
    serve(
      [{ roundNumber: 1, status: "IN_PROGRESS", startable: 0 }],
      [game({ id: "f", status: "FINISHED", result: "WHITE_WIN", termination: "RESIGN", turnStartedAt: null })],
    );
    renderDom(<OnlineTab tournamentId="t1" readOnly={false} chatEnabled />);
    await waitFor(() => expect(within(card("f")).getByTestId("not-settled")).toBeTruthy());
    expect(within(card("f")).getByTestId("game-result").textContent).toContain("1-0");
    expect(within(card("f")).getByTestId("game-result").textContent).toContain("online.play.termination.RESIGN");
  });

  it("reads the overview again when the stream reconnects", async () => {
    serve([{ roundNumber: 1, status: "IN_PROGRESS", startable: 0 }], [game({ id: "a", roundNumber: 1 })]);
    renderDom(<OnlineTab tournamentId="t1" readOnly={false} chatEnabled />);
    await waitFor(() => expect(screen.getByTestId("game-grid")).toBeTruthy());
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1)); // opened in an effect (finding 89)
    const source = FakeEventSource.instances[0];
    act(() => source.emit("open"));
    expect(api.sent("GET", BASE)).toHaveLength(1);
    act(() => source.emit("open"));
    await waitFor(() => expect(api.sent("GET", BASE)).toHaveLength(2));
  });

  it("shows a read-only viewer no start button, no controls and no chat input", async () => {
    serve([{ roundNumber: 1, status: "PAIRED", startable: 1 }], [game({ id: "a", roundNumber: 1 })]);
    api.on("GET", `${BASE}/games/a/chat`, json(200, { messages: [] }));
    const { user } = renderDom(<OnlineTab tournamentId="t1" readOnly chatEnabled />);
    await waitFor(() => expect(screen.getByTestId("game-grid")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /online\.arbiter\.startRound/ })).toBeNull();

    await user.click(card("a"));
    const dialog = await findDialog(/online\.arbiter\.dialogTitle/);
    expect(within(dialog).queryByTestId("game-controls")).toBeNull();
    expect(within(dialog).getByTestId("game-chat")).toBeTruthy();
    expect(within(dialog).queryByRole("textbox", { name: "online.chat.inputLabel" })).toBeNull();
    expect(within(dialog).getByTestId("arbiter-pgn-download").getAttribute("href")).toBe(`${BASE}/games/a/pgn`);
  });

  it("explains an empty tournament", async () => {
    serve([], []);
    renderDom(<OnlineTab tournamentId="t1" readOnly={false} chatEnabled />);
    await waitFor(() => expect(screen.getByTestId("no-rounds")).toBeTruthy());
  });
});
