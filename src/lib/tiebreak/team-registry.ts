import type { TiebreakType } from "@/generated/prisma/client";
import type { TeamTiebreakFn } from "./team-types";
import {
  calculateTeamMatchPoints,
  calculateTeamGamePoints,
  calculateTeamBuchholz,
  calculateTeamSonnebornBerger,
  calculateTeamDirectEncounter,
} from "./team-tiebreaks";
import { calculateTeamBerlin } from "./team-berlin";

export const teamTiebreakRegistry: Partial<Record<TiebreakType, TeamTiebreakFn>> = {
  TEAM_MATCH_POINTS: calculateTeamMatchPoints,
  TEAM_GAME_POINTS: calculateTeamGamePoints,
  TEAM_BUCHHOLZ: calculateTeamBuchholz,
  TEAM_SONNEBORN_BERGER: calculateTeamSonnebornBerger,
  TEAM_DIRECT_ENCOUNTER: calculateTeamDirectEncounter,
  TEAM_BERLIN: calculateTeamBerlin,
};
