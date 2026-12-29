/**
 * The explained-block UI (docs/plans/arbiter-flexibility.md, Phase 1):
 * requests, pure decisions, the BlockedActionDialog body, the readiness
 * panel, and the i18n keys they use.
 *
 * No jsdom in this project: components are rendered with react-dom/server
 * (the dialog's body is exported for that; the dialog itself is a portal),
 * hooks are exercised through their pure parts. The browser half of the
 * harness (axe, viewports, the click flow) is
 * e2e/tests/ui/arbiter-flexibility/blocked-action-dialog.spec.ts and
 * docs/qa/arbiter-flexibility.md.
 */
import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import { forceCompleteRound, getReadiness } from "../blocks-api";
import {
  blockOf,
  readinessAllowsAttempt,
  visibleWorkarounds,
  withAck,
  workaroundNumber,
  workaroundString,
  type BlockPayload,
  type Readiness,
} from "../blocks-logic";
import { BlockedActionBody } from "../blocked-action-dialog";
import { runWithBlocks, type BlockedOffer } from "../use-blocked-action";
import { ReadinessPanel } from "../readiness-panel";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const completed: BlockPayload = {
  code: "TOURNAMENT_COMPLETED",
  reason: "The tournament is marked as finished.",
  consequence: "The tournament is reopened.",
  overridable: true,
  ack: "TOURNAMENT_COMPLETED",
  workarounds: [],
};
const incomplete: BlockPayload = {
  code: "PREVIOUS_ROUND_INCOMPLETE",
  reason: "Round 3 still has games without a result.",
  consequence: null,
  overridable: false,
  ack: null,
  workarounds: [
    { id: "enterResults", kind: "action", label: "Enter results", params: { roundNumber: 3 } },
    { id: "forceCompleteRound", kind: "action", label: "Complete by force", params: { roundNumber: 3 } },
  ],
};
const engine: BlockPayload = {
  code: "ENGINE_FAILED",
  reason: "No valid pairing.",
  consequence: null,
  overridable: false,
  ack: null,
  detail: "bbpPairings: no perfect matching",
  workarounds: [
    { id: "pairManually", kind: "action", label: "Pair by hand" },
    { id: "tryOtherEngine", kind: "action", label: "Try JaVaFo", params: { engine: "JAVAFO", engineName: "JaVaFo" } },
    { id: "openSettings", kind: "link", label: "Settings", href: "/tournaments/t1/edit" },
  ],
};

function okJson(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

describe("blocks-api requests", () => {
  test("getReadiness GETs rounds/next/readiness", async () => {
    const f = okJson(200, { ready: true, blocks: [] });
    const res = await getReadiness("t1", f as never);
    expect((f.mock.calls[0] as unknown[])[0]).toBe("/api/tournaments/t1/rounds/next/readiness");
    // One-argument fetch: no method, no body.
    expect((f.mock.calls[0] as unknown[])[1]).toBeUndefined();
    expect(res.ok).toBe(true);
  });

  test("forceCompleteRound PATCHes the round, with the acknowledgement only when given", async () => {
    const f = vi.fn(async () => new Response(null, { status: 200 }));
    await forceCompleteRound("t1", 3, [], f as never);
    await forceCompleteRound("t1", 3, ["FORCE_COMPLETE_ROUND"], f as never);
    const calls = f.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0][0]).toBe("/api/tournaments/t1/rounds/3");
    expect(calls[0][1].method).toBe("PATCH");
    expect(JSON.parse(calls[0][1].body as string)).toEqual({ action: "forceComplete" });
    expect(JSON.parse(calls[1][1].body as string)).toEqual({
      action: "forceComplete",
      acknowledge: ["FORCE_COMPLETE_ROUND"],
    });
  });

  test("forceCompleteRound hands the 409 block on", async () => {
    const f = okJson(409, { error: "x", code: "FORCE_COMPLETE_ROUND", block: completed });
    const res = await forceCompleteRound("t1", 3, [], f as never);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(blockOf(res.body)?.code).toBe("TOURNAMENT_COMPLETED");
  });
});

