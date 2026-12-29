import { describe, it, expect } from "vitest";
import { OtherPairingControlsSection } from "../other-pairing-controls-section";
import { SelectItem } from "@/components/ui/select";
import { findAll, findOne, textOf } from "@/test/element-tree";
import type { TournamentFormValues } from "@/lib/validations/tournament";

/**
 * Decision 2026-12-13 (open-issues A11, row 7): the settings form's FIDE-mode
 * checkbox follows the server's transition rule (`checkFideModeTransition`)
 * on the form's current values — disabled with the reason instead of a save
 * that fails — and, while FIDE mode is being switched on in this form, the
 * settings the server refuses together with it (club protection, standard
 * acceleration, the Burstein algorithm) are disabled with the reason.
 *
 * The section calls no React hook of its own (next-intl is mocked globally),
 * so it is called as a function and its element tree searched.
 */

type Stored = "NONE" | "ACTIVE" | "REVOKED";

function render(
  values: Partial<TournamentFormValues>,
  opts: { stored?: Stored; hasGeneratedRounds?: boolean; stages?: { name: string; pairingSystem: string }[] } = {},
) {
  return OtherPairingControlsSection({
    values: {
      type: "SWISS",
      fideMode: opts.stored ?? "NONE",
      pairingEngine: "BBP_PAIRINGS",
      pairingAlgorithm: "DUTCH",
      accelerationType: "NONE",
      clubProtection: false,
      ...values,
    } as TournamentFormValues,
    setValue: (() => {}) as never,
    register: (() => ({})) as never,
    errors: {},
    mode: "edit",
    readOnly: false,
    tournamentType: "SWISS",
    isTeam: false,
    isWam: false,
    isKnockout: false,
    rrAuto: false,
    fideModeStatus: opts.stored ?? "NONE",
    fideModeRevokedAt: null,
    hasGeneratedRounds: opts.hasGeneratedRounds ?? false,
    stages: opts.stages,
  });
}

const input = (tree: unknown, id: string) => findOne(tree, (el) => el.type === "input" && el.props.id === id, id);
const option = (tree: unknown, value: string) =>
  findOne(tree, (el) => el.type === SelectItem && el.props.value === value, `option ${value}`);
const fideReason = (tree: unknown) =>
  findAll(tree, (el) => el.props.id === "fideMode-reason").map((el) => textOf(el));

describe("the FIDE-mode checkbox follows checkFideModeTransition", () => {
  it("a plain Dutch Swiss before round 1: enabled, no reason", () => {
    const tree = render({});
    expect(input(tree, "fideMode").props.disabled).toBe(false);
    expect(fideReason(tree)).toEqual([]);
  });

  it.each<[string, Partial<TournamentFormValues>]>([
    ["club protection on", { clubProtection: true }],
    ["standard acceleration", { accelerationType: "STANDARD" as never }],
  ])("%s: disabled, the server's requirement shown", (_name, values) => {
    const tree = render(values);
    expect(input(tree, "fideMode").props.disabled).toBe(true);
    expect(fideReason(tree)).toEqual(["tournamentApi.fideModeEnableRequirements"]);
  });

  // Review F12: the reason names what to change and where. With JaVaFo the
  // algorithm select is hidden, so the reason says to switch the engine to
  // bbpPairings first.
  it("the Burstein algorithm stored with JaVaFo as engine: disabled, the reason leads through the hidden select", () => {
    const tree = render({ pairingEngine: "JAVAFO", pairingAlgorithm: "BURSTEIN" });
    expect(input(tree, "fideMode").props.disabled).toBe(true);
    expect(fideReason(tree)).toEqual(["fideMode.needsDutchAlgorithmJavafo"]);
  });

  it("the Burstein algorithm with bbpPairings: disabled, the reason names the algorithm select", () => {
    const tree = render({ pairingEngine: "BBP_PAIRINGS", pairingAlgorithm: "BURSTEIN" });
    expect(input(tree, "fideMode").props.disabled).toBe(true);
    expect(fideReason(tree)).toEqual(["fideMode.needsDutchAlgorithm"]);
  });

  it("after round 1: disabled, locked after round 1", () => {
    const tree = render({}, { hasGeneratedRounds: true });
    expect(input(tree, "fideMode").props.disabled).toBe(true);
    expect(fideReason(tree)).toEqual(["fideMode.lockedAfterRound1"]);
  });

  it("ACTIVE: cannot be switched off — disabled with the reason", () => {
    const tree = render({}, { stored: "ACTIVE" });
    expect(input(tree, "fideMode").props.disabled).toBe(true);
    expect(fideReason(tree)).toEqual(["tournamentApi.fideModeCannotDisable"]);
  });

  it("REVOKED: permanent — disabled with the reason", () => {
    const tree = render({}, { stored: "REVOKED" });
    expect(input(tree, "fideMode").props.disabled).toBe(true);
    expect(fideReason(tree)).toEqual(["tournamentApi.fideModeRevokedPermanent"]);
  });

  // Final review, finding 4(a): a pipeline with a non-Swiss stage.
  it("a stage that pairs another system: disabled, the reason names the stage", () => {
    const tree = render({}, { stages: [{ name: "Vorrunde", pairingSystem: "SWISS" }, { name: "Finale", pairingSystem: "KNOCKOUT" }] });
    expect(input(tree, "fideMode").props.disabled).toBe(true);
    expect(fideReason(tree)).toEqual(["tournamentApi.fideModeNonSwissStage"]);
  });

  it("ticked in this form (not saved yet): can be unticked", () => {
    const tree = render({ fideMode: "ACTIVE" });
    expect(input(tree, "fideMode").props.disabled).toBe(false);
  });
});

describe("the settings FIDE mode excludes", () => {
  it("while FIDE mode is being switched on: club protection, standard acceleration and Burstein disabled with the reason", () => {
    const tree = render({ fideMode: "ACTIVE" });
    expect(input(tree, "clubProtection").props.disabled).toBe(true);
    expect(option(tree, "STANDARD").props.disabled).toBe(true);
    expect(option(tree, "BURSTEIN").props.disabled).toBe(true);
    expect(option(tree, "BAKU").props.disabled).toBeFalsy();
    expect(textOf(tree)).toContain("fideMode.excludedWhileEnabling");
  });

  it("FIDE mode not ticked: all offered", () => {
    const tree = render({});
    expect(input(tree, "clubProtection").props.disabled).toBeFalsy();
    expect(option(tree, "STANDARD").props.disabled).toBeFalsy();
    expect(option(tree, "BURSTEIN").props.disabled).toBeFalsy();
  });

  it("FIDE mode already ACTIVE (saved): still offered — the save answers FIDE_MODE_LOCKED and the form offers the break-glass", () => {
    const tree = render({}, { stored: "ACTIVE" });
    expect(input(tree, "clubProtection").props.disabled).toBeFalsy();
    expect(option(tree, "STANDARD").props.disabled).toBeFalsy();
  });
});
