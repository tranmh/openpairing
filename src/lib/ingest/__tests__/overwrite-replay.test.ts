/**
 * Replay of real SwissChess round backups (`<name>.R00 … .Rnn`, then the
 * `.SWT`) under docs/tournaments/Schachturniere/ through the planner, the
 * way an arbiter uploads them after each round: every series is a chain of
 * overwrites of one tournament. The model of the state after each step is
 * the oracle of overwrite-sequence.test.ts (the tournament mirrors the file,
 * recognised players keep their ids). Only codes and counts are printed —
 * the files carry real names.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseSwt } from "@/lib/parsers/swt";
import { planSwtOverwrite, type OverwriteCurrent, type OverwriteIncoming } from "../overwrite-plan";
import { createdState } from "./swt-spec";

const ROOT = join(__dirname, "..", "..", "..", "..", "docs", "tournaments", "Schachturniere");

/** Every directory's series: base name → files in upload order (R00 … Rnn, then .SWT). */
function series(): { name: string; files: string[] }[] {
  const out: { name: string; files: string[] }[] = [];
  const walk = (dir: string) => {
    const entries = readdirSync(dir);
    const groups = new Map<string, string[]>();
    for (const e of entries) {
      const full = join(dir, e);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      const m = /^(.*)\.(R\d\d|SWT)$/i.exec(e);
      if (!m) continue;
      const list = groups.get(m[1]) ?? [];
      list.push(full);
      groups.set(m[1], list);
    }
    for (const [base, files] of groups) {
      if (!files.some((f) => /\.R\d\d$/i.test(f))) continue;
      const rank = (f: string) => (/\.SWT$/i.test(f) ? 1000 : Number(/\.R(\d\d)$/i.exec(f)![1]));
      out.push({ name: `${dir.slice(ROOT.length + 1)}/${base}`, files: files.sort((a, b) => rank(a) - rank(b)) });
    }
  };
  walk(ROOT);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

interface Tally {
  steps: number;
  /** Uploads refused (each may carry several refusals). */
  refusedSteps: number;
  unreadable: number;
  refused: Record<string, number>;
  asked: Record<string, number>;
  removed: number;
  /** Removed and added in one upload with a similar name: shown, never applied. */
  possibleRenames: number;
  /** Removed in an upload without any similar new name. */
  removedOutright: number;
  /** Removed players who had played or been paired here: their games go with them. */
  removedWithGames?: number;
  /** Entries renamed in SwissChess, kept by their games (`matchedBy: "games"`). */
  renamedByGames: number;
}

function replay(files: string[]): Tally {
  const tally: Tally = { steps: 0, refusedSteps: 0, unreadable: 0, refused: {}, asked: {}, removed: 0, possibleRenames: 0, removedOutright: 0, renamedByGames: 0 };
  let state: OverwriteCurrent | null = null;
  let ids = new Map<number, string>(); // pairing number of the last mirrored file → id
  let fresh = 0;
  for (const file of files) {
    const parsed = parseSwt(new Uint8Array(readFileSync(file)));
    if (!parsed.ok) {
      tally.unreadable++;
      continue;
    }
    const incoming: OverwriteIncoming =
      parsed.kind === "team" ? { kind: "team", input: parsed.input } : { kind: "individual", input: parsed.input };
    if (!state) {
      ids = new Map(incoming.input.players.map((p) => [p.pairingNumber, `id-${p.pairingNumber}`]));
      state = createdState(incoming, (pn) => ids.get(pn)!, (rank) => `team-${rank}`);
      continue;
    }
    tally.steps++;
    const plan = planSwtOverwrite(state, incoming);
    if (!plan.ok) {
      tally.refusedSteps++;
      for (const r of plan.refusals) tally.refused[`${r.code}/${r.variant}`] = (tally.refused[`${r.code}/${r.variant}`] ?? 0) + 1;
      continue; // a refused upload leaves the tournament as it was
    }
    for (const c of plan.confirmations) tally.asked[c.code] = (tally.asked[c.code] ?? 0) + 1;
    tally.removed += plan.report.counts.removed;
    for (const r of plan.report.players.removed) {
      const games = state.rounds.filter((rd) => rd.pairings.some((p) => p.white === r.id || p.black === r.id)).length;
      if (games > 0) tally.removedWithGames = (tally.removedWithGames ?? 0) + 1;
    }
    tally.possibleRenames += plan.report.players.possibleRenames.length;
    tally.renamedByGames += plan.report.players.kept.filter((k) => k.matchedBy === "games").length;
    tally.removedOutright += plan.report.counts.removed - plan.report.players.possibleRenames.length;
    const next = new Map<number, string>();
    for (const p of incoming.input.players) next.set(p.pairingNumber, plan.write.playerMap.get(p.pairingNumber) ?? `new-${++fresh}`);
    ids = next;
    const teamIds = new Map<number, string>();
    state = createdState(
      incoming,
      (pn) => ids.get(pn)!,
      (rank) => {
        if (!teamIds.has(rank)) teamIds.set(rank, plan.write.teamMap.get(rank) ?? `new-team-${++fresh}`);
        return teamIds.get(rank)!;
      },
    );
    const again = planSwtOverwrite(state, incoming);
    expect(again.ok && again.report.unchanged, `${file}: the overwrite mirrors the file`).toBe(true);
  }
  return tally;
}

describe.skipIf(!existsSync(ROOT))("SWT overwrite — replay of real round backups (planner model)", () => {
  it("every series replays: each step mirrors its file, nothing guessed, no one silently dropped", () => {
    const all = series();
    expect(all.length).toBeGreaterThan(20);
    const summary: Record<string, Tally> = {};
    for (const s of all) summary[s.name] = replay(s.files);

    const refused = Object.entries(summary).filter(([, t]) => Object.keys(t.refused).length > 0);
    const asked = Object.entries(summary).filter(([, t]) => Object.keys(t.asked).length > 0);
    console.log(
      `[replay] ${all.length} series, ${Object.values(summary).reduce((n, t) => n + t.steps, 0)} uploads, ` +
        `${Object.values(summary).reduce((n, t) => n + t.refusedSteps, 0)} refused; ` +
        `renamed and kept by their games: ${JSON.stringify(Object.fromEntries(Object.entries(summary).filter(([, t]) => t.renamedByGames).map(([k, t]) => [k, t.renamedByGames])))}; ` +
        `refused in ${refused.length}: ${JSON.stringify(Object.fromEntries(refused.map(([k, t]) => [k, t.refused])))}; ` +
        `asked in ${asked.length}: ${JSON.stringify(Object.fromEntries(asked.map(([k, t]) => [k, t.asked])))}; ` +
        `unreadable: ${JSON.stringify(Object.fromEntries(Object.entries(summary).filter(([, t]) => t.unreadable).map(([k, t]) => [k, t.unreadable])))}; ` +
        `removed (possible renames / outright / with games): ${JSON.stringify(Object.fromEntries(Object.entries(summary).filter(([, t]) => t.removed).map(([k, t]) => [k, `${t.possibleRenames}/${t.removedOutright}/${t.removedWithGames ?? 0}`])))}`,
    );

    // Consecutive backups of one tournament: never "another tournament", never "behind",
    // never refused (the Spilemesse tandem's entry typed twice, renamed in SwissChess
    // later, is told apart by its games), never a kind or shape mismatch.
    for (const [name, t] of Object.entries(summary)) {
      expect(Object.keys(t.asked).filter((c) => c !== "SWT_OVERWRITE_REMOVES_LINKED"), name).toEqual([]);
      expect(t.refused, name).toEqual({});
    }
  });
});
