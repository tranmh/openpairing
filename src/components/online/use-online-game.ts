"use client";

// The state of the player's online game: the initial GET, the live stream
// (SSE) with reconnect, the optimistic move with rollback, the actions and
// the chat. Toasts stay with the caller (`game-room.tsx`).

import { useEffect, useReducer, useRef, useState } from "react";
import type { OnlineGameView, Seat } from "@/lib/online/types";
import {
  fetchChat,
  fetchGame,
  sendAction,
  sendChat,
  sendMove,
  streamUrl,
  type PlayerActionName,
} from "./online-api";
import {
  gameReducer,
  hasVersionGap,
  INITIAL_GAME_STATE,
  mergeChat,
  optimisticMove,
  shownGame,
  type ChatMessage,
  type Presence,
} from "./online-logic";

export type LoadState = "loading" | "ready" | "noSeat" | "notFound" | "failed";

export type Outcome = { ok: true } | { ok: false; error: string | undefined };

/** Waits before re-opening a closed stream: 1 s, 2 s, 4 s … up to 30 s. */
const reconnectDelay = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);

export function useOnlineGame(slugOrId: string, gameId: string) {
  const [state, dispatch] = useReducer(gameReducer, INITIAL_GAME_STATE);
  const [load, setLoad] = useState<LoadState>("loading");
  const [seat, setSeat] = useState<Seat | null>(null);
  const [chatEnabled, setChatEnabled] = useState(false);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const gameRef = useRef<OnlineGameView | null>(null);
  useEffect(() => {
    gameRef.current = state.game;
  }, [state.game]);

  async function refetch(): Promise<void> {
    try {
      const r = await fetchGame(slugOrId, gameId);
      if (r.ok) {
        dispatch({ type: "server", view: r.data.game, clientNow: Date.now() });
        setSeat(r.data.seat);
        setChatEnabled(r.data.chatEnabled);
        setLoad("ready");
      } else if (r.status === 403) {
        setLoad("noSeat");
      } else if (r.status === 404) {
        setLoad("notFound");
      } else {
        setLoad((prev) => (prev === "ready" ? prev : "failed"));
      }
    } catch {
      setLoad((prev) => (prev === "ready" ? prev : "failed"));
    }
  }

  function receive(view: OnlineGameView): void {
    const gap = hasVersionGap(gameRef.current, view);
    dispatch({ type: "server", view, clientNow: Date.now() });
    if (gap) void refetch();
  }

  // Initial load.
  useEffect(() => {
    let cancelled = false;
    fetchGame(slugOrId, gameId)
      .then((r) => {
        if (cancelled) return;
        if (r.ok) {
          dispatch({ type: "server", view: r.data.game, clientNow: Date.now() });
          setSeat(r.data.seat);
          setChatEnabled(r.data.chatEnabled);
          setLoad("ready");
        } else {
          setLoad(r.status === 403 ? "noSeat" : r.status === 404 ? "notFound" : "failed");
        }
      })
      .catch(() => {
        if (!cancelled) setLoad("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [slugOrId, gameId]);

  // Chat history, once the seat is known.
  useEffect(() => {
    if (!seat || !chatEnabled) return;
    let cancelled = false;
    fetchChat(slugOrId, gameId)
      .then((r) => {
        if (!cancelled && r.ok) setMessages((prev) => mergeChat(prev, r.data.messages));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slugOrId, gameId, seat, chatEnabled]);

  // The live stream: players only (a spectator sees a finished game, which no longer changes).
  useEffect(() => {
    if (!seat || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let opened = false;
    let stopped = false;

    const open = () => {
      source = new EventSource(streamUrl(slugOrId, gameId));
      source.addEventListener("open", () => {
        setConnected(true);
        // Every open after the first is a reconnect: events may have been missed.
        if (opened) void refetch();
        opened = true;
        attempt = 0;
      });
      source.addEventListener("game", (ev) => {
        receive(JSON.parse((ev as MessageEvent).data) as OnlineGameView);
      });
      source.addEventListener("chat", (ev) => {
        const message = JSON.parse((ev as MessageEvent).data) as ChatMessage;
        setMessages((prev) => mergeChat(prev, [message]));
      });
      source.addEventListener("presence", (ev) => {
        setPresence(JSON.parse((ev as MessageEvent).data) as Presence);
      });
      // Finding 91: the server ended the stream because the seat is gone (the access slip was re-issued or
      // revoked): no reconnect; read the game again, which answers the refusal the page explains.
      source.addEventListener("revoked", () => {
        stopped = true;
        source?.close();
        setConnected(false);
        void refetch();
      });
      source.addEventListener("error", () => {
        setConnected(false);
        // CONNECTING: the browser retries itself. CLOSED: it gave up — retry later.
        if (source && source.readyState === EventSource.CLOSED && !stopped) {
          source.close();
          timer = setTimeout(open, reconnectDelay(attempt));
          attempt += 1;
        }
      });
    };
    open();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      source?.close();
      setConnected(false);
    };
    // `receive` / `refetch` read the latest state through refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slugOrId, gameId, seat]);

  async function move(uci: string): Promise<Outcome> {
    const current = state.game;
    if (!current || state.pending || busy) return { ok: false, error: undefined };
    const optimistic = optimisticMove(current, uci, Date.now() + state.offset);
    if (!optimistic) return { ok: false, error: undefined };
    dispatch({ type: "optimistic", view: optimistic });
    try {
      const r = await sendMove(slugOrId, gameId, uci);
      if (r.ok) {
        dispatch({ type: "server", view: r.data.game, clientNow: Date.now() });
        return { ok: true };
      }
      dispatch({ type: "rollback" });
      void refetch();
      return { ok: false, error: r.error };
    } catch {
      dispatch({ type: "rollback" });
      return { ok: false, error: undefined };
    }
  }

  async function act(action: PlayerActionName): Promise<Outcome> {
    setBusy(true);
    try {
      const r = await sendAction(slugOrId, gameId, action);
      if (r.ok) {
        dispatch({ type: "server", view: r.data.game, clientNow: Date.now() });
        return { ok: true };
      }
      void refetch();
      return { ok: false, error: r.error };
    } catch {
      return { ok: false, error: undefined };
    } finally {
      setBusy(false);
    }
  }

  async function chat(text: string): Promise<Outcome> {
    try {
      const r = await sendChat(slugOrId, gameId, text);
      if (r.ok) {
        setMessages((prev) => mergeChat(prev, [r.data.message]));
        return { ok: true };
      }
      return { ok: false, error: r.error };
    } catch {
      return { ok: false, error: undefined };
    }
  }

  return {
    load,
    game: shownGame(state),
    pending: state.pending !== null,
    offset: state.offset,
    seat,
    chatEnabled,
    presence,
    messages,
    connected,
    busy,
    move,
    act,
    chat,
  };
}
