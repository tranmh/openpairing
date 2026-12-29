// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { renderDom, screen, waitFor } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { PortalOnlineGames } from "../../portal-online-games";

const MINE = "/api/public/tournaments/t1/online/mine";
let api: FakeApi;

beforeEach(() => {
  api = fakeApi();
});

const game = (over: Record<string, unknown>) => ({
  id: "g1",
  roundNumber: 2,
  boardNumber: 4,
  white: "Anna",
  black: "Ben",
  status: "ACTIVE",
  result: null,
  seat: "WHITE",
  ...over,
});

describe("PortalOnlineGames", () => {
  it("renders nothing when the tournament is not played online", async () => {
    api.on("GET", MINE, json(404, { error: "off" }));
    const { container } = renderDom(<PortalOnlineGames slugOrId="t1" />);
    await waitFor(() => expect(api.sent("GET", MINE)).toHaveLength(1));
    expect(container.innerHTML).toBe("");
  });

  it("shows the running game to play and the finished ones to replay", async () => {
    api.on(
      "GET",
      MINE,
      json(200, {
        games: [
          game({ id: "g3", roundNumber: 3 }),
          game({ id: "g1", roundNumber: 1, status: "FINISHED", result: "BLACK_WIN", seat: "BLACK" }),
        ],
      }),
    );
    renderDom(<PortalOnlineGames slugOrId="t1" />);
    const play = await screen.findByRole("link", { name: /online.portal.playNow/ });
    expect(play.getAttribute("href")).toBe("/public/tournaments/t1/play/g3");
    expect(screen.getByText(/"opponent":"Ben"/)).toBeTruthy();
    const replay = screen.getByRole("link", { name: "online.portal.replay" });
    expect(replay.getAttribute("href")).toBe("/public/tournaments/t1/play/g1");
    expect(screen.getByText("0-1")).toBeTruthy();
    expect(screen.getByText(/"opponent":"Anna"/)).toBeTruthy();
  });
});
