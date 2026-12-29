import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, blockTranslator, route } from "@/lib/api/route";
import { blockPayload } from "@/lib/blocks/response";
import { entryCompletedBlock, isEntryClosed } from "@/lib/late-entry/completed";
import { noticePayload } from "@/lib/api/late-entry";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { isSystem } from "@/lib/tournament-types";
import { loadWamGroupNames } from "@/lib/wam/group-names";
import {
  LATE_ENTRY_RESULTS,
  fideAllowedLateEntryResults,
  lateEntryNotice,
} from "@/lib/late-entry/missed-rounds";

/**
 * What adding a participant now means (docs/plans/arbiter-flexibility.md,
 * Phase 4) — the add-player / add-team form and the move dialog read it:
 * the late-entry kind, the completed rounds a missed-round bye can be given
 * for, the results allowed (FIDE mode narrows them; a team takes a bye or
 * nothing), the default (zero points) and the notice the add would answer.
 * `?entity=team` for a team. A finished tournament takes no entry: its
 * `notice` is the ENTRY_TOURNAMENT_COMPLETED block the add would answer (F-A2),
 * shown in the form before the arbiter fills it in. A WAM lists its groups
 * (`wamGroups`, F-A5): the form and the move dialog ask which one the
 * entrant joins.
 */
type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/late-entry",
  { ns: "common" },
  async (request, { id }) => {
    authed(await requireTournamentReadAccess(id));
    const entity = new URL(request.url).searchParams.get("entity") === "team" ? "team" : "player";
    const ctx = await loadLateEntryContext(id, entity);
    if (!ctx) {
      return NextResponse.json({
        kind: "before-start",
        completedRounds: [],
        openRound: null,
        allowedResults: [],
        defaultResult: "ZERO_POINT_BYE",
        fideMode: "NONE",
        notice: null,
        wamGroups: [],
      });
    }
    const allowedResults =
      entity === "team"
        ? ["ZERO_POINT_BYE", "BYE"]
        : ctx.fideMode === "ACTIVE"
          ? fideAllowedLateEntryResults(ctx.pointsForRequestedBye)
          : [...LATE_ENTRY_RESULTS];
    const closed =
      ctx.status && isEntryClosed(ctx.status)
        ? blockPayload(entryCompletedBlock({ id, name: ctx.name ?? "", type: ctx.type }), await blockTranslator(), id)
        : null;
    const notice = lateEntryNotice(ctx.situation, { system: ctx.system, koFirstRoundPaired: ctx.koFirstRoundPaired });
    return NextResponse.json({
      kind: ctx.situation.kind,
      system: ctx.system,
      completedRounds: ctx.situation.completedRounds,
      openRound: ctx.situation.openRound,
      allowedResults,
      defaultResult: "ZERO_POINT_BYE",
      fideMode: ctx.fideMode,
      notice: closed ?? (await noticePayload(notice, id)),
      wamGroups: entity === "player" && isSystem(ctx.system, "WAM") ? await loadWamGroupNames(id) : [],
    });
  },
);
