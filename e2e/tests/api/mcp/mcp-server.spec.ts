/**
 * MCP server end to end (docs/plans/mcp-full-surface.md step 11).
 *
 * Every tool call here goes JSON-RPC → /api/mcp → tier gate → loopback REST
 * hop with the caller's Bearer token → real route handler, so these flows
 * exercise the whole stack: token verification, proxy hints, REST guards,
 * the pairing engine and the MCP result mapping.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, deleteUserCascade } from "../../../fixtures/roles";
import { mintApiToken } from "../../../helpers/api-token";
import { uniqueId } from "../../../helpers/unique-id";
import {
  callTool,
  callToolJson,
  initialize,
  rpc,
  toolText,
} from "../../../helpers/mcp";

interface TrimmedTournament {
  id: string;
  name: string;
  type: string;
  publicSlug?: string;
}

interface TrimmedPlayer {
  id: string;
  name: string;
  startingRank?: number;
}

interface Side {
  id: string;
  name?: string;
}

interface IndividualRound {
  kind: "individual";
  roundNumber: number;
  status: string;
  pairings: Array<{ id: string; board?: number; white: Side; black: Side | null; result?: string }>;
}

interface TeamRound {
  kind: "team";
  roundNumber: number;
  status: string;
  matches: Array<{
    id: string;
    home: Side;
    away: Side | null;
    homeScore?: number;
    awayScore?: number;
    boards: Array<{ id: string; board?: number; white: Side; black: Side | null; result?: string }>;
  }>;
}

function toolNames(res: Awaited<ReturnType<typeof rpc>>): string[] {
  return (res.message?.result?.tools ?? []).map((t) => t.name);
}

test.describe("MCP server — protocol surface", () => {
  test("initialize + tools/list, profiles", async () => {
    const init = await initialize();
    expect(init.status).toBe(200);
    expect(init.message?.result?.serverInfo).toMatchObject({ name: "openpairing2-mcp" });

    const list = await rpc("tools/list", {});
    expect(list.status).toBe(200);
    const names = toolNames(list);
    for (const n of ["get_health", "list_tournaments", "call_api", "list_api_routes", "generate_round"]) {
      expect(names).toContain(n);
    }

    const lean = await rpc("tools/list", {}, { profile: "lean" });
    expect(lean.status).toBe(200);
    const leanNames = toolNames(lean);
    expect(leanNames.length).toBeGreaterThan(0);
    expect(leanNames.length).toBeLessThan(names.length);
    expect(leanNames).toContain("call_api");
    expect(leanNames).not.toContain("create_team"); // teams are core

    const full = await rpc("tools/list", {}, { profile: "full" });
    expect(toolNames(full).length).toBeGreaterThan(names.length);
  });

  test("anonymous: public tools work, tournament tools need a token", async () => {
    const health = await callTool("get_health", {});
    expect(health.status).toBe(200);
    expect(health.message?.result?.isError).not.toBe(true);

    const list = await callTool("list_tournaments", {});
    expect(list.status).toBe(200);
    expect(list.message?.result?.isError).toBe(true);
    expect(list.message?.result?.structuredContent).toMatchObject({
      code: "UNAUTHENTICATED",
      required: "read",
    });
  });
});

test.describe("MCP server — tournament flows over tools/call", () => {
  test("SWISS: create → bulk players → generate → get_round → results → standings → TRF → checklist", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver, { scope: "READ_WRITE" });
      const opts = { token };

      const t = await callToolJson<TrimmedTournament>(
        "create_tournament",
        { name: `MCP Swiss ${uniqueId()}`, type: "SWISS", rounds: 3 },
        opts,
      );
      expect(t.id).toBeTruthy();
      expect(t.type).toBe("SWISS");

      const listed = await callToolJson<{ tournaments: Array<{ id: string }> }>(
        "list_tournaments",
        { scope: "mine" },
        opts,
      );
      expect(listed.tournaments.map((x) => x.id)).toContain(t.id);

      const players = Array.from({ length: 6 }, (_, i) => ({
        name: `Swiss Player ${i + 1}`,
        ratingNational: 2000 - i * 50,
        ratingInternational: 2000 - i * 50,
      }));
      const bulk = await callToolJson<{ imported: number }>(
        "add_players_bulk",
        { tournamentId: t.id, players },
        opts,
      );
      expect(bulk.imported).toBe(6);

      const roster = await callToolJson<TrimmedPlayer[]>("list_players", { tournamentId: t.id }, opts);
      expect(roster).toHaveLength(6);

      const gen = await callTool("generate_round", { tournamentId: t.id, force: true }, opts);
      expect(gen.message?.result?.isError, toolText(gen)).not.toBe(true);

      const round = await callToolJson<IndividualRound>(
        "get_round",
        { tournamentId: t.id, roundNumber: 1 },
        opts,
      );
      expect(round.kind).toBe("individual");
      expect(round.pairings).toHaveLength(3);
      for (const p of round.pairings) {
        expect(p.white?.id).toBeTruthy();
        expect(p.black?.id).toBeTruthy();
      }

      const entered = await callTool(
        "enter_results",
        {
          tournamentId: t.id,
          roundNumber: 1,
          results: round.pairings.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
        },
        opts,
      );
      expect(entered.message?.result?.isError, toolText(entered)).not.toBe(true);

      const after = await callToolJson<IndividualRound>(
        "get_round",
        { tournamentId: t.id, roundNumber: 1 },
        opts,
      );
      expect(after.status).toBe("COMPLETED");
      expect(after.pairings.every((p) => p.result === "WHITE_WIN")).toBe(true);

      const standings = await callToolJson<{ rows: Array<{ name?: string; playerName?: string; score?: number }> }>(
        "get_standings",
        { tournamentId: t.id },
        opts,
      );
      expect(standings.rows).toHaveLength(6);
      const winners = new Set(round.pairings.map((p) => p.white.id));
      expect(standings.rows.filter((r) => r.score === 1)).toHaveLength(winners.size);

      // call_api escape hatch: a route with no dedicated assertion above.
      const checklist = await callTool(
        "call_api",
        { method: "GET", path: `/api/tournaments/${t.id}/checklist` },
        opts,
      );
      expect(checklist.message?.result?.isError, toolText(checklist)).not.toBe(true);
      expect(() => JSON.parse(toolText(checklist))).not.toThrow();

      // Text export: TRF-16 (player lines start with "001").
      const trf = await callTool("export_trf", { tournamentId: t.id }, opts);
      expect(trf.message?.result?.isError, toolText(trf)).not.toBe(true);
      expect(toolText(trf)).toMatch(/^001 /m);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("SWISS_TEAM: create → teams + members → generate → board results → standings", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver, { scope: "READ_WRITE" });
      const opts = { token };

      const t = await callToolJson<TrimmedTournament>(
        "create_tournament",
        { name: `MCP Team ${uniqueId()}`, type: "SWISS_TEAM", rounds: 3, boardCount: 2 },
        opts,
      );
      expect(t.type).toBe("SWISS_TEAM");

      const teamA = await callToolJson<{ id: string }>(
        "create_team",
        { tournamentId: t.id, name: "Team Alpha" },
        opts,
      );
      const teamB = await callToolJson<{ id: string }>(
        "create_team",
        { tournamentId: t.id, name: "Team Beta" },
        opts,
      );
      expect(teamA.id).toBeTruthy();
      expect(teamB.id).toBeTruthy();

      await callToolJson(
        "add_players_bulk",
        {
          tournamentId: t.id,
          players: ["A1", "A2", "B1", "B2"].map((n, i) => ({
            name: `Team Player ${n}`,
            ratingNational: 1900 - i * 25,
          })),
        },
        opts,
      );
      const roster = await callToolJson<TrimmedPlayer[]>("list_players", { tournamentId: t.id }, opts);
      const byName = new Map(roster.map((p) => [p.name, p.id]));

      for (const [team, prefix] of [
        [teamA, "A"],
        [teamB, "B"],
      ] as const) {
        const res = await callTool(
          "set_team_members",
          {
            tournamentId: t.id,
            teamId: team.id,
            members: [1, 2].map((board) => ({
              playerId: byName.get(`Team Player ${prefix}${board}`)!,
              boardNumber: board,
            })),
          },
          opts,
        );
        expect(res.message?.result?.isError, toolText(res)).not.toBe(true);
      }

      const gen = await callTool("generate_round", { tournamentId: t.id, force: true }, opts);
      expect(gen.message?.result?.isError, toolText(gen)).not.toBe(true);

      const round = await callToolJson<TeamRound>(
        "get_round",
        { tournamentId: t.id, roundNumber: 1 },
        opts,
      );
      expect(round.kind).toBe("team");
      expect(round.matches).toHaveLength(1);
      const boards = round.matches[0].boards;
      expect(boards).toHaveLength(2);

      // Individual result entry on a team round is refused by REST, passed through.
      const wrong = await callTool(
        "enter_results",
        { tournamentId: t.id, roundNumber: 1, results: [{ pairingId: boards[0].id, result: "DRAW" }] },
        opts,
      );
      expect(wrong.message?.result?.isError).toBe(true);

      const entered = await callTool(
        "enter_board_results",
        {
          tournamentId: t.id,
          roundNumber: 1,
          boardResults: boards.map((b) => ({ boardPairingId: b.id, result: "DRAW" })),
        },
        opts,
      );
      expect(entered.message?.result?.isError, toolText(entered)).not.toBe(true);

      const standings = await callToolJson<{ rows: Array<{ teamId?: string; id?: string; matchPoints?: number; gamePoints?: number }> }>(
        "get_standings",
        { tournamentId: t.id },
        opts,
      );
      expect(standings.rows).toHaveLength(2);
      for (const row of standings.rows) expect(row.gamePoints).toBe(1);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("import_tournament_file: a SwissChess .SWT in contentBase64 → ROUND_ROBIN; text content refused", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver, { scope: "READ_WRITE" });
      const opts = { token };
      // A pseudonymized WAM group of 4 (expectations.json next to the file).
      const swt = readFileSync(
        path.join(
          __dirname,
          "../../../../src/lib/parsers/swt/__tests__/fixtures/real/swisschess/wam-group-01.swt",
        ),
      );

      const created = await callToolJson<{ id: string; publicSlug: string; warnings: unknown[] }>(
        "import_tournament_file",
        { format: "swt", contentBase64: swt.toString("base64"), filename: "wam-group-01.swt" },
        opts,
      );
      expect(created.id).toBeTruthy();
      expect(created.publicSlug).toBeTruthy();
      expect(Array.isArray(created.warnings)).toBe(true);

      const t = await callToolJson<TrimmedTournament>("get_tournament", { tournamentId: created.id }, opts);
      expect(t.type).toBe("ROUND_ROBIN");
      const roster = await callToolJson<TrimmedPlayer[]>("list_players", { tournamentId: created.id }, opts);
      expect(roster).toHaveLength(4);

      // A binary file as text would already be UTF-8-mangled: refused before any upload.
      const refused = await callTool("import_tournament_file", { format: "swt", content: "012 not binary" }, opts);
      expect(refused.message?.result?.isError).toBe(true);
      expect(refused.message?.result?.structuredContent).toMatchObject({ code: "invalidArguments" });
      const mine = await callToolJson<{ tournaments: Array<{ id: string }> }>(
        "list_tournaments",
        { scope: "mine" },
        opts,
      );
      expect(mine.tournaments.map((x) => x.id)).toEqual([created.id]);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("export_swt: a team .SWT comes back as an embedded binary file that re-imports through import_tournament_file", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver, { scope: "READ_WRITE" });
      const opts = { token };
      // The scrubbed SwissChess team championship (18 teams, 87 players).
      const swt = readFileSync(
        path.join(__dirname, "../../../../src/lib/parsers/swt/__tests__/fixtures/real/swisschess/wvmm-u10.swt"),
      );
      const created = await callToolJson<{ id: string }>(
        "import_tournament_file",
        { format: "swt", contentBase64: swt.toString("base64"), filename: "wvmm-u10.swt" },
        opts,
      );

      const exported = await callTool("export_swt", { tournamentId: created.id }, opts);
      expect(exported.status).toBe(200);
      expect(exported.message?.result?.isError, toolText(exported)).not.toBe(true);
      const resource = exported.message?.result?.content?.find((c) => c.type === "resource")?.resource;
      expect(resource).toMatchObject({ mimeType: "application/octet-stream", uri: expect.stringMatching(/\.swt$/) });
      expect(resource?.blob).toBeTruthy();

      const again = await callToolJson<{ id: string }>(
        "import_tournament_file",
        { format: "swt", contentBase64: resource!.blob!, filename: "export.swt" },
        opts,
      );
      const first = await callToolJson<TrimmedTournament>("get_tournament", { tournamentId: created.id }, opts);
      const second = await callToolJson<TrimmedTournament>("get_tournament", { tournamentId: again.id }, opts);
      expect(second.type).toBe("SWISS_TEAM");
      expect(second.type).toBe(first.type);
      const roster = await callToolJson<TrimmedPlayer[]>("list_players", { tournamentId: again.id }, opts);
      expect(roster).toHaveLength(87);

      // A knockout has no SwissChess layout: the route's 400 text, as a tool error.
      const ko = await callToolJson<TrimmedTournament>(
        "create_tournament",
        { name: `MCP SWT KO ${uniqueId()}`, type: "KNOCKOUT", rounds: 2 },
        opts,
      );
      const refused = await callTool("export_swt", { tournamentId: ko.id }, opts);
      expect(refused.message?.result?.isError).toBe(true);
      expect(refused.message?.result?.structuredContent).toMatchObject({ status: 400 });
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("delete_tournament needs a destructive token", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const write = await mintApiToken(a.driver, { scope: "READ_WRITE" });
      const destructive = await mintApiToken(a.driver, {
        name: "e2e destructive",
        scope: "READ_WRITE",
        allowDestructive: true,
      });

      const t = await callToolJson<TrimmedTournament>(
        "create_tournament",
        { name: `MCP Delete ${uniqueId()}`, type: "SWISS" },
        { token: write.token },
      );
      expect(t.publicSlug).toBeTruthy();

      const refused = await callTool(
        "delete_tournament",
        { tournamentId: t.id, confirmSlug: t.publicSlug },
        { token: write.token },
      );
      expect(refused.message?.result?.isError).toBe(true);
      expect(refused.message?.result?.structuredContent).toMatchObject({
        code: "FORBIDDEN",
        required: "destructive",
      });

      const deleted = await callTool(
        "delete_tournament",
        { tournamentId: t.id, confirmSlug: t.publicSlug },
        { token: destructive.token },
      );
      expect(deleted.message?.result?.isError, toolText(deleted)).not.toBe(true);

      const gone = await callTool("get_tournament", { tournamentId: t.id }, { token: write.token });
      expect(gone.message?.result?.isError).toBe(true);
      expect(gone.message?.result?.structuredContent).toMatchObject({ status: 404 });
    } finally {
      await deleteUserCascade(a.email);
    }
  });
});
