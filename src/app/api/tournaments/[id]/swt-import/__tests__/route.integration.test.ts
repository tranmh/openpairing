/**
 * POST /api/tournaments/[id]/swt-import on real Postgres (guard mocked):
 * create from a round-1 file, update with round 2, the confirmations of a
 * tournament made by hand, a refused file and a file older than the
 * tournament leave every row as it was, the BEFORE_SWT_OVERWRITE backup and
 * the audit rows are written. RUN_INTEGRATION=1 with a throwaway DATABASE_URL.
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const user = { id: "" };
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: user.id } } })),
  requireConfigPermission: vi.fn(async () => null),
}));

import { db } from "@/lib/db";
import { persistTrfImportInput } from "@/lib/ingest/persist";
import { sha256Bytes } from "@/lib/ingest/hash";
import { buildIndividual, parseIncoming, sp } from "@/lib/ingest/__tests__/swt-spec";
import { POST } from "../route";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-swt-route-${Date.now()}`;
const ids: string[] = [];

function post(id: string, bytes: Uint8Array, query = "") {
  const fd = new FormData();
  fd.set("file", new Blob([bytes as Uint8Array<ArrayBuffer>]), "t.swt");
  return POST(new Request(`http://localhost/api/tournaments/${id}/swt-import${query}`, { method: "POST", body: fd }), {
    params: Promise.resolve({ id }),
  });
}

async function rows(id: string) {
  return {
    players: await db.player.findMany({ where: { tournamentId: id }, orderBy: { id: "asc" } }),
    rounds: await db.round.findMany({ where: { tournamentId: id }, orderBy: { id: "asc" }, include: { pairings: true } }),
    tournament: await db.tournament.findUniqueOrThrow({ where: { id } }),
  };
}

const four = [sp("Anders", { fideId: "100001" }), sp("Berger", { fideId: "100002" }), sp("Conrad"), sp("Decker")];
const r1 = { games: [{ w: "Anders", b: "Berger", r: "1-0" as const }, { w: "Conrad", b: "Decker", r: "½" as const }] };
const r2 = { games: [{ w: "Berger", b: "Conrad", r: "1-0" as const }, { w: "Decker", b: "Anders", r: "0-1" as const }] };
const fileR1 = buildIndividual({ players: four, rounds: [r1], planned: 5 });
const fileR2 = buildIndividual({ players: four, rounds: [r1, r2], planned: 5 });

describe.skipIf(!haveDb)("POST /api/tournaments/[id]/swt-import (real DB)", () => {
  beforeAll(async () => {
    user.id = (await db.user.create({ data: { email: `${RUN}@example.invalid`, name: RUN } })).id;
  });
  afterAll(async () => {
    await db.round.deleteMany({ where: { tournamentId: { in: ids } } });
    await db.tournament.deleteMany({ where: { id: { in: ids } } });
    await db.user.deleteMany({ where: { id: user.id } });
  });

  it("a mirror: round 2 is taken without a question, backup and audit written; the same file again is unchanged", async () => {
    const { id } = await persistTrfImportInput(parseIncoming(fileR1).input as never, {
      createdById: user.id,
      externalSource: "MANUAL_UPLOAD",
      sourceContentHash: sha256Bytes(fileR1),
    });
    ids.push(id);
    const before = await db.player.findMany({ where: { tournamentId: id } });

    const preview = await post(id, fileR2, "?preview=1");
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ preview: true, unchanged: false, confirmations: [], report: { rounds: { added: [2] } } });
    expect(await db.round.count({ where: { tournamentId: id } })).toBe(1);

    const res = await post(id, fileR2);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ id, unchanged: false });
    expect(await db.round.count({ where: { tournamentId: id } })).toBe(2);
    const after = await db.player.findMany({ where: { tournamentId: id } });
    expect(after.map((p) => p.id).sort()).toEqual(before.map((p) => p.id).sort());
    const backup = await db.tournamentBackup.findUniqueOrThrow({ where: { id: body.backupId } });
    expect(backup.trigger).toBe("BEFORE_SWT_OVERWRITE");
    const audit = await db.tournamentAuditEvent.findMany({ where: { tournamentId: id, type: "TOURNAMENT_RESTORED" } });
    expect(audit).toHaveLength(1);

    const again = await (await post(id, fileR2)).json();
    expect(again).toMatchObject({ unchanged: true });
    expect(await db.tournamentBackup.count({ where: { tournamentId: id, trigger: "BEFORE_SWT_OVERWRITE" } })).toBe(1);

    // An older file (round 1 only) asks first; unacknowledged, nothing changes.
    const snapshot = await rows(id);
    const behind = await post(id, fileR1);
    expect(behind.status).toBe(409);
    expect((await behind.json()).code).toBe("SWT_OVERWRITE_FILE_BEHIND");
    expect(await rows(id)).toEqual(snapshot);
    expect((await post(id, fileR1, "?ack=SWT_OVERWRITE_FILE_BEHIND")).status).toBe(200);
    expect(await db.round.count({ where: { tournamentId: id } })).toBe(1);
  });

  it("a tournament made by hand asks SWT_OVERWRITE first; an ambiguous file and an unreadable one leave it as it was", async () => {
    const t = await db.tournament.create({
      data: { name: `${RUN} hand`, publicSlug: `${RUN}-hand`, type: "SWISS", rounds: 5, createdById: user.id },
    });
    ids.push(t.id);
    await db.player.create({ data: { tournamentId: t.id, name: "Anders,Crafted", fideId: "100001", startingRank: 1 } });
    const snapshot = await rows(t.id);

    const asked = await post(t.id, fileR1);
    expect(asked.status).toBe(409);
    expect(await asked.json()).toMatchObject({ code: "SWT_OVERWRITE", block: { overridable: true } });
    expect(await rows(t.id)).toEqual(snapshot);

    const twins = buildIndividual({ players: [...four, sp("Anders2", { fideId: "100001" })], rounds: [r1] });
    const ambiguous = await post(t.id, twins, "?ack=SWT_OVERWRITE");
    expect(ambiguous.status).toBe(409);
    const body = await ambiguous.json();
    expect(body).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS", block: { overridable: false } });
    expect(body.rows).toHaveLength(2);
    expect(await rows(t.id)).toEqual(snapshot);

    const unreadable = await post(t.id, new TextEncoder().encode("hello"), "?ack=SWT_OVERWRITE");
    expect(unreadable.status).toBe(400);
    expect(await unreadable.json()).toMatchObject({ code: "TOO_SHORT" });
    expect(await rows(t.id)).toEqual(snapshot);
    expect(await db.tournamentBackup.count({ where: { tournamentId: t.id } })).toBe(0);

    const done = await post(t.id, fileR1, "?ack=SWT_OVERWRITE");
    expect(done.status).toBe(200);
    const t2 = await db.tournament.findUniqueOrThrow({ where: { id: t.id } });
    expect(t2).toMatchObject({ externalSource: "MANUAL_UPLOAD", externalRef: null, sourceContentHash: sha256Bytes(fileR1) });
    expect(await db.player.count({ where: { tournamentId: t.id } })).toBe(4);
    expect(await db.tournamentAuditEvent.count({ where: { tournamentId: t.id, type: "BLOCK_OVERRIDDEN" } })).toBe(1);
  });
});
