// Pure presentation helpers shared by the account tokens page
// (api-tokens-manager.tsx) and the admin tokens dialog
// (components/admin/user-tokens-dialog.tsx). No React, no server imports.

import type { SerializedApiToken } from "@/lib/validations/api-token";

export type ApiTokenStatusValue = SerializedApiToken["status"];

/** Placeholder shown in the MCP snippet when the plaintext is not known. */
export const MCP_TOKEN_PLACEHOLDER = "<token>";

/** `.bg-tag` variant per status (all variants meet WCAG AA, see globals.css). */
export function statusTagVariant(status: ApiTokenStatusValue): "ok" | "warn" | "muted" {
  if (status === "active") return "ok";
  if (status === "expired") return "warn";
  return "muted";
}

/** i18n key (namespace `apiTokens`) for the status pill. */
export function statusLabelKey(
  status: ApiTokenStatusValue,
): "statusActive" | "statusExpired" | "statusRevoked" {
  if (status === "active") return "statusActive";
  if (status === "expired") return "statusExpired";
  return "statusRevoked";
}

/** i18n key (namespace `apiTokens`) for the scope column. */
export function scopeLabelKey(scope: SerializedApiToken["scope"]): "scopeRead" | "scopeReadWrite" {
  return scope === "READ_WRITE" ? "scopeReadWrite" : "scopeRead";
}

/**
 * MCP client configuration (the `mcpServers` shape used by Claude Desktop,
 * Cursor, …) pointing at this instance's `/api/mcp` with a Bearer header.
 */
export function buildMcpConfigSnippet(origin: string, token: string): string {
  const base = origin.replace(/\/+$/, "");
  return JSON.stringify(
    {
      mcpServers: {
        openpairing2: {
          url: `${base}/api/mcp`,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );
}

/** Locale-aware short date; `null` when the timestamp is absent or invalid. */
export function formatTokenDate(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(d);
}

/** Expiry `<option>` value for a schema value (`null` = never expires). */
export function expiryOptionValue(days: number | null): string {
  return days === null ? "never" : String(days);
}

/** Inverse of `expiryOptionValue`. Anything unparseable means "never". */
export function parseExpiryOptionValue(value: string): number | null {
  if (value === "never") return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}
