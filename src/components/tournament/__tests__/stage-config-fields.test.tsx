import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  KnockoutConfigFields,
  PlacementConfigFields,
  RoundRobinConfigFields,
  StageConfigFields,
  SwissConfigFields,
} from "../stage-config-fields";
import {
  defaultConfigFor,
  patchKnockoutConfig,
  patchRoundRobinConfig,
  builderSystems,
} from "../stage-builder-model";
import { stageConfigSchema, type StageConfig } from "@/lib/validations/stage";

/**
 * The shared per-system config blocks (stage-config-fields.tsx), from the
 * BUILDER's side. The wizard's side is pinned at markup level by
 * wizard-dom-pin.test.tsx (those snapshots predate the extraction and must never
 * change), so this file covers what only the builder exercises: the per-card id
 * prefix, the stage-only fields (groupCount / doubleRound / nonPow2), the Swiss
 * pairing-engine block the wizard never showed, and the two config patches whose
 * job is to keep the JSON blob acceptable to `stageConfigSchema`.
 */

function render(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

describe("StageConfigFields — dispatch per stage system", () => {
  it("renders the Swiss pairing-engine block for both Swiss systems", () => {
    for (const system of ["SWISS", "SWISS_TEAM"] as const) {
      const html = render(
        <StageConfigFields config={defaultConfigFor(system)} onConfigChange={() => {}} />,
      );
      expect(html).toContain("tournament.pairingEngine");
      expect(html).toContain("tournament.acceleration");
      expect(html).toContain("tournament.initialColor");
    }
  });

  it("renders groups + double round for both round-robin systems, and no rrMode", () => {
    for (const system of ["ROUND_ROBIN", "RR_TEAM"] as const) {
      const html = render(
        <StageConfigFields config={defaultConfigFor(system)} onConfigChange={() => {}} />,
      );
      expect(html).toContain("stages.builder.groupCount");
      expect(html).toContain("stages.builder.doubleRound");
      // rrMode / sortOrder / cycles are tournament-wide policy, not per stage.
      expect(html).not.toContain("tournament.rrMode");
      expect(html).not.toContain("tournament.cycles");
    }
  });

  it("renders the bracket format for knockout stages but not the tournament-wide seeding/games fields", () => {
    const html = render(
      <StageConfigFields config={defaultConfigFor("KNOCKOUT")} onConfigChange={() => {}} />,
    );
    expect(html).toContain("tournament.bracketFormat");
    expect(html).toContain("tournament.thirdPlaceMatch");
    expect(html).not.toContain("tournament.seedingMethod");
    expect(html).not.toContain("tournament.gamesPerMatch");
  });

  it("never offers double elimination for a team knockout stage", () => {
    const html = render(
      <StageConfigFields config={defaultConfigFor("KNOCKOUT_TEAM")} onConfigChange={() => {}} />,
    );
    expect(html).toContain("tournament.singleElimination");
    // Base UI renders the option list in a portal, so the *offered* options are
    // only visible in the source — same limitation knockout-select-items.test.ts
    // works around. The `teamVariant` guard is asserted there, below.
    const src = readFileSync(join(__dirname, "..", "stage-config-fields.tsx"), "utf-8");
    expect(src).toMatch(
      /\{!teamVariant && \(\s*<SelectItem value="DOUBLE_ELIMINATION">\{t\("doubleElimination"\)\}<\/SelectItem>/,
    );
    expect(src).toMatch(/teamVariant\s*\?\s*\{ SINGLE_ELIMINATION: t\("singleElimination"\) \}/);
  });

  it("renders the nonPow2 choice for a placement bracket", () => {
    const html = render(
      <StageConfigFields
        config={defaultConfigFor("PLACEMENT_BRACKET")}
        onConfigChange={() => {}}
      />,
    );
    expect(html).toContain("stages.builder.nonPow2");
    // BYES is the default and therefore the rendered value; the REJECT option
    // lives in the portal-rendered list (source-checked, like the KO options).
    expect(html).toContain("stages.builder.nonPow2Byes");
    expect(html).toContain("stages.builder.nonPow2Help");
    const src = readFileSync(join(__dirname, "..", "stage-config-fields.tsx"), "utf-8");
    expect(src).toContain('<SelectItem value="REJECT">{t("builder.nonPow2Reject")}</SelectItem>');
  });

  it("renders nothing for WAM (never an authored stage system)", () => {
    expect(
      render(
        <StageConfigFields
          config={{ pairingSystem: "WAM" } as StageConfig}
          onConfigChange={() => {}}
        />,
      ),
    ).toBe("");
  });

  it("prefixes every id so two cards of the same system never collide", () => {
    for (const system of builderSystems(false)) {
      const a = render(
        <StageConfigFields
          config={defaultConfigFor(system)}
          onConfigChange={() => {}}
          idPrefix="stage-1-"
        />,
      );
      const b = render(
        <StageConfigFields
          config={defaultConfigFor(system)}
          onConfigChange={() => {}}
          idPrefix="stage-2-"
        />,
      );
      const idsA = [...a.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]).filter((id) => !id.startsWith("base-ui"));
      const idsB = [...b.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]).filter((id) => !id.startsWith("base-ui"));
      for (const id of idsA) expect(idsB, `${system}: ${id} not prefixed`).not.toContain(id);
    }
  });
});

describe("wizard-facing props keep the classic surface intact", () => {
  it("shows the round-robin trio and hides the stage-only fields", () => {
    const html = render(
      <RoundRobinConfigFields
        values={{ mode: "standard", sortOrder: "rank", cycles: 1 }}
        onChange={() => {}}
        show={{ mode: true, sortOrder: true, cycles: true }}
      />,
    );
    expect(html).toContain("tournament.rrMode");
    expect(html).toContain("tournament.cycles");
    expect(html).not.toContain("stages.builder.groupCount");
  });

  it("hides sortOrder and cycles in manual round-robin mode (unchanged wizard rule)", () => {
    const html = render(
      <RoundRobinConfigFields
        values={{ mode: "manual" }}
        onChange={() => {}}
        show={{ mode: true, sortOrder: true, cycles: true }}
      />,
    );
    expect(html).toContain("tournament.rrMode");
    expect(html).not.toContain("tournament.playerSortOrder");
    expect(html).not.toContain("tournament.cycles");
  });

  it("keeps the wizard's unprefixed ids and renders the games-per-match input props verbatim", () => {
    const html = render(
      <KnockoutConfigFields
        values={{ bracketFormat: "SINGLE_ELIMINATION" }}
        onChange={() => {}}
        teamVariant={false}
        show={{ seedingMethod: true, gamesPerMatch: true }}
        gamesPerMatchInputProps={{ name: "koGamesPerMatch" }}
        footer={<small>note</small>}
      />,
    );
    expect(html).toContain('id="koGamesPerMatch"');
    expect(html).toContain('name="koGamesPerMatch"');
    expect(html).toContain('id="koThirdPlaceMatch"');
    expect(html).toContain("<small>note</small>");
  });

  it("swaps the third-place checkbox for the grand-final select on double elimination", () => {
    const single = render(
      <KnockoutConfigFields
        values={{ bracketFormat: "SINGLE_ELIMINATION" }}
        onChange={() => {}}
        teamVariant={false}
      />,
    );
    const double = render(
      <KnockoutConfigFields
        values={{ bracketFormat: "DOUBLE_ELIMINATION" }}
        onChange={() => {}}
        teamVariant={false}
      />,
    );
    expect(single).toContain("tournament.thirdPlaceMatch");
    expect(single).not.toContain("tournament.grandFinalMode");
    expect(double).toContain("tournament.grandFinalMode");
    expect(double).not.toContain("tournament.thirdPlaceMatch");
  });

  it("renders the Swiss algorithm select only for bbpPairings", () => {
    const bbp = render(
      <SwissConfigFields values={{ pairingEngine: "BBP_PAIRINGS" }} onChange={() => {}} />,
    );
    const javafo = render(
      <SwissConfigFields values={{ pairingEngine: "JAVAFO" }} onChange={() => {}} />,
    );
    expect(bbp).toContain("tournament.pairingAlgorithm");
    expect(javafo).not.toContain("tournament.pairingAlgorithm");
  });

  it("labels the placement select via aria-labelledby (Base UI triggers are buttons)", () => {
    const html = render(
      <PlacementConfigFields value="BYES" onChange={() => {}} idPrefix="stage-1-" />,
    );
    expect(html).toContain('id="stage-1-nonPow2-label"');
    expect(html).toContain('aria-labelledby="stage-1-nonPow2-label"');
  });
});

describe("config patches keep Stage.config acceptable to the API", () => {
  it("deletes groupCount for a single group (schema starts at 2)", () => {
    const next = patchRoundRobinConfig(
      { pairingSystem: "ROUND_ROBIN", groupCount: 4 },
      { groupCount: 1 },
    );
    expect(next).toEqual({ pairingSystem: "ROUND_ROBIN" });
    expect("groupCount" in next).toBe(false);
    expect(stageConfigSchema.safeParse(next).success).toBe(true);
  });

  it("deletes groupCount when the input is cleared (undefined)", () => {
    expect(
      patchRoundRobinConfig({ pairingSystem: "RR_TEAM", groupCount: 2 }, { groupCount: undefined }),
    ).toEqual({ pairingSystem: "RR_TEAM" });
  });

  it("keeps a real group count and the double-round flag", () => {
    const next = patchRoundRobinConfig(
      { pairingSystem: "ROUND_ROBIN" },
      { groupCount: 4, doubleRound: true },
    );
    expect(next).toEqual({ pairingSystem: "ROUND_ROBIN", groupCount: 4, doubleRound: true });
    expect(stageConfigSchema.safeParse(next).success).toBe(true);
  });

  it("drops grandFinalMode when the bracket goes back to single elimination", () => {
    const next = patchKnockoutConfig(
      {
        pairingSystem: "KNOCKOUT",
        bracketFormat: "DOUBLE_ELIMINATION",
        grandFinalMode: "BRACKET_RESET",
      },
      { bracketFormat: "SINGLE_ELIMINATION" },
    );
    expect(next).toEqual({ pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" });
    expect(stageConfigSchema.safeParse(next).success).toBe(true);
  });

  it("drops the third-place match when the bracket becomes double elimination", () => {
    const next = patchKnockoutConfig(
      { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION", thirdPlaceMatch: true },
      { bracketFormat: "DOUBLE_ELIMINATION" },
    );
    expect(next).toEqual({ pairingSystem: "KNOCKOUT", bracketFormat: "DOUBLE_ELIMINATION" });
    expect(stageConfigSchema.safeParse(next).success).toBe(true);
  });

  it("keeps a valid double-elimination config with its grand-final mode", () => {
    const next = patchKnockoutConfig(
      { pairingSystem: "KNOCKOUT", bracketFormat: "DOUBLE_ELIMINATION" },
      { grandFinalMode: "BRACKET_RESET" },
    );
    expect(next).toEqual({
      pairingSystem: "KNOCKOUT",
      bracketFormat: "DOUBLE_ELIMINATION",
      grandFinalMode: "BRACKET_RESET",
    });
    expect(stageConfigSchema.safeParse(next).success).toBe(true);
  });
});
