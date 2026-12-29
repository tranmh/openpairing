"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { dropRoundsAfter } from "./score-before";
import type { RoundData, RoundSummary } from "./pairing-types";
import { getRound } from "./round-api";
import { keepListedRounds, unlistedRoundNumbers, withRoundStatus } from "./round-logic";
import { createRoundLoader, type RoundLoadOptions, type RoundLoadPorts } from "./round-loader";
import { createResultEntry, pairingResultCell, type ResultCell, type ResultEntryInput } from "./result-entry";

/** What the round state needs from a round's data (an individual or a team round). */
export interface RoundDataAdapter<R> {
  /** The round's result cells (result-entry.ts): games, or boards of team matches. */
  resultCell: ResultCell<R>;
  /**
   * Points (individual) or match points (team) each participant takes INTO
   * the round; only the round GET carries them.
   */
  scoresOf: (data: R) => Record<string, number> | undefined;
}

/** PairingsView's rounds: games (`pairings[].result`) and `scoresBefore`. */
export const PAIRING_ROUND_ADAPTER: RoundDataAdapter<RoundData> = {
  resultCell: pairingResultCell<RoundData>(),
  scoresOf: (data) => data.scoresBefore,
};

export interface RoundDataOptions<R> {
  /** Read once, when the view mounts (pass a module constant). */
  adapter: RoundDataAdapter<R>;
  /**
   * Follow the page's `initialRounds` after the mount (TeamPairingsView: the
   * page re-fetches them after `router.refresh()`): a new list replaces the
   * round list and keeps the selection while its round is still listed (else
   * the latest round), and rounds it no longer lists lose their cached data
   * and their points — a round number that comes back is a new round, loaded
   * fresh. Off (PairingsView): the list is the view's own after the mount.
   */
  followInitialRounds?: boolean;
}

/**
 * A pairing view's round state: the round list, the round on show and its
 * data, the round cache, the per-round points-before and the loading effects.
 * Generic over the round's shape (`adapter`); PairingsView passes
 * `PAIRING_ROUND_ADAPTER`.
 */
