import ExcelJS from "exceljs";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { alternatingResults } from "../../../data/result-generators";
import { runTournament } from "../../../helpers/tournament-runner";

/**
 * Bulk Excel export with standings AND standings-2col
 * (docs/plans/maintainability-refactoring.md, Issue 3 follow-up 1).
 *
 * Both report types share one builder and name their sheet "Standings RN".
 * ExcelJS used to throw on the duplicate, so this request answered 500. The
 * export route now suffixes the second sheet: "Standings RN (2)".
 */
test.describe("Excel bulk export — sheet names", () => {
  test("standings + standings-2col in one bulk workbook: 200, both sheets, unique names", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));
    await runTournament(driver, tournament.id, 2, alternatingResults);

    const reports = [
      "starting-rank",
      "standings:1",
      "standings:2",
      "standings-2col:1",
      "standings-2col:2",
    ].join(",");
    const res = await request.get(
      `/api/tournaments/${tournament.id}/export/excel?bulk=true&reports=${reports}`,
    );
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()["content-type"]).toContain("spreadsheetml");

    const workbook = new ExcelJS.Workbook();
    // A fresh ArrayBuffer: ExcelJS's typings reject Playwright's Buffer<ArrayBufferLike>.
    await workbook.xlsx.load(Uint8Array.from(await res.body()).buffer);
    const names = workbook.worksheets.map((sheet) => sheet.name);
    expect(names).toEqual([
      "Starting Rank",
      "Standings R1",
      "Standings R2",
      "Standings R1 (2)",
      "Standings R2 (2)",
    ]);

    // standings-2col shares the standings builder: the suffixed sheet holds
    // the same table (the header row lists the six players in both).
    const values = (name: string) =>
      workbook.getWorksheet(name)!.getSheetValues().map((row) => JSON.stringify(row));
    expect(values("Standings R2 (2)")).toEqual(values("Standings R2"));
    expect(workbook.getWorksheet("Standings R2")!.actualRowCount).toBeGreaterThan(6);
  });

  test("repeated entries are built once; more distinct entries than the tournament offers answer 400", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));
    await runTournament(driver, tournament.id, 2, alternatingResults);
    const url = (reports: string[]) =>
      `/api/tournaments/${tournament.id}/export/excel?bulk=true&reports=${reports.join(",")}`;

    const repeated = await request.get(
      url([
        ...Array.from({ length: 200 }, () => "standings:1"),
        ...Array.from({ length: 50 }, () => "player-cards"),
      ]),
    );
    expect(repeated.status(), await repeated.text()).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(await repeated.body()).buffer);
    const names = workbook.worksheets.map((sheet) => sheet.name);
    expect(names[0]).toBe("Standings R1");
    expect(names.filter((name) => name.startsWith("Standings"))).toEqual(["Standings R1"]);
    // One player card per player, no " (2)" copies.
    expect(names).toHaveLength(1 + 6);
    expect(names.some((name) => / \(\d+\)$/.test(name))).toBe(false);

    // Two rounds: 11 report types without a round + 4 round-specific types
    // x 2 rounds = 19 distinct entries at most (a round-specific entry
    // without a round is refused).
    const flood = await request.get(
      url(Array.from({ length: 20 }, (_, i) => `standings:${i + 1}`)),
    );
    expect(flood.status()).toBe(400);
    expect(await flood.text()).toContain("19");
  });

  test("a round-specific entry without a round answers 400 naming it, never a workbook without it", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));
    await runTournament(driver, tournament.id, 2, alternatingResults);
    for (const reports of ["standings", "standings,starting-rank"]) {
      const res = await request.get(
        `/api/tournaments/${tournament.id}/export/excel?bulk=true&reports=${reports}`,
      );
      expect(res.status(), reports).toBe(400);
      expect(await res.text(), reports).toMatch(/: standings$/);
    }
    // Single mode defaults the round to the latest completed one.
    const single = await request.get(`/api/tournaments/${tournament.id}/export/excel?type=standings`);
    expect(single.status()).toBe(200);
  });
});
