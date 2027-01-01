"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { FollowUpView } from "@/lib/follow-up/load";

const MAX_GROUPS = 26;

/** Round robin: into how many groups the field is split. */
export function GroupCount({
  setting,
  working,
  onSave,
}: {
  setting: NonNullable<FollowUpView["groupSetting"]>;
  working: boolean;
  onSave: (count: number) => Promise<boolean>;
}) {
  const t = useTranslations("followUp");
  const tc = useTranslations("common");
  const [text, setText] = useState(String(setting.count));
  const count = Number(text);
  const valid = Number.isInteger(count) && count >= 1 && count <= MAX_GROUPS;
  return (
    <section className="bg-panel" style={{ padding: "14px 16px" }}>
      <label htmlFor="group-count" style={{ fontWeight: 600, display: "block", marginBottom: 6 }}>{t("groupCount")}</label>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          id="group-count"
          type="number"
          className="bg-input"
          style={{ width: 90 }}
          min={1}
          max={MAX_GROUPS}
          value={text}
          disabled={!setting.editable}
          onChange={(e) => setText(e.target.value)}
        />
        {setting.editable && (
          <button type="button" className="bg-btn ghost sm" disabled={working || !valid || count === setting.count} onClick={() => void onSave(count)}>
            {tc("save")}
          </button>
        )}
      </div>
    </section>
  );
}
