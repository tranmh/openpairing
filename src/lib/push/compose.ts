/**
 * Which notification each following device gets for a round
 * (docs/plans/web-push-notifications.md §2). Pure: no Prisma runtime, no
 * next-intl. The result is an i18n key plus params per device, so `send.ts`
 * renders it in each subscription's own locale.
 *
 * - Individual rounds (Swiss, round robin, WAM, knockout): board, colour and
 *   opponent (with rating when there is one); the bye wording when the
 *   player has no opponent. A bracket round is named by its bracket position
 *   ("Semi-final"), like the public pairings page and the kiosk.
 * - Team rounds (team Swiss, team round robin, team knockout): a team follow
 *   gets the team match; a player follow gets the match of the player's team
 *   plus board and colour when the lineup seats the player.
 * - A whole-tournament follow gets one generic message, and only when that
 *   device got no player / team message for the round.
 * - `kind` chooses the wording: `paired` (a new round), `changed` (the round
 *   was edited or regenerated), `withdrawn` (the round was deleted: one
 *   message per target that was in it).
 *
 * The tag `t:<tournamentId>:r:<roundNumber>:<targetId|all>` is the dedupe: a
 * later message with the same tag replaces the earlier one on the device.
 */
import type { KoTiebreakStage, StagePairingSystem, TournamentType } from "@/generated/prisma/client";
import { isBracketRound } from "@/lib/results/round-system";
import { buildStageRoundLabelData, type StageRoundLabelData } from "@/lib/stages/round-label";
import { isTeamSystem, isTournamentType, STAGE_SYSTEM_BY_TOURNAMENT_TYPE } from "@/lib/tournament-types";

export type PushKind = "paired" | "changed" | "withdrawn";

/** A player as a push names them (read at send time: erasure renames players). */
export interface PushPlayerView {
  id: string;
  name: string;
  /** `ratingInternational || ratingNational`, as the public pairings page shows it; 0 = none. */
  rating: number;
}

/** The round as `composeRoundMessages` needs it (`load-round-view.ts` reads it). */
export interface PushRoundView {
  roundId: string;
  roundNumber: number;
  tournament: {
    id: string;
    name: string;
    publicSlug: string | null;
    type: TournamentType;
    koTotalRounds: number | null;
  };
  /** The columns `isBracketRound` and the round label read. */
  round: {
    pairingSystem: StagePairingSystem | null;
    koBracketType: string | null;
    koRoundIndex: number | null;
    koTiebreakStage: KoTiebreakStage | null;
    wamPhase: string | null;
  };
  /** The round's stage; null for a round no stage owns. */
  stage: {
    id: string;
    name: string;
    pairingSystem: StagePairingSystem;
    isPlayoff: boolean;
    /** The stage's round numbers, ascending (tells a one-round Stichkampf from a longer one). */
    roundNumbers: number[];
  } | null;
  /** More than one stage: the URL names the stage, the label may name it. */
  multiStage: boolean;
  pairings: { boardNumber: number; white: PushPlayerView; black: PushPlayerView | null }[];
  teamMatches: {
    matchNumber: number;
    home: { id: string; name: string };
    away: { id: string; name: string } | null;
    boards: { boardNumber: number; whitePlayerId: string; blackPlayerId: string | null }[];
  }[];
}

/** One follow of one device: a player, a team, or (both null) the whole tournament. */
export interface PushFollowView {
  subscriptionId: string;
  locale: string;
  player: { id: string; name: string; teamId: string | null } | null;
  team: { id: string; name: string } | null;
}

/** `push` keys a composed message uses (src/i18n/__tests__/lib-message-keys.test.ts). */
export const PUSH_MESSAGE_KEYS = [
  "paired.game",
  "paired.bye",
  "paired.teamMatch",
  "paired.teamMatchBoard",
  "paired.teamBye",
  "paired.tournament",
  "changed.game",
  "changed.bye",
  "changed.teamMatch",
  "changed.teamMatchBoard",
  "changed.teamBye",
  "changed.tournament",
  // A target in the round before an edit and no longer in it (change.ts).
  "changed.removed",
  // A team match moved to another date (team leagues, Phase 3; change.ts).
  "changed.matchDate",
  "changed.matchDateOpen",
  // A captain entered a league match's result / the director approved it (team leagues, Phase 5; change.ts).
  "result.entered",
  "result.approved",
  "withdrawn.round",
  "named",
  "colour.white",
  "colour.black",
] as const;
export type PushMessageKey = (typeof PUSH_MESSAGE_KEYS)[number];

