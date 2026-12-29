"use client";

import { useTranslations } from "next-intl";

/**
 * "Which file?" — the file the SWT import and update expect
 * (docs/plans/jonas-swt-overwrite-remarks-age-class.md, A2b), collapsed under
 * a native disclosure (keyboard and screen readers for free). Shown in both
 * SWT dialogs; the help page repeats it.
 */
export function SwtFileHelp({ update = false }: { update?: boolean }) {
  const t = useTranslations("swtExplain");
  return (
    <details className="rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-offset-2">
        {t("help.title")}
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
        <li>{t("help.main")}</li>
        <li>{t("help.when")}</li>
        {update && <li>{t("help.same")}</li>}
        <li>{t("help.kinds")}</li>
        <li>{t("help.size")}</li>
        <li>{t("help.ids")}</li>
        <li>{t("help.version")}</li>
      </ul>
    </details>
  );
}
