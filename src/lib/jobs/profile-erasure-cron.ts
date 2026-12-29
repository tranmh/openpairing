import { Cron } from "croner";
import { db } from "@/lib/db";
import { anonymizedPlayerFields, isErasureExecutable } from "@/lib/profile/erasure";
import { findPlayersForProfileKey } from "@/lib/profile/aggregate";
import { lockRounds, lockTournamentPlayers } from "@/lib/rounds/lock";
import { eraseLeagueTraces, loadLeagueErasureTargets, refreshErasedSquadSnapshots } from "@/lib/league/erasure";

let job: Cron | null = null;

/**
 * Daily cron at 03:30 Europe/Berlin: executes any ProfileErasureRequest whose
 * 7-day grace period has elapsed and which has not been cancelled.
 */
export function startProfileErasureCron(): void {
  if (job) return;

  job = new Cron("30 3 * * *", { timezone: "Europe/Berlin" }, async () => {
    try {
      await runProfileErasure();
    } catch (error) {
      console.error("[ProfileErasure] Cron failed:", error);
    }
  });

  console.log("[ProfileErasure] Cron scheduled: daily 03:30 Europe/Berlin");
}

export async function runProfileErasure(now: Date = new Date()): Promise<{
  executed: number;
  skipped: number;
}> {
  const pending = await db.profileErasureRequest.findMany({
    where: { executedAt: null, cancelledAt: null },
    include: { profile: true },
  });

  let executed = 0;
  let skipped = 0;

  for (const req of pending) {
    if (!isErasureExecutable(req, now)) {
      skipped++;
      continue;
    }
    await executeErasure(req.id, req.profileId, req.profile.profileKey, req.profile.claimedByUserId ?? null);
    executed++;
  }

  return { executed, skipped };
}

/**
 * Performs the destructive write: deletes the ResultDisputes raised by the
 * player (free-text reason; first, under their rounds' locks) and blanks the
 * reason of those the profile's claimant raised as a team official (team
 * leagues, Phase 5 review m23 — kept: see step 0), anonymizes
 * all Player rows that derive to this profileKey, drops Highlights/Badges,
 * deletes Registration intake rows (email + full playerData Json) and
 * ReminderSent rows addressed to the player's emails, then sets the
 * request's executedAt.
 *
 * Team leagues (final review M3): the person's squad entries are anonymised
 * in place and their lineup seats renamed (`src/lib/league/erasure.ts`).
 *
 * The ONLY personal-data-adjacent rows retained are tournament-result rows
 * (Pairing, BoardPairing), kept verbatim so the crosstable still shows the
 * tournament's result history with anonymized names.
 */
