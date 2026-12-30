"use client";

import { useState } from "react";
import { clockText, parseClock } from "@/lib/knockout/armageddon-bid";

/** A time as "5:00" for a number of seconds; an unreadable text keeps the last one. */
export function ClockField({ id, seconds, min, max, onChange }: { id: string; seconds: number; min: number; max: number; onChange: (seconds: number) => void }) {
  const [text, setText] = useState(clockText(seconds));
  const value = parseClock(text);
  const valid = value !== null && value >= min && value <= max;
  return (
    <input
      id={id}
      className="bg-input"
      value={text}
      aria-invalid={!valid}
      autoComplete="off"
      onChange={(e) => {
        setText(e.target.value);
        const next = parseClock(e.target.value);
        if (next !== null && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => setText(clockText(seconds))}
    />
  );
}
