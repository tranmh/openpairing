"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { CHESS_TITLES, readTiers, type FeeTier } from "@/lib/fees/tiers";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

const amount = (v: string) => Math.max(0, Math.round((Number(v.replace(",", ".")) || 0) * 100) / 100);

/** Self-service tab: the normal entry fee, the reduced prices, and the address on the receipts. */
export function FeesSection({ values, setValue, register, errors }: Pick<TournamentFormSectionProps, "values" | "setValue" | "register" | "errors">) {
  const tFees = useTranslations("fees");
  const tiers = readTiers(values.entryFeeTiers);
  const save = (next: FeeTier[]) => setValue("entryFeeTiers", next.length > 0 ? JSON.stringify(next) : null, { shouldDirty: true });
  const change = (i: number, patch: Partial<FeeTier>) => save(tiers.map((tier, k) => (k === i ? ({ ...tier, ...patch } as FeeTier) : tier)));
  const add = (kind: FeeTier["kind"]) => {
    const price = values.entryFeeAmount ?? 0;
    const today = new Date().toISOString().slice(0, 10);
    save([...tiers, kind === "YOUTH" ? { kind, maxAge: 18, price } : kind === "TITLE" ? { kind, titles: ["GM", "IM", "WGM", "WIM"], price } : { kind, until: today, price }]);
  };

  return (
    <div style={{ marginBottom: 18 }} data-testid="fees-section">
      <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tFees("title")}</h3>
      <div className="bg-field">
        <label htmlFor="entryFeeAmount" className="bg-label">{tFees("normalPrice")} ({values.prizeCurrency || "EUR"})</label>
        <input id="entryFeeAmount" type="number" min={0} step="0.01" className="bg-input" style={{ maxWidth: 160 }} {...register("entryFeeAmount", { setValueAs: (v) => (v === "" || v == null ? null : Number(v)) })} />
        {errMsg(errors.entryFeeAmount?.message)}
        {help(tFees("normalPriceHelp"))}
      </div>
      {values.entryFeeAmount != null && !Number.isNaN(values.entryFeeAmount) && (
        <>
          <fieldset style={{ border: 0, padding: 0, margin: "14px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
            <legend className="bg-label">{tFees("tiers")}</legend>
            {tiers.map((tier, i) => (
              <div key={i} data-testid={`tier-${tier.kind}`} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end", border: "1px solid var(--bg-rule)", padding: 10 }}>
                <strong style={{ flexBasis: "100%", fontSize: "0.8125rem" }}>{tFees(`kind.${tier.kind}`)}</strong>
                {tier.kind === "YOUTH" && (
                  <label className="bg-field" style={{ width: 150 }}>
                    <span className="bg-label">{tFees("maxAge")}</span>
                    <input type="number" min={1} max={99} className="bg-input" value={tier.maxAge} onChange={(e) => change(i, { maxAge: Math.min(99, Math.max(1, Math.trunc(Number(e.target.value)) || 1)) })} />
                  </label>
                )}
                {tier.kind === "EARLY_BIRD" && (
                  <label className="bg-field" style={{ width: 180 }}>
                    <span className="bg-label">{tFees("until")}</span>
                    <input type="date" className="bg-input" value={tier.until} onChange={(e) => e.target.value && change(i, { until: e.target.value })} />
                  </label>
                )}
                {tier.kind === "TITLE" && (
                  <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: "4px 12px" }}>
                    <legend className="bg-label">{tFees("titles")}</legend>
                    {CHESS_TITLES.map((title) => (
                      <label key={title} style={{ display: "inline-flex", gap: 4, alignItems: "center", fontSize: "0.8125rem" }}>
                        <input
                          type="checkbox"
                          checked={tier.titles.includes(title)}
                          onChange={(e) => {
                            const titles = CHESS_TITLES.filter((x) => (x === title ? e.target.checked : tier.titles.includes(x)));
                            // One title at least: without any the tier means nobody.
                            if (titles.length > 0) change(i, { titles });
                          }}
                        />
                        {title}
                      </label>
                    ))}
                  </fieldset>
                )}
                <label className="bg-field" style={{ width: 130 }}>
                  <span className="bg-label">{tFees("price")}</span>
                  <input type="number" min={0} step="0.01" className="bg-input" defaultValue={tier.price} onChange={(e) => change(i, { price: amount(e.target.value) })} />
                </label>
                <button type="button" className="bg-btn ghost sm" onClick={() => save(tiers.filter((_, k) => k !== i))} aria-label={`${tFees("removeTier")}: ${tFees(`kind.${tier.kind}`)}`}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {(["YOUTH", "TITLE", "EARLY_BIRD"] as const).map((kind) => (
                <button key={kind} type="button" className="bg-btn ghost sm" disabled={tiers.length >= 20} onClick={() => add(kind)}>
                  <Plus className="h-4 w-4" aria-hidden="true" /> {tFees(`kind.${kind}`)}
                </button>
              ))}
            </div>
            {help(tFees("tiersHelp"))}
          </fieldset>
          <div className="bg-field" style={{ marginTop: 14 }}>
            <label htmlFor="organizerAddress" className="bg-label">{tFees("organizerAddress")}</label>
            <textarea id="organizerAddress" rows={3} className="bg-input" style={{ height: "auto" }} {...register("organizerAddress", { setValueAs: (v) => v || null })} />
            {errMsg(errors.organizerAddress?.message)}
            {help(tFees("organizerAddressHelp"))}
          </div>
        </>
      )}
    </div>
  );
}
