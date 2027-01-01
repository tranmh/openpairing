import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getPaginationState } from "@/lib/pagination/pagination-state";

export const PROFILE_PAGE_SIZE = 25;

/** One page of a list, and the links to the others. */
export function pageOf<T>(rows: readonly T[], requested: string | undefined): { page: number; rows: T[] } {
  const last = Math.max(1, Math.ceil(rows.length / PROFILE_PAGE_SIZE));
  const page = Math.min(last, Math.max(1, Number.parseInt(requested ?? "", 10) || 1));
  return { page, rows: rows.slice((page - 1) * PROFILE_PAGE_SIZE, page * PROFILE_PAGE_SIZE) };
}

export async function ProfilePages({ page, total, hrefOf }: { page: number; total: number; hrefOf: (page: number) => string }) {
  const { totalPages } = getPaginationState(page, PROFILE_PAGE_SIZE, total);
  if (totalPages <= 1) return null;
  const t = await getTranslations("pagination");
  return (
    <nav className="mt-3 flex items-center justify-between text-sm print:hidden">
      {page > 1 ? <Link href={hrefOf(page - 1)}>← {t("previous")}</Link> : <span />}
      <span className="text-muted-foreground">{t("pageOf", { page, totalPages })}</span>
      {page < totalPages ? <Link href={hrefOf(page + 1)}>{t("next")} →</Link> : <span />}
    </nav>
  );
}
