import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  requireTournamentAccess,
  requireOwnerPermission,
  canManageTournaments,
} from "@/lib/auth-helpers";
import { addCollaboratorSchema } from "@/lib/validations/collaborator";
import { logAudit, userActor } from "@/lib/audit";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/collaborators",
  { ns: "apiError" },
  async (_request, { id }) => {
    authed(await requireTournamentAccess(id));

    const collaborators = await db.tournamentCollaborator.findMany({
      where: { tournamentId: id },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(collaborators);
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/collaborators",
  { ns: "apiError" },
  async (request, { id }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    pass(await requireOwnerPermission(authResult.permission));

    const { userId, permission } = await parseBody(request, addCollaboratorSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    // Prevent adding the tournament owner as a collaborator
    if (userId === authResult.tournament.createdById) {
      return NextResponse.json(
        { error: tApi("cannotAddOwnerAsCollaborator") },
        { status: 400 },
      );
    }

    // Verify the user exists and is an ARBITER or ADMIN
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, name: true, email: true },
    });

    if (!user) {
      return NextResponse.json({ error: tApi("userNotFound") }, { status: 404 });
    }

    // A collaborator below the manage tier could never pass
    // requireTournamentAccess anyway — reject at add time so the owner
    // gets a clear error instead of a dead collaborator row.
    if (!canManageTournaments(user.role)) {
      return NextResponse.json(
        { error: tApi("onlyArbitersAsCollaborators") },
        { status: 400 },
      );
    }

    // Check for existing collaborator
    const existing = await db.tournamentCollaborator.findUnique({
      where: { tournamentId_userId: { tournamentId: id, userId } },
    });

    if (existing) {
      return NextResponse.json(
        { error: tApi("userAlreadyCollaborator") },
        { status: 409 },
      );
    }

    const collaborator = await db.$transaction(async (tx) => {
      const created = await tx.tournamentCollaborator.create({
        data: {
          tournamentId: id,
          userId,
          permission,
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "COLLABORATOR_ADDED",
          entity: { type: "collaborator", id: created.id },
          after: { userId, permission, userName: user.name },
        },
        tx,
      );
      return created;
    });

    return NextResponse.json(collaborator, { status: 201 });
  },
);
