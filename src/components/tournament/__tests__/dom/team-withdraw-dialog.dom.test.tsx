// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * The withdraw dialog (team leagues, Phase 2b, review finding 2): outside a
 * league a withdrawal stores no round unless the director names one (the
 * tables infer the cutoff, as before the column); a league division
 * pre-fills the team's last decided round but asks for an explicit choice;
 * a withdrawn team's round is corrected later or cleared.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { findDialog, renderDom, waitFor, within } from "@/test/dom";
import { TeamWithdrawDialog } from "../../team-withdraw-dialog";

const team = { id: "x", name: "Team X", withdrawnAfterRound: null };

function open(props: Partial<Parameters<typeof TeamWithdrawDialog>[0]> = {}) {
  const onSubmit = vi.fn(async () => true);
  const onClose = vi.fn();
  const view = renderDom(
    <TeamWithdrawDialog
      team={team}
      mode="withdraw"
      league={false}
      maxRound={7}
      latestCompletedRound={3}
      onSubmit={onSubmit}
      onClose={onClose}
      {...props}
    />,
  );
  return { ...view, onSubmit, onClose };
}

describe("TeamWithdrawDialog", () => {
  it("a team tournament: 'infer' is the default and sends { active: false } only", async () => {
    const { user, onSubmit, onClose } = open();
    const dialog = await findDialog(/team\.withdraw/);
    expect((within(dialog).getByTestId("team-withdraw-infer") as HTMLInputElement).checked).toBe(true);
    await user.click(within(dialog).getByTestId("team-withdraw-submit"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ active: false }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("a named round is sent; a round beyond the tournament's rounds cannot be sent", async () => {
    const { user, onSubmit } = open();
    const dialog = await findDialog(/team\.withdraw/);
    await user.click(within(dialog).getByTestId("team-withdraw-named"));
    const input = within(dialog).getByTestId("team-withdraw-round") as HTMLInputElement;
    expect(input.value).toBe("3");
    await user.clear(input);
    await user.type(input, "9");
    expect((within(dialog).getByTestId("team-withdraw-submit") as HTMLButtonElement).disabled).toBe(true);
    await user.clear(input);
    await user.type(input, "4");
    await user.click(within(dialog).getByTestId("team-withdraw-submit"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ active: false, withdrawnAfterRound: 4 }));
  });

  it("a league division: the team's last decided round pre-filled, but nothing chosen until the director picks", async () => {
    const { user, onSubmit } = open({ league: true, suggestedRound: 2 });
    const dialog = await findDialog(/team\.withdraw/);
    expect((within(dialog).getByTestId("team-withdraw-round") as HTMLInputElement).value).toBe("2");
    expect((within(dialog).getByTestId("team-withdraw-infer") as HTMLInputElement).checked).toBe(false);
    expect((within(dialog).getByTestId("team-withdraw-named") as HTMLInputElement).checked).toBe(false);
    expect((within(dialog).getByTestId("team-withdraw-submit") as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(dialog).getByTestId("team-withdraw-named"));
    await user.click(within(dialog).getByTestId("team-withdraw-submit"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ active: false, withdrawnAfterRound: 2 }));
  });

  it("correcting a withdrawn team: the stored round is shown; 'infer' clears it", async () => {
    const { user, onSubmit } = open({ mode: "correct", team: { ...team, withdrawnAfterRound: 5 } });
    const dialog = await findDialog(/team\.withdrawalRound\.correctTitle/);
    expect((within(dialog).getByTestId("team-withdraw-round") as HTMLInputElement).value).toBe("5");
    expect((within(dialog).getByTestId("team-withdraw-named") as HTMLInputElement).checked).toBe(true);
    await user.click(within(dialog).getByTestId("team-withdraw-infer"));
    await user.click(within(dialog).getByTestId("team-withdraw-submit"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ withdrawnAfterRound: null }));
  });
});
