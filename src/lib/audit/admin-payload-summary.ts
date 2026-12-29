import type { AdminAuditEventType } from "@/generated/prisma/enums";

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asString(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/**
 * Compact one-line summary of an AdminAuditEvent payload for the
 * /admin/audit details column. Payloads arrive as untyped Json from the
 * DB — tolerate any shape and fall back to an empty string.
 */
export function summarizeAdminAuditPayload(
  type: AdminAuditEventType,
  payload: unknown,
): string {
  const p = asRecord(payload);
  if (!p) return "";
  switch (type) {
    case "USER_ROLE_CHANGED": {
      const before = asString(asRecord(p.before)?.role);
      const after = asString(asRecord(p.after)?.role);
      return before && after ? `${before} → ${after}` : "";
    }
    case "USER_UPDATED": {
      // Team leagues (Phase 5 review m4): a club's admins changed.
      const clubStep = asString(p.leagueClubOfficial);
      if (clubStep) return [`club admin ${clubStep}`, asString(p.clubName)].filter(Boolean).join(" · ");
      const before = asString(asRecord(p.before)?.name);
      const after = asString(asRecord(p.after)?.name);
      return before && after ? `${before} → ${after}` : "";
    }
    case "USER_CREATED":
    case "USER_DELETED":
      return asString(p.role) ?? "";
    case "USER_IMPERSONATED":
      return asString(p.targetRole) ?? "";
    case "USER_PASSWORD_RESET":
      return "";
    case "SYSTEM_SETTING_CHANGED": {
      const key = asString(p.key);
      const before = asString(p.before);
      const after = asString(p.after);
      if (key && before && after) return `${key}: ${before} → ${after}`;
      if (key && after) return `${key}: → ${after}`;
      return key ?? "";
    }
    case "API_TOKEN_CREATED": {
      // payload: { tokenId, name, prefix, scope, allowDestructive, expiresAt, by }
      const label = tokenLabel(p);
      const scope = asString(p.scope);
      const flags = scope ? `${scope}${p.allowDestructive === true ? "+destructive" : ""}` : "";
      return [label, flags].filter(Boolean).join(" · ");
    }
    case "API_TOKEN_REVOKED": {
      // payload (single):  { tokenId, name, prefix, by: "self" | "admin" }
      // payload (bulk):    { by: "password-change" | "password-reset" | "admin-reset", count }
      const by = asString(p.by);
      const count =
        typeof p.count === "number" && Number.isFinite(p.count)
          ? `${p.count} token${p.count === 1 ? "" : "s"}`
          : "";
      return [tokenLabel(p), count, by ? `by ${by}` : ""].filter(Boolean).join(" · ");
    }
  }
}

function tokenLabel(p: Record<string, unknown>): string {
  const name = asString(p.name);
  const prefix = asString(p.prefix);
  if (name && prefix) return `${name} (${prefix}…)`;
  return name ?? (prefix ? `${prefix}…` : "");
}
