"use client";

import { useState } from "react";
import { previewRound } from "./round-api";
import {
  canCommitPreview,
  clampPage,
  commitOptions,
  withAcknowledged,
  type RoundPreviewData,
} from "./round-preview-logic";
import type { GenerateRoundOptions } from "./sort-warning-actions";

/**
 * The pairing preview of the three pairing views (docs/plans/arbiter-flexibility.md,
 * Phase 5): "Preview next round" opens the dialog and asks the server for
 * the plan (nothing written); "Accept and preview" asks again with a block
 * accepted; "Create this round" hands the preview's hash and token to the
 * view's own generate handler, so the answer — the new round, or a block such
 * as PREVIEW_STALE in the view's BlockedActionDialog — is handled exactly
 * like a generation without preview.
 */
export function useRoundPreview({
  tournamentId,
  generate,
}: {
  tournamentId: string;
  /** The view's generate handler (it reads `opts.commit`). */
  generate: (opts: GenerateRoundOptions) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<RoundPreviewData | null>(null);
  const [options, setOptions] = useState<GenerateRoundOptions>({});
  const [page, setPageState] = useState(0);

  async function load(next: GenerateRoundOptions) {
    setOptions(next);
    setLoading(true);
    setFailed(false);
    try {
      const res = await previewRound(tournamentId, next);
      if (res.ok) {
        setPreview(res.data);
        setPageState(0);
      } else {
        setPreview(null);
        setFailed(true);
      }
    } catch {
      setPreview(null);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  /** Open the dialog with a fresh preview (`opts`: the generation's options, e.g. acknowledgements). */
  function openPreview(opts: GenerateRoundOptions = {}) {
    setOpen(true);
    setPreview(null);
    void load(opts);
  }

  /** "Preview again" (also the PREVIEW_STALE block's way out): the same options, the current state. */
  function previewAgain() {
    setOpen(true);
    void load(options);
  }

  /** Accept an open block and preview the state after accepting (nothing is written yet). */
  function accept(ack: string) {
    void load(withAcknowledged(options, ack));
  }

  function close() {
    setOpen(false);
  }

  /** "Create this round": the view's generation with the preview's hash and token. */
  async function commit() {
    if (!preview || !canCommitPreview(preview)) return;
    const opts = commitOptions(preview, options);
    setOpen(false);
    await generate(opts);
  }

  function setPage(next: number) {
    setPageState(clampPage(next, preview));
  }

  return { open, loading, failed, preview, page, setPage, openPreview, previewAgain, accept, close, commit };
}

export type RoundPreviewState = ReturnType<typeof useRoundPreview>;
