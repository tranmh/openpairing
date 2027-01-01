"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeftRight } from "lucide-react";
import { buildKoRoundLabel } from "@/lib/knockout";
import { roundKeyOf, treeSections } from "@/lib/knockout/diagram-layout";
import type { BracketView, MatchView } from "@/lib/knockout/match-view";
import { BracketDiagram, DoubleBracketDiagram, PlayerSides } from "./bracket-diagram";

/** How this browser looks at one bracket: the rounds left out, the halves changed over. */
interface TreeView {
  hidden: string[];
  swap: boolean;
}

const CHANGED = "openpairing:ko-tree";
const storageKey = (tournamentId: string) => `openpairing.koTree.${tournamentId}`;

export function parseTreeView(stored: string): TreeView {
  try {
    const value = JSON.parse(stored) as Partial<TreeView> | null;
    return { hidden: Array.isArray(value?.hidden) ? value.hidden.filter((k) => typeof k === "string") : [], swap: value?.swap === true };
  } catch {
    return { hidden: [], swap: false };
  }
}

/** Kept in this browser, per tournament; nothing of it reaches the server. */
function useTreeView(tournamentId: string): [TreeView, (next: TreeView) => void] {
  const stored = useSyncExternalStore(
    (changed) => {
      window.addEventListener(CHANGED, changed);
      return () => window.removeEventListener(CHANGED, changed);
    },
    () => {
      try {
        return window.localStorage.getItem(storageKey(tournamentId)) ?? "";
      } catch {
        return "";
      }
    },
    () => "",
  );
  return [
    parseTreeView(stored),
    (next) => {
      try {
        window.localStorage.setItem(storageKey(tournamentId), JSON.stringify(next));
      } catch {
        // Private window: the view stays as it is.
      }
      window.dispatchEvent(new Event(CHANGED));
    },
  ];
}

const TEST_ID = {
  WINNER: "bracket-section-winner",
  LOSER: "bracket-section-loser",
  GRAND_FINAL: "bracket-section-grand-final",
  THIRD_PLACE: "bracket-section-third-place",
} as const;

/**
 * The whole bracket, of the arbiter and of the public page: one tree per
 * section, the match for third place under the final. Above it the rounds to
 * show or hide and, for a bracket drawn from both sides, the change of sides.
 * A double elimination is one drawing of both brackets, never from both sides.
 * Only this browser's view: no match, board or result changes.
 */
export function BracketTree({
  bracket,
  tournamentId,
  onSelect,
  players = false,
}: {
  bracket: BracketView;
  tournamentId: string;
  /** The sides are players of this tournament: their names open their statistics. */
  players?: boolean;
  onSelect?: (match: MatchView) => void;
}) {
  const t = useTranslations("knockout");
  const [view, setView] = useTreeView(tournamentId);
  const trees = treeSections(bracket);
  const rounds = trees.flatMap(({ section, third }) =>
    section.columns.map((column, i) => {
      const total = section.kind === "LOSER" && !bracket.double ? section.columns.length : bracket.winnerRounds;
      const label = (c: typeof column) => buildKoRoundLabel({ koBracketType: c.koBracketType, koRoundIndex: c.koRoundIndex, koTiebreakStage: null }, total, t, bracket.double);
      const withThird = third !== null && i === section.columns.length - 1;
      return { key: roundKeyOf(column), label: withThird ? `${label(column)} / ${label(third)}` : label(column) };
    }),
  );
  // A bracket that lost rounds since (a deleted round) never stands there empty.
  const known = view.hidden.filter((key) => rounds.some((r) => r.key === key));
  const hidden = new Set(known.length < rounds.length ? known : []);
  const toggle = (key: string) =>
    setView({ ...view, hidden: hidden.has(key) ? [...hidden].filter((k) => k !== key) : [...hidden, key] });
  const heading = {
    WINNER: t("bracketLabel.winners"),
    LOSER: t("bracketLabel.losers"),
    GRAND_FINAL: t("bracketLabel.grandFinal"),
    THIRD_PLACE: t("roundLabel.thirdPlace"),
  };
  const shown = trees.filter(({ section }) => section.columns.some((c) => !hidden.has(roundKeyOf(c))));
  const twoSided = trees.some((tree) => tree.twoSided);

  return (
    <PlayerSides.Provider value={players}>
      {(rounds.length > 1 || twoSided) && (
        <div className="ko-tree-tools print:hidden">
          {rounds.length > 1 && (
            <div role="group" aria-label={t("tree.rounds")} className="ko-tree-rounds">
              <span>{t("tree.rounds")}</span>
              {rounds.map((r) => {
                const on = !hidden.has(r.key);
                return (
                  <button
                    key={r.key}
                    type="button"
                    className={on ? "bg-btn acc sm" : "bg-btn ghost sm"}
                    disabled={on && hidden.size === rounds.length - 1}
                    aria-label={on ? t("tree.hide", { round: r.label }) : t("tree.show", { round: r.label })}
                    title={on ? t("tree.hide", { round: r.label }) : t("tree.show", { round: r.label })}
                    onClick={() => toggle(r.key)}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          )}
          {twoSided && (
            <button type="button" className="bg-btn ghost sm" onClick={() => setView({ hidden: [...hidden], swap: !view.swap })}>
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              {t("tree.swap")}
            </button>
          )}
        </div>
      )}
      {bracket.double && <DoubleBracketDiagram bracket={bracket} hidden={hidden} onSelect={onSelect} />}
      {!bracket.double && shown.map(({ section, third, twoSided: both }, i) => (
        <section
          key={section.kind}
          data-testid={TEST_ID[section.kind]}
          style={{ minWidth: 0, ...(i > 0 ? { borderTop: "1px solid var(--bg-rule)", paddingTop: 18, marginTop: 18 } : {}) }}
        >
          {trees.length > 1 && (
            <h3 className="bg-h3 acc" style={{ marginBottom: 10 }}>
              {heading[section.kind]}
            </h3>
          )}
          <BracketDiagram
            section={section}
            winnerRounds={bracket.winnerRounds}
            tree={{ hidden, third, twoSided: both, swap: view.swap }}
            onSelect={onSelect}
          />
        </section>
      ))}
    </PlayerSides.Provider>
  );
}
