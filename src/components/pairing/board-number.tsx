"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

const BADGE = {
  background: "var(--bg-accent)",
  color: "var(--bg-inv)",
  padding: "2px 6px",
  display: "inline-block",
  minWidth: 22,
  textAlign: "center",
} as const;

/**
 * The board badge of a pairing row. With `onMove` it is a button that opens a
 * number field in its place (Enter saves, Escape leaves); a board already
 * taken changes places with this one on the server.
 */
export function BoardNumber({ board, onMove }: { board: number; onMove?: (board: number) => unknown }) {
  const t = useTranslations("pairing");
  const [draft, setDraft] = useState<string | null>(null);

  if (!onMove) return <span className="rank" style={BADGE}>{board}</span>;
  if (draft === null) {
    return (
      <button
        type="button"
        className="rank"
        style={{ ...BADGE, border: 0, cursor: "pointer", font: "inherit" }}
        title={t("board.changeLabel", { board })}
        aria-label={t("board.changeLabel", { board })}
        onClick={() => setDraft(String(board))}
      >
        {board}
      </button>
    );
  }
  const save = () => {
    const next = Number(draft);
    setDraft(null);
    if (Number.isInteger(next) && next >= 1 && next <= 9999 && next !== board) void onMove(next);
  };
  return (
    <input
      type="number"
      min={1}
      max={9999}
      autoFocus
      value={draft}
      aria-label={t("board.changeLabel", { board })}
      style={{ width: 58, padding: "2px 4px", border: "1px solid var(--bg-accent)", background: "var(--bg-surface)", font: "inherit" }}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          setDraft(null);
        }
      }}
    />
  );
}
