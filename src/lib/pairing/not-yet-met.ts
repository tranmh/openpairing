/**
 * A round of pairs who have not met yet — the pre-filled round of a round
 * robin continued by hand after a mid-event type conversion
 * (docs/plans/arbiter-flexibility.md, Phase 3: Swiss / WAM → round robin,
 * Swiss team → team round robin). A Berger schedule from round 1 would
 * repeat games already played, so each remaining round is pre-filled here
 * and stays editable in the pairing editor.
 *
 * Pure. The pairs are a maximum matching over the "not met yet" graph
 * (Edmonds' blossom algorithm), so as many entrants as possible play; an odd
 * field gives one bye to the lowest-placed entrant with the fewest byes for
 * whom the others can still all be paired; whoever is left without an
 * opponent (nobody left to meet) gets a bye too. Colours follow the colour
 * allocation of FIDE C.04.3 (Dutch system, section E), the entrant's
 * colour difference being whites minus blacks of played games only:
 * grant both preferences; else the stronger preference (absolute: a
 * difference beyond ±1 or the same colour in the last two games; strong: a
 * difference of ±1; mild: a difference of 0, alternate from the last game);
 * else alternate from the most recent game in which the two had different
 * colours; else the preference of the higher-placed entrant; nobody with a
 * preference (no game yet): the higher-placed entrant White. Deterministic:
 * entrants are taken in the order given (the caller passes the starting
 * order).
 */

export interface NotYetMetEntrant {
  id: string;
  /** Games with white / black so far (team: home / away). */
  whites?: number;
  blacks?: number;
  lastColor?: "W" | "B" | null;
  /**
   * Colours of the played games in round order (unplayed games left out,
   * FIDE C.04.2 art. 3.4). When given, the last two entries decide an
   * absolute preference and the alternation rule; else only `lastColor` is
   * known.
   */
  colours?: readonly ("W" | "B")[];
  /** Byes received so far. */
  byes?: number;
}

export interface NotYetMetInput {
  /** The entrants to pair, in starting order. Withdrawn entrants are simply not passed. */
  entrants: readonly NotYetMetEntrant[];
  /** Pairs who already met (any order; ids not among the entrants are ignored). */
  met: readonly (readonly [string, string])[];
}

export interface NotYetMetPairing {
  white: string;
  black: string;
}

export interface NotYetMetRound {
  /** Board order: the pair with the higher-placed entrant first. */
  pairs: NotYetMetPairing[];
  /** Entrants without an opponent, in starting order. */
  byes: string[];
}

/**
 * Maximum cardinality matching of a general graph (Edmonds' blossom
 * algorithm, O(V³)). `adj[v]` lists v's neighbours; the result maps each
 * vertex to its partner, -1 when unmatched. Vertices are augmented from in
 * index order and neighbours tried in list order, so the result is
 * deterministic.
 */