type BodyVariant = "game" | "bye" | "teamMatch" | "teamMatchBoard" | "teamBye" | "tournament";

/**
 * One notification for one device, untranslated. `send.ts` renders
 * `roundLabel` into `{round}`, `colour` into `{colour}`, and wraps the body in
 * `named` (`{player} — …`) when `player` is set.
 */
export interface PushMessage {
  subscriptionId: string;
  locale: string;
  /** Key in the `push` namespace. */
  messageKey: PushMessageKey;
  /** Literal values: names, numbers. */
  params: Record<string, string | number>;
  colour?: "white" | "black";
  roundLabel: StageRoundLabelData;
  /** The followed player's name, when the device follows several targets. */
  player?: string;
  /** The notification title: the tournament's name. */
  title: string;
  url: string;
  tag: string;
  /** An instant `send.ts` renders into `{date}` in the device's locale (a rescheduled match). */
  at?: string;
}

/** Public pairings page of the round (the `?stage=…&round=…` of its round chips). */
export function pushRoundUrl(view: Pick<PushRoundView, "tournament" | "roundNumber" | "stage" | "multiStage">): string {
  const basePath = `/public/tournaments/${view.tournament.publicSlug ?? view.tournament.id}`;
  const stage = view.multiStage && view.stage ? `stage=${view.stage.id}&` : "";
  return `${basePath}/pairings?${stage}round=${view.roundNumber}`;
}

/** `t:<tournamentId>:r:<roundNumber>:<targetId|all>`. */
export function pushTag(view: Pick<PushRoundView, "tournament" | "roundNumber">, targetId: string | null): string {
  return `t:${view.tournament.id}:r:${view.roundNumber}:${targetId ?? "all"}`;
}

/**
 * The round's label: the stage-aware label of the public pages, and the
 * bracket position for a bracket round of a single-stage tournament (where
 * the pairings page says "Round 4" but the push says "Semi-final").
 */
export function pushRoundLabel(view: PushRoundView): StageRoundLabelData {
  const round = {
    roundNumber: view.roundNumber,
    koBracketType: view.round.koBracketType,
    koRoundIndex: view.round.koRoundIndex,
    koTiebreakStage: view.round.koTiebreakStage,
  };
  const totalRounds = view.tournament.koTotalRounds ?? undefined;
  const data = buildStageRoundLabelData({
    round,
    stage: view.stage,
    multiStage: view.multiStage,
    totalRounds,
    stageRoundNumbers: view.stage?.roundNumbers,
  });
  // Only a round that carries its bracket position: a WAM knockout phase
  // without `koRoundIndex` keeps "Round n" rather than a guessed "Final".
  const hasBracketPosition =
    round.koRoundIndex != null || round.koBracketType != null || round.koTiebreakStage != null;
  const bracket = isBracketRound(
    { ...view.round, stagePairingSystem: view.stage?.pairingSystem ?? null },
    view.tournament.type,
  );
  if (data.kind === "PLAIN" && hasBracketPosition && bracket) {
    return { kind: "BRACKET", round, totalRounds: Math.max(totalRounds ?? 1, 1) };
  }
  return data;
}

/**
 * Team or individual round: the round's own system, then its stage's, then
 * the tournament type — the resolution order of `isBracketRound`.
 */
export function isTeamRound(view: PushRoundView): boolean {
  const system =
    view.round.pairingSystem ??
    view.stage?.pairingSystem ??
    (isTournamentType(view.tournament.type) ? STAGE_SYSTEM_BY_TOURNAMENT_TYPE[view.tournament.type] : null);
  return isTeamSystem(system);
}

/** What one target gets in this round, before the device and kind are applied. */
interface TargetBody {
  variant: Exclude<BodyVariant, "tournament">;
  params: Record<string, string | number>;
  colour?: "white" | "black";
}

function withRating(player: PushPlayerView): string {
  return player.rating > 0 ? `${player.name} (${player.rating})` : player.name;
}

function individualBody(view: PushRoundView, playerId: string): TargetBody | null {
  for (const pairing of view.pairings) {
    if (pairing.white.id === playerId) {
      if (!pairing.black) return { variant: "bye", params: {} };
      return {
        variant: "game",
        params: { board: pairing.boardNumber, opponent: withRating(pairing.black) },
        colour: "white",
      };
    }
    if (pairing.black?.id === playerId) {
      return {
        variant: "game",
        params: { board: pairing.boardNumber, opponent: withRating(pairing.white) },
        colour: "black",
      };
    }
  }
  return null;
}

