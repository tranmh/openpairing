import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { bootstrapAdmin, readAdminYml } from "@/lib/bootstrap-admin";
import { consumeRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { cookiesSecure, sessionCookieName } from "@/lib/cookie-policy";
import { emailEquals } from "@/lib/email/address";
import { lanSignInAttemptAllowed, lanSignInRoleAllowed } from "@/lib/offline/lan-sign-in";

// Persisted rate limit: max 10 login attempts per ip+email per 15 minutes.
// The prior implementation was an in-process Map keyed by email only — it was
// multiplied by N in multi-instance deploys, cleared on every restart, and
// never evicted entries (an attacker streaming unique emails grew it without
// bound). `consumeRateLimit` is the shared DB-backed limiter the register/
// DWZ-search/profile-claim routes already use; its docstring lists
// "login:<ip>:<email-lowercased>" as the canonical key for this path.
const LOGIN_RATE_LIMIT_MAX = 10;
const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

function loginRateLimitKey(request: Request, email: string): string {
  // NextAuth v5 passes the original Request to authorize(), so the client IP
  // is available the same way the register route reads it.
  const ip =
    request?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  return `login:${ip}:${email.toLowerCase()}`;
}

/**
 * NextAuth options. Exported as a named const so unit tests can pin the
 * security-relevant shape (session TTL, cookie flags) without booting the
 * full NextAuth runtime. See `src/lib/__tests__/auth-config.test.ts`.
 */
export const authConfig: NextAuthConfig = {
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const email = credentials.email as string;

        // Offline profile, another device on the network: only while the
        // owner allows arbiter sign-in from other devices (true at once
        // outside the profile; docs/plans/offline-single-binary.md, Phase 4).
        if (!lanSignInAttemptAllowed(request)) {
          return null;
        }

        // Rate limit BEFORE any DB user lookup or bcrypt compare so a
        // limited attacker only costs one limiter roundtrip. A denied
        // consume fails exactly like a bad login (return null) — same
        // user-visible shape as before.
        const rateLimitKey = loginRateLimitKey(request, email);
        const rl = await consumeRateLimit(
          rateLimitKey,
          LOGIN_RATE_LIMIT_MAX,
          LOGIN_RATE_LIMIT_WINDOW_MS,
        );
        if (!rl.allowed) {
          return null;
        }

        // As typed first; then in any case (an address stored with capitals).
        let user =
          (await db.user.findUnique({ where: { email } })) ??
          (await db.user.findFirst({ where: { email: emailEquals(email) }, orderBy: { createdAt: "asc" } }));

        if (!user) {
          // Self-heal the system admin: if admin.yml exists and names this
          // email, re-apply it to the DB. Covers any path that drops the
          // admin row while the server is running (TRUNCATE, db push
          // --force-reset, dropped container) — no manual script or restart
          // needed.
          const yml = readAdminYml();
          if (yml && email === yml.email) {
            try {
              await bootstrapAdmin();
              user = await db.user.findUnique({ where: { email } });
            } catch (err) {
              console.error("[auth] admin self-heal failed:", err);
            }
          }
          if (!user) return null;
        }

        // Phase C: accounts made by a registration have `passwordHash = null` and authenticate
        // exclusively via the USER_AUTH magic-link path (see /api/auth/email-link).
        // Reject credentials sign-in for them.
        if (user.passwordHash === null) {
          return null;
        }

        const passwordMatch = await bcrypt.compare(
          credentials.password as string,
          user.passwordHash
        );

        if (!passwordMatch) {
          return null;
        }

        // … and never into an admin-tier account (the local owner).
        if (!lanSignInRoleAllowed(request, user.role)) {
          return null;
        }

        // Successful login: clear the window so earlier failed attempts
        // don't penalise the legitimate user (see resetRateLimit docstring).
        await resetRateLimit(rateLimitKey);

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        if (user.id) {
          token.id = user.id;
        }
        if (user.impersonatedBy) {
          token.impersonatedBy = user.impersonatedBy;
        }
        token.mustChangePassword = user.mustChangePassword ?? false;
        // Team leagues, final review M2: the sign-in time, kept across the
        // refresh; the scoped league grants refuse a session older than the
        // account's last address confirmation (`officialSessionStale`).
        token.signedInAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.role = token.role as string;
        session.user.id = token.id as string;
        if (token.impersonatedBy) {
          session.user.impersonatedBy = token.impersonatedBy;
        }
        session.user.mustChangePassword = (token.mustChangePassword as boolean | undefined) ?? false;
        if (typeof token.signedInAt === "number") session.user.signedInAt = token.signedInAt;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
    // Session TTL is pinned here (not left to NextAuth defaults) so reviewers
    // see the lifetime explicitly and a future refactor can't silently widen
    // it. See `src/lib/__tests__/auth-config.test.ts`.
    maxAge: 30 * 24 * 60 * 60, // 30 days
    updateAge: 24 * 60 * 60, // refresh the JWT cookie at most once per day
  },
  cookies: {
    sessionToken: {
      // The `__Secure-` prefix is honoured by the browser only when the cookie
      // is also `Secure`. Use it in production; fall back to the bare name in
      // dev/test so http://localhost can still set the cookie — and in the
      // offline profile, whose plain-http LAN address would drop a Secure
      // cookie (cookiesSecure: docs/plans/offline-single-binary.md, Phase 4).
      name: sessionCookieName(),
      options: {
        httpOnly: true,
        // SameSite=Lax (NOT Strict) so the magic-link top-level redirect at
        // `/api/auth/email-link/verify` keeps the session cookie when the user
        // clicks the link from their email client.
        sameSite: "lax",
        path: "/",
        secure: cookiesSecure(),
      },
    },
  },
};

export const { handlers, signIn, signOut, auth } = NextAuth(authConfig);
