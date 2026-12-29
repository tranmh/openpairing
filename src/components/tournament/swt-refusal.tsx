"use client";

import { useTranslations } from "next-intl";
import type { SwtRefusal } from "./swt-overwrite-logic";

/**
 * A refused SWT upload, explained: what was found, where, which rows, what
 * file is expected and what to do (the 400 of an unreadable file, the 409 of
 * a mapping the update refuses). Used by both SWT dialogs.
 */
export function SwtRefusalPanel({ refusal }: { refusal: SwtRefusal }) {
  const t = useTranslations("swtOverwrite");
  return (
    <div role="alert" className="space-y-2 rounded-md border border-destructive/50 p-3 text-sm">
      <p className="font-medium text-destructive">{refusal.error}</p>
      {refusal.reason && <p>{refusal.reason}</p>}
      {refusal.where && (
        <p>
          <span className="font-medium">{t("where")}</span> {refusal.where}
        </p>
      )}
      {refusal.rows.length > 0 && (
        <ul className="list-disc pl-5">
          {refusal.rows.map((row) => (
            <li key={row}>{row}</li>
          ))}
        </ul>
      )}
      {refusal.more.map((m, i) => (
        <div key={i}>
          <p>{m.detail}</p>
          {m.rows.length > 0 && (
            <ul className="list-disc pl-5">
              {m.rows.map((row) => (
                <li key={row}>{row}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {refusal.expected && (
        <p>
          <span className="font-medium">{t("expectedFile")}</span> {refusal.expected}
        </p>
      )}
      {refusal.whatToDo && (
        <p>
          <span className="font-medium">{t("whatToDo")}</span> {refusal.whatToDo}
        </p>
      )}
    </div>
  );
}
