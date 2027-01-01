"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client/api-fetch";
import type { ClockAnswer, RoundClock } from "@/lib/hall/clock";

const POLL_MS = 2_000;

interface Sample {
  offset: number;
  trip: number;
}
const bestOffset = (samples: readonly Sample[]) => samples.reduce((a, b) => (b.trip < a.trip ? b : a)).offset;

/**
 * The round clock and the server's time, read every two seconds. The
 * difference to this device's clock is taken from the quickest of the last
 * answers, so two screens show the same second whatever their clocks say.
 * `take`: an answer the page got otherwise (the arbiter's own change).
 */
export function useRoundClock(url: string | null) {
  const [clock, setClock] = useState<RoundClock | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const samples = useRef<Sample[]>([]);

  const take = (answer: ClockAnswer, sentAt: number, received: number) => {
    const trip = received - sentAt;
    samples.current = [...samples.current, { offset: Date.parse(answer.now) + trip / 2 - received, trip }].slice(-8);
    setClock(answer.clock);
    setNow(received + bestOffset(samples.current));
  };

  const takeRef = useRef(take);
  useEffect(() => {
    takeRef.current = take;
  });

  useEffect(() => {
    if (!url) return;
    let timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    const poll = async () => {
      const sentAt = Date.now();
      try {
        const r = await apiFetch<ClockAnswer>(url, { cache: "no-store", signal: abort.signal, errorBody: "skip" });
        if (r.ok) takeRef.current(r.data, sentAt, Date.now());
      } catch {
        if (abort.signal.aborted) return;
      }
      timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    // Four times a second, so a second is never shown late by more than a blink.
    const tick = setInterval(() => {
      if (samples.current.length > 0) setNow(Date.now() + bestOffset(samples.current));
    }, 250);
    return () => {
      abort.abort();
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [url]);

  return { clock, now, take };
}
