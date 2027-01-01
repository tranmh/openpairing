import type { Prisma, PrismaClient } from "@/generated/prisma/client";

/**
 * May somebody register now? The one rule for the tournament page, the
 * register page and every registration route (docs/plans/self-registration-v2.md).
 */
export type RegistrationState = "open" | "finished" | "started" | "stage" | "closed" | "deadline" | "full";

export interface RegistrationSettings {
  status: string;
  registrationOpen: boolean;
  registrationDeadline: Date | null;
  registrationMaxPlayers?: number | null;
  /** `loadStageLock`: a further stage has begun, or this is one. */
  stageLock?: boolean;
}

/** `entrants`: the players and open registrations so far; `adding`: how many more. */
export function registrationState(t: RegistrationSettings, entrants: number, now = new Date(), adding = 1): RegistrationState {
  if (t.stageLock) return "stage";
  if (t.status === "COMPLETED") return "finished";
  if (t.status !== "SETUP") return "started";
  if (!t.registrationOpen) return "closed";
  if (t.registrationDeadline && now > t.registrationDeadline) return "deadline";
  if (t.registrationMaxPlayers != null && entrants + adding > t.registrationMaxPlayers) return "full";
  return "open";
}

/** Whoever registered may still change or withdraw: until the deadline or the start. A full field does not matter. */
export const mayChangeRegistration = (t: RegistrationSettings, now = new Date()) => registrationState({ ...t, registrationMaxPlayers: null }, 0, now) === "open";

type Reader = Pick<PrismaClient | Prisma.TransactionClient, "player" | "registration" | "teamRegistration">;

/**
 * Registration is over for good: a further stage has a paired round. A further
 * stage itself takes no registrations at all, its entrants come from the
 * stage before (docs/plans/one-tournament-stages-weights-profile.md, 1.5).
 */
export async function loadStageLock(client: Pick<PrismaClient | Prisma.TransactionClient, "tournamentFollowUp">, tournamentId: string): Promise<boolean> {
  return (await client.tournamentFollowUp.count({ where: { OR: [{ targetId: tournamentId }, { mainId: tournamentId, target: { roundsList: { some: { status: { not: "PENDING" } } } } }] } })) > 0;
}

/** Active players plus registrations not decided yet; counted only when the tournament has a limit. */
export async function countEntrants(client: Reader, t: { id: string; registrationMaxPlayers?: number | null }): Promise<number> {
  if (t.registrationMaxPlayers == null) return 0;
  const where = { tournamentId: t.id, status: "PENDING" as const };
  const [players, pending, teams] = await Promise.all([
    client.player.count({ where: { tournamentId: t.id, active: true } }),
    client.registration.count({ where }),
    client.teamRegistration.findMany({ where, select: { teamData: true } }),
  ]);
  const inTeams = teams.reduce((sum, r) => sum + ((r.teamData as { players?: unknown[] } | null)?.players?.length ?? 0), 0);
  return players + pending + inTeams;
}

/** `apiError` key and status of a refused registration. */
export const STATE_REFUSAL = {
  finished: { key: "tournamentFinishedNoRegistration", status: 409 },
  started: { key: "registrationStarted", status: 409 },
  stage: { key: "registrationStageStarted", status: 409 },
  closed: { key: "registrationNotOpen", status: 403 },
  deadline: { key: "registrationDeadlinePassed", status: 403 },
  full: { key: "registrationFull", status: 409 },
} as const satisfies Record<Exclude<RegistrationState, "open">, { key: string; status: number }>;
