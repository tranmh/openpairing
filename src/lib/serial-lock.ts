// Keyed FIFO queues: at most one job per key runs at a time within this Node
// process; different keys don't contend. Generalizes the pattern of
// src/lib/rating-lists/sync-lock.ts (see its header for why this is an
// in-memory queue and NOT a Postgres advisory lock — Prisma's pool can split
// acquire/release across connections) to the full-table directory rebuilds:
// two concurrent refreshRankings runs race DELETE+INSERT into a
// RankingEntry_personKey_key unique violation, two refreshClubs runs collide
// on Club.slug. Concurrent callers QUEUE rather than fail or skip.
//
// **Single-process assumption:** state is in-memory and does not serialize
// across replicas — same caveat as sync-lock.ts.

type ChainState = {
  // Tail of the FIFO chain. Each caller awaits it, then installs its own
  // "done" promise as the new tail before running fn().
  tail: Promise<unknown>;
  // Label of the job currently holding this key's lock, or null when idle.
  currentHolder: string | null;
};

const chains = new Map<string, ChainState>();

/**
 * Serialize all jobs sharing `key` in FIFO call order; jobs with different
 * keys run independently. The returned promise resolves with fn()'s result
 * once this caller's turn comes up; fn()'s rejection reaches only its own
 * caller and never poisons the queue.
 */
export async function withSerialLock<T>(
  key: string,
  label: string,
  log: (line: string) => void,
  fn: () => Promise<T>,
): Promise<T> {
  let chain = chains.get(key);
  if (!chain) {
    chain = { tail: Promise.resolve(), currentHolder: null };
    chains.set(key, chain);
  }

  // Capture predecessor and current holder synchronously BEFORE any await —
  // JavaScript's single-thread model makes this tail-swap race-free and the
  // FIFO order deterministic with respect to call order.
  const predecessor = chain.tail;
  const holderAtEnqueue = chain.currentHolder;

  let releaseTurn!: () => void;
  chain.tail = new Promise<void>((resolve) => {
    releaseTurn = resolve;
  });

  if (holderAtEnqueue !== null) {
    log(
      `[${label}] "${key}" is busy (${holderAtEnqueue} in progress); queued, waiting for lock.`,
    );
  }

  try {
    // Swallow predecessor errors — they were already reported to the caller
    // that owned that promise.
    await predecessor.catch(() => undefined);
    chain.currentHolder = label;
    return await fn();
  } finally {
    chain.currentHolder = null;
    releaseTurn();
  }
}

type CoalesceState = {
  running: Promise<unknown> | null;
  pending: Promise<unknown> | null;
};

const coalesced = new Map<string, CoalesceState>();

/**
 * Like withSerialLock, but callers arriving while a run is in flight SHARE
 * one queued follow-up run instead of stacking one each: at most one running
 * plus one pending run exist per key, no matter how many callers pile up.
 *
 * Correctness for "refresh now" semantics: the shared pending run STARTS
 * after every sharer's call, so it observes all their writes. A shared run's
 * rejection reaches every sharer. Use this for idempotent full rebuilds
 * (directory refreshes) where N stacked triggers would just repeat the same
 * work N times; use withSerialLock when every caller's fn must run.
 */
export async function withCoalescedSerialLock<T>(
  key: string,
  label: string,
  log: (line: string) => void,
  fn: () => Promise<T>,
): Promise<T> {
  let state = coalesced.get(key);
  if (!state) {
    state = { running: null, pending: null };
    coalesced.set(key, state);
  }

  if (state.pending) {
    log(
      `[${label}] "${key}" already has a queued rebuild; sharing its result.`,
    );
    return state.pending as Promise<T>;
  }

  if (state.running) {
    log(`[${label}] "${key}" is busy; queueing one shared follow-up rebuild.`);
    const predecessor = state.running;
    // The async body references the promise it belongs to (for the promote /
    // clear bookkeeping); `let` + definite assignment is the only shape both
    // tsc (TS2454 on const self-reference) and the runtime accept.
    let pendingRef!: Promise<T>;
    // eslint-disable-next-line prefer-const
    pendingRef = (async () => {
      // Predecessor errors belong to its own callers.
      await predecessor.catch(() => undefined);
      // Our turn: promote to running so the next caller queues a fresh
      // follow-up instead of joining a rebuild that already started.
      state.pending = null;
      state.running = pendingRef;
      try {
        return await fn();
      } finally {
        if (state.running === pendingRef) state.running = null;
      }
    })();
    state.pending = pendingRef;
    return pendingRef;
  }

  let runningRef!: Promise<T>;
  // eslint-disable-next-line prefer-const
  runningRef = (async () => {
    try {
      return await fn();
    } finally {
      if (state.running === runningRef) state.running = null;
    }
  })();
  state.running = runningRef;
  return runningRef;
}
