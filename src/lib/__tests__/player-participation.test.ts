// src/lib/__tests__/player-participation.test.ts
import { describe, it, expect } from "vitest";
import { selectReportedPlayers } from "../player-participation";

const p = (id: string, active?: boolean) => ({ id, active });
const g = (whitePlayerId: string | null, blackPlayerId: string | null) => ({
  whitePlayerId,
  blackPlayerId,
});

describe("selectReportedPlayers", () => {
  it("keeps every active player, paired or not", () => {
    const players = [p("a", true), p("b", true)];
    expect(selectReportedPlayers(players, [])).toEqual(players);
  });

  it("treats an absent active flag as active", () => {
    const players = [p("a"), p("b")];
    expect(selectReportedPlayers(players, [])).toEqual(players);
  });

  it("keeps a withdrawn player who played as white or black", () => {
    const players = [p("a", true), p("w1", false), p("w2", false)];
    const games = [g("w1", "a"), g("a", "w2")];
    expect(selectReportedPlayers(players, games).map((x) => x.id)).toEqual([
      "a",
      "w1",
      "w2",
    ]);
  });

  it("keeps a withdrawn player whose only pairing was a bye", () => {
    const players = [p("a", true), p("w", false)];
    expect(
      selectReportedPlayers(players, [g("w", null)]).map((x) => x.id),
    ).toEqual(["a", "w"]);
  });

  it("drops a withdrawn player who was never paired", () => {
    const players = [p("a", true), p("ghost", false), p("b", true)];
    expect(
      selectReportedPlayers(players, [g("a", "b")]).map((x) => x.id),
    ).toEqual(["a", "b"]);
  });

  it("preserves input order", () => {
    const players = [p("c", false), p("a", true), p("b", false)];
    const games = [g("b", "a"), g("c", "a")];
    expect(selectReportedPlayers(players, games).map((x) => x.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("accepts any iterable of games", () => {
    function* games() {
      yield g("w", "a");
    }
    expect(
      selectReportedPlayers([p("a", true), p("w", false)], games()).map(
        (x) => x.id,
      ),
    ).toEqual(["a", "w"]);
  });
});
