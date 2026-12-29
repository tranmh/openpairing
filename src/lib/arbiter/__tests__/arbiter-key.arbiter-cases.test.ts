/**
 * D5.8 (docs/plans/arbiter-case-decisions.md): the arbiter identity key
 * `ArbiterAlias.normalizedName` transliterates like slugs. Expected values by
 * hand from the rule in `normalizeArbiterName`:
 *   format characters removed → white space one space → title prefixes
 *   stripped → transliterate (ä → ae, ö → oe, ü → ue, ß → ss, ø → o, ł → l,
 *   đ / ð → d, ħ → h, ı → i, ŀ → l, æ → ae, œ → oe, þ → th, other accents
 *   dropped) → punctuation / spaces one dash → NFC.
 * The SQL twin in the migration 20261215161000_arbiter_alias_transliterated_keys
 * was compared with this function on every code point (scratch database).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { legacyArbiterKey, normalizeArbiterName } from "@/lib/arbiter/normalize";

vi.mock("@/lib/db", () => ({
  db: {
    arbiterAlias: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { getArbiterTournamentWhere, isFuzzyAliasCandidate } from "@/lib/arbiter/aggregate";

const key = normalizeArbiterName;

describe("German names", () => {
  it.each([
    ["Weiß", "weiss"],
    ["Weiss", "weiss"],
    ["WEISS", "weiss"],
    ["WEIẞ", "weiss"],
    ["Müller", "mueller"],
    ["Mueller", "mueller"],
    ["MÜLLER", "mueller"],
    ["Muller", "muller"],
    ["Groß", "gross"],
    ["Gross", "gross"],
    ["Straße", "strasse"],
    ["Jürgen Söder", "juergen-soeder"],
    ["Björn Höß", "bjoern-hoess"],
    ["Hans-Jürgen Schäfer", "hans-juergen-schaefer"],
    ["Schäfer, Hans-Jürgen", "schaefer-hans-juergen"],
    ["Ännchen Österreicher", "aennchen-oesterreicher"],
    ["Ülker Übel", "uelker-uebel"],
    ["Karl-Heinz Rößler", "karl-heinz-roessler"],
    ["Gerd Fuß", "gerd-fuss"],
    ["Uwe Krüger", "uwe-krueger"],
    ["Uwe Krueger", "uwe-krueger"],
    ["Klaus Möller", "klaus-moeller"],
    ["Jörg Heß", "joerg-hess"],
    ["Dörte Schütz", "doerte-schuetz"],
    ["Bärbel Kühn", "baerbel-kuehn"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });

  it("'Weiß' and 'Weiss' are one arbiter, 'Müller' and 'Mueller' too", () => {
    expect(key("Hans Weiß")).toBe(key("Hans Weiss"));
    expect(key("Müller, Hans")).toBe(key("Mueller, Hans"));
  });

  it("'Muller' and 'Müller' stay two arbiters (German practice: ü is ue)", () => {
    expect(key("Muller")).not.toBe(key("Müller"));
  });
});

describe("Scandinavian, Icelandic", () => {
  it.each([
    ["Øster", "oster"],
    ["Søren Kierkegaard", "soren-kierkegaard"],
    ["Bjørn Ødegård", "bjorn-odegard"],
    ["Åsa Ågren", "asa-agren"],
    ["Ærø", "aero"],
    ["Æsir", "aesir"],
    ["Ångström", "angstroem"],
    ["Þór Ásgeirsson", "thor-asgeirsson"],
    ["Guðmundur Þórsson", "gudmundur-thorsson"],
    ["Jón Ólafsson", "jon-olafsson"],
    ["Mäkinen", "maekinen"],
    ["Hämäläinen", "haemaelaeinen"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("Polish, Czech, Slovak, Croatian, Hungarian, Romanian", () => {
  it.each([
    ["Łódź", "lodz"],
    ["Paweł Wałęsa", "pawel-walesa"],
    ["Grzegorz Żółć", "grzegorz-zolc"],
    ["Michał Krasenkow", "michal-krasenkow"],
    ["Ŀl", "ll"],
    ["Dvořák", "dvorak"],
    ["Čapek", "capek"],
    ["Ševčík", "sevcik"],
    ["Řezníček", "reznicek"],
    ["Ľubomír Ftáčnik", "lubomir-ftacnik"],
    ["Đorđe Ðukić", "dorde-dukic"],
    ["Ivan Šarić", "ivan-saric"],
    ["Lékó Péter", "leko-peter"],
    ["Erdős Pál", "erdos-pal"],
    ["Ștefan Țurcanu", "stefan-turcanu"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("French, Spanish, Portuguese, Italian, Catalan", () => {
  it.each([
    ["François Étienne", "francois-etienne"],
    ["Hélène Noël", "helene-noel"],
    ["Cœur", "coeur"],
    ["Œuvre", "oeuvre"],
    ["José Muñoz", "jose-munoz"],
    ["Peña", "pena"],
    ["Ñandú", "nandu"],
    ["João Gonçalves", "joao-goncalves"],
    ["Niccolò Pérez", "niccolo-perez"],
    ["Col·lell", "col-lell"],
    ["d'Artagnan", "d-artagnan"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("Turkish dotted / dotless i, Azerbaijani", () => {
  it.each([
    ["İsmail Işık", "ismail-isik"],
    ["ISTANBUL", "istanbul"],
    ["ıIİi", "iiii"],
    ["Şükrü Öztürk", "suekrue-oeztuerk"], // ü → ue for every language, as in slugs,
    ["Ağaoğlu", "agaoglu"],
    ["Əliyev", "əliyev"],
    ["Ərdoğan Əliyev", "ərdogan-əliyev"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("Vietnamese", () => {
  it.each([
    ["Nguyễn Văn Đặng", "nguyen-van-dang"],
    ["Trần Thị Thu Hà", "tran-thi-thu-ha"],
    ["Lê Quang Liêm", "le-quang-liem"],
    ["Phạm Đức Thắng", "pham-duc-thang"],
    ["Hoàng Thị Bảo Trâm", "hoang-thi-bao-tram"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("Other scripts keep their letters (never an empty key)", () => {
  it.each([
    ["Иванов, Иван", "иванов-иван"],
    ["ИВАНОВ ИВАН", "иванов-иван"],
    ["Сергей Карякин", "сергеи-карякин"], // й → и: its breve U+0306 is an accent of the dropped block
    ["Ёлкин", "елкин"],
    ["Παπαδόπουλος", "παπαδοπουλος"],
    ["ΠΑΠΑΔΟΠΟΥΛΟΣ", "παπαδοπουλος"], // final sigma ς
    ["田中 太郎", "田中-太郎"],
    ["김철수", "김철수"],
    ["राम कुमार", "राम-कुमार"],
    ["محمد علي", "محمد-علي"],
    ["שלום כהן", "שלום-כהן"],
    ["Иванов Ivan", "иванов-ivan"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("Composed vs decomposed (NFC / NFD), invisible characters, white space", () => {
  it.each([
    ["Müller", "mueller"], // ü written as u + combining diaeresis
    ["Nguyễn", "nguyen"],
    ["Étienne", "etienne"],
    ["Schmidt​Hans", "schmidthans"], // zero-width space removed, not a break
    ["Mül‍ler", "mueller"],
    ["Schmidt­Hans", "schmidthans"], // soft hyphen
    ["﻿Müller", "mueller"],
    ["‎Müller‏", "mueller"],
    ["Hans Müller", "hans-mueller"],
    ["Hans　Müller", "hans-mueller"],
    ["Hans Müller", "hans-mueller"],
    ["Hans\tMüller", "hans-mueller"],
    ["Hans\nMüller", "hans-mueller"],
    ["  Hans    Müller  ", "hans-mueller"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });

  it("the composed and the decomposed spelling are one arbiter", () => {
    expect(key("Jürgen Weiß".normalize("NFD"))).toBe(key("Jürgen Weiß".normalize("NFC")));
    expect(key("Nguyễn".normalize("NFD"))).toBe(key("Nguyễn"));
  });
});

describe("Punctuation, apostrophes, hyphens, casing, particles", () => {
  it.each([
    ["O'Brien", "o-brien"],
    ["O’Brien", "o-brien"],
    ["Oʼbrien", "o-brien"], // modifier letter apostrophe U+02BC
    ["Meyer-Lansky", "meyer-lansky"],
    ["Meyer – Lansky", "meyer-lansky"],
    ["Meyer—Lansky", "meyer-lansky"],
    ["Smith,    John", "smith-john"],
    ["Smith . John", "smith-john"],
    ["(Smith) John", "smith-john"],
    ["SMITH john", "smith-john"],
    ["von der Heide", "von-der-heide"],
    ["Von Der Heide", "von-der-heide"],
    ["van der Berg", "van-der-berg"],
    ["de la Cruz", "de-la-cruz"],
    ["Smith2 John", "smith2-john"],
    ["– / –", ""],
    ["", ""],
    ["   ", ""],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });

  it("name order is kept: 'Müller, Hans' and 'Hans Müller' are two keys", () => {
    expect(key("Müller, Hans")).toBe("mueller-hans");
    expect(key("Hans Müller")).toBe("hans-mueller");
  });
});

describe("Titles", () => {
  it.each([
    ["IA Hans Weiß", "hans-weiss"],
    ["Dr. IA Hans Weiß", "hans-weiss"],
    ["IA Dr. Hans Weiß", "hans-weiss"],
    ["dr. dr. Bauer", "bauer"],
    ["DR. BAUER", "bauer"],
    ["Dr.Bauer", "dr-bauer"], // no space after the title: not a prefix
    ["IA Müller", "mueller"], // a no-break space counts as a space
    ["IA​ Müller", "mueller"],
    ["FA Jörg Schäfer", "joerg-schaefer"],
    ["WGM Hou, Yifan", "hou-yifan"],
    ["GM", "gm"],
    ["Dr.", "dr"],
    ["Müller (IA)", "mueller-ia"], // a title after the name is part of the name
    ["Diana Smith", "diana-smith"],
    ["GMS Foo", "gms-foo"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("Every letter the transliteration maps, both cases", () => {
  it.each([
    ["Aäb", "aaeb"], ["AÄB", "aaeb"],
    ["Aöb", "aoeb"], ["AÖB", "aoeb"],
    ["Aüb", "aueb"], ["AÜB", "aueb"],
    ["Aßb", "assb"], ["AẞB", "assb"],
    ["Aøb", "aob"], ["AØB", "aob"],
    ["Ałb", "alb"], ["AŁB", "alb"],
    ["Ađb", "adb"], ["AĐB", "adb"],
    ["Aðb", "adb"], ["AÐB", "adb"],
    ["Aħb", "ahb"], ["AĦB", "ahb"],
    ["Aıb", "aib"],
    ["Aŀb", "alb"], ["AĿB", "alb"],
    ["Aæb", "aaeb"], ["AÆB", "aaeb"],
    ["Aœb", "aoeb"], ["AŒB", "aoeb"],
    ["Aþb", "athb"], ["AÞB", "athb"],
  ])("%j → %j", (raw, expected) => {
    expect(key(raw)).toBe(expected);
  });
});

describe("Idempotent", () => {
  it.each([
    "Dr. IA Hans Weiß", "Иванов, Иван", "田中 太郎", "김철수", "Nguyễn Văn Đặng", "ΠΑΠΑΔΟΠΟΥΛΟΣ",
    "राम कुमार", "O’Brien", "Ærø", "İsmail Işık",
  ])("key(key(%j)) = key(%j)", (raw) => {
    expect(key(key(raw))).toBe(key(raw));
  });
});

describe("legacyArbiterKey: the rule before D5.8 (old links, rows left alone)", () => {
  it.each([
    ["Groß", "gro"],
    ["Müller", "muller"],
    ["IA Øster", "ster"],
    ["Dr. IA Hans Weiß", "hans-wei"],
    ["Иванов, Иван", ""],
  ])("%j → %j", (raw, expected) => {
    expect(legacyArbiterKey(raw)).toBe(expected);
  });
});

describe("alias upsert: one row per arbiter", () => {
  beforeEach(() => {
    vi.mocked(db.arbiterAlias.findUnique).mockReset();
    vi.mocked(db.arbiterAlias.findFirst).mockReset().mockResolvedValue(null);
    vi.mocked(db.arbiterAlias.create).mockReset();
    vi.mocked(db.arbiterAlias.update).mockReset();
  });

  it("'Hans Weiss' after 'Hans Weiß' is appended to the same row", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce({
      id: "a1",
      rawNames: ["Hans Weiß"],
      userId: null,
    } as never);
    vi.mocked(db.arbiterAlias.update).mockResolvedValueOnce({ id: "a1" } as never);
    await upsertArbiterAlias("Hans Weiss");
    expect(db.arbiterAlias.findUnique).toHaveBeenCalledWith({
      where: { normalizedName: "hans-weiss" },
      select: { id: true, rawNames: true, userId: true },
    });
    expect(db.arbiterAlias.update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { rawNames: { push: "Hans Weiss" } },
    });
    expect(db.arbiterAlias.create).not.toHaveBeenCalled();
  });

  it("a Cyrillic name gets its own row (was skipped before D5.8)", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.arbiterAlias.create).mockResolvedValueOnce({ id: "a2" } as never);
    await upsertArbiterAlias("Иванов, Иван");
    expect(db.arbiterAlias.create).toHaveBeenCalledWith({
      data: { normalizedName: "иванов-иван", rawNames: ["Иванов, Иван"] },
    });
  });

  it("a row the migration left under its old key ('hans-wei') holding this name is reused", async () => {
    // The old-key row is looked up first (review R1, finding 3); the
    // new-key row is then not read at all.
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce({ id: "old", normalizedName: "hans-wei" } as never);
    vi.mocked(db.arbiterAlias.findFirst).mockResolvedValueOnce({ id: "old" } as never);
    const row = await upsertArbiterAlias("Hans Weiß");
    expect(db.arbiterAlias.findFirst).toHaveBeenCalledWith({
      where: { normalizedName: "hans-wei", rawNames: { has: "Hans Weiß" } },
      select: { id: true },
    });
    expect(row).toEqual({ id: "old", normalizedName: "hans-wei" });
    expect(db.arbiterAlias.create).not.toHaveBeenCalled();
  });

  it("another name sharing that old key is not reused: a new row under the new key", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.arbiterAlias.create).mockResolvedValueOnce({ id: "n" } as never);
    await upsertArbiterAlias("Hans Weiß");
    expect(db.arbiterAlias.create).toHaveBeenCalledWith({
      data: { normalizedName: "hans-weiss", rawNames: ["Hans Weiß"] },
    });
  });

  it("no old-key search when the old key equals the new one", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.arbiterAlias.create).mockResolvedValueOnce({ id: "n" } as never);
    await upsertArbiterAlias("John Smith");
    expect(db.arbiterAlias.findFirst).not.toHaveBeenCalled();
  });
});

describe("statistics: 'Weiß' and 'Weiss' are one arbiter", () => {
  it("the stub's tournament set covers both spellings of its row", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockReset().mockResolvedValueOnce({
      rawNames: ["Hans Weiß", "Hans Weiss"],
      userId: null,
    } as never);
    const where = await getArbiterTournamentWhere({ kind: "stub", aliasId: "a1" });
    expect(where).toMatchObject({ chiefArbiter: { in: ["Hans Weiß", "Hans Weiss"] } });
  });

  it("the alias suggestion matches a user 'Hans Weiss' to the key 'hans-weiss'", () => {
    expect(isFuzzyAliasCandidate("Hans Weiss", key("Hans Weiß"))).toBe(true);
    expect(isFuzzyAliasCandidate("Jörg Müller", "mueller-j")).toBe(true);
  });
});
