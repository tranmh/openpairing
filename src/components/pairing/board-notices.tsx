"use client";

import { useTranslations } from "next-intl";
import { boardNotices } from "@/lib/pairing/boards";

/** Player id → their fixed board. */
export type FixedBoardMap = Record<string, number>;

/**
 * What the director has to decide about the round's fixed boards: two players
 * with different ones meet, or a table is not on the fixed board of a player
 * at it. Each offers the boards in question. Nothing to decide: nothing shown.
 */
export function BoardNotices({
  rows,
  fixedBoards,
  onMove,
}: {
  rows: Parameters<typeof boardNotices>[0];
  fixedBoards: FixedBoardMap;
  onMove: (pairingId: string, board: number) => unknown;
}) {
  const t = useTranslations("pairing");
  const notices = boardNotices(rows, new Map(Object.entries(fixedBoards)));
  if (notices.length === 0) return null;
  return (
    <ul className="bg-panel warn print:hidden" style={{ padding: "8px 16px", fontSize: "0.8125rem", margin: 0, listStyle: "none", display: "grid", gap: 6 }}>
      {notices.map((n) => (
        <li key={n.pairingId} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <span>
            {n.kind === "conflict"
              ? t("board.conflict", { a: n.fixed[0].name, boardA: n.fixed[0].board, b: n.fixed[1].name, boardB: n.fixed[1].board, board: n.board })
              : t("board.elsewhere", { name: n.fixed[0].name, fixed: n.fixed[0].board, board: n.board })}
          </span>
          {[...new Set(n.fixed.map((f) => f.board))]
            .filter((b) => b !== n.board)
            .map((b) => (
              <button key={b} type="button" className="bg-btn ghost sm" onClick={() => void onMove(n.pairingId, b)}>
                {t("board.use", { board: b })}
              </button>
            ))}
        </li>
      ))}
    </ul>
  );
}
