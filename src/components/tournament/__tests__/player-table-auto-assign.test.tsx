import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

/**
 * Decision 2026-12-13 (open-issues A11, row 8): the Scheveningen "auto-assign
 * groups" button is disabled with the reason once a round that is not a
 * PENDING placeholder exists (the players page's `hasRounds` counts exactly
 * those) — the server refuses it then (409 SCHEVENINGEN_GROUPS_SCHEDULE_BOUND).
 * Before pairing it is offered as before.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/tournaments/t1/players",
  useSearchParams: () => new URLSearchParams(),
}));

import { PlayerTable } from "../player-table";
import { TOURNAMENT_TYPES, isSystem } from "@/lib/tournament-types";

function render(hasRounds: boolean, tournamentType: string = "ROUND_ROBIN"): string {
  return renderToStaticMarkup(
    <PlayerTable tournamentId="t1" tournamentType={tournamentType} rrMode="scheveningen" hasRounds={hasRounds} initialPlayers={[]} ageGroups={[]} />,
  );
}

/** The auto-assign button's opening tag and its text. */
function autoAssignButton(html: string): { tag: string; html: string } {
  const m = html.match(/<button[^>]*>player\.autoAssignGroups<\/button>/);
  if (!m) throw new Error("auto-assign button not rendered");
  return { tag: m[0].slice(0, m[0].indexOf(">") + 1), html: m[0] };
}

describe("the Scheveningen auto-assign button", () => {
  it("before pairing: enabled", () => {
    const html = render(false);
    expect(autoAssignButton(html).tag).not.toMatch(/\sdisabled=""/);
    expect(html).not.toContain("tournamentApi.autoAssignGroupsScheduleBound");
  });

  it("once a round is paired: disabled, with the reason", () => {
    const html = render(true);
    const button = autoAssignButton(html);
    expect(button.tag).toMatch(/\sdisabled=""/);
    expect(button.tag).toContain('title="tournamentApi.autoAssignGroupsScheduleBound"');
  });
});

/**
 * Review item (i): the button follows the server's predicate
 * (`canAutoAssignGroups`: an individual round robin in the Scheveningen
 * mode). A stale rrMode "scheveningen" on another type offers nothing the
 * server would accept.
 */
describe("the auto-assign button is offered where the server accepts it", () => {
  it.each(TOURNAMENT_TYPES.filter((type) => !isSystem(type, "ROUND_ROBIN")))(
    "%s with a stale rrMode scheveningen: no button",
    (type) => {
      expect(render(false, type)).not.toContain("player.autoAssignGroups<");
    },
  );
});
