import { describe, expect, it } from "vitest";
import { feeSettings, isTiersText, quoteFee, type FeeTier } from "../tiers";

const tiers: FeeTier[] = [
  { kind: "YOUTH", maxAge: 18, price: 15 },
  { kind: "TITLE", titles: ["GM", "IM"], price: 0 },
  { kind: "EARLY_BIRD", until: "2027-03-01", price: 20 },
];
const fees = { amount: 30, tiers, day: "2027-05-01" };
const early = new Date("2027-02-01T10:00:00Z");
const late = new Date("2027-04-01T10:00:00Z");

describe("quoteFee", () => {
  it("lets a young early bird pay the lower of the two prices, not both reductions", () => {
    expect(quoteFee(fees, { birthDate: "2010-06-01" }, early)).toEqual({ amount: 15, reason: tiers[0] });
    const cheapEarly = { ...fees, tiers: [tiers[0], { ...tiers[2], price: 10 } as FeeTier] };
    expect(quoteFee(cheapEarly, { birthDate: "2010-06-01" }, early)?.amount).toBe(10);
  });
  it("knows each tier and the normal price", () => {
    expect(quoteFee(fees, { birthDate: "1980" }, late)).toEqual({ amount: 30, reason: { kind: "NORMAL" } });
    expect(quoteFee(fees, { birthDate: "1980" }, early)?.reason.kind).toBe("EARLY_BIRD");
    expect(quoteFee(fees, { title: "GM" }, late)?.amount).toBe(0);
    expect(quoteFee(fees, { title: "FM" }, late)?.amount).toBe(30);
  });
  it("counts the age by the year of the tournament", () => {
    expect(quoteFee(fees, { birthDate: "2009-12-31" }, late)?.amount).toBe(15);
    expect(quoteFee(fees, { birthDate: "2008-12-31" }, late)?.amount).toBe(30);
    expect(quoteFee(fees, { birthDate: null }, late)?.amount).toBe(30);
  });
  it("ends the early bird with the day in Germany", () => {
    expect(quoteFee(fees, {}, new Date("2027-03-01T22:59:00Z"))?.amount).toBe(20);
    expect(quoteFee(fees, {}, new Date("2027-03-01T23:01:00Z"))?.amount).toBe(30);
  });
  it("never makes a tier dearer than the normal price, and has no price without one", () => {
    expect(quoteFee({ ...fees, amount: 10 }, { birthDate: "2015" }, early)).toEqual({ amount: 10, reason: { kind: "NORMAL" } });
    expect(quoteFee({ ...fees, amount: null }, {}, early)).toBeNull();
    expect(quoteFee({ ...fees, amount: 0, tiers: [] }, {}, early)?.amount).toBe(0);
  });
});

it("reads the tournament's columns, and refuses text that is no list of tiers", () => {
  expect(feeSettings({ entryFeeAmount: "25.50", entryFeeTiers: JSON.stringify(tiers), dateFrom: new Date("2027-05-01") })).toEqual({ amount: 25.5, tiers, day: "2027-05-01" });
  expect(feeSettings({ entryFeeAmount: null, entryFeeTiers: "broken", dateFrom: null })).toEqual({ amount: null, tiers: [], day: null });
  expect(isTiersText(null)).toBe(true);
  expect(isTiersText('[{"kind":"YOUTH","maxAge":0,"price":5}]')).toBe(false);
});
