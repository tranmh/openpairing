/**
 * POST /api/tournaments/[id]/swt-import without a database: the planner is
 * real, the tournament is the planner's view of a fresh import
 * (`createdState`), the sink is mocked. The real-DB twin is
 * route.integration.test.ts.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/backup", () => ({ createRestoreSafetyBackup: vi.fn(async () => "backup-1") }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })) }));
vi.mock("@/lib/ingest/overwrite", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ingest/overwrite")>()),
  loadOverwriteCurrent: vi.fn(),
  overwriteTournamentFromSwt: vi.fn(),
}));

import { createRestoreSafetyBackup } from "@/lib/backup";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { loadOverwriteCurrent, overwriteTournamentFromSwt } from "@/lib/ingest/overwrite";
import { planSwtOverwrite } from "@/lib/ingest/overwrite-plan";
import { SwtOverwriteMappingError } from "@/lib/ingest/overwrite-rows";
import { buildIndividual, createdState, parseIncoming, sp } from "@/lib/ingest/__tests__/swt-spec";
import { SWT_MAX_FILE_BYTES } from "@/lib/validations/swt-import";
import { POST } from "../route";

const four = [sp("Anders", { fideId: "1" }), sp("Berger"), sp("Conrad"), sp("Decker")];
const r1 = { games: [{ w: "Anders", b: "Berger", r: "1-0" as const }, { w: "Conrad", b: "Decker", r: "½" as const }] };
const fileR1 = buildIndividual({ players: four, rounds: [r1], planned: 5 });
const fileR2 = buildIndividual({
  players: four,
  rounds: [r1, { games: [{ w: "Berger", b: "Conrad", r: "open" as const }, { w: "Decker", b: "Anders", r: "open" as const }] }],
  planned: 5,
});

function post(bytes: Uint8Array, query = "", fields: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("file", new Blob([bytes as Uint8Array<ArrayBuffer>]), "t.swt");
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return POST(new Request(`http://localhost/api/tournaments/t1/swt-import${query}`, { method: "POST", body: fd }), {
    params: Promise.resolve({ id: "t1" }),
  });
}

const settings = { boardCount: 1, pointsForBye: 1, rrHostPlayerId: null };

function hereIs(bytes: Uint8Array, patch: (c: ReturnType<typeof createdState>) => void = () => undefined) {
  const current = createdState(parseIncoming(bytes));
  patch(current);
  vi.mocked(loadOverwriteCurrent).mockResolvedValue({ current, settings });
  return current;
}

beforeEach(() => {
  vi.mocked(overwriteTournamentFromSwt).mockReset();
  vi.mocked(createRestoreSafetyBackup).mockClear();
  vi.mocked(overwriteTournamentFromSwt).mockImplementation(async (_id, incoming, options) => {
    const plan = planSwtOverwrite((await vi.mocked(loadOverwriteCurrent).mock.results.at(-1)!.value)!.current, incoming);
    if (!plan.ok) throw new Error("refused");
    await options.confirm(plan);
    return { plan, unchanged: false, status: plan.write.status };
  });
});

describe("POST /api/tournaments/[id]/swt-import", () => {
  test("the guard answers first", async () => {
    vi.mocked(requireTournamentAccess).mockResolvedValueOnce({ error: new Response(null, { status: 403 }) } as never);
    expect((await post(fileR1)).status).toBe(403);
  });

  test("400 missing file, 413 over the cap", async () => {
    const res = await POST(new Request("http://localhost/x", { method: "POST", body: new FormData() }), {
      params: Promise.resolve({ id: "t1" }),
    });
    expect(res.status).toBe(400);
    expect((await post(new Uint8Array(SWT_MAX_FILE_BYTES + 1))).status).toBe(413);
  });

  test("400 explained for a file the decoder refuses; nothing loaded, nothing written", async () => {
    vi.mocked(loadOverwriteCurrent).mockClear();
    const res = await post(new TextEncoder().encode("not a SwissChess file"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toMatchObject({
      code: "TOO_SHORT",
      reason: "swtExplain.reason.TOO_SHORT",
      expected: "swtExplain.expected.layout",
      whatToDo: "swtExplain.whatToDo.layout",
      details: { code: "TOO_SHORT" },
    });
    expect(loadOverwriteCurrent).not.toHaveBeenCalled();
    expect(overwriteTournamentFromSwt).not.toHaveBeenCalled();
  });

  test("preview: the report and the confirmations, nothing written", async () => {
    hereIs(fileR1, (c) => (c.tournament.externalSource = null));
    const res = await post(fileR2, "?preview=1");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ preview: true, unchanged: false, report: { rounds: { added: [2] } } });
    expect(body.confirmations.map((c: { code: string }) => c.code)).toEqual(["SWT_OVERWRITE"]);
    expect(createRestoreSafetyBackup).not.toHaveBeenCalled();
    expect(overwriteTournamentFromSwt).not.toHaveBeenCalled();
  });

  test("the same file again: 200 unchanged, no backup, no write", async () => {
    hereIs(fileR1);
    const body = await (await post(fileR1)).json();
    expect(body).toMatchObject({ unchanged: true });
    expect(createRestoreSafetyBackup).not.toHaveBeenCalled();
    expect(overwriteTournamentFromSwt).not.toHaveBeenCalled();
  });

  test("a confirmation not given: the class-i 409, nothing written; given: backup, then the write", async () => {
    hereIs(fileR1, (c) => (c.tournament.externalSource = null));
    const asked = await post(fileR2);
    expect(asked.status).toBe(409);
    const body = await asked.json();
    expect(body).toMatchObject({ code: "SWT_OVERWRITE", block: { overridable: true, ack: "SWT_OVERWRITE" } });
    expect(body.report.counts).toBeDefined();
    expect(createRestoreSafetyBackup).not.toHaveBeenCalled();

    const done = await post(fileR2, "?ack=SWT_OVERWRITE");
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ id: "t1", unchanged: false, backupId: "backup-1" });
    expect(createRestoreSafetyBackup).toHaveBeenCalledWith("t1", "BEFORE_SWT_OVERWRITE");

    // The form field `acknowledge` works too.
    expect((await post(fileR2, "", { acknowledge: "SWT_OVERWRITE" })).status).toBe(200);
  });

  test("a mirror takes the next round without a question", async () => {
    hereIs(fileR1);
    expect((await post(fileR2)).status).toBe(200);
  });

  test("an ambiguous file: the class-ii 409 naming the rows, the file expected and what to do", async () => {
    hereIs(fileR1);
    const twins = buildIndividual({ players: [...four, sp("Anders2", { fideId: "1" })], rounds: [r1] });
    const res = await post(twins, "?ack=SWT_OVERWRITE");
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toMatchObject({
      code: "SWT_OVERWRITE_AMBIGUOUS",
      block: { overridable: false, reason: "blocks.reason.SWT_OVERWRITE_AMBIGUOUS" },
      expected: "swtExplain.overwrite.expected.SWT_OVERWRITE_AMBIGUOUS",
      whatToDo: "swtExplain.overwrite.whatToDo.SWT_OVERWRITE_AMBIGUOUS",
    });
    expect(body.rows).toHaveLength(2);
    expect(body.refusals[0]).toMatchObject({ variant: "duplicateIdInFile" });
    expect(body.block.workarounds.map((w: { id: string }) => w.id)).toEqual(["importSwtAsNewTournament"]);
    expect(overwriteTournamentFromSwt).not.toHaveBeenCalled();
  });

  test("a confirmation only the locked rows show is asked and rolls back (the sink's confirm throws)", async () => {
    hereIs(fileR1);
    vi.mocked(overwriteTournamentFromSwt).mockImplementationOnce(async (_id, incoming, options) => {
      const locked = createdState(parseIncoming(fileR1));
      locked.tournament.status = "COMPLETED";
      const plan = planSwtOverwrite(locked, incoming);
      if (!plan.ok) throw new Error("refused");
      await options.confirm(plan);
      throw new Error("not reached");
    });
    const res = await post(fileR2);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("SWT_OVERWRITE_COMPLETED");
  });

  test("a reference of the file the write cannot resolve: a 5xx through route(), never a silent success", async () => {
    hereIs(fileR1);
    vi.mocked(overwriteTournamentFromSwt).mockRejectedValueOnce(
      new SwtOverwriteMappingError({ round: 2, board: 1, pairingNumber: 3 }, "pairing number 3 (white) has no player here"),
    );
    const res = await post(fileR2);
    expect(res.status).toBe(500);
    expect((await res.json()).unchanged).toBeUndefined();
  });
});
