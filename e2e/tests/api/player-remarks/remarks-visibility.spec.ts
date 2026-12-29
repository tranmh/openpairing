/**
 * Player remarks (docs/plans/jonas-swt-overwrite-remarks-age-class.md,
 * Phase B1) — API contract of who sees which remark.
 *
 *   - owner: both remarks on the players GET and the root GET; an emptied
 *     remark is stored as null; more than 500 characters → 400
 *   - foreign (READ_ONLY) arbiter: the public remark, never the staff
 *     remark (nor email), on the players GET and the root GET
 *   - anonymous: the public remark on the public players page and
 *     players.json; the staff remark text appears on neither
 *   - age classes: ageGroups + cutoffDate round-trip through the settings
 *
 * Run: E2E_DRIVER=api BASE_URL=http://localhost:<port> npx playwright test \
 *      --config e2e/playwright.config.ts player-remarks
 */
import { test, expect } from "../../../fixtures/roles";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { deleteUserCascade } from "../../../helpers/db-admin";
import { uniqueSlug } from "../../../helpers/unique-id";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const PUBLIC_NOTE = "Arrives in round 2";
const STAFF_NOTE = "Owes the entry fee XYZZY";

type Row = { id: string; name: string; publicRemark?: unknown; staffRemark?: unknown; email?: unknown };

test.describe("player remarks — visibility (API)", () => {
  test("owner sees both, a read-only arbiter and the public only the public remark", async ({
    roleFactory,
    playwright,
  }) => {
    const owner = await roleFactory("ARBITER");
    const foreign = await roleFactory("ARBITER");
    const anonymous = await playwright.request.newContext({ baseURL: BASE_URL });
    try {
      const slug = uniqueSlug("remarks");
      const t = await owner.driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
      );
      const id = t.id as string;

      const created = await owner.driver.rawRequest("POST", `/api/tournaments/${id}/players`, {
        name: "Remark, Rita",
        ratingNational: 1800,
        email: "rita@example.org",
        publicRemark: PUBLIC_NOTE,
        staffRemark: STAFF_NOTE,
      });
      expect(created.status).toBe(201);
      const rita = created.body as Row;
      await owner.driver.rawRequest("POST", `/api/tournaments/${id}/players`, {
        name: "Plain, Paul",
        ratingNational: 1700,
      });

      // ── owner: both remarks
      const ownRows = (await owner.driver.rawRequest("GET", `/api/tournaments/${id}/players`)).body as Row[];
      const ownRita = ownRows.find((p) => p.id === rita.id)!;
      expect(ownRita.publicRemark).toBe(PUBLIC_NOTE);
      expect(ownRita.staffRemark).toBe(STAFF_NOTE);

      // ── foreign arbiter (READ_ONLY): players GET and root GET
      const roRes = await foreign.driver.rawRequest("GET", `/api/tournaments/${id}/players`);
      expect(roRes.status).toBe(200);
      const roRita = (roRes.body as Row[]).find((p) => p.id === rita.id)!;
      expect(roRita.publicRemark).toBe(PUBLIC_NOTE);
      expect(roRita).not.toHaveProperty("staffRemark");
      expect(roRita).not.toHaveProperty("email");
      const roRoot = await foreign.driver.rawRequest("GET", `/api/tournaments/${id}`);
      expect(roRoot.status).toBe(200);
      expect(JSON.stringify(roRoot.body)).not.toContain(STAFF_NOTE);
      expect(JSON.stringify(roRoot.body)).toContain(PUBLIC_NOTE);

      // ── anonymous: public players page + players.json
      const page = await anonymous.get(`/public/tournaments/${slug}/players`);
      expect(page.status()).toBe(200);
      const html = await page.text();
      expect(html).toContain(PUBLIC_NOTE);
      expect(html).not.toContain(STAFF_NOTE);
      const json = await anonymous.get(`/api/public/tournaments/${slug}/players.json`);
      expect(json.status()).toBe(200);
      const text = await json.text();
      expect(text).not.toContain(STAFF_NOTE);
      expect(text).not.toContain("staffRemark");
      const publicRita = (JSON.parse(text).data.players as Row[]).find((p) => p.id === rita.id)!;
      expect(publicRita.publicRemark).toBe(PUBLIC_NOTE);

      // ── an emptied remark is stored as null; over 500 characters → 400
      const cleared = await owner.driver.rawRequest("PUT", `/api/tournaments/${id}/players/${rita.id}`, {
        name: "Remark, Rita",
        ratingNational: 1800,
        publicRemark: "",
        staffRemark: STAFF_NOTE,
      });
      expect(cleared.status).toBe(200);
      expect((cleared.body as Row).publicRemark).toBeNull();
      const tooLong = await owner.driver.rawRequest("PUT", `/api/tournaments/${id}/players/${rita.id}`, {
        name: "Remark, Rita",
        staffRemark: "x".repeat(501),
      });
      expect(tooLong.status).toBe(400);
    } finally {
      await anonymous.dispose();
      await deleteUserCascade(owner.email);
      await deleteUserCascade(foreign.email);
    }
  });

  test("age classes and their cutoff date round-trip through the settings", async ({ roleFactory }) => {
    const owner = await roleFactory("ARBITER");
    try {
      const config = {
        ...new TournamentBuilder().swiss().withRounds(3).build(),
        ageGroups: "U18,U12",
        cutoffDate: "2026-09-01",
      };
      const t = await owner.driver.createTournament(config);
      const id = t.id as string;
      const root = (await owner.driver.rawRequest("GET", `/api/tournaments/${id}`)).body as {
        ageGroups?: string;
        cutoffDate?: string | null;
      };
      expect(root.ageGroups).toBe("U18,U12");
      expect(root.cutoffDate).toBe("2026-09-01T00:00:00.000Z");

      const bad = await owner.driver.rawRequest("PUT", `/api/tournaments/${id}`, { ...config, cutoffDate: "not-a-date" });
      expect(bad.status).toBe(400);
      const cleared = await owner.driver.rawRequest("PUT", `/api/tournaments/${id}`, { ...config, cutoffDate: "" });
      expect(cleared.status).toBe(200);
      const after = (await owner.driver.rawRequest("GET", `/api/tournaments/${id}`)).body as { cutoffDate?: unknown };
      expect(after.cutoffDate).toBeNull();
    } finally {
      await deleteUserCascade(owner.email);
    }
  });
});
