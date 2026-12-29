import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { tools, PGN_UPLOAD_FIELD } from "../../tools/broadcast";
import { requireToolAccess, tierFailure } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { findRoute } from "../../api-catalog";
import { TOKENS, json, makeCtx, resultJson, run, toolByName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const B = "/api/tournaments/t1/broadcast";

type Parseable = { safeParse: (v: unknown) => { success: boolean; data?: unknown } };

describe("broadcast tool definitions", () => {
  it("exposes the 8 broadcast tools, all in the full profile", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "create_broadcast_source",
        "delete_broadcast_source",
        "list_broadcast_games",
        "list_broadcast_sources",
        "match_broadcast_game",
        "test_broadcast_connection",
        "update_broadcast_source",
        "upload_broadcast_pgn",
      ].sort(),
    );
    for (const t of tools) {
      expect(t.group).toBe("broadcast");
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

  it("derives tiers: GET → read + readOnlyHint, DELETE source → destructive, rest → write", () => {
    for (const t of tools) {
      const destructive = t.rest.some((r) => findRoute(r.method, r.path)?.destructive);
      const allGet = t.rest.every((r) => r.method === "GET");
      expect(t.tier, t.name).toBe(destructive ? "destructive" : allGet ? "read" : "write");
      expect(t.annotations?.readOnlyHint === true, t.name).toBe(allGet);
      expect(t.annotations?.destructiveHint === true, t.name).toBe(destructive);
    }
    expect(tool("delete_broadcast_source").tier).toBe("destructive");
  });

  it("keeps the per-kind URL refinement of broadcastSourceSchema", () => {
    const schema = tool("create_broadcast_source").inputSchema as Parseable;
    expect(schema.safeParse({ tournamentId: "t1", kind: "PGN_URL" }).success).toBe(false);
    expect(schema.safeParse({ tournamentId: "t1", kind: "PGN_URL", url: "ftp://x" }).success).toBe(false);
    expect(schema.safeParse({ tournamentId: "t1", kind: "PGN_URL", url: "https://x.org/a.pgn" }).success).toBe(true);
    expect(schema.safeParse({ tournamentId: "t1", kind: "LIVECHESS", url: "192.168.1.5:1982" }).success).toBe(true);
  });
});

describe("tier gating", () => {
  it("read tools accept an arbiter READ token, write tools need READ_WRITE", () => {
    expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool("list_broadcast_sources"))).toBeNull();
    expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool("list_broadcast_games"))).toBeNull();
    expect(tierFailure(TOKENS.player, "read")).toBe("FORBIDDEN");
    for (const name of [
      "create_broadcast_source",
      "update_broadcast_source",
      "match_broadcast_game",
      "test_broadcast_connection",
      "upload_broadcast_pgn",
    ]) {
      expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool(name)), name).not.toBeNull();
      expect(requireToolAccess({ auth: TOKENS.arbiterWrite }, tool(name)), name).toBeNull();
    }
  });

  it("delete_broadcast_source needs allowDestructive", () => {
    expect(requireToolAccess({ auth: TOKENS.arbiterWrite }, tool("delete_broadcast_source"))?.structuredContent).toMatchObject({
      code: "FORBIDDEN",
      required: "destructive",
    });
    expect(requireToolAccess({ auth: TOKENS.arbiterDestructive }, tool("delete_broadcast_source"))).toBeNull();
    expect(requireToolAccess({ auth: null }, tool("list_broadcast_sources"))?.structuredContent).toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });
});

