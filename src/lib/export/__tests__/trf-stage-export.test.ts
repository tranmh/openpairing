// src/lib/export/__tests__/trf-stage-export.test.ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@echecs/trf";
import {
  buildTrfExport,
  isTrfExportableStageSystem,
  renumberStageRounds,
  trfExportableStages,
  trfTypeForStageSystem,
  TrfStageExportNotSupportedError,
  type TrfPlayer,
  type TrfRound,
} from "../trf-export";
import {
  PIN_TRF_TOURNAMENT,
  PIN_TRF_PLAYERS,
  PIN_TRF_ROUNDS,
} from "./fixtures/single-stage-pins";

/**
 * Stage-scoped TRF16 export (docs/plans/multi-stage-pipeline.md §Exports,
 * Phase 11).
 *
 * A pipeline is not representable in one TRF file, so the export takes ONE stage
 * and writes it as a self-contained event. The two properties that make such a
 * file valid are pinned here: stage-local round numbering (`1..n`) and a player
 * list that is the stage's roster, not the tournament's field.
 */

const stagePlayers: TrfPlayer[] = [
  {
    id: "p1",
    name: "Alpha, Ada",
    startingRank: 1,
    title: null,
    ratingInternational: 2200,
    fideId: "1000001",
    birthDate: new Date("1995-05-05"),
    federation: "GER",
    sex: "F",
  },
  {
    id: "p2",
    name: "Bravo, Ben",
    startingRank: 2,
    title: null,
    ratingInternational: 2100,
    fideId: "1000002",
    birthDate: new Date("1990-03-03"),
    federation: "GER",
    sex: "M",
  },
];

