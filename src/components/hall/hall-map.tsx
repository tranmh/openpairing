"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import type { HallItem, HallRoom } from "@/lib/hall/plan";

export type HallMark = "found" | "reported" | "double" | "selected";

/** One grid step: half a metre. */
export const STEP = 5;
const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/**
 * A room drawn to scale. `onMove`: pieces are dragged, or moved with the arrow
 * keys. `onPress`: a click or Enter on a piece.
 */
export function HallMap({
  room,
  marks,
  titles,
  onMove,
  onPress,
}: {
  room: HallRoom;
  /** By item id. */
  marks: ReadonlyMap<string, HallMark>;
  /** What a table says aloud and as a tooltip, by item id. */
  titles?: ReadonlyMap<string, string>;
  onMove?: (id: string, x: number, y: number) => void;
  onPress?: (item: HallItem) => void;
}) {
  const t = useTranslations("hallPlan");
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const point = (e: PointerEvent) => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  };
  const down = (e: PointerEvent<SVGGElement>, item: HallItem) => {
    if (!onMove) return;
    const p = point(e);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: item.id, dx: item.x - p.x, dy: item.y - p.y };
    onPress?.(item);
  };
  const move = (e: PointerEvent<SVGGElement>) => {
    const p = drag.current && point(e);
    if (!p || !drag.current) return;
    onMove?.(drag.current.id, clamp(Math.round(p.x + drag.current.dx), room.width), clamp(Math.round(p.y + drag.current.dy), room.height));
  };
  const key = (e: KeyboardEvent, item: HallItem) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return onPress?.(item);
    }
    const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
    if (!by || !onMove) return;
    e.preventDefault();
    onMove(item.id, clamp(item.x + by[0], room.width), clamp(item.y + by[1], room.height));
  };

  return (
    <svg ref={svg} className="hall-map" viewBox={`0 0 ${room.width} ${room.height}`} role="group" aria-label={room.name} data-testid="hall-map">
      {room.items.map((item) => {
        const mark = marks.get(item.id);
        const label = item.kind === "table" ? String(item.board ?? "–") : item.text?.trim() || (item.kind === "label" ? "…" : t(item.kind));
        const active = onPress !== undefined || onMove !== undefined;
        const size = Math.min(item.kind === "table" ? Infinity : 7, item.height * 0.75, (item.width / Math.max(1, label.length)) * 1.6);
        const title = titles?.get(item.id) ?? (item.kind === "table" ? t("tableNumber", { number: item.board ?? "–" }) : label);
        // The writing stays upright on a table turned upside down.
        const flip = item.rotation > 90 && item.rotation < 270;
        return (
          <g
            key={item.id}
            className={["hall-item", item.kind, mark ?? "", onMove ? "move" : active ? "press" : ""].join(" ")}
            transform={`translate(${item.x} ${item.y}) rotate(${item.rotation})`}
            data-board={item.board ?? undefined}
            data-mark={mark}
            {...(active
              ? { role: "button", tabIndex: 0, "aria-label": title, "aria-pressed": mark === "selected" || mark === "found", onKeyDown: (e: KeyboardEvent) => key(e, item) }
              : { role: "img", "aria-label": title })}
            {...(onMove ? { onPointerDown: (e: PointerEvent<SVGGElement>) => down(e, item), onPointerMove: move, onPointerUp: () => (drag.current = null), onPointerCancel: () => (drag.current = null) } : onPress ? { onClick: () => onPress(item) } : {})}
          >
            <title>{title}</title>
            <rect x={-item.width / 2} y={-item.height / 2} width={item.width} height={item.height} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={size} fontWeight={item.kind === "table" ? 700 : 400} transform={flip ? "rotate(180)" : undefined} style={{ pointerEvents: "none", userSelect: "none" }}>
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
