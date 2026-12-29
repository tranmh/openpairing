"use client";

// The interactive board of an online game (docs/plans/online-play.md, UI).
// Controlled: it shows a derived `BoardView` and calls `onMove(uci)`; the
// parent applies the move. Click-to-move, pointer drag (mouse, pen, touch),
// keyboard (roving tabindex over a grid of squares), promotion picker. Our
// own component on the vendored piece set — `chessground` is GPL-3.0.

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { DARK, HIGHLIGHT, LIGHT } from "@/components/chess960/fen-diagram";
import { PIECE_MARKUP, PIECE_VIEWBOX_SIZE } from "@/components/chess960/piece-paths";
import {
  isLegalTarget,
  needsPromotion,
  PROMOTION_PIECES,
  uciFor,
  type BoardPieceCode,
  type BoardView,
  type PromotionPiece,
} from "@/lib/online/board-view";
import type { Seat } from "@/lib/online/types";

const SELECTED = "rgba(20, 85, 30, 0.5)";
const TARGET = "rgba(20, 85, 30, 0.5)";
const CHECK = "radial-gradient(ellipse at center, rgba(255, 0, 0, 1) 0%, rgba(231, 0, 0, 1) 25%, rgba(169, 0, 0, 0) 89%, rgba(158, 0, 0, 0) 100%)";
const FILES = "abcdefgh";
/** How far (px) a pointer travels before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

/** The squares as rows on screen, top row first: White sees rank 8 on top, Black rank 1. */
export function boardRows(orientation: Seat): string[][] {
  const ranks = orientation === "WHITE" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  const files = orientation === "WHITE" ? FILES.split("") : FILES.split("").reverse();
  return ranks.map((rank) => files.map((file) => `${file}${rank}`));
}

const isLight = (square: string) => (FILES.indexOf(square[0]) + Number(square[1])) % 2 === 1;

function PieceSvg({ code, className, style }: { code: BoardPieceCode; className?: string; style?: CSSProperties }) {
  return (
    <svg
      viewBox={`0 0 ${PIECE_VIEWBOX_SIZE} ${PIECE_VIEWBOX_SIZE}`}
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: PIECE_MARKUP[code] }}
    />
  );
}

export interface PlayBoardProps {
  view: BoardView;
  /** The side at the bottom. */
  orientation: Seat;
  /** Called with the move in UCI; omitted: the board is read-only. */
  onMove?: (uci: string) => void;
  /** The accessible name of the board. */
  label: string;
}

interface DragStart {
  from: string;
  pointerId: number;
  x: number;
  y: number;
  active: boolean;
}

