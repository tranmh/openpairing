/**
 * Who gets the tournament mails the arbiter's event sends (reminders, the
 * tournament-completed mail): one mail per address, whatever the casing a
 * parent typed for each child, in the address's most frequent locale.
 */
import { describe, it, expect } from "vitest";
import { groupByNormalizedEmail } from "../recipient-groups";
import { emailEquals, normalizeEmail, sameEmail } from "@/lib/email/address";

type Row = { id: string; email: string | null; preferredLocale: string };
const row = (id: string, email: string | null, preferredLocale = "de"): Row => ({ id, email, preferredLocale });

describe("normalizeEmail / sameEmail / emailEquals", () => {
  it.each([
    ["Anna@Example.COM", "anna@example.com"],
    ["  anna@example.com\t", "anna@example.com"],
    ["ANNA.MÜLLER@BEISPIEL.DE", "anna.müller@beispiel.de"],
    ["a@b", "a@b"],
  ])("normalizeEmail(%j) = %j", (input, expected) => {
    expect(normalizeEmail(input)).toBe(expected);
  });

  it("the same address typed with different case and blanks is the same", () => {
    expect(sameEmail(" Max@Club.de", "max@club.DE ")).toBe(true);
  });

  it("different addresses are different, even when only a dot differs (no Gmail folding)", () => {
    expect(sameEmail("max.m@club.de", "maxm@club.de")).toBe(false);
  });

  it("a plus tag is part of the address", () => {
    expect(sameEmail("max+chess@club.de", "max@club.de")).toBe(false);
  });

  it.each([
    [null, "a@b.de"],
    ["a@b.de", undefined],
    ["", ""],
    [null, null],
  ])("a missing address never matches (%j, %j)", (a, b) => {
    expect(sameEmail(a, b)).toBe(false);
  });

  it("emailEquals builds the case-insensitive filter on the normalized address", () => {
    expect(emailEquals(" Anna@X.com ")).toEqual({ equals: "anna@x.com", mode: "insensitive" });
  });
});

describe("groupByNormalizedEmail", () => {
  it("no players: no mail", () => {
    expect(groupByNormalizedEmail([])).toEqual([]);
  });

  it("players without an email (null, empty, blanks) are skipped", () => {
    expect(groupByNormalizedEmail([row("a", null), row("b", ""), row("c", "   ")])).toEqual([]);
  });

  it("a parent who registered two children with different casing gets one mail listing both, in input order", () => {
    const out = groupByNormalizedEmail([row("kid1", "Eltern@Mail.de"), row("kid2", "eltern@mail.DE ")]);
    expect(out).toHaveLength(1);
    expect(out[0].email).toBe("eltern@mail.de");
    expect(out[0].players.map((p) => p.id)).toEqual(["kid1", "kid2"]);
  });

  it("groups keep the order of the first occurrence of each address", () => {
    const out = groupByNormalizedEmail([row("1", "b@x.de"), row("2", "a@x.de"), row("3", "B@x.de")]);
    expect(out.map((g) => g.email)).toEqual(["b@x.de", "a@x.de"]);
  });

  it("the most frequent locale of the group wins", () => {
    const out = groupByNormalizedEmail([row("1", "a@x.de", "en"), row("2", "a@x.de", "fr"), row("3", "A@x.de", "en")]);
    expect(out[0].locale).toBe("en");
  });

  it("a locale tie takes the fallback, whatever the row order", () => {
    const one = groupByNormalizedEmail([row("1", "a@x.de", "en"), row("2", "a@x.de", "fr")], "de");
    const two = groupByNormalizedEmail([row("2", "a@x.de", "fr"), row("1", "a@x.de", "en")], "de");
    expect(one[0].locale).toBe("de");
    expect(two[0].locale).toBe("de");
  });

  it("the default fallback is German (the default locale)", () => {
    const out = groupByNormalizedEmail([row("1", "a@x.de", "en"), row("2", "a@x.de", "ar")]);
    expect(out[0].locale).toBe("de");
  });

  it("a single player keeps their own locale, even an RTL one", () => {
    expect(groupByNormalizedEmail([row("1", "a@x.de", "ar")])[0].locale).toBe("ar");
  });

  it("a tie of the two top locales (2 en, 2 fr, 1 it): the fallback, not the third", () => {
    const out = groupByNormalizedEmail([
      row("1", "a@x.de", "en"),
      row("2", "a@x.de", "en"),
      row("3", "a@x.de", "fr"),
      row("4", "a@x.de", "fr"),
      row("5", "a@x.de", "it"),
    ], "de");
    expect(out[0].locale).toBe("de");
  });

  it("a club address used by 30 players is still one mail", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`p${i}`, i % 2 ? "Club@Verein.de" : "club@verein.de"));
    const out = groupByNormalizedEmail(rows);
    expect(out).toHaveLength(1);
    expect(out[0].players).toHaveLength(30);
  });

  it("each player lands in exactly one group (no loss, no duplicate)", () => {
    const rows = [row("1", "a@x.de"), row("2", null), row("3", "B@x.de"), row("4", "A@X.DE"), row("5", "c@x.de")];
    const out = groupByNormalizedEmail(rows);
    const ids = out.flatMap((g) => g.players.map((p) => p.id)).sort();
    expect(ids).toEqual(["1", "3", "4", "5"]);
  });
});
