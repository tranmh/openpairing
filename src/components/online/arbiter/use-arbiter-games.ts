"use client";

// The state of the arbiter's Online tab: the overview GET, the tournament's
// live stream (SSE) with reconnect and a re-read on every reconnect, the
// controls and the start (each followed by a re-read), and the chat of the
// game open in the dialog. Toasts stay with the callers.

import { useEffect, useRef, useState } from "react";
import type { OnlineGameView } from "@/lib/online/types";
import { mergeChat, type ChatMessage } from "../online-logic";
import {
  arbiterStreamUrl,
  controlGame,
  fetchArbiterChat,
  fetchOverview,
  sendArbiterChat,
  startRound,
  type ArbiterControlBody,
} from "./arbiter-api";
import { awaitsSettle, mergeGame, mergeOverview, needsRefetch, type ArbiterGame, type OnlineRoundInfo } from "./arbiter-logic";

export type ArbiterLoadState = "loading" | "ready" | "failed";

export type ArbiterOutcome = { ok: true } | { ok: false; error: string | undefined };

/** Waits before re-opening a closed stream: 1 s, 2 s, 4 s … up to 30 s. */
const reconnectDelay = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);
/** A game that just ended is settled right after: read the overview again a little later. */
const SETTLE_REFETCH_MS = 1500;
/** While a finished game waits for its result to be written, read the overview again this often. */
const UNSETTLED_POLL_MS = 5000;

export function useArbiterGames(tournamentId: string) {
  const [load, setLoad] = useState<ArbiterLoadState>("loading");
  const [rounds, setRounds] = useState<OnlineRoundInfo[]>([]);
  const [games, setGames] = useState<ArbiterGame[]>([]);
  // Server clock − client clock, in ms.
  const [offset, setOffset] = useState(0);
  const [connected, setConnected] = useState(false);
  const [chats, setChats] = useState<Record<string, ChatMessage[]>>({});
  const [busy, setBusy] = useState(false);
  const gamesRef = useRef<ArbiterGame[]>([]);
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    gamesRef.current = games;
  }, [games]);

  /** Take an overview answer (initial load and every re-read). */
  function apply(r: Awaited<ReturnType<typeof fetchOverview>>): void {
    if (r.ok) {
      const clientNow = Date.now();
      const next = mergeOverview(gamesRef.current, r.data.games);
      setRounds(r.data.rounds);
      setGames(next);
      gamesRef.current = next;
      if (r.data.games.length > 0) setOffset(r.data.games[0].serverNow - clientNow);
      setLoad("ready");
    } else {
      setLoad((prev) => (prev === "ready" ? prev : "failed"));
    }
  }

  async function refetch(): Promise<void> {
    try {
      apply(await fetchOverview(tournamentId));
    } catch {
      setLoad((prev) => (prev === "ready" ? prev : "failed"));
    }
  }

  function scheduleRefetch(delay: number): void {
    if (refetchTimer.current) clearTimeout(refetchTimer.current);
    refetchTimer.current = setTimeout(() => {
      refetchTimer.current = null;
      void refetch();
    }, delay);
  }

  function receive(view: OnlineGameView): void {
    const again = needsRefetch(gamesRef.current, view);
    const next = mergeGame(gamesRef.current, view);
    gamesRef.current = next;
    setGames(next);
    setOffset(view.serverNow - Date.now());
    if (again) scheduleRefetch(SETTLE_REFETCH_MS);
  }

  // Initial load.
  useEffect(() => {
    let cancelled = false;
    fetchOverview(tournamentId)
      .then((r) => {
        if (!cancelled) apply(r);
      })
      .catch(() => {
        if (!cancelled) setLoad("failed");
      });
    return () => {
      cancelled = true;
      if (refetchTimer.current) clearTimeout(refetchTimer.current);
    };
  }, [tournamentId]);

  // A finished game waiting for its result: poll until it is settled.
  const waiting = games.some(awaitsSettle);
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => void refetch(), UNSETTLED_POLL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, tournamentId]);

  // The live stream of every game of the tournament.
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let opened = false;
    let stopped = false;

    const open = () => {
      source = new EventSource(arbiterStreamUrl(tournamentId));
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
        const { gameId, message } = JSON.parse((ev as MessageEvent).data) as { gameId: string; message: ChatMessage };
        setChats((prev) => ({ ...prev, [gameId]: mergeChat(prev[gameId] ?? [], [message]) }));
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
  }, [tournamentId]);

  async function start(roundNumber: number): Promise<{ ok: true; started: number } | { ok: false; error: string | undefined }> {
    setBusy(true);
    try {
      const r = await startRound(tournamentId, roundNumber);
      void refetch();
      return r.ok ? { ok: true, started: r.data.started } : { ok: false, error: r.error };
    } catch {
      return { ok: false, error: undefined };
    } finally {
      setBusy(false);
    }
  }

  async function control(gameId: string, body: ArbiterControlBody): Promise<ArbiterOutcome> {
    setBusy(true);
    try {
      const r = await controlGame(tournamentId, gameId, body);
      if (r.ok) receive(r.data.game);
      void refetch();
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    } catch {
      return { ok: false, error: undefined };
    } finally {
      setBusy(false);
    }
  }

  async function loadChat(gameId: string): Promise<void> {
    try {
      const r = await fetchArbiterChat(tournamentId, gameId);
      if (r.ok) setChats((prev) => ({ ...prev, [gameId]: mergeChat(prev[gameId] ?? [], r.data.messages) }));
    } catch {
      // The chat stays as it is; the stream still adds new messages.
    }
  }

  async function chat(gameId: string, text: string): Promise<ArbiterOutcome> {
    try {
      const r = await sendArbiterChat(tournamentId, gameId, text);
      if (r.ok) {
        setChats((prev) => ({ ...prev, [gameId]: mergeChat(prev[gameId] ?? [], [r.data.message]) }));
        return { ok: true };
      }
      return { ok: false, error: r.error };
    } catch {
      return { ok: false, error: undefined };
    }
  }

  return { load, rounds, games, offset, connected, chats, busy, start, control, loadChat, chat };
}

export type ArbiterGamesState = ReturnType<typeof useArbiterGames>;
