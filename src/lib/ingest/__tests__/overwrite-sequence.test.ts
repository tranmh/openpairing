/**
 * Generated upload sequences against the planner (pure model of the sink):
 * after every step the oracle holds — the state after the overwrite is the
 * file again (planning the same file once more reports no change), and every
 * recognisable player kept its id. The real-DB twin with the real sink is
 * `overwrite.integration.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { planSwtOverwrite, type OverwriteCurrent, type OverwriteIncoming } from "../overwrite-plan";
import { buildIndividual, buildTeam, createdState, parseIncoming } from "./swt-spec";
import { individualSequence, teamSequence, type Step } from "./swt-sequence";

function run<S>(steps: Step<S>[], build: (spec: S) => Uint8Array, keysOf: (spec: S) => string[]) {
  let idOf = new Map<string, string>(); // person key → id
  let state: OverwriteCurrent | null = null;
  let fresh = 0;
  for (const step of steps) {
    const incoming: OverwriteIncoming = parseIncoming(build(step.spec));
    const keys = keysOf(step.spec); // by pairing number - 1
    if (!state) {
      idOf = new Map(keys.map((k) => [k, `id-${k}`]));
      state = createdState(incoming, (pn) => idOf.get(keys[pn - 1])!, (rank) => `team-${rank}`);
      continue;
    }
    const plan = planSwtOverwrite(state, incoming);
    if (!plan.ok) throw new Error(`step "${step.action}" refused: ${JSON.stringify(plan.refusals)}`);
    for (const key of step.stable) {
      const pn = keys.indexOf(key) + 1;
      expect(plan.write.playerMap.get(pn), `step "${step.action}": ${key} keeps its id`).toBe(idOf.get(key));
    }
    const next = new Map<string, string>();
    keys.forEach((k, i) => next.set(k, plan.write.playerMap.get(i + 1) ?? `new-${++fresh}`));
    idOf = next;
    const teamIds = new Map<number, string>();
    state = createdState(
      incoming,
      (pn) => idOf.get(keys[pn - 1])!,
      (rank) => {
        if (!teamIds.has(rank)) teamIds.set(rank, plan.write.teamMap.get(rank) ?? `new-team-${++fresh}`);
        return teamIds.get(rank)!;
      },
    );
    const again = planSwtOverwrite(state, incoming);
    expect(again.ok && again.report.unchanged, `step "${step.action}": the overwrite mirrors the file`).toBe(true);
  }
}

describe("SWT overwrite — generated sequences (planner model)", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`individual sequence, seed ${seed}`, () => {
      run(individualSequence(seed, 40), buildIndividual, (s) => s.players.map((p) => p.key));
    });
  }
  for (const seed of [11, 12, 13, 14]) {
    it(`team sequence, seed ${seed}`, () => {
      run(teamSequence(seed, 25), buildTeam, (s) => s.teams.flatMap((t) => t.members.map((m) => m.key)));
    });
  }
});
