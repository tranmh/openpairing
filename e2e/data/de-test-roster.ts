/**
 * Realistic 30-player roster for double-elimination tests.
 *
 * Mix:
 *   - 10 strong (FIDE 2400–2700, DWZ 2350–2650) — likely winners
 *   - 12 mid    (FIDE 1800–2300, DWZ 1750–2250)
 *   -  8 weaker (FIDE 1200–1700, DWZ 1150–1650)
 *
 * Includes titled players (GM/IM/FM), some without FIDE ID (only DWZ),
 * some with both. Order is descending by FIDE rating so the seeding
 * matches `BY_RATING` produced by the API.
 */
export interface DeRosterPlayer {
  name: string;
  ratingNational: number; // DWZ
  ratingInternational: number; // FIDE Elo
  fideId?: string;
  title?: "GM" | "IM" | "FM" | "WGM" | "WIM" | "WFM" | "CM" | "WCM";
  federation?: string;
  club?: string;
  birthDate?: string;
  sex?: "MALE" | "FEMALE";
}

/**
 * Returns a fresh array of 30 plain player records ready for
 * `addPlayersBulk`. Federation, club, etc. vary so realistic tournament
 * UIs render correctly across the matrix.
 */
export function deTestRoster(): DeRosterPlayer[] {
  return [
    // ─── 10 strong (FIDE 2400–2700) ───
    { name: "Carlsen Anders", ratingNational: 2650, ratingInternational: 2700, fideId: "1100100", title: "GM", federation: "NOR", club: "Stavanger SK", sex: "MALE" },
    { name: "Caruana Felix",   ratingNational: 2620, ratingInternational: 2680, fideId: "1100200", title: "GM", federation: "USA", club: "St. Louis CC", sex: "MALE" },
    { name: "Nepomniachtchi Igor", ratingNational: 2600, ratingInternational: 2660, fideId: "1100300", title: "GM", federation: "RUS", sex: "MALE" },
    { name: "Ding Liren",      ratingNational: 2580, ratingInternational: 2640, fideId: "1100400", title: "GM", federation: "CHN", sex: "MALE" },
    { name: "Firouzja Aryan",  ratingNational: 2560, ratingInternational: 2620, fideId: "1100500", title: "GM", federation: "FRA", sex: "MALE" },
    { name: "Aronian Levon",   ratingNational: 2540, ratingInternational: 2600, fideId: "1100600", title: "GM", federation: "USA", sex: "MALE" },
    { name: "Giri Anish",      ratingNational: 2520, ratingInternational: 2570, fideId: "1100700", title: "GM", federation: "NED", sex: "MALE" },
    { name: "So Wesley",       ratingNational: 2500, ratingInternational: 2550, fideId: "1100800", title: "GM", federation: "USA", sex: "MALE" },
    { name: "Mamedyarov Shakhriyar", ratingNational: 2470, ratingInternational: 2510, fideId: "1100900", title: "GM", federation: "AZE", sex: "MALE" },
    { name: "Polgar Judit",    ratingNational: 2450, ratingInternational: 2480, fideId: "1101000", title: "GM", federation: "HUN", sex: "FEMALE" },

    // ─── 12 mid (FIDE 1800–2300) ───
    { name: "Müller Andreas",   ratingNational: 2250, ratingInternational: 2280, fideId: "12345001", title: "IM", federation: "GER", club: "SC Hamburg", sex: "MALE" },
    { name: "Schmidt Christian", ratingNational: 2200, ratingInternational: 2230, fideId: "12345002", title: "IM", federation: "GER", club: "SK München", sex: "MALE" },
    { name: "Wagner Petra",     ratingNational: 2150, ratingInternational: 2180, fideId: "12345003", title: "WIM", federation: "GER", club: "SC Berlin", sex: "FEMALE" },
    { name: "Becker Markus",    ratingNational: 2100, ratingInternational: 2130, fideId: "12345004", title: "FM", federation: "GER", club: "SK Köln", sex: "MALE" },
    { name: "Hoffmann Sabine",  ratingNational: 2050, ratingInternational: 2080, fideId: "12345005", title: "WFM", federation: "GER", club: "SC Frankfurt", sex: "FEMALE" },
    { name: "Schneider Klaus",  ratingNational: 2000, ratingInternational: 2030, fideId: "12345006", federation: "GER", club: "SK Stuttgart", sex: "MALE" },
    { name: "Klein Jürgen",     ratingNational: 1950, ratingInternational: 1980, federation: "GER", club: "SK Leipzig", sex: "MALE" },
    { name: "Hartmann Lisa",    ratingNational: 1900, ratingInternational: 1920, federation: "GER", club: "SK Dresden", sex: "FEMALE" },
    { name: "Vogel Stefan",     ratingNational: 1880, ratingInternational: 1900, federation: "GER", club: "SC Hannover", sex: "MALE" },
    { name: "Werner Anna",      ratingNational: 1850, ratingInternational: 1870, federation: "GER", club: "SK Bremen", sex: "FEMALE" },
    { name: "Köhler Daniel",    ratingNational: 1830, ratingInternational: 1850, fideId: "12345007", federation: "GER", club: "SC Nürnberg", sex: "MALE" },
    { name: "Lang Michael",     ratingNational: 1810, ratingInternational: 1820, federation: "GER", club: "SK Karlsruhe", sex: "MALE" },

    // ─── 8 weaker (FIDE 1200–1700) ───
    { name: "Schulz Benjamin",  ratingNational: 1700, ratingInternational: 1720, federation: "GER", club: "SC Magdeburg", sex: "MALE" },
    { name: "Bauer Karin",      ratingNational: 1650, ratingInternational: 1670, federation: "GER", club: "SK Erfurt", sex: "FEMALE" },
    { name: "Roth Florian",     ratingNational: 1600, ratingInternational: 1620, federation: "GER", club: "SC Mainz", sex: "MALE" },
    { name: "Möller Tobias",    ratingNational: 1550, ratingInternational: 1570, federation: "GER", club: "SK Saarbrücken", sex: "MALE" },
    { name: "Lehmann Eva",      ratingNational: 1450, ratingInternational: 1470, federation: "GER", club: "SC Rostock", sex: "FEMALE" },
    { name: "Walter Maximilian", ratingNational: 1400, ratingInternational: 1420, federation: "GER", club: "SK Kiel", sex: "MALE" },
    { name: "Krüger Sophie",    ratingNational: 1300, ratingInternational: 1320, federation: "GER", club: "SK Augsburg", sex: "FEMALE" },
    { name: "Otto Lukas",       ratingNational: 1200, ratingInternational: 1220, federation: "GER", club: "SC Bochum", sex: "MALE" },
  ];
}
