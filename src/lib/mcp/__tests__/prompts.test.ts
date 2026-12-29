import { describe, it, expect } from "vitest";
import { z } from "zod";
import { PROMPTS, buildPromptResult, registerPrompts } from "../prompts";

describe("prompts (B7)", () => {
  it("defines the five planned prompts", () => {
    expect(PROMPTS.map((p) => p.name)).toEqual([
      "run_next_round",
      "enter_results_from_sheet",
      "tournament_health_check",
      "setup_tournament_from_brief",
      "close_stage_and_advance",
    ]);
  });

  it("uses string-only argument schemas (MCP prompt args are strings)", () => {
    for (const p of PROMPTS) {
      const json = z.toJSONSchema(z.object(p.argsSchema)) as { properties: Record<string, { type?: string }> };
      for (const [arg, schema] of Object.entries(json.properties)) {
        expect(schema.type, `${p.name}.${arg}`).toBe("string");
      }
    }
  });

  it("validates arguments", () => {
    const sheet = PROMPTS.find((p) => p.name === "enter_results_from_sheet")!;
    expect(z.object(sheet.argsSchema).safeParse({ tournamentId: "t1", round: "x", sheet: "1-0" }).success).toBe(false);
    expect(z.object(sheet.argsSchema).safeParse({ tournamentId: "t1", round: "3", sheet: "1-0" }).success).toBe(true);
  });

  it.each([
    ["run_next_round", { tournamentId: "t1" }, ["get_tournament", "get_tournament_checklist", "get_round", "generate_round"]],
    ["enter_results_from_sheet", { tournamentId: "t1", round: "2", sheet: "Bd1 1-0" }, ["get_round", "enter_results", "enter_board_results", "get_standings", "Bd1 1-0"]],
    ["tournament_health_check", { tournamentId: "t1" }, ["get_tournament_checklist", "list_disputes", "list_result_submissions", "get_standings"]],
    ["setup_tournament_from_brief", { brief: "Club open, 7 rounds" }, ["create_tournament", "set_tournament_settings", "add_players_bulk", "Club open, 7 rounds"]],
    ["close_stage_and_advance", { tournamentId: "t1" }, ["list_stages", "preview_stage_qualifiers", "close_stage", "previewHash", "generate_round"]],
  ] as const)("%s names its tools in order", (name, args, mentions) => {
    const def = PROMPTS.find((p) => p.name === name)!;
    const result = buildPromptResult(def, args);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].role).toBe("user");
    const content = result.messages[0].content;
    expect(content.type).toBe("text");
    const text = content.type === "text" ? content.text : "";
    let last = -1;
    for (const m of mentions) {
      const idx = text.indexOf(m, last + 1);
      expect(idx, `${name}: "${m}" missing or out of order`).toBeGreaterThan(last);
      last = idx;
    }
  });

  it("registers each prompt with the server", () => {
    const calls: { name: string; meta: { argsSchema: unknown }; cb: (a: Record<string, string>) => unknown }[] = [];
    registerPrompts({
      registerPrompt: (name: string, meta: { argsSchema: unknown }, cb: (a: Record<string, string>) => unknown) => {
        calls.push({ name, meta, cb });
      },
    } as never);
    expect(calls.map((c) => c.name)).toEqual(PROMPTS.map((p) => p.name));
    const out = calls[0].cb({ tournamentId: "abc" }) as { messages: { content: { text: string } }[] };
    expect(out.messages[0].content.text).toContain("abc");
  });
});
