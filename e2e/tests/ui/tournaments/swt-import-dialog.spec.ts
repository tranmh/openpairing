/**
 * The "Import SWT" dialog on /tournaments (docs/plans/swt-import.md, Phase 4):
 * an arbiter picks a SwissChess `.SWT` file, the dialog (axe-checked) states
 * the known limits, defaults the type to the one the file declares, and the
 * import lands on the new tournament.
 *
 * Fixture: the pseudonymized U10 Swiss of src/lib/parsers/swt/__tests__/
 * fixtures/real/swisschess/ (21 players, 5 rounds, all played), and the
 * scrubbed team championship `wvmm-u10.swt` of the same folder (18 teams,
 * 7 Swiss rounds; docs/plans/swt-team-and-export.md). The route's contract:
 * e2e/tests/api/import/.
 *
 * English is pinned (NEXT_LOCALE=en) so the copy is the hand-authored one.
 */
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import { test, expect } from "../../../fixtures/base";
import { openPage, pinEnglish } from "../refactor-parity/parity-helpers";

const FIXTURES = join(__dirname, "../../../../src/lib/parsers/swt/__tests__/fixtures/real/swisschess");
const FIXTURE = join(FIXTURES, "wjpt-u10.swt");
const TEAM_FIXTURE = join(FIXTURES, "wvmm-u10.swt");

test.describe("Import SWT dialog (/tournaments)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("a SwissChess Swiss file imports as a new completed tournament", async ({ driver, page }) => {
    const trigger = () => page.getByRole("button", { name: "Import SWT" });
    await openPage(page, "/tournaments", trigger);
    await trigger().click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("SwissChess .SWT");
    await expect(dialog).toContainText("individual and team tournaments");
    await expect(dialog).toContainText("not knockout files");
    await expect(dialog.getByRole("button", { name: "Import" })).toBeDisabled();

    await dialog.getByLabel("SwissChess .SWT file").setInputFiles(FIXTURE);
    await expect(dialog.getByRole("combobox", { name: "Tournament type" })).toHaveText(/As in the file/);

    await waitForAnimationsToSettle(page);
    const axe = await new AxeBuilder({ page })
      .include('[role="alertdialog"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
    expect(axe.violations).toEqual([]);

    const answer = page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/tournaments/swt-import",
    );
    await dialog.getByRole("button", { name: "Import" }).click();
    const response = await answer;
    expect(response.status()).toBe(201);
    const { id } = (await response.json()) as { id: string };

    await page.waitForURL((url) => url.pathname === `/tournaments/${id}`, { timeout: 60_000 });
    const imported = await driver.getTournament(id);
    expect(imported).toMatchObject({ type: "SWISS", status: "COMPLETED", rounds: 5 });
    expect(await driver.getPlayers(id)).toHaveLength(21);
    await driver.deleteTournament(id);
  });

  test("a SwissChess team file imports as a team Swiss with its teams", async ({ driver, page }) => {
    const trigger = () => page.getByRole("button", { name: "Import SWT" });
    await openPage(page, "/tournaments", trigger);
    await trigger().click();

    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("SwissChess .SWT file").setInputFiles(TEAM_FIXTURE);
    await expect(dialog.getByRole("combobox", { name: "Tournament type" })).toHaveText(/As in the file/);

    const answer = page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/tournaments/swt-import",
    );
    await dialog.getByRole("button", { name: "Import" }).click();
    const response = await answer;
    expect(response.status()).toBe(201);
    const { id } = (await response.json()) as { id: string };

    await page.waitForURL((url) => url.pathname === `/tournaments/${id}`, { timeout: 60_000 });
    expect(await driver.getTournament(id)).toMatchObject({ type: "SWISS_TEAM", rounds: 7 });
    expect(await driver.getTeams(id)).toHaveLength(18);
    await driver.deleteTournament(id);
  });

  test("a file that is not a .SWT is refused with the dialog's error", async ({ driver, page }) => {
    // The `driver` fixture signs the arbiter in; without it /tournaments is the public page.
    void driver;
    const trigger = () => page.getByRole("button", { name: "Import SWT" });
    await openPage(page, "/tournaments", trigger);
    await trigger().click();

    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("SwissChess .SWT file").setInputFiles({
      name: "renamed.swt",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("012 Not a SwissChess file\n"),
    });
    await dialog.getByRole("button", { name: "Import" }).click();
    await expect(dialog).toContainText("Not a readable SwissChess .SWT file");
    await expect(dialog).toBeVisible();
  });
});
