import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * POST /api/tournaments/[id]/swt-import end to end (docs/plans/swt-import.md,
 * "Update an existing tournament from its file"): a tournament created from
 * the round-1 file is updated from the round-2 file — preview first, nothing
 * written by it —, the recognised players keep their ids (so a public player
 * URL keeps resolving), the late entrant is added, the withdrawn player
 * withdrawn, the public standings follow; an ambiguous file is refused naming
 * the rows and changes nothing. The crafted files are kept byte-identical to
 * their specs by src/lib/ingest/__tests__/overwrite-fixtures.test.ts.
 */

const CRAFTED = path.join(__dirname, "..", "..", "..", "..", "src", "lib", "parsers", "swt", "__tests__", "fixtures", "crafted");

async function cookieOf(driver: unknown): Promise<string> {
  const maybeUi = driver as { cookieHeader?: () => Promise<string> };
  if (typeof maybeUi.cookieHeader === "function") return await maybeUi.cookieHeader();
  return (driver as { headers: () => Record<string, string> }).headers().cookie ?? "";
}

async function upload(request: APIRequestContext, cookie: string, url: string, file: string) {
  const res = await request.post(url, {
    multipart: { file: { name: file, mimeType: "application/octet-stream", buffer: readFileSync(path.join(CRAFTED, file)) } },
    headers: cookie ? { cookie } : {},
  });
  return { status: res.status(), body: (await res.json()) as Record<string, unknown> };
}

type PublicStandings = { data: { rows: { playerId: string; name: string; score: number; withdrawn: boolean }[] } };

test.describe("SwissChess .SWT update (overwrite) API", () => {
  test("round 1 → preview → update to round 2 → results: ids kept, public pages follow", async ({ driver, request }) => {
    const cookie = await cookieOf(driver);
    const created = await upload(request, cookie, "/api/tournaments/swt-import", "overwrite-r1.swt");
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id as string;
    const slug = created.body.publicSlug as string;
    await driver.updateTournament(id, { visibility: "PUBLISHED" });

    const before = await driver.getPlayers(id);
    expect(before).toHaveLength(6);
    const alpha = before.find((p) => p.name.startsWith("Alpha"))!;
    const publicPlayer = `/api/public/tournaments/${slug}/players/${alpha.id}/player.json`;
    expect((await request.get(publicPlayer)).status()).toBe(200);

    // Preview: the change report, nothing written.
    const preview = await upload(request, cookie, `/api/tournaments/${id}/swt-import?preview=1`, "overwrite-r2.swt");
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body).toMatchObject({ preview: true, unchanged: false, confirmations: [] });
    expect((preview.body.report as { counts: Record<string, number> }).counts).toMatchObject({
      kept: 6,
      added: 1,
      removed: 0,
      withdrawn: 1,
      roundsAdded: 1,
    });
    expect(await driver.getPlayers(id)).toHaveLength(6);

    // The update itself: a mirror created from the file is updated without a question.
    const updated = await upload(request, cookie, `/api/tournaments/${id}/swt-import`, "overwrite-r2.swt");
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body).toMatchObject({ id, unchanged: false });
    expect(updated.body.backupId).toBeTruthy();

    const after = await driver.getPlayers(id);
    expect(after).toHaveLength(7);
    for (const p of before) expect(after.find((a) => a.id === p.id), p.name).toBeTruthy();
    expect(after.find((p) => p.name.startsWith("Foxtrot"))?.active).toBe(false);
    expect(after.some((p) => p.name.startsWith("Golf"))).toBe(true);
    const round2 = await driver.getRound(id, 2);
    expect(round2.pairings ?? []).toHaveLength(3);
    expect((await request.get(publicPlayer)).status()).toBe(200);

    // The same file again: nothing new, nothing written.
    const again = await upload(request, cookie, `/api/tournaments/${id}/swt-import`, "overwrite-r2.swt");
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ unchanged: true });

    // Round 2's results: the public standings follow.
    const results = await upload(request, cookie, `/api/tournaments/${id}/swt-import`, "overwrite-r2-results.swt");
    expect(results.status, JSON.stringify(results.body)).toBe(200);
    const standings = (await (await request.get(`/api/public/tournaments/${slug}/standings.json`)).json()) as PublicStandings;
    const score = (prefix: string) => standings.data.rows.find((r) => r.name.startsWith(prefix))?.score;
    // Alpha: 1-0 in round 1, 0-1 as black against Echo; Bravo: ½ + 1; Golf: ½ (late entry).
    expect(score("Alpha")).toBe(2);
    expect(score("Bravo")).toBe(1.5);
    expect(score("Golf")).toBe(0.5);
    expect(standings.data.rows.find((r) => r.name.startsWith("Alpha"))?.playerId).toBe(alpha.id);
    expect((await request.get(publicPlayer)).status()).toBe(200);
  });

  test("an ambiguous file is refused naming the rows and changes nothing", async ({ driver, request }) => {
    const cookie = await cookieOf(driver);
    const created = await upload(request, cookie, "/api/tournaments/swt-import", "overwrite-r1.swt");
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    const before = await driver.getPlayers(id);

    const refused = await upload(request, cookie, `/api/tournaments/${id}/swt-import`, "overwrite-ambiguous.swt");
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", block: { overridable: false } });
    // Both rows of the file and the one row here they could be (as the file and the list name them).
    const echoRows = (refused.body.rows as string[]).filter((r) => r.startsWith("Echo"));
    expect(echoRows).toHaveLength(3);
    expect(echoRows.filter((r) => /Nr\. 5|no\. 5/.test(r))).toHaveLength(2);
    expect(echoRows.some((r) => /Nr\. 7|no\. 7/.test(r))).toBe(true);
    expect(refused.body.whatToDo).toBeTruthy();

    const after = await driver.getPlayers(id);
    expect(after.map((p) => [p.id, p.name]).sort()).toEqual(before.map((p) => [p.id, p.name]).sort());
  });

  test("a file that is not a SwissChess tournament is an explained 400", async ({ driver, request }) => {
    const cookie = await cookieOf(driver);
    const created = await upload(request, cookie, "/api/tournaments/swt-import", "overwrite-r1.swt");
    const id = created.body.id as string;
    const res = await request.post(`/api/tournaments/${id}/swt-import`, {
      multipart: { file: { name: "x.swt", mimeType: "application/octet-stream", buffer: Buffer.from("not a file") } },
      headers: cookie ? { cookie } : {},
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ code: "TOO_SHORT" });
    expect(body.reason).toBeTruthy();
    expect(body.expected).toBeTruthy();
    expect(body.whatToDo).toBeTruthy();
  });
});
