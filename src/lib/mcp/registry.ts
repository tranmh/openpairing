// Tool registry + profiles (docs/plans/mcp-full-surface.md B8, B9).
//
// Plugging in a tool module: the file under ./tools/ exports
// `export const tools: ToolDefinition[]`; import it below as
// `import { tools as <group>Tools } from "./tools/<file>"` and spread it into
// ALL_TOOLS. Nothing else changes: the route registers every selected tool in
// one loop, and registry.test.ts enforces the invariants.

import { z } from "zod";
import { TOOL_PROFILES, profileIncludes, type ToolDefinition, type ToolProfile } from "./types";
import { restIsDestructive } from "./context";

import { tools as publicTools } from "./tools/public";
import { tools as meTools } from "./tools/me";
import { tools as escapeHatchTools } from "./tools/escape-hatch";
// ─── Tool modules (B3). Add one import per module + spread it below. ────
import { tools as tournamentTools } from "./tools/tournaments";
import { tools as playerTools } from "./tools/players";
import { tools as roundTools } from "./tools/rounds";
import { tools as teamTools } from "./tools/teams";
import { tools as stageTools } from "./tools/stages";
import { tools as settingsTools } from "./tools/settings";
import { tools as operationsTools } from "./tools/operations";
import { tools as exportTools } from "./tools/exports";
import { tools as broadcastTools } from "./tools/broadcast";
import { tools as imageTools } from "./tools/images";
import { tools as eventTools } from "./tools/events";
import { tools as ratingListTools } from "./tools/rating-lists";
import { tools as adminTools } from "./tools/admin";
// ─────────────────────────────────────────────────────────────────────────

export const ALL_TOOLS: readonly ToolDefinition[] = [
  ...publicTools,
  ...meTools,
  ...tournamentTools,
  ...playerTools,
  ...roundTools,
  ...teamTools,
  ...stageTools,
  ...settingsTools,
  ...operationsTools,
  ...exportTools,
  ...broadcastTools,
  ...imageTools,
  ...eventTools,
  ...ratingListTools,
  ...adminTools,
  ...escapeHatchTools,
];

/** Max tools per profile (B8). `full` is uncapped. */
export const PROFILE_CAPS: Readonly<Record<Exclude<ToolProfile, "full">, number>> = {
  lean: 100,
  core: 155,
};

export const DEFAULT_TOOL_PROFILE: ToolProfile = "core";

/** Description cap (B2). */
export const MAX_DESCRIPTION_LENGTH = 400;

/** tools/list payload budget (B8). */
export const MAX_TOOLS_LIST_BYTES = 300 * 1024;

/** Tools whose `rest` may be empty: DB-direct public tools, whoami, list_api_routes. */
export const REST_EXEMPT_TOOLS: ReadonlySet<string> = new Set([
  "search_players",
  "get_player_rating_history",
  "search_clubs",
  "get_club_profile",
  "search_legacy_tournaments",
  "get_legacy_tournament",
  "get_health",
  "whoami",
  "list_api_routes",
  // call_api dispatches to any catalogue route; it maps no fixed REST call.
  "call_api",
]);

export function selectTools(profile: ToolProfile): ToolDefinition[] {
  return ALL_TOOLS.filter((t) => profileIncludes(profile, t.profile));
}

function isToolProfile(v: unknown): v is ToolProfile {
  return typeof v === "string" && (TOOL_PROFILES as readonly string[]).includes(v);
}

/** `?profile=` else `MCP_TOOL_PROFILE` env else "core"; invalid values fall through to the next source. */
export function profileFromRequest(req: Request | { url: string }): ToolProfile {
  let fromQuery: string | null = null;
  try {
    fromQuery = new URL(req.url, "http://localhost").searchParams.get("profile");
  } catch {
    fromQuery = null;
  }
  const normalizedQuery = fromQuery?.trim().toLowerCase();
  if (isToolProfile(normalizedQuery)) return normalizedQuery;
  const fromEnv = process.env.MCP_TOOL_PROFILE?.trim().toLowerCase();
  if (isToolProfile(fromEnv)) return fromEnv;
  return DEFAULT_TOOL_PROFILE;
}

// ─── Schema helpers (shared by the invariants and the size test) ───────

type ZodLike = { _zod?: { def?: { type?: string } } };

function isZodSchema(v: unknown): v is z.ZodType {
  return typeof v === "object" && v !== null && "_zod" in v;
}

