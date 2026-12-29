import { describe, it, expect } from "vitest";
import { guessPlayerField, parseCsvPlayers, previewCsv } from "../csv-parser";

const mapping = {
  Name: "name",
  Rating: "ratingNational",
  Club: "club",
} as const;

describe("previewCsv / parseCsvPlayers — file-level edges", () => {
  it("previewCsv throws on an empty / whitespace-only file", () => {
    expect(() => previewCsv("")).toThrow("File is empty");
    expect(() => previewCsv("\n \n\t\n")).toThrow("File is empty");
  });

  it("parseCsvPlayers throws when only a header row is present", () => {
    expect(() => parseCsvPlayers("Name,Rating,Club", mapping)).toThrow(
      "File must have at least a header row and one data row",
    );
  });

  it("handles CRLF line endings and a trailing newline", () => {
    const content = "Name,Rating,Club\r\nJohn Doe,1900,SC Bern\r\n";
    const players = parseCsvPlayers(content, mapping);
    expect(players).toHaveLength(1);
    expect(players[0]!.name).toBe("John Doe");
    expect(players[0]!.ratingNational).toBe(1900);
  });

  it("skips blank lines in the middle of the file", () => {
    const content = "Name,Rating,Club\nJohn Doe,1900,SC Bern\n\n   \nJane Roe,1800,SC Chur";
    const players = parseCsvPlayers(content, mapping);
    expect(players.map((p) => p.name)).toEqual(["John Doe", "Jane Roe"]);
  });

  it("strips a UTF-8 BOM on the first header (String.trim removes U+FEFF)", () => {
    const content = "﻿Name,Rating,Club\nJohn Doe,1900,SC Bern";
    const { headers } = previewCsv(content);
    expect(headers).toEqual(["Name", "Rating", "Club"]);
    const players = parseCsvPlayers(content, mapping);
    expect(players[0]!.name).toBe("John Doe");
  });

  it("previewCsv returns at most 3 data rows", () => {
    const content = ["Name,Rating", "A,1", "B,2", "C,3", "D,4", "E,5"].join("\n");
    const { preview } = previewCsv(content);
    expect(preview).toEqual([
      ["A", "1"],
      ["B", "2"],
      ["C", "3"],
    ]);
  });
});

describe("parseCsvPlayers — row/field edges", () => {
  it("tolerates rows with fewer columns than headers (missing fields keep defaults)", () => {
    const content = "Name,Rating,Club\nJohn Doe";
    const players = parseCsvPlayers(content, mapping);
    expect(players).toHaveLength(1);
    expect(players[0]!.name).toBe("John Doe");
    expect(players[0]!.ratingNational).toBe(0);
    expect(players[0]!.club).toBeUndefined();
  });

  it("skips rows whose mapped name column is empty", () => {
    const content = "Name,Rating,Club\n,1900,SC Bern\nJane Roe,1800,SC Chur";
    const players = parseCsvPlayers(content, mapping);
    expect(players.map((p) => p.name)).toEqual(["Jane Roe"]);
  });

  it("coerces non-numeric ratings to 0 and truncates decimals via parseInt", () => {
    const content = "Name,Rating,Club\nA,abc,X\nB,1900.7,Y";
    const players = parseCsvPlayers(content, mapping);
    expect(players[0]!.ratingNational).toBe(0);
    expect(players[1]!.ratingNational).toBe(1900);
  });

  it("maps kFactor: numeric parses, '0' and garbage become undefined", () => {
    const kMapping = { Name: "name", K: "kFactor" } as const;
    const content = "Name,K\nA,20\nB,0\nC,foo";
    const players = parseCsvPlayers(content, kMapping);
    expect(players[0]!.kFactor).toBe(20);
    expect(players[1]!.kFactor).toBeUndefined();
    expect(players[2]!.kFactor).toBeUndefined();
  });

  it("ignores mapping entries whose column is not in the header row", () => {
    const content = "Name,Rating\nJohn Doe,1900";
    const players = parseCsvPlayers(content, { ...mapping, Ghost: "club" } as Record<
      string,
      "name" | "ratingNational" | "club"
    >);
    expect(players).toHaveLength(1);
    expect(players[0]!.club).toBeUndefined();
  });

  it("fills every mappable field from a full row", () => {
    const fullMapping = {
      Name: "name",
      Title: "title",
      RN: "ratingNational",
      RI: "ratingInternational",
      Fide: "fideId",
      Nat: "nationalId",
      Fed: "federation",
      Club: "club",
      Sex: "sex",
      Born: "birthDate",
    } as const;
    const content =
      "Name,Title,RN,RI,Fide,Nat,Fed,Club,Sex,Born\n" +
      "Doe John,GM,2100,2200,1503014,D123,GER,SC Bern,m,1990-11-30";
    const players = parseCsvPlayers(content, fullMapping);
    expect(players[0]).toMatchObject({
      name: "Doe John",
      title: "GM",
      ratingNational: 2100,
      ratingInternational: 2200,
      fideId: "1503014",
      nationalId: "D123",
      federation: "GER",
      club: "SC Bern",
      sex: "m",
      birthDate: "1990-11-30",
    });
  });
});

