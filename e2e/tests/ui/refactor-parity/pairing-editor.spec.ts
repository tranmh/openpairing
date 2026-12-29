/**
 * Refactor parity — the manual pairing editor of PairingsView (SWISS).
 *
 * Covers: click-to-swap + save, remove to a bye + re-assign through the bye
 * picker, discard, "pair the rest" with unsaved edits (save-then-regenerate
 * chain), the rematch confirmation (cancel / save anyway), the FIDE-mode
 * break-glass (cancel / confirm) and drag-and-drop reorder.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver, PairingData } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  captureRequest,
  completeRound,
  getRoundPairings,
  nameOf,
  openPage,
  pinEnglish,
  recordMutations,
  rowNames,
  sortedPlayers,
} from "./parity-helpers";

async function seedPairedSwiss(driver: TournamentDriver, players = 6, extra: Record<string, unknown> = {}) {
  const t = await driver.createTournament({ ...new TournamentBuilder().swiss().withRounds(5).build(), ...extra });
  await driver.addPlayersBulk(t.id, sortedPlayers(players));
  await driver.generateRound(t.id);
  const pairings = await getRoundPairings(driver, t.id, 1);
  return { t, pairings };
}

const name = (p: PairingData, side: "white" | "black") =>
  (side === "white" ? p.whitePlayer?.name : p.blackPlayer?.name) ?? "";

/** Rows of the edit-mode table (the DnD board list). */
function editorRows(page: Page) {
  return page.locator("table.bg-table:not(.bg-table-pairings) tbody tr");
}

async function openPairings(page: Page, tournamentId: string) {
  await openPage(page, `/tournaments/${tournamentId}/pairings`, () =>
    page.getByRole("button", { name: "Edit Pairings", exact: true }),
  );
}

async function enterEditor(page: Page) {
  await page.getByRole("button", { name: "Edit Pairings", exact: true }).click();
  await expect(page.getByText(/Click a player to select, then click another to swap/)).toBeVisible();
}

/** Clicks two player names in the editor (select, then swap). */
async function clickSwap(page: Page, first: string, second: string) {
  await editorRows(page).getByText(first, { exact: true }).click();
  await expect(page.getByText(`Selected: ${first}`, { exact: false })).toBeVisible();
  await editorRows(page).getByText(second, { exact: true }).click();
  await expect(page.getByText(/^Selected:/)).toHaveCount(0);
}

function swappedBody(p1: PairingData, p2: PairingData) {
  return {
    updates: [
      { pairingId: p1.id, whitePlayerId: p1.whitePlayerId, blackPlayerId: p2.blackPlayerId, boardNumber: 1 },
      { pairingId: p2.id, whitePlayerId: p2.whitePlayerId, blackPlayerId: p1.blackPlayerId, boardNumber: 2 },
    ],
    deletions: [],
    additions: [],
  };
}

