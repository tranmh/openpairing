import { AuditEventType } from "@/generated/prisma/enums";
import type { AuditEventType as AuditEventTypeT, AuditSeverity } from "@/generated/prisma/enums";

export interface RegistryEntry {
  severity: AuditSeverity;
  publicVisible: boolean;
  redactFields?: string[];
  i18nKey: string;
}

// Fields that must be stripped from any payload before publishing it to the
// public audit feed. National-ID-equivalents (FIDE, DSB-PKZ, generic
// nationalId) are GDPR-grade identifiers and never belong on a public page,
// even though they're visible to arbiters in the dashboard view.
const PII_FIELDS = [
  "email",
  "phone",
  "birthDate",
  "address",
  "nationalId",
  "fideId",
  "pkz",
  // Money matters are between the player and the organiser.
  "entryFeeStatus",
  "feeAmount",
  "feeMethod",
  // Not PII but staff-only: the tournament staff's internal note
  // (docs/plans/jonas-swt-overwrite-remarks-age-class.md). The public remark
  // is public anyway and stays.
  "staffRemark",
];

export const AUDIT_REGISTRY: Record<AuditEventTypeT, RegistryEntry> = {
  // --- Tournament lifecycle ---
  TOURNAMENT_CREATED:        { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.TOURNAMENT_CREATED" },
  TOURNAMENT_SETTINGS_UPDATED: { severity: "NOTICE", publicVisible: true,  i18nKey: "auditEvents.TOURNAMENT_SETTINGS_UPDATED" },
  TOURNAMENT_STATUS_CHANGED: { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.TOURNAMENT_STATUS_CHANGED" },
  TOURNAMENT_RESET:          { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.TOURNAMENT_RESET" },
  TOURNAMENT_RESTORED:       { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.TOURNAMENT_RESTORED" },
  TOURNAMENT_SPLIT:          { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.TOURNAMENT_SPLIT" },
  TOURNAMENT_COPIED:         { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.TOURNAMENT_COPIED" },
  TOURNAMENT_DELETED:        { severity: "CRITICAL", publicVisible: false, i18nKey: "auditEvents.TOURNAMENT_DELETED" },

  // --- Players ---
  PLAYER_ADDED:              { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.PLAYER_ADDED",          redactFields: PII_FIELDS },
  PLAYER_UPDATED:            { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.PLAYER_UPDATED",        redactFields: PII_FIELDS },
  PLAYER_REMOVED:            { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.PLAYER_REMOVED",        redactFields: PII_FIELDS },
  PLAYER_BULK_REMOVED:       { severity: "CRITICAL", publicVisible: false, i18nKey: "auditEvents.PLAYER_BULK_REMOVED" },
  PLAYER_MOVED:              { severity: "CRITICAL", publicVisible: false, i18nKey: "auditEvents.PLAYER_MOVED" },
  PLAYER_BULK_ACTIVE_TOGGLED:{ severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.PLAYER_BULK_ACTIVE_TOGGLED" },
  PLAYER_WITHDRAWN:          { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.PLAYER_WITHDRAWN" },
  PLAYER_REINSTATED:         { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.PLAYER_REINSTATED" },
  STARTING_RANK_REGENERATED: { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.STARTING_RANK_REGENERATED" },
  RATING_UPDATED_VIA_LIST:   { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.RATING_UPDATED_VIA_LIST" },
  RATING_UPDATED_MANUALLY:   { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.RATING_UPDATED_MANUALLY" },
  RATING_SNAPSHOT_RESET:     { severity: "CRITICAL", publicVisible: false, i18nKey: "auditEvents.RATING_SNAPSHOT_RESET" },

  // --- Registrations & check-in ---
  REGISTRATION_CREATED:      { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.REGISTRATION_CREATED",  redactFields: PII_FIELDS },
  REGISTRATION_APPROVED:     { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.REGISTRATION_APPROVED", redactFields: PII_FIELDS },
  REGISTRATION_REJECTED:     { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.REGISTRATION_REJECTED", redactFields: PII_FIELDS },
  REGISTRATION_DELETED:      { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.REGISTRATION_DELETED",  redactFields: PII_FIELDS },
  TEAM_REGISTRATION_CREATED:  { severity: "INFO",    publicVisible: false, i18nKey: "auditEvents.TEAM_REGISTRATION_CREATED",  redactFields: PII_FIELDS },
  TEAM_REGISTRATION_APPROVED: { severity: "NOTICE",  publicVisible: false, i18nKey: "auditEvents.TEAM_REGISTRATION_APPROVED", redactFields: PII_FIELDS },
  TEAM_REGISTRATION_REJECTED: { severity: "NOTICE",  publicVisible: false, i18nKey: "auditEvents.TEAM_REGISTRATION_REJECTED", redactFields: PII_FIELDS },
  CHECKIN_RECORDED:          { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.CHECKIN_RECORDED" },
  CHECKIN_REMOVED:           { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.CHECKIN_REMOVED" },
  CHECKIN_MARKED_ABSENT:     { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.CHECKIN_MARKED_ABSENT" },

  // --- Teams ---
  TEAM_ADDED:                { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.TEAM_ADDED" },
  // `lineup`: the board → name list of a league lineup (Phase 4) — never public: a submitted lineup is the
  // captain's until both are in and the release rule allows (team leagues, Phase 6 review M1).
  TEAM_UPDATED:              { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.TEAM_UPDATED", redactFields: ["lineup"] },
  TEAM_REMOVED:              { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.TEAM_REMOVED" },
  TEAM_MEMBER_ADDED:         { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.TEAM_MEMBER_ADDED" },
  TEAM_MEMBER_REMOVED:       { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.TEAM_MEMBER_REMOVED" },

  // --- Rounds & pairings ---
  ROUND_GENERATED:           { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.ROUND_GENERATED" },
  ROUND_DELETED:             { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.ROUND_DELETED" },
  ROUND_REGENERATED:         { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.ROUND_REGENERATED" },
  ROUND_REOPENED:            { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.ROUND_REOPENED" },
  PAIRING_EDITED_MANUALLY:   { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.PAIRING_EDITED_MANUALLY" },
  CHESS960_POSITION_SET:     { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.CHESS960_POSITION_SET" },
  FORBIDDEN_PAIR_ADDED:      { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.FORBIDDEN_PAIR_ADDED" },
  FORBIDDEN_PAIR_REMOVED:    { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.FORBIDDEN_PAIR_REMOVED" },
  SUBGROUP_CREATED:          { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.SUBGROUP_CREATED" },
  SUBGROUP_UPDATED:          { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.SUBGROUP_UPDATED" },
  SUBGROUP_DELETED:          { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.SUBGROUP_DELETED" },
  BYE_ASSIGNED:              { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.BYE_ASSIGNED" },

  // --- Results ---
  RESULT_ENTERED:            { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.RESULT_ENTERED" },
  RESULT_OVERRIDDEN:         { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.RESULT_OVERRIDDEN" },
  RESULT_SUBMISSION_DECIDED: { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.RESULT_SUBMISSION_DECIDED" },
  DISPUTE_OPENED:            { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.DISPUTE_OPENED" },
  DISPUTE_RESOLVED:          { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.DISPUTE_RESOLVED" },

  // --- FIDE Mode ---
  // Public: whether a tournament runs (or ran) under the FIDE-mode hard lock
  // is exactly what players and verifiers are entitled to see — the TRF stamp
  // makes the same claim to the rating server. A revoke is CRITICAL because it
  // is irreversible and changes the tournament's conformance claim.
  FIDE_MODE_ENABLED:         { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.FIDE_MODE_ENABLED" },
  FIDE_MODE_REVOKED:         { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.FIDE_MODE_REVOKED" },

  // --- Config ---
  TIEBREAK_CONFIG_UPDATED:   { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.TIEBREAK_CONFIG_UPDATED" },
  CATEGORY_CONFIG_UPDATED:   { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.CATEGORY_CONFIG_UPDATED" },
  PRIZE_CONFIG_UPDATED:      { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.PRIZE_CONFIG_UPDATED" },
  REPORT_LAYOUT_UPDATED:     { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.REPORT_LAYOUT_UPDATED" },
  // Team leagues (final review B1): the director's internal remark, a host club's id, and a
  // postponement request's reason and proposed date stay off the public feed.
  SCHEDULE_UPDATED:          { severity: "NOTICE",   publicVisible: true,  i18nKey: "auditEvents.SCHEDULE_UPDATED", redactFields: ["directorRemark", "hostClubId", "reason", "proposedAt"] },
  DESCRIPTION_UPDATED:       { severity: "INFO",     publicVisible: true,  i18nKey: "auditEvents.DESCRIPTION_UPDATED" },

  // --- Collaborators ---
  COLLABORATOR_ADDED:        { severity: "CRITICAL", publicVisible: false, i18nKey: "auditEvents.COLLABORATOR_ADDED" },
  COLLABORATOR_REMOVED:      { severity: "CRITICAL", publicVisible: false, i18nKey: "auditEvents.COLLABORATOR_REMOVED" },
  COLLABORATOR_PERMISSION_CHANGED: { severity: "CRITICAL", publicVisible: false, i18nKey: "auditEvents.COLLABORATOR_PERMISSION_CHANGED" },

  // --- Backups ---
  BACKUP_CREATED:            { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.BACKUP_CREATED" },
  BACKUP_RESTORED:           { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.BACKUP_RESTORED" },
  BACKUP_PURGED:             { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.BACKUP_PURGED" },

  // --- System / cron ---
  SYSTEM_DWZ_SYNC:           { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.SYSTEM_DWZ_SYNC" },
  SYSTEM_AUTO_BACKUP:        { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.SYSTEM_AUTO_BACKUP" },
  SYSTEM_REMINDER_SENT:      { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.SYSTEM_REMINDER_SENT" },
  SYSTEM_MAGIC_LINK_ISSUED:  { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.SYSTEM_MAGIC_LINK_ISSUED" },
  // The arbiter's "Send reports now" (POST /api/tournaments/[id]/notify-completed).
  TOURNAMENT_COMPLETED_MAIL_SENT: { severity: "INFO", publicVisible: false, i18nKey: "auditEvents.TOURNAMENT_COMPLETED_MAIL_SENT" },

  // --- Broadcast ---
  BROADCAST_SOURCE_CREATED:  { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.BROADCAST_SOURCE_CREATED" },
  BROADCAST_SOURCE_UPDATED:  { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.BROADCAST_SOURCE_UPDATED" },
  BROADCAST_SOURCE_DELETED:  { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.BROADCAST_SOURCE_DELETED" },
  BROADCAST_GAME_MATCHED:    { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.BROADCAST_GAME_MATCHED" },

  // --- Online play (docs/plans/online-play.md) ---
  ONLINE_ROUND_STARTED:      { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.ONLINE_ROUND_STARTED" },
  ONLINE_GAME_CONTROLLED:    { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.ONLINE_GAME_CONTROLLED" },

  // --- Images (banner + gallery) ---
  IMAGE_UPLOADED:            { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.IMAGE_UPLOADED" },
  IMAGE_UPDATED:             { severity: "INFO",     publicVisible: false, i18nKey: "auditEvents.IMAGE_UPDATED" },
  IMAGE_MODERATED:           { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.IMAGE_MODERATED" },
  IMAGE_DELETED:             { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.IMAGE_DELETED" },

  // --- Multi-stage pipeline ---
  // Public: a stage transition changes who is still in the tournament, which is
  // exactly the kind of decision spectators and players are entitled to see
  // (same reasoning as ROUND_GENERATED / PLAYER_WITHDRAWN). CRITICAL because a
  // close materializes the next stage's field and a reopen throws it away; the
  // payload holds only ids, ranks and seeds — no PII to redact.
  STAGE_CLOSED:              { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.STAGE_CLOSED" },
  STAGE_REOPENED:            { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.STAGE_REOPENED" },

  // --- Explained blocks (docs/plans/arbiter-flexibility.md) ---
  // The arbiter accepted the consequence of an overridable block (reopen a
  // completed tournament, one more round than planned, an unsorted start), or
  // completed a stuck round by force. Both change what the tournament looks
  // like to players, so they are public and CRITICAL like ROUND_REOPENED.
  BLOCK_OVERRIDDEN:          { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.BLOCK_OVERRIDDEN" },
  ROUND_STATUS_FORCED:       { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.ROUND_STATUS_FORCED" },
  // Mid-event type conversion (Phase 3): decides how every later round is
  // paired and which rounds were kept or deleted.
  TOURNAMENT_TYPE_CONVERTED: { severity: "CRITICAL", publicVisible: true,  i18nKey: "auditEvents.TOURNAMENT_TYPE_CONVERTED" },
  // Access slips (docs/plans/offline-single-binary.md, Phase 4): a credential handed out or taken back — staff only, never the code.
  ACCESS_SLIP_ISSUED:        { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.ACCESS_SLIP_ISSUED" },
  ACCESS_SLIP_REVOKED:       { severity: "NOTICE",   publicVisible: false, i18nKey: "auditEvents.ACCESS_SLIP_REVOKED" },
};

// Compile-time exhaustiveness: a missing key would surface as a TS error, not a runtime one.
const _exhaustive: Record<AuditEventTypeT, RegistryEntry> = AUDIT_REGISTRY;
void _exhaustive;
void AuditEventType; // keep import for runtime exhaustiveness test

export function getEntry(type: AuditEventTypeT): RegistryEntry {
  return AUDIT_REGISTRY[type];
}
