import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { tools } from "../../tools/images";
import { requireToolAccess } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { findRoute } from "../../api-catalog";
import { TOKENS, json, makeCtx, resultJson, run, toolByName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const I = "/api/tournaments/t1/images";

describe("images tool definitions", () => {
  it("exposes the 3 image tools in the full profile", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["delete_tournament_image", "list_tournament_images", "moderate_tournament_image"].sort(),
    );
    for (const t of tools) {
      expect(t.group).toBe("images");
      expect(t.profile).toBe("full");
    }
  });

  it("satisfies the registry invariants", () => {
    expect(() => assertRegistryInvariants(tools)).not.toThrow();
  });

  it("maps every rest[] entry to a catalogue route that curates the tool", () => {
    for (const t of tools) {
      for (const r of t.rest) {
        const entry = findRoute(r.method, r.path);
        expect(entry, `${t.name} ${r.method} ${r.path}`).toBeDefined();
        expect(entry!.path).toBe(r.path);
        expect(entry!.curated).toContain(t.name);
      }
    }
  });

  it("tiers: list read-only, moderate write, delete destructive", () => {
    expect(tool("list_tournament_images")).toMatchObject({ tier: "read", annotations: { readOnlyHint: true } });
    expect(tool("moderate_tournament_image").tier).toBe("write");
    expect(tool("delete_tournament_image")).toMatchObject({
      tier: "destructive",
      annotations: { destructiveHint: true },
    });
    expect(findRoute("DELETE", `${I}/x`)?.destructive).toBe(true);
  });
});

describe("tier gating", () => {
  it("gates each tool at its tier", () => {
    expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool("list_tournament_images"))).toBeNull();
    expect(requireToolAccess({ auth: TOKENS.player }, tool("list_tournament_images"))?.structuredContent).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool("moderate_tournament_image"))).not.toBeNull();
    expect(requireToolAccess({ auth: TOKENS.arbiterWrite }, tool("moderate_tournament_image"))).toBeNull();
    expect(requireToolAccess({ auth: TOKENS.arbiterWrite }, tool("delete_tournament_image"))?.structuredContent).toMatchObject({
      code: "FORBIDDEN",
      required: "destructive",
    });
    expect(requireToolAccess({ auth: TOKENS.arbiterDestructive }, tool("delete_tournament_image"))).toBeNull();
  });
});

describe("REST mapping", () => {
  it("list_tournament_images GETs the management list", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${I}`]: json({ images: [{ id: "i1" }] }) } });
    const r = await run(tool("list_tournament_images"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls).toEqual([expect.objectContaining({ method: "GET", path: I })]);
    expect(resultJson(r)).toEqual({ images: [{ id: "i1" }] });
  });

  it("moderate_tournament_image PATCHes only the patch fields", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PATCH ${I}/i1`]: json({ image: { id: "i1" } }) } });
    await run(
      tool("moderate_tournament_image"),
      { tournamentId: "t1", imageId: "i1", status: "APPROVED", caption: "Round 1", sortOrder: 2 },
      ctx,
    );
    expect(ctx.calls[0]).toMatchObject({ method: "PATCH", path: `${I}/i1` });
    expect(ctx.calls[0].body).toEqual({ status: "APPROVED", caption: "Round 1", sortOrder: 2 });
  });

  it("moderate_tournament_image passes a gallery-full 409 through", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PATCH ${I}/i1`]: json({ error: "Gallery full" }, 409) } });
    const r = await run(tool("moderate_tournament_image"), { tournamentId: "t1", imageId: "i1", status: "APPROVED" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 409, error: "Gallery full" });
  });

  it("delete_tournament_image DELETEs without a body", async () => {
    const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`DELETE ${I}/i%2F1`]: json({ ok: true }) } });
    const r = await run(tool("delete_tournament_image"), { tournamentId: "t1", imageId: "i/1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "DELETE", path: `${I}/i%2F1` });
    expect(ctx.calls[0].body).toBeUndefined();
    expect(resultJson(r)).toEqual({ ok: true });
  });
});
