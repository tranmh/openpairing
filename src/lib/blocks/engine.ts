/**
 * The ENGINE_FAILED block of a Swiss / Swiss-team generation: the pairing
 * program found no legal pairing (or crashed). Not overridable — there is
 * nothing to accept — but never a dead end: the arbiter can pair the round by
 * hand (where a hand-made round exists: individual Swiss today, every type in
 * Phase 2), try the other FIDE-endorsed engine for this one round
 * (`POST /rounds?engine=<other>`), or open the settings.
 */
import type { PairingEngineType } from "@/generated/prisma/client";
import type { WorkaroundId } from "./definitions";
import type { BlockInstance } from "./response";

export const ENGINE_NAMES: Record<PairingEngineType, string> = {
  BBP_PAIRINGS: "bbpPairings",
  JAVAFO: "JaVaFo",
};

export function otherEngine(engine: PairingEngineType): PairingEngineType {
  return engine === "JAVAFO" ? "BBP_PAIRINGS" : "JAVAFO";
}

export function engineFailedBlock(args: {
  /** The engine's own message: kept as `error` (existing clients) and as the block's detail. */
  message: string;
  /** The engine that just failed. */
  engine: PairingEngineType;
  /** A hand-made round exists for this system (`POST /rounds?manual=1`). */
  manualRound: boolean;
}): BlockInstance {
  const other = otherEngine(args.engine);
  const workarounds: WorkaroundId[] = [
    ...(args.manualRound ? (["pairManually"] as const) : []),
    "tryOtherEngine",
    "openSettings",
  ];
  return {
    code: "ENGINE_FAILED",
    error: { text: args.message },
    detail: args.message,
    workarounds,
    workaroundParams: { tryOtherEngine: { engine: other, engineName: ENGINE_NAMES[other] } },
  };
}
