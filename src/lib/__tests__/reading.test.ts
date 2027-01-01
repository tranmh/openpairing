import { readingAttributes, SYSTEM_CONTRAST_SCRIPT } from "../reading";

const from = (cookies: Record<string, string>) => readingAttributes((name) => cookies[name]);

describe("large text and high contrast", () => {
  it("are independent and come from their cookies", () => {
    expect(from({})).toEqual({ "data-text": undefined, "data-contrast": undefined });
    expect(from({ "op-text": "large" })).toEqual({ "data-text": "large", "data-contrast": undefined });
    expect(from({ "op-text": "normal", "op-contrast": "high" })).toEqual({ "data-text": "normal", "data-contrast": "high" });
    expect(from({ "op-text": '"><script>' })["data-text"]).toBeUndefined();
  });
  it("the system decides only until the visitor does", () => {
    const run = (dataset: Record<string, string>, more: boolean) => {
      new Function("document", "matchMedia", SYSTEM_CONTRAST_SCRIPT)({ documentElement: { dataset } }, () => ({ matches: more }));
      return dataset.contrast;
    };
    expect(run({}, true)).toBe("high");
    expect(run({}, false)).toBeUndefined();
    expect(run({ contrast: "normal" }, true)).toBe("normal");
  });
});
