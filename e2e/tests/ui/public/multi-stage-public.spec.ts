/**
 * UI e2e for the PUBLIC stage surfaces (Phase 10 of
 * docs/plans/multi-stage-pipeline.md §Public/kiosk).
 *
 * One browser spec only, for the same reason the arbiter side has two: every rule
 * is already covered by the api project (`GET /standings?stageId=`, `?view=final`
 * in e2e/tests/api/tournaments/stage-transition.spec.ts) and by vitest
 * (src/components/tournament/__tests__/stage-tabs-render.test.tsx,
 * src/lib/stages/__tests__/final-ranking.test.ts). What only a browser can prove is
 * that the tab strip and the "Endstand" tab actually reach a visitor of the public
 * pages, and that a deep link into one stage renders that stage.
 *
 * Setup goes through the API driver (state arranging, not the surface under test),
 * exactly like chess960-public.spec.ts and multi-stage.spec.ts.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/public/multi-stage-public.spec.ts
 */
import { test, expect, type APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueId, uniqueSlug } from "../../../helpers/unique-id";
import { ApiDriver } from "../../../drivers/api-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";
import { allWhiteWins } from "../../../data/result-generators";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

const SWISS_ROUNDS = 2;
const PLAYER_COUNT = 4;
const K = 4;

async function arbiterDriver(request: APIRequestContext): Promise<ApiDriver> {
  const id = uniqueId();
  const email = `${id}@stage-public-test.local`;
  const driver = new ApiDriver(request, BASE_URL);
  await driver.registerUser(`User ${id}`, email, "Test123!");
  await promoteToArbiter(email);
  await driver.login(email, "Test123!");
  return driver;
}

/**
 * `ApiDriver.getPairings` GETs a PATCH-only route (405) — see the note in
 * e2e/tests/api/tournaments/stage-transition.spec.ts. Read them off the round.
 */
async function pairingsOf(
  request: APIRequestContext,
  tournamentId: string,
  roundNumber: number,
) {
  const res = await request.get(
    `${BASE_URL}/api/tournaments/${tournamentId}/rounds/${roundNumber}`,
  );
  return (await res.json()).pairings;
}

/**
 * A finished Swiss→KO pipeline: 4 players, 2 Swiss rounds, everybody advances
 * (`k === roster size` is legal — plan §Cut size semantics), 2 KO rounds. Returns
 * the public slug and the two stage ids.
 */
async function playedPipeline(
  request: APIRequestContext,
  page: { goto: (url: string) => Promise<unknown> },
): Promise<{ slug: string; swissStageId: string; koStageId: string }> {
  const driver = await arbiterDriver(request);
  const slug = uniqueSlug("stage-public");
  const tournament = await driver.createTournament(
    new TournamentBuilder().swiss().withRounds(SWISS_ROUNDS).withPublicSlug(slug).build(),
  );

  // Author the pipeline: stage 0 gets the cut, then the bracket is appended.
  const stagesRes = await request.get(
    `${BASE_URL}/api/tournaments/${tournament.id}/stages`,
  );
  const swissStageId = (await stagesRes.json()).stages[0].id as string;
  await request.patch(
    `${BASE_URL}/api/tournaments/${tournament.id}/stages/${swissStageId}`,
    {
      data: {
        name: "Vorrunde",
        transitionRule: {
          kind: "TOP_K",
          k: K,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      },
    },
  );
  const koRes = await request.post(
    `${BASE_URL}/api/tournaments/${tournament.id}/stages`,
    {
      data: {
        name: "Endrunde",
        rounds: 0,
        config: {
          pairingSystem: "KNOCKOUT",
          bracketFormat: "SINGLE_ELIMINATION",
        },
        transitionRule: null,
      },
    },
  );
  expect(koRes.status(), await koRes.text()).toBe(201);
  // SPEC FIX (not an app bug): POST /stages returns the created Stage row
  // flat (`NextResponse.json(created, { status: 201 })` in
  // src/app/api/tournaments/[id]/stages/route.ts) — no `{ stage: ... }`
  // wrapper. Mirrors how e2e/tests/api/tournaments/stages.spec.ts and
  // stage-transition.spec.ts already read `koStage.id` off the same route.
  const koStageId = (await koRes.json()).id as string;

  await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));

  // Qualifier.
  for (let i = 1; i <= SWISS_ROUNDS; i++) {
    const round = await driver.generateRound(tournament.id);
    const pairings = await pairingsOf(request, tournament.id, round.roundNumber);
    await driver.submitResults(tournament.id, round.roundNumber, allWhiteWins(pairings));
  }

  // Cut. `k === roster size`, so no tie can straddle the boundary.
  const preview = await (
    await request.get(
      `${BASE_URL}/api/tournaments/${tournament.id}/stages/${swissStageId}/qualifiers`,
    )
  ).json();
  const close = await request.post(
    `${BASE_URL}/api/tournaments/${tournament.id}/stages/${swissStageId}/close`,
    { data: { previewHash: preview.previewHash } },
  );
  expect(close.status(), await close.text()).toBe(200);

  // Bracket: 4 entrants → semi-finals + final.
  for (let i = 0; i < 2; i++) {
    const round = await driver.generateRound(tournament.id);
    const pairings = await pairingsOf(request, tournament.id, round.roundNumber);
    await driver.submitResults(tournament.id, round.roundNumber, allWhiteWins(pairings));
  }
  // A decided bracket does not flip its stage/tournament to COMPLETED the moment
  // the final's result is submitted — that only happens when the client attempts
  // to generate ANOTHER round and the handler discovers nobody is left to pair
  // (`completeDecidedBracketStage` in src/app/api/tournaments/[id]/rounds/route.ts).
  // KO is the terminal stage of this pipeline, so the trailing call reports the
  // tournament itself completed (200, not 201) — same convention as
  // stage-prelude.test.ts:946-949 and generateKoRoundsAll() in
  // e2e/tests/lifecycle/knockout-double-elim.spec.ts. Without this call the
  // Endstand tab never appears because the tournament never reaches COMPLETED.
  const completion = await request.post(
    `${BASE_URL}/api/tournaments/${tournament.id}/rounds`,
  );
  expect(completion.status(), await completion.text()).toBe(200);
  expect(await completion.json()).toEqual({ message: "Tournament completed" });

  await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
  return { slug, swissStageId, koStageId };
}

