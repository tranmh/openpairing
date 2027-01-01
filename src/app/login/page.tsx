import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LoginForm } from "./login-form";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { postLoginPath, safeRedirectPath } from "@/lib/url/post-login";

export async function generateMetadata(): Promise<Metadata> {
  const tPage = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: tPage("signIn") }) };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const rawNext = (await searchParams).next;
  const next = safeRedirectPath(Array.isArray(rawNext) ? rawNext[0] : rawNext);

  // Already signed in (e.g. a "Create tournament" link or a stale bookmark
  // pointed here): skip the form and go where the user was heading. The DB
  // check guards against a valid JWT for a deleted user — pages that
  // redirect such users back to /login would otherwise loop.
  const session = await auth();
  if (session?.user?.id) {
    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { role: true },
    });
    if (user) redirect(postLoginPath(user.role, next));
  }

  const t = await getTranslations("auth");
  const tc = await getTranslations("common");

  return (
    <div className="bg">
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "64px 24px 80px",
          gap: 14,
        }}
      >
        <LoginForm next={next} />
        <div
          style={{
            textAlign: "center",
            fontSize: "0.8125rem",
            color: "var(--bg-muted)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div>
            {t("noAccount")}{" "}
            <Link href="/register" style={{ color: "var(--bg-accent)" }}>
              {t("signUp")}
            </Link>
          </div>
          <div>
            <Link
              href="/help"
              style={{ color: "var(--bg-muted)", textDecoration: "underline" }}
            >
              {tc("help")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
