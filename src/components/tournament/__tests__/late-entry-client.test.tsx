/**
 * Late entry in the UI (docs/plans/arbiter-flexibility.md, Phase 4): the
 * requests (late-entry-api.ts), the pure decisions (late-entry-logic.ts),
 * the add section / notice / missed-rounds editor (late-entry-section.tsx)
 * rendered statically, the wiring of the add-player sheet, and the i18n keys.
 *
 * No jsdom in this project: components are rendered with react-dom/server
 * (dialogs are portals and render nothing there — their wiring is checked in
 * the source); the click flow and axe are
 * e2e/tests/ui/arbiter-flexibility/late-entry-and-move.spec.ts.
 */
import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import { runWithBlocks, type BlockedOffer } from "@/components/blocks/use-blocked-action";
import { withAck } from "@/components/blocks/blocks-logic";
import {
  createPlayer,
  createTeam,
  getLateEntry,
  getMissedRounds,
  putMissedRounds,
  withLateEntry,
} from "../late-entry-api";
import {
  NO_BYE,
  changedMissedRounds,
  defaultSelection,
  editOptions,
  entryClosedNotice,
  fideNarrowed,
  initialEdit,
  initialResult,
  missedRoundsBody,
  noticeOf,
  parseEditValue,
  resultLabelKey,
  roundEditable,
  showsMissedRounds,
  takesMissedRounds,
  type LateEntryInfo,
  type MissedRoundsState,
} from "../late-entry-logic";
import { LateEntryNotice, LateEntrySection, MissedRoundsEditor } from "../late-entry-section";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const notPaired: BlockPayload = {
  code: "LATE_ENTRY_NOT_PAIRED",
  reason: "A round robin has a fixed schedule: the player is added but not paired automatically.",
  consequence: null,
  overridable: false,
  ack: null,
  workarounds: [
    { id: "createRoundByHand", kind: "link", label: "Create a round by hand", href: "/tournaments/t1/pairings" },
    { id: "convertToSwiss", kind: "link", label: "Convert to Swiss", href: "/tournaments/t1" },
  ],
};
const openRound: BlockPayload = {
  code: "LATE_ENTRY_OPEN_ROUND",
  reason: "Round 3 is already paired: the player is not in it.",
  consequence: null,
  overridable: false,
  ack: null,
  workarounds: [{ id: "openPairings", kind: "link", label: "Open pairings", href: "/tournaments/t1/pairings" }],
};

const byes = (over: Partial<LateEntryInfo> = {}): LateEntryInfo => ({
  kind: "byes",
  completedRounds: [1, 2],
  openRound: null,
  allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"],
  defaultResult: "ZERO_POINT_BYE",
  fideMode: "NONE",
  notice: null,
  ...over,
});

const editState = (over: Partial<MissedRoundsState> = {}): MissedRoundsState => ({
  kind: "byes",
  editable: true,
  allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"],
  fideMode: "NONE",
  rounds: [
    { roundNumber: 1, result: "ZERO_POINT_BYE", hasGame: false },
    { roundNumber: 2, result: null, hasGame: true },
    { roundNumber: 3, result: null, hasGame: false },
  ],
  ...over,
});

function jsonFetch(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}
type Call = [string, RequestInit | undefined];
const calls = (f: ReturnType<typeof vi.fn>) => f.mock.calls as unknown as Call[];