describe("blocks-logic", () => {
  test("blockOf reads only a well-formed block", () => {
    expect(blockOf({ block: completed })).toBe(completed);
    expect(blockOf({ error: "x" })).toBeNull();
    expect(blockOf(null)).toBeNull();
    expect(blockOf({ block: { code: "X" } })).toBeNull();
  });

  test("withAck accumulates acknowledgements, once each, never for class ii", () => {
    expect(withAck([], completed)).toEqual(["TOURNAMENT_COMPLETED"]);
    expect(withAck(["TOURNAMENT_COMPLETED"], completed)).toEqual(["TOURNAMENT_COMPLETED"]);
    expect(withAck(["A"], { ...completed, code: "ROUNDS_LIMIT_REACHED", ack: "ROUNDS_LIMIT_REACHED" })).toEqual([
      "A",
      "ROUNDS_LIMIT_REACHED",
    ]);
    expect(withAck(["A"], incomplete)).toEqual(["A"]);
  });

  test("readinessAllowsAttempt: only when every block can be accepted", () => {
    const r = (blocks: BlockPayload[]): Readiness => ({
      ready: blocks.length === 0,
      nextRoundNumber: 4,
      pairingSystem: "SWISS",
      pairingSystemLabel: "Swiss",
      blocks: blocks.map((block) => ({ error: "", code: block.code, block })),
    });
    expect(readinessAllowsAttempt(null)).toBe(false);
    expect(readinessAllowsAttempt(r([]))).toBe(true);
    expect(readinessAllowsAttempt(r([completed]))).toBe(true);
    expect(readinessAllowsAttempt(r([completed, incomplete]))).toBe(false);
  });

  test("visibleWorkarounds: links always, actions only when the view can perform them", () => {
    expect(visibleWorkarounds(engine, []).map((w) => w.id)).toEqual(["openSettings"]);
    expect(visibleWorkarounds(engine, ["tryOtherEngine"]).map((w) => w.id)).toEqual(["tryOtherEngine", "openSettings"]);
    expect(visibleWorkarounds({ workarounds: [{ id: "openPlayers", kind: "link", label: "x" }] }, [])).toEqual([]);
  });

  test("workaround params", () => {
    expect(workaroundNumber(incomplete.workarounds[1], "roundNumber")).toBe(3);
    expect(workaroundNumber(incomplete.workarounds[1], "nope")).toBeNull();
    expect(workaroundString(engine.workarounds[1], "engine")).toBe("JAVAFO");
    expect(workaroundString(engine.workarounds[0], "engine")).toBeNull();
  });
});

