"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { accommodationSchema, isSeveralDays, readAccommodations, type Accommodation } from "@/lib/accommodation/schema";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

const FIELDS = [
  { name: "name", type: "text", width: 260 },
  { name: "address", type: "text", width: 320 },
  { name: "distanceKm", type: "number", width: 150 },
  { name: "price", type: "text", width: 260 },
  { name: "code", type: "text", width: 170 },
  { name: "until", type: "date", width: 180 },
  { name: "url", type: "url", width: 320 },
  { name: "contact", type: "text", width: 260 },
] as const;

type Draft = Record<(typeof FIELDS)[number]["name"], string>;
const draftOf = (a: Partial<Accommodation>) => Object.fromEntries(FIELDS.map(({ name }) => [name, a[name] === undefined ? "" : String(a[name])])) as Draft;

/** Without the empty fields, numbers as numbers. */
const entryOf = (d: Draft) => Object.fromEntries(Object.entries(d).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, k === "distanceKm" ? Number(v.replace(",", ".")) : v.trim()]));

/** General tab: the hotels of a tournament of more than one day. */
export function AccommodationsSection({ values, setValue }: Pick<TournamentFormSectionProps, "values" | "setValue">) {
  const tHotel = useTranslations("accommodation");
  const [drafts, setDrafts] = useState<Draft[]>(() => readAccommodations(values.accommodations).map(draftOf));
  if (!isSeveralDays(values.dateFrom, values.dateTo) && drafts.length === 0) return null;

  // The form saves what can be read: an entry with a mistake is named below it and holds the save.
  const save = (next: Draft[]) => {
    setDrafts(next);
    setValue("accommodations", next.length > 0 ? JSON.stringify(next.map(entryOf)) : null, { shouldDirty: true, shouldValidate: true });
  };
  return (
    <fieldset data-testid="accommodations-section" style={{ border: 0, padding: 0, margin: "0 0 14px", display: "flex", flexDirection: "column", gap: 10 }}>
      <legend className="bg-label">{tHotel("title")}</legend>
      {help(tHotel("help"))}
      {drafts.map((d, i) => {
        const wrong = accommodationSchema.safeParse(entryOf(d)).error?.issues.map((issue) => String(issue.path[0])) ?? [];
        return (
          <div key={i} style={{ display: "flex", flexWrap: "wrap", gap: 10, border: "1px solid var(--bg-rule)", padding: 12 }}>
            {FIELDS.map((f) => (
              <label key={f.name} className="bg-field" style={{ flex: `1 1 ${f.width}px`, maxWidth: "100%" }}>
                <span className="bg-label">{tHotel(`fields.${f.name}`)}{f.name === "name" ? " *" : ""}</span>
                <input
                  type={f.type}
                  {...(f.type === "number" ? { min: 0, step: "0.1" } : {})}
                  className="bg-input"
                  value={d[f.name]}
                  aria-invalid={wrong.includes(f.name) || undefined}
                  onChange={(e) => save(drafts.map((x, k) => (k === i ? { ...x, [f.name]: e.target.value } : x)))}
                />
                {wrong.includes(f.name) && errMsg(tHotel(f.name === "url" ? "urlInvalid" : "fieldInvalid"))}
              </label>
            ))}
            <button type="button" className="bg-btn ghost sm" style={{ alignSelf: "end" }} onClick={() => save(drafts.filter((_, k) => k !== i))} aria-label={`${tHotel("remove")}: ${d.name || i + 1}`}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button type="button" className="bg-btn ghost sm" style={{ alignSelf: "flex-start" }} disabled={drafts.length >= 30} onClick={() => save([...drafts, draftOf({})])}>
        <Plus className="h-4 w-4" aria-hidden="true" /> {tHotel("add")}
      </button>
    </fieldset>
  );
}
