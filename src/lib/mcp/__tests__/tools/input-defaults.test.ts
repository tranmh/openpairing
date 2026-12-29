import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { z } from "zod";
import { ALL_TOOLS } from "../../registry";
import { inputObjectSchema } from "../helpers";

// Zod v4 keeps `.default(x)` even inside `.optional()` / `.partial()`, and the
// SDK parses every tool call through `tool.inputSchema` before the handler
// runs. A default that survives into a partial/merge tool's input silently
// overwrites stored data (update_tournament once PUT `visibility: "PUBLISHED"`
// over a DRAFT tournament). This audit lists, for every registered tool, each
// key path that parsing fills in although the caller omitted it: the result
// of parsing an object holding only the required keys is those keys plus
// exactly these paths. Paths are "." + key, "[]" for array elements; a nested
// object is only reached when the caller passes it.
//
// Every entry is a create / one-shot action whose REST route parses the same
// schema and applies the same default, so sending it changes nothing. A
// partial or merge tool (update_*, patch_*, moderate_*, review_*, rename_*)
// must never appear here.
const INTENTIONAL_DEFAULTS: Record<string, string[]> = {
  // GET query defaults, identical to the route's own parse.
  list_tournaments: [".scope", ".page", ".pageSize"],
  // Creates: the route's schema applies the same defaults.
  import_tournament_from_url: [".ratedFide", ".ratedNational"],
  import_tournament_file: [".ratedFide", ".ratedNational"],
  add_player: [".ratingNational", ".ratingInternational"],
  add_players_bulk: [".players[].ratingNational", ".players[].ratingInternational"],
  create_stage: [".rounds"],
  create_report_layout: [".fontSize", ".fontFamily", ".linesPerPage", ".isDefault"],
  create_broadcast_source: [".url", ".pollSeconds", ".roundId", ".boardMapping", ".suggestResults"],
  create_ingest_feed: [".mode", ".status", ".intervalMinutes", ".publishOnIngest", ".ratedFide", ".ratedNational"],
  // Batch mutation: omitted lists mean "no change of that kind" ([]), as in REST.
  edit_pairings: [".updates", ".deletions", ".additions"],
  // Link a broadcast game: omitted targets are null (unlinked), as in REST.
  match_broadcast_game: [".pairingId", ".boardPairingId"],
};

type Def = {
  type: string;
  innerType?: z.ZodType;
  element?: z.ZodType;
  options?: z.ZodType[];
  in?: z.ZodType;
  left?: z.ZodType;
  right?: z.ZodType;
};
const defOf = (s: z.ZodType) => (s as unknown as { _zod: { def: Def } })._zod.def;
const WRAPPERS = new Set(["optional", "nullable", "default", "prefault", "readonly", "catch", "nonoptional"]);

/** Key paths whose value parsing fills in when the key is omitted (recursing into nested objects). */
function injectedDefaults(schema: z.ZodType, path = "", depth = 0, out: string[] = []): string[] {
  if (depth > 8) return out;
  const def = defOf(schema);
  if (WRAPPERS.has(def.type) && def.innerType) return injectedDefaults(def.innerType, path, depth + 1, out);
  if (def.type === "pipe" && def.in) return injectedDefaults(def.in, path, depth + 1, out);
  if (def.type === "array" && def.element) return injectedDefaults(def.element, `${path}[]`, depth + 1, out);
  if (def.type === "union" && def.options) {
    def.options.forEach((o) => injectedDefaults(o, path, depth + 1, out));
    return out;
  }
  if (def.type === "intersection") {
    if (def.left) injectedDefaults(def.left, path, depth + 1, out);
    if (def.right) injectedDefaults(def.right, path, depth + 1, out);
    return out;
  }
  if (def.type === "object") {
    const shape = (schema as unknown as { shape: Record<string, z.ZodType> }).shape;
    for (const [key, field] of Object.entries(shape)) {
      const parsed = field.safeParse(undefined);
      if (parsed.success && parsed.data !== undefined && !out.includes(`${path}.${key}`)) out.push(`${path}.${key}`);
      injectedDefaults(field, `${path}.${key}`, depth + 1, out);
    }
  }
  return out;
}

describe("tool input schemas inject no undocumented defaults", () => {
  it("covers every registered tool with an object input schema", () => {
    expect(ALL_TOOLS.length).toBeGreaterThan(100);
    for (const t of ALL_TOOLS) expect(defOf(inputObjectSchema(t)).type, t.name).toBe("object");
  });

  it.each(ALL_TOOLS.map((t) => [t.name, t] as const))("%s", (_name, t) => {
    const found = injectedDefaults(inputObjectSchema(t)).sort();
    expect(found).toEqual([...(INTENTIONAL_DEFAULTS[t.name] ?? [])].sort());
  });

  it("lists only registered tools and no partial/merge tool", () => {
    const names = new Set(ALL_TOOLS.map((t) => t.name));
    for (const name of Object.keys(INTENTIONAL_DEFAULTS)) {
      expect(names.has(name), name).toBe(true);
      expect(name, name).not.toMatch(/^(update|patch|moderate|review|rename)_/);
    }
  });

  it("the merge tools parse required-only args to exactly those keys", () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["update_tournament", { tournamentId: "t1" }],
      ["update_player", { tournamentId: "t1", playerId: "p1" }],
      ["patch_player", { tournamentId: "t1", playerId: "p1" }],
      ["update_event", { eventId: "e1" }],
      ["update_team", { tournamentId: "t1", teamId: "tm1" }],
      ["update_stage", { tournamentId: "t1", stageId: "s1" }],
      ["update_report_layout", { tournamentId: "t1", layoutId: "l1" }],
      ["update_broadcast_source", { tournamentId: "t1", sourceId: "b1" }],
      ["moderate_tournament_image", { tournamentId: "t1", imageId: "i1" }],
      ["update_my_profile", {}],
    ];
    for (const [name, args] of cases) {
      const t = ALL_TOOLS.find((x) => x.name === name);
      expect(t, name).toBeDefined();
      const parsed = inputObjectSchema(t!).safeParse(args);
      expect(parsed.success, name).toBe(true);
      if (parsed.success) expect(parsed.data, name).toEqual(args);
    }
  });
});
