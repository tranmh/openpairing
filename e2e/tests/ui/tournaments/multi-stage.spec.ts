/**
 * UI e2e for the multi-stage pipeline (Phase 9 of
 * docs/plans/multi-stage-pipeline.md).
 *
 * Two specs only — browser specs are expensive, and every rule the pipeline
 * enforces is already covered by the api project
 * (e2e/tests/api/tournaments/stage-*.spec.ts) plus the vitest suites
 * (src/components/tournament/__tests__/stage-transition-*.test.ts):
 *
 * 1. **Happy path**: create a Swiss→KO pipeline through the wizard's preset
 *    path, play the qualifier, close the stage from the transition dialog and
 *    watch the bracket open with the stepper advanced.
 * 2. **Wizard validation**: a non-power-of-two knockout entry is refused INLINE
 *    on the builder step (the server's own sentence), and "Weiter" is blocked.
 *
 * Setup that is not under test (players, qualifier results) goes through
 * `driver`, exactly like every other ui spec (see pairings-sort-warning.spec.ts):
 * the ui driver talks to the same REST API the UI does, so it is the sanctioned
 * ui-project helper for arranging state, and the clicking is reserved for the
 * surface being tested.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/tournaments/multi-stage.spec.ts
 */
import type { Page } from "@playwright/test";
import { MULTI_STAGE_WIZARD_ENABLED } from "../../../../src/components/tournament/multi-stage-flag";
import { test, expect } from "../../../fixtures/base";
import { PlayerBuilder } from "../../../data/player-builder";
import { allDraws, allWhiteWins } from "../../../data/result-generators";

const CREATE_TIMEOUT = 60_000;

/** Eight players, descending rating, so the field is already sorted by rating. */
function sortedPlayers(count: number) {
  return Array.from({ length: count }, (_, i) =>
    PlayerBuilder.create(i + 1)
      .withName(`Player ${String(i + 1).padStart(2, "0")}`)
      .withRating(2200 - i * 50)
      .build(),
  );
}

/** Type step → "Mehrstufig" card → basics filled → builder step. */
async function openBuilder(page: Page, name: string) {
  await page.goto("/tournaments/new");
  await page.getByRole("button", { name: /Mehrstufig/ }).click();
  await page.getByRole("button", { name: "Weiter" }).click();

  // Basics
  await page.locator("#name").fill(name);
  await page.locator("#dateFrom").fill("2026-08-01");
  await page.locator("#dateTo").fill("2026-08-02");
  await page.getByRole("button", { name: "Weiter" }).click();

  // Builder step (the multi-stage replacement for the format step)
  await expect(page.getByText("Vorlagen")).toBeVisible();
}

