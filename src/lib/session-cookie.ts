import { cookies } from "next/headers";
import { encode } from "next-auth/jwt";
import type { ImpersonatedBy } from "@/types/next-auth";
import { cookiesSecure, sessionCookieName } from "@/lib/cookie-policy";

const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

// The same name and flag as `authConfig` (src/lib/auth.ts): `__Secure-` and
// `Secure` in hosted production, plain in dev / tests and the offline profile.
function cookieName(): string {
  return sessionCookieName();
}

export interface SessionPayload {
  id: string;
  email: string;
  name: string;
  role: string;
  impersonatedBy?: ImpersonatedBy;
  mustChangePassword?: boolean;
}

/**
 * Mint a NextAuth-compatible JWT for the given user payload and write it as
 * the session cookie. Used by passwordless paths (magic-link verify and
 * admin impersonation) where we sidestep the Credentials provider but still
 * need the same cookie shape NextAuth issues at sign-in.
 */
export async function mintAndSetSessionCookie(payload: SessionPayload): Promise<void> {
  // NextAuth v5 standardised on `AUTH_SECRET`; v4 used `NEXTAUTH_SECRET`.
  // Accept either so this minting path works wherever NextAuth's own
  // `auth()` works — otherwise admin impersonation and magic-link verify
  // 500 on installs that only set the v5 name (the recommended one).
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET / NEXTAUTH_SECRET is not configured");
  }

  const name = cookieName();
  const sessionToken = await encode({
    secret,
    token: {
      sub: payload.id,
      id: payload.id,
      email: payload.email,
      name: payload.name,
      role: payload.role,
      ...(payload.impersonatedBy ? { impersonatedBy: payload.impersonatedBy } : {}),
      mustChangePassword: payload.mustChangePassword ?? false,
    },
    salt: name,
  });

  const cookieStore = await cookies();
  cookieStore.set(name, sessionToken, {
    httpOnly: true,
    secure: cookiesSecure(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}
