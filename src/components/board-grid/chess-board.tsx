/**
 * Decorative starting-position chess board for the landing hero.
 * Renders 64 squares with Unicode pieces + a charcoal gradient overlay so
 * the right edge bleeds into the dark hero band.
 */
const STARTING_PIECES: Record<string, string> = {
  "0,0": "♜", "0,1": "♞", "0,2": "♝", "0,3": "♛",
  "0,4": "♚", "0,5": "♝", "0,6": "♞", "0,7": "♜",
  "1,0": "♟", "1,1": "♟", "1,2": "♟", "1,3": "♟",
  "1,4": "♟", "1,5": "♟", "1,6": "♟", "1,7": "♟",
  "6,0": "♙", "6,1": "♙", "6,2": "♙", "6,3": "♙",
  "6,4": "♙", "6,5": "♙", "6,6": "♙", "6,7": "♙",
  "7,0": "♖", "7,1": "♘", "7,2": "♗", "7,3": "♕",
  "7,4": "♔", "7,5": "♗", "7,6": "♘", "7,7": "♖",
};

export function ChessBoard({ moveLine }: { moveLine?: string }) {
  const squares: React.ReactNode[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const dark = (r + c) % 2 === 1;
      const piece = STARTING_PIECES[`${r},${c}`];
      squares.push(
        <div
          key={`${r}-${c}`}
          style={{
            background: dark ? "#dcd4c0" : "#efeae0",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "2.375rem",
            color: "var(--bg-ink)",
          }}
        >
          {piece}
        </div>,
      );
    }
  }
  return (
    <div
      aria-hidden="true"
      style={{
        position: "relative",
        background: "var(--bg-bg2)",
        overflow: "hidden",
        height: "100%",
        minHeight: 360,
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "grid",
          gridTemplateColumns: "repeat(8, 1fr)",
          gridTemplateRows: "repeat(8, 1fr)",
        }}
      >
        {squares}
      </div>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "linear-gradient(90deg, var(--bg-dark), transparent 30%)",
        }}
      />
      {moveLine && (
        <div
          style={{
            position: "absolute",
            top: 18,
            right: 22,
            fontFamily: "var(--bg-mono)",
            fontSize: "0.6875rem",
            color: "var(--bg-ink2)",
            letterSpacing: ".08em",
            background: "rgba(245,241,230,.85)",
            padding: "4px 8px",
          }}
        >
          {moveLine}
        </div>
      )}
    </div>
  );
}
