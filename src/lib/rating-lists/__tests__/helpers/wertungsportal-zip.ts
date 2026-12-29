import JSZip from "jszip";

/**
 * Build a ZIP archive in the DSB Wertungsportal export format
 * (GET /dwz/dwzliste/download/{fileName}) for tests.
 *
 * Header labels and file set match the portal's documented archive contents.
 * Content is encoded as windows-1252 like the real export — Buffer's "latin1"
 * encoding produces the correct bytes for every character used in tests
 * (cp1252 and latin1 agree outside the 0x80–0x9F range).
 */

export const PORTAL_SPIELER_HEADER =
  'ID,ZPS,Mitgliedsnummer,Status,"Name,Vorname",Geschlecht,Spielberechtigung,' +
  "Geburtsjahr,WocheLetztesRatingturnier,DWZ,Index,FIDE-Elozahl,FIDE-Titel," +
  "FIDE-ID,FIDE-Land,Vorname,Nachname";

export const PORTAL_VEREINE_HEADER =
  "ZPS-Nummer,Landesverband,UebergeordneterVerband,Vereinsname";

export const PORTAL_VERBAENDE_HEADER =
  "Verbandnummer,Landesverband,UebergeordneterVerband,Verbandname";

export interface PortalZipContents {
  /** Raw spieler.csv data lines (without the header). */
  spielerRows: string[];
  /** Raw vereine.csv data lines (without the header). */
  vereineRows?: string[];
}

export async function buildPortalZip({
  spielerRows,
  vereineRows = [],
}: PortalZipContents): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "spieler.csv",
    Buffer.from([PORTAL_SPIELER_HEADER, ...spielerRows, ""].join("\r\n"), "latin1"),
  );
  zip.file(
    "vereine.csv",
    Buffer.from([PORTAL_VEREINE_HEADER, ...vereineRows, ""].join("\r\n"), "latin1"),
  );
  zip.file(
    "verbaende.csv",
    Buffer.from(`${PORTAL_VERBAENDE_HEADER}\r\n`, "latin1"),
  );
  zip.file("README.txt", Buffer.from("DWZ-Liste (Testdaten)\r\n", "latin1"));
  return zip.generateAsync({ type: "nodebuffer" });
}

/** Three players across two clubs; max WocheLetztesRatingturnier = 202519. */
export const SAMPLE_PORTAL_ZIP: PortalZipContents = {
  spielerRows: [
    '10103923,C0327,014,,"Müller,Hans",M,A,1990,202519,2100,25,2150,FM,4600001,GER,Hans,Müller',
    '10103924,C0327,015,,"Schmidt,Petra",W,A,1985,202442,1850,12,0,,0,,Petra,Schmidt',
    '10110005,B0101,001,,"Novak,Jan",M,A,2001,202518,1600,5,,,0,,Jan,Novak',
  ],
  vereineRows: ["C0327,C,C3,SC Berlin", "B0101,B,B1,SK Hamburg"],
};
