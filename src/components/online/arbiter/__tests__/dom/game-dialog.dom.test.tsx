// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { act } from "react";
import { chooseOption, findDialog, renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { gameView } from "../../../__tests__/fixtures";
import type { ArbiterGame } from "../../arbiter-logic";
import { OnlineTab } from "../../online-tab";
import { FakeEventSource } from "../fake-event-source";

const BASE = "/api/tournaments/t1/online";
const GAME = `${BASE}/games/g1`;

let api: FakeApi;

beforeEach(() => {
  api = fakeApi();
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

const game = (over: Partial<ArbiterGame> = {}): ArbiterGame => ({ ...gameView(), settled: false, ...over });

/** Render the tab with one game and open its dialog. */
async function open(g: ArbiterGame, chatEnabled = true) {
  api.on("GET", BASE, json(200, { rounds: [{ roundNumber: g.roundNumber, status: "IN_PROGRESS", startable: 0 }], games: [g] }));
  api.on("GET", `${GAME}/chat`, json(200, { messages: [] }));
  const rendered = renderDom(<OnlineTab tournamentId="t1" readOnly={false} chatEnabled={chatEnabled} />);
  await rendered.user.click(await screen.findByTestId(`game-card-${g.id}`));
  const dialog = await findDialog(/online\.arbiter\.dialogTitle/);
  return { ...rendered, dialog };
}

const patches = () => api.sent("PATCH", GAME).map((r) => r.body);

describe("GameDialog", () => {
  it("pauses a running game", async () => {
    api.on("PATCH", GAME, json(200, { game: gameView({ version: 2, status: "PAUSED", turnStartedAt: null }) }));
    const { user, dialog } = await open(game());
    expect(within(dialog).queryByRole("button", { name: /online\.arbiter\.resume/ })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: /online\.arbiter\.pause/ }));
    await waitFor(() => expect(patches()).toEqual([{ action: "pause" }]));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: /online\.arbiter\.resume/ })).toBeTruthy());
  });

  it("resumes a paused game", async () => {
    api.on("PATCH", GAME, json(200, { game: gameView({ version: 2 }) }));
    const { user, dialog } = await open(game({ status: "PAUSED", turnStartedAt: null }));
    await user.click(within(dialog).getByRole("button", { name: /online\.arbiter\.resume/ }));
    await waitFor(() => expect(patches()).toEqual([{ action: "resume" }]));
  });

  it("sets the clocks from minutes:seconds and refuses a malformed time", async () => {
    api.on("PATCH", GAME, json(200, { game: gameView({ version: 2, whiteMs: 750_000, blackMs: 60_000 }) }));
    const { user, dialog } = await open(game({ status: "PAUSED", turnStartedAt: null }));
    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.setClocks" }));
    const white = within(dialog).getByLabelText(/online\.arbiter\.clockFor\{"name":"Anna"\}/);
    const black = within(dialog).getByLabelText(/online\.arbiter\.clockFor\{"name":"Ben"\}/);
    expect((white as HTMLInputElement).value).toBe("10:00");

    await user.clear(white);
    await user.type(white, "12:75");
    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.setClocksSave" }));
    expect(within(dialog).getByText("online.arbiter.clockInvalid")).toBeTruthy();
    expect(white.getAttribute("aria-invalid")).toBe("true");
    expect(patches()).toEqual([]);

    await user.clear(white);
    await user.type(white, "12:30");
    await user.clear(black);
    await user.type(black, "1");
    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.setClocksSave" }));
    await waitFor(() => expect(patches()).toEqual([{ action: "set-clocks", whiteMs: 750_000, blackMs: 60_000 }]));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("online.arbiter.clocksSet"));
  });

  it("adjudicates with the chosen result after the confirmation", async () => {
    api.on(
      "PATCH",
      GAME,
      json(200, { game: gameView({ version: 2, status: "FINISHED", result: "DRAW", termination: "ADJUDICATED", turnStartedAt: null }) }),
    );
    const { user, dialog } = await open(game());
    const confirmButton = within(dialog).getByRole("button", { name: "online.arbiter.adjudicate" });
    expect(confirmButton.hasAttribute("disabled") || confirmButton.getAttribute("aria-disabled") === "true").toBe(true);
    await chooseOption(user, within(dialog).getByRole("combobox", { name: "online.arbiter.adjudicateLabel" }), "online.arbiter.results.DRAW");
    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.adjudicate" }));
    const confirm = await findDialog("online.arbiter.adjudicateTitle");
    expect(patches()).toEqual([]);
    await user.click(within(confirm).getByRole("button", { name: "online.arbiter.adjudicateConfirm" }));
    await waitFor(() => expect(patches()).toEqual([{ action: "adjudicate", result: "DRAW" }]));
  });

  it("aborts after the confirmation that says no result is written", async () => {
    api.on("PATCH", GAME, json(200, { game: gameView({ version: 2, status: "ABORTED", turnStartedAt: null }) }));
    const { user, dialog } = await open(game());
    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.abort" }));
    const confirm = await findDialog("online.arbiter.abortTitle");
    expect(within(confirm).getByText("online.arbiter.abortBody")).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "online.arbiter.abortConfirm" }));
    await waitFor(() => expect(patches()).toEqual([{ action: "abort" }]));
  });

  it("restarts an aborted game after the confirmation and closes the dialog", async () => {
    api.on("PATCH", GAME, json(200, { game: gameView({ version: 2 }) }));
    const { user, dialog } = await open(game({ status: "ABORTED", turnStartedAt: null }));
    expect(within(dialog).queryByRole("button", { name: "online.arbiter.abort" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /online\.arbiter\.pause/ })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "online.arbiter.restart" }));
    const confirm = await findDialog("online.arbiter.restartTitle");
    expect(within(confirm).getByText("online.arbiter.restartBody")).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "online.arbiter.restartConfirm" }));
    await waitFor(() => expect(patches()).toEqual([{ action: "restart" }]));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /online\.arbiter\.dialogTitle/ })).toBeNull());
  });

  it("toasts the server's refusal", async () => {
    api.on("PATCH", GAME, json(409, { error: "Die Partie ist bereits beendet.", code: "GAME_OVER" }));
    const { user, dialog } = await open(game());
    await user.click(within(dialog).getByRole("button", { name: /online\.arbiter\.pause/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Die Partie ist bereits beendet."));
  });

  it("offers no live controls for a finished game, only its replay and PGN", async () => {
    const { dialog } = await open(
      game({ status: "FINISHED", result: "WHITE_WIN", termination: "RESIGN", moves: ["e2e4", "e7e5"], turnStartedAt: null, settled: false }),
    );
    expect(within(dialog).queryByTestId("game-controls")).toBeNull();
    expect(within(dialog).getByText("online.arbiter.notSettled")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "e4" })).toBeTruthy();
    expect(within(dialog).getByTestId("arbiter-pgn-download").getAttribute("href")).toBe(`${GAME}/pgn`);
  });

  it("reads and writes the chat as the arbiter, with stream messages", async () => {
    api.on(
      "POST",
      `${GAME}/chat`,
      json(200, { message: { id: "m2", sender: "ARBITER", text: "Bitte weiterspielen", createdAt: "2026-12-15T10:01:00.000Z" } }),
    );
    const { user, dialog } = await open(game());
    await waitFor(() => expect(api.sent("GET", `${GAME}/chat`)).toHaveLength(1));
    await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0)); // opened in an effect (finding 89)
    act(() =>
      FakeEventSource.instances[0].emit("chat", {
        gameId: "g1",
        message: { id: "m1", sender: "WHITE", text: "Mein Gegner antwortet nicht", createdAt: "2026-12-15T10:00:00.000Z" },
      }),
    );
    expect(within(dialog).getByText("Mein Gegner antwortet nicht")).toBeTruthy();
    expect(within(dialog).getByText("Anna:")).toBeTruthy();
    expect(within(dialog).queryByText("online.chat.arbitersCanRead")).toBeNull();

    await user.type(within(dialog).getByRole("textbox", { name: "online.chat.inputLabel" }), "Bitte weiterspielen");
    await user.click(within(dialog).getByRole("button", { name: "online.chat.send" }));
    await waitFor(() => expect(within(dialog).getByText("Bitte weiterspielen")).toBeTruthy());
    expect(within(dialog).getByText("online.chat.arbiter:")).toBeTruthy();
    expect(api.sent("POST", `${GAME}/chat`).map((r) => r.body)).toEqual([{ text: "Bitte weiterspielen" }]);
  });

  it("does not load the chat when the tournament turned it off", async () => {
    const { dialog } = await open(game(), false);
    expect(within(dialog).getByText("online.arbiter.chatOff")).toBeTruthy();
    expect(api.sent("GET", `${GAME}/chat`)).toHaveLength(0);
  });
});
