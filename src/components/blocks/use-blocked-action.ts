"use client";

import { useState } from "react";
import type { ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "./blocks-api";
import { blockOf, withAck, type BlockPayload } from "./blocks-logic";

/** A refused action waiting for the arbiter: the block and how to resend. */
export interface BlockedOffer {
  block: BlockPayload;
  /** Acknowledgements the refused request already carried. */
  sent: string[];
  /** Resend the action with these acknowledgements. */
  retry: (acks: string[]) => Promise<void>;
}

export type FailedResult = Extract<ApiResult<unknown, BlockErrorBody>, { ok: false }>;

/**
 * Run an action that may answer an explained block: success → `onSuccess`;
 * a 409 carrying a block → `present` an offer whose retry runs the action
 * again with the acknowledgements accumulated so far; anything else →
 * `onError`. Pure apart from the callbacks (unit-tested without a DOM).
 */
export async function runWithBlocks<T>(
  attempt: (acks: string[]) => Promise<ApiResult<T, BlockErrorBody>>,
  handlers: {
    onSuccess: (data: T) => void | Promise<void>;
    onError: (res: FailedResult) => void;
  },
  present: (offer: BlockedOffer) => void,
  sent: string[] = [],
): Promise<void> {
  const res = await attempt(sent);
  if (res.ok) {
    await handlers.onSuccess(res.data);
    return;
  }
  const block = res.status === 409 ? blockOf(res.body) : null;
  if (block) {
    present({ block, sent, retry: (acks) => runWithBlocks(attempt, handlers, present, acks) });
    return;
  }
  handlers.onError(res);
}

/**
 * State of the one BlockedActionDialog a view mounts
 * (docs/plans/arbiter-flexibility.md, "Shared mechanism").
 *
 * - `present(offer)`: open the dialog for a block a view received itself
 *   (the generation handlers, which first check their own special cases —
 *   sort warning, unrated lottery, tied KO matches).
 * - `run(attempt, handlers)`: `runWithBlocks` with this dialog.
 * - `accept()` / `dismiss()`: the dialog's two buttons. Accepting resends
 *   with the block's ack added to what was already sent.
 */
export function useBlockedAction() {
  const [offer, setOffer] = useState<BlockedOffer | null>(null);
  const [working, setWorking] = useState(false);

  function present(next: BlockedOffer) {
    setOffer(next);
  }

  function dismiss() {
    setOffer(null);
  }

  async function accept() {
    if (!offer) return;
    const { block, sent, retry } = offer;
    setOffer(null);
    setWorking(true);
    try {
      await retry(withAck(sent, block));
    } finally {
      setWorking(false);
    }
  }

  function run<T>(
    attempt: (acks: string[]) => Promise<ApiResult<T, BlockErrorBody>>,
    handlers: {
      onSuccess: (data: T) => void | Promise<void>;
      onError: (res: FailedResult) => void;
    },
  ): Promise<void> {
    return runWithBlocks(attempt, handlers, present);
  }

  return { offer, working, present, dismiss, accept, run };
}

export type BlockedAction = ReturnType<typeof useBlockedAction>;