export function maximumMatching(adj: readonly (readonly number[])[]): number[] {
  const n = adj.length;
  const match = new Array<number>(n).fill(-1);
  const parent = new Array<number>(n).fill(-1);
  const base = new Array<number>(n).fill(0);
  const used = new Array<boolean>(n).fill(false);
  const blossom = new Array<boolean>(n).fill(false);

  const lca = (x: number, y: number): number => {
    const seen = new Array<boolean>(n).fill(false);
    let a = x;
    for (;;) {
      a = base[a];
      seen[a] = true;
      if (match[a] === -1) break;
      a = parent[match[a]];
    }
    let b = y;
    for (;;) {
      b = base[b];
      if (seen[b]) return b;
      b = parent[match[b]];
    }
  };

  const markPath = (start: number, b: number, child: number) => {
    let v = start;
    let c = child;
    while (base[v] !== b) {
      blossom[base[v]] = true;
      blossom[base[match[v]]] = true;
      parent[v] = c;
      c = match[v];
      v = parent[match[v]];
    }
  };

  const findPath = (root: number): number => {
    used.fill(false);
    parent.fill(-1);
    for (let i = 0; i < n; i++) base[i] = i;
    used[root] = true;
    const queue = [root];
    for (let head = 0; head < queue.length; head++) {
      const v = queue[head];
      for (const to of adj[v]) {
        if (base[v] === base[to] || match[v] === to) continue;
        if (to === root || (match[to] !== -1 && parent[match[to]] !== -1)) {
          const current = lca(v, to);
          blossom.fill(false);
          markPath(v, current, to);
          markPath(to, current, v);
          for (let i = 0; i < n; i++) {
            if (blossom[base[i]]) {
              base[i] = current;
              if (!used[i]) {
                used[i] = true;
                queue.push(i);
              }
            }
          }
        } else if (parent[to] === -1) {
          parent[to] = v;
          if (match[to] === -1) return to;
          used[match[to]] = true;
          queue.push(match[to]);
        }
      }
    }
    return -1;
  };

  for (let i = 0; i < n; i++) {
    if (match[i] !== -1) continue;
    let v = findPath(i);
    while (v !== -1) {
      const pv = parent[v];
      const next = match[pv];
      match[v] = pv;
      match[pv] = v;
      v = next;
    }
  }
  return match;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** Matching over the not-yet-met graph of `members` (indexes into the entrant list). */
function matchAmong(members: readonly number[], ids: readonly string[], met: ReadonlySet<string>): number[] {
  const adj = members.map((a) =>
    members.flatMap((b, j) => (a !== b && !met.has(pairKey(ids[a], ids[b])) ? [j] : [])),
  );
  return maximumMatching(adj);
}

type Colour = "W" | "B";

/** Strength of a colour preference (C.04.3 A.6): absolute 3, strong 2, mild 1, none 0. */
interface Preference {
  colour: Colour | null;
  strength: 0 | 1 | 2 | 3;
  /** |whites - blacks|: an absolute preference with the wider difference wins (E.2). */
  difference: number;
}

const other = (c: Colour): Colour => (c === "W" ? "B" : "W");

/** The played colours, newest last (`colours`, else just `lastColor`). */
function colourSequence(e: NotYetMetEntrant): readonly Colour[] {
  if (e.colours) return e.colours;
  return e.lastColor ? [e.lastColor] : [];
}

function preference(e: NotYetMetEntrant): Preference {
  const diff = (e.whites ?? 0) - (e.blacks ?? 0);
  const seq = colourSequence(e);
  const last = seq.at(-1) ?? e.lastColor ?? null;
  const difference = Math.abs(diff);
  if (diff < -1) return { colour: "W", strength: 3, difference };
  if (diff > 1) return { colour: "B", strength: 3, difference };
  if (seq.length >= 2 && seq.at(-1) === seq.at(-2)) return { colour: other(seq.at(-1)!), strength: 3, difference };
  if (diff === -1) return { colour: "W", strength: 2, difference };
  if (diff === 1) return { colour: "B", strength: 2, difference };
  if (last) return { colour: other(last), strength: 1, difference };
  return { colour: null, strength: 0, difference };
}

/**
 * Colours of one pair, `a` the higher-placed entrant: FIDE C.04.3 E.1–E.4
 * (E.5's initial colour: the higher-placed White).
 */
function colours(a: NotYetMetEntrant, b: NotYetMetEntrant): NotYetMetPairing {
  const give = (aColour: Colour): NotYetMetPairing =>
    aColour === "W" ? { white: a.id, black: b.id } : { white: b.id, black: a.id };
  const pa = preference(a);
  const pb = preference(b);
  // E.1: grant both preferences (or the only one there is).
  if (pa.colour && pb.colour && pa.colour !== pb.colour) return give(pa.colour);
  if (pa.colour && !pb.colour) return give(pa.colour);
  if (!pa.colour && pb.colour) return give(other(pb.colour));
  if (!pa.colour) return give("W");
  // Same preference. E.2: the stronger one; both absolute: the wider difference.
  if (pa.strength !== pb.strength) return pa.strength > pb.strength ? give(pa.colour) : give(other(pa.colour));
  if (pa.strength === 3 && pa.difference !== pb.difference) {
    return pa.difference > pb.difference ? give(pa.colour) : give(other(pa.colour));
  }
  // E.3: alternate from the most recent game in which they had different colours.
  const sa = colourSequence(a);
  const sb = colourSequence(b);
  for (let k = 1; k <= Math.min(sa.length, sb.length); k++) {
    const ca = sa[sa.length - k];
    if (ca !== sb[sb.length - k]) return give(other(ca));
  }
  // E.4: the higher-placed entrant's preference.
  return give(pa.colour);
}

export function pairNotYetMet(input: NotYetMetInput): NotYetMetRound {
  const entrants = input.entrants;
  const ids = entrants.map((e) => e.id);
  const known = new Set(ids);
  const met = new Set(
    input.met.filter(([a, b]) => known.has(a) && known.has(b)).map(([a, b]) => pairKey(a, b)),
  );
  const all = entrants.map((_, i) => i);

  // An odd field: try the bye where it costs least (fewest byes so far, the
  // lowest-placed first) and keep the first choice that pairs everyone else.
  let members = all;
  let forcedBye: number | null = null;
  if (all.length % 2 === 1) {
    const candidates = [...all].sort(
      (x, y) => (entrants[x].byes ?? 0) - (entrants[y].byes ?? 0) || y - x,
    );
    for (const c of candidates) {
      const rest = all.filter((i) => i !== c);
      if (matchAmong(rest, ids, met).every((m) => m !== -1)) {
        members = rest;
        forcedBye = c;
        break;
      }
    }
  }

  const mate = matchAmong(members, ids, met);
  const pairs: { first: number; pairing: NotYetMetPairing }[] = [];
  const unpaired: number[] = forcedBye === null ? [] : [forcedBye];
  members.forEach((entrantIndex, j) => {
    const k = mate[j];
    if (k === -1) {
      unpaired.push(entrantIndex);
      return;
    }
    const other = members[k];
    if (entrantIndex < other) {
      pairs.push({ first: entrantIndex, pairing: colours(entrants[entrantIndex], entrants[other]) });
    }
  });
  pairs.sort((x, y) => x.first - y.first);
  return {
    pairs: pairs.map((p) => p.pairing),
    byes: unpaired.sort((x, y) => x - y).map((i) => ids[i]),
  };
}
