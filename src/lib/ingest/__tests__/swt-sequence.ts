/**
 * A seeded generator of SwissChess upload sequences for the overwrite tests:
 * a crafted tournament mutated step by step the way an arbiter works in
 * SwissChess (players added, deleted, withdrawn, reinstated, renamed,
 * ratings changed, rounds paired, results entered and corrected). Each step
 * is a spec (`IndividualSpec` / `TeamSpecFile`) the test turns into a file.
 *
 * The individual sequence also writes the same name twice (the "duplicate
 * name" mutation): a namesake with another club and rating, an entry typed
 * twice before round 1, or typed twice after the first has played. The
 * planner tells them apart by secondary evidence (club and ratings, game
 * history, interchangeable rows in starting-rank order). The generator
 * leaves out what the planner refuses by design (never a guess): deleting or
 * withdrawing one of two same-named rows before either has played (which one
 * went cannot be known), a third row of a name already twice, correcting a result of a same-named player (the
 * games no longer agree), pairing two same-named players against each other
 * (neither game history can be compared through a recognised opponent).
 */
import type { IndividualSpec, SpecPlayer, SpecResult, SpecRound, TeamSpecFile } from "./swt-spec";

/** mulberry32: small, seeded, deterministic. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Step<S> {
  /** What changed, for a failing test's message. */
  action: string;
  spec: S;
  /** Person keys whose row must keep its id (recognisable before and after). */
  stable: string[];
}

const RESULTS: SpecResult[] = ["1-0", "0-1", "½", "1-0", "0-1", "+-", "-+"];

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)];
}