describe("guessPlayerField — header alias table", () => {
  it.each([
    ["Name", "name"],
    ["player", "name"],
    ["Player Name", "name"],
    ["Title", "title"],
    ["Rating", "ratingNational"],
    ["ELO", "ratingInternational"],
    ["Rtg", "ratingNational"],
    ["rtg nat", "ratingNational"],
    ["National Rating", "ratingNational"],
    ["Rtg Int", "ratingInternational"],
    ["FIDE Rating", "ratingInternational"],
    ["International Rating", "ratingInternational"],
    ["FIDE ID", "fideId"],
    ["fideid", "fideId"],
    ["fide_id", "fideId"],
    ["FIDE", "fideId"],
    ["ID", "nationalId"],
    ["National ID", "nationalId"],
    ["nat_id", "nationalId"],
    ["Federation", "federation"],
    ["Fed", "federation"],
    ["Club", "club"],
    ["Sex", "sex"],
    ["Gender", "sex"],
    ["Birth", "birthDate"],
    ["Birthdate", "birthDate"],
    ["Birth Date", "birthDate"],
    ["DOB", "birthDate"],
    ["Born", "birthDate"],
    ["K", "kFactor"],
    ["K-Factor", "kFactor"],
    ["k factor", "kFactor"],
    ["kfactor", "kFactor"],
    ["Grade", "klassenstufe"],
    ["Grade level", "klassenstufe"],
    ["Klasse", "klassenstufe"],
    ["Klassenstufe", "klassenstufe"],
    ["Kl", "klassenstufe"],
  ] as const)("maps header %j to %s (case-insensitive, trimmed)", (header, field) => {
    expect(guessPlayerField(header)).toBe(field);
    expect(guessPlayerField(`  ${header.toUpperCase()}  `)).toBe(field);
  });

  it("maps unknown headers to skip", () => {
    expect(guessPlayerField("Comment")).toBe("skip");
    expect(guessPlayerField("")).toBe("skip");
  });
});

describe("remark columns (docs/plans/jonas-swt-overwrite-remarks-age-class.md)", () => {
  it("guesses an explicit public remark as public, a bare remark as the staff remark", () => {
    expect(guessPlayerField("Public remark")).toBe("publicRemark");
    expect(guessPlayerField("Öffentliche Bemerkung")).toBe("publicRemark");
    // Never published by a guess.
    expect(guessPlayerField("Bemerkung")).toBe("staffRemark");
    expect(guessPlayerField("Remarks")).toBe("staffRemark");
    expect(guessPlayerField("Interne Bemerkung")).toBe("staffRemark");
  });

  it("fills both remarks from their mapped columns", () => {
    const csv = "Name,Info,Intern\nAnna,Arrives in round 2,Pays on site\nBen,,";
    const players = parseCsvPlayers(csv, { Name: "name", Info: "publicRemark", Intern: "staffRemark" });
    expect(players.map((p) => [p.name, p.publicRemark, p.staffRemark])).toEqual([
      ["Anna", "Arrives in round 2", "Pays on site"],
      ["Ben", undefined, undefined],
    ]);
  });
});

describe("parseCsvPlayers — grade level (FINDING-35)", () => {
  it("a column mapped to klassenstufe fills the player's grade level as written", () => {
    const csv = "Name,Klasse\nAnna,Kl 3/4\nBen,5a\nCem,";
    const players = parseCsvPlayers(csv, { Name: "name", Klasse: "klassenstufe" });
    expect(players.map((p) => [p.name, p.klassenstufe])).toEqual([
      ["Anna", "Kl 3/4"],
      ["Ben", "5a"],
      ["Cem", undefined],
    ]);
  });
});
