import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateXML } from "xmllint-wasm";
import { XMLParser } from "fast-xml-parser";
import {
  buildDwzExport,
  tournamentUuidFromId,
  DwzExportNotSupportedError,
  DwzExportValidationError,
  type DwzTournamentData,
  type DwzPlayer,
  type DwzGame,
} from "../dwz-export";

const XSD_PATH = join(__dirname, "fixtures", "dsb-dwz-tournament-2.5.1.xsd");
const XSD_CONTENTS = readFileSync(XSD_PATH, "utf8");

/**
 * Validate an instance document against the committed XSD via xmllint-wasm
 * (WASM build of libxml2 — runs everywhere, no native xmllint required).
 * Throws with the validator's messages when the document does not conform.
 */
async function validateAgainstXsd(xml: string): Promise<void> {
  const result = await validateXML({
    xml: [{ fileName: "report.xml", contents: xml }],
    schema: [{ fileName: "dsb-dwz-tournament-2.5.1.xsd", contents: XSD_CONTENTS }],
  });
  if (!result.valid) {
    throw new Error(
      `DWZ XML failed XSD validation:\n${result.errors.map((e) => e.rawMessage).join("\n")}`,
    );
  }
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
function toArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

const options = {
  fileUUID: "11111111-2222-3333-4444-555555555555",
  creationDate: new Date("2026-03-18T10:00:00.000Z"),
  system: "OpenPairing2-Test",
};

const tournament: DwzTournamentData = {
  id: "ckxtournament0001",
  name: "Berliner Stadtmeisterschaft 2026",
  type: "SWISS",
  location: "Berlin",
  timeControl: "90/40+30+30",
  dateFrom: new Date("2026-03-15"),
  dateTo: new Date("2026-03-17"),
  rounds: 5,
  website: "https://example.org/turnier",
  remarks: "Testturnier",
  ageGroups: null,
  sender: "Dr. Werner Schmidt",
};

const players: DwzPlayer[] = [
  {
    startingRank: 1,
    name: "Müller, Hans",
    ratingInternational: 2150,
    fideId: "4600001",
    nationalId: "C0101-1014",
    pkz: "10203040",
    club: "SC Berlin",
    birthDate: new Date("1990-06-15"),
    sex: "M",
    active: true,
  },
  {
    startingRank: 2,
    name: "Schmidt, Anna",
    ratingInternational: 0,
    fideId: null,
    nationalId: "C0202-2025",
    pkz: "50607080",
    club: "SK Hamburg",
    birthDate: new Date("1995-01-01"),
    sex: "F",
    active: true,
  },
  {
    startingRank: 3,
    name: "Weber, Peter",
    ratingInternational: 0,
    fideId: null,
    nationalId: "C0303-3036",
    pkz: "11223344",
    club: "SV München",
    birthDate: new Date("1985-07-20"),
    sex: "M",
    active: true,
  },
];

const games: DwzGame[] = [
  { round: 1, whiteStartingRank: 1, blackStartingRank: 2, result: "WHITE_WIN" },
  { round: 1, whiteStartingRank: 3, blackStartingRank: null, result: "BYE" },
];

function build(
  t: Partial<DwzTournamentData> = {},
  p: DwzPlayer[] = players,
  g: DwzGame[] = games,
) {
  return buildDwzExport({ ...tournament, ...t }, p, g, options);
}

describe("buildDwzExport (DSB_DWZ_TournamentReport 2.5)", () => {
  describe("document shape", () => {
    it("emits an XML declaration", () => {
      expect(build()).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    });

    it("uses the DSB namespace, root element and format version", () => {
      const xml = build();
      expect(xml).toContain("<DSB_DWZ_TournamentReport");
      expect(xml).toContain('xmlns="http://www.schachbund.de/XMLSchema"');
      expect(xml).toContain('version="2.5"');
      expect(xml).toContain("</DSB_DWZ_TournamentReport>");
    });

    it("does not emit the legacy dwz-auswertung structure", () => {
      const xml = build();
      expect(xml).not.toContain("dwz-auswertung");
      expect(xml).not.toContain("<teilnehmer>");
    });
  });

  describe("header", () => {
    it("includes creationDate, sender, system and fileUUID", () => {
      const report = parser.parse(build()).DSB_DWZ_TournamentReport;
      expect(report.header.creationDate).toBe("2026-03-18T10:00:00.000Z");
      expect(report.header.sender).toBe("Dr. Werner Schmidt");
      expect(report.header.system).toBe("OpenPairing2-Test");
      expect(report.header.fileUUID).toBe(options.fileUUID);
    });

    it.each([[null], [""], ["   "]])(
      "falls back sender %j to the producing system default (never an empty <sender/>)",
      (sender) => {
        const report = parser.parse(build({ sender })).DSB_DWZ_TournamentReport;
        expect(report.header.sender).toBe("OpenPairing2");
      },
    );

    it("trims surrounding whitespace from the sender", () => {
      const report = parser.parse(build({ sender: "  Dr. Werner Schmidt  " }))
        .DSB_DWZ_TournamentReport;
      expect(report.header.sender).toBe("Dr. Werner Schmidt");
    });

    it("generates a random fileUUID when none is supplied", () => {
      const xml = buildDwzExport(tournament, players, games);
      const report = parser.parse(xml).DSB_DWZ_TournamentReport;
      expect(String(report.header.fileUUID)).toMatch(
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      );
    });
  });

  describe("tournament metadata", () => {
    it("maps the core fields", () => {
      const t = parser.parse(build()).DSB_DWZ_TournamentReport.tournament;
      expect(t.label).toBe("Berliner Stadtmeisterschaft 2026");
      expect(t.tournamentType).toBe("SW");
      expect(t.timecontrol).toBe("90/40+30+30");
      expect(t.rounds).toBe(5);
      expect(t.startDate).toBe("2026-03-15");
      expect(t.endDate).toBe("2026-03-17");
      expect(t.location).toBe("Berlin");
      expect(t.url).toBe("https://example.org/turnier");
      expect(t.notes).toBe("Testturnier");
    });

    it("derives a stable RFC 4122 v5 tournamentUUID from the id", () => {
      const t = parser.parse(build()).DSB_DWZ_TournamentReport.tournament;
      expect(t.tournamentUUID).toBe(tournamentUuidFromId(tournament.id));
      // version nibble must be 5, variant high bits 10xx (8/9/a/b)
      expect(String(t.tournamentUUID)).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    });

    it("omits optional url/notes/ageClass when empty", () => {
      const t = parser.parse(
        build({ website: null, remarks: null, ageGroups: null }),
      ).DSB_DWZ_TournamentReport.tournament;
      expect(t.url).toBeUndefined();
      expect(t.notes).toBeUndefined();
      expect(t.ageClass).toBeUndefined();
    });

    it("includes ageClass when set", () => {
      const t = parser.parse(build({ ageGroups: "U18" }))
        .DSB_DWZ_TournamentReport.tournament;
      expect(t.ageClass).toBe("U18");
    });

    it("falls back endDate to startDate when dateTo is null", () => {
      const t = parser.parse(build({ dateTo: null }))
        .DSB_DWZ_TournamentReport.tournament;
      expect(t.endDate).toBe("2026-03-15");
    });

    it("raises <rounds> to the highest game round when games exceed the declared count", () => {
      // KO brackets create rounds beyond tournament.rounds without ever
      // updating it; the XSD forbids a game round above tournament/rounds.
      const t = parser.parse(
        build({ rounds: 3 }, players, [
          ...games,
          { round: 5, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" },
        ]),
      ).DSB_DWZ_TournamentReport.tournament;
      expect(t.rounds).toBe(5);
    });

    it("keeps the declared <rounds> when it already covers every game round", () => {
      const t = parser.parse(build({ rounds: 7 }))
        .DSB_DWZ_TournamentReport.tournament;
      expect(t.rounds).toBe(7);
    });
  });

  describe("tournament type mapping", () => {
    it.each([
      ["SWISS", "SW"],
      ["ROUND_ROBIN", "SR"],
      ["KNOCKOUT", "SC"],
      ["RR_TEAM", "TR"],
      ["SWISS_TEAM", "TW"],
      ["KNOCKOUT_TEAM", "TC"],
      ["WAM", "SW"],
    ])("maps %s to %s", (type, expected) => {
      const t = parser.parse(build({ type })).DSB_DWZ_TournamentReport.tournament;
      expect(t.tournamentType).toBe(expected);
    });

    it("throws DwzExportNotSupportedError for an unknown type", () => {
      expect(() => build({ type: "BUGHOUSE" })).toThrow(
        DwzExportNotSupportedError,
      );
    });
  });

  describe("players", () => {
    it("emits one player per included participant with the schema fields", () => {
      const list = toArray(
        parser.parse(build()).DSB_DWZ_TournamentReport.players.player,
      );
      expect(list).toHaveLength(3);
      const p1 = list[0];
      expect(p1.tournamentPlayerNumber).toBe(1);
      expect(p1.dsbId).toBe(10203040); // pkz
      expect(p1.surname).toBe("Müller");
      expect(p1.forename).toBe("Hans");
      expect(p1.dobYear).toBe(1990);
      expect(p1.dobDate).toBe("1990-06-15");
      expect(p1.vkz).toBe("C0101");
      expect(p1.numberClubMember).toBe(1014);
      expect(p1.club).toBe("SC Berlin");
      expect(p1.fideId).toBe(4600001);
      expect(p1.fideRating).toBe(2150);
      expect(p1.sex).toBe("m");
    });

    it("maps sex F to w and omits it for diverse/unknown", () => {
      const list = toArray(
        parser.parse(build()).DSB_DWZ_TournamentReport.players.player,
      );
      expect(list[1].sex).toBe("w");

      const diverse = parser.parse(
        build({}, [{ ...players[0], sex: "D" }, players[1]]),
      ).DSB_DWZ_TournamentReport.players.player;
      expect(toArray(diverse)[0].sex).toBeUndefined();
    });

    it("omits fideId when absent, zero, or non-numeric", () => {
      const list = toArray(
        parser.parse(build()).DSB_DWZ_TournamentReport.players.player,
      );
      expect(list[1].fideId).toBeUndefined(); // null
      const zero = toArray(
        parser.parse(
          build({}, [{ ...players[0], fideId: "0" }, players[1]]),
        ).DSB_DWZ_TournamentReport.players.player,
      );
      expect(zero[0].fideId).toBeUndefined();
    });

    it("omits fideRating when international rating is 0", () => {
      const list = toArray(
        parser.parse(build()).DSB_DWZ_TournamentReport.players.player,
      );
      expect(list[1].fideRating).toBeUndefined();
    });

    it("omits vkz when the club id is not 5 alphanumeric chars", () => {
      const p = toArray(
        parser.parse(
          build({}, [{ ...players[0], nationalId: "XYZ-1" }, players[1]]),
        ).DSB_DWZ_TournamentReport.players.player,
      );
      expect(p[0].vkz).toBeUndefined();
    });

    it("omits numberClubMember when nationalId lacks a member suffix", () => {
      // Player.clubNumber identifies the CLUB (Vereins-Nr.), not the player's
      // membership number — together with <vkz> the <numberClubMember> forms
      // the DSB person key, so it must never be derived from anything but the
      // nationalId suffix (clubNumber is deliberately not plumbed in at all).
      const p = toArray(
        parser.parse(
          build({}, [{ ...players[0], nationalId: "C0101" }, players[1]]),
        ).DSB_DWZ_TournamentReport.players.player,
      );
      expect(p[0].vkz).toBe("C0101");
      expect(p[0].numberClubMember).toBeUndefined();
    });

    it("places a comma-less single name in BOTH surname and forename", () => {
      // XSD: "Wenn es nur einen Vornamen oder nur einen Nachnamen gibt, dann
      // SOLLTE jeweils in `surname` und `forename` der Name eingetragen
      // werden" — never an empty <forename/>.
      const list = toArray(
        parser.parse(build({}, [{ ...players[0], name: " Madonna " }, players[1]]))
          .DSB_DWZ_TournamentReport.players.player,
      );
      expect(list[0].surname).toBe("Madonna");
      expect(list[0].forename).toBe("Madonna");
    });

    it("omits dobDate for a Jan-1 birth date (year-only inputs are stored as Jan-1)", () => {
      // normalizeBirthDate stores year-only inputs as Jan-1 UTC; the XSD says
      // dobDate is the EXACT birth date and is used for person identification,
      // so a fabricated Jan-1 must not be emitted. dobYear always stays.
      const list = toArray(
        parser.parse(
          build({}, [
            { ...players[0], birthDate: new Date("1990-01-01") },
            players[1],
          ]),
        ).DSB_DWZ_TournamentReport.players.player,
      );
      expect(list[0].dobYear).toBe(1990);
      expect(list[0].dobDate).toBeUndefined();
    });

    it("keeps dobDate for any non-Jan-1 birth date", () => {
      const list = toArray(
        parser.parse(
          build({}, [
            { ...players[0], birthDate: new Date("1990-01-02") },
            players[1],
          ]),
        ).DSB_DWZ_TournamentReport.players.player,
      );
      expect(list[0].dobYear).toBe(1990);
      expect(list[0].dobDate).toBe("1990-01-02");
    });

    it("pads dobYear and dobDate to 4 digits (xs:gYear/xs:date require it)", async () => {
      // Year 190 must emit "0190", not "190" — unpadded years are invalid XML.
      const xml = build({}, [
        { ...players[0], birthDate: new Date("0190-06-15") },
        players[1],
      ]);
      expect(xml).toContain("<dobYear>0190</dobYear>");
      expect(xml).toContain("<dobDate>0190-06-15</dobDate>");
      await expect(validateAgainstXsd(xml)).resolves.toBeUndefined();
    });

    it("includes withdrawn players who played, excludes never-played inactive entries", () => {
      const withWithdrawn: DwzPlayer[] = [
        ...players,
        {
          ...players[0],
          startingRank: 4,
          name: "Played, Withdrawn",
          active: false,
        },
        {
          ...players[0],
          startingRank: 5,
          name: "Never, Played",
          active: false,
        },
      ];
      const moreGames: DwzGame[] = [
        ...games,
        { round: 2, whiteStartingRank: 4, blackStartingRank: 1, result: "DRAW" },
      ];
      const names = toArray(
        parser.parse(build({}, withWithdrawn, moreGames))
          .DSB_DWZ_TournamentReport.players.player,
      ).map((p: { surname: string }) => p.surname);
      expect(names).toContain("Played");
      expect(names).not.toContain("Never");
    });
  });

  describe("games", () => {
    function gamesOf(xml: string) {
      return toArray(parser.parse(xml).DSB_DWZ_TournamentReport.games.game);
    }

    it("emits round, player references and scores for a decisive game", () => {
      const g = gamesOf(build())[0];
      expect(g.round).toBe(1);
      expect(g.tournamentPlayerNumberWhite).toBe(1);
      expect(g.tournamentPlayerNumberBlack).toBe(2);
      expect(g.pointWhite).toBe(1);
      expect(g.pointBlack).toBe(0);
    });

    it.each([
      ["WHITE_WIN", "1", "0"],
      ["BLACK_WIN", "0", "1"],
      ["DRAW", "0.5", "0.5"],
      ["WHITE_WIN_FORFEIT", "+", "-"],
      ["BLACK_WIN_FORFEIT", "-", "+"],
      ["DOUBLE_FORFEIT", "-", "-"],
      // Kampfloses Remis: Score_Type has no half-point walkover, and the XSD
      // mandates "-"/"-" for any game that must not be DWZ-rated regardless
      // of the actual result (cf. the engine-game rule on pointWhite).
      ["DRAW_FORFEIT", "-", "-"],
    ])("maps %s to %s:%s", (result, w, b) => {
      const g = gamesOf(
        build({}, players, [
          { round: 1, whiteStartingRank: 1, blackStartingRank: 2, result },
        ]),
      )[0];
      expect(String(g.pointWhite)).toBe(w);
      expect(String(g.pointBlack)).toBe(b);
    });

    it("represents a bye as noneBlackPlayer with a walkover point", () => {
      const g = gamesOf(build())[1];
      expect(g.tournamentPlayerNumberWhite).toBe(3);
      expect(g.noneBlackPlayer).toBe(true);
      expect(String(g.pointWhite)).toBe("+");
      expect(g.tournamentPlayerNumberBlack).toBeUndefined();
    });

    it.each([
      ["BYE", "+"],
      // A half-point bye awards 0.5, not a full walkover win; the schema
      // ignores the points of none-opponent games for rating anyway.
      ["HALF_POINT_BYE", "0.5"],
      ["ZERO_POINT_BYE", "-"],
    ])("maps bye result %s to pointWhite %s", (result, expected) => {
      const g = gamesOf(
        build({}, players, [
          { round: 1, whiteStartingRank: 1, blackStartingRank: null, result },
        ]),
      )[0];
      expect(String(g.pointWhite)).toBe(expected);
      expect(g.noneBlackPlayer).toBe(true);
      expect(String(g.pointBlack)).toBe("-");
    });

    it("omits NOT_PLAYED games entirely", () => {
      const list = gamesOf(
        build({}, players, [
          { round: 1, whiteStartingRank: 1, blackStartingRank: 2, result: "WHITE_WIN" },
          { round: 2, whiteStartingRank: 1, blackStartingRank: 2, result: "NOT_PLAYED" },
        ]),
      );
      expect(list).toHaveLength(1);
    });

    it("includes the optional play date when provided", () => {
      const g = gamesOf(
        build({}, players, [
          {
            round: 1,
            whiteStartingRank: 1,
            blackStartingRank: 2,
            result: "DRAW",
            date: new Date("2026-03-15"),
          },
        ]),
      )[0];
      expect(g.date).toBe("2026-03-15");
    });

    it("keeps keyref integrity: every game reference resolves to a player", () => {
      const report = parser.parse(build()).DSB_DWZ_TournamentReport;
      const numbers = new Set(
        toArray(report.players.player).map(
          (p: { tournamentPlayerNumber: number }) => p.tournamentPlayerNumber,
        ),
      );
      for (const g of toArray(report.games.game)) {
        if (g.tournamentPlayerNumberWhite !== undefined) {
          expect(numbers.has(g.tournamentPlayerNumberWhite)).toBe(true);
        }
        if (g.tournamentPlayerNumberBlack !== undefined) {
          expect(numbers.has(g.tournamentPlayerNumberBlack)).toBe(true);
        }
      }
    });
  });

  describe("validation", () => {
    function issueCodes(fn: () => void): string[] {
      try {
        fn();
      } catch (e) {
        if (e instanceof DwzExportValidationError) {
          return e.issues.map((i) => i.code);
        }
        throw e;
      }
      throw new Error("expected DwzExportValidationError");
    }

    it("flags a missing location", () => {
      expect(issueCodes(() => build({ location: null }))).toContain(
        "MISSING_LOCATION",
      );
    });

    it.each([[null], [""], ["   "]])(
      "flags a missing time control (%j) instead of emitting an empty <timecontrol/>",
      (timeControl) => {
        expect(issueCodes(() => build({ timeControl }))).toContain(
          "MISSING_TIME_CONTROL",
        );
      },
    );

    it("flags a missing start date", () => {
      expect(issueCodes(() => build({ dateFrom: null }))).toContain(
        "MISSING_START_DATE",
      );
    });

    it("flags fewer than two players", () => {
      expect(
        issueCodes(() => build({}, [players[0]], [])),
      ).toContain("TOO_FEW_PLAYERS");
    });

    it("flags the absence of ratable games", () => {
      expect(issueCodes(() => build({}, players, []))).toContain("NO_GAMES");
    });

    it("flags missing birth years and lists the affected players", () => {
      try {
        build({}, [{ ...players[0], birthDate: null }, players[1]], games);
        throw new Error("expected throw");
      } catch (e) {
        expect(e).toBeInstanceOf(DwzExportValidationError);
        const issue = (e as DwzExportValidationError).issues.find(
          (i) => i.code === "MISSING_BIRTH_YEAR",
        );
        expect(issue?.players).toEqual(["Müller, Hans"]);
      }
    });

    it("flags INVALID_ROUNDS when the declared round count is out of range", () => {
      expect(issueCodes(() => build({ rounds: 0 }, players, [])))
        .toContain("INVALID_ROUNDS");
      expect(issueCodes(() => build({ rounds: 1000 }))).toContain(
        "INVALID_ROUNDS",
      );
    });

    it("flags INVALID_ROUNDS when the highest game round exceeds 999", () => {
      expect(
        issueCodes(() =>
          build({}, players, [
            ...games,
            { round: 1000, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" },
          ]),
        ),
      ).toContain("INVALID_ROUNDS");
    });

    it("flags INVALID_GAME_ROUND for a renderable game with round 0", () => {
      // RoundNumber_Type has minInclusive 1: a round-0 game must surface as a
      // validation issue, not as schema-invalid XML.
      expect(
        issueCodes(() =>
          build({}, players, [
            ...games,
            { round: 0, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" },
          ]),
        ),
      ).toContain("INVALID_GAME_ROUND");
    });

    it("flags INVALID_GAME_ROUND for a negative game round", () => {
      expect(
        issueCodes(() =>
          build({}, players, [
            ...games,
            { round: -2, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" },
          ]),
        ),
      ).toContain("INVALID_GAME_ROUND");
    });

    it("flags invalid starting ranks", () => {
      expect(
        issueCodes(() =>
          build({}, [{ ...players[0], startingRank: 0 }, players[1]]),
        ),
      ).toContain("INVALID_STARTING_RANK");
    });

    it("flags starting ranks above the schema maximum of 999999", () => {
      // TournamentPlayerNumber_Type: minInclusive 1, maxInclusive 999999.
      expect(
        issueCodes(() =>
          build({}, [{ ...players[0], startingRank: 1000000 }, players[1]], [
            { round: 1, whiteStartingRank: 1000000, blackStartingRank: 2, result: "DRAW" },
          ]),
        ),
      ).toContain("INVALID_STARTING_RANK");
    });

    it("flags duplicate starting ranks", () => {
      expect(
        issueCodes(() =>
          build({}, [players[0], { ...players[1], startingRank: 1 }]),
        ),
      ).toContain("DUPLICATE_STARTING_RANK");
    });
  });

  describe("tournamentUuidFromId", () => {
    it("is deterministic", () => {
      expect(tournamentUuidFromId("abc")).toBe(tournamentUuidFromId("abc"));
    });

    it("differs per id and is a valid v5 UUID", () => {
      expect(tournamentUuidFromId("abc")).not.toBe(tournamentUuidFromId("def"));
      expect(tournamentUuidFromId("abc")).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    });
  });

  describe("XML escaping", () => {
    it("escapes special characters in text content", () => {
      const xml = build({ name: 'A&B <Open> "2026"' });
      expect(xml).toContain("A&amp;B &lt;Open&gt;");
    });
  });

  describe("date handling is timezone-independent", () => {
    function withTz<T>(tz: string, fn: () => T): T {
      const prev = process.env.TZ;
      process.env.TZ = tz;
      try {
        return fn();
      } finally {
        // `process.env.TZ = undefined` would store the literal string
        // "undefined" (an unknown zone → effective UTC for the rest of the
        // worker, masking exactly the local-time bugs this suite guards).
        if (prev === undefined) delete process.env.TZ;
        else process.env.TZ = prev;
      }
    }

    it("emits UTC-midnight dates on a server west of UTC (no off-by-one)", () => {
      // Date-only fields are stored at UTC midnight. A server in a negative
      // UTC offset must not shift dobYear/dobDate/startDate back a day; a
      // Jan-1 birthday is the canary because the day-shift also flips the year.
      const jan1Players: DwzPlayer[] = [
        { ...players[0], birthDate: new Date("1990-01-01") },
        players[1],
      ];
      const xml = withTz("America/New_York", () =>
        buildDwzExport(
          {
            ...tournament,
            dateFrom: new Date("2026-01-01"),
            dateTo: new Date("2026-01-02"),
          },
          jan1Players,
          games,
          options,
        ),
      );
      const report = parser.parse(xml).DSB_DWZ_TournamentReport;
      const p0 = toArray(report.players.player)[0];
      expect(String(p0.dobYear)).toBe("1990");
      // Jan-1 (year-only) birth dates omit dobDate; local-time getters in a
      // negative offset would read Jan-1 UTC as Dec-31 and wrongly emit it.
      expect(p0.dobDate).toBeUndefined();
      expect(String(report.tournament.startDate)).toBe("2026-01-01");
      expect(String(report.tournament.endDate)).toBe("2026-01-02");
    });
  });

  describe("XSD validation (xmllint-wasm)", () => {
    it("validates an individual Swiss tournament against the schema", async () => {
      await expect(validateAgainstXsd(build())).resolves.toBeUndefined();
    });

    it.each(["ROUND_ROBIN", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM", "WAM"])(
      "validates a %s tournament against the schema",
      async (type) => {
        await expect(validateAgainstXsd(build({ type }))).resolves.toBeUndefined();
      },
    );

    it("validates a file covering byes and forfeits", async () => {
      const mixed: DwzGame[] = [
        { round: 1, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" },
        { round: 2, whiteStartingRank: 1, blackStartingRank: 2, result: "WHITE_WIN_FORFEIT" },
        { round: 3, whiteStartingRank: 3, blackStartingRank: null, result: "BYE" },
        { round: 3, whiteStartingRank: 1, blackStartingRank: 2, result: "DOUBLE_FORFEIT" },
        { round: 5, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW_FORFEIT" },
        { round: 4, whiteStartingRank: 3, blackStartingRank: null, result: "HALF_POINT_BYE" },
        { round: 4, whiteStartingRank: 1, blackStartingRank: null, result: "ZERO_POINT_BYE" },
      ];
      await expect(validateAgainstXsd(build({}, players, mixed))).resolves.toBeUndefined();
    });

    it("reports schema errors for a deliberately invalid document (round=0)", async () => {
      // Guards against the validator ever becoming vacuous again: a document
      // the XSD forbids (game round below 1) must produce real errors.
      const broken = build().replace("<round>1</round>", "<round>0</round>");
      await expect(validateAgainstXsd(broken)).rejects.toThrow(
        /round'.*minInclusive/,
      );
    });
  });
});
