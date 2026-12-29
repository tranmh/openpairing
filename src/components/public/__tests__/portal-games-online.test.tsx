import { describe, expect, it, vi } from "vitest";

/**
 * Online play (docs/plans/online-play.md): the game itself produces the
 * result, so the portal offers neither the submission buttons nor the
 * BOTH_CONFIRM confirmation (the routes answer 409 ONLINE_PLAY_RESULTS); a
 * note says the result is entered automatically.
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/client/api-fetch", () => ({ apiFetch: vi.fn() }));
vi.mock("@/components/public/portal-result-dispute", () => ({ PortalResultDispute: () => null }));

import { mountComponent } from "@/test/component-harness";
import { PortalGames } from "../portal-games";

const PAIRING = {
  id: "g1",
  boardNumber: 1,
  result: "NOT_PLAYED",
  whitePlayer: { id: "p1", name: "Anna" },
  blackPlayer: { id: "p2", name: "Bert" },
  resultSubmissions: [
    // The opponent's pending claim (BOTH_CONFIRM): a confirm box without online play.
    { id: "s1", claimedResult: "BLACK_WIN", status: "PENDING", submittedForPlayerId: "p2" },
  ],
};

function render(onlinePlay: boolean) {
  return mountComponent(PortalGames, {
    slugOrId: "open",
    pairings: [PAIRING],
    playerIds: ["p1"],
    resultEntryMode: "BOTH_CONFIRM",
    onlinePlay,
    roundStatus: "IN_PROGRESS",
    onUpdate: () => {},
  }).render().html;
}

describe("PortalGames — online play", () => {
  it("without online play: the submit buttons and the confirmation are offered", () => {
    const html = render(false);
    expect(html).toContain("portalGames.iWon");
    expect(html).toContain("portalGames.opponentClaims");
    expect(html).not.toContain('data-testid="portal-online-result-note"');
  });

  it("with online play: no submit buttons, no confirmation, the note instead", () => {
    const html = render(true);
    expect(html).not.toContain("portalGames.iWon");
    expect(html).not.toContain("portalGames.draw");
    expect(html).not.toContain("portalGames.opponentClaims");
    expect(html).toContain('data-testid="portal-online-result-note"');
    expect(html).toContain("portalGames.onlineResultNote");
  });
});
