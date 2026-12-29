/**
 * Online play (docs/plans/online-play.md, "Interplay with existing
 * features"): player result submission refused, a running game locks its
 * pairing, and the time control is frozen while games run.
 */
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { boardsOf, createOnlineTournament, startRoundOk } from "../../../helpers/online-play";

/** The tournament PUT with `updates` merged into the current settings; not asserted. */
async function putSettings(driver: TournamentDriver, tid: string, updates: Record<string, unknown>) {
  const current = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...current, ...updates };
  for (const key of Object.keys(merged)) if (merged[key] === null) delete merged[key];
  return driver.rawRequest("PUT", `/api/tournaments/${tid}`, merged);
}

test.describe("Online play — interplay with existing features", () => {
  test("portal and kiosk result submission answer 409 ONLINE_PLAY_RESULTS", async ({ driver }) => {
    const t = await createOnlineTournament(driver, { extra: { resultEntryMode: "ARBITER_APPROVE" } });
    const round = await driver.generateRound(t.id);
    const pairing = round.pairings!.find((p) => p.blackPlayerId)!;
    const body = { pairingId: pairing.id, claimedResult: "WHITE_WIN", playerId: pairing.whitePlayerId };

    const portal = await t.visitor(pairing.whitePlayerId).raw<{ code: string }>("POST", "results", body);
    expect(portal.status, portal.text).toBe(409);
    expect(portal.body.code).toBe("ONLINE_PLAY_RESULTS");

    const kiosk = await t.anonymous().raw<{ code: string }>("POST", "kiosk/submit-result", body);
    expect(kiosk.status, kiosk.text).toBe(409);
    expect(kiosk.body.code).toBe("ONLINE_PLAY_RESULTS");

    // The arbiter's own result entry is untouched.
    const entered = await driver.submitResults(t.id, 1, [{ pairingId: pairing.id, result: "WHITE_WIN" }]);
    expect(entered).toBeTruthy();
  });

  test("the pairing editor refuses to re-pair a board whose game is running", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [p1, p2] = round.pairings!.filter((p) => p.blackPlayerId);
    // Swap the black players of the two boards.
    const res = await driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1/pairings`, {
      updates: [
        { pairingId: p1.id, whitePlayerId: p1.whitePlayerId, blackPlayerId: p2.blackPlayerId, boardNumber: p1.boardNumber },
        { pairingId: p2.id, whitePlayerId: p2.whitePlayerId, blackPlayerId: p1.blackPlayerId, boardNumber: p2.boardNumber },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(JSON.stringify(res.body)).toMatch(/PAIRING_HAS_RESULT|ONLINE/);
    // Nothing changed.
    const after = await driver.getRound(t.id, 1);
    expect(after.pairings!.find((p) => p.id === p1.id)?.blackPlayerId).toBe(p1.blackPlayerId);
  });

  test("the time control is frozen while a game runs and free again once all games ended", async ({ driver }) => {
    const t = await createOnlineTournament(driver, { baseMinutes: 5 });
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [b1, b2] = await boardsOf(driver, t, round);

    const locked = await putSettings(driver, t.id, { onlineBaseMinutes: 10 });
    expect(locked.status, JSON.stringify(locked.body)).toBe(409);
    expect((locked.body as { code?: string }).code).toBe("ONLINE_SETTINGS_LOCKED");
    const off = await putSettings(driver, t.id, { onlinePlay: false });
    expect(off.status).toBe(409);
    // The chat switch is not locked.
    const chat = await putSettings(driver, t.id, { onlineChatEnabled: false });
    expect(chat.status, JSON.stringify(chat.body)).toBe(200);

    expect((await b1.white.action(b1.gameId, "resign")).status).toBe(200);
    // One game still runs.
    expect((await putSettings(driver, t.id, { onlineBaseMinutes: 10 })).status).toBe(409);
    expect((await b2.black.action(b2.gameId, "resign")).status).toBe(200);

    const free = await putSettings(driver, t.id, { onlineBaseMinutes: 10 });
    expect(free.status, JSON.stringify(free.body)).toBe(200);
    expect((await driver.getTournament(t.id)).onlineBaseMinutes).toBe(10);
  });
});
