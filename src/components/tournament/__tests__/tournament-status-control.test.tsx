import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * Decision 2026-12-13 (open-issues A11, row 5): a tournament without a round
 * that is not a PENDING placeholder cannot be marked finished — the server
 * answers 400 completeNeedsPlayedRound, so the control says why instead of
 * offering the click.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TournamentStatusControl } from "../tournament-status-control";

/** The button carries the `disabled` attribute (its class list names `disabled:` variants too). */
const DISABLED = /<button[^>]*\sdisabled=""/;

const render = (props: Partial<Parameters<typeof TournamentStatusControl>[0]>) =>
  renderToStaticMarkup(
    <TournamentStatusControl tournamentId="t1" status="IN_PROGRESS" isKnockout={false} hasPlayedRound {...props} />,
  );

describe("TournamentStatusControl", () => {
  it("offers 'mark finished' once a round was played", () => {
    const html = render({});
    expect(html).toContain("tournament.markFinished");
    expect(html).not.toMatch(DISABLED);
  });

  it("without a played round: 'mark finished' disabled, the reason shown", () => {
    const html = render({ hasPlayedRound: false });
    expect(html).toMatch(DISABLED);
    expect(html).toContain("tournamentApi.completeNeedsPlayedRound");
  });

  it("reopen stays offered for a finished tournament", () => {
    const html = render({ status: "COMPLETED", hasPlayedRound: false });
    expect(html).toContain("tournament.reopenTournament");
    expect(html).not.toMatch(DISABLED);
  });
});
