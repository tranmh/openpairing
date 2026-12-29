/**
 * A translator over a REAL message bundle (messages/<locale>.json), for tests
 * that must see the localized text rather than the key echo the global
 * next-intl mock (src/test/setup-intl.ts) returns.
 *
 * `bundleTranslator(en, "stages")("wizard.starterQualifierName")` → "Qualifier".
 * Dotted keys walk nested objects, like next-intl. A key that does not resolve
 * to a string throws, so a missing message fails the test instead of rendering
 * the key.
 *
 * Formatting is deliberately minimal: simple `{name}` arguments are filled from
 * `values` (a placeholder without a value throws, so a forgotten argument fails
 * the test instead of leaking braces). ICU plural/select/number syntax is NOT
 * interpreted; a message using it comes back with that syntax unformatted.
 */
export function bundleTranslator(
  bundle: Record<string, unknown>,
  namespace?: string,
): (key: string, values?: Record<string, string | number>) => string {
  return (key, values) => {
    const path = [...(namespace ? namespace.split(".") : []), ...key.split(".")];
    let node: unknown = bundle;
    for (const segment of path) {
      node =
        node && typeof node === "object" ? (node as Record<string, unknown>)[segment] : undefined;
    }
    if (typeof node !== "string") {
      throw new Error(`bundleTranslator: no message at ${path.join(".")}`);
    }
    return node.replace(/\{(\w+)\}/g, (_match, name: string) => {
      const value = values?.[name];
      if (value === undefined) {
        throw new Error(`bundleTranslator: no value for {${name}} in ${path.join(".")}`);
      }
      return String(value);
    });
  };
}