type TeamMatch = PushRoundView["teamMatches"][number];

function matchBody(match: TeamMatch): TargetBody {
  if (!match.away) return { variant: "teamBye", params: { team: match.home.name } };
  return {
    variant: "teamMatch",
    params: { home: match.home.name, away: match.away.name, match: match.matchNumber },
  };
}

function teamBody(view: PushRoundView, teamId: string): TargetBody | null {
  const match = view.teamMatches.find((m) => m.home.id === teamId || m.away?.id === teamId);
  return match ? matchBody(match) : null;
}

function teamPlayerBody(
  view: PushRoundView,
  player: { id: string; teamId: string | null },
): TargetBody | null {
  // The lineup first: a board seating the player names the match, the board
  // and the colour even if the roster link changed since.
  for (const match of view.teamMatches) {
    for (const board of match.boards) {
      const colour =
        board.whitePlayerId === player.id ? "white" : board.blackPlayerId === player.id ? "black" : null;
      if (!colour) continue;
      const base = matchBody(match);
      if (base.variant === "teamBye") return base;
      return { variant: "teamMatchBoard", params: { ...base.params, board: board.boardNumber }, colour };
    }
  }
  // No lineup yet (or the player is not in it): the match of their team.
  return player.teamId ? teamBody(view, player.teamId) : null;
}

/** The target's body in this round, or null when the target is not in it. */
function targetBody(view: PushRoundView, follow: PushFollowView, teamRound: boolean): TargetBody | null {
  if (follow.team) return teamRound ? teamBody(view, follow.team.id) : null;
  if (follow.player) {
    return teamRound ? teamPlayerBody(view, follow.player) : individualBody(view, follow.player.id);
  }
  return null;
}

function messageKey(kind: PushKind, variant: BodyVariant): PushMessageKey {
  if (kind === "withdrawn") return "withdrawn.round";
  return `${kind}.${variant}`;
}

/**
 * The messages of a round for the follows of its tournament, per device. An
 * empty round (a PENDING placeholder: no game, no match) produces nothing.
 */
export function composeRoundMessages(
  view: PushRoundView,
  follows: readonly PushFollowView[],
  kind: PushKind,
): PushMessage[] {
  if (view.pairings.length === 0 && view.teamMatches.length === 0) return [];

  const teamRound = isTeamRound(view);
  const roundLabel = pushRoundLabel(view);
  const url = pushRoundUrl(view);
  const common = { roundLabel, title: view.tournament.name, url };

  const bySubscription = new Map<string, PushFollowView[]>();
  for (const follow of follows) {
    const list = bySubscription.get(follow.subscriptionId) ?? [];
    list.push(follow);
    bySubscription.set(follow.subscriptionId, list);
  }

  const messages: PushMessage[] = [];
  for (const [subscriptionId, deviceFollows] of bySubscription) {
    const locale = deviceFollows[0].locale;
    const targets = deviceFollows.filter((f) => f.player || f.team);
    // Several targets on one device (Journey B): each player message names its player.
    const named = targets.length > 1;
    let produced = 0;

    for (const follow of targets) {
      const body = targetBody(view, follow, teamRound);
      if (!body) continue;
      const targetId = follow.player?.id ?? follow.team?.id ?? null;
      messages.push({
        subscriptionId,
        locale,
        messageKey: messageKey(kind, body.variant),
        params: kind === "withdrawn" ? {} : body.params,
        ...(kind !== "withdrawn" && body.colour ? { colour: body.colour } : {}),
        ...(named && follow.player ? { player: follow.player.name } : {}),
        ...common,
        tag: pushTag(view, targetId),
      });
      produced++;
    }

    if (produced === 0 && deviceFollows.some((f) => !f.player && !f.team)) {
      messages.push({
        subscriptionId,
        locale,
        messageKey: messageKey(kind, "tournament"),
        params: {},
        ...common,
        tag: pushTag(view, null),
      });
    }
  }
  return messages;
}

/**
 * The messages of a team match moved to another date (team leagues,
 * Phase 3): a follow of either team, or of a player of either team or seated
 * in the match, gets `changed.matchDate` (`changed.matchDateOpen` when the
 * date was cleared); a device following only the whole tournament gets it
 * once. One message per device (review finding 20: a device following both
 * teams, or two players of the match, got the same body twice under two
 * tags): the first concerned follow's tag, the player named only when that
 * device's one concerned follow is a player. The tag is the target's round
 * tag, so it replaces the round's pairing notification on the device. Empty
 * when the match is not in the round or is a bye.
 */
