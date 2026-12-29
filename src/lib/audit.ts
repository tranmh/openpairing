// Public surface preserved for existing imports. New code should prefer the
// granular modules in src/lib/audit/.
export { logAudit, AUDIT_SAMPLE_CAP } from "@/lib/audit/log";
export { userActor, systemActor, portalActor, hashEmail } from "@/lib/audit/actor";
export type { Actor } from "@/lib/audit/actor";
export { AUDIT_REGISTRY, getEntry } from "@/lib/audit/registry";
export type { RegistryEntry } from "@/lib/audit/registry";
export { pickChanged, diffArrays } from "@/lib/audit/diff";
export { redactForPublic } from "@/lib/audit/redact";
export type { RawAuditEvent, PublicAuditEvent } from "@/lib/audit/redact";

// Legacy payload shape types kept for callers still constructing payloads
// inline. Prefer `before`/`after` via the new logAudit signature for new code.
type RatingDelta = { old: number; new: number };

export type RatingUpdatedViaListPayload = {
  ratingListId: string;
  ratingListType: string;
  matchField: "fideId" | "nationalId";
  updatedPlayerCount: number;
  totalConsidered: number;
  sample: Array<{ playerId: string; delta: RatingDelta }>;
};

export type RatingUpdatedManuallyPayload = {
  playerId: string;
  fields: {
    ratingNational?: RatingDelta;
    ratingInternational?: RatingDelta;
  };
};

export type StartingRankRegeneratedPayload = {
  ranks: Array<{ playerId: string; old: number; new: number }>;
  reason: "manual" | "auto" | "random" | "manual-seeding" | "unrated-lottery";
};
