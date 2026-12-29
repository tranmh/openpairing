/**
 * Refactor parity — the players page table (PlayerTable): column sort,
 * search + group filter, row selection, withdraw / reactivate, delete with
 * confirmation, bulk deactivate / activate, resort (pre-round and the
 * mid-tournament slug confirmation) and "update ratings" from a list.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder } from "../../../data/player-builder";
import { deleteRatingList, insertRatingList, readDatabaseUrl } from "../../../helpers/rating-list-fixture";
import { uniqueId } from "../../../helpers/unique-id";
import { captureRequest, openPage, pinEnglish, recordMutations } from "./parity-helpers";

/** Starting order (by rating) differs from alphabetical order on purpose. */
const ROSTER = [
  { name: "Delta Dan", rating: 2200, group: "Open" },
  { name: "Alpha Ann", rating: 2100, group: undefined },
  { name: "Charlie Cy", rating: 2000, group: "Open" },
  { name: "Bravo Bo", rating: 1900, group: undefined },
];

async function seedRoster(driver: TournamentDriver, extra: Record<string, unknown> = {}) {
  const t = await driver.createTournament({ ...new TournamentBuilder().swiss().withRounds(3).build(), ...extra });
  await driver.addPlayersBulk(
    t.id,
    ROSTER.map((p, i) => {
      const b = PlayerBuilder.create(i + 1).withName(p.name).withRating(p.rating);
      if (p.group) b.withGroup(p.group);
      return b.build();
    }),
  );
  const players = await driver.getPlayers(t.id);
  const idOf = (name: string) => players.find((p) => p.name === name)!.id;
  return { t, idOf };
}

function rows(page: Page) {
  return page.locator("tbody tr");
}

function row(page: Page, name: string) {
  return rows(page).filter({ hasText: name });
}

/** Text of the name cell of each row, in display order. */
async function names(page: Page): Promise<string[]> {
  const all = await rows(page).all();
  const out: string[] = [];
  for (const r of all) {
    const text = await r.innerText();
    const hit = ROSTER.find((p) => text.includes(p.name));
    if (hit) out.push(hit.name);
  }
  return out;
}

async function openPlayers(page: Page, tournamentId: string) {
  await openPage(page, `/tournaments/${tournamentId}/players`, () => rows(page).first());
}

