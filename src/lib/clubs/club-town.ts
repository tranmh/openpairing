/**
 * Heuristic extraction of the likely German town name out of a chess-club
 * name, so it can be looked up in a gazetteer.
 *
 * German chess clubs are overwhelmingly named after their town, wrapped in org
 * abbreviations ("SC", "SK", "Schachfreunde", ...) and founding years ("1949",
 * "von 1836"). `extractTown` peels those wrappers off and returns the candidate
 * town string with its ORIGINAL casing and umlauts preserved (e.g.
 * "Göppingen") — a downstream gazetteer does the lowercasing / umlaut folding.
 *
 * This is a best-effort heuristic: multi-word sponsor names ("Schott Mainz",
 * "Werder Bremen") are kept verbatim, and an "-er" town adjective from a
 * trailing-abbreviation club ("Hamburger SK") is folded back to its town
 * ("Hamburg"). False strips are acceptable — an unmatched town simply stays
 * off the map.
 */

/** Org prefixes / abbreviations that wrap a town name. Matched case-insensitively
 *  as whole tokens, in both dotted ("S.C.") and undotted ("SC") forms, and from
 *  either the front of the name or trailing a town adjective ("Hamburger SK"). */
const ORG_TOKENS = [
  // dotted/undotted abbreviations
  "SC",
  "SK",
  "SV",
  "SF",
  "SG",
  "SsV",
  "TSV",
  "TV",
  "TuS",
  "TSG",
  "VfL",
  "VfB",
  "VfR",
  "FC",
  "PSV",
  "USV",
  "MTV",
  "ESV",
  "BSV",
  "DJK",
  "SVg",
  "Sf",
  "Sfr",
  // spelled-out forms
  "Schachclub",
  "Schachklub",
  "Schachverein",
  "Schachfreunde",
  "Schachgesellschaft",
  "Schachabteilung",
  "Schachvereinigung",
  "Schachgemeinschaft",
];

/** Lower-cased lookup set of org tokens with all dots removed, for whole-token
 *  comparison ("s.c." and "sc" both collapse to "sc"). */
const ORG_TOKEN_SET = new Set(ORG_TOKENS.map((t) => t.replace(/\./g, "").toLowerCase()));

/** True when `token` is an org abbreviation / spelled-out org word. */
function isOrgToken(token: string): boolean {
  return ORG_TOKEN_SET.has(token.replace(/\./g, "").toLowerCase());
}

/** Trailing "e.V." / "e. V." (legal-form suffix), case-insensitive. */
const EV_SUFFIX = /[\s,.-]*e\.?\s*v\.?\s*$/i;

/** A leading ordinal like "1." or "I." (the "first" club of a town). */
const LEADING_ORDINAL = /^(?:\d+|[ivxIVX]+)\.\s+/;

/** A trailing 4-digit founding year, optionally introduced by "von". */
const TRAILING_YEAR = /[\s,]*(?:von\s+)?\d{4}\s*$/i;

/** A trailing Roman-numeral team suffix (II/III/IV) or a single-digit team no. */
const TRAILING_TEAM = /\s+(?:II|III|IV|\d)\s*$/i;

/** Extracts the likely town name from a German chess-club name, preserving
 *  casing and umlauts, or null when nothing plausible remains. */
export function extractTown(clubName: string): string | null {
  let s = clubName.trim();
  if (s === "") return null;

  // 1. Strip the legal-form "e.V." suffix.
  s = s.replace(EV_SUFFIX, "").trim();

  // 2. Strip a trailing team suffix (II/III/IV or a single digit), then a
  //    trailing founding year ("1949" / "von 1923"). Loop so "... 1949 II"
  //    style stacks peel fully.
  let changed = true;
  while (changed) {
    changed = false;
    const afterTeam = s.replace(TRAILING_TEAM, "").trim();
    if (afterTeam !== s) {
      s = afterTeam;
      changed = true;
    }
    const afterYear = s.replace(TRAILING_YEAR, "").trim();
    if (afterYear !== s) {
      s = afterYear;
      changed = true;
    }
  }

  // 3. Strip a leading ordinal ("1." / "I.").
  s = s.replace(LEADING_ORDINAL, "").trim();
  if (s === "") return null;

  // 4. Drop org tokens from the front, and a single trailing org token (the
  //    "Hamburger SK" pattern). Front stripping is greedy so "1. FC" style
  //    leftovers and chained abbreviations all go.
  const tokens = s.split(/\s+/).filter((t) => t !== "");

  while (tokens.length > 0 && isOrgToken(tokens[0])) {
    tokens.shift();
  }
  if (tokens.length > 1 && isOrgToken(tokens[tokens.length - 1])) {
    tokens.pop();
  }

  if (tokens.length === 0) return null;

  // 5. -er town-adjective heuristic: a lone remaining token ending in "er"
  //    (longer than 4 chars) is almost certainly a town adjective from a
  //    trailing-abbreviation club ("Hamburger" -> "Hamburg",
  //    "Münchener" -> "München", "Berliner" -> "Berlin"). Best-effort; only
  //    applied to single-token remainders to avoid mangling phrases.
  if (tokens.length === 1) {
    const tok = tokens[0];
    if (tok.length > 4 && /er$/i.test(tok)) {
      tokens[0] = tok.slice(0, -2);
    }
  }

  const result = tokens.join(" ").trim();
  if (result === "") return null;

  // 6. A remainder that is itself only an org noise word is not a place.
  if (tokens.length === 1 && isOrgToken(tokens[0])) return null;

  return result;
}
