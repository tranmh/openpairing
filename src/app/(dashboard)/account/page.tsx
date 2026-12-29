import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("account") }) };
}

export default async function AccountIndexPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?next=/account");
  redirect("/account/profile");
}