describe("late-entry-api requests", () => {
  test("getLateEntry GETs …/late-entry, ?entity=team for a team, one-argument-free of a body", async () => {
    const f = jsonFetch(200, byes());
    const res = await getLateEntry("t1", "player", { fetchImpl: f as never });
    await getLateEntry("t1", "team", { fetchImpl: f as never });
    expect(calls(f)[0][0]).toBe("/api/tournaments/t1/late-entry");
    expect(calls(f)[0][1]).toBeUndefined();
    expect(calls(f)[1][0]).toBe("/api/tournaments/t1/late-entry?entity=team");
    expect(res.ok && res.data.kind).toBe("byes");
  });

  test("withLateEntry adds missedRounds / acknowledge only when there are any", () => {
    expect(withLateEntry({ name: "A" }, [])).toEqual({ name: "A" });
    expect(withLateEntry({ name: "A" }, [{ roundNumber: 1, result: "BYE" }], ["FIDE_MODE_LOCKED"])).toEqual({
      name: "A",
      missedRounds: [{ roundNumber: 1, result: "BYE" }],
      acknowledge: ["FIDE_MODE_LOCKED"],
    });
  });

  test("createPlayer POSTs the form values; before the start exactly the form's body", async () => {
    const f = jsonFetch(201, { id: "p1" });
    await createPlayer("t1", { name: "A", ratingNational: 1500 }, [], [], f as never);
    expect(calls(f)[0][0]).toBe("/api/tournaments/t1/players");
    expect(calls(f)[0][1]?.method).toBe("POST");
    expect(JSON.parse(calls(f)[0][1]?.body as string)).toEqual({ name: "A", ratingNational: 1500 });
  });

  test("createPlayer sends the missed rounds and the accumulated acknowledgements, reads the notice", async () => {
    const f = jsonFetch(201, { id: "p1", missedRounds: [], notice: openRound });
    const res = await createPlayer(
      "t1",
      { name: "A" },
      [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "HALF_POINT_BYE" },
      ],
      ["FIDE_MODE_LOCKED"],
      f as never,
    );
    expect(JSON.parse(calls(f)[0][1]?.body as string)).toEqual({
      name: "A",
      missedRounds: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "HALF_POINT_BYE" },
      ],
      acknowledge: ["FIDE_MODE_LOCKED"],
    });
    expect(res.ok && noticeOf(res.data)?.code).toBe("LATE_ENTRY_OPEN_ROUND");
  });

  test("createPlayer hands a FIDE-mode 409 block on", async () => {
    const block: BlockPayload = { ...openRound, code: "LATE_ENTRY_FIDE_BYE", overridable: true, ack: "FIDE_MODE_LOCKED" };
    const f = jsonFetch(409, { error: "x", code: "FIDE_MODE_LOCKED", block });
    const res = await createPlayer("t1", { name: "A" }, [{ roundNumber: 1, result: "BYE" }], [], f as never);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.body.block?.ack).toBe("FIDE_MODE_LOCKED");
  });

  test("createTeam POSTs to …/teams with the missed rounds", async () => {
    const f = jsonFetch(201, { id: "team1" });
    await createTeam("t1", { name: "Team A" }, [{ roundNumber: 1, result: "BYE" }], f as never);
    await createTeam("t1", { name: "Team B" }, [], f as never);
    expect(calls(f)[0][0]).toBe("/api/tournaments/t1/teams");
    expect(calls(f)[0][1]?.method).toBe("POST");
    expect(JSON.parse(calls(f)[0][1]?.body as string)).toEqual({
      name: "Team A",
      missedRounds: [{ roundNumber: 1, result: "BYE" }],
    });
    expect(JSON.parse(calls(f)[1][1]?.body as string)).toEqual({ name: "Team B" });
  });

  test("getMissedRounds / putMissedRounds address the player or the team", async () => {
    const f = jsonFetch(200, { missedRounds: [] });
    await getMissedRounds("t1", "player", "p1", { fetchImpl: f as never });
    await getMissedRounds("t1", "team", "team1", { fetchImpl: f as never });
    await putMissedRounds("t1", "player", "p1", [{ roundNumber: 2, result: null }], [], f as never);
    await putMissedRounds("t1", "team", "team1", [{ roundNumber: 1, result: "BYE" }], ["FIDE_MODE_LOCKED"], f as never);
    const c = calls(f);
    expect(c[0][0]).toBe("/api/tournaments/t1/players/p1/missed-rounds");
    expect(c[0][1]).toBeUndefined();
    expect(c[1][0]).toBe("/api/tournaments/t1/teams/team1/missed-rounds");
    expect(c[2][0]).toBe("/api/tournaments/t1/players/p1/missed-rounds");
    expect(c[2][1]?.method).toBe("PUT");
    expect(JSON.parse(c[2][1]?.body as string)).toEqual({ missedRounds: [{ roundNumber: 2, result: null }] });
    expect(c[3][0]).toBe("/api/tournaments/t1/teams/team1/missed-rounds");
    expect(JSON.parse(c[3][1]?.body as string)).toEqual({
      missedRounds: [{ roundNumber: 1, result: "BYE" }],
      acknowledge: ["FIDE_MODE_LOCKED"],
    });
  });
});

