import type { RegistrationData, ResultSubmissionData } from "./tournament-driver";

export interface PortalTeamRegistration {
  id: string;
  status: string;
  teamName: string;
  players: string[];
  rejectionNote: string | null;
  createdAt: string;
}

export interface PortalData {
  tournament: Record<string, unknown>;
  email: string;
  registrations: RegistrationData[];
  players: Record<string, unknown>[];
  currentRound?: Record<string, unknown> | null;
  pairings?: Record<string, unknown>[];
}

export interface PortalDriver {
  // Auth (simulates magic link cookie)
  authenticateAsPlayer(
    tournamentIdOrSlug: string,
    email: string,
    tournamentId?: string
  ): Promise<void>;

  // Registration
  submitRegistration(
    slugOrId: string,
    data: Record<string, unknown>
  ): Promise<RegistrationData>;

  // Team registration (captain side)
  submitTeamRegistration(
    slugOrId: string,
    data: Record<string, unknown>
  ): Promise<{ id: string; status: string; teamName: string }>;
  getTeamRegistrations(
    slugOrId: string
  ): Promise<{ teamRegistrations: PortalTeamRegistration[] }>;

  // Portal data
  getPortalData(slugOrId: string): Promise<PortalData>;

  // Check-in (player side)
  selfCheckIn(slugOrId: string, playerId: string): Promise<unknown>;

  // Result submission (player side)
  submitResult(
    slugOrId: string,
    pairingId: string,
    playerId: string,
    claimedResult: string
  ): Promise<ResultSubmissionData>;
  confirmResult(
    slugOrId: string,
    resultSubmissionId: string
  ): Promise<{ status: string }>;
  disputeResult(
    slugOrId: string,
    resultSubmissionId: string
  ): Promise<{ status: string }>;

  // Raw request
  rawRequest(
    method: string,
    path: string,
    data?: unknown
  ): Promise<{ status: number; body: unknown }>;
}
