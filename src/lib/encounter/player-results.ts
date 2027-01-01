/**
 * Encounters (docs/plans/swiss-encounters.md) are entered by the arbiter, one
 * single game after the other. A result submitted by a player — portal or
 * kiosk — names one result per pairing, so it cannot say which game it is
 * about: the routes answer 409 `{ error: apiError.encounterPlayerResults, code }`.
 */
import type { Prisma } from "@/generated/prisma/client";
import { loadStagePairingSystem } from "@/lib/results/round-system";
import { encounterConfigOf, encounterConfigOfRound, type EncounterColumns } from "./config";

/** The `code` of the portal / kiosk refusal. */
export const ENCOUNTER_PLAYER_RESULTS_CODE = "ENCOUNTER_PLAYER_RESULTS";

/** The `apiError` key of that refusal. */
export const ENCOUNTER_PLAYER_RESULTS_KEY = "encounterPlayerResults";

/** Whether the round's pairings are encounters; reads nothing with one game per round. */
export async function isEncounterRound(
  client: Pick<Prisma.TransactionClient, "stage">,
  tournament: Partial<EncounterColumns> & { type: string },
  round: { pairingSystem?: string | null; stageId?: string | null; koRoundIndex?: number | null },
): Promise<boolean> {
  if (!encounterConfigOf(tournament)) return false;
  const stagePairingSystem = await loadStagePairingSystem(client, round);
  return encounterConfigOfRound(tournament, { ...round, stagePairingSystem }) !== null;
}
