/**
 * What the launcher says, in German and English, and its exit codes
 * (docs/plans/offline-single-binary.md, Phase 2, finding 29). The app itself
 * is translated by next-intl; the launcher's console is the only text before
 * it, so it follows the operating system's language too: German when the
 * locale is German, English otherwise — `--lang de|en` overrides.
 *
 * Where the language comes from (`detectLang`):
 * - `--lang`;
 * - else the POSIX locale variables, in their precedence order `LC_ALL`,
 *   `LC_MESSAGES`, `LANG` (the first one set decides; `C` / `POSIX` are
 *   English);
 * - else the locale ICU resolves for this process
 *   (`Intl.DateTimeFormat().resolvedOptions().locale`): on Windows that is the
 *   user's regional format (`GetUserDefaultLocaleName`), read without starting
 *   anything (no PowerShell: that costs seconds). The official Node runtime
 *   in the binary carries the full ICU data.
 *
 * Both catalogues have the same keys (the type of `de` is the type of `en`;
 * a parity test checks it at run time as well).
 */
import type { StartError } from "../../src/lib/offline/handoff";
import { exitCodeEntries, LAUNCHER_EXIT } from "../../src/lib/offline/launcher-exit-codes";

/** Exit codes of the binary — one table with their texts (`--help`, the help page): `src/lib/offline/launcher-exit-codes.ts`. */
export const EXIT = LAUNCHER_EXIT;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** "Exit codes: 0 … · 1 … · …" wrapped to `width` columns between entries (an entry never split: greppable). */
export function wrapEntries(head: string, entries: string[], width = 78): string {
  const lines: string[] = [];
  let line = head;
  entries.forEach((entry, i) => {
    const piece = i < entries.length - 1 ? `${entry} ·` : entry;
    if (line.length + 1 + piece.length > width && line !== head) {
      lines.push(line);
      line = piece;
    } else line = `${line} ${piece}`;
  });
  lines.push(line);
  return lines.join("\n");
}

export type Lang = "de" | "en";
export const LANGS: readonly Lang[] = ["de", "en"];

/** The language of a locale name such as `de_DE.UTF-8`, `de-AT`, `en-US`, `C`. */
export function langOfLocale(locale: string | undefined): Lang | null {
  const value = locale?.trim();
  if (!value) return null;
  return /^de([_.@-]|$)/i.test(value) ? "de" : "en";
}

export interface LangInputs {
  /** `--lang`, when given. */
  explicit?: Lang;
  env: Readonly<Record<string, string | undefined>>;
  /** `Intl.DateTimeFormat().resolvedOptions().locale` (passed in: tests). */
  intlLocale?: string;
}

/** The console language: `--lang`, else `LC_ALL` / `LC_MESSAGES` / `LANG`, else ICU's locale, else English. */
export function detectLang({ explicit, env, intlLocale }: LangInputs): Lang {
  if (explicit) return explicit;
  for (const name of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
    const lang = langOfLocale(env[name]);
    if (lang) return lang;
  }
  return langOfLocale(intlLocale) ?? "en";
}

/** ICU's locale of this process, or undefined. */
export function intlLocale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

/** Why the command line is wrong (`args.ts`), as data: rendered in the console language. */
export type UsageError =
  | { key: "portNeedsNumber" }
  | { key: "portNotNumber"; raw: string }
  | { key: "portOutOfRange"; port: number }
  | { key: "dataDirNeedsDir" }
  | { key: "langNeedsValue"; raw?: string }
  | { key: "unknownArgument"; arg: string };

