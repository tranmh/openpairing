import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { deriveSlug } from "@/lib/slug";
import { cloneTournamentFields } from "@/lib/tournament-cloneable-fields";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, pass, route } from "@/lib/api/route";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { categoriesForSplitPart, splitPlayersByCategory, SPLIT_OTHER_GROUP } from "@/lib/category/split";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/split",
  { ns: "common" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));
    const { session } = authResult;
    // JSON "null" / malformed JSON must fall through to the splitBy 400
    // below, not crash `body.splitBy` into the catch-all 500.
    const body = (await request.json().catch(() => null)) ?? {};
    const splitBy: string = body.splitBy;

    const source = await db.tournament.findUnique({
      where: { id },
      include: {
        players: { orderBy: { startingRank: "asc" } },
        tiebreakConfigs: { orderBy: { priority: "asc" } },
        categoryConfigs: { orderBy: { priority: "asc" } },
        roundSchedules: { orderBy: { roundNumber: "asc" } },
        reportLayouts: true,
        prizeConfigs: { orderBy: { place: "asc" } },
      },
    });

    if (!source) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    // Build groups
    let groups: Map<string, typeof source.players>;

    if (splitBy === "group") {
      groups = new Map();
      for (const player of source.players) {
        const key = player.group || "Ungrouped";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(player);
      }
    } else if (splitBy === "category") {
      // The same rule as the category standings (AGE, AGE_MIN, RATING, GRADE,
      // gender): the first category in priority order that takes the player.
      groups = splitPlayersByCategory(source.players, source.categoryConfigs, source.sortingDisplay);
    } else {
      return NextResponse.json({ error: tApi("splitInvalidSplitBy") }, { status: 400 });
    }

    for (const [key, players] of groups) {
      if (players.length === 0) groups.delete(key);
    }

    if (groups.size <= 1) {
      return NextResponse.json(
        { error: tApi("splitWouldYieldOneGroup") },
        { status: 400 },
      );
    }

    const createdIds: string[] = [];

    // deriveSlug's uniqueness suffix is Date.now().toString(36) — constant
    // within a millisecond. Two groups whose names slugify to the same label
    // ("U 10" vs "U-10") would otherwise get IDENTICAL slugs for the @unique
    // publicSlug column, failing the whole split transaction with P2002.
    // Dedupe within the request by suffixing a counter onto the derived slug
    // itself — NOT by re-deriving with a numbered label, which need not
    // terminate: for near-80-char source slugs deriveSlug truncates the label
    // away entirely and every retry would collide again.
    const usedSlugs = new Set<string>();
    const uniqueChildSlug = (groupName: string): string => {
      const base = deriveSlug(source.publicSlug, groupName);
      let slug = base;
      for (let n = 2; slug && usedSlugs.has(slug); n++) {
        const suffix = `-${n}`;
        slug = base.slice(0, 80 - suffix.length).replace(/-+$/, "") + suffix;
      }
      if (slug) usedSlugs.add(slug);
      return slug;
    };

    await db.$transaction(async (tx) => {
      for (const [groupName, players] of groups) {
        // Setting columns come from the shared cloneable set (see
        // src/lib/tournament-cloneable-fields.ts); identity/lifecycle fields
        // are set per child below.
        const tournament = await tx.tournament.create({
          data: {
            ...cloneTournamentFields(source),
            name: `${source.name} — ${groupName}`,
            status: "SETUP",
            isInviteOnly: false,
            registrationToken: null,
            publicSlug: uniqueChildSlug(groupName),
            createdById: session.user.id,
          },
        });

        createdIds.push(tournament.id);

        for (let i = 0; i < players.length; i++) {
          const p = players[i];
          await tx.player.create({
            data: {
              name: p.name,
              title: p.title,
              ratingNational: p.ratingNational,
              ratingInternational: p.ratingInternational,
              fideId: p.fideId,
              nationalId: p.nationalId,
              birthDate: p.birthDate,
              // The school grade: a GRADE category (and its prizes, D6.3) reads it.
              klassenstufe: p.klassenstufe,
              federation: p.federation,
              sex: p.sex,
              club: p.club,
              clubNumber: p.clubNumber,
              kFactor: p.kFactor,
              group: p.group,
              type: p.type,
              startingRank: i + 1,
              boardNumberPair: p.boardNumberPair,
              rankCorrection: p.rankCorrection,
              pointsAdd: p.pointsAdd,
              // The players stay in the same event: their remarks go with them.
              publicRemark: p.publicRemark,
              staffRemark: p.staffRemark,
              active: p.active,
              tournamentId: tournament.id,
            },
          });
        }

        if (source.tiebreakConfigs.length > 0) {
          await tx.tiebreakConfig.createMany({
            data: source.tiebreakConfigs.map((c) => ({
              tournamentId: tournament.id,
              tiebreakType: c.tiebreakType,
              priority: c.priority,
              parameters: c.parameters ?? undefined,
            })),
          });
        }

        if (source.roundSchedules.length > 0) {
          await tx.roundSchedule.createMany({
            data: source.roundSchedules.map((s) => ({
              tournamentId: tournament.id,
              roundNumber: s.roundNumber,
              dateTime: s.dateTime,
            })),
          });
        }

        if (source.reportLayouts.length > 0) {
          await tx.reportLayout.createMany({
            data: source.reportLayouts.map((l) => ({
              tournamentId: tournament.id,
              name: l.name,
              reportType: l.reportType,
              isDefault: l.isDefault,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              columns: l.columns as any,
              fontSize: l.fontSize,
              fontFamily: l.fontFamily,
              linesPerPage: l.linesPerPage,
            })),
          });
        }

        // The categories (and their category prizes, D6.3) that still make
        // sense in this part: those that take one of its players, without
        // the category the part was made of (categoriesForSplitPart).
        const partCategories = categoriesForSplitPart(
          players,
          source.categoryConfigs,
          source.sortingDisplay,
          splitBy === "category" && groupName !== SPLIT_OTHER_GROUP ? groupName : null,
        );
        if (partCategories.length > 0) {
          await tx.categoryConfig.createMany({
            data: partCategories.map((c) => ({
              tournamentId: tournament.id,
              type: c.type,
              name: c.name,
              maxValue: c.maxValue,
              minValue: c.minValue,
              priority: c.priority,
              genderFilter: c.genderFilter,
              prizeAmounts: c.prizeAmounts ?? [],
            })),
          });
        }

        if (source.prizeConfigs.length > 0) {
          await tx.prizeConfig.createMany({
            data: source.prizeConfigs.map((p) => ({
              tournamentId: tournament.id,
              place: p.place,
              amount: p.amount,
            })),
          });
        }

        await logAudit(
          {
            tournamentId: tournament.id,
            actor: userActor(session),
            type: "TOURNAMENT_CREATED",
            entity: { type: "tournament", id: tournament.id },
            meta: { splitFrom: id, groupName, name: tournament.name },
          },
          tx,
        );
      }

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TOURNAMENT_SPLIT",
          entity: { type: "tournament", id },
          meta: { splitBy, newTournamentIds: createdIds, groupCount: groups.size },
        },
        tx,
      );
    }, TOURNAMENT_WRITE_TX);

    return NextResponse.json({ ids: createdIds }, { status: 201 });
  },
);
