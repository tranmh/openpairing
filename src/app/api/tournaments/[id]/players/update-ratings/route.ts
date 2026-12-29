import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { updateRatingsSchema } from "@/lib/validations/rating-list";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { AUDIT_SAMPLE_CAP, logAudit } from "@/lib/audit";
import { authed, parseBody, route } from "@/lib/api/route";
import { lockTournamentPlayers } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

function parseBirthDate(value: string): Date | null {
  // "0" / "0000": birth year not on file (lists imported before the parsers
  // dropped the sentinel) — never the year 0.
  if (/^0+$/.test(value.trim())) return null;
  // Year only: "1990" → 1990-01-01
  if (/^\d{4}$/.test(value)) {
    return new Date(`${value}-01-01T00:00:00.000Z`);
  }
  // Full date string — attempt parse
  const d = new Date(value);
  if (!isNaN(d.getTime())) {
    return d;
  }
  // Unparseable → skip
  return null;
}

/**
 * A text value the list really carries: null, "" and blanks are a missing
 * value, which never deletes what the tournament has.
 */
function listText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : value;
}

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/players/update-ratings",
  { ns: "common" },
  async (request, { id }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    // Mid-tournament rating refreshes are now allowed: the live
    // ratingNational / ratingInternational columns are decoupled from the
    // frozen Tournament-DWZ (`Player.ratingNationalAtStart` /
    // `ratingInternationalAtStart`) that pairings + tiebreaks read. PENDING
    // rounds still indicate a placeholder state from import / restore.
    // See docs/plans/freeze-rating-at-tournament-start.md and the plan at
    // ~/.claude/plans/tingly-orbiting-starlight.md.
    const roundCount = await db.round.count({
      where: { tournamentId: id, status: { not: "PENDING" } },
    });

    const { ratingListId } = await parseBody(request, updateRatingsSchema, {
      ns: "common",
      key: "validationFailed",
    });

    // 1. Get the rating list to determine type
    const ratingList = await db.ratingList.findUnique({
      where: { id: ratingListId },
    });
    if (!ratingList) {
      return NextResponse.json(
        { error: tApi("ratingListNotFound") },
        { status: 404 }
      );
    }

    // DWZ and NATIONAL are both national lists keyed by nationalId; only the
    // FIDE_* list types match on fideId and feed ratingInternational.
    const isFide = ratingList.type !== "NATIONAL" && ratingList.type !== "DWZ";
    const matchField: "fideId" | "nationalId" = isFide ? "fideId" : "nationalId";

    // 2. Get EVERY tournament player — including the ones without the
    //    relevant ID. Filtering them out in SQL (the old
    //    `[matchField]: { not: null }`) made them invisible and turned a
    //    TRF-imported roster (nationalId NULL on every row) into an
    //    unexplainable "0 of 0 updated". They are now counted as `unmatched`
    //    so the UI can say *why* nothing happened. Only the columns the
    //    matching loop reads are selected, so the query stays cheap.
    const allPlayers = await db.player.findMany({
      where: { tournamentId: id },
      select: {
        id: true,
        fideId: true,
        nationalId: true,
        ratingNational: true,
        ratingInternational: true,
        // The copied metadata too: a field is written (and the player
        // counted as updated) only when the list says something else.
        title: true,
        kFactor: true,
        federation: true,
        club: true,
        sex: true,
        birthDate: true,
      },
    });

    // Players that never had a chance to match: no ID of the flavour this
    // list is keyed by.
    const players = allPlayers.filter((p) => {
      const key = isFide ? p.fideId : p.nationalId;
      return key != null && key !== "";
    });
    const unmatched = allPlayers.length - players.length;

    if (players.length === 0) {
      return NextResponse.json({
        total: allPlayers.length,
        matched: 0,
        unmatched,
        notFoundInList: 0,
        unchanged: 0,
        updated: 0,
      });
    }

    // 3. Collect the IDs to match against
    const playerIdValues = players
      .map((p) => (isFide ? p.fideId : p.nationalId))
      .filter((v): v is string => v != null);

    // 4. Fetch matching entries from the rating list
    const entries = await db.ratingListEntry.findMany({
      where: {
        ratingListId,
        [matchField]: { in: playerIdValues },
      },
    });

    // Build a lookup map: matchField value → entry
    const entryMap = new Map(
      entries.map((e) => [isFide ? e.fideId : e.nationalId, e])
    );

    // National lists: a player's stored nationalId is a PER-CLUB membership
    // number, so the matched row may be a passive membership. Resolve each
    // person's active membership (same pkz, membershipActive=true) so the
    // authoritative playing club gets stamped instead of the passive one.
    const activeClubByPkz = new Map<string, string>();
    if (!isFide) {
      const pkzs = [
        ...new Set(
          entries
            .map((e) => e.pkz)
            .filter((v): v is string => v != null && v !== "")
        ),
      ];
      if (pkzs.length > 0) {
        const activeRows = await db.ratingListEntry.findMany({
          where: { ratingListId, pkz: { in: pkzs }, membershipActive: true },
          select: { pkz: true, club: true },
        });
        for (const row of activeRows) {
          if (row.pkz && row.club) activeClubByPkz.set(row.pkz, row.club);
        }
      }
    }

    // 5. Build update operations + audit deltas, then execute in a transaction
    type UpdateOp = {
      playerId: string;
      data: Record<string, unknown>;
      ratingDelta?: { old: number; new: number };
    };
    const updates: UpdateOp[] = [];
    // Keyed players whose entry WAS found but produced no field diff. Kept
    // apart from "not on this list" so the UI can distinguish "already up to
    // date" from "this ID isn't in this list".
    let unchanged = 0;

    for (const player of players) {
      const key = isFide ? player.fideId : player.nationalId;
      if (!key) continue;

      const entry = entryMap.get(key);
      if (!entry) continue;

      const data: Record<string, unknown> = {};
      let ratingDelta: { old: number; new: number } | undefined;

      // Rating → mapped to the correct field. A list row without a rating
      // (DWZ / Elo 0: not rated, or rating not on file) never overwrites a
      // rating the tournament has — e.g. one the arbiter typed in by hand.
      if (entry.rating != null && entry.rating > 0) {
        if (isFide) {
          if (entry.rating !== player.ratingInternational) {
            data.ratingInternational = entry.rating;
            ratingDelta = { old: player.ratingInternational, new: entry.rating };
          }
        } else {
          if (entry.rating !== player.ratingNational) {
            data.ratingNational = entry.rating;
            ratingDelta = { old: player.ratingNational, new: entry.rating };
          }
        }
      }

      // Metadata: copied when the list has a value that differs from the
      // player's — an identical value is no change ("unchanged", not
      // "updated": a refresh that changed nothing must not report N updates).
      // A missing value (null, empty text, K-factor 0) never deletes one.
      const title = listText(entry.title);
      if (title != null && title !== player.title) data.title = title;
      if (entry.kFactor != null && entry.kFactor > 0 && entry.kFactor !== player.kFactor) {
        data.kFactor = entry.kFactor;
      }
      const federation = listText(entry.federation);
      if (federation != null && federation !== player.federation) {
        data.federation = federation;
      }

      // Club: the person's active membership wins; a passive matched row
      // without a known active club must NOT overwrite the player's club.
      const activeClub = entry.pkz ? activeClubByPkz.get(entry.pkz) : undefined;
      const listClub =
        activeClub != null
          ? activeClub
          : listText(entry.club) != null && entry.membershipActive !== false
            ? entry.club
            : null;
      if (listClub != null && listClub !== player.club) data.club = listClub;

      const sex = listText(entry.sex);
      if (sex != null && sex !== player.sex) data.sex = sex;

      if (entry.birthDate != null) {
        const parsed = parseBirthDate(entry.birthDate);
        if (parsed && parsed.getTime() !== player.birthDate?.getTime()) {
          data.birthDate = parsed;
        }
      }

      if (Object.keys(data).length === 0) {
        unchanged++;
        continue;
      }
      updates.push({ playerId: player.id, data, ratingDelta });
    }

    // Whatever is left over among the keyed players had an ID on file that
    // simply isn't in this list (typo, or the player isn't a member of the
    // federation this list covers).
    const notFoundInList = players.length - updates.length - unchanged;

    // Execute all updates in a single transaction. atStart fields are NEVER
    // touched here — only the live ratingNational / ratingInternational. The
    // audit row commits atomically with the player updates so a successful
    // mid-tournament rating refresh is always traceable.
    const ratingDeltas = updates
      .filter((u): u is UpdateOp & { ratingDelta: { old: number; new: number } } => u.ratingDelta != null)
      .map((u) => ({ playerId: u.playerId, delta: u.ratingDelta }));

    let applied = updates.length;
    await db.$transaction(async (tx) => {
      // Every player first, in one statement (global lock order,
      // src/lib/rounds/lock.ts): the per-player writes below must not hold
      // some rows while waiting for others that round-1 generation's rating
      // snapshot or a player deletion's FOR UPDATE already holds. A player
      // deleted since the reads above is skipped (not a P2025 500).
      const locked = new Set(await lockTournamentPlayers(tx, id));
      const present = updates.filter((u) => locked.has(u.playerId));
      applied = present.length;
      for (const { playerId, data } of present) {
        await tx.player.update({ where: { id: playerId }, data });
      }
      if (roundCount > 0 && ratingDeltas.length > 0) {
        await logAudit(
          {
            tournamentId: id,
            actorUserId: authResult.session.user.id,
            type: "RATING_UPDATED_VIA_LIST",
            payload: {
              ratingListId,
              ratingListType: ratingList.type,
              matchField,
              updatedPlayerCount: ratingDeltas.length,
              totalConsidered: players.length,
              sample: ratingDeltas.slice(0, AUDIT_SAMPLE_CAP),
            },
          },
          tx,
        );
      }
    }, ROUND_WRITE_TX);

    // Invariant: total === unmatched + notFoundInList + unchanged + updated,
    // and matched === total - unmatched.
    return NextResponse.json({
      total: allPlayers.length,
      matched: players.length,
      unmatched,
      notFoundInList,
      unchanged,
      updated: applied,
    });
  },
);
