import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { submitFailure } from "../tournament-submit-request";

/**
 * Final review, finding 10: the settings PUT answers its locks (knockout
 * bracket shape, Chess960, rounds below a round that exists, a test copy's
 * visibility) as explained blocks — 409 `{ error, code, block }`. The form
 * shows them in the BlockedActionDialog (reason and ways out) instead of a
 * toast with the bare message; the FIDE-mode break-glass keeps its own dialog.
 */
const block = {
  code: "KO_BRACKET_LOCKED",
  reason: "Round 1 exists …",
  consequence: null,
  overridable: false,
  ack: null,
  workarounds: [{ id: "resetTournament", kind: "link", label: "Reset", href: "/tournaments/t1/edit?tab=other" }],
};

describe("submitFailure — what the settings form does with a refused save", () => {
  it("a FIDE-mode lock: the break-glass confirmation", () => {
    expect(submitFailure(409, { error: "locked", code: "FIDE_MODE_LOCKED" }, "fallback")).toEqual({
      kind: "breakGlass",
    });
  });

  it("an explained block: the BlockedActionDialog with its reason and ways out", () => {
    expect(submitFailure(409, { error: "legacy", code: "KO_BRACKET_LOCKED", block }, "fallback")).toEqual({
      kind: "block",
      block,
    });
  });

  it("anything else: a toast with the API's message, or the fallback", () => {
    expect(submitFailure(400, { error: "validationFailed" }, "fallback")).toEqual({
      kind: "error",
      message: "validationFailed",
    });
    expect(submitFailure(502, {}, "fallback (502)")).toEqual({ kind: "error", message: "fallback (502)" });
    // A 409 without a block (an older refusal) stays a toast.
    expect(submitFailure(409, { error: "conflict" }, "fallback")).toEqual({ kind: "error", message: "conflict" });
  });
});

describe("TournamentForm — the block is shown, its reset link lands on the danger zone", () => {
  const read = (...p: string[]) => readFileSync(join(__dirname, ...p), "utf-8");
  const HOOK = read("..", "use-tournament-submit.ts");
  const FORM = read("..", "..", "tournament-form.tsx");
  const EDIT = read("..", "..", "..", "..", "app", "(dashboard)", "tournaments", "[id]", "edit", "page.tsx");

  it("the submit hook decides with submitFailure and keeps the block", () => {
    expect(HOOK).toMatch(/submitFailure\(/);
    expect(HOOK).toMatch(/setBlock\(/);
  });

  it("the form mounts the BlockedActionDialog for it", () => {
    expect(FORM).toContain("<BlockedActionDialog");
    expect(FORM).toMatch(/initialTab/);
  });

  it("the edit page opens the tab named by ?tab= (the reset workaround: ?tab=other)", () => {
    expect(EDIT).toMatch(/searchParams/);
    expect(EDIT).toMatch(/initialTab=\{/);
  });
});
