// @vitest-environment happy-dom
/** The knockout round list: a block per match, results always read player A : player B. */
import { describe, expect, it, vi } from "vitest";
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
import { matchViews, type MatchViewRound } from "@/lib/knockout/match-view";
import { renderDom, screen } from "@/test/dom";
import type { KoPairingData } from "../../ko-bracket-logic";
import { KoMatchList, type KoMatchActions } from "../../ko-match-list";

const A = { id: "a", name: "Spieler A", startingRank: 1, seed: 1 };
const B = { id: "b", name: "Spieler B", startingRank: 2, seed: 2 };

function mount(results: string[], armageddon?: string, actions?: Partial<KoMatchActions>) {
  const game = (id: string, n: number, result: string, aWhite: boolean) => ({ id, boardNumber: 1, result, koBracketSlot: 1, koMatchNumber: n, whitePlayer: aWhite ? A : B, blackPlayer: aWhite ? B : A });
  const rounds = [results.map((r, i) => game(`g${i + 1}`, i + 1, r, i % 2 === 0)), ...(armageddon ? [[game("arm", 1, armageddon, false)]] : [])];
  const chain = rounds.map((games, i) => ({
    roundNumber: i + 1, status: "IN_PROGRESS", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: i ? "ARMAGEDDON" : null, koParentRoundNumber: i ? 1 : null, koManualResolutions: null,
    games: games.map((g) => ({ ...g, white: g.whitePlayer, black: g.blackPlayer })),
  })) as MatchViewRound[];
  return renderDom(
    <KoMatchList
      matches={matchViews(chain)}
      pairingOf={(id) => rounds.flat().find((g) => g.id === id) as KoPairingData | undefined}
      roundStatus={() => "IN_PROGRESS"}
      chess960Game={false}
      actions={actions as KoMatchActions | undefined}
    />,
  );
}
/** Per game: left bar, result, right bar. */
const rows = () =>
  Array.from(document.querySelectorAll(".ko-block-game")).map((g) => {
    const [left, right] = Array.from(g.querySelectorAll(".ko-bar")).map((b) => (b.classList.contains("white") ? "□" : "■"));
    return `${left} ${g.querySelector(".ko-block-result")?.textContent} ${right}`;
  });

describe("KoMatchList", () => {
  it("3:0: three games, no fourth; names and board once", () => {
    mount(["WHITE_WIN", "BLACK_WIN", "WHITE_WIN", "NOT_PLAYED"]);
    expect(rows()).toEqual(["□ 1 - 0 ■", "■ 1 - 0 □", "□ 1 - 0 ■"]);
    expect(screen.getAllByText("Spieler A")).toHaveLength(1);
  });

  it("2:2: the open Armageddon with player A on black", () => {
    mount(["WHITE_WIN", "BLACK_WIN", "BLACK_WIN", "WHITE_WIN"], "NOT_PLAYED");
    expect(rows()).toEqual(["□ 1 - 0 ■", "■ 1 - 0 □", "□ 0 - 1 ■", "■ 0 - 1 □", "■ – □"]);
  });

  it("all games stand there from the start; a drawn Armageddon reads ½ for White, 1 for Black", () => {
    mount(["WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"]);
    expect(rows()).toEqual(["□ 1 - 0 ■", "■ – □", "□ – ■", "■ – □"]);
    document.body.innerHTML = "";
    mount(["WHITE_WIN", "BLACK_WIN", "BLACK_WIN", "WHITE_WIN"], "DRAW");
    expect(rows().at(-1)).toBe("■ 1 - ½ □");
  });

  it("the keys enter for the player on the left whatever the colours", async () => {
    const enterResult = vi.fn();
    const { user } = mount(["WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"], undefined, { enterResult });
    await user.keyboard("1");
    // Game 2: player A has Black, so A's win is stored as a win for Black.
    expect(enterResult).toHaveBeenCalledWith(1, "g2", "BLACK_WIN");
  });
});
