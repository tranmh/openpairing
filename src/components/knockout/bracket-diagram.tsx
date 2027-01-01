import { createContext, useContext, type ReactNode } from "react";
import { PlayerName } from "@/components/pairing/player-card";
import { useTranslations } from "next-intl";
import { buildKoRoundLabel } from "@/lib/knockout";
import { BOX_TABLE, DIAGRAM, boxSize, fitTree, gameWidth, roundKeyOf, stripCount, treeLayout, type TreeLayout, type TreeOptions } from "@/lib/knockout/diagram-layout";
import { doubleTreeLayout } from "@/lib/knockout/double-elim-layout";
import type { BracketSection, BracketView, MatchCell, MatchOrigin, MatchView, MatchViewSide } from "@/lib/knockout/match-view";
import { columnHeads, headText, outcome } from "./match-table";
import { useGameFormat } from "@/components/match-format/game-format";
import { useHalves } from "./points";

/** Whether the sides are players of the tournament, whose names open their statistics (teams and places still open: no). */
export const PlayerSides = createContext(false);

/**
 * On paper no name is cut (group sheets): the font size, in points, at which a
 * name fits a field of this size in pixels. null = on screen, one line.
 */
export const FitNames = createContext<((name: string, width: number, height: number) => number) | null>(null);

/**
 * One section of a bracket as a tree: the rounds as columns, each match a box
 * with both names, its board on the outer side (a match of several games as its table:
 * a field per game in the colour of the pieces, then the total), lines to the match the winner plays
 * next, red ones to the match for third place. Read-only unless `onSelect` is given; then a match with both players
 * is a button. Scrolls sideways on a phone. No hooks but the texts (see
 * MatchTable). `tree`: the rounds on show and the sides (diagram-layout.ts).
 */
export function BracketDiagram({
  section,
  winnerRounds,
  tree = {},
  available = null,
  onSelect,
}: {
  section: BracketSection;
  winnerRounds: number;
  /** The width of the screen's free room, which the rounds then fill; null = their usual size. */
  available?: number | null;
  tree?: Omit<TreeOptions, "box" | "columnGap">;
  onSelect?: (match: MatchView) => void;
}) {
  const t = useTranslations("knockout");
  const natural = boxSize(tree.third ? [...section.columns, tree.third] : section.columns);
  const { box, columnGap } = fitTree(stripCount(section.columns, tree), natural, available);
  const layout = treeLayout(section.columns, { ...tree, box, columnGap });
  // The loser bracket counts its own rounds.
  const total = section.kind === "LOSER" ? Math.max(section.columns.length, 1) : winnerRounds;
  const labelOf = (column: { koBracketType: string; koRoundIndex: number }) =>
    buildKoRoundLabel({ koBracketType: column.koBracketType, koRoundIndex: column.koRoundIndex, koTiebreakStage: null }, total, t);
  return <TreeCanvas layout={layout} box={box} labelOf={labelOf} onSelect={onSelect} />;
}

/** A double elimination as one drawing: upper bracket, dotted line, lower bracket, the grand final to the right of both. */
export function DoubleBracketDiagram({
  bracket,
  hidden,
  available = null,
  onSelect,
}: {
  bracket: BracketView;
  hidden?: ReadonlySet<string>;
  available?: number | null;
  onSelect?: (match: MatchView) => void;
}) {
  const t = useTranslations("knockout");
  const natural = boxSize(bracket.sections.flatMap((s) => s.columns));
  const strips = (kind: BracketSection["kind"]) => bracket.sections.find((s) => s.kind === kind)?.columns.filter((c) => !hidden?.has(roundKeyOf(c))).length ?? 0;
  const { box, columnGap } = fitTree(Math.max(strips("WINNER"), strips("LOSER")) + strips("GRAND_FINAL"), natural, available);
  const layout = doubleTreeLayout(bracket, { hidden, box, columnGap });
  const labelOf = (column: { koBracketType: string; koRoundIndex: number }) =>
    buildKoRoundLabel({ koBracketType: column.koBracketType, koRoundIndex: column.koRoundIndex, koTiebreakStage: null }, bracket.winnerRounds, t, bracket.double);
  const originText = (origin: MatchOrigin) => {
    const name = labelOf({ koBracketType: origin.bracket, koRoundIndex: origin.round - 1 });
    return t(origin.outcome === "winner" ? "tree.winnerOf" : "tree.loserOf", {
      round: origin.match === null ? name : t("tree.matchNo", { round: name, n: origin.match }),
    });
  };
  return (
    <TreeCanvas layout={layout} box={box} labelOf={labelOf} originText={originText} onSelect={onSelect}>
      {layout.headings.map((h) => (
        <h3 key={h.kind} className="ko-tree-head" style={{ top: h.y }}>
          {t(h.kind === "WINNER" ? "bracketLabel.winners" : "bracketLabel.losers")}
        </h3>
      ))}
      {layout.dividerY !== null && <div className="ko-tree-divider" style={{ top: layout.dividerY }} role="separator" />}
    </TreeCanvas>
  );
}

