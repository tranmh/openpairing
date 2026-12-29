import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  allowedConversionTargets,
  conversionTargets,
  repairTarget,
} from "@/lib/tournament-conversion";
import {
  byTestId,
  byType,
  findAll,
  findOne,
  mountComponent,
  textOf,
} from "@/test/component-harness";

/**
 * ConvertTypeButton — converts a tournament into another type of its own
 * family (docs/plans/convert-type-stage-sync.md, Part B; after rounds:
 * docs/plans/arbiter-flexibility.md, Phase 3). The arbiter picks the target
 * inside the confirmation dialog.
 *
 * Driven through src/test/component-harness.ts: the component's own element
 * tree carries the dialog's content (Base UI renders it in a portal, which
 * react-dom/server skips) and its handlers, so the tests read what the dialog
 * says, pick a target / tick the opt-in / press confirm, and render again.
 * The translator echoes `namespace.key` plus its params as JSON, so the
 * interpolated values are visible.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => (key: string, params?: Record<string, unknown>) =>
    `${namespace ? `${namespace}.` : ""}${key}${params ? JSON.stringify(params) : ""}`,
  useLocale: () => "en",
}));

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const convertTournamentType = vi.hoisted(() => vi.fn());
vi.mock("../convert-type-api", () => ({ convertTournamentType }));

import { ConvertTypeButton } from "../convert-type-button";
import { Label } from "@/components/ui/label";
import { Select, SelectItem, SelectTrigger } from "@/components/ui/select";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";

type Props = Parameters<typeof ConvertTypeButton>[0];

const ALL_SEVEN_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
];

const rounds = (played: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({
    roundNumber: i + 1,
    status: i < played ? "COMPLETED" : "PAIRED",
  }));

function mount(props: Partial<Props> = {}) {
  return mountComponent(ConvertTypeButton, {
    tournamentId: "t1",
    currentType: "SWISS",
    ...props,
  } as Props);
}

/** The values the target Select offers, in order, and their labels. */
function offered(tree: unknown) {
  return findAll(tree as never, byType(SelectItem)).map((el) => ({
    value: el.props.value,
    label: textOf(el.props.children as never),
  }));
}

/** Pick `target` in the dialog's Select and render again. */
function pick(m: ReturnType<typeof mount>, target: string) {
  const select = findOne(m.render().tree, byType(Select), "target select");
  (select.props.onValueChange as (v: string) => void)(target);
  return m.render();
}

const confirmButton = (tree: unknown) => findOne(tree as never, byTestId("convert-confirm"), "confirm");
const press = (tree: unknown) => (confirmButton(tree).props.onClick as () => Promise<void>)();

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ConvertTypeButton — target choices come from the shared conversion matrix", () => {
  it.each(ALL_SEVEN_TYPES)("%s: the dialog offers exactly allowedConversionTargets, translated", (type) => {
    const { tree } = mount({ currentType: type }).render();
    expect(offered(tree)).toEqual(
      allowedConversionTargets(type).map((t) => ({ value: t, label: `tournamentType.${t}` })),
    );
  });

  it.each(ALL_SEVEN_TYPES)("%s has at least one target, so the button renders before round 1", (type) => {
    expect(allowedConversionTargets(type).length).toBeGreaterThan(0);
    expect(mount({ currentType: type }).render().html).toContain('data-testid="convert-type-trigger"');
  });

  it("never offers the current type or a type from the other family", () => {
    const team = new Set(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]);
    for (const type of ALL_SEVEN_TYPES) {
      for (const target of allowedConversionTargets(type)) {
        expect(target).not.toBe(type);
        expect(team.has(target)).toBe(team.has(type));
      }
    }
  });
});

describe("ConvertTypeButton — render guard", () => {
  // Phase 3 (docs/plans/arbiter-flexibility.md): available after rounds were
  // played. Final review, finding 10: a pipeline before round 1 is converted
  // too — the server explains that the stage plan is replaced
  // (CONVERT_REPLACES_STAGE_PLAN) and the BlockedActionDialog asks to accept it.
  it("renders nothing only without any target", () => {
    const { html, tree } = mount({ currentType: "NOT_A_TYPE" }).render();
    expect(html).toBe("");
    expect(tree).toBeNull();
  });

  it("still renders with a multi-stage pipeline, before round 1 and after it", () => {
    expect(mount({ multiStage: true }).render().html).toContain('data-testid="convert-type-trigger"');
    expect(
      mount({ multiStage: true, rounds: rounds(2, 7), activeEntrants: 8 }).render().html,
    ).toContain('data-testid="convert-type-trigger"');
  });

  it("the trigger names the action, not a single target", () => {
    const { html, tree } = mount().render();
    const trigger = findOne(tree, byType(AlertDialogTrigger), "trigger");
    expect(textOf(trigger.props.children as never)).toBe("tournament.convertType");
    expect(html).toMatch(/data-testid="convert-type-trigger"[^>]*>[\s\S]*?tournament\.convertType<\/button>/);
    expect(html).not.toContain("tournament.convertTo");
  });
});