export async function executeErasure(
  requestId: string,
  profileId: string,
  profileKey: string,
  /** The account that claimed the profile (its captain disputes, review m23); null: unclaimed. */
  claimedByUserId: string | null = null,
): Promise<void> {
  // Test copies too: a rehearsal copy still holds the person's name and ids.
  const players = await findPlayersForProfileKey(profileKey, { includeTestCopies: true });
  const playerIds = players.map((p) => p.id);
  // Capture emails BEFORE anonymization nulls them — ReminderSent has no
  // player relation and is only reachable via the email column.
  const playerEmails = players
    .map((p) => p.email)
    .filter((e): e is string => !!e);
  const anon = anonymizedPlayerFields(profileKey);
  // Team leagues (final review M3): the person's squad entries and lineup seats.
  const leagueTargets = await loadLeagueErasureTargets(db, { profileKey, playerIds, emails: playerEmails });

  await db.$transaction(async (tx) => {
    // 0. Global round lock order (src/lib/rounds/lock.ts): ResultDispute rows
    // live under rounds. A dispute decision holds the round, then the dispute
    // row, then revokes the player's highlights — deleting the highlights and
    // then the disputes without the round was a lock cycle with it. So the
    // rounds of the player's disputes are locked first (ascending; they may
    // span tournaments, `lockRounds` orders by roundNumber then id), and the
    // disputes — free text authored by the data subject; the binding outcome
    // lives on the retained Pairing/BoardPairing row — are deleted right
    // after, before any other row. A dispute filed after the read below (in
    // a round not locked here) is still deleted; at that point this
    // transaction holds only rounds and dispute rows, nothing a writer of
    // that round waits for, so it cannot close a cycle.
    //
    // Team leagues, Phase 5 review m23: a dispute the claimant raised as a
    // team official (`raisedByUserId`) is the team's act on a league match —
    // its side, claimed result and status belong to the match report (a
    // pending one keeps a DISPUTED report open for the director), so the row
    // stays and only its free text, the personal part, is blanked. Its
    // rounds are locked with the player's.
    const captainDisputes = claimedByUserId ? { raisedByUserId: claimedByUserId } : null;
    const disputes = await tx.resultDispute.findMany({
      where: captainDisputes ? { OR: [{ raisedByPlayerId: { in: playerIds } }, captainDisputes] } : { raisedByPlayerId: { in: playerIds } },
      select: {
        pairing: { select: { roundId: true } },
        boardPairing: { select: { teamPairing: { select: { roundId: true } } } },
      },
    });
    const disputeRoundIds = new Set<string>();
    for (const d of disputes) {
      const roundId = d.pairing?.roundId ?? d.boardPairing?.teamPairing.roundId;
      if (roundId) disputeRoundIds.add(roundId);
    }
    // The rounds of the lineups naming the person (final review M3): a
    // lineup row lives under its round, like the disputes.
    for (const l of leagueTargets.lineups) disputeRoundIds.add(l.roundId);
    await lockRounds(tx, [...disputeRoundIds]);
    await tx.resultDispute.deleteMany({
      where: { raisedByPlayerId: { in: playerIds } },
    });
    if (captainDisputes) {
      await tx.resultDispute.updateMany({ where: captainDisputes, data: { reason: "" } });
    }

    // 1. Anonymize each linked Player row. registeredBy uses Prisma's JsonNull
    // sentinel to set the Json column to actual SQL NULL.
    const { registeredBy: _ignored, ...anonRest } = anon;
    void _ignored;
    // The Player rows, after the rounds and the dispute rows (global lock
    // order): every player of each tournament involved, one statement per
    // tournament in ascending id — the statement the round-1 rating snapshot
    // and the player deletions use — so the per-player updates below never
    // hold one player of a tournament while waiting for another.
    for (const tournamentId of [...new Set(players.map((p) => p.tournamentId))].sort()) {
      await lockTournamentPlayers(tx, tournamentId);
    }
    for (const p of players) {
      await tx.player.update({
        where: { id: p.id },
        data: { ...anonRest, registeredBy: { set: null } as never },
      });
    }
    // 1a. Team leagues (final review M3): the squad entries of the person
    // (linked or by identity key) and the names in the lineups, anonymised.
    await eraseLeagueTraces(tx, leagueTargets, { anonymousName: anon.name, playerIds });
    // 2. Drop Highlights for all linked players
    await tx.highlight.deleteMany({
      where: { playerId: { in: playerIds } },
    });
    // 3. Drop AchievementBadges for the profile
    await tx.achievementBadge.deleteMany({
      where: { profileId },
    });
    // 3a. Delete Registration intake rows — they hold the submitted email and
    // the full playerData Json (name, birth date, IDs) verbatim, and would
    // otherwise keep surfacing via recognizeReturningPlayer + listings.
    await tx.registration.deleteMany({
      where: { playerId: { in: playerIds } },
    });
    // 3b. (ResultDisputes raised by the player: deleted first, step 0.)
    // 3c. Delete ReminderSent rows for the player's (pre-anonymization)
    // emails — the model stores the address verbatim with no player relation.
    if (playerEmails.length > 0) {
      await tx.reminderSent.deleteMany({
        where: { email: { in: playerEmails } },
      });
    }
    // 4. Force PlayerProfile consent to OPT_OUT (so /public/players/[key] 404s)
    await tx.playerProfile.update({
      where: { id: profileId },
      data: {
        consent: "OPT_OUT",
        bio: null,
        displayName: null,
        publicSlug: null,
        claimedByUserId: null,
        claimedAt: null,
      },
    });
    // 5. Mark the erasure request executed
    await tx.profileErasureRequest.update({
      where: { id: requestId },
      data: { executedAt: new Date() },
    });
  });
  await refreshErasedSquadSnapshots(db, leagueTargets);
}
