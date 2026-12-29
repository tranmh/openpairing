// Tournament image MCP tools (docs/plans/mcp-full-surface.md B3 "Images"),
// profile `full`. Wrap /api/tournaments/{id}/images[/{imageId}]: the arbiter
// management/moderation view of banner + gallery images (player uploads land
// as PENDING). Uploads (multipart) stay reachable through `call_api` only.
//
// Destructive (scope.ts): delete_tournament_image.

import { z } from "zod";
import { imagePatchSchema } from "@/lib/validations/tournament-image";
import { ApiCallError, type CallApiOptions } from "../api-client";
import { fill } from "../http";
import { apiErrorResult, apiResult } from "../result";
import { defineTool, type McpContext, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const IMAGES = `${T}/images`;
const IMAGE = `${T}/images/{imageId}`;

const tournamentId = z.string().trim().min(1).describe("Tournament id");
const imageId = z.string().trim().min(1).describe("Image id from list_tournament_images");

type ApiReq = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

async function call(ctx: McpContext, req: ApiReq) {
  try {
    return apiResult(await ctx.callApi(req), { restPath: req.path, restMethod: req.method });
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    throw err;
  }
}

function pathOf(template: string, args: { tournamentId: string } & Record<string, unknown>): string {
  return fill(template, { ...args, id: args.tournamentId });
}

type ImageArgs = { tournamentId: string; imageId: string };

const moderateInput = imagePatchSchema.extend({ tournamentId, imageId });

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_tournament_images",
    title: "List tournament images",
    description:
      "All images of a tournament incl. PENDING player uploads awaiting moderation: id, kind (BANNER/GALLERY), status (PENDING/APPROVED/REJECTED), caption, sortOrder, URLs. Any tournament type. Read-only.",
    group: "images",
    profile: "full",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: IMAGES }],
    annotations: { readOnlyHint: true, openWorldHint: false },
    handler: async (args: { tournamentId: string }, ctx) =>
      call(ctx, { method: "GET", path: pathOf(IMAGES, args) }),
  }),
  defineTool({
    name: "moderate_tournament_image",
    title: "Moderate tournament image",
    description:
      "Approve/reject an image (status), set caption or sortOrder, or promote to BANNER (an approved banner replaces the previous one, which is deleted). Gallery cap 20 → 409. An omitted caption is left untouched; null or an empty string clears it. Needs config permission.",
    group: "images",
    profile: "full",
    tier: "write",
    inputSchema: moderateInput,
    rest: [{ method: "PATCH", path: IMAGE }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args: ImageArgs & z.infer<typeof imagePatchSchema>, ctx) => {
      const body: Record<string, unknown> = {};
      for (const key of ["caption", "sortOrder", "status", "kind"] as const) {
        if (args[key] !== undefined) body[key] = args[key];
      }
      return call(ctx, { method: "PATCH", path: pathOf(IMAGE, args), body });
    },
  }),
  defineTool({
    name: "delete_tournament_image",
    title: "Delete tournament image",
    description:
      "DESTRUCTIVE: delete an image row and both stored files (full + thumbnail). Audit-logged; needs config permission.",
    group: "images",
    profile: "full",
    tier: "destructive",
    inputSchema: { tournamentId, imageId },
    rest: [{ method: "DELETE", path: IMAGE }],
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args: ImageArgs, ctx) => call(ctx, { method: "DELETE", path: pathOf(IMAGE, args) }),
  }),
];