const en = {
  help: (version: string, licencesDir: string) => `OpenPairing ${version} (offline) — chess tournament management on this computer.

Usage: openpairing [options]

  --data-dir <dir>  keep the data (database, images, backups, logs) in <dir>
                    (default: <home>/data)
  --port <n>        listen on port <n> (default: 3000, else the next free one)
  --no-browser      do not open the browser; print the sign-in link instead
  --no-hello        no daily contact with openpairing.org (counting this
                    installation, checking for updates); also
                    OPENPAIRING_HELLO=off
  --lan             let other devices on this network (players' phones,
                    kiosk screens, a second arbiter) reach OpenPairing, for
                    this start (default: the switch on Offline & Sync)
  --no-lan          this computer only, for this start
  --lang de|en      language of this window (default: the system's)
  --stop            stop the instance running on the data directory
  --version         print the version and exit
  --help            this text

<home>: $OPENPAIRING_HOME, else %LOCALAPPDATA%\\OpenPairing (Windows) or
\${XDG_DATA_HOME:-~/.local/share}/openpairing (Linux). Logs: <data dir>/logs.
The server listens on 127.0.0.1 only, unless "Allow other devices on this
network" is on (Offline & Sync, or --lan): then on every network of this
computer, plain http, on a fixed port (3000, else the next free one, kept for
later starts). Starting it again while it runs opens the browser on it,
signed in.

${wrapEntries("Exit codes:", exitCodeEntries("en"))}

Licence: GNU AGPL v3 — source: https://github.com/tranmh/openpairing
Third-party licences (Node.js, bbpPairings, JaVaFo — rrweb.org/javafo, Java
runtime, npm packages): ${licencesDir}
`,
  usage: (e: UsageError): string => {
    switch (e.key) {
      case "portNeedsNumber":
        return "--port needs a number";
      case "portNotNumber":
        return `--port: "${e.raw}" is not a number`;
      case "portOutOfRange":
        return `--port: ${e.port} is outside 1024–65535`;
      case "dataDirNeedsDir":
        return "--data-dir needs a directory";
      case "langNeedsValue":
        return e.raw === undefined ? "--lang needs de or en" : `--lang: "${e.raw}" is neither de nor en`;
      case "unknownArgument":
        return `unknown argument "${e.arg}" (see --help)`;
    }
  },
  banner: (version: string) => `OpenPairing ${version} (offline)`,
  pressEnterToClose: "Press Enter to close this window.",
  alreadyRunning: "OpenPairing is already running on this data directory; not starting a second server.",
  answersAt: (url: string) => `It answers at ${url}`,
  openedSignedIn: "Opened it in the browser with a new one-time sign-in link.",
  newSignInLink: (link: string) => `New one-time sign-in link (valid 15 minutes): ${link}`,
  noNewLink: (adminYml: string) => `No new sign-in link could be made: sign in with the password in ${adminYml}.`,
  noBrowserForAddress: "No browser could be opened: open the address above.",
  stoppedMeanwhile: "The other instance has stopped meanwhile; start OpenPairing again.",
  holderNotAnswering: (pid: string, dataDir: string, lockFile: string) =>
    `Another OpenPairing (process ${pid}) holds ${dataDir} but does not answer.\n` +
    `If no OpenPairing is running, delete ${lockFile} and start again.`,
  notRunning: (dataDir: string) => `No OpenPairing is running on ${dataDir}.`,
  stopped: "Stopped.",
  didNotStopInTime: "The running instance did not stop within 60 s.",
  endpointFailed: (message: string) => `OpenPairing could not open its local check-in channel (${message}).`,
  maintenanceBusy: "Another OpenPairing is still busy removing an old version of the program; start again in a minute.",
  archiveDamaged: (message: string) => `The program file is damaged: ${message}`,
  firstStart: "First start of this version: the program unpacks itself once (later starts skip this, they are much faster).",
  unpackProgress: (percent: number, done: number, total: number) => `Unpacking ... ${percent} % (${done} of ${total} files)`,
  unpacked: (files: number, seconds: string) => `Unpacked the program once (${files} files, ${seconds} s).`,
  backingUp: "Backing up the data before the start …",
  backedUp: (size: string, seconds: string) => `Data backed up (${size}, ${seconds} s).`,
  restoring: (when: string) => `Restoring the backup of ${when} (requested on the Offline & Sync page) …`,
  restored: (when: string) => `Restored the backup of ${when}. The data before it is kept as a backup of its own (Offline & Sync → Backups).`,
  restoreRefused: (when: string, reason: string) => `The backup of ${when} was NOT restored: it is damaged (${reason}). The current data stays.`,
  restoreFailed: (reason: string) => `The restore could not be carried out: ${reason}. The current data stays.`,
  backupFailed: (reason: string) => `Warning: the data could not be backed up (${reason}). OpenPairing starts; the changes since the last backup are in no backup yet.`,
  backupFailedFatal: (reason: string) =>
    `This version would update the database, but the backup before it could not be written: ${reason}\nNothing was changed. Free disk space or fix the reason, then start again — or start the previous version.`,
  portInUse: (port: number) => `Port ${port} is in use.`,
  noFreePort: (from: number) => `No free port from ${from} on.`,
  serverNoAnswer: "no answer",
  serverExitCode: (code: number | null) => `exit code ${code}`,
  serverDidNotStart: (reason: string, logFile: string, tail: string) => `The server did not start (${reason}). Last lines of ${logFile}:\n${tail}`,
  runningAt: (url: string) => `Running at ${url}`,
  lanHeading: "Other devices on this network (players' phones, kiosk screens, a second arbiter) open OpenPairing at:",
  lanAddress: (url: string, adapter: string, virtual: boolean) => `  ${url}   (${adapter}${virtual ? ", virtual adapter — probably not the venue network" : ""})`,
  lanNoAddress: "This computer has no network address yet (Wi-Fi off, or no network): connect it to the venue network; the address then appears on the Offline & Sync page.",
  lanQr: "Scan with a phone on the same network:",
  lanPlainHttp: "Plain http on the network: anyone on this Wi-Fi can read what travels over it. Sign-in of arbiters from other devices stays off unless you switch it on (Offline & Sync).",
  lanPortFallback: (wanted: number, used: number) =>
    `Port ${wanted} is in use: other devices reach OpenPairing on port ${used} now (kept for later starts). Access slips printed for port ${wanted} no longer open — print them again.`,
  lanWindowsFirewall: (exe: string) =>
    `Windows now asks "Do you want to allow public and private networks to access this app?" for the app "OpenPairing". Click "Allow" (Windows may ask for an administrator's password).
` +
    `Until it is answered — or after "Cancel" — Windows blocks other devices. To allow them later, run in a Command Prompt opened with "Run as administrator" (the first line removes every firewall rule of this program — Windows' block rules too —, the second allows it):
` +
    `  netsh advfirewall firewall delete rule name=all program="${exe}"
` +
    `  netsh advfirewall firewall add rule name="OpenPairing" dir=in action=allow program="${exe}" enable=yes profile=private,public`,
  dataLine: (dir: string) => `Data:  ${dir}`,
  logsLine: (dir: string) => `Logs:  ${dir}`,
  closeToStop: "Close this window (or press Ctrl-C) to stop OpenPairing.",
  enterForLink: "Press Enter for a new one-time sign-in link (e.g. after closing the browser tab).",
  noLinkMade: (adminYml: string) => `No sign-in link was made: sign in with the password in ${adminYml}.`,
  signIn: (link: string) => `Sign in (one-time link, valid 15 minutes): ${link}`,
  noBrowserForLink: (link: string) => `No browser could be opened. Open this one-time sign-in link (valid 15 minutes):\n${link}`,
  openedLink: "Opened the browser with a one-time sign-in link.",
  stopping: "Stopping ...",
  stoppedUnexpectedly: (code: number | null, logFile: string, tail: string) =>
    `The server stopped unexpectedly (exit code ${code}). Last lines of ${logFile}:\n${tail}`,
  unexpectedError: (detail: string, logFile: string) => `Unexpected error (also written to ${logFile}): ${detail}`,
  takingOver: "The other instance has stopped meanwhile: starting OpenPairing here instead.",
  dataDirBusy: (file: string, code: string) =>
    `A file of the data directory stayed locked by another program for 15 seconds (${code}): ${file}\n` +
    `Often a virus scanner, a backup or a sync tool. Start again; if it repeats, exclude the data directory from that program.`,
  dataDirNotWritable: (file: string, code: string) =>
    `OpenPairing cannot write ${file} (${code}): the folder or the medium is read-only, or you lack the permission.\n` +
    `Start with --data-dir <a writable folder>, or copy the program to a writable place.`,
  diskFull: (file: string, code: string) => `The disk is full (${code}) while writing ${file}. Free space on that disk, then start again.`,
  // start errors (the start-up's start-error.json)
  dataTooNew: (dataDir: string, version: string, list: string) =>
    `The data in ${dataDir} was written by a newer version of OpenPairing than this one (${version}).\n` +
    `This version cannot read it and has not changed it. Start the newer version again, or download\n` +
    `the current version. Database changes this version does not know:${list}`,
  failedMigrationInDatabase: (dataDir: string, list: string) =>
    `The database in ${dataDir} holds a database change that failed half-way earlier.\nIt was not changed by this start. Changes concerned:${list}`,
  migrationFailed: (dataDir: string, version: string, list: string, message: string) =>
    `Updating the database in ${dataDir} to version ${version} failed; nothing of that change was kept.${list}\n${message}`,
  startFailed: (dataDir: string, message: string) => `The server could not open the database in ${dataDir}:\n${message}`,
};

