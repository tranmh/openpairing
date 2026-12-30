/**
 * The user guide of the offline version (docs/plans/offline-single-binary.md,
 * Phase 5 F): `/help/offline`. Hand-authored in German and English, like the
 * help page's `content.ts` (`contentDe` / `contentEn`); the other 29 locales
 * show the English guide with a note (`OFFLINE_GUIDE_TRANSLATED`) — the
 * guide's facts (exit codes, the firewall dialog's wording) change with the
 * binary, and a machine translation would drift from them.
 *
 * The exit-code table is NOT written here: the page renders it from the
 * launcher's own table (`src/lib/offline/launcher-exit-codes.ts`), so it
 * cannot drift (test: `__tests__/offline-guide.test.tsx`).
 */
import type { Locale } from "@/i18n/config";

export interface GuideSection {
  id: string;
  title: string;
  paragraphs: string[];
}

export interface OfflineGuide {
  title: string;
  intro: string;
  sections: GuideSection[];
  exitCodesTitle: string;
  exitCodesIntro: string;
  exitCodeColumns: { code: string; meaning: string; cause: string; action: string };
  thirdPartyTitle: string;
  thirdPartyText: string;
  untranslatedNote: string;
}

export const OFFLINE_GUIDE_TRANSLATED = ["de", "en"] as const;