describe("late-entry-logic", () => {
  test("only Swiss kinds take missed rounds, and a section needs a completed round", () => {
    expect(takesMissedRounds("byes")).toBe(true);
    expect(takesMissedRounds("team-byes")).toBe(true);
    for (const k of ["before-start", "roster", "not-paired"] as const) expect(takesMissedRounds(k)).toBe(false);
    expect(showsMissedRounds(null)).toBe(false);
    expect(showsMissedRounds(byes())).toBe(true);
    expect(showsMissedRounds(byes({ completedRounds: [] }))).toBe(false);
    expect(showsMissedRounds(byes({ kind: "not-paired" }))).toBe(false);
  });

  test("every completed round is preset to zero points", () => {
    expect(defaultSelection(byes())).toEqual({ 1: "ZERO_POINT_BYE", 2: "ZERO_POINT_BYE" });
    expect(defaultSelection(byes({ kind: "roster" }))).toEqual({});
    expect(defaultSelection(null)).toEqual({});
  });

  test("the default falls back to the first allowed result when the server's is not allowed", () => {
    expect(initialResult({ allowedResults: ["HALF_POINT_BYE"], defaultResult: "ZERO_POINT_BYE" })).toBe("HALF_POINT_BYE");
    expect(initialResult({ allowedResults: ["ZERO_POINT_BYE", "BYE"], defaultResult: "ZERO_POINT_BYE" })).toBe(
      "ZERO_POINT_BYE",
    );
  });

  test("missedRoundsBody: one entry per completed round in order, the choice or the default", () => {
    const info = byes({ completedRounds: [2, 1, 3] });
    expect(missedRoundsBody(info, { 3: "BYE", 1: "HALF_POINT_BYE" })).toEqual([
      { roundNumber: 1, result: "HALF_POINT_BYE" },
      { roundNumber: 2, result: "ZERO_POINT_BYE" },
      { roundNumber: 3, result: "BYE" },
    ]);
  });

  test("missedRoundsBody sends nothing where the kind takes no missed rounds (the server would answer 400)", () => {
    expect(missedRoundsBody(byes({ kind: "not-paired" }), { 1: "BYE" })).toEqual([]);
    expect(missedRoundsBody(byes({ kind: "roster" }), { 1: "BYE" })).toEqual([]);
    expect(missedRoundsBody(byes({ kind: "before-start", completedRounds: [] }), {})).toEqual([]);
    expect(missedRoundsBody(null, {})).toEqual([]);
  });

  test("FIDE mode narrows the choice", () => {
    expect(fideNarrowed({ fideMode: "ACTIVE" })).toBe(true);
    expect(fideNarrowed({ fideMode: "NONE" })).toBe(false);
    expect(fideNarrowed({ fideMode: "REVOKED" })).toBe(false);
  });

  test("result labels: a team's full bye reads as a bye, null as 'no bye'", () => {
    expect(resultLabelKey("ZERO_POINT_BYE")).toBe("lateEntry.result.ZERO_POINT_BYE");
    expect(resultLabelKey("HALF_POINT_BYE")).toBe("lateEntry.result.HALF_POINT_BYE");
    expect(resultLabelKey("BYE")).toBe("lateEntry.result.BYE");
    expect(resultLabelKey("BYE", "team")).toBe("lateEntry.result.TEAM_BYE");
    expect(resultLabelKey(null)).toBe("lateEntry.resultNone");
  });

  test("editor: a round is editable only for a Swiss entrant without a game there", () => {
    const s = editState();
    expect(roundEditable(s, s.rounds[0])).toBe(true);
    expect(roundEditable(s, s.rounds[1])).toBe(false);
    expect(roundEditable(editState({ editable: false }), s.rounds[0])).toBe(false);
  });

  test("editor: starts from what is stored; options are 'no bye', the allowed results and the stored one", () => {
    expect(initialEdit(editState())).toEqual({ 1: "ZERO_POINT_BYE", 2: null, 3: null });
    expect(initialEdit(null)).toEqual({});
    expect(editOptions(editState(), null)).toEqual([null, "ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"]);
    expect(editOptions(editState({ allowedResults: ["ZERO_POINT_BYE"] }), "BYE")).toEqual([null, "ZERO_POINT_BYE", "BYE"]);
  });

  test("editor: the PUT body holds only the changed editable rounds, in order", () => {
    const s = editState();
    expect(changedMissedRounds(s, initialEdit(s))).toEqual([]);
    expect(changedMissedRounds(s, { 3: "BYE", 1: null, 2: "BYE" })).toEqual([
      { roundNumber: 1, result: null },
      { roundNumber: 3, result: "BYE" },
    ]);
    expect(changedMissedRounds(editState({ editable: false }), { 1: null })).toEqual([]);
    expect(changedMissedRounds(null, { 1: null })).toEqual([]);
  });

  test("editor: the Select's 'no bye' value reads back as null", () => {
    expect(parseEditValue(NO_BYE)).toBeNull();
    expect(parseEditValue(null)).toBeNull();
    expect(parseEditValue("HALF_POINT_BYE")).toBe("HALF_POINT_BYE");
  });

  test("noticeOf", () => {
    expect(noticeOf({ notice: notPaired })).toBe(notPaired);
    expect(noticeOf({ notice: null })).toBeNull();
    expect(noticeOf({})).toBeNull();
    expect(noticeOf(undefined)).toBeNull();
  });
});

