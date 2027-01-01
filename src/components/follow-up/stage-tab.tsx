"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** One tab of the stages; the layout does not know the page, so the final table's own tab is told apart here. */
export function StageTab({ href, current, finalTable, children }: { href: string; current: boolean; finalTable: string; children: ReactNode }) {
  const onFinalTable = (usePathname() ?? "").endsWith("/final-table");
  const on = href === finalTable ? onFinalTable : current && !onFinalTable;
  return (
    <Link href={href} aria-current={on ? "page" : undefined} className={on ? "bg-chip on" : "bg-chip"} style={{ textDecoration: "none", fontSize: "0.8125rem" }}>
      {children}
    </Link>
  );
}