test.describe("Multi-stage pipeline (UI)", () => {
  // The wizard no longer offers the builder (docs/plans/follow-up-stages-and-wam-groups.md).
  test.skip(!MULTI_STAGE_WIZARD_ENABLED, "MULTI_STAGE_WIZARD_ENABLED is off");
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("Swiss→KO: wizard preset → play qualifier → close stage → bracket opens", async ({
    driver,
    page,
  }) => {
    const name = `Mehrstufig ${Date.now()}`;
    await openBuilder(page, name);

    // ── Preset path: "Vorrunde + Endrunde" fills two cards ──
    await page.getByRole("button", { name: /Vorrunde \+ Endrunde/ }).click();

    // Pin the pipeline: 2 Swiss rounds, top 4 into the bracket. The preset's own
    // numbers depend on an expected-participants hint we deliberately don't give,
    // so the spec sets them explicitly and stays deterministic.
    // `exact`: a substring match also hits the suggestion panel's "Verfügbare
    // Runden" input, which renders above the cards, so `.first()` filled the
    // round budget and left the qualifier at the preset's own round count.
    await page.getByLabel("Runden", { exact: true }).first().fill("2");
    await page.getByLabel("Aufsteiger").fill("4");
    // No validation messages for a 4-slot bracket.
    await expect(page.getByText(/mindestens 2 Qualifikanten/)).toHaveCount(0);

    await page.getByRole("button", { name: "Weiter" }).click(); // → scoring
    await page.getByRole("button", { name: "Weiter" }).click(); // → review

    // The review step lists the pipeline as one sentence.
    await expect(page.getByText(/Vorrunde.*→.*/)).toBeVisible();

    // The preset's stage names as the wizard writes them: stage 0 is PATCHed onto
    // the implicit stage, stage 1 POSTed. German stays exactly today's names.
    const stageWrites: string[] = [];
    page.on("request", (req) => {
      if (req.method() !== "PATCH" && req.method() !== "POST") return;
      if (!/^\/api\/tournaments\/[^/]+\/stages(\/[^/]+)?$/.test(new URL(req.url()).pathname)) return;
      stageWrites.push(`${req.method()} ${(req.postDataJSON() as { name?: string } | null)?.name}`);
    });

    await page.getByRole("button", { name: "Turnier erstellen" }).click();
    // `/tournaments/new` itself matches `/tournaments/<segment>`, so exclude it:
    // otherwise the wait resolves before the redirect and the id reads "new".
    await page.waitForURL(
      (u) => /^\/tournaments\/[^/]+$/.test(u.pathname) && u.pathname !== "/tournaments/new",
      { timeout: CREATE_TIMEOUT },
    );
    await expect.poll(() => stageWrites).toEqual(["PATCH Vorrunde", "POST K.o.-Runde"]);
    const tournamentId = page.url().split("/tournaments/")[1].split(/[?#]/)[0];

    // ── Arrange the qualifier through the API driver ──
    // The results must make the cut after 4th DECISIVE, or the transition
    // dialog (correctly) asks for a manual pick. White wins in both rounds left
    // 2 / 4 / 2 players on 2 / 1 / 0 points, with the four on 1 point also
    // level on Buchholz and Sonneborn-Berger. Round 1 decisive, round 2 all
    // drawn gives every round-1 winner 1.5 and every round-1 loser 0.5 —
    // whoever round 2 pairs with whom — so exactly four players clear the line.
    await driver.addPlayersBulk(tournamentId, sortedPlayers(8));
    const qualifierResults = [allWhiteWins, allDraws];
    for (const [index, results] of qualifierResults.entries()) {
      const roundNumber = index + 1;
      await driver.generateRound(tournamentId);
      const pairings = await driver.getPairings(tournamentId, roundNumber);
      await driver.submitResults(tournamentId, roundNumber, results(pairings));
    }

    // ── The manage surface now offers "close the stage", not "next round" ──
    await page.goto(`/tournaments/${tournamentId}/pairings`);

    const stepper = page.getByTestId("stage-stepper");
    await expect(stepper).toBeVisible();
    await expect(page.getByTestId("stage-stepper-item")).toHaveCount(2);
    // Stage 0 is the one being played.
    await expect(
      stepper.locator('[data-stage-index="0"][aria-current="step"]'),
    ).toBeVisible();

    const cta = page.getByTestId("stage-close-cta");
    await expect(cta).toBeVisible();
    // The generation control is REPLACED, not merely disabled.
    await expect(page.getByRole("button", { name: "Nächste Runde" })).toHaveCount(0);

    // ── Transition dialog ──
    await cta.click();
    await expect(page.getByTestId("transition-cut-table")).toBeVisible({ timeout: 30_000 });
    // 8 entrants, cut after the 4th, exactly one cut line.
    await expect(page.getByTestId("transition-cut-row")).toHaveCount(8);
    await expect(page.getByTestId("transition-cut-line")).toHaveCount(1);
    await expect(
      page.locator('[data-testid="transition-cut-row"][data-qualified="true"]'),
    ).toHaveCount(4);
    // The bracket the arbiter is about to confirm: 4 slots → two first-round pairs.
    await expect(page.getByTestId("transition-bracket-pair")).toHaveCount(2);

    await page.getByTestId("stage-close-confirm").click();

    // ── Bracket stage is next; the CTA is gone and generation is back ──
    await expect(page.getByTestId("stage-close-cta")).toHaveCount(0, { timeout: 30_000 });
    await expect(
      stepper.locator('[data-stage-index="0"][data-stage-status="COMPLETED"]'),
    ).toBeVisible();

    // The bracket stage renders the knockout view (stage-aware views), whose
    // generation control reads "Erste Runde erzeugen" until its first round
    // exists — not the Swiss round selector's "+ Nächste Runde".
    const firstBracketRound = page.getByRole("button", { name: "Erste Runde erzeugen" });
    await expect(firstBracketRound).toBeVisible();
    await firstBracketRound.click();

    // Round 3 is the bracket's first round — with a 4-slot bracket, the semi-
    // final — and the stepper has advanced onto the bracket stage.
    await expect(page.getByRole("button", { name: "Halbfinale", exact: true })).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      stepper.locator('[data-stage-index="1"][aria-current="step"]'),
    ).toBeVisible();
  });

  // SPEC FIX (not an app bug): `/tournaments/new` is auth-protected
  // (`authProtectedPaths` in src/proxy.ts includes "/tournaments"), so an
  // unauthenticated `page` redirects straight to `/login` and the
  // "Mehrstufig" button never appears — this test previously destructured
  // only `{ page }`, never triggering the `driver` fixture's login. Every
  // other test in this describe block (and the wider ui project) depends on
  // `driver` or `arbiter` for exactly this reason.
  test("wizard blocks a non-power-of-two knockout entry inline", async ({ page, driver: _driver }) => {
    await openBuilder(page, `Mehrstufig invalid ${Date.now()}`);
    await page.getByRole("button", { name: /Vorrunde \+ Endrunde/ }).click();

    // Top 1 into a knockout: `stagesApi.kTooSmall`, rendered as the server's
    // own sentence on the offending card (validatePipeline runs client-side —
    // the arbiter reads exactly what the API would answer). A cut of 6 is
    // valid since the bracket pairs byes (review finding 7, WAM knockout).
    await page.getByLabel("Aufsteiger").fill("1");
    await expect(page.getByText(/mindestens 2 Qualifikanten/)).toBeVisible();

    // "Weiter" refuses while an issue is shown — a sonner toast, never alert().
    await page.getByRole("button", { name: "Weiter" }).click();
    await expect(page.getByText(/Stufen-Pipeline ist noch nicht gültig/)).toBeVisible();
    // Still on the builder step.
    await expect(page.getByText("Vorlagen")).toBeVisible();

    // Top 8 clears it and the step advances.
    await page.getByLabel("Aufsteiger").fill("8");
    await expect(page.getByText(/mindestens 2 Qualifikanten/)).toHaveCount(0);
    await page.getByRole("button", { name: "Weiter" }).click();
    await expect(page.getByText("Vorlagen")).toHaveCount(0);
  });
});
