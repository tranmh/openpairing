import { describe, expect, test } from "vitest";
import { ENGINE_NAMES, engineFailedBlock, otherEngine } from "../engine";

describe("engineFailedBlock", () => {
  test("individual Swiss: pair by hand, the other engine, the settings", () => {
    const block = engineFailedBlock({ message: "No perfect matching", engine: "BBP_PAIRINGS", manualRound: true });
    expect(block).toEqual({
      code: "ENGINE_FAILED",
      error: { text: "No perfect matching" },
      detail: "No perfect matching",
      workarounds: ["pairManually", "tryOtherEngine", "openSettings"],
      workaroundParams: { tryOtherEngine: { engine: "JAVAFO", engineName: "JaVaFo" } },
    });
  });

  test("no hand-made round for the system: no pairManually", () => {
    const block = engineFailedBlock({ message: "x", engine: "JAVAFO", manualRound: false });
    expect(block.workarounds).toEqual(["tryOtherEngine", "openSettings"]);
    expect(block.workaroundParams).toEqual({ tryOtherEngine: { engine: "BBP_PAIRINGS", engineName: "bbpPairings" } });
  });

  test("otherEngine flips between the two engines", () => {
    expect(otherEngine("BBP_PAIRINGS")).toBe("JAVAFO");
    expect(otherEngine("JAVAFO")).toBe("BBP_PAIRINGS");
    expect(Object.keys(ENGINE_NAMES).sort()).toEqual(["BBP_PAIRINGS", "JAVAFO"]);
  });
});
