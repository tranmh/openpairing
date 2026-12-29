import {
  identityKeyFor,
  type RawSearchEntry,
} from "@/lib/rating-lists/search-merge";
import { normalizeGermanName } from "@/lib/rating-lists/name-normalize";
import { clubKeyFor, zpsFromClubKey } from "./club-key";

/**
 * Pure club aggregation — turns a stream of rating-list rows into one record
 * per club, with member counts and DWZ/Elo aggregates. No DB access, so it is
 * fully unit-testable; the streaming + upsert lives in `refresh-clubs.ts`.
 *
 * Member counts are over **distinct humans** (via the same `identityKeyFor`
 * the search merge uses), so a player who appears in both the DWZ list and a
 * FIDE list counts once. DWZ aggregates come only from DWZ-type rows and Elo
 * aggregates only from FIDE Standard rows, each de-duplicated per human (best
 * rating wins) before averaging.
 */

export interface ClubAggInput {
  id: string;
  rating: number;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  federation: string | null;
  club: string | null;
  membershipActive: boolean | null;
  listType: string;
}

export interface AggregatedClub {
  clubKey: string;
  name: string;
  zps: string | null;
  federation: string | null;
  memberCount: number;
  avgDwz: number | null;
  topDwz: number | null;
  avgElo: number | null;
  topElo: number | null;
}

interface Accumulator {
  clubKey: string;
  /** club-name string → weighted votes (active membership weighs far more). */
  nameVotes: Map<string, number>;
  fedVotes: Map<string, number>;
  humans: Set<string>;
  /** identity → best DWZ rating for that human. */
  dwz: Map<string, number>;
  /** identity → best FIDE Standard rating for that human. */
  elo: Map<string, number>;
}

function topVote(votes: Map<string, number>): string | null {
  let best: string | null = null;
  let bestCount = -1;
  for (const [value, count] of votes) {
    if (count > bestCount) {
      bestCount = count;
      best = value;
    }
  }
  return best;
}

function mean(values: Iterable<number>): number | null {
  let sum = 0;
  let n = 0;
  for (const v of values) {
    sum += v;
    n++;
  }
  return n === 0 ? null : Math.round(sum / n);
}

function max(values: Iterable<number>): number | null {
  let m: number | null = null;
  for (const v of values) {
    if (m === null || v > m) m = v;
  }
  return m;
}

function mergeInto(target: Accumulator, src: Accumulator): void {
  for (const [k, v] of src.nameVotes)
    target.nameVotes.set(k, (target.nameVotes.get(k) ?? 0) + v);
  for (const [k, v] of src.fedVotes)
    target.fedVotes.set(k, (target.fedVotes.get(k) ?? 0) + v);
  for (const h of src.humans) target.humans.add(h);
  for (const [id, r] of src.dwz) {
    const prev = target.dwz.get(id);
    if (prev === undefined || r > prev) target.dwz.set(id, r);
  }
  for (const [id, r] of src.elo) {
    const prev = target.elo.get(id);
    if (prev === undefined || r > prev) target.elo.set(id, r);
  }
}

/** Stateful, streaming-friendly aggregator. Feed rows with `add`, then call
 *  `finish` once to materialize the per-club records. */