function shuffle<T>(r: () => number, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Recognisable across a rename? Only with an id or a birth date the rename leaves. */
const hasId = (p: SpecPlayer) => Boolean(p.fideId || p.dsbId || (p.zps && p.member));

/** A player without any id or birth date: only the name and the secondary evidence recognise them. */
const plain = (p: SpecPlayer) => !hasId(p) && !p.birth;

function newPlayer(r: () => number, n: number): SpecPlayer {
  const kind = r();
  const base: SpecPlayer = { key: `k${n}`, name: `Gen${n},Player`, dwz: 1000 + Math.floor(r() * 1200) };
  if (kind < 0.35) return { ...base, fideId: String(900000 + n) };
  if (kind < 0.55) return { ...base, dsbId: `D${n}` };
  if (kind < 0.75) return { ...base, birth: `${String(1 + (n % 28)).padStart(2, "0")}.0${1 + (n % 9)}.${1960 + (n % 50)}` };
  return base;
}

/** An individual Swiss sequence of `steps` uploads. */
export function individualSequence(seed: number, steps: number): Step<IndividualSpec>[] {
  const r = rng(seed);
  let n = 0;
  const players: SpecPlayer[] = [];
  for (let i = 0; i < 6 + Math.floor(r() * 5); i++) players.push(newPlayer(r, ++n));
  if (r() < 0.5) {
    // The same entry typed twice in the first file: two rows identical but for the starting rank.
    const p: SpecPlayer = { key: `k${++n}`, name: `Gen${n},Player`, dwz: 1000 + Math.floor(r() * 1200) };
    players.push(p, { ...p, key: `k${++n}` });
  }
  const rounds: SpecRound[] = [];
  const planned = 7;
  const out: Step<IndividualSpec>[] = [];
  const snapshot = (action: string, stable: string[]): void => {
    out.push({
      action,
      spec: {
        players: players.map((p) => ({ ...p })),
        rounds: rounds.map((x) => ({ games: x.games.map((g) => ({ ...g })), byes: (x.byes ?? []).map((b) => ({ ...b })) })),
        planned,
      },
      stable,
    });
  };
  snapshot("initial", []);
  const played = (key: string) => rounds.some((x) => x.games.some((g) => g.w === key || g.b === key) || (x.byes ?? []).some((b) => b.p === key));
  const playedAGame = (key: string) => rounds.some((x) => x.games.some((g) => g.w === key || g.b === key));
  const nameOf = (key: string) => players.find((p) => p.key === key)?.name;
  /** Another player of the file carries the same name. */
  const namesake = (p: SpecPlayer) => players.some((q) => q !== p && q.name === p.name);
  const openRound = () => {
    const last = rounds.at(-1);
    return last && last.games.some((g) => g.r === "open") ? last : null;
  };

  while (out.length < steps) {
    const keys = players.map((p) => p.key);
    const actions: (() => string | null)[] = [
      () => {
        const p = newPlayer(r, ++n);
        const at = r() < 0.5 ? players.length : Math.floor(r() * (players.length + 1));
        players.splice(at, 0, p);
        return `add ${p.key} at ${at + 1}`;
      },
      () => {
        const free = players.filter((p) => !played(p.key) && !namesake(p));
        if (free.length === 0 || players.length <= 4) return null;
        const p = pick(r, free);
        players.splice(players.indexOf(p), 1);
        return `delete ${p.key}`;
      },
      () => {
        const active = players.filter((p) => !p.withdrawn);
        if (active.length <= 4) return null;
        const candidates = active.filter((p) => !namesake(p) || playedAGame(p.key));
        if (candidates.length === 0) return null;
        const p = pick(r, candidates);
        p.withdrawn = true;
        return `withdraw ${p.key}`;
      },
      () => {
        const out = players.filter((p) => p.withdrawn);
        if (out.length === 0) return null;
        const p = pick(r, out);
        p.withdrawn = false;
        return `reinstate ${p.key}`;
      },
      () => {
        const p = pick(r, players.filter(hasId).length > 0 ? players.filter(hasId) : players);
        p.name = `${p.name.split(",")[0]}x,Player`;
        return `rename ${p.key}`;
      },
      () => {
        const p = pick(r, players);
        p.dwz = (p.dwz ?? 1500) + 7;
        p.club = r() < 0.5 ? "SC Gen" : undefined;
        return `rating ${p.key}`;
      },
      () => {
        if (openRound() || rounds.length >= planned) return null;
        const active = shuffle(
          r,
          players.filter((p) => !p.withdrawn),
        ).map((p) => p.key);
        const round: SpecRound = { games: [], byes: [] };
        while (active.length >= 2) {
          const w = active.shift()!;
          // Never two same-named players against each other (see the module doc).
          const at = active.findIndex((k) => nameOf(k) !== nameOf(w));
          const [b] = active.splice(Math.max(at, 0), 1);
          round.games.push({ w, b, r: "open" });
        }
        if (active.length === 1) round.byes!.push({ p: active[0], kind: pick(r, ["full", "half", "zero"] as const) });
        rounds.push(round);
        return `pair round ${rounds.length}`;
      },
      () => {
        const round = openRound();
        if (!round) return null;
        for (const g of round.games) if (g.r === "open" && r() < 0.7) g.r = pick(r, RESULTS);
        return `results round ${rounds.length}`;
      },
      () => {
        const done = rounds.filter((x) => x !== openRound() && x.games.length > 0);
        if (done.length === 0) return null;
        const round = pick(r, done);
        const g = pick(r, round.games);
        const shared = (key: string) => players.some((p) => p.key !== key && p.name === nameOf(key));
        if (shared(g.w) || shared(g.b)) return null;
        g.r = pick(
          r,
          RESULTS.filter((x) => x !== g.r),
        );
        return `correct round ${rounds.indexOf(round) + 1}`;
      },
      () => {
        // Duplicate name: a namesake (another club and rating), or the same
        // entry typed twice once the first has played a game.
        // Never a third row of a name: which two of three rows are the two here cannot be known.
        const single = players.filter((q) => !namesake(q));
        if (single.length === 0) return null;
        const candidates = single.filter(plain);
        const p = pick(r, candidates.length > 0 ? candidates : single);
        const twice = plain(p) && playedAGame(p.key) && r() < 0.5;
        const key = `k${++n}`;
        const dup: SpecPlayer = twice
          ? { key, name: p.name, dwz: p.dwz, ...(p.club ? { club: p.club } : {}) }
          : { key, name: p.name, club: "SC Namesake", dwz: (p.dwz ?? 1500) + 101 };
        const at = Math.floor(r() * (players.length + 1));
        players.splice(at, 0, dup);
        return `duplicate name of ${p.key}${twice ? " (typed twice)" : ""} at ${at + 1}`;
      },
    ];
    const before = new Map(players.map((p) => [p.key, { name: p.name, id: hasId(p) }]));
    const action = pick(r, actions)();
    if (action === null) continue;
    // Recognisable: still in the file, and either carries an id or kept its name.
    const stable = players
      .filter((p) => before.has(p.key) && (before.get(p.key)!.id || before.get(p.key)!.name === p.name) && keys.includes(p.key))
      .map((p) => p.key);
    snapshot(action, stable);
  }
  return out;
}

/** A team Swiss sequence: teams fixed, players move, line-ups change, rounds and results. */
export function teamSequence(seed: number, steps: number): Step<TeamSpecFile>[] {
  const r = rng(seed);
  let n = 0;
  const boards = 2;
  const teams = Array.from({ length: 4 }, (_, t) => ({
    key: `T${t + 1}`,
    name: `Team ${t + 1}`,
    members: Array.from({ length: 3 }, () => {
      const p = newPlayer(r, ++n);
      return { ...p, fideId: p.fideId ?? String(800000 + n) };
    }),
  }));
  const rounds: TeamSpecFile["rounds"] = [];
  const planned = 5;
  const out: Step<TeamSpecFile>[] = [];
  const snapshot = (action: string, stable: string[]) =>
    out.push({
      action,
      spec: {
        teams: teams.map((t) => ({ ...t, members: t.members.map((m) => ({ ...m })) })),
        boards,
        planned,
        rounds: rounds.map((x) => ({ matches: x.matches.map((m) => ({ ...m, boards: (m.boards ?? []).map((b) => ({ ...b })) })) })),
      },
      stable,
    });
  snapshot("initial", []);
  const inRound = (key: string) => rounds.some((x) => x.matches.some((m) => (m.boards ?? []).some((b) => b.h === key || b.a === key)));
  while (out.length < steps) {
    const all = teams.flatMap((t) => t.members.map((m) => m.key));
    const actions: (() => string | null)[] = [
      () => {
        const t = pick(r, teams);
        const p = newPlayer(r, ++n);
        t.members.push({ ...p, fideId: p.fideId ?? String(800000 + n) });
        return `add ${p.key} to ${t.key}`;
      },
      () => {
        const from = pick(r, teams.filter((t) => t.members.length > boards));
        if (!from) return null;
        const movable = from.members.filter((m) => !inRound(m.key));
        if (movable.length === 0) return null;
        const p = pick(r, movable);
        const to = pick(r, teams.filter((t) => t !== from));
        from.members.splice(from.members.indexOf(p), 1);
        to.members.push(p);
        return `move ${p.key} ${from.key}→${to.key}`;
      },
      () => {
        const last = rounds.at(-1);
        if (rounds.length >= planned || (last && last.matches.some((m) => (m.boards ?? []).some((b) => b.r === "open")))) return null;
        const order = shuffle(r, teams);
        const matches = [];
        for (let i = 0; i + 1 < order.length; i += 2) {
          const [h, a] = [order[i], order[i + 1]];
          const hl = shuffle(r, h.members).slice(0, boards);
          const al = shuffle(r, a.members).slice(0, boards);
          matches.push({ home: h.key, away: a.key, boards: hl.map((m, k) => ({ h: m.key, a: al[k].key, r: "open" as SpecResult })) });
        }
        rounds.push({ matches });
        return `pair round ${rounds.length}`;
      },
      () => {
        const last = rounds.at(-1);
        if (!last) return null;
        for (const m of last.matches) for (const b of m.boards ?? []) if (b.r === "open" && r() < 0.8) b.r = pick(r, RESULTS);
        return `results round ${rounds.length}`;
      },
      () => {
        if (rounds.length < 2) return null;
        const round = pick(r, rounds.slice(0, -1));
        const b = pick(r, pick(r, round.matches).boards ?? []);
        if (!b) return null;
        b.r = pick(
          r,
          RESULTS.filter((x) => x !== b.r),
        );
        return "correct a board";
      },
      () => {
        const t = pick(r, teams);
        const p = pick(r, t.members);
        p.dwz = (p.dwz ?? 1500) + 11;
        return `rating ${p.key}`;
      },
    ];
    const action = pick(r, actions)();
    if (action === null) continue;
    // Team members carry FIDE ids: every player still present keeps its row.
    snapshot(action, teams.flatMap((t) => t.members.map((m) => m.key)).filter((k) => all.includes(k)));
  }
  return out;
}
