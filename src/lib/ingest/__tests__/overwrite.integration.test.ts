/**
 * The SWT overwrite sink on real Postgres (docs/plans/jonas-swt-overwrite-
 * remarks-age-class.md, A3 / A7). The oracle of every step: the tournament
 * after `overwriteTournamentFromSwt(file)` equals a fresh import of the same
 * file apart from ids, and every player the planner matched keeps its id
 * (with it its account link, check-in and registration). A refused step and
 * a failure after the writes leave the database exactly as it was.
 *
 * Runs only under RUN_INTEGRATION=1 with a throwaway DATABASE_URL
 * (src/app/api/CLAUDE.md, "Integration tests").
 */
import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSwt } from "@/lib/parsers/swt";
import { db } from "@/lib/db";
import { ensureImplicitStage } from "@/lib/stages/ensure-stage";
import { persistTrfImportInput } from "../persist";
import { persistTeamImportInput } from "../persist-team";
import { overwriteTournamentFromSwt, SwtOverwriteRefusedError } from "../overwrite";
import type { OverwriteIncoming } from "../overwrite-plan";
import { sha256Bytes } from "../hash";
import { buildIndividual, buildTeam, parseIncoming, sp, type IndividualSpec, type TeamSpecFile } from "./swt-spec";
import { individualSequence, teamSequence } from "./swt-sequence";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-swt-overwrite-${Date.now()}`;
const user = { id: "" };
const tournamentIds: string[] = [];

async function create(incoming: OverwriteIncoming, bytes: Uint8Array): Promise<string> {
  const ctx = { createdById: user.id, externalSource: "MANUAL_UPLOAD" as const, sourceContentHash: sha256Bytes(bytes) };
  const { id } =
    incoming.kind === "team"
      ? await persistTeamImportInput(incoming.input, ctx)
      : await persistTrfImportInput(incoming.input, ctx);
  tournamentIds.push(id);
  const t = await db.tournament.findUniqueOrThrow({ where: { id } });
  await ensureImplicitStage(t);
  return id;
}

const noConfirm = () => undefined;

async function overwrite(id: string, bytes: Uint8Array, opts: Partial<Parameters<typeof overwriteTournamentFromSwt>[2]> = {}) {
  return overwriteTournamentFromSwt(id, parseIncoming(bytes), {
    sourceContentHash: sha256Bytes(bytes),
    confirm: noConfirm,
    ...opts,
  });
}

/** Everything the file decides, ids replaced by starting ranks. */
async function mirror(id: string) {
  const t = await db.tournament.findUniqueOrThrow({
    where: { id },
    select: { rounds: true, status: true, externalSource: true, sourceContentHash: true },
  });
  const players = await db.player.findMany({ where: { tournamentId: id }, orderBy: { startingRank: "asc" } });
  const rank = new Map(players.map((p) => [p.id, p.startingRank]));
  const teams = await db.team.findMany({
    where: { tournamentId: id },
    orderBy: { startingRank: "asc" },
    include: { members: { orderBy: { boardNumber: "asc" } } },
  });
  const teamRank = new Map(teams.map((x) => [x.id, x.startingRank]));
  const rounds = await db.round.findMany({
    where: { tournamentId: id },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: { orderBy: { boardNumber: "asc" } },
      teamPairings: { orderBy: { matchNumber: "asc" }, include: { boardPairings: { orderBy: { boardNumber: "asc" } } } },
    },
  });
  const stages = await db.stage.findMany({
    where: { tournamentId: id },
    include: { slots: { orderBy: { seed: "asc" } } },
  });
  return {
    tournament: { rounds: t.rounds, status: t.status, externalSource: t.externalSource, hash: t.sourceContentHash },
    players: players.map((p) => ({
      name: p.name,
      ratingNational: p.ratingNational,
      ratingInternational: p.ratingInternational,
      club: p.club,
      fideId: p.fideId,
      pkz: p.pkz,
      nationalId: p.nationalId,
      federation: p.federation,
      sex: p.sex,
      birthDate: p.birthDate?.toISOString() ?? null,
      startingRank: p.startingRank,
      active: p.active,
    })),
    teams: teams.map((x) => ({ name: x.name, startingRank: x.startingRank, members: x.members.map((m) => rank.get(m.playerId)) })),
    rounds: rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: r.status,
      stage: r.stageId === null ? null : "stage",
      pairings: r.pairings.map((p) => ({
        board: p.boardNumber,
        white: rank.get(p.whitePlayerId),
        black: p.blackPlayerId === null ? null : rank.get(p.blackPlayerId),
        result: p.result,
        isManual: p.isManual,
      })),
      matches: r.teamPairings.map((m) => ({
        home: teamRank.get(m.homeTeamId),
        away: m.awayTeamId === null ? null : teamRank.get(m.awayTeamId),
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        matchNumber: m.matchNumber,
        boards: m.boardPairings.map((b) => ({
          board: b.boardNumber,
          white: rank.get(b.whitePlayerId),
          black: b.blackPlayerId === null ? null : rank.get(b.blackPlayerId),
          result: b.result,
          whiteIsHome: b.whiteIsHome,
        })),
      })),
    })),
    stages: stages.map((s) => ({
      rounds: s.rounds,
      status: s.status,
      pairingSystem: s.pairingSystem,
      slots: s.slots.map((x) => ({ seed: x.seed, entrant: x.playerId ? rank.get(x.playerId) : teamRank.get(x.teamId!) })),
    })),
  };
}

/** Every row of the tournament with its id: "unchanged" means byte for byte. */
async function rawState(id: string) {
  return {
    tournament: await db.tournament.findUniqueOrThrow({ where: { id } }),
    players: await db.player.findMany({ where: { tournamentId: id }, orderBy: { id: "asc" } }),
    teams: await db.team.findMany({ where: { tournamentId: id }, orderBy: { id: "asc" }, include: { members: true } }),
    rounds: await db.round.findMany({
      where: { tournamentId: id },
      orderBy: { id: "asc" },
      include: { pairings: true, teamPairings: { include: { boardPairings: true } } },
    }),
    stages: await db.stage.findMany({ where: { tournamentId: id }, include: { slots: true } }),
    checkIns: await db.checkIn.findMany({ where: { tournamentId: id } }),
  };
}

/** The oracle: overwrite result vs a fresh import of the same bytes. */
async function expectMirrorOf(id: string, bytes: Uint8Array, label: string) {
  const fresh = await create(parseIncoming(bytes), bytes);
  expect(await mirror(id), label).toEqual(await mirror(fresh));
}

describe.skipIf(!haveDb)("SWT overwrite sink (real DB)", () => {
  beforeAll(async () => {
    user.id = (await db.user.create({ data: { email: `${RUN}@example.invalid`, name: RUN } })).id;
  });
  afterAll(async () => {
    // Team matches restrict their teams: rounds first.
    await db.round.deleteMany({ where: { tournamentId: { in: tournamentIds } } });
    await db.tournament.deleteMany({ where: { id: { in: tournamentIds } } });
    await db.user.deleteMany({ where: { id: user.id } });
  });

  const anders = sp("Anders", { fideId: "100001" });
  const berger = sp("Berger", { dsbId: "D2" });
  const conrad = sp("Conrad", { birth: "02.03.1990" });
  const decker = sp("Decker");
  const round1: IndividualSpec["rounds"][number] = {
    games: [
      { w: "Anders", b: "Berger", r: "1-0" },
      { w: "Conrad", b: "Decker", r: "½" },
    ],
  };

  it("keeps matched ids and the links of a row; follows the file; leaves the tournament's own settings", async () => {
    const first = buildIndividual({ players: [anders, berger, conrad, decker], rounds: [round1], planned: 5 });
    const id = await create(parseIncoming(first), first);
    const before = await db.player.findMany({ where: { tournamentId: id } });
    const idOf = (name: string) => before.find((p) => p.name.startsWith(name))!.id;
    await db.player.update({ where: { id: idOf("Anders") }, data: { userId: user.id, email: "a@example.invalid", title: "FM" } });
    await db.checkIn.create({ data: { playerId: idOf("Berger"), tournamentId: id, method: "ARBITER" } });
    await db.registration.create({
      data: { tournamentId: id, playerId: idOf("Conrad"), email: "c@example.invalid", status: "APPROVED", playerData: {} },
    });
    await db.tournament.update({ where: { id }, data: { visibility: "DRAFT", name: `${RUN} renamed` } });
    await db.tiebreakConfig.deleteMany({ where: { tournamentId: id } });
    await db.tiebreakConfig.create({ data: { tournamentId: id, tiebreakType: "BUCHHOLZ", priority: 1 } });

    // Round 2 paired, a late entrant inserted at place 2, Decker withdrawn, Berger renamed.
    const emil = sp("Emil", { fideId: "100005" });
    const second = buildIndividual({
      players: [anders, emil, { ...berger, name: "Bergmann,Crafted" }, conrad, { ...decker, withdrawn: true }],
      rounds: [
        round1,
        { games: [{ w: "Berger", b: "Anders", r: "open" }, { w: "Emil", b: "Conrad", r: "1-0" }], byes: [{ p: "Decker", kind: "zero" }] },
      ],
      planned: 5,
    });
    const result = await overwrite(id, second);
    expect(result.unchanged).toBe(false);
    expect(result.plan.report.counts).toMatchObject({ kept: 4, added: 1, removed: 0 });

    const after = await db.player.findMany({ where: { tournamentId: id } });
    for (const name of ["Anders", "Conrad", "Decker"]) expect(after.find((p) => p.name.startsWith(name))!.id).toBe(idOf(name));
    expect(after.find((p) => p.name === "Bergmann,Crafted")!.id).toBe(idOf("Berger"));
    const a = after.find((p) => p.id === idOf("Anders"))!;
    expect(a).toMatchObject({ userId: user.id, email: "a@example.invalid", title: "FM" });
    expect(await db.checkIn.count({ where: { playerId: idOf("Berger") } })).toBe(1);
    expect(await db.registration.count({ where: { playerId: idOf("Conrad") } })).toBe(1);
    const t = await db.tournament.findUniqueOrThrow({ where: { id }, include: { tiebreakConfigs: true } });
    expect(t).toMatchObject({ visibility: "DRAFT", name: `${RUN} renamed`, externalRef: null, externalSource: "MANUAL_UPLOAD" });
    expect(t.sourceContentHash).toBe(sha256Bytes(second));
    expect(t.tiebreakConfigs.map((c) => c.tiebreakType)).toEqual(["BUCHHOLZ"]);
    await expectMirrorOf(id, second, "after round 2");

    // The same file again: nothing written (updatedAt unchanged).
    const stamp = (await db.tournament.findUniqueOrThrow({ where: { id } })).updatedAt;
    expect((await overwrite(id, second)).unchanged).toBe(true);
    expect((await db.tournament.findUniqueOrThrow({ where: { id } })).updatedAt).toEqual(stamp);
  });

  it("a refused file (ambiguous) and a failure after the writes leave every row as it was", async () => {
    const first = buildIndividual({ players: [anders, berger, conrad, decker], rounds: [round1], planned: 5 });
    const id = await create(parseIncoming(first), first);
    const before = await rawState(id);

    const twins = buildIndividual({ players: [anders, berger, conrad, decker, { ...sp("Anders2"), fideId: "100001" }], rounds: [round1] });
    await expect(overwrite(id, twins)).rejects.toBeInstanceOf(SwtOverwriteRefusedError);
    expect(await rawState(id)).toEqual(before);

    const next = buildIndividual({
      players: [anders, berger, conrad, decker, sp("Emil")],
      rounds: [round1, { games: [{ w: "Berger", b: "Conrad", r: "1-0" }], byes: [{ p: "Emil", kind: "full" }] }],
    });
    await expect(
      overwrite(id, next, {
        afterWrite: async () => {
          throw new Error("injected failure after the writes");
        },
      }),
    ).rejects.toThrow("injected failure");
    expect(await rawState(id)).toEqual(before);

    // A confirmation the caller does not accept ends the same way.
    await expect(
      overwrite(id, next, {
        confirm: () => {
          throw new Error("not acknowledged");
        },
      }),
    ).rejects.toThrow("not acknowledged");
    expect(await rawState(id)).toEqual(before);
  });

  it("an overwrite of a tournament made by hand (no stage yet, other ids) becomes the file's mirror", async () => {
    const t = await db.tournament.create({
      data: { name: `${RUN} by hand`, publicSlug: `${RUN}-hand`, type: "SWISS", rounds: 7, createdById: user.id },
    });
    tournamentIds.push(t.id);
    const kept = await db.player.create({ data: { tournamentId: t.id, name: "Anders,Crafted", fideId: "100001", startingRank: 3 } });
    await db.player.create({ data: { tournamentId: t.id, name: "Zander,Crafted", startingRank: 1 } });
    const bytes = buildIndividual({ players: [anders, berger, conrad, decker], rounds: [round1], planned: 5 });
    const result = await overwrite(t.id, bytes);
    expect(result.plan.report.counts).toMatchObject({ kept: 1, added: 3, removed: 1 });
    expect((await db.player.findFirstOrThrow({ where: { tournamentId: t.id, fideId: "100001" } })).id).toBe(kept.id);
    await expectMirrorOf(t.id, bytes, "hand-made → mirror");
  });

  it("two overwrites at once serialize: the result is the mirror of one of the two files", async () => {
    const first = buildIndividual({ players: [anders, berger, conrad, decker], rounds: [round1], planned: 5 });
    const id = await create(parseIncoming(first), first);
    const a = buildIndividual({ players: [anders, berger, conrad, decker], rounds: [round1, { games: [{ w: "Berger", b: "Anders", r: "1-0" }, { w: "Decker", b: "Conrad", r: "0-1" }] }], planned: 5 });
    const b = buildIndividual({ players: [anders, berger, conrad, decker, sp("Emil")], rounds: [round1], planned: 5 });
    const outcomes = await Promise.allSettled([overwrite(id, a), overwrite(id, b)]);
    expect(outcomes.every((o) => o.status === "fulfilled")).toBe(true);
    const now = await mirror(id);
    const hash = now.tournament.hash;
    expect([sha256Bytes(a), sha256Bytes(b)]).toContain(hash);
    await expectMirrorOf(id, hash === sha256Bytes(a) ? a : b, "the last writer");
  });

  for (const seed of [21, 22]) {
    it(`generated individual sequence, seed ${seed}: every step mirrors the file, matched ids stay`, async () => {
      const steps = individualSequence(seed, 14);
      const firstBytes = buildIndividual(steps[0].spec);
      const id = await create(parseIncoming(firstBytes), firstBytes);
      const idOfKey = async (keys: string[]) => {
        const rows = await db.player.findMany({ where: { tournamentId: id }, orderBy: { startingRank: "asc" } });
        return new Map(keys.map((k, i) => [k, rows[i]?.id]));
      };
      let ids = await idOfKey(steps[0].spec.players.map((p) => p.key));
      for (const step of steps.slice(1)) {
        const bytes = buildIndividual(step.spec);
        await overwrite(id, bytes);
        const now = await idOfKey(step.spec.players.map((p) => p.key));
        for (const key of step.stable) expect(now.get(key), `${step.action}: ${key}`).toBe(ids.get(key));
        await expectMirrorOf(id, bytes, step.action);
        ids = now;
      }
    }, 120_000);
  }

  // Real SwissChess round backups (docs/tournaments/Schachturniere/, real names:
  // the comparison prints no rows, only whether it holds), uploaded one after
  // the other as an arbiter does after each round: late entries, withdrawals,
  // re-sorted starting lists, renamed entries, the opponents SwissChess did not
  // renumber (5. MJOT 2023 Blitzschach).
  const REAL = join(__dirname, "..", "..", "..", "..", "docs", "tournaments", "Schachturniere");
  const REAL_SERIES: [string, string][] = [
    ["Spilemesse 2027", "Messe Blitz"],
    ["Spilemesse 2027", "Messe Tandem 2"],
    ["Archiv/5. MJOT 2023", "5. MJOT 2023 Blitzschach"],
    ["Archiv/2 MJOT 2025 Tandem", "2 MJOT"],
    ["Archiv/Spielemesse/Samstag", "Blitz"],
    ["Vereinsjugenturnier 202627", "Vereinsjugendturnier 2026-27"],
  ];
  for (const [dir, base] of REAL_SERIES) {
    it.skipIf(!existsSync(join(REAL, dir)))(`real round backups ${dir}/${base}: every upload mirrors its file, matched ids stay`, async () => {
      const files = readdirSync(join(REAL, dir))
        .filter((f) => f.startsWith(`${base}.`) && /\.(R\d\d|SWT)$/i.test(f))
        .sort((a, b) => Number(/\.SWT$/i.test(a)) - Number(/\.SWT$/i.test(b)) || a.localeCompare(b));
      expect(files.length).toBeGreaterThan(2);
      let id: string | null = null;
      let uploads = 0;
      for (const f of files) {
        const bytes = new Uint8Array(readFileSync(join(REAL, dir, f)));
        if (!parseSwt(bytes).ok) continue;
        if (!id) {
          id = await create(parseIncoming(bytes), bytes);
          continue;
        }
        const result = await overwrite(id, bytes);
        uploads++;
        const rows = new Map((await db.player.findMany({ where: { tournamentId: id } })).map((p) => [p.id, p]));
        for (const [pn, pid] of result.plan.write.playerMap) {
          expect(rows.get(pid)?.startingRank, `${f}: no. ${pn} keeps its id`).toBeDefined();
        }
        const fresh = await create(parseIncoming(bytes), bytes);
        expect(JSON.stringify(await mirror(id)) === JSON.stringify(await mirror(fresh)), `${f}: overwrite == create`).toBe(true);
      }
      expect(uploads).toBeGreaterThan(1);
    }, 180_000);
  }

  it("final review M4: a league division's match facts are carried, what goes is named before anything is written", async () => {
    const T = (name: string, members: ReturnType<typeof sp>[]) => ({ key: name, name, members });
    const teamsSpec = [
      T("Rot", [sp("R1", { fideId: "5011" }), sp("R2", { fideId: "5012" })]),
      T("Blau", [sp("B1", { fideId: "5021" }), sp("B2", { fideId: "5022" })]),
      T("Grün", [sp("G1", { fideId: "5031" }), sp("G2", { fideId: "5032" })]),
      T("Weiß", [sp("W1", { fideId: "5041" }), sp("W2", { fideId: "5042" })]),
    ];
    const r1: TeamSpecFile["rounds"][number] = {
      matches: [
        { home: "Rot", away: "Blau", boards: [{ h: "R1", a: "B1", r: "1-0" }, { h: "R2", a: "B2", r: "½" }] },
        { home: "Grün", away: "Weiß", boards: [{ h: "G1", a: "W1", r: "0-1" }, { h: "G2", a: "W2", r: "1-0" }] },
      ],
    };
    const r2: TeamSpecFile["rounds"][number] = {
      matches: [
        { home: "Rot", away: "Grün", boards: [{ h: "R1", a: "G1", r: "1-0" }, { h: "R2", a: "G2", r: "1-0" }] },
        { home: "Blau", away: "Weiß", boards: [{ h: "B1", a: "W1", r: "1-0" }, { h: "B2", a: "W2", r: "1-0" }] },
      ],
    };
    const first = buildTeam({ teams: teamsSpec, boards: 2, planned: 3, rounds: [r1] });
    const id = await create(parseIncoming(first), first);
    const match = await db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId: id, roundNumber: 1 }, homeTeam: { name: "Rot" } } });
    const scheduledAt = new Date("2026-11-08T13:00:00Z");
    await db.teamPairing.update({ where: { id: match.id }, data: { scheduledAt, venueName: "Club hall", clubRemark: "Parking behind", directorRemark: "internal" } });
    await db.matchLineup.create({ data: { tournamentId: id, teamPairingId: match.id, side: "HOME", entries: [] } });

    const next = buildTeam({ teams: teamsSpec, boards: 2, planned: 3, rounds: [r1, r2] });
    let asked: string[] = [];
    await overwrite(id, next, {
      confirm: (plan) => {
        asked = plan.confirmations.map((c) => `${c.code}:${JSON.stringify(c.params)}`);
      },
    });
    expect(asked).toContain(`SWT_OVERWRITE_LEAGUE_DATA:${JSON.stringify({ facts: 1, lineups: 1, reports: 0, postponements: 0, teams: 0 })}`);
    const after = await db.teamPairing.findFirstOrThrow({ where: { round: { tournamentId: id, roundNumber: 1 }, homeTeam: { name: "Rot" } } });
    expect(after.id).not.toBe(match.id);
    expect(after).toMatchObject({ scheduledAt, venueName: "Club hall", clubRemark: "Parking behind", directorRemark: "internal" });
    expect(await db.matchLineup.count({ where: { tournamentId: id } })).toBe(0);
  }, 60_000);

  it("generated team sequence: every step mirrors the file, players and teams keep their ids", async () => {
    const steps = teamSequence(31, 10);
    const firstBytes = buildTeam(steps[0].spec);
    const id = await create(parseIncoming(firstBytes), firstBytes);
    const teamIds = new Map((await db.team.findMany({ where: { tournamentId: id } })).map((t) => [t.name, t.id]));
    for (const step of steps.slice(1)) {
      const bytes = buildTeam(step.spec as TeamSpecFile);
      await overwrite(id, bytes);
      for (const t of await db.team.findMany({ where: { tournamentId: id } })) expect(t.id, step.action).toBe(teamIds.get(t.name));
      await expectMirrorOf(id, bytes, step.action);
    }
  }, 120_000);
});
