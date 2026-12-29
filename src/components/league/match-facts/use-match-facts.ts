"use client";

import { useCallback, useEffect, useState } from "react";
import type { FixtureNotice } from "@/lib/league/fixtures";
import type { MatchFactsJson } from "@/lib/league/match-facts";
import { loadDivisionFixtures, type VenueOption } from "./match-facts-api";

interface Loaded {
  facts: Map<string, MatchFactsJson>;
  venues: VenueOption[];
  notices: FixtureNotice[];
}

const EMPTY: Loaded = { facts: new Map(), venues: [], notices: [] };

/**
 * The match facts of a team tournament's matches, by team-pairing id, with
 * the venue choices and the conflict notices (docs/plans/team-leagues.md,
 * Phase 3). One read of the division's fixtures; `reload` after a change.
 * A failed read keeps the last answer (the card shows none at first).
 * `enabled: false` (a team tournament outside a league season) reads nothing.
 */
export function useMatchFacts(tournamentId: string, opts: { enabled?: boolean } = {}) {
  const enabled = opts.enabled ?? true;
  const [loaded, setLoaded] = useState<Loaded>(EMPTY);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    // Not a league division (review finding 12): no request at all.
    if (!enabled) return;
    let live = true;
    void loadDivisionFixtures(tournamentId).then((r) => {
      if (!live || !r.ok) return;
      setLoaded({
        facts: new Map(r.data.fixtures.map((f) => [f.teamPairingId, f.facts])),
        venues: r.data.venues,
        notices: r.data.notices,
      });
    });
    return () => {
      live = false;
    };
  }, [tournamentId, nonce, enabled]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...loaded, reload };
}
