/**
 * Every exit code of the offline binary's launcher, with its cause and what
 * to do, in German and English (docs/plans/offline-single-binary.md,
 * Phase 5, findings 90 and F). ONE table: the launcher's `EXIT` constants,
 * its `--help` line and the help page's troubleshooting table are all
 * generated from it, so they cannot drift (tests in
 * `offline/__tests__/launcher-pure.test.ts` and
 * `src/app/help/__tests__/offline-guide.test.ts`).
 *
 * Pure data, no imports: the launcher bundle (esbuild) and the Next.js help
 * page both import it.
 *
 * Rule (finding 90): no start-up failure ends without saying why. A failure
 * the launcher can name has its own code here; `INTERNAL` (1) is left for a
 * bug, and even then the console and `launcher.log` carry the error.
 */

export interface ExitCodeText {
  /** Short meaning (the `--help` line). */
  short: string;
  /** The cause, one or two sentences (help page). */
  cause: string;
  /** What the user does (help page). */
  action: string;
}

export interface ExitCodeEntry {
  code: number;
  key: string;
  de: ExitCodeText;
  en: ExitCodeText;
}

export const LAUNCHER_EXIT_CODES = [
  {
    code: 0,
    key: "OK",
    en: { short: "stopped normally", cause: "OpenPairing was stopped: the window closed, Ctrl-C, or --stop.", action: "Nothing to do." },
    de: { short: "normal beendet", cause: "OpenPairing wurde beendet: Fenster geschlossen, Strg-C oder --stop.", action: "Nichts zu tun." },
  },
  {
    code: 1,
    key: "INTERNAL",
    en: {
      short: "unexpected error",
      cause: "An error the program does not know (a bug). The console and logs/launcher.log in the data directory show it.",
      action: "Start again. If it repeats, send logs/launcher.log and logs/server.log to the OpenPairing team.",
    },
    de: {
      short: "unerwarteter Fehler",
      cause: "Ein Fehler, den das Programm nicht kennt (ein Programmfehler). Konsole und logs/launcher.log im Datenordner zeigen ihn.",
      action: "Erneut starten. Wiederholt es sich: logs/launcher.log und logs/server.log an das OpenPairing-Team schicken.",
    },
  },
  {
    code: 2,
    key: "USAGE",
    en: { short: "wrong arguments", cause: "A command-line option is unknown or lacks its value.", action: "See --help." },
    de: { short: "falsche Argumente", cause: "Eine Kommandozeilen-Option ist unbekannt oder ohne Wert.", action: "Siehe --help." },
  },
  {
    code: 10,
    key: "HANDED_OVER",
    en: {
      short: "already running (browser opened on it)",
      cause: "OpenPairing already runs on this data directory; the browser was opened on it with a new sign-in link.",
      action: "Nothing to do: use the browser window.",
    },
    de: {
      short: "läuft bereits (Browser darauf geöffnet)",
      cause: "OpenPairing läuft bereits mit diesem Datenordner; der Browser wurde mit einem neuen Anmeldelink darauf geöffnet.",
      action: "Nichts zu tun: das Browserfenster benutzen.",
    },
  },
  {
    code: 11,
    key: "HOLDER_NOT_ANSWERING",
    en: {
      short: "another instance holds the data directory but does not answer",
      cause: "Another OpenPairing holds this data directory and has not answered for 15 minutes, or kept stopping while this start tried to take over.",
      action: "Close every OpenPairing window and start again. Only if none is running: delete openpairing.lock in the data directory.",
    },
    de: {
      short: "eine andere Instanz hält den Datenordner, antwortet aber nicht",
      cause: "Ein anderes OpenPairing hält diesen Datenordner und hat 15 Minuten lang nicht geantwortet oder hat sich wiederholt beendet, während dieser Start übernehmen wollte.",
      action: "Alle OpenPairing-Fenster schließen und erneut starten. Nur wenn keines läuft: openpairing.lock im Datenordner löschen.",
    },
  },
  {
    code: 12,
    key: "NOT_RUNNING",
    en: { short: "--stop: nothing running", cause: "--stop found no running OpenPairing on this data directory.", action: "Nothing to do." },
    de: { short: "--stop: läuft nicht", cause: "--stop hat kein laufendes OpenPairing mit diesem Datenordner gefunden.", action: "Nichts zu tun." },
  },
  {
    code: 13,
    key: "STOP_TIMED_OUT",
    en: {
      short: "--stop: did not stop in time",
      cause: "The running OpenPairing did not stop within 60 seconds of --stop.",
      action: "Wait a minute and run --stop again; if it still runs, close its window.",
    },
    de: {
      short: "--stop: nicht rechtzeitig beendet",
      cause: "Das laufende OpenPairing hat sich nicht innerhalb von 60 Sekunden nach --stop beendet.",
      action: "Eine Minute warten und --stop wiederholen; läuft es dann noch, sein Fenster schließen.",
    },
  },
  {
    code: 20,
    key: "ARCHIVE_CORRUPT",
    en: { short: "damaged download", cause: "The program file is damaged or incomplete.", action: "Download the file again from openpairing.org/download." },
    de: { short: "beschädigter Download", cause: "Die Programmdatei ist beschädigt oder unvollständig.", action: "Die Datei erneut von openpairing.org/download herunterladen." },
  },
  {
    code: 21,
    key: "SERVER_FAILED",
    en: {
      short: "server did not start",
      cause: "The server process ended or did not answer during the start; the console shows the last lines of logs/server.log.",
      action: "Start again. If it repeats, send logs/server.log to the OpenPairing team.",
    },
    de: {
      short: "Server nicht gestartet",
      cause: "Der Serverprozess hat sich beim Start beendet oder nicht geantwortet; die Konsole zeigt die letzten Zeilen von logs/server.log.",
      action: "Erneut starten. Wiederholt es sich: logs/server.log an das OpenPairing-Team schicken.",
    },
  },
  {
    code: 22,
    key: "DATA_TOO_NEW",
    en: {
      short: "data from a newer version",
      cause: "The data was written by a newer OpenPairing. This version cannot read it and has not changed it.",
      action: "Start the newer version, or download the current one.",
    },
    de: {
      short: "Daten einer neueren Version",
      cause: "Die Daten wurden von einem neueren OpenPairing geschrieben. Diese Version kann sie nicht lesen und hat sie nicht verändert.",
      action: "Die neuere Version starten oder die aktuelle herunterladen.",
    },
  },
  {
    code: 23,
    key: "MIGRATION_FAILED",
    en: {
      short: "failed database update",
      cause: "Updating the database to this version failed; nothing of that change was kept. A backup was made before it.",
      action: "Start again. If it repeats, restore the backup made before the update (Offline & Sync → Backups) or start the previous version.",
    },
    de: {
      short: "Datenbank-Aktualisierung fehlgeschlagen",
      cause: "Die Aktualisierung der Datenbank auf diese Version ist fehlgeschlagen; davon wurde nichts übernommen. Vorher wurde eine Sicherung angelegt.",
      action: "Erneut starten. Wiederholt es sich: die vor der Aktualisierung angelegte Sicherung wiederherstellen (Offline & Sync → Sicherungen) oder die vorige Version starten.",
    },
  },
  {
    code: 24,
    key: "NO_PORT",
    en: { short: "no free port", cause: "No free network port was found (or the one given with --port is in use).", action: "Close the program using the port, or start with --port <number>." },
    de: { short: "kein freier Port", cause: "Kein freier Netzwerk-Port gefunden (oder der mit --port angegebene ist belegt).", action: "Das Programm schließen, das den Port belegt, oder mit --port <Nummer> starten." },
  },
  {
    code: 25,
    key: "DATA_DIR_BUSY",
    en: {
      short: "a file in the data directory stayed locked",
      cause: "Another program (often a virus scanner, a backup or sync tool) kept a file of the data directory open for longer than 15 seconds.",
      action: "Start again. If it repeats, exclude the data directory from the scanner or the sync tool.",
    },
    de: {
      short: "eine Datei im Datenordner blieb gesperrt",
      cause: "Ein anderes Programm (oft ein Virenscanner, eine Sicherungs- oder Synchronisierungssoftware) hielt eine Datei des Datenordners länger als 15 Sekunden offen.",
      action: "Erneut starten. Wiederholt es sich: den Datenordner im Scanner bzw. in der Synchronisierung ausnehmen.",
    },
  },
  {
    code: 26,
    key: "DATA_DIR_NOT_WRITABLE",
    en: {
      short: "data directory not writable",
      cause: "The data directory cannot be written: read-only medium or folder, or no permission.",
      action: "Start with --data-dir <a writable folder>, or copy the program to a writable place.",
    },
    de: {
      short: "Datenordner nicht beschreibbar",
      cause: "In den Datenordner kann nicht geschrieben werden: schreibgeschütztes Medium oder Verzeichnis, oder keine Berechtigung.",
      action: "Mit --data-dir <ein beschreibbarer Ordner> starten, oder das Programm an einen beschreibbaren Ort kopieren.",
    },
  },
  {
    code: 27,
    key: "DISK_FULL",
    en: { short: "disk full", cause: "The disk holding the data directory is full.", action: "Free space on that disk (delete old backups or files), then start again." },
    de: { short: "Datenträger voll", cause: "Der Datenträger mit dem Datenordner ist voll.", action: "Platz schaffen (alte Sicherungen oder Dateien löschen), dann erneut starten." },
  },
  {
    code: 28,
    key: "MAINTENANCE_BUSY",
    en: {
      short: "another start is still unpacking or cleaning up",
      cause: "Another OpenPairing kept unpacking the program or removing an old version for more than 10 minutes.",
      action: "Wait until the other window shows \"Running at\", then start again.",
    },
    de: {
      short: "ein anderer Start entpackt oder räumt noch auf",
      cause: "Ein anderes OpenPairing hat länger als 10 Minuten das Programm entpackt oder eine alte Version entfernt.",
      action: "Warten, bis das andere Fenster „Läuft unter“ zeigt, dann erneut starten.",
    },
  },
  {
    code: 29,
    key: "ENDPOINT_FAILED",
    en: {
      short: "local check-in channel could not be opened",
      cause: "The program could not open its local channel (a named pipe on Windows, a socket file on Linux) that tells other starts it is running.",
      action: "Start again; on Linux check that the data directory (or $XDG_RUNTIME_DIR) allows socket files.",
    },
    de: {
      short: "lokaler Prüfkanal nicht zu öffnen",
      cause: "Das Programm konnte seinen lokalen Kanal (eine Named Pipe unter Windows, eine Socket-Datei unter Linux) nicht öffnen, über den andere Starts erkennen, dass es läuft.",
      action: "Erneut starten; unter Linux prüfen, ob der Datenordner (oder $XDG_RUNTIME_DIR) Socket-Dateien erlaubt.",
    },
  },
  {
    code: 30,
    key: "BACKUP_FAILED",
    en: {
      short: "no backup before the database update",
      cause: "This version would update the database, but the backup of the data before it could not be written (the console names the reason). Nothing was changed.",
      action: "Free disk space or fix the reason shown, then start again; or start the previous version.",
    },
    de: {
      short: "keine Sicherung vor der Datenbank-Aktualisierung",
      cause: "Diese Version würde die Datenbank aktualisieren, aber die Sicherung der Daten davor ließ sich nicht schreiben (die Konsole nennt den Grund). Es wurde nichts verändert.",
      action: "Speicherplatz freigeben bzw. den genannten Grund beheben, dann erneut starten; oder die vorige Version starten.",
    },
  },
] as const satisfies readonly ExitCodeEntry[];

type Entries = typeof LAUNCHER_EXIT_CODES;
export type LauncherExitKey = Entries[number]["key"];

/** `EXIT.OK`, `EXIT.INTERNAL`, … as numbers (the launcher's constants). */
export const LAUNCHER_EXIT = Object.fromEntries(LAUNCHER_EXIT_CODES.map((e) => [e.key, e.code])) as {
  readonly [K in LauncherExitKey]: Extract<Entries[number], { key: K }>["code"];
};

/** The `--help` entries: "0 stopped normally", "1 unexpected error", … */
export function exitCodeEntries(lang: "de" | "en"): string[] {
  return LAUNCHER_EXIT_CODES.map((e) => `${e.code} ${e[lang].short}`);
}
