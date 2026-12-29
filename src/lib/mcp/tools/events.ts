// Event MCP tools (docs/plans/mcp-full-surface.md B3 "Events"). An event
// (Veranstaltung) groups several tournaments under one public page; it is
// type-agnostic, so every tool applies to all seven tournament types.
// Attaching a tournament is `attach_tournament_to_event` (tournaments group).

import { z } from "zod";
import { eventFormSchema } from "@/lib/validations/event";
import { seasonRolloverSchema } from "@/lib/validations/league";
import { fill, qs } from "../http";
import { apiResult } from "../result";
import { defineTool, type ToolDefinition } from "../types";
import { formValuesFromRecord } from "./tournaments";

const E = "/api/events/{id}";
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const eventId = z.string().trim().min(1).describe("Event id (from list_events)");

/** Every event form field optional, for the merge-style update. */
const eventPatchShape = z.object(eventFormSchema.shape).partial().shape;

type Obj = Record<string, unknown>;

/**
 * The rollover body (`seasonRolloverSchema`) plus the season id; `preview`
 * absent = preview (nothing written): the tool writes only on `preview: false`.
 */
const nextSeasonInput = seasonRolloverSchema.extend({
  eventId: z.string().trim().min(1).describe("The league season's event id (kind LEAGUE_SEASON)"),
  preview: z
    .boolean()
    .optional()
    .describe("Absent or true: answer the plan only, write nothing. false: create the next season (refusals: 409 with the plan)"),
});

const ePath = (args: { eventId: string }, suffix = "") => fill(E + suffix, { id: args.eventId });

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_events",
    title: "List events",
    description:
      "Events (groups of tournaments under one public page) the token owner created; admins see all. Returns id, name, slug, location, dates, organizer, tournament count; paginated (pageSize ≤ 200), q searches name/location/organizer.",
    group: "events",
    profile: "core",
    tier: "read",
    inputSchema: {
      page: z.number().int().min(1).optional(),
      pageSize: z.number().int().min(1).max(200).optional(),
      q: z.string().trim().max(200).optional(),
    },
    rest: [{ method: "GET", path: "/api/events" }],
    annotations: READ_ONLY,
    handler: async (args: { page?: number; pageSize?: number; q?: string }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: "/api/events",
          query: qs({ page: args.page, pageSize: args.pageSize, q: args.q || undefined }),
        }),
      ),
  }),
  defineTool({
    name: "get_event",
    title: "Get event",
    description:
      "One event with all its fields and its tournaments (id, name, type, status, slug, dates, player count). Owner or admin only.",
    group: "events",
    profile: "core",
    tier: "read",
    inputSchema: { eventId },
    rest: [{ method: "GET", path: E }],
    annotations: READ_ONLY,
    handler: async (args: { eventId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: ePath(args) })),
  }),
  defineTool({
    name: "create_event",
    title: "Create event",
    description:
      "Create an event that groups tournaments of any type under one public page. Only name is required; publicSlug (words of a-z / 0-9 joined by single hyphens, 3-80 chars, not id-shaped) is generated when omitted or blank; a given one another event holds: 409 slugAlreadyInUse. Attach tournaments afterwards with attach_tournament_to_event.",
    group: "events",
    profile: "core",
    tier: "write",
    inputSchema: eventFormSchema,
    rest: [{ method: "POST", path: "/api/events" }],
    annotations: { readOnlyHint: false, openWorldHint: false },
    handler: async (args: z.infer<typeof eventFormSchema>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: "/api/events", body: args })),
  }),
  defineTool({
    name: "update_event",
    title: "Update event",
    description:
      "Change an event: reads the current event, merges only the given fields and saves the full form (an empty string clears a text field). A publicSlug held by another event → 409; a changed publicSlug must meet the slug rule, the stored one (even one stored before the rule) keeps saving. Owner or admin only.",
    group: "events",
    profile: "core",
    tier: "write",
    inputSchema: { eventId, ...eventPatchShape },
    // GET first to merge: the PUT replaces every field and would otherwise
    // clear omitted ones and regenerate the slug.
    rest: [
      { method: "GET", path: E },
      { method: "PUT", path: E },
    ],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args: Obj & { eventId: string }, ctx) => {
      const path = ePath(args);
      const current = await ctx.callApi({ method: "GET", path });
      if (!current.ok || current.bodyKind !== "json") return apiResult(current);
      const patch: Obj = {};
      for (const [k, v] of Object.entries(args)) if (k !== "eventId" && v !== undefined) patch[k] = v;
      const body = { ...formValuesFromRecord(current.json, eventFormSchema.shape), ...patch };
      return apiResult(await ctx.callApi({ method: "PUT", path, body }));
    },
  }),
  defineTool({
    name: "delete_event",
    title: "Delete event",
    description:
      "Permanently delete an event. Its tournaments are detached (become standalone), not deleted. Owner or admin only; needs a token with destructive actions allowed.",
    group: "events",
    profile: "core",
    tier: "destructive",
    inputSchema: { eventId },
    rest: [{ method: "DELETE", path: E }],
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    handler: async (args: { eventId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "DELETE", path: ePath(args) })),
  }),
  defineTool({
    name: "list_event_eligible_tournaments",
    title: "List tournaments attachable to an event",
    description:
      "Tournaments (id, name, current eventId) that can be attached to this event: the owner's tournaments (admins: all) that are standalone or in another event, up to 200. Use with attach_tournament_to_event.",
    group: "events",
    profile: "core",
    tier: "read",
    inputSchema: { eventId },
    rest: [{ method: "GET", path: `${E}/eligible-tournaments` }],
    annotations: READ_ONLY,
    handler: async (args: { eventId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: ePath(args, "/eligible-tournaments") })),
  }),
  defineTool({
    name: "create_next_season",
    title: "Create next league season",
    description:
      "League seasons (SVW WTO § 11): previews by default (nothing written) the promotion / relegation plan per division with refusals; resend with preview: false to create the next season (divisions, teams; officials and squads carried unless carryOfficials / carrySquads false). Inputs: placements, tieDecisions, relegatedIn, declinedPromotions, declinedReprieves, relegationTargets. Team types.",
    group: "events",
    profile: "full",
    tier: "write",
    inputSchema: nextSeasonInput,
    rest: [{ method: "POST", path: "/api/league/seasons/{id}/rollover" }],
    annotations: { readOnlyHint: false, openWorldHint: false },
    handler: async ({ eventId: id, preview, ...rest }: z.infer<typeof nextSeasonInput>, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "POST",
          path: fill("/api/league/seasons/{id}/rollover", { id }),
          body: { ...rest, preview: preview !== false },
        }),
      ),
  }),
];
