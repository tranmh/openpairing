import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEAM_TIEBREAK_TYPES } from "@/lib/tiebreak/types";
import {
  LEAGUE_TIEBREAK_PRESET_IDS,
  LEAGUE_TIEBREAK_PRESETS,
  matchingTiebreakPreset,
  presetTiebreakConfig,
} from "../tiebreak-presets";

const FIXTURES = join(__dirname, "..", "..", "tiebreak", "__tests__", "fixtures");
type Chain = { tiebreaks: (string | { type: string; parameters: Record<string, unknown> })[] };
const chains = (dir: string): Chain[] =>
  (JSON.parse(readFileSync(join(FIXTURES, dir, "expectations.json"), "utf8")) as { fixtures: { chains: Chain[] }[] }).fixtures.flatMap(
    (f) => f.chains,
  );
const asPreset = (chain: Chain) =>
  chain.tiebreaks.map((tb) => (typeof tb === "string" ? { type: tb } : { type: tb.type, parameters: tb.parameters }));

describe("league tiebreak presets", () => {
  it("use only team tiebreaks", () => {
    for (const id of LEAGUE_TIEBREAK_PRESET_IDS) {
      for (const tb of LEAGUE_TIEBREAK_PRESETS[id]) expect(TEAM_TIEBREAK_TYPES).toContain(tb.type);
    }
  });

  it("every preset is a chain the real-season harness replays (Schachbundesliga, nuLiga SVW)", () => {
    const replayed = [...chains("real/schachbundesliga"), ...chains("real/nuliga")].map((c) => JSON.stringify(asPreset(c)));
    for (const id of LEAGUE_TIEBREAK_PRESET_IDS) {
      expect(replayed, id).toContain(JSON.stringify(LEAGUE_TIEBREAK_PRESETS[id]));
    }
  });

  it("gives the config items with priorities 1..n and a copy of the parameters", () => {
    const svw = presetTiebreakConfig("SVW");
    // SVW WTO § 15 (2): the mini-table of the direct encounters, then their Berlin count.
    expect(svw).toEqual([
      { type: "TEAM_GAME_POINTS", priority: 1 },
      { type: "TEAM_DIRECT_ENCOUNTER", priority: 2, parameters: { miniTable: true } },
      { type: "TEAM_BERLIN", priority: 3 },
    ]);
    svw[1].parameters!.miniTable = false;
    expect(LEAGUE_TIEBREAK_PRESETS.SVW[1].parameters).toEqual({ miniTable: true });
  });

  it("recognises a configured chain as its preset", () => {
    expect(matchingTiebreakPreset(presetTiebreakConfig("SVW"))).toBe("SVW");
    expect(matchingTiebreakPreset([{ type: "TEAM_GAME_POINTS", priority: 1, parameters: null }])).toBe("DSB_BUNDESLIGA");
    expect(
      matchingTiebreakPreset([
        { type: "TEAM_BERLIN", priority: 2, parameters: { allMatches: true } },
        { type: "TEAM_GAME_POINTS", priority: 1 },
      ]),
    ).toBe("MP_BP_BERLIN");
    // A bare TEAM_BERLIN is the direct encounters now: no longer MP_BP_BERLIN.
    expect(
      matchingTiebreakPreset([
        { type: "TEAM_GAME_POINTS", priority: 1 },
        { type: "TEAM_BERLIN", priority: 2 },
      ]),
    ).toBeNull();
    // `directEncounterOnly`, the alias of before the port, changes nothing.
    expect(
      matchingTiebreakPreset([
        { type: "TEAM_GAME_POINTS", priority: 1 },
        { type: "TEAM_DIRECT_ENCOUNTER", priority: 2, parameters: { miniTable: true } },
        { type: "TEAM_BERLIN", priority: 3, parameters: { directEncounterOnly: true } },
      ]),
    ).toBe("SVW");
    expect(matchingTiebreakPreset([{ type: "TEAM_BUCHHOLZ", priority: 1 }])).toBeNull();
    expect(matchingTiebreakPreset([])).toBeNull();
  });
});
