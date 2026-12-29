import { PIECE_MARKUP, PIECE_VIEWBOX_SIZE, type PieceCode } from "./piece-paths";

/** The board colours, shared with the online play board (`online/play-board.tsx`). */
export const LIGHT = "#f0d9b5";
export const DARK = "#b58863";
export const HIGHLIGHT = "rgba(155, 199, 0, 0.45)";

const FEN_PIECES = new Set(["k", "q", "r", "b", "n", "p"]);

/**
 * Static SVG diagram of an arbitrary FEN position. Pure presentational
 * Server Component — no client JS, prints natively, deterministic across
 * environments (vendored vector pieces, no font dependence).
 *
 * Only the piece-placement field of the FEN is read; invalid rows render
 * as empty rather than throwing (live broadcast data is external input).
 */
export function FenDiagram({
  fen,
  size = 192,
  className,
  highlightSquares = [],
  ariaLabel,
}: {
  fen: string;
  size?: number | string;
  className?: string;
  /** Algebraic squares to tint, e.g. the last move's from/to ("e2", "e4"). */
  highlightSquares?: string[];
  ariaLabel?: string;
}) {
  const square = PIECE_VIEWBOX_SIZE;
  const board = 8 * square;

  // rank 8 at the top (SVG rank index 0), rank 1 at the bottom (index 7)
  const pieces: Array<{ code: PieceCode; file: number; rank: number }> = [];
  const rows = (fen.trim().split(/\s+/)[0] ?? "").split("/").slice(0, 8);
  rows.forEach((row, rank) => {
    let file = 0;
    for (const ch of row) {
      if (file >= 8) break;
      if (/\d/.test(ch)) {
        file += Number.parseInt(ch, 10);
        continue;
      }
      if (FEN_PIECES.has(ch.toLowerCase())) {
        const color = ch === ch.toUpperCase() ? "w" : "b";
        pieces.push({ code: `${color}${ch.toUpperCase()}` as PieceCode, file, rank });
      }
      file += 1;
    }
  });

  const highlights = highlightSquares
    .map((name) => {
      const file = name.charCodeAt(0) - 97; // 'a'
      const rankFromBottom = Number.parseInt(name[1] ?? "", 10) - 1;
      if (file < 0 || file > 7 || Number.isNaN(rankFromBottom) || rankFromBottom < 0 || rankFromBottom > 7) {
        return null;
      }
      return { file, rank: 7 - rankFromBottom };
    })
    .filter((x): x is { file: number; rank: number } => x !== null);

  return (
    <svg
      viewBox={`0 0 ${board} ${board}`}
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label={ariaLabel ?? fen.split(/\s+/)[0]}
    >
      {Array.from({ length: 64 }, (_, i) => {
        const file = i % 8;
        const rank = Math.floor(i / 8);
        return (
          <rect
            key={i}
            x={file * square}
            y={rank * square}
            width={square}
            height={square}
            fill={(file + rank) % 2 === 0 ? LIGHT : DARK}
          />
        );
      })}
      {highlights.map(({ file, rank }) => (
        <rect
          key={`hl-${file}-${rank}`}
          x={file * square}
          y={rank * square}
          width={square}
          height={square}
          fill={HIGHLIGHT}
        />
      ))}
      {pieces.map(({ code, file, rank }) => (
        <g
          key={`${code}-${file}-${rank}`}
          transform={`translate(${file * square}, ${rank * square})`}
          dangerouslySetInnerHTML={{ __html: PIECE_MARKUP[code] }}
        />
      ))}
    </svg>
  );
}
