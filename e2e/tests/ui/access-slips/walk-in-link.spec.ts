/**
 * The walk-in link `…/portal/access?t=<token>` in a real browser
 * (docs/plans/offline-single-binary.md, findings 80 / 85). Both profiles:
 *
 * - `./e2e/run.sh --driver ui -- tests/ui/access-slips/walk-in-link.spec.ts`
 * - `./e2e/run.sh --driver ui --profile offline -- tests/ui/access-slips/walk-in-link.spec.ts`
 *
 * The link is the one the walk-in route answers (`walkInUrl`, the MCP tool
 * `issue_walkin_slips`), opened at this server (the hosted production build
 * names https://openpairing.org in it: only its path is used). Proven: the
 * portal cookie is set, the portal opens for that player, the token is gone
 * from the address bar, a second use is refused with the one explanation, an
 * old printed link of the page shape still signs in.
 */
import type { Page } from "@playwright/test";
import { test, expect, deleteUserCascade, type RoleIdentity } from "../../../fixtures/roles";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
test.setTimeout(180_000);

interface IssuedWalkIn {
  playerId: string;
  name: string;
  walkInUrl: string;
}

async function issueWalkIns(who: RoleIdentity) {
  const slug = uniqueSlug("walkin");
  const t = await who.driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build());
  await who.driver.addPlayersBulk(t.id, generatePlayers(3));
  const issued = await who.driver.rawRequest("POST", `/api/tournaments/${t.id}/walkin-slips`);
  expect(issued.status, JSON.stringify(issued.body)).toBe(200);
  return { id: t.id, slug, slips: (issued.body as { slips: IssuedWalkIn[] }).slips };
}

/** The issued link's path and query at this server. */
function atThisServer(url: string): string {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
}

async function portalCookie(page: Page, tournamentId: string) {
  return (await page.context().cookies(BASE_URL)).find((c) => c.name === `__portal_${tournamentId}`);
}

test("the walk-in link signs the player in, leaves no token in the address bar, works once", async ({ browser, roleFactory }) => {
  const arbiter = await roleFactory("ARBITER");
  try {
    const t = await issueWalkIns(arbiter);
    const [first, second] = t.slips;
    const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await phone.newPage();
    const token = new URL(first.walkInUrl).searchParams.get("t") ?? new URL(first.walkInUrl).searchParams.get("token");
    expect(token, first.walkInUrl).toBeTruthy();

    const res = await page.goto(atThisServer(first.walkInUrl));
    expect(res?.status(), "the final page").toBe(200);
    await expect(page).toHaveURL(new RegExp(`/public/tournaments/${t.slug}/portal$`), { timeout: 30_000 });
    expect(page.url()).not.toContain(token!);
    expect(await portalCookie(page, t.id), "the portal cookie").toBeTruthy();
    await expect(page.getByText(first.name).first()).toBeVisible({ timeout: 30_000 });

    // Used once: a second visit explains, whatever the reason.
    const again = await phone.newPage();
    await again.context().clearCookies();
    await again.goto(atThisServer(first.walkInUrl));
    await expect(again.getByTestId("walk-in-invalid")).toBeVisible({ timeout: 30_000 });
    expect(again.url()).not.toContain(token!);
    expect(await portalCookie(again, t.id)).toBeUndefined();

    // A link printed before the fix (the page's own shape) still signs in.
    const oldToken = new URL(second.walkInUrl).searchParams.get("t") ?? new URL(second.walkInUrl).searchParams.get("token");
    const old = await browser.newContext();
    const oldPage = await old.newPage();
    await oldPage.goto(`/public/tournaments/${t.slug}/portal/access?t=${oldToken}`);
    await expect(oldPage).toHaveURL(new RegExp(`/public/tournaments/${t.slug}/portal$`), { timeout: 30_000 });
    expect(oldPage.url()).not.toContain(oldToken!);
    expect(await portalCookie(oldPage, t.id)).toBeTruthy();
    await expect(oldPage.getByText(second.name).first()).toBeVisible({ timeout: 30_000 });
    await old.close();
    await phone.close();
  } finally {
    await deleteUserCascade(arbiter.email);
  }
});