describe("the add flow through runWithBlocks (FIDE-mode block, accept resends with the ack)", () => {
  test("a 409 block is offered; accepting resends createPlayer's body with acknowledge", async () => {
    const block: BlockPayload = { ...openRound, code: "LATE_ENTRY_FIDE_BYE", overridable: true, ack: "FIDE_MODE_LOCKED" };
    const f = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string);
      return body.acknowledge
        ? new Response(JSON.stringify({ id: "p1", notice: null }), { status: 201 })
        : new Response(JSON.stringify({ error: "x", code: "FIDE_MODE_LOCKED", block }), { status: 409 });
    });
    const missed = [{ roundNumber: 1, result: "BYE" as const }];
    let offer: BlockedOffer | null = null;
    const onSuccess = vi.fn();
    await runWithBlocks(
      (acks) => createPlayer("t1", { name: "A" }, missed, acks, f as never),
      { onSuccess, onError: vi.fn() },
      (o) => {
        offer = o;
      },
    );
    expect(offer!.block.code).toBe("LATE_ENTRY_FIDE_BYE");
    await offer!.retry(withAck(offer!.sent, offer!.block));
    expect(onSuccess).toHaveBeenCalledWith({ id: "p1", notice: null });
    expect(JSON.parse((f.mock.calls[1] as unknown as Call)[1]?.body as string)).toEqual({
      name: "A",
      missedRounds: missed,
      acknowledge: ["FIDE_MODE_LOCKED"],
    });
  });
});