describe("runWithBlocks (the hook's run / accept loop)", () => {
  type R = Awaited<ReturnType<Parameters<typeof runWithBlocks>[0]>>;
  const blocked = (block: BlockPayload): R =>
    ({ ok: false, status: 409, error: "x", details: undefined, body: { error: "x", code: block.code, block } }) as R;
  const ok: R = { ok: true, status: 200, data: undefined };

  test("success goes straight to onSuccess", async () => {
    const onSuccess = vi.fn();
    const present = vi.fn();
    await runWithBlocks(async () => ok, { onSuccess, onError: vi.fn() }, present);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(present).not.toHaveBeenCalled();
  });

  test("two blocks in a row: each accept resends with the acknowledgements so far", async () => {
    const limit: BlockPayload = { ...completed, code: "ROUNDS_LIMIT_REACHED", ack: "ROUNDS_LIMIT_REACHED" };
    const attempt = vi.fn(async (acks: string[]) =>
      acks.length === 0 ? blocked(completed) : acks.length === 1 ? blocked(limit) : ok,
    );
    const onSuccess = vi.fn();
    let offer: BlockedOffer | null = null;
    const present = (o: BlockedOffer) => {
      offer = o;
    };
    await runWithBlocks(attempt, { onSuccess, onError: vi.fn() }, present);
    expect(offer!.block.code).toBe("TOURNAMENT_COMPLETED");
    // What the hook's accept() does: retry(withAck(sent, block)).
    await offer!.retry(withAck(offer!.sent, offer!.block));
    expect(offer!.block.code).toBe("ROUNDS_LIMIT_REACHED");
    await offer!.retry(withAck(offer!.sent, offer!.block));
    expect(attempt.mock.calls.map(([a]) => a)).toEqual([
      [],
      ["TOURNAMENT_COMPLETED"],
      ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"],
    ]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test("a plain error (no block, or not a 409) goes to onError", async () => {
    const onError = vi.fn();
    const present = vi.fn();
    await runWithBlocks(
      async () => ({ ok: false, status: 400, error: "bad", details: undefined, body: { error: "bad" } }) as R,
      { onSuccess: vi.fn(), onError },
      present,
    );
    await runWithBlocks(
      async () => ({ ok: false, status: 409, error: "fide", details: undefined, body: { error: "fide", code: "FIDE_MODE_LOCKED" } }) as R,
      { onSuccess: vi.fn(), onError },
      present,
    );
    expect(onError).toHaveBeenCalledTimes(2);
    expect(present).not.toHaveBeenCalled();
  });
});

describe("BlockedActionBody (dialog body)", () => {
  const render = (block: BlockPayload, actionIds: string[] = []) =>
    renderToStaticMarkup(
      <BlockedActionBody block={block} working={false} onWorkaround={() => undefined} actionIds={actionIds} />,
    );

  test("an acknowledgeable block says what accepting does", () => {
    const html = render(completed);
    expect(html).toContain("blocks.dialog.whatHappens");
    expect(html).toContain("The tournament is reopened.");
    expect(html).toContain('role="note"');
  });

  test("a class-ii block shows its ways out, as buttons the view can perform", () => {
    const html = render(incomplete, ["enterResults", "forceCompleteRound"]);
    expect(html).not.toContain("blocks.dialog.whatHappens");
    expect(html).toContain("blocks.dialog.workaroundsTitle");
    expect(html).toContain('data-testid="blocked-workaround-enterResults"');
    expect(html).toContain('data-testid="blocked-workaround-forceCompleteRound"');
  });

  test("an engine failure folds the raw message under 'technical detail' and links the settings", () => {
    const html = render(engine, ["pairManually"]);
    expect(html).toMatch(/<details[^>]*>[\s\S]*blocks\.dialog\.detail[\s\S]*bbpPairings: no perfect matching[\s\S]*<\/details>/);
    expect(html).toContain('href="/tournaments/t1/edit"');
    expect(html).toContain('data-testid="blocked-workaround-pairManually"');
    expect(html).not.toContain("blocked-workaround-tryOtherEngine");
  });
});

describe("ReadinessPanel", () => {
  const readiness = (blocks: BlockPayload[], label: string | null = "Swiss System"): Readiness => ({
    ready: blocks.length === 0,
    nextRoundNumber: label ? 4 : null,
    pairingSystem: label ? "SWISS" : null,
    pairingSystemLabel: label,
    blocks: blocks.map((block) => ({ error: "", code: block.code, block })),
  });
  const render = (r: Readiness | null, readOnly = false) =>
    renderToStaticMarkup(
      <ReadinessPanel
        readiness={r}
        readOnly={readOnly}
        onWorkaround={() => undefined}
        actionIds={["enterResults", "forceCompleteRound"]}
      />,
    );

  test("nothing before the answer arrives", () => {
    expect(render(null)).toBe("");
  });

  test("ready: only the 'paired as' line (the active stage's system)", () => {
    const html = render(readiness([]));
    expect(html).toContain('data-testid="readiness-paired-as"');
    expect(html).toContain("blocks.panel.pairedAs");
    expect(html).not.toContain("blocks.panel.title");
  });

  test("blocked: every reason, the accept note for class i, the ways out for class ii", () => {
    const html = render(readiness([completed, incomplete]));
    expect(html).toContain("blocks.panel.title");
    expect(html).toContain("The tournament is marked as finished.");
    expect(html).toContain("blocks.panel.canAccept");
    expect(html).toContain("Round 3 still has games without a result.");
    expect(html).toContain('data-testid="workaround-forceCompleteRound"');
    expect(html).toContain('aria-labelledby="readiness-panel-title"');
  });

  test("a foreign arbiter (read only) sees the explanation without buttons", () => {
    const html = render(readiness([incomplete]), true);
    expect(html).toContain("Round 3 still has games without a result.");
    expect(html).not.toContain("workaround-forceCompleteRound");
  });

  test("a stage error: no system line, the block alone", () => {
    const html = render(readiness([incomplete], null));
    expect(html).not.toContain("readiness-paired-as");
    expect(html).toContain("readiness-block-PREVIOUS_ROUND_INCOMPLETE");
  });

  // Final review, finding 12: teams short of boards are a notice — the round
  // can still be generated, so it is not under "cannot be paired yet".
  const shortTeams: BlockPayload = {
    code: "TEAM_SHORT_OF_BOARDS",
    reason: "Team B cannot staff every board.",
    consequence: null,
    overridable: false,
    ack: null,
    workarounds: [
      { id: "openTeams", kind: "link", label: "Open the team list", href: "/tournaments/t1/teams" },
      { id: "openPlayers", kind: "link", label: "Open the participant list", href: "/tournaments/t1/players" },
    ],
  };

  test("notices: shown under their own title with their links, also when the round is ready", () => {
    const html = render({ ...readiness([]), notices: [{ error: "", code: shortTeams.code, block: shortTeams }] });
    expect(html).toContain('data-testid="readiness-notices"');
    expect(html).toContain("blocks.panel.noticesTitle");
    expect(html).not.toContain("blocks.panel.title");
    expect(html).toContain("Team B cannot staff every board.");
    expect(html).toContain('data-testid="readiness-notice-TEAM_SHORT_OF_BOARDS"');
    expect(html).toContain('href="/tournaments/t1/teams"');
    expect(html).toContain('aria-labelledby="readiness-notices-title"');
  });

  test("notices without a system line still render", () => {
    const html = render({ ...readiness([], null), notices: [{ error: "", code: shortTeams.code, block: shortTeams }] });
    expect(html).toContain("Team B cannot staff every board.");
  });

  test("a foreign arbiter sees a notice without its links", () => {
    const html = render({ ...readiness([]), notices: [{ error: "", code: shortTeams.code, block: shortTeams }] }, true);
    expect(html).toContain("Team B cannot staff every board.");
    expect(html).not.toContain("workaround-openTeams");
  });
});

describe("i18n: every blocks.* key the UI uses exists in en and de", () => {
  const sources = ["blocked-action-dialog.tsx", "readiness-panel.tsx"].map((f) =>
    readFileSync(join(__dirname, "..", f), "utf-8"),
  );
  const keys = new Set<string>();
  for (const src of sources) for (const m of src.matchAll(/\bt\("([\w.]+)"/g)) keys.add(m[1]);

  test.each([...keys])("blocks.%s", (key) => {
    for (const bundle of [en, de] as Record<string, unknown>[]) {
      let node: unknown = bundle.blocks;
      for (const part of key.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
      expect(typeof node).toBe("string");
    }
  });
});
