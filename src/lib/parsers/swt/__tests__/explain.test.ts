import { describe, expect, it } from "vitest";
import { createTranslator } from "use-intl/core";
import en from "../../../../../messages/en.json";
import de from "../../../../../messages/de.json";
import { parseSwt, SwtParseError } from "..";
import {
  SWT_EXPLAIN_GROUP,
  SWT_EXPLAIN_GROUPS,
  SWT_EXPLAIN_NAMESPACE,
  explainSwtParseError,
  renderSwtExplanation,
  type ExplainTranslate,
} from "../explain";
import { SWT_PARSE_ERROR_CODES, type SwtParseErrorCode } from "../types";
import { craft, type EntrySpec } from "./craft";

function translator(messages: typeof en): ExplainTranslate {
  const t = createTranslator({ locale: "en", messages, namespace: SWT_EXPLAIN_NAMESPACE as never });
  return (key, params) => (t as unknown as (k: string, p?: Record<string, string | number>) => string)(key, params);
}

describe("explainSwtParseError", () => {
  it("explains every SwtParseError code: reason, expected file and what to do, in de and en", () => {
    expect(Object.keys(SWT_EXPLAIN_GROUP).sort()).toEqual([...SWT_PARSE_ERROR_CODES].sort());
    for (const messages of [en, de]) {
      const t = translator(messages);
      for (const code of SWT_PARSE_ERROR_CODES) {
        const x = explainSwtParseError(new SwtParseError(code, "technical", 2, {
          entries: [{ number: 1, name: "Crafted,A" }, { number: 2, name: "Crafted,B" }],
          board: 3,
          found: 9,
          expected: 4,
        }).toJSON());
        const out = renderSwtExplanation(x, t);
        for (const text of [out.reason, out.expected, out.whatToDo]) {
          expect(text, `${code}`).not.toMatch(/swtExplain\.|\{[a-z]+\}/);
          expect(text.length).toBeGreaterThan(10);
        }
      }
      for (const group of SWT_EXPLAIN_GROUPS) {
        expect(messages.swtExplain.expected[group]).toBeTruthy();
        expect(messages.swtExplain.whatToDo[group]).toBeTruthy();
      }
    }
  });

  it("an error without context still renders (unknown values as ?), where is absent", () => {
    const x = explainSwtParseError({ code: "NO_ROUNDS" as SwtParseErrorCode, message: "x" });
    expect(x.where).toBeNull();
    expect(renderSwtExplanation(x, translator(en)).where).toBeUndefined();
  });

  it("a real card refusal names the round, the board and both players as the file has them", () => {
    const es: EntrySpec[] = [
      { name: "Anders,Crafted", attributes: "M", cards: [{ colour: 1, opponent: 2, result: 3, board: 1 }] },
      { name: "Berger,Crafted", attributes: "M", cards: [{ colour: 1, opponent: 1, result: 1, board: 1 }] },
    ];
    const parsed = parseSwt(craft(es, 1));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    const out = renderSwtExplanation(explainSwtParseError(parsed.error.toJSON()), translator(en));
    expect(out.reason).toBe("Round 1, board 1: Anders,Crafted (#1) and Berger,Crafted (#2) are paired with each other but have the same colour.");
    expect(out.where).toBe("Round 1 · board 1 · players: Anders,Crafted (#1), Berger,Crafted (#2)");
    expect(out.expected).toMatch(/both players/);
  });

  it("a size refusal says what size the layout expects", () => {
    const bytes = craft([{ name: "Anders,Crafted", attributes: "M", cards: [null] }], 1);
    const parsed = parseSwt(bytes.subarray(0, bytes.length - 10));
    if (parsed.ok) throw new Error("accepted");
    const out = renderSwtExplanation(explainSwtParseError(parsed.error.toJSON()), translator(de));
    expect(out.reason).toContain(String(bytes.length - 10));
    expect(out.reason).toContain(String(bytes.length));
    expect(out.expected).toMatch(/\.SWK/);
  });
});