test.describe("Refactor parity — player table", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("sort by name, search and group filter", async ({ driver, page }) => {
    const { t } = await seedRoster(driver, { ageGroups: "Open" });
    await openPlayers(page, t.id);
    await expect(rows(page)).toHaveCount(4);
    expect(await names(page)).toEqual(["Delta Dan", "Alpha Ann", "Charlie Cy", "Bravo Bo"]);

    await page.getByRole("button", { name: "Name", exact: true }).click();
    await expect.poll(() => names(page)).toEqual(["Alpha Ann", "Bravo Bo", "Charlie Cy", "Delta Dan"]);
    await page.getByRole("button", { name: "Name", exact: true }).click();
    await expect.poll(() => names(page)).toEqual(["Delta Dan", "Charlie Cy", "Bravo Bo", "Alpha Ann"]);

    await page.getByPlaceholder("Search players...").fill("char");
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, "Charlie Cy")).toBeVisible();
    await page.getByPlaceholder("Search players...").fill("");
    await expect(rows(page)).toHaveCount(4);

    await page.getByTestId("players-filter-trigger").click();
    await page.getByRole("option", { name: "Open", exact: true }).click();
    await expect.poll(() => names(page)).toEqual(["Delta Dan", "Charlie Cy"]);
  });

  test("row selection drives the move button", async ({ driver, page }) => {
    const u = uniqueId();
    const evt = await driver.rawRequest("POST", "/api/events", {
      name: `Parity Event ${u}`, publicSlug: "", description: "", location: "Bern",
      latitude: null, longitude: null, dateFrom: "", dateTo: "", organizer: "",
      website: "", email: "", heroImageUrl: "",
    });
    const eventId = (evt.body as { id: string }).id;
    const { t } = await seedRoster(driver);
    const sibling = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await driver.rawRequest("PUT", `/api/tournaments/${t.id}/event`, { eventId });
    await driver.rawRequest("PUT", `/api/tournaments/${sibling.id}/event`, { eventId });

    await openPlayers(page, t.id);
    await expect(page.getByRole("button", { name: "Move", exact: true })).toBeDisabled();
    await page.getByRole("checkbox", { name: "Select Alpha Ann" }).click();
    await page.getByRole("checkbox", { name: "Select Bravo Bo" }).click();
    await expect(page.getByRole("button", { name: "Move 2", exact: true })).toBeEnabled();
    await page.getByRole("checkbox", { name: "Select all" }).click();
    await expect(page.getByRole("button", { name: "Move 4", exact: true })).toBeEnabled();
    await page.getByRole("checkbox", { name: "Select all" }).click();
    await expect(page.getByRole("button", { name: "Move", exact: true })).toBeDisabled();
  });

  test("withdraw and reactivate one player", async ({ driver, page }) => {
    const { t, idOf } = await seedRoster(driver);
    await openPlayers(page, t.id);

    const off = await captureRequest(page, "PATCH", /\/players\/[^/]+$/, () =>
      row(page, "Alpha Ann").getByRole("button", { name: "Withdraw", exact: true }).click(),
    );
    expect(off.path).toBe(`/api/tournaments/${t.id}/players/${idOf("Alpha Ann")}`);
    expect(off.body).toEqual({ active: false });
    await expect(page.getByText("Alpha Ann has been withdrawn")).toBeVisible();
    await expect(row(page, "Alpha Ann").getByText("Withdrawn", { exact: true })).toBeVisible();

    const on = await captureRequest(page, "PATCH", /\/players\/[^/]+$/, () =>
      row(page, "Alpha Ann").getByRole("button", { name: "Reactivate", exact: true }).click(),
    );
    expect(on.body).toEqual({ active: true });
    await expect(page.getByText("Alpha Ann has been reactivated")).toBeVisible();
    await expect(row(page, "Alpha Ann").getByText("Withdrawn", { exact: true })).toHaveCount(0);
  });

  test("delete a player after confirmation", async ({ driver, page }) => {
    const { t, idOf } = await seedRoster(driver);
    const mutations = recordMutations(page);
    await openPlayers(page, t.id);

    await row(page, "Bravo Bo").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toContainText("This will permanently remove Bravo Bo");
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel", exact: true }).click();
    expect(mutations).toEqual([]);

    await row(page, "Bravo Bo").getByRole("button", { name: "Delete", exact: true }).click();
    const req = await captureRequest(page, "DELETE", /\/players\/[^/]+$/, () =>
      page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click(),
    );
    expect(req.path).toBe(`/api/tournaments/${t.id}/players/${idOf("Bravo Bo")}`);
    expect(req.body).toBeUndefined();
    await expect(rows(page)).toHaveCount(3);
    await expect(row(page, "Bravo Bo")).toHaveCount(0);
  });

  test("bulk deactivate and activate all", async ({ driver, page }) => {
    const { t } = await seedRoster(driver);
    await openPlayers(page, t.id);

    await page.getByRole("button", { name: /Bulk actions/ }).click();
    await page.getByRole("menuitem", { name: "Deactivate all", exact: true }).click();
    const off = await captureRequest(page, "PATCH", /\/players\/bulk-active$/, () =>
      page.getByRole("button", { name: "Deactivate all", exact: true }).click(),
    );
    expect(off.body).toEqual({ active: false });
    await expect(page.getByText("4 players deactivated")).toBeVisible();
    await expect(page.getByText("Withdrawn", { exact: true })).toHaveCount(4);

    await page.getByRole("button", { name: /Bulk actions/ }).click();
    await page.getByRole("menuitem", { name: "Activate all", exact: true }).click();
    const on = await captureRequest(page, "PATCH", /\/players\/bulk-active$/, () =>
      page.getByRole("button", { name: "Activate all", exact: true }).click(),
    );
    expect(on.body).toEqual({ active: true });
    await expect(page.getByText("4 players activated")).toBeVisible();
    await expect(page.getByText("Withdrawn", { exact: true })).toHaveCount(0);
  });

  test("resort before round 1 posts an empty body and reorders the table", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    // Inserted weakest first: starting rank 1 is the lowest rating.
    await driver.addPlayersBulk(
      t.id,
      [...ROSTER].reverse().map((p, i) => PlayerBuilder.create(i + 1).withName(p.name).withRating(p.rating).build()),
    );
    await openPlayers(page, t.id);
    expect(await names(page)).toEqual(["Bravo Bo", "Charlie Cy", "Alpha Ann", "Delta Dan"]);

    // The toolbar button (the not-sorted notice carries a second one).
    await expect(page.getByTestId("starting-order-not-sorted")).toBeVisible();
    const req = await captureRequest(page, "POST", /\/players\/resort$/, () =>
      page.getByTitle(/^Recalculate starting numbers/).click(),
    );
    expect(req.body).toEqual({});
    await expect(page.getByText("Starting list resorted", { exact: true })).toBeVisible();
    await expect.poll(() => names(page)).toEqual(["Delta Dan", "Alpha Ann", "Charlie Cy", "Bravo Bo"]);
  });

  test("resort after round 1 asks for the slug and posts confirmSlug", async ({ driver, page }) => {
    const { t } = await seedRoster(driver);
    await driver.generateRound(t.id);
    const slug = (await driver.getTournament(t.id)).publicSlug as string;
    const mutations = recordMutations(page);
    await openPlayers(page, t.id);

    await page.getByRole("button", { name: "Resort Starting Rank", exact: true }).click();
    await expect(page.getByText("Resort starting list using current ratings?")).toBeVisible();
    expect(mutations).toEqual([]);
    await page.locator("#resort-slug-confirm").fill(slug);
    const req = await captureRequest(page, "POST", /\/players\/resort$/, () =>
      page.getByRole("button", { name: "Resort anyway", exact: true }).click(),
    );
    expect(req.body).toEqual({ confirmSlug: slug });
    await expect(page.getByText("Starting list resorted", { exact: true })).toBeVisible();
    await expect(page.getByText("Resort starting list using current ratings?")).toHaveCount(0);
  });

  test("update ratings from a rating list", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    const fideId = String(90_000_000 + Math.floor(Math.random() * 9_000_000));
    await driver.addPlayersBulk(t.id, [
      PlayerBuilder.create(1).withName("Delta Dan").withRating(2200).withFideId(fideId).build(),
      PlayerBuilder.create(2).withName("Alpha Ann").withRating(2100).build(),
    ]);
    const listId = await insertRatingList({
      type: "FIDE_STANDARD",
      entries: [{ name: "Dan, Delta", rating: 2345, fideId }],
    });
    // A unique validity period keeps the menu entry unambiguous.
    const period = `P-${uniqueId().slice(0, 8)}`;
    const client = new Client({ connectionString: readDatabaseUrl()! });
    await client.connect();
    await client.query(`UPDATE "RatingList" SET "validityPeriod" = $1 WHERE id = $2`, [period, listId]);
    await client.end();

    try {
      await openPlayers(page, t.id);
      await page.getByRole("button", { name: "Update Ratings", exact: true }).click();
      const req = await captureRequest(page, "POST", /\/players\/update-ratings$/, () =>
        page.getByRole("menuitem", { name: `FIDE Standard (${period})` }).click(),
      );
      expect(req.body).toEqual({ ratingListId: listId });
      await expect(page.getByText("Updated 1 of 1 players")).toBeVisible();
      await expect(row(page, "Delta Dan")).toContainText("2345");
    } finally {
      await deleteRatingList(listId);
    }
  });
});
