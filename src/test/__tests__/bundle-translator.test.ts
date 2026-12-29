import { describe, test, expect } from "vitest";
import { bundleTranslator } from "../bundle-translator";

const bundle = {
  nav: {
    help: "Help",
    userMenu: "Account menu: {name}",
    nested: { pair: "{a} vs {b}" },
  },
};

describe("bundleTranslator", () => {
  test("resolves dotted keys under the namespace", () => {
    expect(bundleTranslator(bundle, "nav")("help")).toBe("Help");
    expect(bundleTranslator(bundle)("nav.help")).toBe("Help");
  });

  test("throws on a key that is not a message", () => {
    expect(() => bundleTranslator(bundle, "nav")("missing")).toThrow(/nav\.missing/);
    expect(() => bundleTranslator(bundle)("nav")).toThrow();
  });

  test("fills simple {placeholders} from the values argument, like next-intl", () => {
    const t = bundleTranslator(bundle, "nav");
    expect(t("userMenu", { name: "Anna Schmidt" })).toBe("Account menu: Anna Schmidt");
    expect(t("nested.pair", { a: "Gruppe A", b: 2 })).toBe("Gruppe A vs 2");
  });

  test("a placeholder without a value fails instead of leaking the braces", () => {
    const t = bundleTranslator(bundle, "nav");
    expect(() => t("userMenu")).toThrow(/name/);
    expect(() => t("nested.pair", { a: "x" })).toThrow(/\bb\b/);
  });
});