export function PlayBoard({ view, orientation, onMove, label }: PlayBoardProps) {
  const t = useTranslations("online.play");
  const rows = boardRows(orientation);
  const [selected, setSelected] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [drag, setDrag] = useState<{ from: string; x: number; y: number; size: number } | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragStart = useRef<DragStart | null>(null);
  const suppressClick = useRef(false);

  const interactive = !!onMove;
  // A selection or a pending promotion that the position no longer allows is dropped.
  const active = interactive && selected && view.targets[selected] ? selected : null;
  const pendingPromotion =
    interactive && promotion && isLegalTarget(view, promotion.from, promotion.to) ? promotion : null;
  const focusSquare = focused ?? rows[7][0];
  const shownFrom = drag?.from ?? active;
  const targets = new Set(shownFrom ? view.targets[shownFrom] ?? [] : []);
  const moverColor = view.toMove === "WHITE" ? "w" : "b";

  function attempt(from: string, to: string): void {
    setSelected(null);
    if (!onMove) return;
    if (needsPromotion(view, from, to)) {
      setPromotion({ from, to });
      return;
    }
    onMove(uciFor(from, to));
  }

  function choosePromotion(piece: PromotionPiece): void {
    if (!pendingPromotion || !onMove) return;
    setPromotion(null);
    onMove(uciFor(pendingPromotion.from, pendingPromotion.to, piece));
  }

  function activate(square: string): void {
    if (!interactive || pendingPromotion) return;
    if (active && isLegalTarget(view, active, square)) {
      attempt(active, square);
      return;
    }
    if (view.targets[square]) {
      setSelected(active === square ? null : square);
      return;
    }
    setSelected(null);
  }

  function onSquareClick(square: string): void {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    setFocused(square);
    activate(square);
  }

  function moveFocus(square: string, dRow: number, dCol: number): void {
    const row = rows.findIndex((r) => r.includes(square));
    const col = rows[row].indexOf(square);
    const next = rows[Math.min(7, Math.max(0, row + dRow))][Math.min(7, Math.max(0, col + dCol))];
    setFocused(next);
    cellRefs.current[next]?.focus();
  }

  function onSquareKeyDown(e: KeyboardEvent<HTMLDivElement>, square: string): void {
    switch (e.key) {
      case "ArrowUp":
        moveFocus(square, -1, 0);
        break;
      case "ArrowDown":
        moveFocus(square, 1, 0);
        break;
      case "ArrowLeft":
        moveFocus(square, 0, -1);
        break;
      case "ArrowRight":
        moveFocus(square, 0, 1);
        break;
      case "Enter":
      case " ":
        activate(square);
        break;
      case "Escape":
        setSelected(null);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  function squareAt(x: number, y: number): string | null {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    const col = Math.floor(((x - rect.left) / rect.width) * 8);
    const row = Math.floor(((y - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return rows[row][col];
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>): void {
    if (!interactive || pendingPromotion || (e.pointerType === "mouse" && e.button !== 0)) return;
    const square = (e.target as HTMLElement).closest<HTMLElement>("[data-square]")?.dataset.square;
    if (!square || !view.targets[square]) return;
    dragStart.current = { from: square, pointerId: e.pointerId, x: e.clientX, y: e.clientY, active: false };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>): void {
    const start = dragStart.current;
    if (!start || start.pointerId !== e.pointerId) return;
    if (!start.active) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_THRESHOLD) return;
      start.active = true;
      try {
        boardRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // No capture (an old browser): the drag still follows inside the board.
      }
      setSelected(start.from);
    }
    const size = (boardRef.current?.getBoundingClientRect().width ?? 0) / 8;
    setDrag({ from: start.from, x: e.clientX, y: e.clientY, size });
  }

  function endDrag(e: PointerEvent<HTMLDivElement>, drop: boolean): void {
    const start = dragStart.current;
    if (!start || start.pointerId !== e.pointerId) return;
    dragStart.current = null;
    if (!start.active) return;
    setDrag(null);
    // The click that follows a drag is not a second selection.
    suppressClick.current = true;
    const target = drop ? squareAt(e.clientX, e.clientY) : null;
    if (target && isLegalTarget(view, start.from, target)) attempt(start.from, target);
    else if (target !== start.from) setSelected(null);
  }

  return (
    <div className="relative w-full" dir="ltr">
      <div
        ref={boardRef}
        role="grid"
        aria-label={label}
        aria-readonly={!interactive || undefined}
        className="flex w-full select-none flex-col"
        style={{ touchAction: interactive ? "none" : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e, true)}
        onPointerCancel={(e) => endDrag(e, false)}
        data-testid="play-board"
        data-orientation={orientation}
      >
        {rows.map((row, r) => (
          <div role="row" key={r} className="flex w-full">
            {row.map((square, c) => {
              const piece = view.pieces[square];
              const light = isLight(square);
              const isTarget = targets.has(square);
              const isLast = view.lastMove?.from === square || view.lastMove?.to === square;
              const pieceName = piece ? t(`pieces.${piece}`) : t("emptySquare");
              return (
                <div
                  key={square}
                  ref={(el) => {
                    cellRefs.current[square] = el;
                  }}
                  role="gridcell"
                  data-square={square}
                  tabIndex={square === focusSquare ? 0 : -1}
                  aria-selected={square === shownFrom}
                  aria-label={
                    isTarget
                      ? t("squareTarget", { square, piece: pieceName })
                      : t("square", { square, piece: pieceName })
                  }
                  className="relative aspect-square flex-1 outline-none focus-visible:z-10 focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-sky-500"
                  style={{
                    background: light ? LIGHT : DARK,
                    cursor: interactive && (view.targets[square] || isTarget) ? "pointer" : undefined,
                  }}
                  onClick={() => onSquareClick(square)}
                  onKeyDown={(e) => onSquareKeyDown(e, square)}
                  onFocus={() => setFocused(square)}
                >
                  {isLast && <span aria-hidden="true" className="absolute inset-0" style={{ background: HIGHLIGHT }} />}
                  {square === shownFrom && (
                    <span aria-hidden="true" className="absolute inset-0" style={{ background: SELECTED }} />
                  )}
                  {view.checkSquare === square && (
                    <span aria-hidden="true" className="absolute inset-0" style={{ background: CHECK }} />
                  )}
                  {c === 0 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-[3%] top-[1%] text-[clamp(8px,1.6vw,12px)] font-semibold leading-none"
                      style={{ color: light ? DARK : LIGHT }}
                    >
                      {square[1]}
                    </span>
                  )}
                  {r === 7 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-[1%] right-[4%] text-[clamp(8px,1.6vw,12px)] font-semibold leading-none"
                      style={{ color: light ? DARK : LIGHT }}
                    >
                      {square[0]}
                    </span>
                  )}
                  {piece && (
                    <PieceSvg
                      code={piece}
                      className={`pointer-events-none absolute inset-0 h-full w-full ${drag?.from === square ? "opacity-30" : ""}`}
                    />
                  )}
                  {isTarget && (
                    <span
                      aria-hidden="true"
                      data-target="true"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center"
                    >
                      {piece ? (
                        <span className="h-full w-full rounded-full" style={{ boxShadow: `inset 0 0 0 0.35rem ${TARGET}` }} />
                      ) : (
                        <span className="h-[28%] w-[28%] rounded-full" style={{ background: TARGET }} />
                      )}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {drag && view.pieces[drag.from] && (
        <PieceSvg
          code={view.pieces[drag.from]}
          className="pointer-events-none fixed z-50"
          // The dragged piece follows the pointer; no transition (direct manipulation).
          style={{ left: drag.x - drag.size / 2, top: drag.y - drag.size / 2, width: drag.size, height: drag.size }}
        />
      )}

      {pendingPromotion && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("promotion.title")}
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/50 p-4"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setPromotion(null);
            }
          }}
        >
          <p className="rounded bg-background px-2 py-1 text-sm font-medium">{t("promotion.title")}</p>
          <div className="grid grid-cols-4 gap-2">
            {PROMOTION_PIECES.map((p, i) => (
              <button
                key={p}
                type="button"
                // The picker takes the focus: it is the only thing to answer now.
                autoFocus={i === 0}
                aria-label={t(`promotion.${p}`)}
                className="aspect-square w-14 rounded-md bg-background p-1 shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 sm:w-16"
                onClick={() => choosePromotion(p)}
              >
                <PieceSvg code={`${moverColor}${p.toUpperCase()}` as BoardPieceCode} className="h-full w-full" />
              </button>
            ))}
          </div>
          <button
            type="button"
            className="rounded bg-background px-3 py-1 text-sm underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2"
            onClick={() => setPromotion(null)}
          >
            {t("promotion.cancel")}
          </button>
        </div>
      )}
    </div>
  );
}