export type Messages = typeof en;

const de: Messages = {
  help: (version, licencesDir) => `OpenPairing ${version} (offline) — Schach-Turnierverwaltung auf diesem Computer.

Aufruf: openpairing [Optionen]

  --data-dir <Ordner>  die Daten (Datenbank, Bilder, Sicherungen, Protokolle)
                       in <Ordner> ablegen (Standard: <home>/data)
  --port <n>           auf Port <n> lauschen (Standard: 3000, sonst der
                       nächste freie)
  --no-browser         den Browser nicht öffnen; stattdessen den
                       Anmeldelink ausgeben
  --no-hello           kein täglicher Kontakt mit openpairing.org (diese
                       Installation zählen, nach Updates sehen); auch
                       OPENPAIRING_HELLO=off
  --lan                andere Geräte in diesem Netzwerk (Handys der
                       Spieler, Kiosk-Bildschirme, ein zweiter Schiedsrichter)
                       erreichen OpenPairing, für diesen Start (Standard: der
                       Schalter unter Offline & Sync)
  --no-lan             nur dieser Computer, für diesen Start
  --lang de|en         Sprache dieses Fensters (Standard: die des Systems)
  --stop               die laufende Instanz dieses Datenordners beenden
  --version            die Version ausgeben und beenden
  --help               dieser Text

<home>: $OPENPAIRING_HOME, sonst %LOCALAPPDATA%\\OpenPairing (Windows) bzw.
\${XDG_DATA_HOME:-~/.local/share}/openpairing (Linux). Protokolle: <Datenordner>/logs.
Der Server lauscht nur auf 127.0.0.1, außer „Andere Geräte in diesem
Netzwerk zulassen“ ist an (Offline & Sync oder --lan): dann in jedem Netzwerk
dieses Computers, unverschlüsseltes http, auf einem festen Port (3000, sonst
der nächste freie, für spätere Starts gemerkt). Ein erneuter Start, während er
läuft, öffnet ihn im Browser, angemeldet.

${wrapEntries("Exit-Codes:", exitCodeEntries("de"))}

Lizenz: GNU AGPL v3 — Quellcode: https://github.com/tranmh/openpairing
Lizenzen von Drittsoftware (Node.js, bbpPairings, JaVaFo — rrweb.org/javafo,
Java-Laufzeit, npm-Pakete): ${licencesDir}
`,
  usage: (e) => {
    switch (e.key) {
      case "portNeedsNumber":
        return "--port braucht eine Zahl";
      case "portNotNumber":
        return `--port: „${e.raw}“ ist keine Zahl`;
      case "portOutOfRange":
        return `--port: ${e.port} liegt außerhalb von 1024–65535`;
      case "dataDirNeedsDir":
        return "--data-dir braucht einen Ordner";
      case "langNeedsValue":
        return e.raw === undefined ? "--lang braucht de oder en" : `--lang: „${e.raw}“ ist weder de noch en`;
      case "unknownArgument":
        return `unbekanntes Argument „${e.arg}“ (siehe --help)`;
    }
  },
  banner: (version) => `OpenPairing ${version} (offline)`,
  pressEnterToClose: "Enter drücken, um dieses Fenster zu schließen.",
  alreadyRunning: "OpenPairing läuft bereits auf diesem Datenordner; es wird kein zweiter Server gestartet.",
  answersAt: (url) => `Es antwortet unter ${url}`,
  openedSignedIn: "Im Browser geöffnet, mit einem neuen einmaligen Anmeldelink.",
  newSignInLink: (link) => `Neuer einmaliger Anmeldelink (15 Minuten gültig): ${link}`,
  noNewLink: (adminYml) => `Es konnte kein neuer Anmeldelink erstellt werden: mit dem Passwort aus ${adminYml} anmelden.`,
  noBrowserForAddress: "Es konnte kein Browser geöffnet werden: die Adresse oben öffnen.",
  stoppedMeanwhile: "Die andere Instanz wurde inzwischen beendet; OpenPairing bitte erneut starten.",
  holderNotAnswering: (pid, dataDir, lockFile) =>
    `Ein anderes OpenPairing (Prozess ${pid}) hält ${dataDir}, antwortet aber nicht.\n` +
    `Wenn kein OpenPairing läuft: ${lockFile} löschen und erneut starten.`,
  notRunning: (dataDir) => `Auf ${dataDir} läuft kein OpenPairing.`,
  stopped: "Beendet.",
  didNotStopInTime: "Die laufende Instanz hat sich nicht innerhalb von 60 s beendet.",
  endpointFailed: (message) => `OpenPairing konnte seinen lokalen Prüfkanal nicht öffnen (${message}).`,
  maintenanceBusy: "Ein anderes OpenPairing entfernt gerade noch eine alte Programmversion; bitte in einer Minute erneut starten.",
  archiveDamaged: (message) => `Die Programmdatei ist beschädigt: ${message}`,
  firstStart: "Erster Start dieser Version: das Programm entpackt sich einmalig (spätere Starts überspringen das und sind viel schneller).",
  unpackProgress: (percent, done, total) => `Entpacken ... ${percent} % (${done} von ${total} Dateien)`,
  unpacked: (files, seconds) => `Programm einmalig entpackt (${files} Dateien, ${seconds} s).`,
  backingUp: "Die Daten werden vor dem Start gesichert …",
  backedUp: (size, seconds) => `Daten gesichert (${size}, ${seconds} s).`,
  restoring: (when) => `Die Sicherung vom ${when} wird wiederhergestellt (angefordert auf der Seite Offline & Sync) …`,
  restored: (when) => `Die Sicherung vom ${when} ist wiederhergestellt. Die Daten davor sind als eigene Sicherung erhalten (Offline & Sync → Sicherungen).`,
  restoreRefused: (when, reason) => `Die Sicherung vom ${when} wurde NICHT wiederhergestellt: sie ist beschädigt (${reason}). Die aktuellen Daten bleiben.`,
  restoreFailed: (reason) => `Die Wiederherstellung war nicht möglich: ${reason}. Die aktuellen Daten bleiben.`,
  backupFailed: (reason) => `Warnung: die Daten ließen sich nicht sichern (${reason}). OpenPairing startet; die Änderungen seit der letzten Sicherung sind noch in keiner Sicherung.`,
  backupFailedFatal: (reason) =>
    `Diese Version würde die Datenbank aktualisieren, aber die Sicherung davor ließ sich nicht schreiben: ${reason}\nEs wurde nichts verändert. Speicherplatz freigeben bzw. den Grund beheben, dann erneut starten — oder die vorige Version starten.`,
  portInUse: (port) => `Port ${port} ist belegt.`,
  noFreePort: (from) => `Kein freier Port ab ${from}.`,
  serverNoAnswer: "keine Antwort",
  serverExitCode: (code) => `Exit-Code ${code}`,
  serverDidNotStart: (reason, logFile, tail) => `Der Server ist nicht gestartet (${reason}). Letzte Zeilen von ${logFile}:\n${tail}`,
  runningAt: (url) => `Läuft unter ${url}`,
  lanHeading: "Andere Geräte in diesem Netzwerk (Handys der Spieler, Kiosk-Bildschirme, ein zweiter Schiedsrichter) öffnen OpenPairing unter:",
  lanAddress: (url, adapter, virtual) => `  ${url}   (${adapter}${virtual ? ", virtueller Adapter — vermutlich nicht das Netzwerk vor Ort" : ""})`,
  lanNoAddress: "Dieser Computer hat noch keine Netzwerkadresse (WLAN aus oder kein Netzwerk): mit dem Netzwerk vor Ort verbinden; die Adresse steht dann unter Offline & Sync.",
  lanQr: "Mit einem Handy im selben Netzwerk scannen:",
  lanPlainHttp: "Unverschlüsseltes http im Netzwerk: wer in diesem WLAN ist, kann mitlesen, was darüber läuft. Die Anmeldung von Schiedsrichtern von anderen Geräten bleibt aus, bis Sie sie einschalten (Offline & Sync).",
  lanPortFallback: (wanted, used) =>
    `Port ${wanted} ist belegt: andere Geräte erreichen OpenPairing jetzt über Port ${used} (für spätere Starts gemerkt). Für Port ${wanted} gedruckte Zugangszettel öffnen nicht mehr — bitte neu drucken.`,
  lanWindowsFirewall: (exe) =>
    `Windows fragt jetzt „Möchten Sie öffentlichen und privaten Netzwerken den Zugriff auf diese App erlauben?“ für die App „OpenPairing“. „Zulassen“ klicken (Windows fragt eventuell nach einem Administrator-Kennwort).
` +
    `Solange die Frage offen ist — oder nach „Abbrechen“ — sperrt Windows andere Geräte aus. Später erlauben: in einer Eingabeaufforderung, geöffnet mit „Als Administrator ausführen“ (die erste Zeile entfernt alle Firewall-Regeln dieses Programms — auch die Sperrregeln von Windows —, die zweite erlaubt es):
` +
    `  netsh advfirewall firewall delete rule name=all program="${exe}"
` +
    `  netsh advfirewall firewall add rule name="OpenPairing" dir=in action=allow program="${exe}" enable=yes profile=private,public`,
  dataLine: (dir) => `Daten:       ${dir}`,
  logsLine: (dir) => `Protokolle:  ${dir}`,
  closeToStop: "Dieses Fenster schließen (oder Strg+C drücken), um OpenPairing zu beenden.",
  enterForLink: "Enter drücken für einen neuen einmaligen Anmeldelink (z. B. nach dem Schließen des Browser-Tabs).",
  noLinkMade: (adminYml) => `Es wurde kein Anmeldelink erstellt: mit dem Passwort aus ${adminYml} anmelden.`,
  signIn: (link) => `Anmelden (einmaliger Link, 15 Minuten gültig): ${link}`,
  noBrowserForLink: (link) => `Es konnte kein Browser geöffnet werden. Diesen einmaligen Anmeldelink öffnen (15 Minuten gültig):\n${link}`,
  openedLink: "Browser mit einem einmaligen Anmeldelink geöffnet.",
  stopping: "Wird beendet ...",
  stoppedUnexpectedly: (code, logFile, tail) => `Der Server wurde unerwartet beendet (Exit-Code ${code}). Letzte Zeilen von ${logFile}:\n${tail}`,
  unexpectedError: (detail, logFile) => `Unerwarteter Fehler (auch in ${logFile} protokolliert): ${detail}`,
  takingOver: "Die andere Instanz hat sich inzwischen beendet: OpenPairing startet stattdessen hier.",
  dataDirBusy: (file, code) =>
    `Eine Datei des Datenordners blieb 15 Sekunden lang durch ein anderes Programm gesperrt (${code}): ${file}\n` +
    `Oft ein Virenscanner, eine Sicherungs- oder Synchronisierungssoftware. Erneut starten; wiederholt es sich, den Datenordner dort ausnehmen.`,
  dataDirNotWritable: (file, code) =>
    `OpenPairing kann ${file} nicht schreiben (${code}): Ordner oder Datenträger sind schreibgeschützt, oder die Berechtigung fehlt.\n` +
    `Mit --data-dir <ein beschreibbarer Ordner> starten oder das Programm an einen beschreibbaren Ort kopieren.`,
  diskFull: (file, code) => `Der Datenträger ist voll (${code}) beim Schreiben von ${file}. Platz schaffen, dann erneut starten.`,
  dataTooNew: (dataDir, version, list) =>
    `Die Daten in ${dataDir} stammen von einer neueren OpenPairing-Version als dieser (${version}).\n` +
    `Diese Version kann sie nicht lesen und hat sie nicht verändert. Die neuere Version wieder starten\n` +
    `oder die aktuelle Version herunterladen. Datenbankänderungen, die diese Version nicht kennt:${list}`,
  failedMigrationInDatabase: (dataDir, list) =>
    `Die Datenbank in ${dataDir} enthält eine Datenbankänderung, die früher mittendrin fehlgeschlagen ist.\nSie wurde bei diesem Start nicht verändert. Betroffene Änderungen:${list}`,
  migrationFailed: (dataDir, version, list, message) =>
    `Die Aktualisierung der Datenbank in ${dataDir} auf Version ${version} ist fehlgeschlagen; von dieser Änderung wurde nichts übernommen.${list}\n${message}`,
  startFailed: (dataDir, message) => `Der Server konnte die Datenbank in ${dataDir} nicht öffnen:\n${message}`,
};

