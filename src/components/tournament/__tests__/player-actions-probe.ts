/**
 * Drives `usePlayerActions` (the players table's state and handlers) without
 * a DOM: a probe component calls the hook under the component harness
 * (src/test/component-harness.ts), so its `useState` slots are inspectable
 * and its handlers can be called like a click. Effects never run.
 *
 * The test file mocks `react` (harnessReact), `next/navigation`, `sonner` and
 * `../player-table-api` itself; this module only mounts.
 */
import { mountComponent } from "@/test/component-harness";
import { usePlayerActions, type PlayerActions } from "../use-player-actions";
import type { Player } from "../player-table-types";

export const INITIAL_PLAYERS = [
  { id: "p1", name: "Anna", active: false, startingRank: 1 },
] as unknown as Player[];

export function mountPlayerActions() {
  const probe: { actions: PlayerActions | null } = { actions: null };
  function Probe(props: Parameters<typeof usePlayerActions>[0]) {
    probe.actions = usePlayerActions(props);
    return null;
  }
  const mounted = mountComponent(Probe, {
    tournamentId: "t1",
    initialPlayers: INITIAL_PLAYERS,
    initialSubgroups: [],
    rrMode: "standard",
    hasRounds: true,
    fideRatingType: undefined,
    readOnly: false,
  });
  mounted.render();
  const playersSlot = mounted.slots.indexOf(INITIAL_PLAYERS);
  if (playersSlot < 0) throw new Error("usePlayerActions no longer keeps the players in a useState slot");
  return {
    actions: probe.actions!,
    /** The values the players list was set to, in order. */
    playersSet: () => mounted.setterCalls.filter((c) => c.slot === playersSlot).map((c) => c.value),
  };
}

/** Let the un-awaited `refreshPlayers()` of a handler finish. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
