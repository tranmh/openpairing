/**
 * Moving players after the start (docs/plans/arbiter-flexibility.md,
 * Phase 4): every sibling of the event is a target (started ones labelled),
 * the move stays available once rounds exist, a started target shows its
 * late entry (missed rounds or notice) before confirming, and the 409 blocks
 * (MOVE_SOURCE_STARTED / MOVE_DEST_STARTED accepted with acknowledgements,
 * MOVE_OPEN_GAME with its link) go through the BlockedActionDialog.
 *
 * Requests and decisions are unit tested; the target details render
 * statically; the dialog (a portal) is pinned in its source. The click flow
 * and axe: e2e/tests/ui/arbiter-flexibility/late-entry-and-move.spec.ts.
 */
import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import { withAck } from "@/components/blocks/blocks-logic";
import { runWithBlocks, type BlockedOffer } from "@/components/blocks/use-blocked-action";
import { movePlayers } from "../player-move-api";
import { keptGroupNotices, moveBody, moveTargetNeedsLateEntry, moveTargetStarted, type MoveResult } from "../player-move-logic";
import { WamGroupField } from "../wam-group-field";
import { MoveTargetDetails } from "../player-move-details";
import { canMovePlayers } from "../player-table-logic";
import type { LateEntryInfo } from "../late-entry-logic";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const sourceStarted: BlockPayload = {
  code: "MOVE_SOURCE_STARTED",
  reason: "A-Open has already started.",
  consequence: "The player is withdrawn in A-Open (results kept) and added to B-Open as a copy.",
  overridable: true,
  ack: "MOVE_SOURCE_STARTED",
  workarounds: [],
};
const destStarted: BlockPayload = {
  code: "MOVE_DEST_STARTED",
  reason: "B-Open has already started.",
  consequence: "The player joins B-Open as a late entrant.",
  overridable: true,
  ack: "MOVE_DEST_STARTED",
  workarounds: [],
};
const openGame: BlockPayload = {
  code: "MOVE_OPEN_GAME",
  reason: "Anna has a game without a result in round 2 of A-Open.",
  consequence: null,
  overridable: false,
  ack: null,
  workarounds: [{ id: "openPairings", kind: "link", label: "Open pairings", href: "/tournaments/a/pairings" }],
};

const byes: LateEntryInfo = {
  kind: "byes",
  completedRounds: [1],
  openRound: null,
  allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"],
  defaultResult: "ZERO_POINT_BYE",
  fideMode: "NONE",
  notice: null,
};

type Call = [string, RequestInit | undefined];

describe("player-move-api", () => {
  test("before either started: exactly the old body", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ count: 1, phase: "before", moves: [] }), { status: 200 }));
    await movePlayers("a", moveBody({ destinationTournamentId: "b", playerIds: ["p1"], missedRounds: [], acknowledge: [] }), f as never);
    const [url, init] = f.mock.calls[0] as unknown as Call;
    expect(url).toBe("/api/tournaments/a/players/move");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({ destinationTournamentId: "b", playerIds: ["p1"] });
  });

  test("after the start: missed rounds and the accumulated acknowledgements", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ count: 1 }), { status: 200 }));
    await movePlayers(
      "a",
      moveBody({
        destinationTournamentId: "b",
        playerIds: ["p1", "p2"],
        missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
        acknowledge: ["MOVE_SOURCE_STARTED", "MOVE_DEST_STARTED"],
      }),
      f as never,
    );
    expect(JSON.parse((f.mock.calls[0] as unknown as Call)[1]?.body as string)).toEqual({
      destinationTournamentId: "b",
      playerIds: ["p1", "p2"],
      missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }],
      acknowledge: ["MOVE_SOURCE_STARTED", "MOVE_DEST_STARTED"],
    });
  });

  test("a 409 block is handed on with its body", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: "x", code: "MOVE_OPEN_GAME", block: openGame }), { status: 409 }));
    const res = await movePlayers("a", { destinationTournamentId: "b", playerIds: ["p1"] }, f as never);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.body.block?.code).toBe("MOVE_OPEN_GAME");
  });

  test("two acceptable blocks in a row: each accept resends with the acknowledgements so far; a notice comes back", async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) => {
      const acks: string[] = JSON.parse(init?.body as string).acknowledge ?? [];
      if (!acks.includes("MOVE_SOURCE_STARTED")) {
        return new Response(JSON.stringify({ error: "x", code: "MOVE_SOURCE_STARTED", block: sourceStarted }), { status: 409 });
      }
      if (!acks.includes("MOVE_DEST_STARTED")) {
        return new Response(JSON.stringify({ error: "x", code: "MOVE_DEST_STARTED", block: destStarted }), { status: 409 });
      }
      return new Response(JSON.stringify({ count: 1, phase: "both-started", moves: [], notice: openGame }), { status: 200 });
    });
    let offer: BlockedOffer | null = null;
    const onSuccess = vi.fn();
    await runWithBlocks(
      (acks) =>
        movePlayers("a", moveBody({ destinationTournamentId: "b", playerIds: ["p1"], missedRounds: [], acknowledge: acks }), f as never),
      { onSuccess, onError: vi.fn() },
      (o) => {
        offer = o;
      },
    );
    expect(offer!.block.code).toBe("MOVE_SOURCE_STARTED");
    await offer!.retry(withAck(offer!.sent, offer!.block));
    expect(offer!.block.code).toBe("MOVE_DEST_STARTED");
    await offer!.retry(withAck(offer!.sent, offer!.block));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect((onSuccess.mock.calls[0][0] as MoveResult).notice?.code).toBe("MOVE_OPEN_GAME");
    const sent = (f.mock.calls as unknown as Call[]).map((c) => JSON.parse(c[1]?.body as string).acknowledge);
    expect(sent).toEqual([undefined, ["MOVE_SOURCE_STARTED"], ["MOVE_SOURCE_STARTED", "MOVE_DEST_STARTED"]]);
  });
});

