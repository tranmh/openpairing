import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAdminAudit } from "@/lib/audit/admin-log";
import { adminUserCreateSchema as createSchema, storedRole } from "@/lib/validations/admin-user";
import { authed, isUniqueViolation, parseBody, route } from "@/lib/api/route";

// Roles in the "admin tier" — only SUPER_ADMIN may grant these.
const ADMIN_TIER_ROLES = new Set(["ADMIN", "SUPER_ADMIN"]);

export const GET = route(
  "GET /api/admin/users",
  { ns: "apiError" },
  async () => {
    authed(await requireAdmin());

    const users = await db.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isSystemAdmin: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ users });
  },
);

export const POST = route(
  "POST /api/admin/users",
  { ns: "apiError" },
  async (request) => {
    const t = await getTranslations("apiError");
    const authResult = authed(await requireAdmin());

    const input = await parseBody(request, createSchema, { ns: "apiError", key: "validationFailed" });

    // Only SUPER_ADMIN can grant the admin tier. Plain ADMIN can create
    // ARBITER/PLAYER/VIEWER rows; an attempt to set role=ADMIN/SUPER_ADMIN
    // is a privilege-escalation attempt.
    if (
      ADMIN_TIER_ROLES.has(input.role) &&
      authResult.user.role !== "SUPER_ADMIN"
    ) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    const tempPassword = crypto.randomBytes(12).toString("base64url");
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    try {
      // Create + audit commit atomically — a user row must never exist
      // without its USER_CREATED trail entry.
      const user = await db.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: input.email,
            name: input.name,
            role: storedRole(input.role),
            passwordHash,
            // Admin picked the password — force the user to set their own at
            // first login (gate enforced by middleware).
            mustChangePassword: true,
          },
          select: {
            id: true, email: true, name: true, role: true, isSystemAdmin: true, createdAt: true,
          },
        });
        await logAdminAudit(
          {
            type: "USER_CREATED",
            actor: { id: authResult.user.id, email: authResult.user.email },
            target: { id: created.id, email: created.email },
            payload: { role: created.role },
          },
          tx,
        );
        return created;
      });
      return NextResponse.json({ user, tempPassword }, { status: 201 });
    } catch (err: unknown) {
      if (isUniqueViolation(err)) {
        return NextResponse.json({ error: t("userExistsWithEmail") }, { status: 409 });
      }
      throw err;
    }
  },
);
