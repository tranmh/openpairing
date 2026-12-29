import { test, expect, type APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueId, uniqueSlug } from "../../../helpers/unique-id";
import { ApiDriver } from "../../../drivers/api-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";
import { createEvent } from "../../../helpers/events";
import AxeBuilder from "@axe-core/playwright";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

// Local helper: register via API + promote to arbiter + login via API. Returns
// an ApiDriver bound to a request context that carries the arbiter's session
// cookies. We bypass the standard `driver` fixture because, in UI mode, it
// drives registration via the browser and a recent role-separation change
// redirects fresh PLAYERs to /me — which trips the driver's redirect waiter.
// Public kiosk pages need no browser auth at all, so we only need the API
// driver for setup work.
async function arbiterDriver(request: APIRequestContext): Promise<ApiDriver> {
  const id = uniqueId();
  const email = `${id}@kiosk-test.local`;
  const driver = new ApiDriver(request, BASE_URL);
  await driver.registerUser(`User ${id}`, email, "Test123!");
  await promoteToArbiter(email);
  await driver.login(email, "Test123!");
  return driver;
}

test.describe("Kiosk UI", () => {
  test("renders pairings view without the public nav chrome", async ({
    request,
    page,
  }) => {
    const driver = await arbiterDriver(request);
    const slug = uniqueSlug("kiosk-ui-1");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    await page.goto(
      `${BASE_URL}/public/kiosk/${slug}?views=pairings,standings&rotate=0&interval=5`,
    );

    // The public tournament chrome tab row (PublicTournamentChrome,
    // data-testid="public-nav") must not appear under /public/kiosk/.
    await expect(page.getByTestId("public-nav")).toHaveCount(0);

    // Pairings table renders (default first view).
    await expect(page.getByTestId("kiosk-pairings")).toBeVisible();
  });

  test("submit dialog posts a PENDING submission visible in the arbiter API", async ({
    request,
    page,
  }) => {
    const driver = await arbiterDriver(request);
    const slug = uniqueSlug("kiosk-ui-submit");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withResultEntryMode("ARBITER_APPROVE")
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];
    const players = await driver.getPlayers(tournament.id);
    const whiteName = players.find((p) => p.id === pairing.whitePlayerId)!.name;

    await page.goto(
      `${BASE_URL}/public/kiosk/${slug}?views=pairings&submit=1&rotate=0&interval=10`,
    );

    await page
      .getByRole("button", { name: /Submit result|Ergebnis melden/ })
      .click();

    const search = page.getByRole("searchbox");
    await expect(search).toBeVisible();
    await search.fill(whiteName);

    await page
      .getByRole("button", { name: new RegExp(escapeRegex(whiteName)) })
      .first()
      .click();
    await page
      .getByRole("button", { name: /White wins|Weiß gewinnt/ })
      .click();

    // The success message renders in both the toast and the final dialog
    // state; either one passing is enough.
    await expect(
      page
        .locator("text=/Awaiting arbiter approval|Wartet auf Bestätigung/")
        .first(),
    ).toBeVisible();

    const submissions = await driver.getResultSubmissions(tournament.id);
    const kioskSubs = submissions.filter(
      (s) => s.submittedByEmail === "kiosk@anonymous.local",
    );
    expect(kioskSubs.length).toBeGreaterThanOrEqual(1);
    expect(kioskSubs[0].claimedResult).toBe("WHITE_WIN");
    expect(kioskSubs[0].status).toBe("PENDING");
  });

  test("external URL view renders an iframe with referrerPolicy=no-referrer", async ({
    request,
    page,
  }) => {
    const driver = await arbiterDriver(request);
    const slug = uniqueSlug("kiosk-ui-ext");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    expect(tournament.id).toBeTruthy();
    await driver.addPlayersBulk(tournament.id, generatePlayers(2));

    const ext = "https://example.com/";
    const encoded = Buffer.from(ext, "utf8").toString("base64url");
    await page.goto(
      `${BASE_URL}/public/kiosk/${slug}?views=ext:${encoded}&rotate=0&interval=300`,
    );

    const iframe = page.locator("iframe").first();
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(iframe).toHaveAttribute("src", ext);
    // Defense-in-depth: allow-scripts + allow-same-origin together let the
    // iframe escape its sandbox per HTML spec. For arbitrary user-supplied
    // URLs (no allow-list), keep the sandbox without allow-same-origin so a
    // same-origin URL embedded inside the kiosk can't ride ambient session.
    const sandbox = await iframe.getAttribute("sandbox");
    expect(sandbox).toBeTruthy();
    expect(sandbox).not.toContain("allow-same-origin");
    expect(sandbox).toContain("allow-scripts");
  });

  test("setup form generates the kiosk URL from selections", async ({
    request,
    page,
  }) => {
    const driver = await arbiterDriver(request);
    const slug = uniqueSlug("kiosk-ui-setup");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    expect(tournament.id).toBeTruthy();

    await page.goto(`${BASE_URL}/public/kiosk/${slug}/setup`);
    await expect(page.getByTestId("kiosk-setup-form")).toBeVisible();

    const url = page.getByTestId("kiosk-setup-url");
    await expect(url).toBeVisible();
    // The Board Grid redesign renders the URL inside a readonly <input> so
    // users can one-click select + copy it. Inputs expose their value via
    // toHaveValue, not toContainText (which reads textContent).
    await expect(url).toHaveValue(new RegExp(`/public/kiosk/${escapeRegex(slug)}`));
  });

  test("match-day view of a league division: the round being played, its matches, no axe violations; the header names the same round", async ({
    request,
    page,
  }) => {
    // Team leagues, Phase 6 review: the kiosk match day in a browser (m2: the header round).
    const driver = await arbiterDriver(request);
    const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
    const slug = uniqueSlug("kiosk-matchday");
    const t = await driver.createTournament({
      ...new TournamentBuilder().rrTeam(1).withRounds(3).withPublicSlug(slug).build(),
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      eventId: season.id,
    } as never);
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const players = await driver.getPlayers(t.id);
    for (const [i, p] of players.entries()) {
      const team = await driver.createTeam(t.id, { name: `Kiosk Team ${i + 1}` });
      await driver.assignMembers(t.id, team.id, [{ playerId: p.id, boardNumber: 1 }]);
    }
    await driver.generateRound(t.id);
    const r1 = await driver.getRound(t.id, 1);
    await driver.submitBoardResults(
      t.id,
      1,
      (r1.teamPairings ?? []).flatMap((tp) => tp.boardPairings.map((bp) => ({ boardPairingId: bp.id, result: "DRAW" }))),
    );

    await page.goto(`${BASE_URL}/public/kiosk/${slug}?views=matchday&rotate=0`);
    await expect(page.getByTestId("kiosk-match-card")).toHaveCount(2, { timeout: 30_000 });
    // The schedule is written in one go (every round PAIRED): round 2 is the match day, not round 3.
    await expect(page.locator("header.bg-kiosk-head .ksub")).toContainText(/\b2\b/);
    await expect(page.locator("header.bg-kiosk-head .ksub")).not.toContainText(/\b3\b/);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
    expect(axe.violations).toEqual([]);
  });
});

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
