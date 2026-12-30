// @vitest-environment happy-dom
/** Swiss encounters in the blocks of a knockout match (`EncounterList`, through `PairingsTable`). */
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { PairingsTable } from "../../pairings-table";
import { encounterCellId } from "../../result-entry";
import type { PairingData } from "../../pairing-types";
import type { EncounterConfig } from "@/lib/encounter/config";
import { renderDom, screen } from "@/test/dom";

const config = (o: Partial<EncounterConfig> = {}): EncounterConfig => ({
  games: 3, mode: "BEST_OF", drawsAllowed: true, points: { win: 1, draw: 0.5, loss: 0 }, scoring: "GAMES", ...o,
});
const LABELS = { bd: "", white: "", result: "", black: "", bye: "", group: "", swapColors: "", scoreBefore: "" };
const player = (id: string, name: string) => ({ id, name });
const pairing = (id: string, encounterResults: string[] | null, black: string | null = "Bert") =>
  ({ id, boardNumber: 1, result: black ? "NOT_PLAYED" : "BYE", encounterResults, whitePlayer: player(`${id}w`, "Anna"), blackPlayer: black && player(`${id}b`, black) }) as unknown as PairingData;

function show(pairings: PairingData[], c: EncounterConfig | null, o: { status?: string; readOnly?: boolean } = {}) {
  const onResultChange = vi.fn();
  const view = renderDom(
    <PairingsTable pairings={pairings} status={o.status ?? "PAIRED"} sortingDisplay="NATIONAL_RATING" readOnly={o.readOnly} onResultChange={onResultChange} labels={LABELS} encounter={c} />,
  );
  return { ...view, onResultChange };
}
const rows = () =>
  Array.from(document.querySelectorAll(".ko-block-game")).map((g) => {
    const [left, right] = Array.from(g.querySelectorAll(".ko-bar")).map((b) => (b.classList.contains("white") ? "□" : "■"));
    return `${left} ${g.querySelector(".ko-block-result")?.textContent} ${right}`;
  });
const selects = () => screen.queryAllByRole("combobox");

describe("EncounterList", () => {
  beforeEach(() => window.localStorage.clear());

  it("results read from the left whatever the colours; a decided best of drops its last game", () => {
    show([pairing("p1", ["WHITE_WIN", "WHITE_WIN", "NOT_PLAYED"])], config(), { readOnly: true });
    expect(rows()).toEqual(["□ 1 - 0 ■", "■ 1 - 0 □"]);
    expect(selects()).toHaveLength(0);
    expect(screen.getAllByText("Anna")).toHaveLength(1);
    expect(document.querySelector(".ko-block-total")?.textContent).toContain("2 : 0");
  });

  it("all games stand there from the start; a fixed number is played out", () => {
    const first = show([pairing("p1", null)], config());
    expect(selects()).toHaveLength(3);
    first.unmount();
    show([pairing("p1", ["WHITE_WIN", "WHITE_WIN", "NOT_PLAYED"])], config({ mode: "FIXED_GAMES" }));
    expect(selects()).toHaveLength(3);
  });

  it("a choice names the single game; no draw is offered when they are off", async () => {
    const { user, onResultChange } = show([pairing("p1", ["WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED"])], config({ drawsAllowed: false }));
    await user.click(selects()[1]);
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).not.toContain("½ - ½");
    await user.click(screen.getByRole("option", { name: "0 - 1" }));
    expect(onResultChange).toHaveBeenCalledWith(encounterCellId("p1", 2), "BLACK_WIN");
  });

  it("keys: match by match, or game 1 of every match first", async () => {
    const two = () => [pairing("p1", null), pairing("p2", null)];
    const byMatch = show(two(), config());
    await byMatch.user.keyboard("10");
    expect(byMatch.onResultChange.mock.calls).toEqual([["p1#1", "WHITE_WIN"], ["p1#2", "BLACK_WIN"]]);
    await byMatch.user.click(screen.getByRole("button", { name: /quickEntry.byGame/ }));
    byMatch.unmount();
    // The choice is remembered.
    const byGame = show(two(), config());
    await byGame.user.keyboard("102");
    expect(byGame.onResultChange.mock.calls).toEqual([["p1#1", "WHITE_WIN"], ["p2#1", "BLACK_WIN"], ["p1#2", "DRAW"]]);
  });

  it("a decided match is left for the next one, although its last game was next", async () => {
    const entered: string[] = [];
    function Live() {
      const [games, setGames] = useState<Record<string, string[]>>({ p1: ["NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"], p2: ["NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"] });
      return (
        <PairingsTable
          pairings={[pairing("p1", games.p1), pairing("p2", games.p2)]} status="PAIRED" sortingDisplay="NATIONAL_RATING" labels={LABELS} encounter={config()}
          onResultChange={(cell, result) => {
            entered.push(cell);
            const [id, n] = cell.split("#");
            setGames((all) => ({ ...all, [id]: all[id].map((g, i) => (i === Number(n) - 1 ? result : g)) }));
          }}
        />
      );
    }
    const { user } = renderDom(<Live />);
    await user.keyboard("1100");
    expect(entered).toEqual(["p1#1", "p1#2", "p2#1", "p2#2"]);
  });

  it("a completed round is not editable", () => {
    show([pairing("p1", ["WHITE_WIN", "BLACK_WIN", "WHITE_WIN"])], config(), { status: "COMPLETED" });
    expect(selects()).toHaveLength(0);
    expect(rows()).toEqual(["□ 1 - 0 ■", "■ 0 - 1 □", "□ 1 - 0 ■"]);
  });

  it.each([[config(), "2 (bye)"], [config({ scoring: "MATCH" }), "1 (bye)"], [null, "1 (bye)"]])("a bye shows the points it counts (%#)", (encounter, text) => {
    show([pairing("p1", null, null)], encounter);
    expect(screen.getByText(text)).toBeTruthy();
  });
});
