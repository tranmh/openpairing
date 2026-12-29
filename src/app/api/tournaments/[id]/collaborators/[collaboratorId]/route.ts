import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireOwnerPermission } from "@/lib/auth-helpers";
import { updateCollaboratorSchema } from "@/lib/validations/collaborator";
import { logAudit, userActor } from "@/lib/audit";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string; collaboratorId: string };

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/collaborators/[collaboratorId]",
  { ns: "apiError" },
  async (request, { id, collaboratorId }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    pass(await requireOwnerPermission(authResult.permission));

    const { permission } = await parseBody(request, updateCollaboratorSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    const collaborator = await db.tournamentCollaborator.findUnique({
      where: { id: collaboratorId },
    });

    if (!collaborator || collaborator.tournamentId !== id) {
      return NextResponse.json({ error: tApi("collaboratorNotFound") }, { status: 404 });
    }

    const updated = await db.$transaction(async (tx) => {
      const result = await tx.tournamentCollaborator.update({
        where: { id: collaboratorId },
        data: { permission },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "COLLABORATOR_PERMISSION_CHANGED",
          entity: { type: "collaborator", id: collaboratorId },
          before: { permission: collaborator.permission },
          after: { permission },
          meta: { userId: collaborator.userId },
        },
        tx,
      );
      return result;
    });

    return NextResponse.json(updated);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/collaborators/[collaboratorId]",
  { ns: "apiError" },
  async (_request, { id, collaboratorId }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const collaborator = await db.tournamentCollaborator.findUnique({
      where: { id: collaboratorId },
    });

    if (!collaborator || collaborator.tournamentId !== id) {
      return NextResponse.json({ error: tApi("collaboratorNotFound") }, { status: 404 });
    }

    // Allow self-removal OR owner removal
    const isSelfRemoval = collaborator.userId === authResult.session.user.id;
    if (!isSelfRemoval) {
      pass(await requireOwnerPermission(authResult.permission));
    }

    await db.$transaction(async (tx) => {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "COLLABORATOR_REMOVED",
          entity: { type: "collaborator", id: collaboratorId },
          before: { userId: collaborator.userId, permission: collaborator.permission },
          meta: { selfRemoval: isSelfRemoval },
        },
        tx,
      );
      await tx.tournamentCollaborator.delete({
        where: { id: collaboratorId },
      });
    });

    return NextResponse.json({ success: true });
  },
);