const de: OfflineGuide = {
  title: "Die Offline-Version",
  intro:
    "OpenPairing gibt es als einzelne Programmdatei für Windows und Linux. Sie läuft auf Ihrem Laptop ohne Internet: Turniere, Paarungen, Ergebnisse, Tabellen, Ausdrucke — alles lokal. Mit openpairing.org tauschen Sie Turniere aus, wenn Sie wieder online sind.",
  sections: [
    {
      id: "download",
      title: "Herunterladen",
      paragraphs: [
        "Auf openpairing.org/download die Datei für Windows (.exe) oder Linux laden. Die Seite nennt die Version, die Größe und die SHA-256-Prüfsumme; wer will, vergleicht sie mit der heruntergeladenen Datei.",
        "Es ist keine Installation nötig: Die Datei kann überall liegen (Desktop, Downloads, ein USB-Stick). Die Daten liegen getrennt davon im Benutzerordner (Windows: %LOCALAPPDATA%\\OpenPairing\\data, Linux: ~/.local/share/openpairing/data) — oder mit --data-dir <Ordner> an einem Ort Ihrer Wahl.",
      ],
    },
    {
      id: "erster-start",
      title: "Erster Start",
      paragraphs: [
        "Windows: Doppelklick auf die .exe. Die Datei trägt keine Signatur eines Herausgebers, den Windows kennt (höchstens OpenPairings eigene, selbst signierte), deshalb zeigt Windows „Der Computer wurde durch Windows geschützt“. Auf „Weitere Informationen“ klicken, dann „Trotzdem ausführen“. Das ist nur beim ersten Start einer neuen Datei nötig.",
        "Linux: die Datei ausführbar machen (chmod +x openpairing-…-linux-x64) und starten.",
        "Beim ersten Start einer Version entpackt das Programm sich einmalig (mit Fortschrittsanzeige; unter Windows prüft der Virenschutz dabei mit, das dauert etwas länger). Danach öffnet sich der Browser und Sie sind als Eigentümer dieses Computers angemeldet. Das Konsolenfenster bleibt offen: Es zeigt die Adresse und schließt OpenPairing, wenn Sie es schließen. Enter im Fenster erzeugt einen neuen Anmeldelink.",
        "Ein zweiter Start, während OpenPairing schon läuft, startet keinen zweiten Server, sondern öffnet den laufenden im Browser.",
      ],
    },
    {
      id: "demo",
      title: "Demodaten",
      paragraphs: [
        "In der leeren Turnierliste lädt „Demo-Turniere laden“ rund 70 Beispielturniere aller sieben Turnierarten (Präfix „DEMO“). Damit lässt sich alles gefahrlos ausprobieren. „Demodaten entfernen“ löscht genau diese Daten wieder; eigene Turniere bleiben. Demodaten werden nie mit openpairing.org abgeglichen.",
      ],
    },
    {
      id: "verbinden",
      title: "Mit openpairing.org verbinden, Turniere offline nehmen, hochladen",
      paragraphs: [
        "Unter Offline & Sync: Adresse des Servers und einen persönlichen API-Token eintragen (auf openpairing.org unter Konto → API-Tokens erstellen, Recht „Lesen und Schreiben“). Der Token muss zu einem Schiedsrichterkonto gehören. Danach listet die Seite Ihre Turniere und Veranstaltungen auf dem Server.",
        "„Offline nehmen“ holt ein Turnier (oder eine ganze Veranstaltung) auf den Laptop und sperrt es auf dem Server für Änderungen — so kann nichts doppelt bearbeitet werden. Auf dem Laptop wird gespielt; „Hochladen“ schickt den Stand zum Server (das Turnier bleibt offline), „Einchecken“ schickt ihn und gibt das Turnier auf dem Server wieder frei. Solange eine Verbindung besteht, lädt der Laptop Änderungen auch von selbst hoch.",
        "Ein Turnier, das offline angelegt wurde, lädt „Als neues Turnier hochladen“ auf den Server.",
      ],
    },
    {
      id: "wertungslisten",
      title: "Wertungslisten",
      paragraphs: [
        "Ist der Laptop verbunden, lädt Offline & Sync → Wertungslisten die DWZ- und FIDE-Listen vom Server herunter (geprüft, fortsetzbar). Danach funktionieren Spielersuche und Wertungsübernahme auch ohne Internet.",
        "Wertungslisten gibt openpairing.org nur an ein Schiedsrichterkonto (Schiedsrichter oder Administrator) heraus — wie alles andere, was der Laptop mit dem Server tut. Ein Spielerkonto bekommt sie nicht; die Seite sagt das dann ausdrücklich.",
      ],
    },
    {
      id: "netzwerk",
      title: "Im Spiellokal: andere Geräte, Zugangszettel, zweiter Schiedsrichter",
      paragraphs: [
        "Offline & Sync → „Andere Geräte in diesem Netzwerk zulassen“, dann OpenPairing neu starten. Die Konsole nennt die Adresse (und zeigt einen QR-Code), unter der Handys und Tablets im selben WLAN Tabelle, Paarungen und den Kiosk sehen.",
        "Windows fragt beim ersten Start mit dieser Einstellung „Möchten Sie öffentlichen und privaten Netzwerken den Zugriff auf diese App gestatten?“ (App „OpenPairing“). „Zulassen“ wählen — Haken bei privaten UND öffentlichen Netzwerken, denn das WLAN eines Spiellokals ist oft als öffentlich eingestuft. Wurde die Frage weggeklickt, blockiert Windows still; die Konsole zeigt die zwei Befehle, die das als Administrator beheben.",
        "Zugangszettel: Im Turnier unter Spieler → Zugangszettel drucken. Jeder Zettel hat einen Code und einen QR-Code; damit meldet ein Spieler sich am Handy an und trägt sein Ergebnis ein oder spielt online. Neu ausgeben oder widerrufen beendet den alten Zettel sofort — auch eine bereits laufende Anmeldung und eine offene Online-Partie.",
        "Ein zweiter Schiedsrichter meldet sich von seinem Gerät aus an, wenn Sie „Anmeldung von Schiedsrichtern aus dem Netzwerk“ erlauben. Konten mit Administratorrechten können sich nie über das Netzwerk anmelden.",
      ],
    },
    {
      id: "sicherungen",
      title: "Sicherungen, Wiederherstellen, alles exportieren",
      paragraphs: [
        "OpenPairing sichert die Daten bei jedem Start, wenn sich seit der letzten Sicherung etwas geändert hat — damit auch vor jeder Aktualisierung der Datenbank. Aufbewahrt werden die letzten fünf Sicherungen und je eine pro Tag der letzten zwei Wochen. Unveränderte Dateien (etwa eine Wertungsliste) belegen ihren Platz nur einmal.",
        "Wiederherstellen: Offline & Sync → Sicherungen → „Wiederherstellen …“. Die Rückfrage nennt, was verloren geht (alles nach dem Zeitpunkt der Sicherung). Ausgeführt wird es beim nächsten Start: OpenPairing schließen und neu starten. Die Daten von vorher werden dabei als eigene Sicherung aufbewahrt — eine Wiederherstellung lässt sich also rückgängig machen.",
        "„Alles als ZIP herunterladen“ liefert eine Sicherung jedes Turniers, die Veranstaltungen und eine Liste der Demodaten. Jede Turnierdatei lässt sich auf openpairing.org mit „Sicherung importieren“ einlesen — der Ausweg, falls der Laptop ausfällt.",
        "Ist der Datenträger fast voll (unter 100 MB frei), speichert OpenPairing keine Änderungen mehr und sagt das bei jeder Aktion; Ansehen, Drucken und Exportieren gehen weiter. Nach dem Freigeben von Platz wird sofort wieder gespeichert.",
      ],
    },
    {
      id: "aktualisieren",
      title: "Aktualisieren",
      paragraphs: [
        "Die neue Datei herunterladen und starten; die alte kann danach gelöscht werden. Die Daten bleiben, wo sie sind: Der erste Start der neuen Version sichert sie und bringt die Datenbank auf den neuen Stand. Alte entpackte Programmversionen räumt sie selbst auf.",
        "Eine ältere Version startet nicht auf Daten einer neueren (Exit-Code 22) und verändert sie nicht.",
      ],
    },
    {
      id: "statistik",
      title: "Zählung und Update-Hinweis",
      paragraphs: [
        "Einmal am Tag schickt das Programm, wenn Internet da ist, eine anonyme Kennung, die Version und das Betriebssystem an openpairing.org — damit wir wissen, wie viele Installationen es gibt, und Sie von neuen Versionen erfahren. Keine Turnier- oder Personendaten. Abschalten: Offline & Sync → „Zählung und Update-Hinweis“, oder für einen Start mit --no-hello.",
      ],
    },
    {
      id: "probleme",
      title: "Wenn etwas nicht klappt",
      paragraphs: [
        "Beendet sich das Programm mit einer Meldung, nennt das Fenster den Grund und den Exit-Code (Tabelle unten). Die Protokolle liegen im Datenordner unter logs/ (launcher.log, server.log) — bei einer Fehlermeldung an das OpenPairing-Team bitte beide mitschicken.",
        "Sauber beenden: das Fenster schließen, oder openpairing … --stop.",
      ],
    },
  ],
  exitCodesTitle: "Exit-Codes",
  exitCodesIntro: "Jeder Grund, aus dem das Programm beim Start endet, hat einen eigenen Code. Die Tabelle stammt direkt aus dem Programm.",
  exitCodeColumns: { code: "Code", meaning: "Bedeutung", cause: "Ursache", action: "Was tun" },
  thirdPartyTitle: "Drittanbieter",
  thirdPartyText:
    "Die Offline-Version enthält Node.js, eine Java-Laufzeit (Eclipse Temurin), bbpPairings und JaVaFo sowie die Bibliotheken der Web-Anwendung; ihre Lizenzen liegen dem Programm bei (Ordner licenses im entpackten Programm, --help nennt ihn).",
  untranslatedNote: "",
};

