// @vitest-environment happy-dom
/**
 * Finding 91: the server ends a player's game stream with `revoked` when the
 * access slip behind the seat was re-issued or revoked. The page stops the
 * stream (no reconnect), reads the game again and explains the refusal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { act } from "react";
import { renderDom, screen, waitFor } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { GameRoom } from "../../game-room";
import { gameView } from "../fixtures";
import { FakeEventSource } from "../../arbiter/__tests__/fake-event-source";

const BASE = "/api/public/tournaments/t1/online/games/g1";
let api: FakeApi;

beforeEach(() => {
  api = fakeApi();
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

describe("GameRoom — the seat revoked while the stream is open (finding 91)", () => {
  it("closes the stream for good, reads the game again and shows the no-seat explanation", async () => {
    api.once("GET", BASE, json(200, { game: gameView(), seat: "WHITE", chatEnabled: true }));
    api.on("GET", BASE, json(403, { error: "no seat", code: "NO_SEAT" }));
    api.on("GET", `${BASE}/chat`, json(200, { messages: [] }));
    renderDom(<GameRoom slugOrId="t1" gameId="g1" />);
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const source = FakeEventSource.instances[0];
    act(() => source.emit("open"));

    act(() => source.emit("revoked", { code: "NO_SEAT" }));
    expect(source.closed).toBe(true);
    await waitFor(() => expect(screen.getByText("online.play.unavailable.noSeat")).toBeTruthy());
    expect(api.sent("GET", BASE)).toHaveLength(2);
    // No reconnect: the closed stream is not replaced.
    await new Promise((r) => setTimeout(r, 50));
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
