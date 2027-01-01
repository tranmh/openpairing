"use client";

import { ClockFace } from "./clock-face";
import { useRoundClock } from "./use-round-clock";

/** The round clock in one line; nothing while none runs. */
export function ProjectorClock({ url }: { url: string }) {
  const { clock, now } = useRoundClock(url);
  return clock && now !== null ? <ClockFace clock={clock} now={now} /> : null;
}
