# Fix: All routes returning 404/500

## Context
Every route returns 404 (or 500 after clearing `.next` cache). The HTTP response headers reveal the cause:

```
x-middleware-rewrite: /de/login
```

The `next-intl` middleware (`createIntlMiddleware(routing)`) rewrites `/login` → `/de/login` internally, but there's no `[locale]` segment in the app router structure — pages live at `src/app/login/page.tsx`, not `src/app/[locale]/login/page.tsx`. The rewrite target doesn't exist, so Next.js returns 404/500.

This rewrite is unnecessary because locale detection already works via `src/i18n/request.ts` (cookie-based, `localePrefix: "never"`).

## Fix

**File: `src/proxy.ts`**

Remove `createIntlMiddleware` usage. Keep only auth protection logic. Set the `NEXT_LOCALE` cookie manually (the only useful thing the intl middleware was doing):

```ts
import { auth } from "@/lib/auth";
import { NextResponse, type NextRequest } from "next/server";

const authProtectedPaths = [
  "/tournaments",
  "/players",
  "/rating-lists",
  "/settings",
];

function isProtectedPath(pathname: string) {
  return authProtectedPaths.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
}

export async function proxy(request: NextRequest) {
  if (isProtectedPath(request.nextUrl.pathname)) {
    const session = await auth();
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
```

The locale cookie is already set by `next-intl`'s `getLocale()` in the layout, so removing the middleware won't break language switching.

## Also update test

**File: `src/i18n/__tests__/proxy.test.ts`** — update to match simplified proxy (no intl middleware).

## Verification
1. `rm -rf .next && npm run dev`
2. Visit `http://localhost:3000/` — should redirect to `/tournaments` then `/login`
3. Visit `http://localhost:3000/login` — should show login form
4. Visit `http://localhost:3000/help` — should show help page
5. `npm test` — ensure proxy tests pass