function TreeCanvas({
  layout,
  box,
  labelOf,
  originText,
  onSelect,
  children,
}: {
  layout: TreeLayout;
  box: { width: number; height: number };
  labelOf: (column: { koBracketType: string; koRoundIndex: number }) => string;
  originText?: (origin: MatchOrigin) => string;
  onSelect?: (match: MatchView) => void;
  children?: ReactNode;
}) {
  const t = useTranslations("knockout");
  const tp = useTranslations("pairing");
  const tc = useTranslations("common");
  return (
    // Focusable, so that the keyboard can scroll it.
    <div className="ko-tree" tabIndex={0} role="group" aria-label={tp("bracketView")}>
      <div className="ko-tree-canvas" style={{ width: layout.width, height: layout.height }} dir="ltr">
        {children}
        <svg width={layout.width} height={layout.height} aria-hidden="true">
          {layout.lines.map((d) => (
            <path key={d} d={d} />
          ))}
          {layout.loserLines.map((d) => (
            <path key={d} className="loser" d={d} />
          ))}
        </svg>
        {layout.columns.map((column) => {
          const name = labelOf(column);
          const label = column.matches.some((m) => m.match.ifNeeded) ? `${name} (${t("tree.ifNeeded")})` : name;
          const boardRight = column.side === "right";
          return (
            <section key={column.key} aria-label={label}>
              <span className="ko-tree-br" style={{ left: column.x + (boardRight ? box.width : 0), top: column.captionY, width: DIAGRAM.boardWidth }}>
                <abbr title={tc("board")}>{tp("bd")}</abbr>
              </span>
              <div className="ko-tree-round" style={{ left: column.x + (boardRight ? 0 : DIAGRAM.boardWidth), top: column.captionY, width: box.width }}>
                {label}
              </div>
              {column.matches.map(({ match, x, y }) => (
                <div
                  key={match.key}
                  className="ko-tree-match"
                  style={{ left: x, top: y, height: box.height, width: DIAGRAM.boardWidth + box.width, flexDirection: boardRight ? "row-reverse" : undefined }}
                >
                  <span className="ko-tree-board" style={{ width: DIAGRAM.boardWidth }}>
                    {match.board !== null && (
                      <>
                        <span className="sr-only">{tc("board")} </span>
                        {match.board}
                      </>
                    )}
                  </span>
                  <Box match={match} originText={originText} onSelect={onSelect} />
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Box({ match, originText, onSelect }: { match: MatchView; originText?: (origin: MatchOrigin) => string; onSelect?: (match: MatchView) => void }) {
  const halves = useHalves();
  const className = `ko-tree-box ${match.status}`;
  // One game: its score says it all. Several: the match table.
  const table = match.cells.length > 1;
  const from = (i: 0 | 1) => {
    const origin = match.from?.[i];
    return origin && originText ? originText(origin) : undefined;
  };
  const rows = (
    <>
      {table && <Heads match={match} />}
      <Side side={match.a} from={from(0)} score={match.totalA} match={match} cells={table ? match.cells.map((c) => ({ cell: c, points: c.a, white: c.aIsWhite })) : null} />
      <Side side={match.b} from={from(1)} score={match.totalB} match={match} bye={match.bye} cells={table ? match.cells.map((c) => ({ cell: c, points: c.b, white: !c.aIsWhite })) : null} />
      {match.live && <span className="ko-tree-live">LIVE</span>}
    </>
  );
  if (onSelect && match.a && match.b && match.roundNumber !== null) {
    return (
      <div className={className}>
        {/* The whole box opens the match; the names in it lie above the button. */}
        <button
          type="button"
          className="ko-tree-hit"
          onClick={() => onSelect(match)}
          aria-label={`${match.a.name} – ${match.b.name}${match.totalA !== null ? `, ${halves(match.totalA)} : ${halves(match.totalB)}` : ""}`}
        />
        {rows}
      </div>
    );
  }
  return <div className={className}>{rows}</div>;
}

/** The headings over a box's fields: 1, 2, 3 …, the tiebreaks, the total. */
function Heads({ match }: { match: MatchView }) {
  const t = useTranslations("knockout");
  const ts = useTranslations("standings");
  const formatOf = useGameFormat();
  return (
    <span className="ko-tree-heads" style={{ height: BOX_TABLE.head }} aria-hidden="true">
      {columnHeads(match.cells).map((h, i) => (
        <span key={match.cells[i].pairingId} style={{ width: gameWidth(h.stage) }} title={[headText(h, t), formatOf(match.cells[i], true)].filter(Boolean).join(" · ")}>
          {headText(h, t)}
        </span>
      ))}
      <span style={{ width: BOX_TABLE.total }} title={ts("overall")}>{ts("overall")}</span>
    </span>
  );
}

function Side({
  side,
  from,
  score,
  match,
  cells,
  bye = false,
}: {
  side: MatchViewSide | null;
  /** A place still open: where its player comes from. */
  from?: string;
  score: number | null;
  match: MatchView;
  /** The side's games; null = only the score. */
  cells: { cell: MatchCell; points: number | null; white: boolean }[] | null;
  bye?: boolean;
}) {
  const t = useTranslations("knockout");
  const tp = useTranslations("pairing");
  const tr = useTranslations("reports");
  const halves = useHalves();
  const players = useContext(PlayerSides);
  const fit = useContext(FitNames);
  // The padding of the box and, without a table, the score beside the name.
  const width = cells ? BOX_TABLE.name - 14 : DIAGRAM.boxWidth - (score === null ? 18 : 44);
  const won = side !== null && side.id === match.winnerId;
  return (
    <span className={`ko-tree-side${cells ? " table" : ""}${won ? " won" : ""}${match.winnerId !== null && !won ? " out" : ""}`}>
      <span className={side || !from ? "ko-tree-name" : "ko-tree-name from"} title={side?.name ?? from} style={fit && side ? { fontSize: `${fit(side.name, width, DIAGRAM.boxHeight / 2 - 3)}pt` } : undefined}>
        {side ? <PlayerName id={players ? side.id : undefined} name={side.name} /> : from ?? (bye ? t("seeding.byeLabel") : "\u00a0")}
      </span>
      {cells?.map(({ cell, points, white }) => (
        <span key={cell.pairingId} className={`ko-game ${white ? "white" : "black"} ${outcome(points)}`} style={{ width: gameWidth(cell.stage) }}>
          <span aria-hidden="true">
            {halves(points)}
            {cell.forfeit && <sup>{t("table.forfeitMark")}</sup>}
          </span>
          <span className="sr-only">{` ${halves(points) || tr("progressKoOpen")} (${white ? tp("white") : tp("black")})`}</span>
        </span>
      ))}
      {cells ? (
        <span className="ko-tree-total" style={{ width: BOX_TABLE.total }}>{halves(score)}</span>
      ) : (
        score !== null && <span className="ko-tree-score">{halves(score)}</span>
      )}
    </span>
  );
}