describe("LateEntrySection (add sheet / move dialog)", () => {
  const render = (info: LateEntryInfo | null, entity: "player" | "team" = "player") =>
    renderToStaticMarkup(
      <LateEntrySection info={info} selection={{ 2: "HALF_POINT_BYE" }} onChoose={() => undefined} entity={entity} idPrefix="t" />,
    );

  test("nothing before the answer or before the start", () => {
    expect(render(null)).toBe("");
    expect(render(byes({ kind: "before-start", completedRounds: [] }))).toBe("");
  });

  test("Swiss: a labelled Select per completed round, the help text, no FIDE note", () => {
    const html = render(byes());
    expect(html).toContain('data-testid="late-entry-section"');
    expect(html).toContain("tournament.lateEntry.sectionTitle");
    expect(html).toContain("tournament.lateEntry.sectionHelp");
    for (const r of [1, 2]) {
      expect(html).toContain(`for="t-missed-${r}"`);
      expect(html).toContain(`id="t-missed-${r}"`);
      expect(html).toContain(`data-testid="missed-round-${r}"`);
    }
    // The trigger shows the chosen label: round 1 the default, round 2 the choice.
    expect(html).toContain("tournament.lateEntry.result.ZERO_POINT_BYE");
    expect(html).toContain("tournament.lateEntry.result.HALF_POINT_BYE");
    expect(html).not.toContain("late-entry-fide-note");
  });

  test("FIDE mode: the one-line note says why only these values", () => {
    const html = render(byes({ fideMode: "ACTIVE", allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE"] }));
    expect(html).toContain('data-testid="late-entry-fide-note"');
    expect(html).toContain("tournament.lateEntry.fideNote");
  });

  test("a team: its own help text, a full bye reads as a team bye", () => {
    const html = renderToStaticMarkup(
      <LateEntrySection
        info={byes({ kind: "team-byes", allowedResults: ["ZERO_POINT_BYE", "BYE"] })}
        selection={{ 1: "BYE" }}
        onChoose={() => undefined}
        entity="team"
        idPrefix="team"
      />,
    );
    expect(html).toContain("tournament.lateEntry.teamSectionHelp");
    expect(html).toContain("tournament.lateEntry.result.TEAM_BYE");
  });

  test("Swiss with a round already paired: the section and the open-round notice", () => {
    const html = render(byes({ openRound: 3, notice: openRound }));
    expect(html).toContain('data-testid="late-entry-section"');
    expect(html).toContain('data-testid="late-entry-notice-LATE_ENTRY_OPEN_ROUND"');
    expect(html).toContain("Round 3 is already paired");
  });

  test("Swiss, round 1 paired, nothing completed: only the notice", () => {
    const html = render(byes({ completedRounds: [], openRound: 1, notice: openRound }));
    expect(html).not.toContain("late-entry-section");
    expect(html).toContain("late-entry-notice-LATE_ENTRY_OPEN_ROUND");
  });

  test("not paired (round robin, WAM, knockout): the reason and the ways out as links, before submit", () => {
    const html = render(byes({ kind: "not-paired", notice: notPaired }));
    expect(html).not.toContain("late-entry-section");
    expect(html).toContain('role="note"');
    expect(html).toContain("tournament.lateEntry.noticeTitle");
    expect(html).toContain("not paired automatically");
    expect(html).toContain('href="/tournaments/t1/pairings"');
    expect(html).toContain('data-testid="blocked-workaround-convertToSwiss"');
  });

  test("roster (a player of a team tournament): the one-line hint", () => {
    const html = render(byes({ kind: "roster" }));
    expect(html).toContain('data-testid="late-entry-roster"');
    expect(html).toContain("tournament.lateEntry.rosterHint");
    expect(html).not.toContain("late-entry-section");
  });

  test("F-B10: a finished tournament — the ENTRY_TOURNAMENT_COMPLETED notice whatever the kind, before the start too", () => {
    const closed: BlockPayload = {
      code: "ENTRY_TOURNAMENT_COMPLETED",
      reason: "Open A is finished: a new participant would change its final standings.",
      consequence: null,
      overridable: false,
      ack: null,
      workarounds: [{ id: "reopenTournamentToAdd", kind: "link", label: "Reopen the tournament", href: "/tournaments/t1" }],
    };
    for (const kind of ["before-start", "roster", "byes", "not-paired"] as const) {
      const html = render(byes({ kind, completedRounds: [], notice: closed }));
      expect(html, kind).toContain('data-testid="late-entry-notice-ENTRY_TOURNAMENT_COMPLETED"');
      expect(html, kind).toContain("Open A is finished");
      expect(html, kind).toContain('href="/tournaments/t1"');
      expect(html, kind).not.toContain("late-entry-roster");
    }
    expect(entryClosedNotice(byes({ kind: "before-start", notice: closed }))).toBe(closed);
    expect(entryClosedNotice(byes({ notice: openRound }))).toBeNull();
    expect(entryClosedNotice(null)).toBeNull();
  });

  test("LateEntryNotice on its own", () => {
    const html = renderToStaticMarkup(<LateEntryNotice notice={notPaired} />);
    expect(html).toContain("late-entry-notice-reason");
    expect(html).toContain("Create a round by hand");
  });
});

describe("MissedRoundsEditor (edit sheet)", () => {
  const render = (state: MissedRoundsState | null, dirty = false) =>
    renderToStaticMarkup(
      <MissedRoundsEditor
        state={state}
        edit={initialEdit(state)}
        onChange={() => undefined}
        onSave={() => undefined}
        saving={false}
        dirty={dirty}
        idPrefix="e"
      />,
    );

  test("nothing before the answer, nothing outside Swiss", () => {
    expect(render(null)).toBe("");
    expect(render(editState({ kind: "not-paired", editable: false }))).toBe("");
    expect(render(editState({ kind: "before-start", editable: false, rounds: [] }))).toBe("");
  });

  test("a Select per editable round, a round with a game read-only, the save button", () => {
    const html = render(editState(), true);
    expect(html).toContain('data-testid="missed-rounds-editor"');
    expect(html).toContain('for="e-missed-edit-1"');
    expect(html).toContain('data-testid="missed-round-edit-1"');
    expect(html).toContain('data-testid="missed-round-edit-3"');
    expect(html).not.toContain('data-testid="missed-round-edit-2"');
    expect(html).toContain('data-testid="missed-round-played-2"');
    expect(html).toContain("tournament.lateEntry.played");
    // Round 3 has no bye: the trigger reads "no bye".
    expect(html).toContain("tournament.lateEntry.resultNone");
    expect(html).toMatch(/data-testid="missed-rounds-save"[^>]*>tournament\.lateEntry\.save</);
  });

  test("the save button waits for a change", () => {
    expect(render(editState(), false)).toMatch(/<button[^>]*disabled=""[^>]*data-testid="missed-rounds-save"/);
    expect(render(editState(), true)).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="missed-rounds-save"/);
  });

  test("no completed round yet: the empty text, no button", () => {
    const html = render(editState({ rounds: [] }));
    expect(html).toContain("tournament.lateEntry.editEmpty");
    expect(html).not.toContain("missed-rounds-save");
  });
});

describe("the add-player sheet wiring (player-form.tsx)", () => {
  const src = readFileSync(join(__dirname, "..", "player-form.tsx"), "utf-8");

  test("loads late entry whenever adding (a finished tournament without rounds explains too, F-B10), the missed rounds only when editing", () => {
    expect(src).toMatch(/useLateEntry\(tournamentId, "player", open && !isEdit\)/);
    expect(src).toMatch(/\{!isEdit && \(\s*<LateEntrySection/);
    expect(src).toMatch(/useMissedRoundsEditor\([\s\S]*?open && isEdit && hasRounds/);
  });

  test("both add buttons send the missed rounds (save & add another, save & close)", () => {
    expect(src).toMatch(/handleSubmit\(\(data\) => addPlayer\(data, true\)\)/);
    expect(src).toMatch(/isEdit \? onSubmitAndClose\(data\) : addPlayer\(data, false\)/);
    expect(src).toMatch(/createPlayer\(tournamentId, data, lateEntry\.body\(\), acks\)/);
  });

  test("a block opens the BlockedActionDialog; a notice its own dialog; the FIDE break-glass of the edit stays", () => {
    expect(src).toContain("<BlockedActionDialog");
    expect(src).toMatch(/blocked\.run\(/);
    expect(src).toContain("<LateEntryNoticeDialog notice={addedNotice}");
    expect(src).toContain("<FideModeBreakGlassDialog");
    expect(src).toContain('const method = isEdit ? "PUT" : "POST";');
  });
});

describe("i18n: every tournament.lateEntry.* key the UI uses exists in en and de", () => {
  const sources = ["late-entry-section.tsx", "late-entry-logic.ts", "use-missed-rounds-editor.ts", "player-form.tsx"].map(
    (f) => readFileSync(join(__dirname, "..", f), "utf-8"),
  );
  const keys = new Set<string>(["lateEntry.result.TEAM_BYE"]);
  for (const src of sources) for (const m of src.matchAll(/"(lateEntry\.[\w.]+)"/g)) keys.add(m[1]);

  test("the scan finds the keys", () => {
    expect(keys.size).toBeGreaterThan(15);
  });

  test.each([...keys])("tournament.%s", (key) => {
    for (const bundle of [en, de] as Record<string, unknown>[]) {
      let node: unknown = bundle.tournament;
      for (const part of key.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
      expect(typeof node).toBe("string");
    }
  });
});
