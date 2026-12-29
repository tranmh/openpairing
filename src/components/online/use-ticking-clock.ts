"use client";

// The clocks of an online game as they run: re-renders about four times a
// second while a clock runs (tenths are shown under ten seconds), not at all
// while both are stopped.

import { useEffect, useState } from "react";
import type { OnlineGameView, Seat } from "@/lib/online/types";
import { clockMs, runningSide } from "./online-logic";

const TICK_MS = 250;

export function useTickingClock(game: OnlineGameView | null, offset: number): {
  white: number;
  black: number;
  running: Seat | null;
} {
  const [now, setNow] = useState(() => Date.now());
  const running = game ? runningSide(game) : null;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [running, game?.version]);

  if (!game) return { white: 0, black: 0, running: null };
  // Never show a clock ahead of the last view (a tick from before it arrived).
  const at = Math.max(now, game.serverNow - offset);
  return {
    white: clockMs(game, "WHITE", at, offset),
    black: clockMs(game, "BLACK", at, offset),
    running,
  };
}