/** The tool's inputSchema as a Zod object (raw shapes are wrapped), or null when it is not object-shaped. */
export function toolInputObject(tool: ToolDefinition): z.ZodType | null {
  const s = tool.inputSchema as unknown;
  if (isZodSchema(s)) {
    return (s as ZodLike)._zod?.def?.type === "object" ? s : null;
  }
  if (typeof s === "object" && s !== null) {
    const values = Object.values(s as Record<string, unknown>);
    if (values.every(isZodSchema)) return z.object(s as z.ZodRawShape);
  }
  return null;
}

/** JSON Schema as clients see it in tools/list (input side, like the SDK). */
export function toolInputJsonSchema(tool: ToolDefinition): Record<string, unknown> {
  const obj = toolInputObject(tool);
  if (!obj) throw new Error(`${tool.name}: inputSchema is not an object schema`);
  return z.toJSONSchema(obj, { io: "input" }) as Record<string, unknown>;
}

/** Approximation of the tools/list entries for `profile` (used for the payload budget). */
export function toolsListPayload(profile: ToolProfile): unknown[] {
  return selectTools(profile).map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: toolInputJsonSchema(t),
    ...(t.annotations ? { annotations: t.annotations } : {}),
  }));
}

/**
 * Registry invariants (registry.test.ts). Returns the list of violations;
 * an empty array means the registry is consistent.
 */
export function registryViolations(tools: readonly ToolDefinition[] = ALL_TOOLS): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const t of tools) {
    if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(t.name)) problems.push(`${t.name}: name is not snake_case`);
    if (seen.has(t.name)) problems.push(`${t.name}: duplicate name`);
    seen.add(t.name);
    if (!t.title.trim()) problems.push(`${t.name}: empty title`);
    if (!t.description.trim()) problems.push(`${t.name}: empty description`);
    if (t.description.length > MAX_DESCRIPTION_LENGTH) {
      problems.push(`${t.name}: description ${t.description.length} > ${MAX_DESCRIPTION_LENGTH} chars`);
    }
    if (!isToolProfile(t.profile)) problems.push(`${t.name}: invalid profile ${String(t.profile)}`);
    if (t.rest.length === 0 && !REST_EXEMPT_TOOLS.has(t.name)) problems.push(`${t.name}: rest[] is empty`);
    for (const r of t.rest) {
      if (!r.path.startsWith("/api/") || /[?#]/.test(r.path) || /:\w/.test(r.path)) {
        problems.push(`${t.name}: rest path ${r.path} is not a catalogue template (/api/…/{param})`);
      }
    }
    if (
      restIsDestructive(t.rest) &&
      t.tier !== "destructive" &&
      t.tier !== "admin" &&
      t.tier !== "super_admin"
    ) {
      problems.push(`${t.name}: wraps a destructive route but tier is ${t.tier}`);
    }
    if (t.group === "public" && t.tier !== "public") problems.push(`${t.name}: public group with tier ${t.tier}`);
    // readOnlyHint ⇔ every REST call is a GET. The hint is not cosmetic: it
    // relaxes the admin/super_admin gate to READ-scope tokens (tierFailure),
    // so a mutating tool must never claim it — and a GET-only tool should.
    if (t.rest.length > 0) {
      const allGet = t.rest.every((r) => r.method === "GET");
      const readOnly = t.annotations?.readOnlyHint === true;
      if (readOnly && !allGet) {
        problems.push(`${t.name}: readOnlyHint is true but rest[] has a non-GET call`);
      } else if (!readOnly && allGet) {
        problems.push(`${t.name}: every rest[] call is a GET but readOnlyHint is not true`);
      }
    }
    if (!toolInputObject(t)) {
      problems.push(`${t.name}: inputSchema must be a raw shape or z.object (tools/list needs an object schema)`);
    } else {
      try {
        toolInputJsonSchema(t);
      } catch (err) {
        problems.push(`${t.name}: z.toJSONSchema failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  for (const [profile, cap] of Object.entries(PROFILE_CAPS)) {
    const count = tools.filter((t) => profileIncludes(profile as ToolProfile, t.profile)).length;
    if (count > cap) problems.push(`profile ${profile}: ${count} tools > cap ${cap}`);
  }
  return problems;
}

/** Throws with every violation listed; a no-op for a consistent registry. */
export function assertRegistryInvariants(tools: readonly ToolDefinition[] = ALL_TOOLS): void {
  const problems = registryViolations(tools);
  if (problems.length > 0) {
    throw new Error(`MCP registry invariants violated:\n- ${problems.join("\n- ")}`);
  }
}
