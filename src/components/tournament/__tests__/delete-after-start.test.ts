import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Deleting after the start (docs/plans/arbiter-flexibility.md, Phase 4): the
 * player list no longer hides "delete" and "delete all" once rounds exist.
 * The click asks for confirmation as before; a participant with games is
 * refused by the server's explained block (DELETE_PLAYER_WITH_GAMES /
 * DELETE_ALL_PLAYERS_WITH_GAMES / DELETE_TEAM_WITH_GAMES, class ii), shown in
 * the BlockedActionDialog whose "withdraw instead" button withdraws (PATCH
 * active: false). A late entrant without games is simply deleted. Source
 * scans (the handlers live in hooks; no DOM here), as
 * player-table-read-only.test.ts.
 */
const read = (file: string) => readFileSync(resolve(process.cwd(), "src/components/tournament", file), "utf8");

function block(source: string, marker: string): string {
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`missing ${marker}`);
  const braceStart = source.indexOf("{", start + marker.length - 1);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unbalanced ${marker}`);
}

describe("players: delete stays offered after the start", () => {
  it("the row's delete button is not gated on hasRounds", () => {
    const src = read("player-table-detail-columns.tsx");
    expect(src).not.toMatch(/\{!hasRounds && \(\s*<AlertDialog>/);
    expect(src).toContain('t("deletePlayerConfirm"');
  });

  it("the bulk menu's delete-all is not gated on hasRounds", () => {
    const src = read("player-table-toolbar.tsx");
    const item = src.indexOf('t("deleteAll")');
    expect(item).toBeGreaterThan(-1);
    // The bulk-actions menu that holds it.
    const menu = src.slice(src.lastIndexOf("<DropdownMenuContent", item), src.indexOf("</DropdownMenuContent>", item));
    expect(menu).toContain('t("deactivateAll")');
    expect(menu).not.toContain("!hasRounds");
  });

  it("a refused delete opens the block instead of the inline error", () => {
    const src = read("use-player-actions.ts");
    const del = block(src, "async function handleDelete(");
    expect(del).toMatch(/blockOf\(res\.body\)/);
    expect(del).toContain("presentBlock(");
    const bulk = block(src, "async function handleBulkDelete(");
    expect(bulk).toMatch(/blockOf\(res\.body\)/);
    expect(bulk).toContain("presentBlock(");
  });

  it("withdraw instead: withdrawPlayer withdraws the refused player, withdrawAllPlayers everyone", () => {
    const src = read("use-player-actions.ts");
    const dispatcher = src.slice(src.indexOf("workaroundDispatcher({"), src.indexOf("});", src.indexOf("workaroundDispatcher({")));
    expect(dispatcher).toMatch(/withdrawPlayer:/);
    expect(dispatcher).toMatch(/withdrawAllPlayers:/);
    expect(dispatcher).toContain("handleBulkActive(false)");
    // The list's own withdraw (PATCH active: false via setPlayerActive), with its toast.
    expect(dispatcher).toContain("handleToggleActive(target)");
    expect(dispatcher).toMatch(/if \(target\?\.active\)/);
  });
});

describe("teams: delete of a paired team offers withdrawing it", () => {
  it("a refused delete opens the block; withdrawTeam opens the withdraw dialog (the round whose results stand)", () => {
    const src = read("team-table.tsx");
    const del = src.slice(src.indexOf("const deleteTeam = useCallback("), src.indexOf("// Withdraw / reinstate"));
    expect(del).toMatch(/blockOf\(res\.body\)/);
    expect(del).toContain("blocked.present(");
    const dispatcher = src.slice(src.indexOf("workaroundDispatcher({"), src.indexOf("});", src.indexOf("workaroundDispatcher({")));
    expect(dispatcher).toMatch(/withdrawTeam:/);
    expect(dispatcher).toContain('setWithdrawing({ team, mode: "withdraw"');
  });
});
