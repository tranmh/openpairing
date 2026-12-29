import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";

/**
 * Strip null values + Prisma-relation fields from a GET response so the body
 * matches the Zod `tournamentFormSchema` used by PUT. The GET endpoint
 * returns nullable enum fields (koBracketFormat, koSeedingMethod, etc) as
 * literal `null`, but `.enum().optional()` rejects null — it accepts only
 * undefined or a valid enum value. Without this filter the PUT returns 400
 * "Validierung fehlgeschlagen" and the test races into a misleading
 * "tournament-description not visible" assertion.
 */
function toFormPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === null) continue;
    if (k === "players" || k === "teams" || k === "roundsList" ||
        k === "tiebreakConfigs" || k === "createdBy" || k === "id" ||
        k === "createdAt" || k === "updatedAt" || k === "status") continue;
    out[k] = v;
  }
  return out;
}

test.describe("Tournament description (UI)", () => {
  test.skip(
    process.env.E2E_DRIVER !== "ui",
    "UI test requires E2E_DRIVER=ui",
  );

  test("renders sanitized description on public page with locale fallback", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const full = (await driver.rawRequest("GET", `/api/tournaments/${t.id}`))
      .body as Record<string, unknown>;

    // Persist DE only — EN stays unset so the public page exercises the
    // "fallback to whichever locale exists" code path.
    const putRes = await driver.rawRequest("PUT", `/api/tournaments/${t.id}`, {
      ...toFormPayload(full),
      descriptionDe:
        '<h2>Willkommen</h2><p>Ein <strong>schönes</strong> Turnier.</p><script>alert(1)</script>',
    });
    expect(putRes.status).toBe(200);

    const slug = (full as { publicSlug: string }).publicSlug;
    await page.goto(`/public/tournaments/${slug}`);

    const desc = page.getByTestId("tournament-description");
    await expect(desc).toBeVisible();
    await expect(desc).toContainText("Willkommen");
    await expect(desc.locator("strong")).toHaveText("schönes");
    // Script tags must be stripped before render — page should not execute
    // any embedded code.
    await expect(desc.locator("script")).toHaveCount(0);
  });

  test("hides description section when both locales are empty", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const full = (await driver.rawRequest("GET", `/api/tournaments/${t.id}`))
      .body as { publicSlug: string };

    await page.goto(`/public/tournaments/${full.publicSlug}`);
    await expect(page.getByTestId("tournament-description")).toHaveCount(0);
  });

  test("description tab is present on the edit page", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );

    await page.goto(`/tournaments/${t.id}/edit`);
    await expect(page.getByRole("tab", { name: /Beschreibung|Description/ })).toBeVisible();
  });
});