const en: OfflineGuide = {
  title: "The offline version",
  intro:
    "OpenPairing comes as one program file for Windows and Linux. It runs on your laptop without the internet: tournaments, pairings, results, standings, prints — all local. You exchange tournaments with openpairing.org once you are online again.",
  sections: [
    {
      id: "download",
      title: "Download",
      paragraphs: [
        "On openpairing.org/download, get the file for Windows (.exe) or Linux. The page names the version, the size and the SHA-256 checksum; compare it with the downloaded file if you like.",
        "Nothing is installed: the file can live anywhere (desktop, downloads, a USB stick). The data is kept apart from it in your user folder (Windows: %LOCALAPPDATA%\\OpenPairing\\data, Linux: ~/.local/share/openpairing/data) — or with --data-dir <folder> where you choose.",
      ],
    },
    {
      id: "first-start",
      title: "First start",
      paragraphs: [
        "Windows: double-click the .exe. As the file carries no signature of a publisher Windows knows (at most OpenPairing's own, self-signed one), Windows shows \"Windows protected your PC\". Click \"More info\", then \"Run anyway\". This is needed only at the first start of a new file.",
        "Linux: make the file executable (chmod +x openpairing-…-linux-x64) and start it.",
        "At the first start of a version the program unpacks itself once (with a progress line; on Windows the virus scanner checks along, which takes a little longer). Then the browser opens and you are signed in as the owner of this computer. The console window stays open: it shows the address, and closing it stops OpenPairing. Enter in the window makes a new sign-in link.",
        "A second start while OpenPairing runs starts no second server: it opens the running one in the browser.",
      ],
    },
    {
      id: "demo",
      title: "Demo data",
      paragraphs: [
        "In the empty tournament list, \"Load demo tournaments\" loads about 70 example tournaments of all seven tournament types (prefix \"DEMO\"), to try everything safely. \"Remove demo data\" deletes exactly that data again; your own tournaments stay. Demo data is never synced with openpairing.org.",
      ],
    },
    {
      id: "connect",
      title: "Connect to openpairing.org, take tournaments offline, upload",
      paragraphs: [
        "On Offline & Sync: enter the server's address and a personal API token (on openpairing.org under Account → API tokens, right \"read and write\"). The token must belong to an arbiter account. The page then lists your tournaments and events on the server.",
        "\"Take offline\" brings a tournament (or a whole event) to the laptop and locks it on the server against changes — nothing can be edited twice. You play on the laptop; \"Upload\" sends the state to the server (the tournament stays offline), \"Check in\" sends it and releases the tournament on the server. While connected, the laptop also uploads changes by itself.",
        "A tournament created offline goes to the server with \"Upload as a new tournament\".",
      ],
    },
    {
      id: "rating-lists",
      title: "Rating lists",
      paragraphs: [
        "With the laptop connected, Offline & Sync → Rating lists downloads the DWZ and FIDE lists from the server (verified, resumable). Player search and rating updates then work without the internet.",
        "openpairing.org hands rating lists only to an arbiter account (arbiter or administrator) — like everything else the laptop does with the server. A player account does not get them; the page then says so.",
      ],
    },
    {
      id: "venue-network",
      title: "At the venue: other devices, access slips, a second arbiter",
      paragraphs: [
        "Offline & Sync → \"Allow other devices on this network\", then restart OpenPairing. The console names the address (and shows a QR code) where phones and tablets on the same Wi-Fi see the standings, pairings and the kiosk.",
        "At the first start with this setting Windows asks \"Do you want to allow public and private networks to access this app?\" (app \"OpenPairing\"). Choose \"Allow\" — with private AND public networks ticked, as a venue's Wi-Fi is often classed public. If the question was dismissed, Windows blocks silently; the console shows the two commands that fix it as an administrator.",
        "Access slips: in the tournament, Players → print access slips. Each slip has a code and a QR code; with it a player signs in on a phone to enter a result or to play online. Re-issuing or revoking ends the old slip at once — including a sign-in already in use and an open online game.",
        "A second arbiter signs in from their own device when you allow \"arbiter sign-in from the network\". Accounts with administrator rights can never sign in over the network.",
      ],
    },
    {
      id: "backups",
      title: "Backups, restore, export everything",
      paragraphs: [
        "OpenPairing backs up the data at every start when something changed since the last backup — so also before every update of the database. It keeps the last five backups and one per day of the last two weeks. Files that did not change (a rating list, say) take their space once.",
        "Restore: Offline & Sync → Backups → \"Restore…\". The question names what is lost (everything after the backup's time). It is carried out at the next start: close OpenPairing and start it again. The data before it is kept as a backup of its own — a restore can be undone.",
        "\"Download everything as a zip\" gives a backup of every tournament, the events and a list of the demo data. Each tournament file imports on openpairing.org with \"Import backup\" — the way out should the laptop fail.",
        "When the disk is almost full (under 100 MB free), OpenPairing saves no changes and says so at every action; viewing, printing and exports go on. Once space is freed, saving works again at once.",
      ],
    },
    {
      id: "updating",
      title: "Updating",
      paragraphs: [
        "Download the new file and start it; the old one can be deleted after. The data stays where it is: the first start of the new version backs it up and brings the database up to date. Old unpacked program versions are cleaned up by it.",
        "An older version does not start on a newer version's data (exit code 22) and does not change it.",
      ],
    },
    {
      id: "statistics",
      title: "Installation count and update hint",
      paragraphs: [
        "Once a day, when the internet is there, the program sends an anonymous id, its version and the operating system to openpairing.org — so we know how many installations there are, and you hear of new versions. No tournament or personal data. Switch it off: Offline & Sync → \"Count this installation and check for updates\", or for one start with --no-hello.",
      ],
    },
    {
      id: "troubleshooting",
      title: "When something goes wrong",
      paragraphs: [
        "When the program ends with a message, the window names the reason and the exit code (table below). The logs are in the data folder under logs/ (launcher.log, server.log) — please send both with an error report to the OpenPairing team.",
        "Stop it cleanly: close the window, or openpairing … --stop.",
      ],
    },
  ],
  exitCodesTitle: "Exit codes",
  exitCodesIntro: "Every reason for which the program ends at the start has a code of its own. The table comes straight from the program.",
  exitCodeColumns: { code: "Code", meaning: "Meaning", cause: "Cause", action: "What to do" },
  thirdPartyTitle: "Third-party software",
  thirdPartyText:
    "The offline version contains Node.js, a Java runtime (Eclipse Temurin), bbpPairings and JaVaFo, and the web application's libraries; their licences ship with the program (folder licenses in the unpacked program, --help names it).",
  untranslatedNote: "This guide is available in German and English; it is shown in English here.",
};

export const OFFLINE_GUIDES = { de, en } as const;

/** The guide for a locale (German, English; every other locale: English with its note). */
export function offlineGuideFor(locale: Locale | string): { guide: OfflineGuide; lang: "de" | "en"; translated: boolean } {
  if (locale === "de") return { guide: de, lang: "de", translated: true };
  return { guide: en, lang: "en", translated: locale === "en" };
}