export function useRoundData<R extends { roundNumber: number; status: string } = RoundData>(
  tournamentId: string,
  initialRounds: RoundSummary[],
  { adapter, followInitialRounds = false }: RoundDataOptions<R>,
) {
  const [rounds, setRounds] = useState<RoundSummary[]>(() =>
    initialRounds.filter((r) => r.status !== "PENDING")
  );
  const [selectedRound, setSelectedRound] = useState<number | null>(() => {
    const nonPending = initialRounds.filter((r) => r.status !== "PENDING");
    return nonPending.length > 0
      ? nonPending[nonPending.length - 1].roundNumber
      : null;
  });
  const [roundData, setRoundData] = useState<R | null>(null);
  const [loading, setLoading] = useState(false);

  // Cache round data to avoid re-fetching when switching tabs
  const roundCache = useRef<Map<number, R>>(new Map());

  // Points each player takes INTO a round, keyed by round number. Kept apart
  // from roundData/roundCache on purpose: only the round GET carries
  // `scoresBefore`; the POST / PATCH / regenerate / swap-colors responses that
  // replace roundData don't, so storing it on roundData would lose it on the
  // first save. Missing entries are (re)loaded by the effect below.
  const [scoresByRound, setScoresByRound] = useState<Record<number, Record<string, number>>>({});
  // A result entered / pairing saved in round k changes what every later round
  // starts on — drop those rounds' cached scores so they reload on view.
  const invalidateScoresAfter = useCallback((roundNumber: number) => {
    setScoresByRound((prev) => dropRoundsAfter(prev, roundNumber));
  }, []);

  // The round's shape, fixed at the mount (lazy state initialiser).
  const [{ scoresOf }] = useState(() => adapter);
  // The round load itself (cache, GET, loading flag) and which round is on
  // show: round-loader.ts. Created once (lazy state initialiser).
  const [roundLoader] = useState(() => createRoundLoader<R>());
  // Ordering of overlapping result PATCHes per round: result-entry.ts.
  const [resultEntry] = useState(() => createResultEntry<R>(adapter.resultCell));

  const roundPorts = useCallback(
    (roundNumber: number): RoundLoadPorts<R> => ({
      cache: roundCache.current,
      request: (signal) => getRound<R>(tournamentId, roundNumber, undefined, signal),
      showCached: setRoundData,
      showLoaded: (data) => {
        // Result entries of the round still in flight stay on show.
        setRoundData(resultEntry.shown(data));
        setScoresByRound((prev) => ({ ...prev, [roundNumber]: scoresOf(data) ?? {} }));
      },
      // The status chip in the round list follows every round loaded.
      onServerState: (data) => setRounds((prev) => withRoundStatus(prev, data)),
      setLoading,
      // A failed load of a newly selected round: the chip goes back to the
      // round still rendered (round-loader.ts).
      restore: setSelectedRound,
    }),
    [tournamentId, resultEntry, scoresOf]
  );

  const fetchRound = useCallback(
    async (roundNumber: number, forceRefresh = false) => {
      await roundLoader.load(roundNumber, forceRefresh, roundPorts(roundNumber));
    },
    [roundLoader, roundPorts]
  );

  // Rounds the page's list no longer has (reset, deletion) lose their cached
  // data (`followInitialRounds`): a round number that comes back is a new
  // round, loaded fresh rather than re-shown with its old ids. Declared
  // before the load effect, so a selection re-synced in the same render
  // never takes a dropped round from the cache.
  useEffect(() => {
    if (!followInitialRounds) return;
    const listed = initialRounds.filter((r) => r.status !== "PENDING");
    for (const n of unlistedRoundNumbers(roundCache.current.keys(), listed)) {
      roundCache.current.delete(n);
    }
  }, [initialRounds, followInitialRounds]);

  // Fetch round data when selected round changes. Each load supersedes the
  // one in flight (round-loader.ts). Every selection change goes through
  // selectRound below, which tells the loader synchronously (and ends the
  // loading state of a dropped load); a load of the round already loading or
  // cached is a no-op re-show, so this effect only does real work on mount.
  useEffect(() => {
    if (selectedRound !== null) {
      fetchRound(selectedRound);
    } else {
      roundLoader.cancel();
    }
  }, [selectedRound, fetchRound, roundLoader]);

  // Unmount: abort the load still in flight.
  useEffect(() => () => void roundLoader.cancel(), [roundLoader]);

  // Re-sync the round list and the selected round when the page re-fetches
  // initialRounds (`followInitialRounds`; e.g. after router.refresh()
  // following round generation). Adjusting state during render is React's
  // documented replacement for a prop-mirroring effect; the load effect
  // above loads a changed selection.
  const [prevInitialRounds, setPrevInitialRounds] = useState(initialRounds);
  if (followInitialRounds && initialRounds !== prevInitialRounds) {
    setPrevInitialRounds(initialRounds);
    const nonPending = initialRounds.filter((r) => r.status !== "PENDING");
    setRounds(nonPending);
    // Rounds the new list no longer has lose their points (their cached
    // data: the effect before the load effect above).
    setScoresByRound((prev) => keepListedRounds(prev, nonPending));
    if (nonPending.length === 0) {
      setSelectedRound(null);
      setRoundData(null);
      setLoading(false);
    } else {
      setSelectedRound((prev) => {
        const stillExists = prev !== null && nonPending.some((r) => r.roundNumber === prev);
        return stillExists ? prev : nonPending[nonPending.length - 1].roundNumber;
      });
    }
  }

  /**
   * Select a round (null: none) and tell the loader at once, so a response
   * for the round left behind can no longer replace the view (follow-up 14b).
   * `data`: fresh data for the round (a generated round), cached first so it
   * is shown without a GET.
   */
  function selectRound(roundNumber: number | null, data?: R) {
    setSelectedRound(roundNumber);
    if (roundNumber === null) {
      if (roundLoader.cancel()) setLoading(false);
      setRoundData(null);
      return;
    }
    if (data) roundCache.current.set(roundNumber, data);
    void roundLoader.load(roundNumber, false, roundPorts(roundNumber));
  }

  /** Whether `roundNumber` is the round on show (round-loader.ts). */
  function isShownRound(roundNumber: number) {
    return roundLoader.isCurrent(roundNumber);
  }

  /**
   * A mutation answered with fresh data for `roundNumber`, already put into
   * the cache: drops an in-flight load of that round (it may carry
   * pre-mutation data) and tells whether the round is still on show, i.e.
   * whether the answer may replace roundData.
   */
  function claimRound(roundNumber: number) {
    return roundLoader.claim(roundNumber, setLoading);
  }

  /**
   * Show round `roundNumber` as the server has it now: its cache entry is
   * dropped, then it is selected (and so fetched). The "enter results" way
   * out of a refused edit: another tab finished the round meanwhile, the
   * cached PAIRED copy is stale (review F2).
   */
  function reloadRound(roundNumber: number) {
    roundCache.current.delete(roundNumber);
    selectRound(roundNumber);
  }

  /**
   * Round `roundNumber` changed server-side: drop its cache entry and, if it
   * is on show, reload it (`quiet`: without the loading state). Resolves to
   * the data shown, or undefined.
   */
  function refreshRound(roundNumber: number, opts?: RoundLoadOptions) {
    return roundLoader.refresh(roundNumber, roundPorts(roundNumber), opts);
  }

  /**
   * Enter one game result (optimistic update, PATCH, answer or rollback).
   * Overlapping entries of a round end on its server state and a failure
   * rolls back only its own game (result-entry.ts). Resolves to the PATCH
   * result; a fetch error rejects.
   */
  function enterResult<E>(input: ResultEntryInput<R, E>) {
    return resultEntry.submit(input, {
      cache: roundCache.current,
      setView: setRoundData,
      isCurrent: (n) => roundLoader.isCurrent(n),
      claim: (n) => roundLoader.claim(n, setLoading),
      refresh: (n) => refreshRound(n, { quiet: true }),
      read: (n) => getRound<R>(tournamentId, n).then((res) => (res.ok ? res.data : undefined)),
      // The status chip in the round list.
      onServerState: (data) => setRounds((prev) => withRoundStatus(prev, data)),
    });
  }

  /**
   * The round list after a deletion: the whole schedule (`wholeSchedule`), or
   * round `deleted` only.
   */
  function removeDeletedRound(deleted: number, wholeSchedule: boolean) {
    if (wholeSchedule) {
      // WAM / standard RR deletes all rounds; selecting none drops any
      // load still in flight at once (round-loader.ts).
      roundCache.current.clear();
      setScoresByRound({});
      setRounds([]);
      selectRound(null);
    } else {
      // Swiss, a round made by hand, a converted tournament: remove just
      // the deleted round.
      roundCache.current.delete(deleted);
      invalidateScoresAfter(deleted);
      setRounds((prev) =>
        prev.filter((r) => r.roundNumber !== deleted)
      );

      // The selection moves off the deleted round; a round the arbiter
      // switched to meanwhile stays on show.
      if (isShownRound(deleted)) {
        const remaining = rounds.filter((r) => r.roundNumber !== deleted);
        selectRound(remaining.length > 0 ? remaining[remaining.length - 1].roundNumber : null);
      }
    }
  }

  // Load the points-before for a round on show whose data came from somewhere
  // other than the round GET (freshly generated / manual round, cached round
  // whose scores were invalidated by a result in an earlier round).
  const shownRoundNumber = roundData?.roundNumber ?? null;
  const shownRoundHasScores =
    shownRoundNumber !== null && scoresByRound[shownRoundNumber] !== undefined;
  useEffect(() => {
    if (shownRoundNumber === null || shownRoundHasScores) return;
    let cancelled = false;
    getRound<R>(tournamentId, shownRoundNumber)
      .then((res) => (res.ok ? res.data : null))
      .then((data: R | null) => {
        if (cancelled || !data) return;
        setScoresByRound((prev) => ({ ...prev, [shownRoundNumber]: scoresOf(data) ?? {} }));
      })
      .catch(() => {
        // Best effort — the list stays usable without points.
      });
    return () => {
      cancelled = true;
    };
  }, [tournamentId, shownRoundNumber, shownRoundHasScores, scoresOf]);
  const currentScores: Record<string, number> =
    (shownRoundNumber !== null ? scoresByRound[shownRoundNumber] : undefined) ?? {};

  return {
    rounds,
    setRounds,
    selectedRound,
    selectRound,
    roundData,
    setRoundData,
    loading,
    roundCache,
    setScoresByRound,
    invalidateScoresAfter,
    isShownRound,
    claimRound,
    refreshRound,
    reloadRound,
    enterResult,
    removeDeletedRound,
    currentScores,
  };
}

export type RoundDataState<R extends { roundNumber: number; status: string } = RoundData> = ReturnType<
  typeof useRoundData<R>
>;
