"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { EmailPreferenceKind } from "@/generated/prisma/client";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  token: string;
  initial: Record<EmailPreferenceKind, boolean>;
}

const KINDS: EmailPreferenceKind[] = ["REMINDER", "PAIRING_PUBLISHED", "TOURNAMENT_COMPLETED", "PROFILE_CLAIM", "ALL"];

export function EmailPreferencesForm({ token, initial }: Props) {
  const t = useTranslations("email.preferences");
  const [optedOut, setOptedOut] = useState<Record<EmailPreferenceKind, boolean>>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    try {
      const res = await apiFetch("/api/public/email-preferences", {
        method: "PUT",
        body: { token, optedOut },
        parse: "none",
        errorBody: "skip",
      });
      if (res.ok) setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {KINDS.map((kind) => (
        <label key={kind} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={!optedOut[kind]}
            onCheckedChange={(v) => setOptedOut({ ...optedOut, [kind]: v !== true })}
          />
          {t(`kind${kind}` as `kind${typeof kind}`)}
        </label>
      ))}
      <Button onClick={save} disabled={saving}>
        {saving ? t("saving") : t("save")}
      </Button>
      {saved && <p className="text-sm text-green-600">{t("saved")}</p>}
    </div>
  );
}
