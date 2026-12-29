"use client";

import { Eye, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { computeModeToggleTarget } from "./mode-toggle-target";

interface ModeToggleProps {
  variant: "dashboard" | "public";
}

export function ModeToggle({ variant }: ModeToggleProps) {
  const t = useTranslations("nav");
  const pathname = usePathname() ?? "/";
  const target = computeModeToggleTarget(variant, pathname);
  const isDashboard = variant === "dashboard";
  const Icon = isDashboard ? Eye : Wrench;
  const label = isDashboard ? t("publicView") : t("manage");

  // The shared <Navbar> renders this Link inside .bg-top (dark band), so we
  // use the Board-Grid ghost button with the .on-dark modifier — the shadcn
  // `outline` variant would resolve to cream-on-cream against .bg-top.
  // Icon-only at every width (named by aria-label, tooltip via title): the
  // label ("Öffentliche Ansicht", "パブリックビューイング") cost up to 150 px of
  // the one-line header row.
  return (
    <Link href={target} className="bg-btn ghost on-dark sm" aria-label={label} title={label}>
      <Icon className="size-4" aria-hidden="true" />
    </Link>
  );
}
