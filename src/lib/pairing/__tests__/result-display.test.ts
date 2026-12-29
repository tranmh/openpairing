import { describe, it, expect } from "vitest";
import { GameResult } from "@/generated/prisma/client";
import {
  RESULT_DISPLAY,
  RESULT_OPTIONS,
  RESULT_OPTIONS_AS_ITEMS,
  getResultLabel,
} from "../result-display";

describe("RESULT_DISPLAY", () => {
  it("covers every GameResult enum value", () => {
    const enumValues = Object.values(GameResult);
    for (const v of enumValues) {
      expect(RESULT_DISPLAY[v as keyof typeof RESULT_DISPLAY]).toBeTruthy();
    }
  });

  it("uses canonical labels for played-game results", () => {
    expect(RESULT_DISPLAY.NOT_PLAYED).toBe("—");
    expect(RESULT_DISPLAY.WHITE_WIN).toBe("1 - 0");
    expect(RESULT_DISPLAY.BLACK_WIN).toBe("0 - 1");
    expect(RESULT_DISPLAY.DRAW).toBe("½ - ½");
    expect(RESULT_DISPLAY.WHITE_WIN_FORFEIT).toBe("1 - 0 ff");
    expect(RESULT_DISPLAY.BLACK_WIN_FORFEIT).toBe("0 - 1 ff");
    expect(RESULT_DISPLAY.DOUBLE_FORFEIT).toBe("0 - 0 ff");
    expect(RESULT_DISPLAY.DRAW_FORFEIT).toBe("½ - ½ ff");
  });

  it("uses descriptive labels for byes", () => {
    expect(RESULT_DISPLAY.BYE).toBe("1 (bye)");
    expect(RESULT_DISPLAY.HALF_POINT_BYE).toBe("½ (bye)");
    expect(RESULT_DISPLAY.ZERO_POINT_BYE).toBe("0 (bye)");
  });
});

describe("RESULT_OPTIONS", () => {
  it("contains the eight user-selectable results in display order", () => {
    expect(RESULT_OPTIONS.map((o) => o.value)).toEqual([
      "NOT_PLAYED",
      "WHITE_WIN",
      "DRAW",
      "BLACK_WIN",
      "WHITE_WIN_FORFEIT",
      "DRAW_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
    ]);
  });

  it("does not expose bye-style results (auto-applied, not user-picked)", () => {
    const values = RESULT_OPTIONS.map((o) => o.value);
    expect(values).not.toContain("BYE");
    expect(values).not.toContain("HALF_POINT_BYE");
    expect(values).not.toContain("ZERO_POINT_BYE");
  });

  it("each option's label matches RESULT_DISPLAY", () => {
    for (const opt of RESULT_OPTIONS) {
      expect(opt.label).toBe(RESULT_DISPLAY[opt.value]);
    }
  });
});

describe("RESULT_OPTIONS_AS_ITEMS", () => {
  it("is a value->label record suitable for Base UI Select's `items` prop", () => {
    expect(RESULT_OPTIONS_AS_ITEMS).toEqual({
      NOT_PLAYED: "—",
      WHITE_WIN: "1 - 0",
      DRAW: "½ - ½",
      BLACK_WIN: "0 - 1",
      WHITE_WIN_FORFEIT: "1 - 0 ff",
      DRAW_FORFEIT: "½ - ½ ff",
      BLACK_WIN_FORFEIT: "0 - 1 ff",
      DOUBLE_FORFEIT: "0 - 0 ff",
    });
  });
});

describe("getResultLabel", () => {
  it("returns the display label for a known GameResult", () => {
    expect(getResultLabel("NOT_PLAYED")).toBe("—");
    expect(getResultLabel("WHITE_WIN")).toBe("1 - 0");
    expect(getResultLabel("BYE")).toBe("1 (bye)");
  });

  it("returns em-dash for empty/null/undefined", () => {
    expect(getResultLabel(null)).toBe("—");
    expect(getResultLabel(undefined)).toBe("—");
    expect(getResultLabel("")).toBe("—");
  });

  it("falls back to the raw value for unknown strings (defensive)", () => {
    expect(getResultLabel("MYSTERY_VALUE")).toBe("MYSTERY_VALUE");
  });
});
