import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { serializableWithRetry } from "@/lib/db-transaction";
import { logAdminAudit } from "@/lib/audit/admin-log";
import { adminUserPatchSchema as patchSchema, storedRole } from "@/lib/validations/admin-user";
import { authed, parseBody, route } from "@/lib/api/route";

// Roles in the "admin tier" — only SUPER_ADMIN may move a user into or
// out of this set.
const ADMIN_TIER_ROLES = new Set(["ADMIN", "SUPER_ADMIN"]);

// Sentinel thrown inside the transaction to abort with a clean 400 without
// losing the rollback. Carries the already-translated response message.
class LastAdminError extends Error {}

type Params = { id: string };

export const PATCH = route<Params>(
  "PATCH /api/admin/users/[id]",
  { ns: "apiError" },
  async (request, { id }) => {
    const t = await getTranslations("apiError");
    const caller = authed(await requireAdmin()).user;

    const { role: askedRole, name } = await parseBody(request, patchSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    const role = askedRole && storedRole(askedRole);
    if (!role && !name) {
      return NextResponse.json({ error: t("nothingToUpdate") }, { status: 400 });
    }

    const target = await db.user.findUnique({
      where: { id },
      select: { id: true, role: true, name: true, email: true, isSystemAdmin: true },
    });
    if (!target) {
      return NextResponse.json({ error: t("userNotFound") }, { status: 404 });
    }

    const roleChanges = Boolean(role && role !== target.role);

    // Role-change safety checks (name-only changes skip these).
    if (role && roleChanges) {
      if (target.id === caller.id) {
        return NextResponse.json(
          { error: t("cannotChangeOwnRole") },
          { status: 400 },
        );
      }
      if (target.isSystemAdmin) {
        return NextResponse.json(
          { error: t("cannotDemoteSystemAdmin") },
          { status: 400 },
        );
      }
      // Admin-tier transitions (entering or leaving ADMIN/SUPER_ADMIN) require
      // SUPER_ADMIN. Plain ADMIN can only shuffle a user between
      // ARBITER/PLAYER/VIEWER. See docs/plans/role-separation.md.
      const crossesAdminTier =
        ADMIN_TIER_ROLES.has(role) || ADMIN_TIER_ROLES.has(target.role);
      if (crossesAdminTier && caller.role !== "SUPER_ADMIN") {
        return NextResponse.json({ error: t("forbidden") }, { status: 403 });
      }
    }

    try {
      // The last-admin count and the update must share a Serializable
      // transaction — a plain count + update lets two concurrent demotions
      // both pass the count and remove the final admin. The audit row commits
      // atomically with the mutation.
      const updated = await serializableWithRetry(async (tx) => {
        // Only a transition that actually LEAVES the ADMIN_TIER_ROLES set
        // shrinks the admin tier. ADMIN -> SUPER_ADMIN keeps the same person
        // inside the tier and must never trip the last-admin guard (BUG-023).
        if (role && roleChanges && target.role === "ADMIN" && !ADMIN_TIER_ROLES.has(role)) {
          const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
          if (adminCount <= 1) throw new LastAdminError(t("cannotDemoteLastAdmin"));
        }
        const row = await tx.user.update({
          where: { id },
          data: {
            ...(name !== undefined ? { name } : {}),
            ...(role !== undefined ? { role } : {}),
          },
          select: {
            id: true, email: true, name: true, role: true, isSystemAdmin: true, createdAt: true,
          },
        });
        await logAdminAudit(
          {
            type: roleChanges ? "USER_ROLE_CHANGED" : "USER_UPDATED",
            actor: { id: caller.id, email: caller.email },
            target: { id: target.id, email: target.email },
            payload: {
              before: { role: target.role, name: target.name },
              after: { role: row.role, name: row.name },
            },
          },
          tx,
        );
        return row;
      });
      return NextResponse.json({ user: updated });
    } catch (err) {
      if (err instanceof LastAdminError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
  },
);

export const DELETE = route<Params>(
  "DELETE /api/admin/users/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    const t = await getTranslations("apiError");
    const caller = authed(await requireAdmin()).user;

    if (id === caller.id) {
      return NextResponse.json({ error: t("cannotDeleteSelf") }, { status: 400 });
    }

    const target = await db.user.findUnique({
      where: { id },
      select: { id: true, role: true, email: true, isSystemAdmin: true },
    });
    if (!target) {
      return NextResponse.json({ error: t("userNotFound") }, { status: 404 });
    }

    if (target.isSystemAdmin) {
      return NextResponse.json(
        { error: t("cannotDeleteSystemAdmin") },
        { status: 400 },
      );
    }

    // Deleting an admin-tier row requires SUPER_ADMIN. Plain ADMINs can only
    // delete ARBITER/PLAYER/VIEWER rows.
    if (
      ADMIN_TIER_ROLES.has(target.role) &&
      caller.role !== "SUPER_ADMIN"
    ) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    // Prevent deletion when the user owns tournaments — there's no cascade
    // and FK would fail anyway. Returning a clear 400 with the count beats
    // a generic 500.
    const tournamentCount = await db.tournament.count({ where: { createdById: id } });
    if (tournamentCount > 0) {
      return NextResponse.json(
        {
          error: t("cannotDeleteUserWithTournaments", { count: tournamentCount }),
          tournamentCount,
        },
        { status: 400 },
      );
    }
    // The same for the other rows whose owner key is RESTRICT (final review):
    // events and league clubs the user created.
    const [eventCount, clubCount] = await Promise.all([
      db.event.count({ where: { createdById: id } }),
      db.leagueClub.count({ where: { createdById: id } }),
    ]);
    if (eventCount > 0) {
      return NextResponse.json({ error: t("cannotDeleteUserWithEvents", { count: eventCount }), eventCount }, { status: 400 });
    }
    if (clubCount > 0) {
      return NextResponse.json({ error: t("cannotDeleteUserWithClubs", { count: clubCount }), clubCount }, { status: 400 });
    }

    try {
      // Same atomicity reasoning as PATCH: the last-admin count, the delete,
      // and the audit row commit together or not at all.
      await serializableWithRetry(async (tx) => {
        if (target.role === "ADMIN") {
          const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
          if (adminCount <= 1) throw new LastAdminError(t("cannotDeleteLastAdmin"));
        }
        await tx.user.delete({ where: { id } });
        await logAdminAudit(
          {
            type: "USER_DELETED",
            actor: { id: caller.id, email: caller.email },
            target: { id: target.id, email: target.email },
            payload: { role: target.role },
          },
          tx,
        );
      });
    } catch (err) {
      if (err instanceof LastAdminError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
    return NextResponse.json({ ok: true });
  },
);
