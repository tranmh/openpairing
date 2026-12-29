import { describe, it, expect } from "vitest";
import {
  stageSwissOverridesFromConfig,
  resolveStagePairingEngine,
} from "../stage-pairing-overrides";

describe("stageSwissOverridesFromConfig", () => {
  it("returns {} for backfilled/degenerate configs", () => {
    expect(stageSwissOverridesFromConfig({})).toEqual({});
    expect(stageSwissOverridesFromConfig(null)).toEqual({});
    expect(stageSwissOverridesFromConfig(undefined)).toEqual({});
    expect(stageSwissOverridesFromConfig([])).toEqual({});
    expect(stageSwissOverridesFromConfig("JAVAFO")).toEqual({});
  });

  it("extracts recognized values", () => {
    expect(
      stageSwissOverridesFromConfig({
        pairingSystem: "SWISS",
        pairingEngine: "JAVAFO",
        pairingAlgorithm: "BURSTEIN",
        accelerationType: "BAKU",
        initialColor: "BLACK",
      }),
    ).toEqual({
      pairingEngine: "JAVAFO",
      pairingAlgorithm: "BURSTEIN",
      accelerationType: "BAKU",
      initialColor: "BLACK",
    });
  });

  it("ignores unknown values instead of throwing", () => {
    expect(
      stageSwissOverridesFromConfig({
        pairingEngine: "MAGIC",
        pairingAlgorithm: 7,
        accelerationType: null,
        initialColor: "GREEN",
      }),
    ).toEqual({});
  });
});

describe("resolveStagePairingEngine", () => {
  it("stage config wins over the tournament column", () => {
    expect(
      resolveStagePairingEngine(
        { config: { pairingEngine: "JAVAFO" } },
        "BBP_PAIRINGS",
      ),
    ).toBe("JAVAFO");
  });

  it("falls back to the tournament column for empty/missing config", () => {
    expect(resolveStagePairingEngine({ config: {} }, "JAVAFO")).toBe("JAVAFO");
    expect(resolveStagePairingEngine(null, "BBP_PAIRINGS")).toBe(
      "BBP_PAIRINGS",
    );
    expect(resolveStagePairingEngine(undefined, "JAVAFO")).toBe("JAVAFO");
  });
});