export const MESSAGES: Record<Lang, Messages> = { de, en };

export function messages(lang: Lang): Messages {
  return MESSAGES[lang];
}

/** `--help` in the given language. */
export function helpText(version: string, licencesDir: string, lang: Lang = "en"): string {
  return MESSAGES[lang].help(version, licencesDir);
}

/** The start error in words (the start-up's `start-error.json`). */
export function startErrorText(error: StartError, version: string, dataDir: string, lang: Lang = "en"): { text: string; code: ExitCode } {
  const t = MESSAGES[lang];
  const list = error.migrations && error.migrations.length > 0 ? `\n  ${error.migrations.join("\n  ")}` : "";
  switch (error.code) {
    case "UNKNOWN_MIGRATION_IN_DATABASE":
      return { code: EXIT.DATA_TOO_NEW, text: t.dataTooNew(dataDir, version, list) };
    case "FAILED_MIGRATION_IN_DATABASE":
      return { code: EXIT.MIGRATION_FAILED, text: t.failedMigrationInDatabase(dataDir, list) };
    case "MIGRATION_FAILED":
      return { code: EXIT.MIGRATION_FAILED, text: t.migrationFailed(dataDir, version, list, error.message) };
    default:
      return { code: EXIT.SERVER_FAILED, text: t.startFailed(dataDir, error.message) };
  }
}
