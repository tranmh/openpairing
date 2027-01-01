"use client";

import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";

/** What a digit enters: 1 = the player on the left wins, 0 = the one on the right, 2 or 5 = a draw. */
const RESULT_OF_KEY: Record<string, "WHITE_WIN" | "BLACK_WIN" | "DRAW"> = {
  "1": "WHITE_WIN",
  "0": "BLACK_WIN",
  "2": "DRAW",
  "5": "DRAW",
};

const FIELD = "[data-quick-result]:not([disabled]):not([data-disabled])";
const FRAME = "[data-quick-results]";
/** How long after a key the focus still follows a list that changes. */
const FOLLOW_MS = 4000;
/** Where digits belong to something else: typing, an open menu. */
const TYPING = "input, textarea, select, [contenteditable='true'], [role='listbox'], [role='menu']";

/**
 * The order of the jumps in matches of several games: every game of a match,
 * then the next match; or game 1 of every match, then game 2.
 */
export type QuickOrder = "match" | "game";
const ORDERS: readonly QuickOrder[] = ["match", "game"];
const ORDER_KEY = "openpairing.quickEntryOrder";
const ORDER_CHANGED = "openpairing:quick-entry-order";

function readOrder(): QuickOrder {
  try {
    return window.localStorage.getItem(ORDER_KEY) === "game" ? "game" : "match";
  } catch {
    return "match";
  }
}

/** The arbiter's choice, kept in this browser. */
function useQuickOrder(): [QuickOrder, (order: QuickOrder) => void] {
  const order = useSyncExternalStore(
    (changed) => {
      window.addEventListener(ORDER_CHANGED, changed);
      return () => window.removeEventListener(ORDER_CHANGED, changed);
    },
    readOrder,
    () => "match" as const,
  );
  return [
    order,
    (next) => {
      try {
        window.localStorage.setItem(ORDER_KEY, next);
      } catch {
        // Private window: the order stays as it is.
      }
      window.dispatchEvent(new Event(ORDER_CHANGED));
    },
  ];
}

export function quickResultOf(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">) {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  return RESULT_OF_KEY[event.key] ?? null;
}

/** The menus or dialogs that are open: a closed one may stay in the page, hidden. */
function opened(selector: string): Element[] {
  return Array.from(document.querySelectorAll(selector)).filter((el) => !el.closest("[hidden], [data-closed]"));
}

/** The frame's fields in the order of the jumps. */
function fieldsOf(list: Element | null): HTMLElement[] {
  const fields = Array.from(list?.querySelectorAll<HTMLElement>(FIELD) ?? []);
  if (list?.getAttribute("data-quick-results") !== "game") return fields;
  const game = (f: HTMLElement) => Number(f.dataset.quickGame ?? 1);
  return fields.sort((a, b) => game(a) - game(b)); // stable: the matches keep their order
}

/** The next open field after `field`, from the end back to the first; without `field` the first. */
function nextOpen(list: Element | null, field?: HTMLElement): HTMLElement | undefined {
  const fields = fieldsOf(list);
  const after = field ? fields.slice(fields.indexOf(field) + 1) : [];
  return [...after, ...fields].find((f) => f !== field && f.dataset.quickResult === "open");
}

/** From an open game to the next open one; from a game with a result just to the next. */
function nextField(list: Element | null, field: HTMLElement): HTMLElement | undefined {
  if (field.dataset.quickResult === "open") return nextOpen(list, field);
  const fields = fieldsOf(list);
  return fields[fields.indexOf(field) + 1];
}

/**
 * Props of a result field (the select's trigger) that takes the digits of
 * `QuickResults`: the result is entered as read from the left, then the focus
 * goes to the next field. Capture phase: the select would otherwise take a
 * digit as the first letter of an option. `game`: which game of its match.
 */
export function quickResultProps(result: string, enter: (result: string) => void, { drawsAllowed = true, game = 1 } = {}) {
  return {
    "data-quick-result": result === "NOT_PLAYED" ? "open" : "entered",
    ...(game > 1 ? { "data-quick-game": game } : {}),
    onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
      const next = quickResultOf(event);
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (next === "DRAW" && !drawsAllowed) return;
      const field = event.currentTarget;
      const list = field.closest(FRAME);
      const target = nextField(list, field);
      target?.focus();
      if (next !== result) enter(next);
    },
  };
}

/**
 * The frame around a list of result fields. While `enabled`, the digits work
 * wherever the focus is on the page (not while typing or behind a dialog):
 * they go to the marked field, the next open game. `severalGames` offers the
 * order of the jumps. `enabled: false` (read only, a completed round) shows
 * the list alone.
 */
export function QuickResults({ enabled, severalGames = false, children }: { enabled: boolean; severalGames?: boolean; children: ReactNode }) {
  const t = useTranslations("pairing");
  const frame = useRef<HTMLDivElement>(null);
  /** The field that took the last digit, and when. */
  const last = useRef<{ field: HTMLElement; at: number } | null>(null);
  const [order, setOrder] = useQuickOrder();

  // The next open game is marked; the results change with every render.
  useEffect(() => {
    const root = frame.current;
    if (!root) return;
    const next = enabled ? nextOpen(root) : undefined;
    root.querySelectorAll("[data-quick-next]").forEach((f) => f !== next && f.removeAttribute("data-quick-next"));
    next?.setAttribute("data-quick-next", "");
    // The entered result may have decided the match (the game that was next is
    // gone: on to the next match) or levelled it (its tiebreak appears).
    const from = last.current;
    const active = document.activeElement;
    if (enabled && from?.field.isConnected && Date.now() - from.at < FOLLOW_MS && (active === document.body || active === from.field)) {
      nextOpen(root, from.field)?.focus();
    }
  });

  useEffect(() => {
    if (!enabled) return;
    function onKeyDown(event: globalThis.KeyboardEvent) {
      const root = frame.current;
      const target = event.target instanceof Element ? event.target : null;
      if (!root || event.defaultPrevented || event.repeat || quickResultOf(event) === null) return;
      if (target?.closest(TYPING) || opened("[role='listbox']").length > 0) return;
      const dialogs = opened("[role='dialog'], [role='alertdialog']");
      if (dialogs.length > 0 && !dialogs.some((d) => d.contains(root))) return;
      const field = nextOpen(root);
      if (!field) return;
      event.preventDefault();
      field.focus();
      field.dispatchEvent(new KeyboardEvent("keydown", { key: event.key, bubbles: true, cancelable: true }));
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled]);

  return (
    <div
      ref={frame}
      data-quick-results={severalGames ? order : "match"}
      onKeyDownCapture={(event) => {
        const field = (event.target as Element).closest<HTMLElement>(FIELD);
        last.current = field && quickResultOf(event) !== null ? { field, at: Date.now() } : null;
      }}
    >
      {enabled && (
        <div className="print:hidden" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8, fontSize: "0.75rem", color: "var(--bg-muted)" }}>
          <span>{t("quickEntry.hint")}</span>
          {severalGames && (
            <span role="group" aria-label={t("quickEntry.order")} style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
              {t("quickEntry.order")}:
              {ORDERS.map((o) => (
                <button key={o} type="button" className={o === order ? "bg-btn acc sm" : "bg-btn ghost sm"} aria-pressed={o === order} onClick={() => setOrder(o)}>
                  {t(o === "match" ? "quickEntry.byMatch" : "quickEntry.byGame")}
                </button>
              ))}
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
