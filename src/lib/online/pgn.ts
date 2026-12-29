// An online game as PGN (with %clk), the form the broadcast viewer, the kiosk
// and the PGN download read. On chessops, like `broadcast/parse.ts`.

import { ChildNode, defaultGame, emptyHeaders, makeComment, makePgn, type PgnNodeData } from "chessops/pgn";
import { resultTag } from "./outcome";
import { isChess960Start, replay } from "./rules";
import type { OnlineResult } from "./types";

export interface PgnInput {
  startFen: string;
  moves: readonly string[];
  /** The mover's remaining milliseconds after each move. */
  clocks: readonly number[];
  result: OnlineResult | null;
  event: string;
  round: number;
  board: number;
  white: string;
  black: string;
  /** "900+10": base seconds + increment seconds. */
  timeControl: string;
  date: Date;
}

const pad = (n: number): string => String(n).padStart(2, "0");

export function buildPgn(input: PgnInput): string {
  const game = defaultGame<PgnNodeData>(emptyHeaders);
  const tag = resultTag(input.result);
  const d = input.date;
  game.headers.set("Event", input.event);
  game.headers.set("Site", "Online");
  game.headers.set("Date", `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`);
  game.headers.set("Round", `${input.round}.${input.board}`);
  game.headers.set("Board", String(input.board));
  game.headers.set("White", input.white);
  game.headers.set("Black", input.black);
  game.headers.set("Result", tag);
  game.headers.set("TimeControl", input.timeControl);
  if (isChess960Start(input.startFen)) {
    game.headers.set("Variant", "Chess960");
    game.headers.set("SetUp", "1");
    game.headers.set("FEN", input.startFen);
  }

  const replayed = replay(input.startFen, input.moves);
  let node: { children: ChildNode<PgnNodeData>[] } = game.moves;
  (replayed?.plies ?? []).forEach((ply, index) => {
    const clockMs = input.clocks[index];
    const child = new ChildNode<PgnNodeData>({
      san: ply.san,
      comments: clockMs === undefined ? undefined : [makeComment({ clock: Math.floor(clockMs / 1000) })],
    });
    node.children.push(child);
    node = child;
  });
  return makePgn(game);
}
