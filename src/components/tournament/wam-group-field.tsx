"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** The Select value of "no group yet" (the field's value is then ""). */
const NO_WAM_GROUP = "__no-group__";

/**
 * Which group of a WAM a late entrant or a moved player joins (follow-up
 * F-A5 of Altbach FINDING-24). A WAM pairs within groups: offered whenever
 * the target lists groups (`wamGroups` of GET …/late-entry). "No group yet"
 * stays possible — the next round then explains GROUPS_INCOMPLETE.
 */
export function WamGroupField({
  id,
  groups,
  value,
  onChange,
}: {
  id: string;
  groups: readonly string[];
  /** The chosen group, "" for none. */
  value: string;
  onChange: (group: string) => void;
}) {
  const t = useTranslations("player");
  const items: Record<string, string> = { [NO_WAM_GROUP]: t("wamGroupNone") };
  for (const g of groups) items[g] = g;
  return (
    <div className="space-y-1" data-testid={`${id}-wam-group`}>
      <Label htmlFor={id}>{t("group")}</Label>
      <Select
        value={value || NO_WAM_GROUP}
        onValueChange={(v) => onChange(!v || v === NO_WAM_GROUP ? "" : v)}
        items={items}
      >
        <SelectTrigger id={id} className="w-full" aria-describedby={`${id}-hint`}>
          <SelectValue placeholder={t("wamGroupNone")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_WAM_GROUP}>{t("wamGroupNone")}</SelectItem>
          {groups.map((g) => (
            <SelectItem key={g} value={g}>
              {g}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t("wamGroupHint")}
      </p>
    </div>
  );
}