describe("ConvertTypeButton — target picker in the dialog", () => {
  it("uses the shadcn Select, labelled via a Label bound to the trigger's id", () => {
    const { tree } = mount().render();
    const label = findOne(tree, byType(Label), "label");
    const trigger = findOne(tree, byType(SelectTrigger), "select trigger");
    expect(textOf(label.props.children as never)).toBe("tournament.convertTargetLabel");
    expect(label.props.htmlFor).toBeTruthy();
    expect(label.props.htmlFor).toBe(trigger.props.id);
    expect(findAll(tree, byType(Select))).toHaveLength(1);
  });

  it("lists every allowed target with its translated type name", () => {
    const { tree } = mount({ currentType: "KNOCKOUT" }).render();
    const select = findOne(tree, byType(Select), "target select");
    // The Select's own items map (what the closed trigger shows) and its options agree.
    expect(select.props.items).toEqual(
      Object.fromEntries(allowedConversionTargets("KNOCKOUT").map((t) => [t, `tournamentType.${t}`])),
    );
    expect(offered(tree).map((o) => o.value)).toEqual(allowedConversionTargets("KNOCKOUT"));
  });

  it("passes the chosen target's label into the description, the tiebreak warning and the opt-in", () => {
    const m = mount({ currentType: "SWISS" });
    const { tree } = pick(m, "ROUND_ROBIN");
    const text = textOf(tree);
    const target = JSON.stringify({ target: "tournamentType.ROUND_ROBIN" });
    expect(text).toContain(`tournament.convertDescription${target}`);
    expect(text).toContain(`tournament.convertTiebreakWarning${target}`);
    expect(text).toContain(`tournament.convertApplyRecommendedTiebreaks${target}`);
  });

  it("the opt-in checkbox is sent with the request", async () => {
    convertTournamentType.mockResolvedValue({ ok: true, status: 200, data: {} });
    const m = mount({ currentType: "SWISS" });
    const before = m.render().tree;
    const box = findOne(before, (el) => el.type === "input" && el.props.type === "checkbox", "opt-in");
    expect(box.props.checked).toBe(false);
    (box.props.onChange as (e: unknown) => void)({ target: { checked: true } });
    const { tree } = m.render();
    expect(
      findOne(tree, (el) => el.type === "input" && el.props.type === "checkbox").props.checked,
    ).toBe(true);
    await press(tree);
    expect(convertTournamentType.mock.calls[0][1]).toMatchObject({ applyRecommendedTiebreaks: true });
  });

  it("explains the follow-up a knockout or WAM target needs", () => {
    const m = mount({ currentType: "SWISS" });
    const ko = textOf(pick(m, "KNOCKOUT").tree);
    expect(ko).toContain("tournament.convertNoteKnockout");
    expect(ko).not.toContain("tournament.convertNoteWam");
    const wam = textOf(pick(m, "WAM").tree);
    expect(wam).toContain("tournament.convertNoteWam");
    expect(wam).not.toContain("tournament.convertNoteKnockout");
    const rr = textOf(pick(m, "ROUND_ROBIN").tree);
    expect(rr).not.toContain("tournament.convertNoteKnockout");
    expect(rr).not.toContain("tournament.convertNoteWam");
  });
});