test.describe("Refactor parity — manual pairing editor (SWISS)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("click-to-swap two players and save sends the diff and closes the editor", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    const [p1, p2] = pairings;
    await openPairings(page, t.id);
    await enterEditor(page);

    await clickSwap(page, name(p1, "black"), name(p2, "black"));

    const req = await captureRequest(page, "PATCH", /\/rounds\/1\/pairings$/, () =>
      page.getByRole("button", { name: "Save Changes", exact: true }).click(),
    );
    expect(req.path).toBe(`/api/tournaments/${t.id}/rounds/1/pairings`);
    expect(req.body).toEqual(swappedBody(p1, p2));

    // Editor closed, read-mode table shows the new pairing.
    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save Changes", exact: true })).toHaveCount(0);
    expect((await rowNames(page, 0)).map(nameOf)).toEqual([name(p1, "white"), name(p2, "black")]);
    expect((await rowNames(page, 1)).map(nameOf)).toEqual([name(p2, "white"), name(p1, "black")]);
  });

  test("remove to a bye and re-assign through the bye picker", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    const [p1, p2] = pairings;
    await openPairings(page, t.id);
    await enterEditor(page);

    // Remove the black player of boards 1 and 2 (second remove button per row).
    await editorRows(page).nth(0).getByRole("button", { name: "Remove from pairings" }).nth(1).click();
    await editorRows(page).nth(1).getByRole("button", { name: "Remove from pairings" }).nth(1).click();
    await expect(editorRows(page).getByText("Click to assign", { exact: true })).toHaveCount(2);
    await expect(editorRows(page).getByText(name(p1, "black"), { exact: true })).toHaveCount(0);

    // Board 1 gets board 2's former black, board 2 gets board 1's.
    await editorRows(page).nth(0).getByText("Click to assign", { exact: true }).click();
    const picker1 = editorRows(page).nth(0).getByRole("button", { name: new RegExp(name(p2, "black")) });
    await expect(picker1).toBeVisible();
    await expect(editorRows(page).nth(0).getByRole("button", { name: new RegExp(name(p1, "black")) })).toBeVisible();
    await picker1.click();
    await editorRows(page).nth(1).getByText("Click to assign", { exact: true }).click();
    await editorRows(page).nth(1).getByRole("button", { name: new RegExp(name(p1, "black")) }).click();
    await expect(editorRows(page).getByText("Click to assign", { exact: true })).toHaveCount(0);

    const req = await captureRequest(page, "PATCH", /\/rounds\/1\/pairings$/, () =>
      page.getByRole("button", { name: "Save Changes", exact: true }).click(),
    );
    expect(req.body).toEqual(swappedBody(p1, p2));
    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();
    expect((await rowNames(page, 0)).map(nameOf)).toEqual([name(p1, "white"), name(p2, "black")]);
  });

  test("discard restores the original pairing and sends nothing", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    const [p1, p2] = pairings;
    const mutations = recordMutations(page);
    await openPairings(page, t.id);
    await enterEditor(page);

    await clickSwap(page, name(p1, "black"), name(p2, "black"));
    await page.getByRole("button", { name: "Discard", exact: true }).click();

    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();
    expect((await rowNames(page, 0)).map(nameOf)).toEqual([name(p1, "white"), name(p1, "black")]);
    expect((await rowNames(page, 1)).map(nameOf)).toEqual([name(p2, "white"), name(p2, "black")]);

    // Re-entering starts from the stored round, not the discarded edit.
    await enterEditor(page);
    await expect(editorRows(page).nth(0)).toContainText(name(p1, "black"));
    expect(mutations).toEqual([]);
  });

  test("pair the rest with unsaved edits saves first, then regenerates keeping the paired boards", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    const [p1, p2, p3] = pairings;
    const mutations = recordMutations(page);
    await openPairings(page, t.id);
    await enterEditor(page);

    await editorRows(page).nth(0).getByRole("button", { name: "Remove from pairings" }).nth(1).click();
    await editorRows(page).nth(1).getByRole("button", { name: "Remove from pairings" }).nth(1).click();

    const regenerate = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/rounds\/1\/regenerate$/.test(new URL(r.url()).pathname),
    );
    await page.getByRole("button", { name: /^Pair remaining automatically/ }).click();
    expect((await regenerate).status()).toBe(200);

    await expect(page.getByText("The remaining players were paired automatically.")).toBeVisible();
    // Still in the editor, every board is a full game again, board 3 untouched.
    await expect(page.getByRole("button", { name: "Save Changes", exact: true })).toBeVisible();
    await expect(editorRows(page).getByText("Click to assign", { exact: true })).toHaveCount(0);
    await expect(editorRows(page)).toHaveCount(3);
    await expect(editorRows(page).getByText(name(p3, "white"), { exact: true })).toHaveCount(1);
    await expect(editorRows(page).getByText(name(p1, "black"), { exact: true })).toHaveCount(1);
    await expect(editorRows(page).getByText(name(p2, "black"), { exact: true })).toHaveCount(1);

    expect(mutations).toEqual([
      {
        method: "PATCH",
        path: `/api/tournaments/${t.id}/rounds/1/pairings`,
        search: "",
        body: {
          updates: [
            { pairingId: p1.id, whitePlayerId: p1.whitePlayerId, blackPlayerId: null, boardNumber: 1 },
            { pairingId: p2.id, whitePlayerId: p2.whitePlayerId, blackPlayerId: null, boardNumber: 2 },
          ],
          deletions: [],
          additions: [],
        },
      },
      {
        method: "POST",
        path: `/api/tournaments/${t.id}/rounds/1/regenerate`,
        search: "",
        body: { keepPaired: true },
      },
    ]);
  });

  test("rematch confirmation: cancel keeps editing, save anyway sends the diff", async ({ driver, page }) => {
    const { t, pairings: r1 } = await seedPairedSwiss(driver);
    await completeRound(driver, t.id, 1);
    await driver.generateRound(t.id);
    const r2 = await getRoundPairings(driver, t.id, 2);

    // Make round 2 repeat round 1's board 1: seat its black opposite its white.
    const a = r1[0].whitePlayerId;
    const b = r1[0].blackPlayerId!;
    const aBoard = r2.find((p) => p.whitePlayerId === a || p.blackPlayerId === a)!;
    const aOpponentId = aBoard.whitePlayerId === a ? aBoard.blackPlayerId! : aBoard.whitePlayerId;
    const nameById = new Map(r2.flatMap((p) => [
      [p.whitePlayerId, name(p, "white")],
      [p.blackPlayerId ?? "", name(p, "black")],
    ]));

    const mutations = recordMutations(page);
    await openPage(page, `/tournaments/${t.id}/pairings`, () =>
      page.getByRole("button", { name: "Edit Pairings", exact: true }),
    );
    await expect(page.getByText("Paired", { exact: true })).toBeVisible();
    await enterEditor(page);
    await clickSwap(page, nameById.get(aOpponentId)!, nameById.get(b)!);
    await expect(page.getByText(/already played in R1/)).toBeVisible();

    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    await expect(page.getByText("Repeat pairings?")).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText("Repeat pairings?")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save Changes", exact: true })).toBeVisible();
    expect(mutations).toEqual([]);

    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    const req = await captureRequest(page, "PATCH", /\/rounds\/2\/pairings$/, () =>
      page.getByRole("button", { name: "Save anyway", exact: true }).click(),
    );
    const body = req.body as { updates: { whitePlayerId: string; blackPlayerId: string | null }[] };
    expect(body.updates.length).toBeGreaterThan(0);
    expect(
      body.updates.some(
        (u) => (u.whitePlayerId === a && u.blackPlayerId === b) || (u.whitePlayerId === b && u.blackPlayerId === a),
      ),
    ).toBe(true);
    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();
  });

  test("FIDE mode: the save is refused, cancel keeps editing, confirm re-sends with breakGlass", async ({ driver, page }) => {
    // FIDE mode can only be switched on before round 1.
    const { t, pairings } = await seedPairedSwiss(driver, 6, { fideMode: "ACTIVE" });
    const [p1, p2] = pairings;
    expect((await driver.getTournament(t.id)).fideMode).toBe("ACTIVE");

    const mutations = recordMutations(page);
    await openPairings(page, t.id);
    await enterEditor(page);
    await clickSwap(page, name(p1, "black"), name(p2, "black"));

    const refused = page.waitForResponse((r) => /\/rounds\/1\/pairings$/.test(new URL(r.url()).pathname));
    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    expect((await refused).status()).toBe(409);
    await expect(page.getByText("Permanently revoke FIDE mode?")).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText("Permanently revoke FIDE mode?")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save Changes", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Save Changes", exact: true }).click();
    await expect(page.getByText("Permanently revoke FIDE mode?")).toBeVisible();
    const req = await captureRequest(page, "PATCH", /\/rounds\/1\/pairings$/, () =>
      page.getByRole("button", { name: "Revoke FIDE mode and proceed", exact: true }).click(),
    );
    expect(req.body).toEqual({ ...swappedBody(p1, p2), breakGlass: true });
    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();
    expect((await rowNames(page, 0)).map(nameOf)).toEqual([name(p1, "white"), name(p2, "black")]);

    expect(mutations.map((m) => [m.method, m.path, m.body])).toEqual([
      ["PATCH", `/api/tournaments/${t.id}/rounds/1/pairings`, swappedBody(p1, p2)],
      ["PATCH", `/api/tournaments/${t.id}/rounds/1/pairings`, swappedBody(p1, p2)],
      ["PATCH", `/api/tournaments/${t.id}/rounds/1/pairings`, { ...swappedBody(p1, p2), breakGlass: true }],
    ]);
    expect((await driver.getTournament(t.id)).fideMode).toBe("REVOKED");
  });

  test("drag-and-drop moves board 3 to the top and saves the new board order", async ({ driver, page }) => {
    const { t, pairings } = await seedPairedSwiss(driver);
    const [p1, p2, p3] = pairings;
    await openPairings(page, t.id);
    await enterEditor(page);

    const grip = editorRows(page).nth(2).locator("td").first();
    const target = editorRows(page).nth(0);
    // page.mouse works in viewport coordinates: with the readiness panel above
    // the round selector, board 3 sits below the 720px fold. Bring it into view
    // before measuring (board 1 is a few rows above and stays visible).
    await grip.scrollIntoViewIfNeeded();
    const from = (await grip.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(
        from.x + from.width / 2,
        from.y + from.height / 2 + ((to.y + 2 - (from.y + from.height / 2)) * i) / 15,
      );
    }
    await page.mouse.up();
    await expect(editorRows(page).nth(0)).toContainText(name(p3, "white"));
    // dnd-kit swallows the click that immediately follows a drag (a capture
    // listener it removes on the next task); under load a machine-speed click
    // on Save lands inside that window. A human never clicks that fast.
    await page.waitForTimeout(500);

    const req = await captureRequest(page, "PATCH", /\/rounds\/1\/pairings$/, () =>
      page.getByRole("button", { name: "Save Changes", exact: true }).click(),
    );
    expect(req.body).toEqual({
      updates: [
        { pairingId: p3.id, whitePlayerId: p3.whitePlayerId, blackPlayerId: p3.blackPlayerId, boardNumber: 1 },
        { pairingId: p1.id, whitePlayerId: p1.whitePlayerId, blackPlayerId: p1.blackPlayerId, boardNumber: 2 },
        { pairingId: p2.id, whitePlayerId: p2.whitePlayerId, blackPlayerId: p2.blackPlayerId, boardNumber: 3 },
      ],
      deletions: [],
      additions: [],
    });
    await expect(page.getByRole("button", { name: "Edit Pairings", exact: true })).toBeVisible();
    expect(nameOf((await rowNames(page, 0))[0])).toBe(name(p3, "white"));
  });
});