describe("player-move-logic", () => {
  test("moveBody leaves out empty missed rounds and acknowledgements", () => {
    expect(moveBody({ destinationTournamentId: "b", playerIds: ["p"], missedRounds: [], acknowledge: [] })).toEqual({
      destinationTournamentId: "b",
      playerIds: ["p"],
    });
  });

  test("F-A5: moveBody carries the chosen WAM group, none when empty", () => {
    const base = { destinationTournamentId: "w", playerIds: ["p"], missedRounds: [], acknowledge: [] };
    expect(moveBody({ ...base, group: "B" })).toEqual({ destinationTournamentId: "w", playerIds: ["p"], group: "B" });
    expect(moveBody({ ...base, group: "" })).not.toHaveProperty("group");
  });

  test("F-A5: the late entry is read for a started target and for any WAM (its groups)", () => {
    const targets = [
      { id: "s", name: "S", type: "SWISS", started: true },
      { id: "c", name: "C", type: "SWISS", started: false },
      { id: "w", name: "W", type: "WAM", started: false },
    ];
    expect(moveTargetNeedsLateEntry(targets, "s")).toBe(true);
    expect(moveTargetNeedsLateEntry(targets, "c")).toBe(false);
    expect(moveTargetNeedsLateEntry(targets, "w")).toBe(true);
    expect(moveTargetNeedsLateEntry(targets, "")).toBe(false);
  });

  test("moveTargetStarted", () => {
    const targets = [
      { id: "b", name: "B", type: "SWISS", started: true },
      { id: "c", name: "C", type: "SWISS", started: false },
      { id: "d", name: "D", type: "SWISS" },
    ];
    expect(moveTargetStarted(targets, "b")).toBe(true);
    expect(moveTargetStarted(targets, "c")).toBe(false);
    expect(moveTargetStarted(targets, "d")).toBe(false);
    expect(moveTargetStarted(targets, "")).toBe(false);
  });

  test("canMovePlayers: rounds no longer hide the move — editable and a sibling are enough", () => {
    expect(canMovePlayers({ readOnly: false, moveTargetCount: 1 })).toBe(true);
    expect(canMovePlayers({ readOnly: true, moveTargetCount: 1 })).toBe(false);
    expect(canMovePlayers({ readOnly: false, moveTargetCount: 0 })).toBe(false);
  });
});

describe("review F8: a requested WAM group not applied is said after the move", () => {
  const move = (groupKept?: Record<string, unknown>) => ({
    sourcePlayerId: "p1",
    targetPlayerId: "q1",
    mode: "reactivated",
    missedRounds: [],
    ...(groupKept ? { groupKept } : {}),
  });
  const kept = { name: "Anna", group: "A", requested: "B", reason: "WAM_GROUP_SCHEDULE_BOUND", rounds: "2, 3", byesOnly: false };

  test("one notice per kept group, the bye-only case with its own wording", () => {
    expect(
      keptGroupNotices({
        count: 3,
        moves: [move(kept), move(), move({ ...kept, name: "Bert", rounds: "1", byesOnly: true })],
      } as MoveResult),
    ).toEqual([
      { key: "moveGroupKept", params: { name: "Anna", group: "A", requested: "B", rounds: "2, 3" } },
      { key: "moveGroupKeptByes", params: { name: "Bert", group: "A", requested: "B", rounds: "1" } },
    ]);
  });

  test("nothing kept, no moves: no notice", () => {
    expect(keptGroupNotices({ count: 1, moves: [move()] } as MoveResult)).toEqual([]);
    expect(keptGroupNotices({ count: 1 } as MoveResult)).toEqual([]);
  });

  test("the notice keys exist in en and de with their placeholders", () => {
    for (const bundle of [en, de] as unknown as Record<string, Record<string, string>>[]) {
      for (const key of ["moveGroupKept", "moveGroupKeptByes"]) {
        for (const p of ["{name}", "{group}", "{requested}", "{rounds}"]) expect(bundle.player[key]).toContain(p);
      }
    }
  });
});