// Final review, finding 1: the "Saturday state" (type ≠ the stage's system
// after rounds were played). The overview passes the stage's system, the
// block's workaround link (`?convert=repair`) opens the dialog on the repair.
// The overview page's side of it: convert-type-button.source-text.test.ts.
describe("ConvertTypeButton — type and stage system disagree", () => {
  const mismatch = {
    currentType: "SWISS",
    pairedAs: "ROUND_ROBIN",
    rounds: rounds(2, 7),
    activeEntrants: 8,
    currentRounds: 7,
  };

  it("offers the stage family's targets and opens on the repair target", () => {
    const { tree } = mount(mismatch).render();
    expect(offered(tree).map((o) => o.value)).toEqual(conversionTargets("SWISS", "ROUND_ROBIN"));
    expect(findOne(tree, byType(Select)).props.value).toBe(repairTarget("SWISS", "ROUND_ROBIN"));
  });

  it("states the mismatch in the dialog, with both systems", () => {
    const { tree } = mount(mismatch).render();
    const note = findOne(tree, byTestId("convert-type-mismatch"), "mismatch note");
    expect(textOf(note.props.children as never)).toBe(
      `blocks.reason.STAGE_TYPE_MISMATCH${JSON.stringify({ type: "SWISS", system: "ROUND_ROBIN" })}`,
    );
    // No mismatch, no note.
    expect(findAll(mount({ ...mismatch, pairedAs: null }).render().tree, byTestId("convert-type-mismatch"))).toEqual([]);
  });

  it("openRepair opens the dialog right away; without it the dialog starts closed", () => {
    const open = (props: Partial<Props>) =>
      findOne(mount(props).render().tree, byType(AlertDialog)).props.open;
    expect(open({ ...mismatch, openRepair: true })).toBe(true);
    expect(open(mismatch)).toBe(false);
  });
});

