import type { PlayerFormValues } from "@/lib/validations/player";
import { parseQuotedCsvLine, detectDelimiter, parseRatingCell } from "./csv-line";

export { detectDelimiter };

export const PLAYER_MAPPABLE_FIELDS = [
  "name",
  "title",
  "ratingNational",
  "ratingInternational",
  "fideId",
  "nationalId",
  "federation",
  "club",
  "sex",
  "birthDate",
  "kFactor",
  // School grade (Player.klassenstufe): the GRADE categories of a school
  // tournament read it (altbach-day FINDING-35).
  "klassenstufe",
  // Remarks (docs/plans/jonas-swt-overwrite-remarks-age-class.md).
  "publicRemark",
  "staffRemark",
  "skip",
] as const;

export type PlayerMappableField = (typeof PLAYER_MAPPABLE_FIELDS)[number];

// The target labels are translated in the import dialog (playerImport.fields.*).

/**
 * Headers (lower case, trimmed) → field, English and German. The arbiter
 * sees every guess in the import dialog and can change it.
 */
const HEADER_ALIASES: ReadonlyArray<[PlayerMappableField, readonly string[]]> = [
  ["name", [
    "name", "player", "player name", "full name", "last name", "lastname", "surname", "family name",
    "first name", "firstname", "given name", "forename",
    "spieler", "spielername", "teilnehmer", "nachname", "familienname", "vorname",
  ]],
  ["title", ["title", "titel", "fide title", "fide-titel"]],
  ["ratingNational", [
    "rating", "rtg", "rtg nat", "national rating", "dwz", "nat. rating", "nationale wertung", "wertungszahl",
  ]],
  ["ratingInternational", [
    "rtg int", "international rating", "fide rating", "elo", "fide elo", "fide-elo", "elo fide", "fide-rating",
  ]],
  ["fideId", ["fide id", "fideid", "fide_id", "fide", "fide-id", "fide nr", "fide-nr", "fide nr.", "fide-nr.", "fide-nummer"]],
  ["nationalId", ["id", "national id", "nationalid", "nat_id"]],
  ["federation", ["federation", "fed", "fed.", "country", "nation", "land", "föderation", "foederation"]],
  ["club", ["club", "team club", "verein", "club/verein", "klub"]],
  ["sex", ["sex", "gender", "geschlecht", "geschl.", "m/w"]],
  ["birthDate", [
    "birth", "birthdate", "birth date", "dob", "born", "date of birth", "birth year", "year of birth", "yob",
    "geburtsdatum", "geburtsjahr", "geb.", "geb", "geboren", "jahrgang",
  ]],
  ["kFactor", ["k", "kfactor", "k-factor", "k factor", "k-faktor", "k faktor"]],
  ["klassenstufe", ["grade", "grade level", "class", "klasse", "klassenstufe", "kl", "kl.", "jahrgangsstufe", "stufe"]],
  ["publicRemark", ["public remark", "öffentliche bemerkung", "bemerkung öffentlich"]],
  // A bare "remark" column goes to the staff remark: a guess must never
  // publish a note the arbiter did not mean for the public. Looser headers
  // ("Comment", "Notes") stay unmapped; the arbiter picks the field.
  ["staffRemark", [
    "remark", "remarks", "staff remark", "internal remark",
    "bemerkung", "bemerkungen", "anmerkung", "interne bemerkung",
  ]],
];

const FIELD_BY_HEADER = new Map<string, PlayerMappableField>(
  HEADER_ALIASES.flatMap(([field, headers]) => headers.map((h) => [h, field] as const)),
);

/** Headers of a first-name column: put after the last name ("Müller, Hans"). */
const FIRST_NAME_HEADERS = new Set(["first name", "firstname", "given name", "forename", "vorname"]);

export function guessPlayerField(header: string): PlayerMappableField {
  return FIELD_BY_HEADER.get(header.toLowerCase().trim()) ?? "skip";
}

/** Whether a header names a first-name column (see {@link parseCsvPlayers}). */
export function isFirstNameHeader(header: string): boolean {
  return FIRST_NAME_HEADERS.has(header.toLowerCase().trim());
}

export function previewCsv(content: string): {
  headers: string[];
  preview: string[][];
} {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) {
    throw new Error("File is empty");
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseQuotedCsvLine(lines[0], delimiter).map((h) => h.trim());

  const preview: string[][] = [];
  for (let i = 1; i < Math.min(lines.length, 4); i++) {
    preview.push(parseQuotedCsvLine(lines[i], delimiter).map((v) => v.trim()));
  }

  return { headers, preview };
}

export function parseCsvPlayers(
  content: string,
  mapping: Record<string, PlayerMappableField>
): PlayerFormValues[] {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) {
    throw new Error("File must have at least a header row and one data row");
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseQuotedCsvLine(lines[0], delimiter).map((h) => h.trim());

  const players: PlayerFormValues[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseQuotedCsvLine(lines[i], delimiter).map((v) => v.trim());
    if (values.length === 0 || (values.length === 1 && values[0] === "")) continue;

    const player: PlayerFormValues = {
      name: "",
      ratingNational: 0,
      ratingInternational: 0,
    };

    // Several columns mapped to the name (last name + first name) are
    // joined "Last, First": first-name columns last, the others in file order.
    const nameParts: { first: boolean; col: number; value: string }[] = [];

    for (const [fileColumn, field] of Object.entries(mapping)) {
      if (field === "skip") continue;
      const colIndex = headers.indexOf(fileColumn);
      if (colIndex === -1 || colIndex >= values.length) continue;

      const value = values[colIndex].trim();
      if (!value) continue;

      switch (field) {
        case "name":
          nameParts.push({ first: isFirstNameHeader(fileColumn), col: colIndex, value });
          break;
        case "title":
          player.title = value;
          break;
        case "ratingNational":
          player.ratingNational = parseRatingCell(value);
          break;
        case "ratingInternational":
          player.ratingInternational = parseRatingCell(value);
          break;
        case "fideId":
          player.fideId = value;
          break;
        case "nationalId":
          player.nationalId = value;
          break;
        case "federation":
          player.federation = value;
          break;
        case "club":
          player.club = value;
          break;
        case "sex":
          player.sex = value;
          break;
        case "birthDate":
          player.birthDate = value;
          break;
        case "kFactor":
          player.kFactor = parseInt(value, 10) || undefined;
          break;
        case "klassenstufe":
          player.klassenstufe = value;
          break;
        case "publicRemark":
          player.publicRemark = value;
          break;
        case "staffRemark":
          player.staffRemark = value;
          break;
      }
    }

    player.name = nameParts
      .sort((a, b) => Number(a.first) - Number(b.first) || a.col - b.col)
      .map((p) => p.value)
      .join(", ");

    // Skip rows without a name
    if (!player.name) continue;
    players.push(player);
  }

  return players;
}
