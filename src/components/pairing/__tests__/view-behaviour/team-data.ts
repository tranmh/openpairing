/**
 * Team rounds for the TeamPairingsView behaviour tests: two teams of two
 * boards (Alpha: Anna, Arne; Bravo: Bert, Berta). Board 1: white is home;
 * board 2: black is home (colours alternate by board).
 */
import { player } from "./builders";

export const ANNA = player("a1", "Anna", 2100, 1);
export const ARNE = player("a2", "Arne", 2000, 2);
export const BERT = player("b1", "Bert", 1900, 3);
export const BERTA = player("b2", "Berta", 1800, 4);
export const ALPHA = {
  id: "tA",
  name: "Alpha",
  shortName: null,
  members: [
    { boardNumber: 1, player: ANNA },
    { boardNumber: 2, player: ARNE },
  ],
};
export const BRAVO = {
  id: "tB",
  name: "Bravo",
  shortName: null,
  members: [
    { boardNumber: 1, player: BERT },
    { boardNumber: 2, player: BERTA },
  ],
};

export interface BoardOpts {
  board1?: string;
  board2?: string;
  status?: string;
  chess960Sp?: number | null;
  boardSp?: number | null;
}

/** One team round: Alpha (home) vs Bravo. */
export function teamRound(roundNumber: number, opts: BoardOpts = {}) {
  return {
    id: `r${roundNumber}`,
    roundNumber,
    status: opts.status ?? "PAIRED",
    chess960Sp: opts.chess960Sp ?? null,
    teamPairings: [
      {
        id: `tp${roundNumber}`,
        homeScore: 0,
        awayScore: 0,
        homeTeam: ALPHA,
        awayTeam: BRAVO,
        boardPairings: [
          {
            id: `bp${roundNumber}-1`,
            boardNumber: 1,
            result: opts.board1 ?? "NOT_PLAYED",
            whitePlayer: ANNA,
            blackPlayer: BERT,
            whiteIsHome: true,
            chess960Sp: opts.boardSp ?? null,
          },
          {
            id: `bp${roundNumber}-2`,
            boardNumber: 2,
            result: opts.board2 ?? "NOT_PLAYED",
            whitePlayer: BERTA,
            blackPlayer: ARNE,
            whiteIsHome: false,
            chess960Sp: opts.boardSp ?? null,
          },
        ],
      },
    ],
    teamScoresBefore: { tA: roundNumber - 1, tB: 0 },
  };
}

export const summary = (roundNumber: number, status: string) => ({ id: `r${roundNumber}`, roundNumber, status });