describe("REST mapping", () => {
  it("list_broadcast_sources GETs the sources", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${B}/sources`]: json([{ id: "s1" }]) } });
    const r = await run(tool("list_broadcast_sources"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls).toEqual([expect.objectContaining({ method: "GET", path: `${B}/sources` })]);
    expect(resultJson(r)).toEqual([{ id: "s1" }]);
  });

  it("create_broadcast_source POSTs the parsed source without tournamentId", async () => {
    const schema = tool("create_broadcast_source").inputSchema as Parseable;
    const parsed = schema.safeParse({ tournamentId: "t1", kind: "PGN_URL", url: "https://x.org/a.pgn" });
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`POST ${B}/sources`]: json({ id: "s1", kind: "PGN_URL" }, 201) },
    });
    const r = await run(tool("create_broadcast_source"), parsed.data as Record<string, unknown>, ctx);
    expect(ctx.calls[0]).toMatchObject({
      method: "POST",
      path: `${B}/sources`,
      body: {
        kind: "PGN_URL",
        url: "https://x.org/a.pgn",
        pollSeconds: 10,
        roundId: null,
        boardMapping: null,
        suggestResults: false,
      },
    });
    expect(ctx.calls[0].body).not.toHaveProperty("tournamentId");
    expect(resultJson(r)).toEqual({ id: "s1", kind: "PGN_URL" });
  });

  it("update_broadcast_source PATCHes only the given fields (null kept to clear)", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PATCH ${B}/sources/s1`]: json({ id: "s1" }) } });
    await run(tool("update_broadcast_source"), { tournamentId: "t1", sourceId: "s1", status: "PAUSED", roundId: null }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "PATCH", path: `${B}/sources/s1` });
    expect(ctx.calls[0].body).toEqual({ status: "PAUSED", roundId: null });
  });

  it("delete_broadcast_source DELETEs and passes a 404 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`DELETE ${B}/sources/s9`]: json({ error: "Broadcast source not found" }, 404) },
    });
    const r = await run(tool("delete_broadcast_source"), { tournamentId: "t1", sourceId: "s9" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "DELETE", path: `${B}/sources/s9` });
    expect(ctx.calls[0].body).toBeUndefined();
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "Broadcast source not found" });
  });

  it("list_broadcast_games forwards roundId as a query", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${B}/games`]: json([]) } });
    await run(tool("list_broadcast_games"), { tournamentId: "t1", roundId: "r1" }, ctx);
    await run(tool("list_broadcast_games"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: `${B}/games`, query: { roundId: "r1" } });
    expect(ctx.calls[1].query).toEqual({});
  });

  it("match_broadcast_game POSTs pairingId/boardPairingId and passes a 409 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`POST ${B}/games/g1/match`]: json({ error: "already linked" }, 409) },
    });
    const r = await run(
      tool("match_broadcast_game"),
      { tournamentId: "t1", gameId: "g1", pairingId: "p1", boardPairingId: null },
      ctx,
    );
    expect(ctx.calls[0]).toMatchObject({
      method: "POST",
      path: `${B}/games/g1/match`,
      body: { pairingId: "p1", boardPairingId: null },
    });
    expect(r.structuredContent).toMatchObject({ status: 409 });
  });

  it("test_broadcast_connection POSTs { url }", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`POST ${B}/test-connection`]: json({ ok: true, eventCount: 1 }) },
    });
    const r = await run(tool("test_broadcast_connection"), { tournamentId: "t1", url: "ws://10.0.0.2:1982" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: `${B}/test-connection`, body: { url: "ws://10.0.0.2:1982" } });
    expect(resultJson(r)).toEqual({ ok: true, eventCount: 1 });
  });

  it("upload_broadcast_pgn sends the PGN as a multipart `file` part", async () => {
    const pgn = '[Event "Open"]\n[White "Müller"]\n\n1. e4 e5 *\n';
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`POST ${B}/upload`]: json({ sourceId: "s2", parsed: 1, matched: 1 }) },
    });
    const r = await run(tool("upload_broadcast_pgn"), { tournamentId: "t1", pgn }, ctx);
    expect(PGN_UPLOAD_FIELD).toBe("file");
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: `${B}/upload` });
    expect(ctx.calls[0].body).toBeUndefined();
    expect(ctx.calls[0].files).toEqual([
      {
        field: "file",
        filename: "upload.pgn",
        contentType: "application/x-chess-pgn",
        base64: Buffer.from(pgn, "utf8").toString("base64"),
      },
    ]);
    expect(Buffer.from(ctx.calls[0].files![0].base64, "base64").toString("utf8")).toBe(pgn);
    expect(resultJson(r)).toEqual({ sourceId: "s2", parsed: 1, matched: 1 });
  });

  it("upload_broadcast_pgn rejects empty PGN in its input schema", () => {
    const shape = tool("upload_broadcast_pgn").inputSchema as unknown as Record<string, Parseable>;
    expect(shape.pgn.safeParse("").success).toBe(false);
  });
});
