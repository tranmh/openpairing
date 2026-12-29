import { describe, expect, test } from "vitest";
import { needsConfirmation } from "../runtime-settings-logic";

describe("needsConfirmation", () => {
  test("a change that switches admin alerts from on to off asks first", () => {
    expect(needsConfirmation("notify.adminEnabled", true, false)).toBe(true);
  });

  test("switching them on, or a change that leaves them off / on, does not", () => {
    expect(needsConfirmation("notify.adminEnabled", false, true)).toBe(false);
    expect(needsConfirmation("notify.adminEnabled", false, false)).toBe(false);
    expect(needsConfirmation("notify.adminEnabled", true, true)).toBe(false);
  });
});
