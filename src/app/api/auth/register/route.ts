import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { z } from "zod";
import { notifyUserRegistered } from "@/lib/notify/notify-user-registered";
import { consumeRateLimit } from "@/lib/rate-limit";
import { isUniqueViolation, parseBody, route } from "@/lib/api/route";

// Self-registration may select PLAYER (default) or ARBITER.
// ADMIN is intentionally excluded — promotion to ADMIN must go through
// another ADMIN via the admin user-table, never via anonymous signup.
const registerSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  email: z.string().email("Invalid email"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
  role: z.enum(["PLAYER", "ARBITER"]).default("PLAYER"),
});

// Persisted rate limit: max 5 registration attempts per IP per 15 minutes.
// The prior implementation was an in-process Map AND was disabled outside
// production — both broken. Multi-instance deploys bypassed it entirely,
// and any preview/staging environment was wide open.
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export const POST = route(
  "POST /api/auth/register",
  { ns: "apiError" },
  async (request) => {
    const ta = await getTranslations("auth");

    // Rate limiting (DB-backed, shared across instances, enabled in all envs)
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const rl = await consumeRateLimit(`register:${ip}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: ta("tooManyRegistrationAttempts") },
        { status: 429 }
      );
    }

    const { name, email, password, role } = await parseBody(
      request,
      registerSchema,
      { ns: "apiError", key: "validationFailed" },
      { ns: "apiError", key: "invalidRequestBody" },
    );

    const existing = await db.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: ta("emailAlreadyRegistered") },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    try {
      await db.user.create({
        // `role` is constrained by the Zod schema to PLAYER | ARBITER (default
        // PLAYER); ADMIN is rejected with 400. Schema-level User.role default
        // (ARBITER) is irrelevant here because we always pass it explicitly.
        data: { name, email, passwordHash, role },
      });
    } catch (err) {
      // Two concurrent signups for the same email both pass the findUnique
      // pre-check and race into create; the loser gets the same 409 the
      // pre-check returns, not a 500.
      if (isUniqueViolation(err)) {
        return NextResponse.json(
          { error: ta("emailAlreadyRegistered") },
          { status: 409 }
        );
      }
      throw err;
    }

    const totalUsers = await db.user.count();
    void notifyUserRegistered({ name, email, role, totalUsers });

    return NextResponse.json({ success: true }, { status: 201 });
  },
);
