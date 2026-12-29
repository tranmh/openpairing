/**
 * Postponing a league match (docs/plans/team-leagues.md, Phase 3): the state
 * machine of a `PostponementRequest` and the division's postponement rules.
 *
 *   REQUESTED ──consent──▶ CONSENTED ──approve──▶ APPROVED (the date moves)
 *       │  └──decline──▶ DECLINED ──┐      └────refuse──▶ REFUSED
 *       └───────────── approve / refuse (director) ◀───────┘
 *   REQUESTED / CONSENTED / DECLINED ──withdraw──▶ WITHDRAWN
 *
 * The opponent consents or declines; the director approves or refuses —
 * approving without the opponent's consent is an explained block the
 * director can accept (POSTPONEMENT_WITHOUT_CONSENT). The director can also
 * set a new date directly (the match facts PATCH with `postpone: true`),
 * under the same rules.
 *
 * Rules of the division (`Tournament.postponeOnlyEarlier`,
 * `postponeNoticeDays`): a match may only be brought forward
 * (POSTPONEMENT_LATER_DATE), a postponement is decided at least N days before
 * the original date (POSTPONEMENT_SHORT_NOTICE). SVW WTO § 14 (6) (league WTO
 * port, phase 7; `leagueLineupRules.postponeLastRound` /
 * `postponePastNextRound`, on by default in a division of a league season):
 * a match of the last round is not moved (POSTPONEMENT_LAST_ROUND — S. 2
 * "dürfen nicht verlegt werden": either direction), a postponed match is
 * played by the next round (POSTPONEMENT_PAST_NEXT_ROUND: a new day later than
 * the next round's day; the same day passes). All are explained blocks a
 * director can accept.
 *
 * Who acts is a parameter (`PostponementActor`): today only the tournament's
 * managers (the director) reach these routes; Phase 5 adds the team
 * officials (captains) through `requireTeamOfficialAccess` — they get the
 * same decisions, but may not accept a block (class i becomes a refusal for
 * them) and act only for their own side. Pure.
 */
import { leagueDay } from "./league-time";
import type { PostponementStatus } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";

/** Who acts on a request. */
export type PostponementActor =
  | { kind: "director" }
  /** Phase 5: a captain / deputy of one of the two teams. */
  | { kind: "teamOfficial"; teamId: string };

export type PostponementAction = "consent" | "decline" | "approve" | "refuse" | "withdraw";
export const POSTPONEMENT_ACTIONS = ["consent", "decline", "approve", "refuse", "withdraw"] as const satisfies readonly PostponementAction[];

/** The statuses of a request still waiting for a decision. */
export const OPEN_POSTPONEMENT_STATUSES = ["REQUESTED", "CONSENTED", "DECLINED"] as const satisfies readonly PostponementStatus[];

export function isOpenPostponement(status: PostponementStatus): boolean {
  return (OPEN_POSTPONEMENT_STATUSES as readonly string[]).includes(status);
}

/** The division's rules (null / false / absent = off). */
export interface PostponementRules {
  onlyEarlier: boolean;
  noticeDays: number | null;
  /** SVW WTO § 14 (6) S. 2: no match of the last round is moved. */
  lastRound?: boolean;
  /** SVW WTO § 14 (6) S. 1: a postponed match is finished by the next round. */
  pastNextRound?: boolean;
}

/**
 * The rules of a division. § 14 (6) (`wto`: the division's resolved lineup
 * values) applies only to a division of a league season — a team tournament
 * outside one keeps the Phase 3 rules (and reads nothing more).
 */
export function postponementRulesOf(
  t: { postponeOnlyEarlier: boolean; postponeNoticeDays: number | null },
  wto?: { postponeLastRound: boolean; postponePastNextRound: boolean } | null,
): PostponementRules {
  const rules: PostponementRules = { onlyEarlier: t.postponeOnlyEarlier, noticeDays: t.postponeNoticeDays };
  if (wto) {
    rules.lastRound = wto.postponeLastRound;
    rules.pastNextRound = wto.postponePastNextRound;
  }
  return rules;
}