describe("MoveTargetDetails (what moving into the chosen target means)", () => {
  const render = (started: boolean, info: LateEntryInfo | null) =>
    renderToStaticMarkup(
      <MoveTargetDetails
        targetName="B-Open"
        started={started}
        info={info}
        selection={{}}
        onChoose={() => undefined}
      />,
    );

  test("a target before its start: nothing", () => {
    expect(render(false, null)).toBe("");
  });

  test("a started Swiss target: the late-entry hint and the missed-rounds section", () => {
    const html = render(true, byes);
    expect(html).toContain('data-testid="move-dest-started"');
    expect(html).toContain("player.moveDestStartedHint");
    expect(html).toContain('data-testid="late-entry-section"');
    expect(html).toContain('id="move-missed-1"');
  });

  test("a started round robin target: the notice with its links", () => {
    const notice: BlockPayload = { ...openGame, code: "LATE_ENTRY_NOT_PAIRED", reason: "Not paired automatically." };
    const html = render(true, { ...byes, kind: "not-paired", notice });
    expect(html).toContain("late-entry-notice-LATE_ENTRY_NOT_PAIRED");
    expect(html).toContain('href="/tournaments/a/pairings"');
    expect(html).not.toContain("late-entry-section");
  });
});

describe("wiring", () => {
  const dialog = readFileSync(join(__dirname, "..", "player-move-dialog.tsx"), "utf-8");
  const page = readFileSync(
    join(__dirname, "..", "..", "..", "app", "(dashboard)", "tournaments", "[id]", "players", "page.tsx"),
    "utf-8",
  );
  const table = readFileSync(join(__dirname, "..", "player-table.tsx"), "utf-8");

  test("the players page offers every sibling of the event, each with `started`", () => {
    expect(page).not.toMatch(/siblings\.filter\(/);
    expect(page).toMatch(/started:/);
  });

  test("the table no longer disables the move because rounds exist", () => {
    expect(table).not.toContain('t("moveHasRounds")');
    expect(table).toMatch(/canMovePlayers\(\{ readOnly, moveTargetCount: moveTargets\.length \}\)/);
  });

  test("the dialog labels started targets, loads the target's late entry, runs the move through the block dialog", () => {
    expect(dialog).toContain('t("moveStartedTag")');
    expect(dialog).toMatch(/useLateEntry\(\s*destination \|\| null,\s*"player",\s*open && moveTargetNeedsLateEntry\(moveTargets, destination\),?\s*\)/);
    expect(dialog).toMatch(/blocked\.run\(/);
    expect(dialog).toContain("<BlockedActionDialog");
    expect(dialog).toContain('t("moveSuccess"');
    expect(dialog).toContain("<LateEntryNoticeDialog");
    expect(dialog).toContain("<MoveTargetDetails");
    expect(dialog).toMatch(/missedRounds: started \? lateEntry\.body\(\) : \[\]/);
  });
});

describe("WamGroupField (F-A5: which group of a WAM the player joins)", () => {
  test("the label, the hint and the select; the dialog shows it whenever the target lists groups", () => {
    const html = renderToStaticMarkup(<WamGroupField id="move-wam-group" groups={["A", "B"]} value="" onChange={() => undefined} />);
    expect(html).toContain('data-testid="move-wam-group-wam-group"');
    expect(html).toContain("player.group");
    expect(html).toContain("player.wamGroupHint");
    expect(html).toContain('aria-describedby="move-wam-group-hint"');
    const dialog = readFileSync(join(__dirname, "..", "player-move-dialog.tsx"), "utf-8");
    expect(dialog).toMatch(/wamGroups\.length > 0 && \(\s*<WamGroupField/);
    expect(dialog).toMatch(/group: wamGroups\.length > 0 \? group : ""/);
    const form = readFileSync(join(__dirname, "..", "player-form.tsx"), "utf-8");
    expect(form).toMatch(/lateWamGroups\.length > 0 \? \(/);
  });
});

describe("i18n: the move dialog's new player.* keys exist in en and de", () => {
  test.each(["moveStartedTag", "moveDestStartedHint", "wamGroupNone", "wamGroupHint"])("player.%s", (key) => {
    for (const bundle of [en, de] as Record<string, Record<string, unknown>>[]) {
      expect(typeof bundle.player[key]).toBe("string");
    }
  });
});