/** A knockout stage's rounds: global numbers 6 and 7, i.e. never 1-based. */
const bracketStageRounds: TrfRound[] = [
  {
    roundNumber: 7,
    pairings: [
      { whitePlayerId: "p2", blackPlayerId: "p1", result: "BLACK_WIN" },
    ],
  },
  {
    roundNumber: 6,
    pairings: [
      { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
    ],
  },
];

describe("renumberStageRounds", () => {
  it("maps a stage's global round numbers onto a stage-local 1..n", () => {
    expect(renumberStageRounds(bracketStageRounds).map((r) => r.roundNumber)).toEqual([
      1, 2,
    ]);
  });

  it("sorts by global round number, i.e. preserves real play order", () => {
    const renumbered = renumberStageRounds(bracketStageRounds);
    expect(renumbered[0].pairings[0].result).toBe("WHITE_WIN"); // was round 6
    expect(renumbered[1].pairings[0].result).toBe("BLACK_WIN"); // was round 7
  });

  it("closes gaps: non-contiguous global numbers still yield a dense 1..n", () => {
    const rounds: TrfRound[] = [
      { roundNumber: 3, pairings: [] },
      { roundNumber: 9, pairings: [] },
      { roundNumber: 40, pairings: [] },
    ];
    expect(renumberStageRounds(rounds).map((r) => r.roundNumber)).toEqual([1, 2, 3]);
  });

  it("does not mutate its input", () => {
    const input: TrfRound[] = [
      { roundNumber: 5, pairings: [] },
      { roundNumber: 4, pairings: [] },
    ];
    renumberStageRounds(input);
    expect(input.map((r) => r.roundNumber)).toEqual([5, 4]);
  });

  it("is a no-op on rounds already numbered from 1", () => {
    expect(renumberStageRounds(PIN_TRF_ROUNDS)).toEqual(PIN_TRF_ROUNDS);
  });
});

describe("stage-system gate", () => {
  it("accepts only the score stage systems TRF16 can carry", () => {
    expect(isTrfExportableStageSystem("SWISS")).toBe(true);
    expect(isTrfExportableStageSystem("ROUND_ROBIN")).toBe(true);
    for (const system of [
      "KNOCKOUT",
      "PLACEMENT_BRACKET",
      "SWISS_TEAM",
      "RR_TEAM",
      "KNOCKOUT_TEAM",
      "WAM",
    ]) {
      expect(isTrfExportableStageSystem(system)).toBe(false);
    }
  });

  it("maps an exportable stage system to its TRF type description", () => {
    expect(trfTypeForStageSystem("SWISS")).toBe("SWISS");
    expect(trfTypeForStageSystem("ROUND_ROBIN")).toBe("ROUND_ROBIN");
  });

  it("throws rather than mislabelling a bracket stage as Swiss", () => {
    expect(() => trfTypeForStageSystem("KNOCKOUT")).toThrow(
      TrfStageExportNotSupportedError,
    );
    try {
      trfTypeForStageSystem("PLACEMENT_BRACKET");
    } catch (err) {
      expect((err as TrfStageExportNotSupportedError).code).toBe(
        "TRF_STAGE_EXPORT_NOT_SUPPORTED",
      );
      expect((err as TrfStageExportNotSupportedError).pairingSystem).toBe(
        "PLACEMENT_BRACKET",
      );
    }
  });
});

describe("a stage exported as a self-contained TRF file", () => {
  const stageTrf = buildTrfExport(
    {
      name: "Pipeline Open 2026 - Endrunde",
      city: "Stuttgart",
      federation: "GER",
      chiefArbiter: null,
      deputyArbiter: null,
      dateFrom: new Date("2026-05-02"),
      dateTo: new Date("2026-05-03"),
      timeControl: "90/40+30",
      rounds: 2,
      remarks: null,
      type: "ROUND_ROBIN",
    },
    stagePlayers,
    renumberStageRounds(bracketStageRounds),
  );

  it("declares the STAGE's round count, not the pipeline's", () => {
    const parsed = parse(stageTrf);
    expect(parsed?.rounds).toBe(2);
  });

  it("writes both games into round columns 1 and 2", () => {
    const parsed = parse(stageTrf);
    const ada = parsed?.players.find(
      (p) => p.name === "Alpha,Ada",
    );
    expect(ada?.results.map((r) => r.round)).toEqual([1, 2]);
    expect(ada?.results.map((r) => r.result)).toEqual(["1", "1"]);
    // Two games played, two points — no phantom unplayed rounds 1..5.
    expect(ada?.points).toBe(2);
  });

  it("lists only the stage roster, renumbered 1..n as pairing numbers", () => {
    const parsed = parse(stageTrf);
    expect(parsed?.players.map((p) => p.pairingNumber)).toEqual([1, 2]);
    expect(parsed?.players.map((p) => p.name)).toEqual([
      "Alpha,Ada",
      "Bravo,Ben",
    ]);
    expect(parsed?.numberOfPlayers).toBe(2);
  });

  it("carries the stage name in the event name", () => {
    expect(stageTrf).toContain("012 Pipeline Open 2026 - Endrunde");
  });

  it("describes a round-robin stage as Round-Robin, not Swiss", () => {
    expect(stageTrf).toContain("092 Individual: Round-Robin");
  });
});

describe("single-stage byte-identity pin", () => {
  it("a classic tournament's TRF file is unchanged by the stage pipeline", () => {
    const expected = readFileSync(
      join(__dirname, "fixtures", "crafted", "single-stage-pin.trf"),
      "utf8",
    );
    expect(buildTrfExport(PIN_TRF_TOURNAMENT, PIN_TRF_PLAYERS, PIN_TRF_ROUNDS)).toBe(
      expected,
    );
  });
});


/**
 * M9 — which stages get their own TRF button on the overview page.
 *
 * A Stichkampf is a two-to-four entrant tiebreak that the pipeline INSERTS
 * between two authored stages. It is a `KNOCKOUT` (gated out already) or a
 * `ROUND_ROBIN` — and a round-robin playoff sails through the system gate, so
 * the page offered a "TRF16 (Stichkampf)" download of a one- or two-game
 * "tournament", sitting next to the real stages as if it were one. No federation
 * would rate that file, and its presence invites an arbiter to send it.
 */
describe("trfExportableStages (M9)", () => {
  const swiss = { id: "s0", name: "Vorrunde", pairingSystem: "SWISS", isPlayoff: false };
  const playoffRr = {
    id: "sp",
    name: "Stichkampf",
    pairingSystem: "ROUND_ROBIN",
    isPlayoff: true,
  };
  const ko = { id: "s1", name: "Endrunde", pairingSystem: "KNOCKOUT", isPlayoff: false };
  const rr = { id: "s2", name: "Finalgruppe", pairingSystem: "ROUND_ROBIN", isPlayoff: false };

  it("excludes a playoff mini-stage even when its system is exportable", () => {
    expect(trfExportableStages([swiss, playoffRr, rr]).map((s) => s.id)).toEqual([
      "s0",
      "s2",
    ]);
  });

  it("still excludes bracket stages (the system gate is unchanged)", () => {
    expect(trfExportableStages([swiss, ko]).map((s) => s.id)).toEqual(["s0"]);
  });

  it("offers nothing for a single-stage tournament — it keeps its classic button", () => {
    expect(trfExportableStages([swiss])).toEqual([]);
    expect(trfExportableStages([])).toEqual([]);
  });

  it("preserves the caller's (index) order", () => {
    expect(trfExportableStages([rr, swiss]).map((s) => s.id)).toEqual(["s2", "s0"]);
  });

  it("a pipeline made only of playoffs and brackets offers no per-stage button", () => {
    expect(trfExportableStages([ko, playoffRr])).toEqual([]);
  });
});

describe("overview page wiring for the per-stage TRF buttons (M9)", () => {
  const page = readFileSync(
    join(process.cwd(), "src/app/(dashboard)/tournaments/[id]/page.tsx"),
    "utf8",
  );

  it("selects isPlayoff and runs the shared filter", () => {
    expect(page).toContain("isPlayoff: true");
    expect(page).toContain("const trfStages = trfExportableStages(stages);");
  });

  it("no longer inlines the system list (which had no playoff clause)", () => {
    expect(page).not.toContain('stage.pairingSystem === "SWISS" ||');
  });
});
