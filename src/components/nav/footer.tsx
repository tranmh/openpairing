import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BrandWordmark } from "./brand-mark";
import { ReadingSwitches } from "./reading-switches";
import { footerLinks } from "./nav-links";

export async function Footer() {
  const t = await getTranslations("nav");
  const ta = await getTranslations("a11y");
  const year = new Date().getFullYear();

  return (
    <footer className="bg-foot mt-auto flex-wrap print:hidden">
      <span>
        © {year} <BrandWordmark />
      </span>
      <span className="spacer" />
      <ReadingSwitches />
      <nav aria-label={ta("footerNav")} className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {footerLinks.map((link) => (
          <Link key={link.href} href={link.href}>
            {t(link.labelKey)}
          </Link>
        ))}
      </nav>
    </footer>
  );
}