export function createClubAggregator() {
  const accs = new Map<string, Accumulator>();
  // Learned from DSB rows: normalized club name → vkz clubKey → vote count.
  // At finish, name-keyed groups (FIDE-only members) fold into the DSB club
  // that shares their name, so one physical club isn't split in two.
  const nameToVkz = new Map<string, Map<string, number>>();

  function add(row: ClubAggInput): void {
    const clubKey = clubKeyFor(row);
    if (!clubKey) return;

    const club = row.club?.trim();
    if (clubKey.startsWith("vkz:") && club) {
      const norm = normalizeGermanName(club);
      let votes = nameToVkz.get(norm);
      if (!votes) {
        votes = new Map();
        nameToVkz.set(norm, votes);
      }
      votes.set(clubKey, (votes.get(clubKey) ?? 0) + 1);
    }

    let acc = accs.get(clubKey);
    if (!acc) {
      acc = {
        clubKey,
        nameVotes: new Map(),
        fedVotes: new Map(),
        humans: new Set(),
        dwz: new Map(),
        elo: new Map(),
      };
      accs.set(clubKey, acc);
    }

    const identity = identityKeyFor({
      id: row.id,
      fideId: row.fideId,
      pkz: row.pkz,
      nationalId: row.nationalId,
    } as RawSearchEntry);
    acc.humans.add(identity);

    if (club) {
      const weight = row.membershipActive === true ? 1000 : 1;
      acc.nameVotes.set(club, (acc.nameVotes.get(club) ?? 0) + weight);
    }
    const fed = row.federation?.trim();
    if (fed) acc.fedVotes.set(fed, (acc.fedVotes.get(fed) ?? 0) + 1);

    if (row.rating > 0) {
      if (row.listType === "DWZ") {
        const prev = acc.dwz.get(identity);
        if (prev === undefined || row.rating > prev) {
          acc.dwz.set(identity, row.rating);
        }
      } else if (row.listType === "FIDE_STANDARD") {
        const prev = acc.elo.get(identity);
        if (prev === undefined || row.rating > prev) {
          acc.elo.set(identity, row.rating);
        }
      }
    }
  }

  function finish(eloByFideId?: Map<string, number>): AggregatedClub[] {
    // Fold each name-keyed group (FIDE-only members of a German club) into the
    // DSB vkz club that shares its normalized name, if one exists.
    for (const [clubKey, acc] of [...accs]) {
      if (!clubKey.startsWith("name:")) continue;
      const norm = clubKey.slice("name:".length);
      const target = topVote(nameToVkz.get(norm) ?? new Map());
      if (target && target !== clubKey) {
        const targetAcc = accs.get(target);
        if (targetAcc) {
          mergeInto(targetAcc, acc);
          accs.delete(clubKey);
        }
      }
    }

    const out: AggregatedClub[] = [];
    for (const acc of accs.values()) {
      // Attach each member's FIDE Standard rating by their FIDE-ID. Members
      // identified by a FIDE-ID have the identity key "fide:<id>" (see
      // identityKeyFor). Their FIDE row often isn't in this club's group —
      // FIDE lists rarely carry the German club name — so the in-group Elo
      // (acc.elo) misses it. Looking it up by FIDE-ID is the same join the
      // roster uses, keeping club Elo consistent with the member list.
      if (eloByFideId) {
        for (const identity of acc.humans) {
          if (!identity.startsWith("fide:") || acc.elo.has(identity)) continue;
          const rating = eloByFideId.get(identity.slice("fide:".length));
          if (rating !== undefined && rating > 0) acc.elo.set(identity, rating);
        }
      }

      const zps = zpsFromClubKey(acc.clubKey);
      const name =
        topVote(acc.nameVotes) ?? (zps ? `Verein ${zps}` : acc.clubKey);
      out.push({
        clubKey: acc.clubKey,
        name,
        zps,
        federation: topVote(acc.fedVotes),
        memberCount: acc.humans.size,
        avgDwz: mean(acc.dwz.values()),
        topDwz: max(acc.dwz.values()),
        avgElo: mean(acc.elo.values()),
        topElo: max(acc.elo.values()),
      });
    }
    return out;
  }

  return { add, finish };
}

/** Convenience one-shot aggregation over an in-memory list (used in tests).
 *  `eloByFideId` optionally attaches members' FIDE Standard ratings by ID. */
export function aggregateClubs(
  rows: Iterable<ClubAggInput>,
  eloByFideId?: Map<string, number>,
): AggregatedClub[] {
  const agg = createClubAggregator();
  for (const row of rows) agg.add(row);
  return agg.finish(eloByFideId);
}
