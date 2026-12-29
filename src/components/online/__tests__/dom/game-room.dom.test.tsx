// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { act } from "react";
import { findDialog, renderDom, screen, toast, waitFor } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import type { OnlineGameView, Seat } from "@/lib/online/types";
import { GameRoom } from "../../game-room";
import { gameView } from "../fixtures";

const BASE = "/api/public/tournaments/t1/online/games/g1";

/** A stand-in for the browser's EventSource: the test emits the server's events. */
class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = FakeEventSource.CONNECTING;
  closed = false;
  private listeners = new Map<string, ((ev: MessageEvent) => void)[]>();
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
  emit(type: string, data?: unknown) {
    if (type === "open") this.readyState = FakeEventSource.OPEN;
    for (const fn of this.listeners.get(type) ?? []) fn(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
}

let api: FakeApi;

beforeEach(() => {
  api = fakeApi();
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

function serve(game: OnlineGameView, seat: Seat | null, chatEnabled = true) {
  api.on("GET", BASE, json(200, { game, seat, chatEnabled }));
  api.on("GET", `${BASE}/chat`, json(200, { messages: [] }));
}

function square(container: HTMLElement, name: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-square="${name}"]`);
  if (!el) throw new Error(`no square ${name}`);
  return el;
}

const status = () => screen.getByTestId("game-status").textContent ?? "";

describe("GameRoom", () => {
  it("shows the player's turn, plays a move and takes the server's answer", async () => {
    serve(gameView(), "WHITE");
    api.on("POST", `${BASE}/move`, json(200, { game: gameView({ version: 2, moves: ["e2e4"] }) }));
    const { container, user } = renderDom(<GameRoom slugOrId="t1" gameId="g1" />);

    await waitFor(() => expect(status()).toContain("online.play.status.yourMove"));
    expect(screen.getByText("online.chat.arbitersCanRead")).toBeTruthy();
    expect(screen.getByRole("button", { name: /online.play.resign/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /online.play.offerDraw/ })).toBeTruthy();
    expect(screen.getByTestId("play-board").dataset.orientation).toBe("WHITE");
    // The stream opens in an effect after the first render (finding 89): wait for it, never assume it.
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    expect(FakeEventSource.instances[0].url).toBe(`${BASE}/stream`);

    await user.click(square(container, "e2"));
    await user.click(square(container, "e4"));
    await waitFor(() => expect(status()).toContain("online.play.status.opponentMove"));
    expect(api.sent("POST", `${BASE}/move`).map((r) => r.body)).toEqual([{ uci: "e2e4" }]);
    expect(square(container, "e4").getAttribute("aria-label")).toContain("online.play.pieces.wP");
  });

  it("rolls a refused move back and says why", async () => {
    serve(gameView(), "WHITE");
    api.on("POST", `${BASE}/move`, json(409, { error: "Nicht am Zug", code: "NOT_YOUR_TURN" }));
    const { container, user } = renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(status()).toContain("online.play.status.yourMove"));

    await user.click(square(container, "e2"));
    await user.click(square(container, "e4"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nicht am Zug"));
    expect(square(container, "e2").getAttribute("aria-label")).toContain("online.play.pieces.wP");
    expect(square(container, "e4").getAttribute("aria-label")).toContain("online.play.emptySquare");
    expect(status()).toContain("online.play.status.yourMove");
    // The state is read again after a refusal.
    await waitFor(() => expect(api.sent("GET", BASE)).toHaveLength(2));
  });

  it("applies the opponent's move from the stream, Black's board flipped", async () => {
    serve(gameView({ moves: ["e2e4"] }), "BLACK");
    renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(status()).toContain("online.play.status.yourMove"));
    expect(screen.getByTestId("play-board").dataset.orientation).toBe("BLACK");

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1)); // opened in an effect (finding 89)
    const source = FakeEventSource.instances[0];
    act(() => {
      source.emit("open");
      source.emit("presence", { WHITE: true, BLACK: true });
    });
    expect(screen.getByText("online.play.opponentOnline")).toBeTruthy();
    act(() => source.emit("game", gameView({ version: 2, moves: ["e2e4", "e7e5", "g1f3"] })));
    expect(screen.getByRole("button", { name: "Nf3" })).toBeTruthy();
    // An older echo changes nothing.
    act(() => source.emit("game", gameView({ version: 1, moves: ["e2e4"] })));
    expect(screen.getByRole("button", { name: "Nf3" })).toBeTruthy();
  });

  it("shows an incoming draw offer and accepts it", async () => {
    serve(gameView({ drawOfferBy: "BLACK" }), "WHITE");
    api.on(
      "POST",
      `${BASE}/action`,
      json(200, { game: gameView({ version: 2, status: "FINISHED", termination: "AGREED", result: "DRAW", turnStartedAt: null }) }),
    );
    const { user } = renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(screen.getByTestId("draw-offer")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /online.play.offerDraw/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "online.play.acceptDraw" }));
    await waitFor(() => expect(status()).toContain('online.play.status.over{"result":"½-½"}'));
    expect(api.sent("POST", `${BASE}/action`).map((r) => r.body)).toEqual([{ action: "accept-draw" }]);
    expect(status()).toContain("online.play.termination.AGREED");
    expect(status()).toContain("online.play.outcome.draw");
    expect(screen.getByTestId("pgn-download").getAttribute("href")).toBe(`${BASE}/pgn`);
  });

  it("resigns only after the confirmation", async () => {
    serve(gameView(), "WHITE");
    api.on(
      "POST",
      `${BASE}/action`,
      json(200, { game: gameView({ version: 2, status: "FINISHED", termination: "RESIGN", result: "BLACK_WIN", turnStartedAt: null }) }),
    );
    const { user } = renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(status()).toContain("online.play.status.yourMove"));

    await user.click(screen.getByRole("button", { name: /online.play.resign/ }));
    const dialog = await findDialog("online.play.resignConfirmTitle");
    expect(api.mutations()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "online.play.resignConfirm" }));
    await waitFor(() => expect(status()).toContain("online.play.outcome.lost"));
    expect(dialog).toBeTruthy();
    expect(api.sent("POST", `${BASE}/action`).map((r) => r.body)).toEqual([{ action: "resign" }]);
  });

  it("shows a paused game", async () => {
    serve(gameView({ status: "PAUSED", turnStartedAt: null }), "WHITE");
    renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(status()).toContain("online.play.status.paused"));
    expect(screen.queryByRole("button", { name: /online.play.offerDraw/ })).toBeNull();
    expect(screen.getByRole("button", { name: /online.play.resign/ })).toBeTruthy();
  });

  it("lets a visitor replay a finished game read-only", async () => {
    serve(
      gameView({
        status: "FINISHED",
        moves: ["e2e4", "e7e5"],
        termination: "RESIGN",
        result: "WHITE_WIN",
        turnStartedAt: null,
      }),
      null,
    );
    const { container, user } = renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(status()).toContain('online.play.status.over{"result":"1-0"}'));
    expect(screen.queryByTestId("game-chat")).toBeNull();
    expect(screen.queryByRole("button", { name: /online.play.resign/ })).toBeNull();
    expect(FakeEventSource.instances).toHaveLength(0);
    expect(screen.getByTestId("pgn-download")).toBeTruthy();

    // Look at the position after 1. e4.
    await user.click(screen.getByRole("button", { name: "e4" }));
    expect(square(container, "e5").getAttribute("aria-label")).toContain("online.play.emptySquare");
    await user.click(screen.getByTestId("back-to-live"));
    expect(square(container, "e5").getAttribute("aria-label")).toContain("online.play.pieces.bP");
  });

  it("explains a running game to a visitor without a seat", async () => {
    api.on("GET", BASE, json(403, { error: "no seat", code: "NO_SEAT" }));
    renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(screen.getByText("online.play.unavailable.noSeat")).toBeTruthy());
    expect(screen.getByText("online.play.unavailable.noSeatHint")).toBeTruthy();
  });

  it("hides the chat when the tournament turned it off", async () => {
    serve(gameView(), "WHITE", false);
    renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(status()).toContain("online.play.status.yourMove"));
    expect(screen.queryByTestId("game-chat")).toBeNull();
    expect(api.sent("GET", `${BASE}/chat`)).toHaveLength(0);
  });

  it("sends a chat message", async () => {
    serve(gameView(), "WHITE");
    api.on(
      "POST",
      `${BASE}/chat`,
      json(200, { message: { id: "m1", sender: "WHITE", text: "Viel Glück", createdAt: "2026-12-15T10:00:00.000Z" } }),
    );
    const { user } = renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    const input = await screen.findByRole("textbox", { name: "online.chat.inputLabel" });
    await user.type(input, "Viel Glück");
    await user.click(screen.getByRole("button", { name: "online.chat.send" }));
    await waitFor(() => expect(screen.getByText("Viel Glück")).toBeTruthy());
    expect(api.sent("POST", `${BASE}/chat`).map((r) => r.body)).toEqual([{ text: "Viel Glück" }]);
  });
});
