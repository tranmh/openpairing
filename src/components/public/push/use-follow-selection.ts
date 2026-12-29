"use client";

/**
 * The dialog's draft follow set: what is ticked, the search text, and
 * whether the last add was refused at the limit. Decisions live in
 * push-logic.ts; this hook only holds the state.
 */
import { useRef, useState } from "react";
import {
  initialSelection,
  toggleTarget,
  type PushFollowTargetView,
  type PushPlayerOption,
} from "./push-logic";

export function useFollowSelection() {
  const [selected, setSelected] = useState<PushFollowTargetView[]>([]);
  const [query, setQuery] = useState("");
  const [refused, setRefused] = useState(false);
  // Whether the person changed the draft since `reset`: a late server answer
  // must not overwrite their ticks.
  const touched = useRef(false);

  /** Starts a draft from what the device follows, plus the `?follow=` player. */
  function reset(saved: readonly PushFollowTargetView[], followPlayer: PushPlayerOption | null) {
    const next = initialSelection(saved, followPlayer);
    setSelected(next.targets);
    setRefused(next.refused);
    setQuery("");
    touched.current = false;
  }

  /** `reset`, unless the person already changed the draft (the server answered late). */
  function reseedIfUntouched(saved: readonly PushFollowTargetView[], followPlayer: PushPlayerOption | null) {
    if (touched.current) return;
    const next = initialSelection(saved, followPlayer);
    setSelected(next.targets);
    setRefused(next.refused);
  }

  function toggle(target: PushFollowTargetView) {
    touched.current = true;
    const next = toggleTarget(selected, target);
    setSelected(next.targets);
    setRefused(next.refused);
  }

  function clear() {
    touched.current = false;
    setSelected([]);
    setRefused(false);
  }

  return { selected, query, setQuery, refused, reset, reseedIfUntouched, toggle, clear };
}