describe("ConvertTypeButton — request wiring", () => {
  it("confirm sends the body convertRequestBody builds, then toasts and refreshes", async () => {
    convertTournamentType.mockResolvedValue({
      ok: true,
      status: 200,
      data: { conversion: { mode: "in-place" } },
    });
    const m = mount({ currentType: "ROUND_ROBIN", rounds: rounds(2, 7), activeEntrants: 8, currentRounds: 7 });
    const { tree } = pick(m, "SWISS");
    await press(tree);
    expect(convertTournamentType).toHaveBeenCalledTimes(1);
    const [id, body, acks] = convertTournamentType.mock.calls[0];
    expect(id).toBe("t1");
    expect(acks).toEqual([]);
    // Round robin → Swiss after two rounds: the planner's total and its acknowledgement.
    expect(body).toMatchObject({
      action: "convertType",
      targetType: "SWISS",
      applyRecommendedTiebreaks: false,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    expect(typeof body.totalRounds).toBe("number");
    expect(toast.success).toHaveBeenCalledWith("tournament.convert.done");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("a pending transition says so instead of 'done'", async () => {
    convertTournamentType.mockResolvedValue({
      ok: true,
      status: 200,
      data: { conversion: { transitionPending: true } },
    });
    await press(mount().render().tree);
    expect(toast.info).toHaveBeenCalledWith("tournament.convert.transitionPending");
    expect(toast.success).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("an explained 409 opens the BlockedActionDialog; accepting resends with its ack", async () => {
    const block = {
      code: "CONVERT_REPLACES_STAGE_PLAN",
      reason: "The stage plan is replaced.",
      consequence: null,
      overridable: true,
      ack: "CONVERT_REPLACES_STAGE_PLAN",
      workarounds: [],
    };
    convertTournamentType
      .mockResolvedValueOnce({ ok: false, status: 409, body: { error: "x", code: block.code, block } })
      .mockResolvedValueOnce({ ok: true, status: 200, data: { conversion: { mode: "in-place" } } });
    const m = mount({ multiStage: true });
    expect(findOne(m.render().tree, byType(BlockedActionDialog)).props.block).toBeNull();
    await press(m.render().tree);
    expect(toast.error).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();

    const dialog = findOne(m.render().tree, byType(BlockedActionDialog));
    expect(dialog.props.block).toEqual(block);
    await (dialog.props.onAccept as () => Promise<void>)();
    await vi.waitFor(() => expect(convertTournamentType).toHaveBeenCalledTimes(2));
    expect(convertTournamentType.mock.calls[1][2]).toEqual(["CONVERT_REPLACES_STAGE_PLAN"]);
    await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  });

  it("shows the API's error message via sonner, the generic one without it", async () => {
    convertTournamentType.mockResolvedValue({ ok: false, status: 400, body: { error: "Nope." } });
    await press(mount().render().tree);
    expect(toast.error).toHaveBeenLastCalledWith("Nope.");

    convertTournamentType.mockResolvedValue({ ok: false, status: 500, body: {} });
    await press(mount().render().tree);
    expect(toast.error).toHaveBeenLastCalledWith("tournament.saveFailed");
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("after rounds: states kept, deleted, the total and the consequence before confirming", () => {
    const m = mount({ currentType: "ROUND_ROBIN", rounds: rounds(2, 7), activeEntrants: 8, currentRounds: 7 });
    const { tree } = pick(m, "SWISS");
    const panel = findOne(tree, byTestId("convert-after-rounds"), "after-rounds panel");
    const text = textOf(panel);
    expect(text).toContain("tournament.convert.keptTitle");
    expect(text).toContain(`tournament.convert.kept${JSON.stringify({ count: 2, list: "1–2" })}`);
    expect(text).toContain("tournament.convert.deletedTitle");
    expect(text).toContain(`tournament.convert.deleted${JSON.stringify({ count: 5, list: "3–7" })}`);
    expect(text).toContain("tournament.convert.totalRoundsLabel");
    expect(text).not.toContain("tournament.convert.cutSizeLabel");
    expect(text).toContain("blocks.consequence.CONVERT_AFTER_ROUNDS");
    expect(findAll(tree, byTestId("convert-total-rounds"))).toHaveLength(1);
    expect(findAll(tree, byTestId("convert-blocked"))).toEqual([]);
    expect(confirmButton(tree).props.disabled).toBe(false);
  });

  it("after rounds to a knockout: asks for the cut instead of the total", () => {
    const m = mount({ currentType: "SWISS", rounds: rounds(3, 3), activeEntrants: 8, currentRounds: 3 });
    const { tree } = pick(m, "KNOCKOUT");
    const text = textOf(findOne(tree, byTestId("convert-after-rounds")));
    expect(text).toContain("tournament.convert.cutSizeLabel");
    expect(text).not.toContain("tournament.convert.totalRoundsLabel");
    expect(findAll(tree, byTestId("convert-cut-size"))).toHaveLength(1);
  });

  // Review finding 6 (WAM knockout on stages): the cross-group seeding keeps
  // group mates apart in round 1 only for an even number of groups.
  it("WAM of three groups to a knockout: a notice that two players of one group can meet in round 1", () => {
    const m = mount({
      currentType: "WAM",
      rounds: rounds(3, 3),
      activeEntrants: 12,
      currentRounds: 3,
      wamGroupSizes: [4, 4, 4],
      wamCutGroups: [4, 4, 4],
    });
    const { tree } = pick(m, "KNOCKOUT");
    const notice = findOne(tree, byTestId("convert-odd-groups"), "odd-groups notice");
    expect(textOf(notice)).toContain(`tournament.convert.oddGroupsNotice${JSON.stringify({ groups: 3 })}`);
  });

  it("WAM of two groups to a knockout: no such notice", () => {
    const m = mount({
      currentType: "WAM",
      rounds: rounds(3, 3),
      activeEntrants: 8,
      currentRounds: 3,
      wamGroupSizes: [4, 4],
      wamCutGroups: [4, 4],
    });
    const { tree } = pick(m, "KNOCKOUT");
    expect(findAll(tree, byTestId("convert-odd-groups"))).toEqual([]);
  });

  it("not possible now: the reason and the ways out, and no confirm", () => {
    const m = mount({ currentType: "KNOCKOUT", rounds: rounds(1, 1), activeEntrants: 8, currentRounds: 1 });
    const { tree } = pick(m, "SWISS");
    const blocked = findOne(tree, byTestId("convert-blocked"), "blocked panel");
    expect(textOf(blocked)).toContain("blocks.reason.CONVERT_FROM_KNOCKOUT");
    expect(findAll(blocked, byTestId("convert-workaround-copyTournament"))).toHaveLength(1);
    expect(findAll(tree, byTestId("convert-after-rounds"))).toEqual([]);
    expect(confirmButton(tree).props.disabled).toBe(true);
  });

  it("disables the buttons while the request runs and resets them even if it throws", async () => {
    let reject!: (e: Error) => void;
    convertTournamentType.mockReturnValue(new Promise((_, r) => (reject = r)));
    const m = mount();
    const running = press(m.render().tree);
    const during = m.render().tree;
    expect(confirmButton(during).props.disabled).toBe(true);
    reject(new Error("network down"));
    await expect(running).rejects.toThrow("network down");
    expect(confirmButton(m.render().tree).props.disabled).toBe(false);
  });
});