/** Whether a rule needs the match's place in the schedule (`PostponementSchedule`). */
export function rulesNeedSchedule(rules: PostponementRules): boolean {
  return rules.lastRound === true || rules.pastNextRound === true;
}

/**
 * Where the match stands in the schedule (§ 14 (6)): its round, the division's
 * last round (the planned rounds; null = unknown) and the next round's day
 * (its `RoundSchedule` date; null = none set — no block).
 */
export interface PostponementSchedule {
  roundNumber: number;
  lastRoundNumber: number | null;
  nextRoundAt: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A date as the blocks name it: the league time zone's day (review finding 11; was the UTC day). */
const day = (d: Date) => leagueDay(d);

/**
 * The rule blocks of moving a match from `originalAt` (its first date: the
 * `postponedFrom` of a match moved before, else its date now) to
 * `proposedAt`, decided at `now`. Without an original date (no date known
 * yet) no rule applies.
 */
export function postponementRuleBlocks(input: {
  rules: PostponementRules;
  originalAt: Date | null;
  proposedAt: Date;
  now: Date;
  /** § 14 (6); without it (null / absent) those two rules are not judged. */
  schedule?: PostponementSchedule | null;
}): BlockInstance[] {
  const { rules, originalAt, proposedAt, now, schedule } = input;
  const blocks: BlockInstance[] = [];
  if (!originalAt) return blocks;
  if (rules.onlyEarlier && proposedAt.getTime() > originalAt.getTime()) {
    blocks.push({
      code: "POSTPONEMENT_LATER_DATE",
      error: { ns: "leagueApi", key: "postponementLaterDate" },
      params: { original: day(originalAt), proposed: day(proposedAt) },
    });
  }
  if (rules.noticeDays !== null && rules.noticeDays > 0) {
    const deadline = new Date(originalAt.getTime() - rules.noticeDays * DAY_MS);
    if (now.getTime() > deadline.getTime()) {
      blocks.push({
        code: "POSTPONEMENT_SHORT_NOTICE",
        error: { ns: "leagueApi", key: "postponementShortNotice" },
        params: { days: rules.noticeDays, original: day(originalAt), deadline: day(deadline) },
      });
    }
  }
  if (schedule && rules.lastRound && schedule.lastRoundNumber !== null && schedule.roundNumber >= schedule.lastRoundNumber) {
    blocks.push({
      code: "POSTPONEMENT_LAST_ROUND",
      error: { ns: "leagueApi", key: "postponementLastRound" },
      params: { round: schedule.roundNumber },
    });
  }
  // League days compared as YYYY-MM-DD: later than the next round's day.
  if (schedule && rules.pastNextRound && schedule.nextRoundAt && day(proposedAt) > day(schedule.nextRoundAt)) {
    blocks.push({
      code: "POSTPONEMENT_PAST_NEXT_ROUND",
      error: { ns: "leagueApi", key: "postponementPastNextRound" },
      params: { next: schedule.roundNumber + 1, nextDay: day(schedule.nextRoundAt), proposed: day(proposedAt) },
    });
  }
  return blocks;
}

/** The two sides of a match (a bye has no away team and cannot be postponed). */
export interface MatchSides {
  homeTeamId: string;
  awayTeamId: string | null;
}

/** Why a request cannot be made for a match (class ii: nothing to accept). */
export function requestRefusal(input: {
  match: MatchSides;
  decided: boolean;
  openRequest: boolean;
  actor: PostponementActor;
}): BlockInstance | null {
  const { match, decided, openRequest, actor } = input;
  // A team official of neither side is refused first: it learns nothing about
  // another team's match (decided, an open request) — Phase 5 review.
  if (actor.kind === "teamOfficial" && actor.teamId !== match.homeTeamId && actor.teamId !== match.awayTeamId) {
    return { code: "POSTPONEMENT_NOT_PARTY", error: { ns: "leagueApi", key: "postponementNotParty" } };
  }
  if (match.awayTeamId === null) {
    return { code: "POSTPONEMENT_NOT_A_MATCH", error: { ns: "leagueApi", key: "postponementNotAMatch" } };
  }
  if (decided) {
    return { code: "POSTPONEMENT_MATCH_DECIDED", error: { ns: "leagueApi", key: "postponementMatchDecided" } };
  }
  if (openRequest) {
    return { code: "POSTPONEMENT_OPEN_REQUEST", error: { ns: "leagueApi", key: "postponementOpenRequest" } };
  }
  return null;
}

/** The requesting side of a new request: the official's team, none for the director. */
export function requestingTeam(actor: PostponementActor): string | null {
  return actor.kind === "teamOfficial" ? actor.teamId : null;
}

/** The outcome of an action on a request. */
export type PostponementTransition =
  | { ok: true; status: PostponementStatus; blocks: BlockInstance[] }
  | { ok: false; block: BlockInstance };

/**
 * The next status of a request after `action` by `actor`, with the blocks
 * the actor has to accept (approve without consent). The rule blocks of the
 * date itself (`postponementRuleBlocks`) are added by the caller for approve.
 */
export function postponementTransition(
  request: { status: PostponementStatus; requestedByTeamId: string | null },
  match: MatchSides,
  action: PostponementAction,
  actor: PostponementActor,
): PostponementTransition {
  const notOpen: PostponementTransition = {
    ok: false,
    block: {
      code: "POSTPONEMENT_NOT_OPEN",
      error: { ns: "leagueApi", key: "postponementNotOpen" },
      params: { status: request.status },
    },
  };
  const notParty: PostponementTransition = {
    ok: false,
    block: { code: "POSTPONEMENT_NOT_PARTY", error: { ns: "leagueApi", key: "postponementNotParty" } },
  };
  if (!isOpenPostponement(request.status)) return notOpen;
  const official = actor.kind === "teamOfficial" ? actor.teamId : null;
  switch (action) {
    case "consent":
    case "decline": {
      if (request.status !== "REQUESTED") return notOpen;
      // The opponent answers: the side that did not ask (either side of a
      // director's own request). The director may record the answer.
      if (official !== null) {
        const isSide = official === match.homeTeamId || official === match.awayTeamId;
        if (!isSide || official === request.requestedByTeamId) return notParty;
      }
      return { ok: true, status: action === "consent" ? "CONSENTED" : "DECLINED", blocks: [] };
    }
    case "approve":
    case "refuse": {
      if (actor.kind !== "director") return notParty;
      if (action === "refuse") return { ok: true, status: "REFUSED", blocks: [] };
      const blocks: BlockInstance[] =
        request.status === "CONSENTED"
          ? []
          : [
              {
                code: "POSTPONEMENT_WITHOUT_CONSENT",
                error: { ns: "leagueApi", key: "postponementWithoutConsent" },
                params: { status: request.status },
              },
            ];
      return { ok: true, status: "APPROVED", blocks };
    }
    case "withdraw": {
      if (official !== null && official !== request.requestedByTeamId) return notParty;
      return { ok: true, status: "WITHDRAWN", blocks: [] };
    }
  }
}

/**
 * The match's columns after a new date was approved or set directly as a
 * postponement: the original date stays the first one (`postponedFrom` of a
 * match moved before), the date is the new one.
 */
export function postponedMatchColumns(input: {
  currentAt: Date | null;
  postponedFrom: Date | null;
  newAt: Date;
  now: Date;
}): { scheduledAt: Date; postponedFrom: Date | null; factsChangedAt: Date } {
  return {
    scheduledAt: input.newAt,
    postponedFrom: input.postponedFrom ?? input.currentAt,
    factsChangedAt: input.now,
  };
}

/** The original date the rules measure from: the first date of a match moved before, else its date now. */
export function originalDate(match: { postponedFrom: Date | null }, currentAt: Date | null): Date | null {
  return match.postponedFrom ?? currentAt;
}
