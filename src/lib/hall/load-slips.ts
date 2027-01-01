/** What the slips of a round print (`slips.ts`), for all seven tournament types. */
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT, encounterConfigOfRound } from "@/lib/encounter/config";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { boardWhiteIsHome } from "@/lib/pairing/team-score";
import type { StageRoundLabelData } from "@/lib/stages/round-label";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { isSystem } from "@/lib/tournament-types";
import { compareWamGroupNames } from "@/lib/wam/group-order";
import { sectionOfGame } from "@/lib/match-format/sections";
import { slipsOf, type Slip, type SlipFormat, type SlipRow } from "./slips";

export interface PrintSlips {
  round: number;
  roundLabel: StageRoundLabelData | null;
  rounds: number[];
  slips: Slip[];
}

const GAME_SELECT = {
  orderBy: { boardNumber: "asc" },
  select: {
    boardNumber: true,
    whitePlayer: { select: { id: true, name: true, group: true } },
    blackPlayer: { select: { id: true, name: true } },
  },
} as const;

const FORMAT = { gameFormat: true, gameTimeControl: true, gameWeight: true } as const;
const formatOf = (row: { gameFormat: SlipFormat["format"] | null; gameTimeControl: string | null; gameWeight: number | null }) =>
  row.gameFormat ? [{ format: row.gameFormat, timeControl: row.gameTimeControl, weight: row.gameWeight }] : undefined;

const TEAM = { select: { name: true, members: { select: { playerId: true } } } } as const;
const roster = (team: { members: { playerId: string }[] } | null) => new Set(team?.members.map((m) => m.playerId));

/** The round's slips (default: the current round); null = no round is paired. */
export async function loadPrintSlips(tournamentId: string, round?: number): Promise<PrintSlips | null> {
  const [snapshot, rounds, tournament] = await Promise.all([
    getPairingsSnapshot(tournamentId, round, { everyStage: true }),
    db.round.findMany({
      where: { tournamentId, status: { in: ["PAIRED", "IN_PROGRESS", "COMPLETED"] } },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true },
    }),
    db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { type: true, ...ENCOUNTER_SELECT } }),
  ]);
  if (snapshot.variant === "empty") return null;
  const loaded = await db.round.findUniqueOrThrow({
    where: { tournamentId_roundNumber: { tournamentId, roundNumber: snapshot.round } },
    include: {
      stage: { select: { pairingSystem: true } },
      pairings: { ...GAME_SELECT, select: { ...GAME_SELECT.select, ...FORMAT } },
      teamPairings: {
        orderBy: TEAM_MATCH_ORDER,
        select: { ...FORMAT, homeTeam: TEAM, awayTeam: TEAM, boardPairings: { ...GAME_SELECT, select: { ...GAME_SELECT.select, whitePlayerId: true, blackPlayerId: true, whiteIsHome: true } } },
      },
    },
  });
  const encounter = encounterConfigOfRound(tournament, { pairingSystem: loaded.pairingSystem, stagePairingSystem: loaded.stage?.pairingSystem, koRoundIndex: loaded.koRoundIndex });
  const games = encounter?.games ?? 1;
  const encounterFormats = encounter?.sections ? Array.from({ length: games }, (_, i) => sectionOfGame(encounter.sections, i + 1)) : undefined;
  const grouped = isSystem(loaded.stage?.pairingSystem ?? tournament.type, "WAM");
  const rows: SlipRow[] =
    loaded.teamPairings.length > 0
      ? loaded.teamPairings.flatMap((match) =>
          // The home team stands on the left at every board of its match.
          match.boardPairings.map((p): SlipRow => ({ board: p.boardNumber, white: p.whitePlayer, black: p.blackPlayer, games: 1, formats: formatOf(match), blackLeft: !boardWhiteIsHome(p, roster(match.homeTeam), roster(match.awayTeam)), group: match.awayTeam ? `${match.homeTeam.name} – ${match.awayTeam.name}` : null })),
        )
      : loaded.pairings.map((p): SlipRow => ({ board: p.boardNumber, white: p.whitePlayer, black: p.blackPlayer, games, formats: encounterFormats ?? formatOf(p), group: grouped ? p.whitePlayer.group : null }));
  if (grouped) rows.sort((a, b) => compareWamGroupNames(a.group ?? "", b.group ?? "") || a.board - b.board);
  return { round: snapshot.round, roundLabel: snapshot.stageRoundLabel ?? null, rounds: rounds.map((r) => r.roundNumber), slips: slipsOf(rows) };
}
