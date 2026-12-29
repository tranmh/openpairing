"use client";

import { useState } from "react";
import type { EditorMatch } from "./match-editor-logic";
import type { MatchParticipant } from "./match-editor-api";

/**
 * State of the match editor (docs/plans/arbiter-flexibility.md, Phase 2):
 * the list as loaded (`original`, what the save diffs against), the list being
 * edited, who can be placed, and the saving flag. `start` opens it on a
 * round's matches and loads the participants; the view saves.
 */
export function useMatchEditor(loadParticipants: () => Promise<MatchParticipant[]>) {
  const [open, setOpen] = useState(false);
  const [roundNumber, setRoundNumber] = useState<number | null>(null);
  const [original, setOriginal] = useState<EditorMatch[]>([]);
  const [local, setLocal] = useState<EditorMatch[]>([]);
  const [participants, setParticipants] = useState<MatchParticipant[]>([]);
  const [saving, setSaving] = useState(false);

  async function start(round: number, initial: EditorMatch[]) {
    setRoundNumber(round);
    setOriginal(initial);
    setLocal(initial);
    setOpen(true);
    try {
      setParticipants(await loadParticipants());
    } catch {
      setParticipants([]);
    }
  }

  function close() {
    setOpen(false);
    setRoundNumber(null);
    setOriginal([]);
    setLocal([]);
  }

  return { open, roundNumber, original, local, setLocal, participants, saving, setSaving, start, close };
}

export type MatchEditor = ReturnType<typeof useMatchEditor>;