test.describe("Public stage surfaces (UI)", () => {
  test("standings page: stage tabs, Endstand tab, and deep links", async ({
    request,
    page,
  }) => {
    const { slug, swissStageId, koStageId } = await playedPipeline(request, page);

    // ── Tab strip ──
    const tabs = page.getByTestId("stage-standings-tabs");
    await expect(tabs).toBeVisible();
    const items = tabs.getByTestId("stage-tab");
    // Two stages + the Endstand, which only appears because the bracket is decided.
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText("Vorrunde");
    await expect(items.nth(1)).toContainText("Endrunde");
    await expect(tabs.locator('[data-stage-key="final"]')).toContainText("Endstand");
    // Exactly one tab is current.
    await expect(tabs.locator('[aria-current="page"]')).toHaveCount(1);

    // ── Deep link into the qualifier ──
    await page.goto(
      `${BASE_URL}/public/tournaments/${slug}?stage=${swissStageId}`,
    );
    await expect(
      page
        .getByTestId("stage-standings-tabs")
        .locator(`[data-stage-key="${swissStageId}"][aria-current="page"]`),
    ).toBeVisible();
    // A score stage keeps the normal standings table and its round selector.
    await expect(page.getByTestId("standings-table")).toBeVisible();
    await expect(page.getByTestId("round-selector")).toBeVisible();

    // ── Deep link into the bracket stage ──
    await page.goto(`${BASE_URL}/public/tournaments/${slug}?stage=${koStageId}`);
    // A bracket has no score column — the rank IS the result — so it gets its own
    // two-column table and no round chips.
    await expect(page.getByTestId("stage-bracket-standings")).toBeVisible();
    await expect(page.getByTestId("round-selector")).toHaveCount(0);

    // ── Endstand ──
    await page.goto(`${BASE_URL}/public/tournaments/${slug}?stage=final`);
    const endstand = page.getByTestId("final-ranking-table");
    await expect(endstand).toBeVisible();
    await expect(endstand.getByTestId("final-ranking-row")).toHaveCount(PLAYER_COUNT);
    // Place 1 comes from the bracket, and every row names the stage it ended in.
    await expect(endstand.getByTestId("final-ranking-row").first()).toContainText("1");
    await expect(endstand).toContainText("Endrunde");
    await expect(
      page
        .getByTestId("stage-standings-tabs")
        .locator('[data-stage-key="final"][aria-current="page"]'),
    ).toBeVisible();
  });

  test("pairings + crosstable pages carry the tabs and stage-aware labels", async ({
    request,
    page,
  }) => {
    const { slug, swissStageId, koStageId } = await playedPipeline(request, page);

    // ── Pairings ──
    await page.goto(
      `${BASE_URL}/public/tournaments/${slug}/pairings?stage=${swissStageId}`,
    );
    const pairingTabs = page.getByTestId("stage-pairings-tabs");
    await expect(pairingTabs).toBeVisible();
    // No Endstand tab here — the combined ranking is a standings view.
    await expect(pairingTabs.getByTestId("stage-tab")).toHaveCount(2);
    // "Runde N (Vorrunde)" instead of a bare global number.
    await expect(page.locator("h2")).toContainText("Vorrunde");

    // The bracket stage's rounds are labelled by bracket position.
    await page.goto(
      `${BASE_URL}/public/tournaments/${slug}/pairings?stage=${koStageId}`,
    );
    await expect(page.getByTestId("stage-pairings-tabs")).toBeVisible();
    await expect(page.locator("h2")).toContainText(/Finale|Halbfinale/);

    // ── Crosstable ──
    await page.goto(
      `${BASE_URL}/public/tournaments/${slug}/crosstable?stage=${swissStageId}`,
    );
    await expect(page.getByTestId("stage-crosstable-tabs")).toBeVisible();

    // A knockout stage has no crosstable — the bracket is the readable artefact.
    await page.goto(
      `${BASE_URL}/public/tournaments/${slug}/crosstable?stage=${koStageId}`,
    );
    await expect(page.getByTestId("stage-crosstable-tabs")).toBeVisible();
    await expect(page.locator(".bg-empty")).toBeVisible();
  });

  test("a classic single-stage tournament shows no stage tabs anywhere", async ({
    request,
    page,
  }) => {
    const driver = await arbiterDriver(request);
    const slug = uniqueSlug("classic-public");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const round = await driver.generateRound(tournament.id);
    const pairings = await pairingsOf(request, tournament.id, round.roundNumber);
    await driver.submitResults(tournament.id, round.roundNumber, allWhiteWins(pairings));

    for (const path of ["", "/pairings", "/crosstable"]) {
      await page.goto(`${BASE_URL}/public/tournaments/${slug}${path}`);
      // The zero-DOM-change guarantee, from a visitor's point of view.
      await expect(page.getByTestId("stage-standings-tabs")).toHaveCount(0);
      await expect(page.getByTestId("stage-pairings-tabs")).toHaveCount(0);
      await expect(page.getByTestId("stage-crosstable-tabs")).toHaveCount(0);
      await expect(page.getByTestId("stage-tab")).toHaveCount(0);
    }
  });
});