export function composeRescheduledMessages(
  view: PushRoundView,
  follows: readonly PushFollowView[],
  match: { homeTeamId: string; awayTeamId: string },
  at: Date | null,
): PushMessage[] {
  return composeMatchMessages(view, follows, match, {
    messageKey: (at ? "changed.matchDate" : "changed.matchDateOpen") as PushMessageKey,
    ...(at ? { at: at.toISOString() } : {}),
  });
}

/**
 * A league match's result (team leagues, Phase 5): entered by a captain
 * (`result.entered`, unconfirmed) or approved by the director
 * (`result.approved`), with the match score. Targeted like a rescheduled
 * match: the followers of either team or of a player of it, one message per
 * device.
 */
export function composeMatchResultMessages(
  view: PushRoundView,
  follows: readonly PushFollowView[],
  match: { homeTeamId: string; awayTeamId: string; score: string },
  kind: "entered" | "approved",
): PushMessage[] {
  return composeMatchMessages(view, follows, match, {
    messageKey: (kind === "entered" ? "result.entered" : "result.approved") as PushMessageKey,
    params: { score: match.score },
  });
}

/** The messages of one team match for every device following one of its teams or players (one per device). */
function composeMatchMessages(
  view: PushRoundView,
  follows: readonly PushFollowView[],
  match: { homeTeamId: string; awayTeamId: string },
  message: { messageKey: PushMessageKey; at?: string; params?: Record<string, string | number> },
): PushMessage[] {
  const found = view.teamMatches.find((m) => m.home.id === match.homeTeamId && m.away?.id === match.awayTeamId);
  if (!found || !found.away) return [];
  const teams = new Set([found.home.id, found.away.id]);
  const seated = new Set(found.boards.flatMap((b) => [b.whitePlayerId, b.blackPlayerId]).filter((x): x is string => !!x));
  const concerns = (f: PushFollowView) =>
    (f.team && teams.has(f.team.id)) || (f.player && (seated.has(f.player.id) || (f.player.teamId !== null && teams.has(f.player.teamId))));
  const common = {
    roundLabel: pushRoundLabel(view),
    title: view.tournament.name,
    url: pushRoundUrl(view),
    messageKey: message.messageKey,
    params: { home: found.home.name, away: found.away.name, ...(message.params ?? {}) },
    ...(message.at ? { at: message.at } : {}),
  };
  const bySubscription = new Map<string, PushFollowView[]>();
  for (const follow of follows) bySubscription.set(follow.subscriptionId, [...(bySubscription.get(follow.subscriptionId) ?? []), follow]);
  const messages: PushMessage[] = [];
  for (const [subscriptionId, deviceFollows] of bySubscription) {
    const locale = deviceFollows[0].locale;
    const targets = deviceFollows.filter((f) => (f.player || f.team) && concerns(f));
    const named = deviceFollows.filter((f) => f.player || f.team).length > 1;
    const follow = targets[0];
    if (follow) {
      messages.push({
        subscriptionId,
        locale,
        ...common,
        ...(named && targets.length === 1 && follow.player ? { player: follow.player.name } : {}),
        tag: pushTag(view, follow.player?.id ?? follow.team?.id ?? null),
      });
    }
    if (targets.length === 0 && deviceFollows.some((f) => !f.player && !f.team)) {
      messages.push({ subscriptionId, locale, ...common, tag: pushTag(view, null) });
    }
  }
  return messages;
}

/**
 * The messages of several matches of one round moved at once (a match day's
 * new date, the season calendar, match dates cleared back to the round's —
 * review finding 18): `composeRescheduledMessages` per match, then one
 * message per device — the first match (in the order given) that concerns it.
 */
export function composeRoundRescheduledMessages(
  view: PushRoundView,
  follows: readonly PushFollowView[],
  matches: readonly { homeTeamId: string; awayTeamId: string; at: Date | null }[],
): PushMessage[] {
  const seen = new Set<string>();
  const out: PushMessage[] = [];
  for (const m of matches) {
    for (const message of composeRescheduledMessages(view, follows, m, m.at)) {
      if (seen.has(message.subscriptionId)) continue;
      seen.add(message.subscriptionId);
      out.push(message);
    }
  }
  return out;
}
