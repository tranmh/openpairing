import type { AuditActorKind, AuditEventType, AuditSeverity } from "@/generated/prisma/enums";
import { getEntry } from "@/lib/audit/registry";

export type RawAuditEvent = {
  id: string;
  tournamentId: string;
  type: AuditEventType;
  severity: AuditSeverity;
  actorKind: AuditActorKind;
  actorUserId: string | null;
  actorLabel: string | null;
  actor: { id: string; name: string; email: string } | null;
  entityType: string | null;
  entityId: string | null;
  payload: { before?: Record<string, unknown>; after?: Record<string, unknown>; meta?: Record<string, unknown> } | Record<string, unknown>;
  createdAt: Date;
};

export type PublicAuditEvent = {
  id: string;
  tournamentId: string;
  type: AuditEventType;
  severity: AuditSeverity;
  actorRole: "arbiter" | "system" | "player";
  entityType: string | null;
  entityId: string | null;
  payload: { before?: Record<string, unknown>; after?: Record<string, unknown>; meta?: Record<string, unknown> };
  createdAt: Date;
};

function actorRoleFor(kind: AuditActorKind): PublicAuditEvent["actorRole"] {
  switch (kind) {
    case "USER": return "arbiter";
    case "SYSTEM": return "system";
    case "PORTAL_PLAYER": return "player";
  }
}

function stripFields(obj: Record<string, unknown> | undefined, fields: string[]): Record<string, unknown> | undefined {
  if (!obj) return obj;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (fields.includes(k)) continue;
    out[k] = v;
  }
  return out;
}

/**
 * `payload.meta` keys that are arbiter-facing notes and never leave the
 * dashboard. Kept here rather than in AUDIT_REGISTRY because the public audit
 * route ships registry entries to the client.
 *
 * - ROUND_GENERATED.startingOrderOverride: the round-1 "continue anyway over
 *   an unsorted starting order" record (criterion, FIDE flag, violations incl.
 *   team ids / names) — docs/plans/pre-r1-sort-transparency.md.
 */
const PUBLIC_META_REDACTIONS: Partial<Record<AuditEventType, string[]>> = {
  ROUND_GENERATED: ["startingOrderOverride"],
  // Team leagues (final review B1): the officials' rows carry user and
  // invitation ids; a captain's lineup row carries its open blocks, whose
  // params name the players of a lineup that is not public yet; its findings
  // (league WTO port, phase 4: the rules it breaks) are the director's.
  TEAM_UPDATED: ["openBlocks", "findings", "inviteId", "invitedById", "officialId", "newAccount", "via"],
};

/**
 * What the public projection is told about the tournament (the public audit
 * route reads it from the row it resolved; nothing else is queried).
 * `holdLeagueResults`: a league-mode division whose captain results are held
 * back until approved (`leagueReleaseResults` off) — the board results of
 * the director's entries and a dispute's final result stay out as well,
 * since the match they belong to may still be held (`reportVisibility`).
 */
export type PublicAuditContext = { holdLeagueResults?: boolean };

/** The steps of a captain report the public feed names; every other step is "reported". */
const PUBLIC_REPORT_STEPS = new Set(["approved", "official"]);

/**
 * A captain report trail row (`meta.report`, team leagues Phase 5): the row
 * stays (something happened to match X in round N), but never its board
 * results, claimed results, official scores or the raw report status — the
 * public surfaces show a held or disputed match without them (Phase 6 m7:
 * no raw `reportStatus` in public JSON).
 */
function reportTrailMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const step = typeof meta.report === "string" && PUBLIC_REPORT_STEPS.has(meta.report) ? meta.report : "reported";
  return { report: step, ...(meta.roundNumber !== undefined ? { roundNumber: meta.roundNumber } : {}) };
}

const HELD_RESULT_TYPES = new Set<AuditEventType>(["RESULT_ENTERED", "RESULT_OVERRIDDEN"]);

/**
 * Project a raw audit event onto its public-safe shape: drops actor identity
 * (replaced by a coarse role label), strips registry-listed PII fields from
 * payload before/after, and never returns user-internal ids.
 */
export function redactForPublic(ev: RawAuditEvent, ctx: PublicAuditContext = {}): PublicAuditEvent {
  const entry = getEntry(ev.type);
  const fields = entry.redactFields ?? [];
  const payload = ev.payload as { before?: Record<string, unknown>; after?: Record<string, unknown>; meta?: Record<string, unknown> };
  let before = stripFields(payload.before, fields);
  let after = stripFields(payload.after, fields);
  const metaFields = PUBLIC_META_REDACTIONS[ev.type];
  let meta = metaFields ? stripFields(payload.meta, metaFields) : payload.meta;

  if (meta && typeof meta.report === "string") {
    before = undefined;
    after = undefined;
    meta = reportTrailMeta(meta);
  } else if (ctx.holdLeagueResults) {
    if (HELD_RESULT_TYPES.has(ev.type) && meta?.teamPlay === true) meta = stripFields(meta, ["changes"]);
    if (ev.type === "DISPUTE_RESOLVED") {
      after = stripFields(after, ["finalResult"]);
      meta = stripFields(meta, ["resolution"]);
    }
  }

  return {
    id: ev.id,
    tournamentId: ev.tournamentId,
    type: ev.type,
    severity: ev.severity,
    actorRole: actorRoleFor(ev.actorKind),
    entityType: ev.entityType,
    entityId: ev.entityId,
    payload: {
      ...(before !== undefined ? { before } : {}),
      ...(after !== undefined ? { after } : {}),
      ...(meta !== undefined ? { meta } : {}),
    },
    createdAt: ev.createdAt,
  };
}
