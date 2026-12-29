import { describe, it, expect } from "vitest";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readComponentSources } from "@/test/read-component-sources";

/**
 * Static-analysis guard for HTML-number-input → Zod-number coercion bugs in
 * the tournament edit/create form.
 *
 * `<input type="number">` returns a *string* via React Hook Form's default
 * `register()`. The Zod schema in `src/lib/validations/tournament.ts` declares
 * these fields as `z.number()` (not coerced), so the API rejects the payload
 * with `Invalid input: expected number, received string` the moment the user
 * edits a numeric field.
 *
 * Repro: open an existing tournament's edit page, change rounds from 7 to 9,
 * click Save → 400 from /api/tournaments/[id].
 *
 * Every numeric register() call must opt into coercion, either via
 * `valueAsNumber: true` or a custom `setValueAs` that returns a number.
 * The fields below are all `z.number()` in the schema and therefore must
 * coerce in the form.
 */

const source = readComponentSources("src/components/tournament/tournament-form.tsx");

const NUMERIC_FIELDS = ["rounds", "boardCount", "pointsForBye", "pointsForRequestedBye"] as const;

describe("tournament-form.tsx numeric field coercion", () => {
  for (const field of NUMERIC_FIELDS) {
    it(`registers \`${field}\` with valueAsNumber/setValueAs so Zod gets a number`, () => {
      // Match the register("<field>", { ... }) call and assert the options
      // object contains either valueAsNumber: true or a setValueAs coercer.
      const re = new RegExp(
        `register\\(\\s*["']${field}["']\\s*,\\s*\\{([^}]*)\\}\\s*\\)`,
      );
      const m = source.match(re);
      expect(
        m,
        `register("${field}", { ... }) was not found — the bare register("${field}") form lets the input string through and breaks Zod validation`,
      ).not.toBeNull();
      const opts = m![1];
      const hasValueAsNumber = /valueAsNumber\s*:\s*true/.test(opts);
      const hasSetValueAs = /setValueAs\s*:/.test(opts);
      expect(
        hasValueAsNumber || hasSetValueAs,
        `register("${field}") options were: {${opts}} — must include valueAsNumber:true or setValueAs:`,
      ).toBe(true);
    });
  }
});
