import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

export interface HelpItem {
  title: string;
  content: string;
  badges?: string[];
  /**
   * Copyable snippet (config, command) shown below the text. Never translated:
   * identical in every locale. `{origin}` is replaced with the server base URL.
   */
  code?: string;
  /** In-app link shown below the item; `url` is identical in every locale. */
  href?: { label: string; url: string };
}

/** Placeholder in `HelpItem.code` for the instance's base URL. */
export const HELP_ORIGIN_PLACEHOLDER = "{origin}";

/** Replace every `{origin}` in a help snippet with `origin` (trailing slashes dropped). */
export function resolveHelpCode(code: string, origin: string): string {
  return code.split(HELP_ORIGIN_PLACEHOLDER).join(origin.replace(/\/+$/, ""));
}

export interface HelpSection {
  id: string;
  title: string;
  items: HelpItem[];
}

export interface HelpContent {
  pageTitle: string;
  pageSubtitle: string;
  tocTitle: string;
  playerSectionTitle: string;
  arbiterSectionTitle: string;
  adminSectionTitle: string;
  developerSectionTitle: string;
  playerSection: HelpSection[];
  arbiterSection: HelpSection[];
  adminSection: HelpSection[];
  developerSection: HelpSection[];
}

// ─── German ─────────────────────────────────────────────

export const contentDe: HelpContent = {
  pageTitle: "Hilfe",
  pageSubtitle:
    "Willkommen bei OpenPairing — dem Schachturnier-Verwaltungssystem. Hier finden Sie alle Funktionen, nach Zielgruppe geordnet.",
  tocTitle: "Inhalt",
  playerSectionTitle: "Für Spieler, Eltern & Trainer",
  arbiterSectionTitle: "Für Schiedsrichter & Turnierleiter",
  adminSectionTitle: "Für Administratoren",
  developerSectionTitle: "Für Entwickler",
  playerSection: [
    {
      id: "oeffentliche-turnierseite",
      title: "Öffentliche Turnierseite",
      items: [
        {
          title: "Live-Tabelle & Rangliste",
          content:
            "Jedes veröffentlichte Turnier hat eine eigene öffentliche Seite. Dort sehen Sie jederzeit die aktuelle Tabelle mit Punkten und Feinwertungen, ohne sich anmelden zu müssen.",
        },
        {
          title: "Paarungen",
          content:
            "Auf der Paarungsseite sehen Sie die aktuellen und vergangenen Runden — wer gegen wen spielt, die Brettnummern und die Ergebnisse.",
        },
        {
          title: "Kreuztabelle",
          content:
            "Die Kreuztabelle zeigt alle Einzelergebnisse zwischen den Spielern auf einen Blick. Besonders nützlich bei Rundenturnieren.",
        },
        {
          title: "Spielerliste",
          content:
            "Eine vollständige Liste aller gemeldeten Spieler mit ihren Wertungszahlen (Elo, DWZ) und Vereinszugehörigkeit.",
        },
        {
          title: "Veranstaltungen mit mehreren Turnieren",
          content:
            "Mehrere Turniere können zu einer Veranstaltung gruppiert sein (z. B. Open + U18 + Senioren beim selben Wochenende). Eine gemeinsame Seite führt zu jedem dieser Turniere. Auf jeder Turnierseite steht oben eine Leiste mit den anderen Turnieren der Veranstaltung; ein Klick wechselt dorthin.",
          badges: ["Veranstaltungen"],
        },
        {
          title: "Benachrichtigung bei neuer Runde",
          content:
            "Tippen Sie auf der öffentlichen Turnierseite auf 'Benachrichtigen', erlauben Sie Benachrichtigungen, suchen Sie Ihren Namen (oder Ihre Startnummer) und speichern Sie — ohne Konto, ohne E-Mail. Sie können bis zu 20 Spieler pro Turnier auswählen (z. B. als Elternteil oder Trainer), bei Mannschaftsturnieren auch Mannschaften, oder 'Ganzes Turnier'. Direkt nach dem Speichern kommt eine Bestätigung; kommt sie nicht, blockiert Ihr Gerät die Benachrichtigungen. Sobald der Schiedsrichter eine Runde paart, bekommen Sie pro Spieler eine Nachricht mit Brett, Farbe und Gegner (oder 'spielfrei'), bei Mannschaften die Begegnung und — sobald die Aufstellung steht — Brett und Farbe. Ändert der Schiedsrichter die Paarung, ersetzt eine 'geändert'-Nachricht die alte, aber nur für die betroffenen Spieler; wird die Runde gelöscht, heißt es 'zurückgezogen'. Bei Rundenturnieren kommt die erste Runde sofort, jede weitere, sobald die vorherige Runde fertig gespielt ist. Ergebnisse und Tabellenstände werden nicht gemeldet; eine Nachricht, die älter als 2 Stunden ist, wird verworfen.",
          badges: ["Push", "Ohne Konto"],
        },
        {
          title: "Benachrichtigungen: iPhone, beenden, pro Gerät",
          content:
            "Auf iPhone und iPad (ab iOS 16.4) kommen Benachrichtigungen nur für Seiten auf dem Home-Bildschirm: In Safari auf 'Teilen' tippen, 'Zum Home-Bildschirm' wählen, das neue Symbol öffnen und dort auf 'Benachrichtigen' tippen. Zum Beenden öffnen Sie 'Benachrichtigen' erneut und entfernen Namen oder wählen 'Alle Benachrichtigungen beenden'; Sie können Benachrichtigungen auch im Browser blockieren. 14 Tage nach Turnierende endet alles von selbst. Die Auswahl gilt nur für das Gerät, auf dem Sie sie gespeichert haben — auf einem zweiten Handy richten Sie sie dort ein. Stellt der Schiedsrichter eine Sicherung des Turniers wieder her, gehen die Auswahlen verloren und Sie müssen sie neu speichern.",
          badges: ["iPhone", "Pro Gerät"],
        },
      ],
    },
    {
      id: "kiosk-anzeige",
      title: "Kiosk-Anzeige im Spielsaal",
      items: [
        {
          title: "Was ist der Kiosk?",
          content:
            "Der Kiosk ist eine Vollbild-Ansicht für Fernseher oder Beamer im Spielsaal. Sie wechselt automatisch zwischen Paarungen, Tabelle, letzten Ergebnissen, Kreuztabelle, K.-o.-Baum und Mannschaftstabelle, ohne Navigationsleiste. Öffnen Sie /public/kiosk/<slug> oder lassen Sie den Schiedsrichter die Setup-Seite nutzen.",
          badges: ["Vollbild", "Auto-Rotation"],
        },
        {
          title: "Ergebnis am Kiosk melden",
          content:
            "Wenn der Schiedsrichter die Ergebnis-Eingabe aktiviert (submit=1 in der Kiosk-URL), können Sie nach Ihrem Namen tippen, Ihre Paarung sehen und das Ergebnis (Weiß/Remis/Schwarz) melden. Die Meldung erscheint als 'Ausstehend' im Schiedsrichter-Dashboard und wird dort freigegeben.",
          badges: ["Tap-to-Search", "Mannschaft: nein"],
        },
        {
          title: "Externe Inhalte",
          content:
            "Der Kiosk kann zwischen den Turnier-Ansichten auch externe Webseiten (Sponsorenseiten, Zeitpläne, Föderationen) per iFrame einblenden. Manche Seiten verbieten allerdings die Einbettung — das fällt dann sichtbar auf.",
        },
      ],
    },
    {
      id: "online-anmeldung",
      title: "Online-Anmeldung",
      items: [
        {
          title: "Selbstanmeldung",
          content:
            "Bei den meisten Turnieren steht das Anmeldeformular direkt auf der öffentlichen Turnierseite; der Turnierleiter kann es ausschalten. Mit Konto sind Name, Verein und FIDE-ID vorausgefüllt, die Bestätigung geht an die E-Mail-Adresse Ihres Kontos, und über 'Anderen Spieler anmelden' melden Sie weitere Personen an. Ohne Konto ist eine E-Mail-Adresse Pflicht; die Bestätigung enthält einen persönlichen Link, über den Sie die Anmeldung ändern oder zurückziehen. Beides geht bis zum Anmeldeschluss, längstens bis zum Turnierstart. E-Mail-Adressen sind nie öffentlich sichtbar.",
        },
        {
          title: "DSB-Spielersuche",
          content:
            "Bei der Anmeldung können Sie nach Ihrem Namen in der DSB-Datenbank suchen. Ihre DWZ und Vereinsdaten werden dann automatisch übernommen.",
          badges: ["DSB"],
        },
        {
          title: "Status der Anmeldung",
          content:
            "Ihre Anmeldung wird je nach Einstellung vom Turnierleiter geprüft und genehmigt, oder direkt angenommen.",
        },
      ],
    },
    {
      id: "spieler-portal",
      title: "Spieler-Portal & Konto",
      items: [
        {
          title: "Zugang per Anmeldelink",
          content:
            "Über das Spieler-Portal können Sie Ihre persönlichen Turnierdaten einsehen. Sie erhalten dafür einen Anmeldelink per E-Mail und brauchen kein Passwort.",
        },
        {
          title: "Persönliche Übersicht",
          content:
            "Im Portal sehen Sie Ihre Paarungen, Ergebnisse und die aktuelle Platzierung. So sind Sie immer auf dem neuesten Stand.",
        },
        {
          title: "Spielerkonto",
          content:
            "Bei der Anmeldung wird automatisch ein Spielerkonto ohne Passwort angelegt. Zum Anmelden geben Sie unter /login Ihre E-Mail-Adresse ein und erhalten einen Anmeldelink.",
          badges: ["Passwortlos"],
        },
        {
          title: "Meine Turniere (/me)",
          content:
            "Auf /me sehen Sie alle Turniere, in denen Sie gemeldet sind, mit Live-Stand und nächster Paarung. Eltern und Trainer mit mehreren angemeldeten Spielern sehen dort für jeden Spieler eine eigene Karte.",
          badges: ["Single", "Multi"],
        },
        {
          title: "Mehrere Spieler anmelden",
          content:
            "Eltern und Trainer können in einem Anmeldevorgang mehrere Spieler eintragen. Die Beziehung (selbst, Kind, Schützling) wird mit erfasst — bei 'selbst' wird das öffentliche Profil automatisch dem Konto zugeordnet, bei Kindern bleibt die Profil-Beanspruchung später dem Kind selbst überlassen.",
          badges: ["Eltern", "Trainer"],
        },
        {
          title: "Kind in eigenes Konto entlassen",
          content:
            "Sobald ein Kind alt genug ist, kann es per Split-Flow aus dem Eltern-/Trainerkonto in ein eigenes Konto übernommen werden. Alle Spieler-Datensätze und das öffentliche Profil wandern mit; ein Audit-Log dokumentiert den Übergang.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "spieler-profil",
      title: "Öffentliches Spielerprofil",
      items: [
        {
          title: "Profilseite /public/players/…",
          content:
            "Jeder Spieler hat eine öffentliche Profilseite mit Karriere-DWZ-Diagramm, Lebenszeit-Statistik (Trefferquote pro Wertungsband, Farbverteilung, häufigste Gegner) und allen Turnieren, an denen er bisher teilgenommen hat.",
        },
        {
          title: "Profil beanspruchen",
          content:
            "Ein Profil, das noch niemand übernommen hat, zeigt nur die Grunddaten und die Schaltfläche 'Beanspruchen'. Sie können es über einen Link in einer E-Mail übernehmen oder am Spielort mit einem Code, den der Schiedsrichter ausgibt.",
          badges: ["Email-Claim", "Walk-In"],
        },
        {
          title: "Abzeichen & Auszeichnungen",
          content:
            "Profile sammeln Badges aus jeder Teilnahme (z. B. Brettheld, Riesentöter, Vereinsderby) sowie kumulative Auszeichnungen über alle Turniere hinweg.",
        },
        {
          title: "Wiedererkennung beim Anmelden",
          content:
            "Tragen Sie sich mit einer schon bekannten E-Mail-Adresse ein, erkennt das System Sie als wiederkehrenden Spieler und schlägt die bestehenden Daten samt 'Profil beanspruchen'-Hinweis vor.",
        },
      ],
    },
    {
      id: "spieler-highlights",
      title: "Höhepunkte, Erinnerungen & Berichte",
      items: [
        {
          title: "Höhepunkte & Bilder zum Teilen",
          content:
            "Nach Bestätigung bemerkenswerter Ergebnisse erstellt das System automatisch Highlights (Riesentöter, Siegesserie, Vereinsderby, Brettheld) inklusive teilbarer OG-Karten in 1200×630 (Feed) und 1080×1920 (Story).",
          badges: ["Giant-Slayer", "Streak", "Club-Derby", "Board-Hero"],
        },
        {
          title: "E-Mail zum Rundenbeginn",
          content:
            "Sobald eine Runde veröffentlicht ist, bekommen Sie eine Mail mit Ihrer Paarung — Brettnummer, Farbe und Gegnerinfo direkt im Posteingang.",
        },
        {
          title: "Erinnerungen 7 Tage und 1 Tag vorher",
          content:
            "Eine Woche und einen Tag vor dem Turnier verschickt ein Cron Erinnerungen an alle gemeldeten Spieler, damit niemand das Turnier verpasst.",
          badges: ["Cron"],
        },
        {
          title: "Turnier-Abschlussbericht",
          content:
            "Nach Turnierende erhalten Sie einen persönlichen Bericht mit Ihren Ergebnissen, der DWZ-Vorschau, der Endplatzierung und allen erspielten Highlights.",
        },
        {
          title: "Abmeldung & Spielfrei beantragen",
          content:
            "Im Portal können Sie sich abmelden oder ein Spielfrei (Bye) beantragen. Anträge gehen direkt an die Turnierleitung.",
          badges: ["Withdrawal", "Bye Request"],
        },
        {
          title: "Ergebnis-Streit",
          content:
            "Stimmt ein Ergebnis nach Bestätigung nicht, können Sie es im Portal anfechten. Der Schiedsrichter sieht den Streitfall in seinem Dashboard und entscheidet.",
          badges: ["Dispute"],
        },
      ],
    },
    {
      id: "spieler-datenschutz",
      title: "Ihre Daten & Rechte (DSGVO)",
      items: [
        {
          title: "Datenexport",
          content:
            "Im Portal können Sie eine signierte JSON-Datei mit all Ihren gespeicherten Daten herunterladen — Datenportabilität nach Art. 20 DSGVO.",
          badges: ["Art. 20"],
        },
        {
          title: "Löschung mit 7-Tage-Frist",
          content:
            "Sie können die Löschung Ihrer Daten beantragen. Nach einer 7-tägigen Karenzzeit werden die Daten anonymisiert und alle abhängigen Datensätze (Anmeldungen, Ergebnisse) korrekt mitgeführt — bestehende Turnierergebnisse bleiben dabei statistisch erhalten.",
          badges: ["Anonymisierung"],
        },
      ],
    },
    {
      id: "check-in",
      title: "Check-In",
      items: [
        {
          title: "QR-Code-Check-In",
          content:
            "Falls der Turnierleiter den Check-In aktiviert hat, können Sie sich am Spielort per QR-Code einchecken. So weiß die Turnierleitung, wer anwesend ist.",
        },
      ],
    },
    {
      id: "ergebnis-meldung",
      title: "Ergebnismeldung",
      items: [
        {
          title: "Ergebnis einreichen",
          content:
            "Je nach Einstellung können Sie Ihr Ergebnis nach der Partie selbst melden. Es gibt drei Modi:",
        },
        {
          title: "Modus: Schiedsrichter bestätigt",
          content:
            "Sie reichen das Ergebnis ein und der Schiedsrichter bestätigt es. Solange nicht bestätigt, bleibt es als Vorschlag gespeichert.",
          badges: ["Arbiter Approve"],
        },
        {
          title: "Modus: Beide bestätigen",
          content:
            "Beide Spieler müssen das Ergebnis bestätigen. Stimmen die Angaben nicht überein, wird ein Streitfall erstellt, den der Schiedsrichter entscheidet.",
          badges: ["Both Confirm"],
        },
        {
          title: "Modus: Direkteingabe",
          content:
            "Das gemeldete Ergebnis wird sofort übernommen — ohne zusätzliche Bestätigung.",
          badges: ["Direct Submit"],
        },
      ],
    },
    {
      id: "tabelle-feinwertungen",
      title: "Tabelle & Feinwertungen",
      items: [
        {
          title: "Wie funktioniert die Rangliste?",
          content:
            "Spieler werden zuerst nach Punkten sortiert. Bei Gleichstand entscheiden Feinwertungen (Tiebreaks) über die Platzierung.",
        },
        {
          title: "Buchholz",
          content:
            "Die Buchholz-Wertung ist die Summe der Punkte aller Ihrer Gegner. Je stärker Ihre Gegner, desto höher Ihr Buchholz. Buchholz Cut 1 lässt den schwächsten Gegner weg.",
          badges: ["Swiss"],
        },
        {
          title: "Sonneborn-Berger (SB)",
          content:
            "Bei der Sonneborn-Berger-Wertung zählen die Punkte der Gegner, gegen die Sie gewonnen haben, voll, bei Remis zur Hälfte. Besonders verbreitet bei Rundenturnieren.",
          badges: ["Rundenturniere"],
        },
        {
          title: "Weitere Feinwertungen",
          content:
            "OpenPairing unterstützt über 25 verschiedene Feinwertungen, darunter Progressive Score, Performance, FIDE Fine, Koya-System, Direkte Begegnung und viele mehr.",
        },
        {
          title: "DWZ-Vorschau (inoffiziell)",
          content:
            "Die Spalte 'DWZ-Vorschau' zeigt nach jeder Runde die geschätzte neue DWZ jedes Spielers basierend auf den bisher gespielten Partien. Berechnet wird sie nach der DSB-Wertungsordnung (Anhang 1.2: Entwicklungskoeffizient mit Beschleunigung für Jugendliche unter 20 und Bremsung für Spieler unter DWZ 1300 mit negativem Ergebnis). Kampflose Partien und Freilose werden nicht gewertet. Die offizielle DWZ wird ausschließlich durch die DSB-Auswertung festgelegt — diese Vorschau ist nicht verbindlich. Klicken Sie einen Spielernamen in der Rangliste an, um den Rundenverlauf als Diagramm zu sehen.",
          badges: ["DSB", "Vorschau"],
        },
        {
          title: "Aktuelle vs. Start-Wertung",
          content:
            "Bei langen Turnieren (z. B. halbjährige Vereinsmeisterschaften) kann sich die DWZ oder Elo zwischendurch ändern. Die Tabelle zeigt dann sowohl die zum Turnierstart eingefrorene Wertung (für Setzliste und Feinwertungen) als auch die aktuelle Live-Wertung — beide nebeneinander, sobald sie auseinanderlaufen. Pairings und FIDE-konforme Feinwertungen rechnen weiter mit der Start-Wertung; nur die Anzeige aktualisiert sich.",
          badges: ["Start", "aktuell"],
        },
      ],
    },
    {
      id: "kreuztabelle-lesen",
      title: "Kreuztabelle lesen",
      items: [
        {
          title: "Was zeigt die Kreuztabelle?",
          content:
            "Die Kreuztabelle zeigt in einer Matrix alle Ergebnisse der Spieler untereinander. Jede Zelle enthält das Ergebnis gegen den jeweiligen Gegner (1 = Sieg, ½ = Remis, 0 = Niederlage). Besonders bei Rundenturnieren ist die Kreuztabelle die zentrale Übersicht.",
        },
      ],
    },
    {
      id: "mehrstufige-turniere",
      title: "Mehrstufige Turniere",
      items: [
        {
          title: "Vorrunde und Endrunde in einem Turnier",
          content:
            "Manche Turniere laufen in mehreren Stufen: zuerst eine Vorrunde (Schweizer System oder Gruppen-Rundenturniere), danach eine Endrunde im K.-o.-System oder eine Platzierungsrunde. Es bleibt trotzdem ein einziges Turnier mit einer einzigen öffentlichen Adresse — Sie müssen also nicht zwischen zwei Turnierseiten wechseln. Nach einer Gruppenphase können auch mehrere Endrunden gleichzeitig laufen, zum Beispiel Endrunde A und Endrunde B. Eine Leiste oben auf der Turnierseite führt zu den Stufen; in der Turnierliste steht das Turnier nur einmal. Nach dem Ende zeigt 'Abschlusstabelle' alle Teilnehmer mit ihrem Platz im ganzen Turnier. Sobald die zweite Stufe begonnen hat, ist keine Anmeldung mehr möglich.",
          badges: ["1 Turnier", "mehrere Stufen"],
        },
        {
          title: "Stufen-Reiter",
          content:
            "Über Tabelle, Paarungen und Kreuztabelle erscheint eine Reiterleiste mit allen Stufen. Jede Stufe hat ihre eigene Tabelle; die Runden sind über das ganze Turnier hinweg durchnummeriert. Ein Klick auf eine andere Stufe behält Ihre Ansicht und den Kategorie-Filter bei und setzt nur die Rundenauswahl zurück. Für eine K.-o.-Stufe gibt es keine Kreuztabelle — dort sehen Sie stattdessen den Wettkampfbaum.",
        },
        {
          title: "Endstand über alle Stufen",
          content:
            "Sobald die letzte Stufe abgeschlossen ist, erscheint der Reiter 'Endstand'. Er fasst alle Stufen zu einer Schlussrangliste zusammen: Wer weiter gekommen ist, steht vor allen, die früher ausgeschieden sind; innerhalb einer Stufe entscheidet die dortige Platzierung. Vorher steht dort der Hinweis, dass der Endstand erst nach der letzten Stufe feststeht.",
          badges: ["Endstand"],
        },
        {
          title: "Stichkampf & Platzierungsrunde",
          content:
            "Sind an der Aufstiegsgrenze Teilnehmer in Punkten und Feinwertungen gleich, kann die Turnierleitung einen Stichkampf einschieben — eine eigene kurze Stufe, die nur die strittigen Plätze ausspielt; sie ist in der Reiterleiste als 'Stichkampf' markiert. In einer Platzierungsrunde scheidet niemand aus: Auch nach einer Niederlage wird weitergespielt, bis jeder Platz ausgespielt ist.",
          badges: ["Stichkampf", "Platzierungsrunde"],
        },
      ],
    },
    {
      id: "ranglisten-statistik",
      title: "Ranglisten & Spielerstatistik",
      items: [
        {
          title: "Ranglisten aus DWZ und Elo",
          content:
            "Unter /public/players/rankings stehen Ranglisten aus den importierten DSB-DWZ- und FIDE-Listen: filterbar nach Wertungsart, Bundesland, Landesverband (z. B. Württemberg) und dessen Bezirken, Ort, Verein, Altersklasse und Geschlecht. Fertige Einstiegsseiten gibt es z. B. für Deutschland, jedes Bundesland, Frauen, U8 bis U25, Senioren 50+/65+ sowie Elo Standard/Schnellschach/Blitz. Passive bzw. inaktive Spieler sind standardmäßig ausgeblendet; erreichbar sind die ersten 10.000 Plätze (50 pro Seite), die komplette gefilterte Liste gibt es als JSON- oder CSV-Download.",
          badges: ["DWZ", "Elo", "Filter"],
        },
        {
          title: "Talentsuche",
          content:
            "Die Talentsuche listet Jugendliche mit dem größten Zuwachs ihres Jahrgangs-Perzentils über 1, 3, 6 oder 12 Monate — steigende Kurven fallen so auf, bevor die absolute Wertung es tut. Wer noch nicht genug Wertungs-Historie hat, erscheint nicht.",
        },
        {
          title: "Altersgewichtete Wertung (Talent-Index)",
          content:
            "Die altersgewichtete Wertung ist die Wertung minus der Median-Wertung aller im selben Jahr Geborenen: positiv heißt stärker als ein typischer Spieler gleichen Alters. Sortiert wird nach dem Alters-Perzentil, damit starke Jugendliche nicht unter stärkeren Erwachsenen untergehen. Jahrgänge mit weniger als 30 gewerteten Spielern bleiben unberücksichtigt.",
          badges: ["Jahrgangs-Median"],
        },
        {
          title: "Perzentil-Karte",
          content:
            "Die Perzentil-Karte zeigt für jedes Geburtsjahr die Wertung am 5., 10., 25., 50., 75., 90. und 95. Perzentil — also 'wie gut ist gut in meinem Alter?'. Sie beschreibt die heute vorhandenen Spieler und ist ausdrücklich keine Prognose, wie sich eine Wertung mit dem Alter entwickelt.",
        },
        {
          title: "Unterbewertete Spieler",
          content:
            "Diese Liste vergleicht die Turnierleistung auf dieser Plattform mit der veröffentlichten DWZ: Leistungswertung (Gegnerdurchschnitt + 400 × (Siege − Niederlagen) / Partien) minus DWZ, über ein gleitendes 12-Monats-Fenster, nur Standard-Bedenkzeit, mindestens 10 gewertete Partien. Kampflose Partien, Freilose und ungewertete Gegner zählen nicht mit.",
          badges: ["Perf-Differenz", "min. 10 Partien"],
        },
        {
          title: "Meilenstein-Rekorde",
          content:
            "Die Bestenlisten 'Jüngste mit 1200 / 1400 / 1600 / 1800 / 2000 / 2200' zeigen, wer eine Wertungsschwelle am frühesten überschritten hat. Die Erfassung läuft erst seit Juli 2026, die Tafeln füllen sich also nach und nach; das Alter beruht auf dem Geburtsjahr (die Quellen kennen kein Geburtsdatum), und wer die Schwelle schon vor Beginn der Erfassung überschritten hatte, ist standardmäßig ausgeblendet.",
          badges: ["seit Juli 2026"],
        },
        {
          title: "Woher die Zahlen kommen",
          content:
            "Alle Listen beruhen auf den importierten DWZ- und FIDE-Wertungslisten und werden nach jedem Listen-Import neu berechnet — DWZ täglich, sobald das Wertungsportal geänderte Daten liefert, FIDE monatlich. Sie sind eine inoffizielle Darstellung; maßgeblich bleiben die Veröffentlichungen von DSB und FIDE. Perzentile, altersgewichtete Werte und Meilenstein-Vergleiche brauchen mindestens 30 Spieler im Jahrgang, sonst bleibt das Feld leer. Region und Verein hängen an der DWZ-Vereinskennung — rein FIDE-gewertete Spieler haben deshalb keine Regionsangabe.",
        },
      ],
    },
    {
      id: "vereine-gesamtstatistik",
      title: "Vereine & Gesamtstatistik",
      items: [
        {
          title: "Vereinsverzeichnis",
          content:
            "Unter /public/clubs können Sie Vereine nach Name, PLZ oder Ort durchsuchen und nach Mitgliederzahl, Ø DWZ, Ø Elo oder Name sortieren. Jede Vereinsseite zeigt Mitgliederzahl, DWZ-/Elo-Durchschnitt und -Spitze, einen Standort-Kartenausschnitt und die Mitgliederliste.",
        },
        {
          title: "Nachwuchsschmiede-Index",
          content:
            "Der Nachwuchsschmiede-Index sortiert Vereine nach Jugendentwicklung statt nach Spitzenstärke: Median-Perzentilzuwachs der U25-Mitglieder über 12 Monate, Anzahl U25, Zahl der Top-10-%-Talente und Median der altersgewichteten Wertung. Gelistet werden nur Vereine mit genügend aktiven U25-Mitgliedern; die Kennzahlen stammen aus der DWZ-Liste.",
          badges: ["U25", "DWZ"],
        },
        {
          title: "Statistik-Seite",
          content:
            "/public/stats fasst alle importierten Wertungslisten zusammen: Anzahl Vereine, DWZ- und Elo-gewertete Spieler, zwei Verteilungs-Histogramme und die Top-Vereine nach Durchschnitts-DWZ bzw. -Elo.",
        },
        {
          title: "Export & Druck",
          content:
            "Jede dieser Listen lässt sich als JSON exportieren und hat eine eigene Druckansicht — praktisch für Vereinsberichte und Jugendförderanträge.",
          badges: ["JSON", "Druck"],
        },
      ],
    },
    {
      id: "weitere-funktionen",
      title: "Weitere Funktionen für Spieler",
      items: [
        {
          title: "K.-o.-Turniere (Knockout)",
          content:
            "In K.-o.-Turnieren wird die Auslosung als Bracket-Baum angezeigt. Wer eine Partie verliert, scheidet aus (bzw. fällt ins Verliererfeld bei Doppel-K.-o.). Üblich sind Setzungen nach Wertungszahl. Bei manchen Turnieren gibt es ein Spiel um Platz 3.",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "WAM-Turniere",
          content:
            "Beim WAM (Wiener Ausgleichs-Modus) werden Spieler in Gruppen aufgeteilt. In den Gruppen spielt jeder gegen jeden, oder jede Gruppe spielt ein kleines K.-o.-Turnier. Es gibt eine Tabelle pro Gruppe. Manche WAM-Turniere haben eine anschließende K.-o.-Phase mit den Gruppensiegern.",
          badges: ["WAM"],
        },
        {
          title: "Anmeldung nur mit Einladung",
          content:
            "Manche Turniere sind als 'nur mit Einladung' markiert. Die Anmeldung funktioniert dann nur über einen Einladungslink, den der Veranstalter persönlich verschickt. Ohne gültigen Link sehen Sie das Turnier zwar, können sich aber nicht eintragen.",
          badges: ["Nur mit Einladung"],
        },
        {
          title: "App installieren & Offline-Zugriff",
          content:
            "Sie können die Seite in Ihrem Browser als App installieren (am Computer über das Symbol in der Adressleiste, auf dem Handy über 'Zum Startbildschirm'). Öffentliche Turnierseiten — Tabelle, Paarungen, Kreuztabelle, Spielerliste — bleiben offline lesbar, sobald Sie sie einmal geladen haben.",
          badges: ["App", "Offline"],
        },
        {
          title: "Anmeldelink abgelaufen",
          content:
            "Anmeldelinks für das Spieler-Portal haben eine begrenzte Gültigkeit. Wenn Ihr Link nicht mehr funktioniert, fordern Sie im Portal einfach einen neuen an — er wird sofort per E-Mail verschickt.",
        },
        {
          title: "Mobil & druckfreundlich",
          content:
            "Die öffentlichen Turnierseiten sind für Smartphones optimiert und enthalten ein eigenes Druck-Layout. So lassen sich Tabellen und Paarungen am Spielort sauber ausdrucken.",
        },
        {
          title: "Lieber teilen statt drucken",
          content:
            "Vor jedem Druck erscheint ein Dialog mit der Adresse der Seite, einer Schaltfläche zum Kopieren und einem QR-Code. Mitspieler scannen den Code und sehen Tabelle, Paarungen und Kreuztabelle live — kein Papier nötig. Wer trotzdem drucken will, kann das mit einem Klick. Auf jedem gedruckten Bogen steht zusätzlich die Adresse der Live-Seite.",
          badges: ["Papier sparen", "Bestätigungsdialog"],
        },
        {
          title: "Startseite mit Suche & Filtern",
          content:
            "Die Startseite zeigt ein laufendes oder das nächste Turnier, vier Kennzahlen und die Turnierliste mit Suche und Filtern (Format, Status, Sortierung). Suche und Filter stehen in der Adresse der Seite, Sie können sie also als Lesezeichen speichern oder teilen. Daneben stehen die letzten Aktivitäten und die Kalender- und Nachrichten-Abos (iCal, RSS).",
          badges: ["Suche", "Filter", "iCal", "RSS"],
        },
        {
          title: "Turniere merken",
          content:
            "Über das Stern-Symbol können Sie Turniere ohne Anmeldung merken (höchstens 50, gespeichert in einem Cookie auf diesem Gerät). Die Startseite zeigt sie unter 'Gemerkte Turniere'.",
        },
        {
          title: "Zwischen öffentlicher Seite und Bearbeiten wechseln",
          content:
            "Wenn Sie angemeldet sind, ist immer ein Auge/Schraubenschlüssel-Symbol sichtbar — damit wechseln Sie zwischen der öffentlichen Sicht und der Bearbeitungsseite des aktuellen Turniers. Auf öffentlichen Turnierseiten zeigen Eigentümer und Admins zusätzlich die Schaltfläche 'Bearbeiten'.",
          badges: ["Eye", "Wrench"],
        },
        {
          title: "Impressum & Datenschutz",
          content:
            "Rechtliche Hinweise finden Sie unter /impressum und /datenschutz. Beide Seiten sind ohne Anmeldung erreichbar.",
        },
      ],
    },
  ],
  arbiterSection: [
    {
      id: "turnier-erstellen",
      title: "Turnier erstellen",
      items: [
        {
          title: "Turnierformate",
          content:
            "OpenPairing unterstützt sieben Formate: Schweizer System (Swiss), Rundenturnier (Round Robin), Schweizer System für Mannschaften (Swiss Team), Rundenturnier für Mannschaften (RR Team), WAM (Wiener Ausgleichs-Modus), K.-o.-System (Knockout) und Mannschafts-K.-o. (Knockout Team). Jedes Format hat eigene Auslosungs- und Wertungsregeln.",
          badges: ["Swiss", "Round Robin", "Swiss Team", "RR Team", "WAM", "Knockout", "Knockout Team"],
        },
        {
          title: "Bedenkzeiten",
          content:
            "Wählen Sie zwischen Standard, Rapid und Blitz. Die Zeitkontrolle beeinflusst, welche Wertungslisten und Elo-Berechnungen gelten.",
          badges: ["Standard", "Rapid", "Blitz"],
        },
        {
          title: "Grundeinstellungen",
          content:
            "Legen Sie die Anzahl der Runden, den Turnierort, Datum, Veranstalter, Hauptschiedsrichter und Turnierleiter fest. Sie können auch festlegen, ob das Turnier FIDE- und/oder national gewertet wird.",
        },
        {
          title: "Öffentlicher Slug",
          content:
            "Vergeben Sie einen benutzerfreundlichen Slug (z. B. 'vereinsmeisterschaft-2026') für die öffentliche Turnier-URL.",
        },
      ],
    },
    {
      id: "veranstaltungen",
      title: "Veranstaltungen (Events)",
      items: [
        {
          title: "Was ist eine Veranstaltung?",
          content:
            "Eine Veranstaltung bündelt mehrere Turniere unter einem gemeinsamen Dach (z. B. Open + U18 + Senioren beim selben Wochenende, oder Standard + Blitz beim selben Festival). Die Beziehung ist optional: Standalone-Turniere ohne Event verhalten sich wie bisher.",
          badges: ["0..1:N", "Opt-in"],
        },
        {
          title: "Öffentliche Seite der Veranstaltung",
          content:
            "Jede Veranstaltung hat eine eigene öffentliche Seite unter /public/events/[slug] mit den Eckdaten und einer Liste aller Turniere der Veranstaltung. Spieler und Zuschauer finden von dort das passende Turnier.",
        },
        {
          title: "Navigation zwischen den Turnieren einer Veranstaltung",
          content:
            "Gehört ein Turnier zu einer Veranstaltung, stehen über den Reitern der Name der Veranstaltung und eine Leiste mit ihren anderen Turnieren. Ein Klick wechselt dorthin.",
          badges: ["Navigation"],
        },
        {
          title: "Schutz fremder Veranstaltungen",
          content:
            "Beim Erstellen oder Anhängen eines Turniers an eine Veranstaltung prüft das System, dass Sie auch Eigentümer der Veranstaltung sind. Ein einziger getesteter Helper (assertEventAttachable) deckt alle Wege ab — POST/PUT auf /api/tournaments und der gezielte PUT /api/tournaments/[id]/event — sodass kein Schiedsrichter aus Versehen oder absichtlich Turniere in fremde Events einklinken kann.",
          badges: ["Owner-Check"],
        },
      ],
    },
    {
      id: "spieler-verwaltung",
      title: "Spielerverwaltung",
      items: [
        {
          title: "Spieler hinzufügen",
          content:
            "Fügen Sie Spieler einzeln hinzu mit Name, Wertungszahl, Verein, FIDE-ID und weiteren Feldern. Oder nutzen Sie den Massenimport, um viele Spieler auf einmal einzutragen.",
        },
        {
          title: "Spielersuche",
          content:
            "Durchsuche die DSB-Datenbank und importierte Wertungslisten (FIDE oder national), um Spieler mit korrekter DWZ/Elo hinzuzufügen. Standardmäßig wird nach Namensanfang gesucht. Mit * als Präfix kann auch innerhalb des Namens gesucht werden.",
          badges: ["DSB", "FIDE"],
        },
        {
          title: "Sortierung & Nummerierung",
          content:
            "Spieler können nach verschiedenen Kriterien umsortiert und neu nummeriert werden (z. B. nach Wertungszahl, Name oder Setzliste). Die Sortieranzeige lässt sich umstellen: nationale Wertung, internationale Wertung, beide oder Maximum.",
          badges: ["Resort", "Renumber"],
        },
        {
          title: "Massenimport",
          content:
            "Importieren Sie Spielerlisten aus CSV- oder Textdateien. Die Zuordnung zu Spalten erfolgt flexibel.",
          badges: ["Bulk Import"],
        },
      ],
    },
    {
      id: "wertungslisten",
      title: "Wertungslisten",
      items: [
        {
          title: "FIDE-Listen",
          content:
            "Importieren Sie die offiziellen FIDE-Wertungslisten für Standard, Rapid und Blitz. Die Listen werden im System gespeichert und bei der Spielersuche und Elo-Zuordnung verwendet.",
          badges: ["FIDE Standard", "FIDE Rapid", "FIDE Blitz"],
        },
        {
          title: "Nationale Listen",
          content:
            "Importieren Sie nationale Wertungslisten (z. B. DWZ). Diese werden ebenfalls für die Spielersuche und Wertungszuordnung genutzt.",
          badges: ["National"],
        },
      ],
    },
    {
      id: "wertungs-pflege",
      title: "Wertungs-Pflege im laufenden Turnier",
      items: [
        {
          title: "Eingefrorene Start-Wertung (Tournament-DWZ)",
          content:
            "Beim Auslosen von Runde 1 schreibt das System die aktuelle DWZ und Elo jedes Spielers in die Snapshot-Felder ratingNationalAtStart / ratingInternationalAtStart. Auslosung, FIDE-konforme Feinwertungen und die DSB-Turnierauswertung lesen anschließend ausschließlich diesen Snapshot — eine spätere Listen-Aktualisierung kann Pairings oder Tabellen also nicht rückwirkend verändern.",
          badges: ["atStart", "Frozen"],
        },
        {
          title: "Wertungsliste mitten im Turnier nachladen",
          content:
            "Halbjährige Vereinsmeisterschaften erhielten früher eine 409-Sperre, sobald Runde 1 lief. Diese Sperre ist aufgehoben: Sie können die DWZ-/Elo-Liste auch mitten im Turnier nachladen. Nur die Live-Wertung wird aktualisiert; die atStart-Werte bleiben unangetastet, jede Änderung landet als TournamentAuditEvent (RATING_UPDATED_VIA_LIST) im Audit-Log.",
          badges: ["DWZ-Sync", "Audit"],
        },
        {
          title: "Manueller Spieler-Edit",
          content:
            "Auch direkte Edits über 'Spieler bearbeiten' greifen jetzt mitten im Turnier: nationale und internationale Wertung lassen sich anpassen, atStart bleibt erhalten. Im Bearbeiten-Dialog weist ein Info-Banner explizit darauf hin. Jede manuelle Änderung wird als RATING_UPDATED_MANUALLY protokolliert.",
          badges: ["Audit"],
        },
        {
          title: "Doppelspalten & Sortier-Warnchip",
          content:
            "Die Spielertabelle zeigt zwei Spalten — Start und aktuell — mit Delta-Indikator. Sortieren Sie nach aktueller Wertung, erscheint ein bernsteinfarbener Chip mit dem Hinweis, dass diese Sortierung nicht FIDE-konform ist. In der Rangliste steht die aktuelle Wertung inline neben der eingefrorenen, sobald sie auseinanderlaufen.",
          badges: ["Dual-Display", "Warnchip"],
        },
        {
          title: "Setzliste neu erzeugen — Gefahrenzone",
          content:
            "Vor Runde 1 funktioniert /players/resort wie gewohnt. Mitten im Turnier verlangt die Aktion eine Slug-Bestätigung (publicSlug eintippen) — eine bewusste Hürde, weil eine Re-Seedung Brett- und Farbverteilung der bereits gespielten Runden indirekt beeinflussen kann. Bei zeitplangebundenen Formaten (Round Robin, RR Team, WAM, Knockout, Knockout Team) lehnt das System die Aktion komplett mit 409 ab — ein eingebauter Fail-Safe-Helper (lib/resort-policy) stellt sicher, dass neue Tournament-Typen standardmäßig BLOCKED sind, sodass ein vergessener Fall keine Bracket-Korruption auslösen kann.",
          badges: ["Slug-Confirm", "Fail-Safe", "Audit"],
        },
      ],
    },
    {
      id: "auslosungsmodule",
      title: "Auslosungsmodule (Pairing Engines)",
      items: [
        {
          title: "bbpPairings",
          content:
            "Das Standard-Auslosungsmodul. Implementiert das offizielle FIDE Dutch System (FIDE Handbook C.04). Wird als externe Binary ausgeführt und über TRF-Dateien angesteuert. Empfohlen für alle FIDE-gewerteten Turniere.",
          badges: ["FIDE Dutch", "Standard"],
        },
        {
          title: "JaVaFo",
          content:
            "Alternatives Auslosungsmodul. Kann als Fallback verwendet werden, falls bbpPairings nicht verfügbar ist.",
          badges: ["Alternativ"],
        },
      ],
    },
    {
      id: "feinwertungen-system",
      title: "Feinwertungssystem",
      items: [
        {
          title: "Konfiguration",
          content:
            "Unter 'Tiebreaks' im Turnier-Setup können Sie die Feinwertungen in der gewünschten Reihenfolge festlegen. Die Reihenfolge bestimmt die Priorität bei Gleichstand.",
        },
        {
          title: "Individuelle Feinwertungen (25+)",
          content:
            "Punkte, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progressive Score, FIDE Fine, Direkte Begegnung, Brettpunkte, Wertungssumme der Gegner, Wertungsdurchschnitt der Gegner, Performance, Playoff-Punkte, Spielpunkte + Qualifikation, Meiste Partien mit Schwarz, Anzahl Siege, Koya-System, Manuell, Arranz-System, Spiele absteigend, Rekursive Ratingperformance, Durchschnittliche rekursive Performance, Ratingperformance ohne 2, Buchholz-Summe variabel, Ergebnisse in derselben Punktgruppe.",
        },
        {
          title: "Mannschafts-Feinwertungen",
          content:
            "Für Mannschaftsturniere: Mannschafts-Brettpunkte, Mannschafts-Spielpunkte, Mannschafts-Buchholz, Mannschafts-Sonneborn-Berger, Mannschafts-Direkte Begegnung.",
          badges: ["Team"],
        },
      ],
    },
    {
      id: "runden-verwaltung",
      title: "Rundenverwaltung",
      items: [
        {
          title: "Runden anlegen & Auslosen",
          content:
            "Erstellen Sie neue Runden und lassen Sie die Paarungen automatisch vom Auslosungsmodul generieren. Die Auslosung berücksichtigt Punkte, Farbverteilung und Regelvorgaben. Ein Rundenturnier kann beliebig viele Durchläufe haben; die Einstellungen zeigen, wie viele Runden das ergibt. 'Tischzettel drucken' druckt je Paarung einen Zettel zum Ausschneiden, mit einer Zeile je Partie für das Ergebnis.",
        },
        {
          title: "Ergebnisse eintragen",
          content:
            "Tragen Sie Ergebnisse direkt auf der Paarungsseite ein: Weiß gewinnt, Schwarz gewinnt, Remis, kampflos (Forfeit), Bye (1, ½ oder 0 Punkte), Doppelkampflos oder Nicht gespielt.",
        },
        {
          title: "Runde abschließen & wieder öffnen",
          content:
            "Schließen Sie eine Runde ab, um die nächste auslosen zu können. Falls nötig, können Sie eine abgeschlossene Runde wieder öffnen, um Ergebnisse zu korrigieren.",
        },
        {
          title: "Paarungen neu generieren",
          content:
            "Falls eine Auslosung fehlerhaft ist, kann sie komplett neu generiert werden. Achtung: Bereits eingetragene Ergebnisse gehen dabei verloren.",
        },
        {
          title: "Rest automatisch paaren",
          content:
            "Schweizer System: Paaren Sie im Paarungseditor zunächst einige Bretter von Hand (z. B. in einer mit 'Manuell auslosen' erstellten Runde) und klicken Sie dann auf 'Rest automatisch paaren'. Alle vollständigen Bretter bleiben unverändert; das Auslosungsprogramm paart alle übrigen Spieler nach den üblichen Regeln (verbotene Paarungen, Vereinsschutz, Beschleunigung). Beantragte spielfreie Runden werden berücksichtigt, bei ungerader Anzahl vergibt das Programm das Freilos. Ungespeicherte Änderungen werden vorher gespeichert.",
        },
        {
          title: "Rundenausschlüsse",
          content:
            "Einzelne Spieler können von bestimmten Runden ausgeschlossen werden (z. B. bei Abwesenheit). Sie erhalten dann ein spielfreies Los oder werden nicht gepaart.",
          badges: ["Exclusions"],
        },
        {
          title: "Rundenplanung",
          content:
            "Plane Datum und Uhrzeit für jede Runde. Die Zeiten werden auf der öffentlichen Turnierseite und in der Turnierübersicht angezeigt.",
          badges: ["Schedule"],
        },
      ],
    },
    {
      id: "ergebnis-eingabe-modi",
      title: "Ergebnis-Eingabemodi",
      items: [
        {
          title: "Schiedsrichter bestätigt (Arbiter Approve)",
          content:
            "Spieler reichen Ergebnisse ein, der Schiedsrichter überprüft und bestätigt sie. Der sicherste Modus für offizielle Turniere.",
          badges: ["Empfohlen"],
        },
        {
          title: "Beide bestätigen (Both Confirm)",
          content:
            "Beide Spieler müssen das Ergebnis bestätigen. Bei Widersprüchen wird ein Streitfall erstellt, den der Schiedsrichter entscheidet.",
        },
        {
          title: "Direkteingabe (Direct Submit)",
          content:
            "Das gemeldete Ergebnis wird sofort übernommen. Geeignet für informelle Turniere oder vereinsinterne Veranstaltungen.",
        },
        {
          title: "Ergebniseinreichungen verwalten",
          content:
            "Unter 'Result Submissions' sehen Sie alle eingereichten Ergebnisse, Bestätigungen und Streitfälle. Streitfälle können vom Schiedsrichter direkt entschieden werden.",
        },
      ],
    },
    {
      id: "mannschaftsturniere",
      title: "Mannschaftsturniere",
      items: [
        {
          title: "Mannschaftsverwaltung",
          content:
            "Erstellen Sie Mannschaften und ordnen Sie Spieler zu. Die Brettrangfolge (Board Order) bestimmt, welcher Spieler an welchem Brett spielt.",
          badges: ["Swiss Team", "RR Team"],
        },
        {
          title: "Brettpaarungen",
          content:
            "Bei Mannschaftskämpfen werden die Bretter innerhalb der Mannschaftspaarung automatisch zugeordnet. Die Ergebnisse werden sowohl pro Brett als auch als Mannschaftsergebnis (Brettpunkte und Mannschaftspunkte) erfasst.",
        },
        {
          title: "Mannschaftswertung",
          content:
            "Die Mannschaftswertung kann nach Mannschaftspunkten (2/1/0 oder 3/1/0) und Brettpunkten sortiert werden. Eigene Mannschafts-Feinwertungen (Buchholz, Sonneborn-Berger, Direkte Begegnung) stehen zur Verfügung.",
        },
      ],
    },
    {
      id: "kategorien-preise",
      title: "Kategorien & Preise",
      items: [
        {
          title: "Alterskategorien (Jugend)",
          content:
            "Erstellen Sie Alterskategorien für Jugendwertungen (z. B. U8, U10, U12). Spieler werden anhand ihres Geburtsjahrs automatisch zugeordnet.",
          badges: ["AGE"],
        },
        {
          title: "Alterskategorien (Senioren)",
          content:
            "Für Seniorenwertungen (z. B. Ü50, Ü65) können Sie Mindestalter-Kategorien einrichten.",
          badges: ["AGE_MIN"],
        },
        {
          title: "Wertungskategorien",
          content:
            "Gruppiere Spieler nach Wertungszahlbereichen (z. B. U1400, U1800) für separate Kategorie-Ranglisten.",
          badges: ["RATING"],
        },
        {
          title: "Klassenstufen-Kategorien",
          content:
            "Für Schulschachturniere gruppieren Sie Spieler nach Klassenstufe (z. B. Klassen 1–4 oder 5–7): Eine Klassenstufen-Kategorie umfasst einen Bereich von der niedrigsten bis zur höchsten Klassenstufe (bis 13). Spieler werden anhand der bei ihnen eingetragenen Klassenstufe zugeordnet (z. B. 5, 5a, Kl. 5 oder ein Bereich wie 3/4); wer keine erkennbare Klassenstufe hat, gehört zu keiner Klassenstufen-Kategorie.",
          badges: ["GRADE"],
        },
        {
          title: "Preiskonfiguration",
          content:
            "Definieren Sie Preise pro Platz der Gesamtwertung — den Betrag und wie sich gleichplatzierte Spieler ihn teilen; die Preisliste vergibt sie (ein K.-o.-Turnier nach seinem Turnierbaum, ein mehrstufiges Turnier nach seiner Endwertung). Kategoriepreise: Unter 'Kategoriepreise' bekommt jede Kategorie (Reiter Kategorien) ihren 1., 2., … Preis; er geht an die Besten der Kategorie in derselben Rangliste und wird nicht geteilt (die Wertung entscheidet). 'Keine Doppelpreise' (Standard): Ein Spieler erhält nur einen Preis, den höheren, bei gleichem Betrag den Platzpreis; der andere Preis geht an den Nächsten. 'Rundung auf ganze Einheiten' rundet geteilte Preise ab und gibt die übrigen Euro einzeln an die besser Platzierten. In Mannschaftsturnieren gibt es keine Kategoriepreise.",
        },
      ],
    },
    {
      id: "anmeldungs-verwaltung",
      title: "Anmeldungsverwaltung",
      items: [
        {
          title: "Online-Anmeldungen verwalten",
          content:
            "Unter 'Registrations' sehen Sie alle eingegangenen Online-Anmeldungen und wer sie eingetragen hat. Sie können sie einzeln oder per Sammelaktion genehmigen oder ablehnen. Ein Hinweis steht dort, wenn eine FIDE-ID nicht geprüft werden konnte oder der Name leicht von der FIDE-Liste abweicht.",
          badges: ["Approve", "Reject", "Bulk"],
        },
        {
          title: "Anmeldung aktivieren/deaktivieren",
          content:
            "Bei neuen Turnieren ist die Selbstanmeldung eingeschaltet; das Formular steht direkt auf der öffentlichen Turnierseite. In den Einstellungen unter 'Self-Service' schalten Sie sie aus, setzen eine Höchstzahl an Spielern und legen Pflichtangaben fest: gültige FIDE-ID, Verein, Geburtsjahr, Föderation. Eine verlangte FIDE-ID muss in der importierten FIDE-Liste stehen und zum Namen passen. Sie selbst können Spieler auch ohne diese Angaben eintragen. Sobald das Turnier läuft, ist die Selbstanmeldung geschlossen.",
        },
      ],
    },
    {
      id: "veroeffentlichung",
      title: "Veröffentlichung",
      items: [
        {
          title: "Turnier veröffentlichen",
          content:
            "Mit dem Schalter 'Veröffentlicht' machen Sie Ihr Turnier öffentlich sichtbar. Solange ein Turnier nicht veröffentlicht ist, ist es nur für eingeloggte Benutzer mit Zugriff sichtbar.",
        },
        {
          title: "Öffentlicher Slug",
          content:
            "Vergeben Sie einen lesbaren Slug für eine schöne URL (z. B. /public/tournaments/vereinsmeisterschaft-2026). Ohne Slug wird die interne ID verwendet.",
        },
        {
          title: "Was wird öffentlich?",
          content:
            "Tabelle, Paarungen, Kreuztabelle, Spielerliste, Rundenplanung. Optional auch die Online-Anmeldung und das Spieler-Portal.",
        },
        {
          title: "Push-Benachrichtigungen für Spieler",
          content:
            "Spieler, Eltern und Trainer können sich auf der öffentlichen Turnierseite über 'Benachrichtigen' melden lassen, wenn eine Runde gepaart ist. Sie müssen nichts tun: Es gibt keinen Veröffentlichungsschritt, die Nachrichten gehen Sekunden nach dem Speichern der Runde raus. Die Paarungsvorschau sendet nichts; nicht veröffentlichte Turniere und Testkopien senden nie etwas. Ändern Sie Paarungen, bekommen nur die betroffenen Spieler eine 'geändert'-Nachricht; löschen Sie eine Runde, erhalten ihre Spieler 'zurückgezogen'. Wer folgt, sehen Sie nicht — die Anmeldungen sind anonym. Nach dem Wiederherstellen einer Sicherung müssen sich alle neu anmelden. Der Button erscheint nur, wenn der Betreiber Push eingerichtet hat.",
        },
      ],
    },
    {
      id: "berichte-exporte",
      title: "Berichte & Exporte",
      items: [
        {
          title: "Kreuztabelle",
          content:
            "Erstellen Sie druckfertige Kreuztabellen mit allen Ergebnissen. Ideal für Aushänge am Spielort und für Vereinswebseiten.",
        },
        {
          title: "Statistiken",
          content:
            "Turnierstatistiken mit Übersicht über Ergebnisverteilung, Wertungsentwicklung und weitere Kennzahlen. Ein Klick auf einen Spielernamen öffnet dessen Statistik mit Siegen, Remis, Niederlagen, Farben, Gegnerschnitt, Performance und allen Partien. Bei mehrstufigen Turnieren zählen alle Stufen zusammen.",
        },
        {
          title: "Eigene Berichtslayouts",
          content:
            "Erstellen Sie und speichern Sie eigene Spaltenlayouts für Berichte. Wählen Sie, welche Spalten (Name, Verein, Wertung, Punkte, Feinwertungen etc.) in welcher Reihenfolge angezeigt werden.",
          badges: ["Custom Layouts"],
        },
        {
          title: "Excel-Export",
          content:
            "Exportieren Sie Spielerlisten, Tabellen und Ergebnisse als Excel-Datei.",
        },
      ],
    },
    {
      id: "kiosk-einrichten",
      title: "Kiosk einrichten (Spielsaal-Anzeige)",
      items: [
        {
          title: "Setup-Seite",
          content:
            "Unter /public/kiosk/<slug>/setup gibt es ein öffentliches Formular zum Bau der Kiosk-URL: Häkchen für Ansichten (Paarungen, Tabelle, letzte Ergebnisse, Kreuztabelle, KO-Baum, Mannschaftstabelle), Rotation an/aus, Intervall (5–600 s), eigener Titel, externe URLs zum Einblenden. Klick auf 'Kiosk starten' öffnet die URL in einem neuen Tab, der direkt im Vollbild laufen kann.",
          badges: ["Setup", "Stateless"],
        },
        {
          title: "URL-Parameter",
          content:
            "Die Konfiguration steckt komplett in Query-Parametern, kein DB-Eintrag nötig. Beispiel: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Sie können eine URL pro TV speichern (z. B. Halle A: Paarungen + Tabelle, Halle B: KO-Baum + Sponsoren-iFrame).",
          badges: ["Query-Params"],
        },
        {
          title: "Spieler-Ergebniseingabe (submit=1)",
          content:
            "Bei Einzelturnieren können Sie mit submit=1 die Tap-to-Search-Eingabe aktivieren. Spieler tippen ihren Namen, sehen ihre Paarung und melden das Ergebnis. Die Meldung erscheint im /tournaments/<id>/results-Inbox mit einem 'Kiosk'-Badge und wartet auf Ihre Freigabe. Mannschaftsturniere bleiben am Kiosk lesend.",
          badges: ["Tap-to-Submit", "Pending"],
        },
        {
          title: "Externe Webseiten einblenden",
          content:
            "Sie können beliebige Webseiten zwischen den Turnier-Ansichten rotieren lassen (Sponsorenseiten, Zeitpläne, Föderationen). Die Seite wird als iFrame eingebettet — manche Seiten blockieren das per X-Frame-Options/CSP, das fällt dann sichtbar auf.",
        },
        {
          title: "Aktualisierung",
          content:
            "Die Kiosk-Ansicht pollt die Daten alle 'interval' Sekunden im Hintergrund. Neue Paarungen und Ergebnisse erscheinen automatisch ohne Refresh.",
        },
      ],
    },
    {
      id: "dwz-trf-export",
      title: "DWZ-, TRF- & SWT-Export",
      items: [
        {
          title: "DWZ-Export (Wertungsportal-XML)",
          content:
            "Exportieren Sie das Turnier als DWZ-Turnierdatei (Schema DSB_DWZ_TournamentReport 2.5) für die Meldung an das Wertungsportal des Deutschen Schachbundes. Die Datei enthält alle Spielerdaten und Partien im offiziellen Format und steht für alle Turnierarten zur Verfügung.",
          badges: ["DSB", "Wertungsportal"],
        },
        {
          title: "TRF-Export",
          content:
            "Exportieren Sie im TRF-Format (Tournament Report File) für die FIDE-Wertungsberechnung. Standardformat für internationale Turniere.",
          badges: ["FIDE", "TRF"],
        },
        {
          title: "SWT-Export (SwissChess, experimentell)",
          content:
            "Exportieren Sie das Turnier als SwissChess-.SWT-Datei, um es in SwissChess fortzuführen oder von dort einzureichen: Einzel- und Mannschaftsturniere im Schweizer System und Rundenturniere; ein WAM wird als ZIP mit einer .SWT-Datei je Gruppe heruntergeladen, eine Stufen-Pipeline bietet eine Datei je Schweizer- oder Rundenturnier-Stufe. K.-o.-Turniere werden nicht exportiert. Der Export ist experimentell: Er ist bisher nur durch erneuten Import geprüft, noch nicht in SwissChess selbst. Vor dem Download zeigt ein Dialog, was gekürzt oder weggelassen wurde — öffnen Sie die Datei in SwissChess und prüfen Sie Listen, Kreuztabelle und Ergebnisse, bevor Sie sich darauf verlassen.",
          badges: ["SwissChess", "SWT"],
        },
      ],
    },
    {
      id: "backup-werkzeuge",
      title: "Backup & Werkzeuge",
      items: [
        {
          title: "Turnier-Backup",
          content:
            "Erstellen Sie ein vollständiges Backup Ihres Turniers als Datei. Enthält alle Spieler, Runden, Paarungen und Ergebnisse.",
        },
        {
          title: "Turnier duplizieren",
          content:
            "Erstellen Sie eine Kopie eines bestehenden Turniers mit allen Einstellungen und Spielern, aber ohne Runden. Ideal für wiederkehrende Turniere. Eine Testkopie kann auch die Runden und Ergebnisse übernehmen — zum Ausprobieren, ohne das Original anzufassen.",
        },
        {
          title: "Turnierformat umwandeln",
          content:
            "Wandeln Sie ein Turnier in ein anderes Format seiner Familie um — Einzel oder Mannschaft (z. B. Swiss → Round Robin). Vor Runde 1 wird das ganze Turnier umgewandelt. Nach gespielten Runden bleiben diese erhalten und die nächste Runde wird mit dem neuen System gepaart; ein K.-o.-System wird nach einem Cut als neue Stufe angehängt. Nicht mögliche Umwandlungen (z. B. aus einem K.-o.-Turnier heraus oder in WAM) werden mit Erklärung und Ausweg abgelehnt.",
        },
        {
          title: "Turnier aufteilen",
          content:
            "Teilen Sie ein Turnier in mehrere Turniere auf — z. B. nach Kategorien oder Gruppen. Nützlich bei Turnieren mit separaten Wertungsklassen.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "wam-turniere",
      title: "WAM-Turniere",
      items: [
        {
          title: "Gruppen zuweisen",
          content:
            "Unter 'Gruppen einteilen' legen Sie die Gruppengröße fest (Standard 4). Geht die Zahl nicht auf, weichen nur die letzten Gruppen ab: 22 Spieler ergeben 4, 4, 4, 4, 3, 3. Gruppe 1 ist die stärkste. Spieler desselben Vereins werden getrennt, wenn dafür niemand um mehr als eine Gruppe wechseln muss; was sich nicht vermeiden lässt, ist markiert. Die Vorschau zeigt jeden Wechsel, und Sie können Spieler vor dem Speichern von Hand verschieben. Mit dem Elo-Boost stufen Sie einen Spieler für die Einteilung höher ein, etwa bei veralteter Wertungszahl. Er ändert keine angezeigte Zahl und ist nur für die Turnierleitung sichtbar.",
          badges: ["Serpentine", "Sequenziell", "Zufällig"],
        },
        {
          title: "Ablauf",
          content:
            "Ein WAM läuft in Phasen: Gruppen zuweisen → Gruppenrunden → optional eine K.-o.-Stufe → Endrang. In den Einstellungen wählen Sie die Spielform der Gruppen: Rundenturnier (der ganze Spielplan auf einmal) oder K.-o. in Gruppen (ein kleiner Baum je Gruppe, Runde für Runde). Nach der ersten Auslosung steht die Spielform fest. Die anschließende K.-o.-Phase ist eine eigene Stufe mit eigenen Paarungen, Ergebnissen und eigenem Tabellen-Reiter.",
        },
        {
          title: "Gruppen-Tabelle",
          content:
            "Jede Gruppe hat eine eigene Tabelle mit Punkten und Feinwertungen. Auf der öffentlichen Turnierseite werden alle Gruppen-Tabellen nebeneinander dargestellt; die Endrangliste fügt sie nach den festgelegten Regeln zusammen. Über Paarungen, Rangliste und Kreuztabelle wählen Sie eine Gruppe oder alle. Die Wahl bleibt beim Wechsel der Seite erhalten und steht in der Adresse, Sie können den Link also weitergeben. 'Gruppenzettel' druckt je Gruppe eine A4-Seite mit leerer Kreuztabelle und den Paarungen nach Runden, auf Wunsch mit den bisherigen Ergebnissen.",
        },
        {
          title: "K.-o.-Phase im WAM",
          content:
            "Sind die Gruppenrunden gespielt, wandeln Sie das WAM in der Übersicht in ein K.-o.-Turnier um; noch nicht gespielte Gruppenrunden werden nach Ihrer Bestätigung gelöscht. Aus jeder Gruppe kommen gleich viele Spieler weiter (höchstens so viele, wie die kleinste Gruppe aktive Spieler hat), die Gruppensieger zuerst und über die Gruppen hinweg gesetzt: Bei zwei Gruppen spielt A1 gegen B2 und B1 gegen A2. Bei einer geraden Gruppenzahl treffen in der ersten K.-o.-Runde nie zwei Spieler derselben Gruppe aufeinander, bei einer ungeraden kann das vorkommen. Das Bracket wird wie jedes K.-o.-Turnier gepaart (einfaches oder doppeltes K.-o.); die übrigen Spieler stehen in der Endrangliste nach ihrem Gruppenplatz. Sollen mehrere Endrunden folgen, nehmen Sie stattdessen den Reiter 'Stufen'.",
        },
      ],
    },
    {
      id: "knockout-turniere",
      title: "K.-o.-Turniere",
      items: [
        {
          title: "Setzung & Bracket-Erzeugung",
          content:
            "Beim Knockout legen Sie die Setzungs-Methode fest (nach Wertung, zufällig oder manuell). Daraus wird der Bracket-Baum erzeugt — bei nicht-runden Teilnehmerzahlen werden Freilose in Runde 1 gesetzt. Auch Mannschafts-K.-o. (KNOCKOUT_TEAM) wird unterstützt.",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "Vorrücken & Folge-Runden",
          content:
            "Nach jeder Runde rücken die Sieger automatisch in die nächste Runde des Brackets vor. Bei Mannschafts-K.-o. zählt das Mannschaftsergebnis (Brettsumme oder Mannschaftspunkte je nach Konfiguration) für das Vorrücken.",
        },
        {
          title: "Spiel um Platz 3",
          content:
            "Optional kann ein Spiel um Platz 3 zwischen den Halbfinal-Verlierern aktiviert werden. Es wird parallel zum Finale ausgelost und in die Endrangliste übernommen.",
          badges: ["Optional"],
        },
      ],
    },
    {
      id: "mitarbeiter-berechtigungen",
      title: "Mitarbeiter & Berechtigungen",
      items: [
        {
          title: "Mitarbeiter einladen",
          content:
            "Sie können andere Schiedsrichter als Mitarbeiter zu Ihrem Turnier einladen. Im Turnier-Setup sehen Sie eine Liste der Mitarbeiter mit Rollen-Badges. Die Suche unterstützt Pagination, damit auch in großen Verbänden alle Schiedsrichter gefunden werden.",
          badges: ["Collaborators"],
        },
        {
          title: "Berechtigung FULL",
          content:
            "Mit der Berechtigung FULL kann der Mitarbeiter alles tun, was Sie selbst können: Turnier-Einstellungen ändern, Feinwertungen konfigurieren, weitere Mitarbeiter einladen.",
          badges: ["FULL"],
        },
        {
          title: "Berechtigung OPERATIONS",
          content:
            "Mit OPERATIONS darf der Mitarbeiter den laufenden Turnierbetrieb übernehmen — Runden auslosen, Ergebnisse eintragen, Spieler hinzufügen, Anmeldungen verwalten, Check-In abnehmen — aber keine grundlegenden Turnier-Einstellungen ändern. Ideal für Hilfsschiedsrichter am Spieltag.",
          badges: ["OPERATIONS"],
        },
      ],
    },
    {
      id: "swt-import-aktualisieren",
      title: "SwissChess-Datei importieren und aktualisieren",
      items: [
        {
          title: "Welche Datei?",
          content:
            "Die Turnierdatei (.SWT), wie SwissChess sie im Turnierordner speichert — nicht die .SWK-, .TMP- oder .BAK-Datei. Eine Rundensicherung (.R01, .R02, …) funktioniert, wenn sie in .SWT umbenannt wird. Einzelturniere im Schweizer System und Rundenturniere, Mannschafts-Schweizer-System und Mannschafts-Rundenturniere; keine K.-o.-Dateien; höchstens 2 MiB. Dateien von SwissChess 8 sind bekannt; eine Datei eines anderen Aufbaus wird mit Erklärung abgelehnt (was gefunden wurde, wo — Runde, Brett, Spieler —, welche Datei erwartet wird und was zu tun ist), nie falsch gelesen.",
          badges: ["SwissChess", "SWT"],
        },
        {
          title: "Turnier aus der Datei aktualisieren",
          content:
            "Wer das Turnier in SwissChess führt, lädt nach jeder Auslosung oder Ergebniseingabe die .SWT-Datei mit 'Aus SWT aktualisieren' (Turnierübersicht oder über den Paarungen) hoch: Das Turnier wird zum Spiegel der Datei. Vor dem Schreiben zeigt der Dialog jede Änderung — wiedererkannte, hinzugefügte, entfernte, zurückgezogene Spieler, geänderte Runden und Ergebnisse. Die Spieler werden einzeln zugeordnet: FIDE-ID, DSB-Personenkennziffer (PKZ), ZPS und Mitgliedsnummer, Name mit Geburtsdatum, eindeutiger Name — nie geraten. Wiedererkannte Spieler behalten ihre Profilverknüpfung, ihren Check-in und ihre Anmeldung; die Turniereinstellungen (Name, Feinwertungen, Sichtbarkeit, Veranstaltung) bleiben. Vorher wird eine Sicherung 'Vor SWT-Aktualisierung' gespeichert, die alles zurückholt.",
          badges: ["SwissChess", "Spiegel"],
        },
        {
          title: "Wann die Aktualisierung ablehnt oder nachfragt",
          content:
            "Abgelehnt (nichts wird geändert, die Meldung nennt die Zeilen): zwei gleichnamige Spieler ohne FIDE-ID, PKZ oder Geburtsdatum, dieselbe ID zweimal, zwei gleichnamige Mannschaften, eine Datei anderer Art (Einzel statt Mannschaft, andere Brettzahl), ein K.-o.-, WAM- oder mehrstufiges Turnier. Nachgefragt (einmal bestätigen): die erste Aktualisierung eines nicht aus der Datei angelegten Turniers, ein beendetes Turnier, eine Datei, in der nur wenige Spieler wiedererkannt werden, eine Datei, die älter ist als der Stand hier, und das Entfernen von Spielern mit Konto, Anmeldung oder Check-in. Tipp: Geben Sie den Spielern in SwissChess eine FIDE-ID, PKZ oder ein Geburtsdatum — dann werden sie bei jedem Hochladen sicher wiedererkannt.",
          badges: ["Erklärt"],
        },
      ],
    },
    {
      id: "trf-import-turnier",
      title: "Turnier aus TRF-Datei importieren",
      items: [
        {
          title: "FIDE-TRF-Import",
          content:
            "Über den TRF-Import-Dialog können Sie ein komplettes Turnier aus einer FIDE-TRF-Datei (Tournament Report File) anlegen — inklusive Spieler, Runden, Paarungen und Ergebnissen. Praktisch, um ein in einer anderen Software begonnenes Turnier weiterzuführen oder ein Archiv-Turnier zu Auswertungszwecken zu importieren. SwissChess-.SWT-Dateien lassen sich auch direkt mit 'SWT importieren' auf der Turnierliste importieren: Einzel- und Mannschaftsturniere im Schweizer System und Rundenturniere (eine WAM-Gruppendatei wird als Rundenturnier importiert), keine K.-o.-Turniere; die Feinwertungen werden nicht aus der Datei übernommen, die Mannschaftswertung wird aus der Datei gelesen, sofern dort angegeben, sonst gelten Mannschaftspunkte 2-1-0.",
          badges: ["FIDE", "TRF", "Import"],
        },
        {
          title: "Status wird aus den Runden abgeleitet",
          content:
            "Importierte Turniere bekommen den korrekten Status statt immer 'SETUP': alle Runden gespielt → COMPLETED, einige → IN_PROGRESS, keine → SETUP. Fehlt das Enddatum bei einem abgeschlossenen Turnier, wird es aus dem Startdatum gefüllt — sonst verschwinden TRF-Importe sonst still aus der öffentlichen Übersicht.",
          badges: ["Auto-Status"],
        },
        {
          title: "Deutsche Datumsformate (DD.MM.YYYY)",
          content:
            "Der Importer erkennt jetzt auch das deutsche Punktformat 'DD.MM.YYYY', wie es Swiss-Chess in seinen TRF-Dateien schreibt — nicht nur ISO-Datum.",
          badges: ["Swiss-Chess"],
        },
      ],
    },
    {
      id: "schiedsrichter-profil",
      title: "Öffentliches Schiedsrichter-Profil",
      items: [
        {
          title: "Profilseite /public/arbiters/…",
          content:
            "Optional können Sie sich eine öffentliche Schiedsrichter-Profilseite einrichten: Übersicht über Ihre geleiteten Turniere (filterbar, paginiert), Statistiken, Branding und Social-Links. Sichtbarkeit ist standardmäßig privat — Sie aktivieren sie bewusst in /account/profile.",
          badges: ["Opt-In"],
        },
        {
          title: "TRF-Aliase beanspruchen",
          content:
            "Aus TRF-Importen werden Hauptschiedsrichter-Namen als ArbiterAlias-Einträge gesammelt — in jeder Schreibweise. Sie können diese Aliase in Ihrem Profil beanspruchen; alle Turniere mit passendem Alias werden dann zusammengeführt und zeigen Sie als Leiter an.",
          badges: ["Hybrid Identity"],
        },
        {
          title: "Stub-Seiten für nicht beanspruchte Namen",
          content:
            "Auch nicht beanspruchte Aliase haben eine schlanke öffentliche Stub-Seite mit 'Profil beanspruchen'-CTA. So bleibt das System auch ohne aktiv geführte Profile lesbar.",
        },
        {
          title: "Profil-Einstellungen (/account/profile)",
          content:
            "In /account/profile pflegen Sie Sichtbarkeit, Slug, Identität, Branding (Logo, Akzentfarbe), Social-Links und die Liste Ihrer ArbiterAliase. Slugs sind eindeutig — Konflikte werden mit 409 'slugTaken' gemeldet.",
        },
        {
          title: "Öffentliche APIs & Feeds",
          content:
            "Pro Schiedsrichter werden öffentliche APIs (Turniere, Statistik) sowie iCal- und RSS-Feeds bereitgestellt. So lässt sich das Profil in Vereins-Websites oder Kalender einbinden.",
          badges: ["iCal", "RSS"],
        },
      ],
    },
    {
      id: "gefahrenzone",
      title: "Gefahrenzone (Reset & Löschen)",
      items: [
        {
          title: "Wer darf was?",
          content:
            "Reset und Löschen stehen am Ende der /edit-Seite und sind nur für den Eigentümer (OWNER) sichtbar — Mitarbeiter mit FULL können sie nicht auslösen. Beide Aktionen erfordern, dass Sie den Slug exakt eintippen; der Server prüft den Slug erneut, bevor er handelt.",
          badges: ["OWNER-only", "Slug-Confirm"],
        },
        {
          title: "Reset: Spielbetrieb verwerfen",
          content:
            "Reset legt zuerst ein Auto-Backup an und verwirft dann transaktional alle Runden (mit kaskadierenden Paarungen, Brettpaarungen, Ausschlüssen, Ergebnis-Einreichungen), Forbidden-Pairs, Anmeldungen, Check-Ins und Magic-Link-Tokens. Spieler, Mannschaften, Mitglieder und alle Konfigurationen bleiben erhalten. Status fällt auf SETUP zurück.",
          badges: ["Reset", "Backup"],
        },
        {
          title: "Löschen: alles weg",
          content:
            "Löschen entfernt das Turnier komplett. Bevor Sie den Lösch-Button bestätigen können, laden Sie ein Backup als JSON herunter — TournamentBackup hängt am Turnier und wäre sonst mitkaskadiert. Im Dialog steht eine konkrete Auswirkungs-Übersicht ('7 Runden, 224 Partien, 64 Spieler werden gelöscht').",
          badges: ["Delete"],
        },
        {
          title: "Warnung bei deaktiviertem Auto-Backup",
          content:
            "Ist das Auto-Backup ausgeschaltet, weist der Reset-Dialog explizit darauf hin — Sie können trotzdem fortfahren, haben die Entscheidung dann aber bewusst getroffen.",
        },
      ],
    },
    {
      id: "stufen-pipeline",
      title: "Mehrstufige Turniere: Pipeline bauen",
      items: [
        {
          title: "Was ist eine Stufe?",
          content:
            "Ein Turnier kann aus mehreren aufeinanderfolgenden Stufen bestehen — etwa Schweizer Vorrunde, danach K.-o.-Endrunde. Es bleibt ein einziges Turnier mit einer öffentlichen Adresse; Runden, Paarungen und Tabellen hängen jeweils an ihrer Stufe. Klassische Turniere ändern sich dadurch nicht: Sie haben intern genau eine Stufe. Maximal sind acht Stufen möglich.",
          badges: ["1 Turnier", "max. 8 Stufen"],
        },
        {
          title: "Pipeline im Assistenten anlegen",
          content:
            "Im Assistenten öffnen Sie unter 'Modus und Stufen' den Bereich 'Weitere Stufen' und legen dort Gruppen, Endrunden und die Regeln fest. Bei jedem bestehenden Turnier geht das auf der Seite 'Stufen'. Alle Stufen gehören zu einem Turnier mit einer Adresse; Rundenzahl, Formate, Bedenkzeit und Feinwertung einer Endrunde ändern Sie, bis ihre erste Runde existiert. Mehrere Endrunden können gleichzeitig laufen. Unter 'Wer kommt wohin' ordnen Sie Plätze zu, auch 'bis zum Ende' oder 'nur die besten', etwa alle Gruppenersten und die 10 besten Zweiten. Verglichen wird der Anteil der erreichten an den möglichen Punkten, deshalb dürfen die Gruppen verschieden groß sein; bei Gleichstand losen Sie oder entscheiden von Hand. Lücken und Überschneidungen werden gemeldet. Ist die Vorrunde beendet, prüfen Sie die Vorschau und klicken auf 'Teilnehmer übernehmen'. Plätze, die Sie nicht nennen, scheiden aus. Auch ein Schweizer System kann in Gruppen gespielt werden: Jede Gruppe wird für sich ausgelost und hat ihre eigene Tabelle.",
          badges: ["Assistent"],
        },
        {
          title: "Vorlagen",
          content:
            "Die Pipeline innerhalb eines einzigen Turniers legen Sie nur noch über die API oder den MCP-Zugang an, bestehende laufen unverändert weiter. Dafür gibt es drei Vorlagen: 'Vorrunde + Endrunde' (Schweizer System als Qualifikation, danach K.o.), 'Gruppen + K.o.' (Rundenturniere in Gruppen, die Gruppenbesten ziehen ins K.o. ein) und 'Platzierungsturnier' (Schweizer System, danach ein Bracket, das jeden Platz ausspielt).",
          badges: ["3 Vorlagen"],
        },
        {
          title: "Vorschlagsassistent",
          content:
            "Zu einer erwarteten Teilnehmer- oder Mannschaftszahl, optional mit den verfügbaren Runden als Budget, schlagen API und MCP-Zugang passende Aufteilungen vor, z. B. 'x Runden Schweizer System, dann K.o. mit den Top n'.",
        },
        {
          title: "Systeme pro Stufe",
          content:
            "Je Stufe wählbar: Schweizer System, Rundenturnier (optional in 2 bis 26 Gruppen, optional als Doppelrunde), K.-o.-System, Platzierungsbracket sowie die Mannschaftsvarianten Schweizer System, Rundenturnier und K.o. für Mannschaften. Regeln: Mannschafts- und Einzelstufen dürfen nicht direkt aufeinander folgen, ein Platzierungsbracket kann nicht die erste Stufe sein und ist derzeit nur für Einzelturniere möglich. WAM ist hier nicht wählbar: Ein WAM-Turnier bekommt seine K.-o.-Stufe, indem Sie es nach den Gruppenrunden in ein K.-o.-Turnier umwandeln (siehe WAM-Turniere).",
          badges: ["Einzel", "Mannschaft"],
        },
        {
          title: "Übergangsregel je Stufe",
          content:
            "Jede Stufe außer der letzten braucht eine Übergangsregel: wie viele aufsteigen ('Top K', mindestens 2, bzw. 'Top K pro Gruppe', mindestens 1 je Gruppe) und wie sie in der nächsten Stufe gesetzt werden — 'Platzierung übernehmen', 'Gruppen kreuzen (Schlangensystem)', 'Feste Setzliste' oder 'Manuell beim Abschluss'. Eine in Gruppen aufgeteilte Stufe muss 'Top K pro Gruppe' verwenden. Eine K.-o.-Stufe nimmt jede Aufsteigerzahl: Die oberen Setzplätze bekommen Freilose bis zur nächsten Zweierpotenz. Nur ein Platzierungsbracket mit 'Abbrechen und melden' braucht eine Zweierpotenz — außer bei der Gleichstandsregel 'Alle Gleichstehenden steigen auf'.",
          badges: ["Top K", "Setzung"],
        },
        {
          title: "Pipeline nur vor der ersten Runde änderbar",
          content:
            "Stufen lassen sich anlegen, umsortieren und löschen, solange das Turnier in der Einrichtung ist und noch keine Runde erzeugt wurde; danach ist die Pipeline gesperrt. Das Paarungssystem einer bestehenden Stufe ist grundsätzlich unveränderlich, und die letzte verbleibende Stufe kann nicht gelöscht werden.",
          badges: ["Setup-Sperre"],
        },
      ],
    },
    {
      id: "stufen-uebergang",
      title: "Mehrstufige Turniere: Stufenwechsel & Endstand",
      items: [
        {
          title: "Stufen-Stepper",
          content:
            "Auf der Paarungsseite zeigt ein Stepper alle Stufen mit Status (Ausstehend, Läuft, Abgeschlossen), Rundenzahl und einem Stichkampf-Abzeichen. Runden werden immer nur in der laufenden Stufe erzeugt; auf den Reitern der übrigen Stufen sind die Erzeugen-Schaltflächen ausgeblendet.",
        },
        {
          title: "Aufsteiger bestätigen",
          content:
            "Ist eine Stufe ausgespielt, erscheint 'Stufe abschließen → Aufstieg prüfen'. Der Dialog zeigt die Tabelle mit der Schnittkante, die Aufsteiger und Ausgeschiedenen, die entscheidende Feinwertung sowie die Setzliste bzw. die erste Runde der nächsten Stufe. Erst nach 'Aufstieg bestätigen' lässt sich die nächste Runde erzeugen. Ändert sich die Tabelle in der Zwischenzeit, wird die Vorschau neu geladen und muss erneut bestätigt werden.",
          badges: ["Vorschau", "Bestätigung"],
        },
        {
          title: "Gleichstand an der Schnittkante",
          content:
            "Drei konfigurierbare Regeln: 'Feinwertung entscheidet' (Voreinstellung — sind auch alle Feinwertungen gleich, wählen Sie die Aufsteiger selbst aus), 'Stichkampf' (eine Stichkampf-Stufe wird eingeschoben) und 'Alle Gleichstehenden steigen auf' (das Bracket wird mit Freilosen auf die nächste Zweierpotenz erweitert). Zurückgezogene Teilnehmer steigen nie auf; die nächsten aktiven rücken nach, und der Dialog weist darauf hin.",
          badges: ["Feinwertung", "Stichkampf", "Alle auf"],
        },
        {
          title: "Stichkampf (Playoff-Stufe)",
          content:
            "Ein Stichkampf mit genau zwei Beteiligten wird als K.-o.-Stufe erzeugt und fällt bei Remis in die konfigurierte K.-o.-Stechkampf-Kette; ab drei Beteiligten entsteht ein einfaches Rundenturnier. Die bereits feststehenden Aufsteiger werden sofort in die nächste Stufe geschrieben, die Stichkampf-Sieger später angehängt. Sind mehrere Gruppen gleichzeitig an ihrer Grenze punktgleich, ist nur die manuelle Festlegung möglich; Mannschafts-Stichkämpfe gehen nur mit genau zwei Mannschaften.",
          badges: ["2 = K.o.", "3+ = Rundenturnier"],
        },
        {
          title: "Manuell festlegen, wiedereröffnen, protokollieren",
          content:
            "Im Dialog können Sie die Aufsteiger manuell festlegen; weicht die Auswahl von der berechneten Reihenfolge ab, wird das bestätigt und mit Ihrem Namen protokolliert. 'Stufe wiedereröffnen' nimmt einen Abschluss zurück — die bestätigten Aufsteiger werden verworfen und die nächste Stufe verliert ihren Teilnehmerkreis. Das geht nur, solange die nächste Stufe (bzw. ein eingeschobener Stichkampf) noch keine Runden hat. Beides erscheint im Aktivitätsprotokoll als 'Stufe abgeschlossen' / 'Stufe wieder geöffnet'.",
          badges: ["Audit", "Reopen"],
        },
        {
          title: "Platzierungsrunde",
          content:
            "Ein Platzierungsbracket spielt jeden Platz aus statt nur den Sieger: Verlierer spielen um die unteren Plätze weiter, die Runden heißen 'Platzierungsrunde n' und die Begegnungen tragen Bezeichnungen wie 'Spiel um Platz 5'. Es braucht eine Teilnehmerzahl als Zweierpotenz — im Builder wählen Sie zwischen 'Mit Freilosen auffüllen' und 'Abbrechen und melden'. Freilose gehen an die oberen Setzplätze.",
        },
        {
          title: "Stufen-Ansichten, Endstand & Exporte",
          content:
            "Öffentliche Turnierseite, Paarungen und Kreuztabelle bekommen eine Stufen-Reiterleiste; für eine K.-o.-Stufe wird statt der Kreuztabelle der Wettkampfbaum gezeigt. Nach Abschluss der letzten Stufe erscheint der Reiter 'Endstand', der alle Stufen zusammenfasst: Wer weiter kam, steht vor allen früher Ausgeschiedenen. Der Excel-Export schreibt ein Blatt je Stufe plus 'Gesamtwertung' (mit Zwischenstand-Hinweis, solange das Turnier läuft). TRF16 kann nur eine Stufe je Datei abbilden — auf der Turnier-Übersicht steht deshalb ein TRF-Knopf je exportierbarer Stufe (nur Schweizer- und Rundenturnier-Stufen, keine K.-o.-, Platzierungs- oder Stichkampf-Stufen). Der DWZ-Export umfasst dagegen das ganze Turnier über alle Stufen hinweg.",
          badges: ["Excel", "TRF16", "DWZ"],
        },
      ],
    },
    {
      id: "knockout-varianten",
      title: "K.-o.-Varianten: Doppel-K.o. & Stechkampf",
      items: [
        {
          title: "Einfaches und doppeltes K.-o.-System",
          content:
            "Unter 'K.O.-Einstellungen' wählen Sie das Turnierformat: 'Einfache K.O.-Runde' oder 'Doppelte K.O.-Runde'. Im Doppel-K.o. wechselt ein Verlierer aus dem Upper Bracket in das Lower Bracket und scheidet erst mit der nächsten Niederlage aus; beide Brackets werden gleichzeitig gespielt, und Verlierer werden so verteilt, dass Wiederholungen möglichst spät vorkommen. Ist 'Alle starten im Upper Bracket' ausgeschaltet, starten die schlechter Gesetzten direkt im Lower Bracket. Sie geben an, wie viele oben und wie viele unten beginnen (zum Beispiel 4 und 8); ohne Zahlen ist es je die Hälfte. Freilose und die Aufteilung sehen und ändern Sie vor Runde 1 auf der Paarungsseite. Für Mannschafts-K.-o. ist Doppel-K.o. noch nicht verfügbar — die Einstellung lässt sich zwar speichern, das Erzeugen von Runde 1 wird dann aber abgelehnt.",
          badges: ["Single", "Double", "Team: nur Single"],
        },
        {
          title: "Rückspiel im Grand Final",
          content:
            "Nur beim Doppel-K.o.: Ausgeschaltet entscheidet ein Match, auch wenn der Sieger aus dem Lower Bracket kommt. Eingeschaltet folgt ein zweites, entscheidendes Match, falls der Spieler aus dem Lower Bracket das erste gewinnt. Endet ein Finale remis, muss der Sieger manuell bestimmt werden.",
          badges: ["Ein Match", "Rückspiel"],
        },
        {
          title: "Stechkampf bei Remis",
          content:
            "Vier Modi: 'Manuell' (der Schiedsrichter wählt den Sieger), 'Nur Armageddon', 'Blitz-Stechen → Armageddon' und die 'FIDE-Kette: Schnell → Blitz → Armageddon'. Schnell- und Blitz-Stufen umfassen je zwei Partien, Armageddon eine. Armageddon ist asymmetrisch: Weiß muss gewinnen, ein Remis zählt als Sieg für Schwarz — deshalb endet die Kette dort immer. Bedenkzeiten für Schnell, Blitz und Armageddon (Weiß/Schwarz) stellen Sie daneben ein.",
          badges: ["MANUAL", "ARMAGEDDON", "BLITZ", "FIDE"],
        },
        {
          title: "Ablauf einer Stechkampf-Runde",
          content:
            "Beim Erzeugen der nächsten Runde legt das System für die unentschiedenen Begegnungen eine eigene Stechkampf-Runde an — nur mit den betroffenen Paarungen und mit der Bezeichnung der Stufe (Schnellschach-Stechkampf, Blitz-Stechkampf, Armageddon). Diese Runde wird gespielt, dann erzeugen Sie die nächste Runde erneut. Bei Mannschaften werden im Schnell- und Blitz-Stechen alle Bretter wiederholt, im Armageddon nur Brett 1; den Remis-Vorteil hat die Gastmannschaft. Bei Einzelturnieren entsteht sie von selbst, sobald ein Match nach seinen Partien ausgeglichen ist; Weiß im Armageddon legen Sie im Match-Fenster fest.",
        },
        {
          title: "Unentschiedene Begegnungen manuell auflösen",
          content:
            "Im Modus 'Manuell' — oder wenn die Kette erschöpft ist — meldet das System, dass mindestens ein Match unentschieden endete. Im Dialog 'Unentschiedene K.-o.-Matches auflösen' wählen Sie je Begegnung den Sieger und erzeugen damit die nächste Runde. Die Entscheidung wird protokolliert und lässt sich durch eine erneute Auswahl überschreiben.",
        },
        {
          title: "Was nach Runde 1 gesperrt ist",
          content:
            "Sobald die erste Runde ausgelost ist, sind Turnierformat, Partien pro Begegnung, Setzmethode und beim Doppel-K.o. der Start im Upper Bracket und das Rückspiel im Grand Final gesperrt (HTTP 409); Stechkampf-Modus und Bedenkzeiten bleiben änderbar. Die manuelle Setzliste per Drag-and-drop steht nur bei Einzel-K.-o. mit Setzmethode 'Manuell' und vor der ersten Runde zur Verfügung. In einer mehrstufigen Pipeline setzt eine K.-o.-Stufe die Aufsteiger nach ihrer Übergangs-Setzung — die Setzmethode des Turniers spielt dort keine Rolle.",
          badges: ["Lock", "409"],
        },
        {
          title: "Ansichten & Rundenbezeichnungen",
          content:
            "Auf der Paarungsseite können Sie zwischen 'Turnierbaum' und 'Rundenliste' umschalten; im Doppel-K.o. steht das Upper Bracket über dem Lower Bracket und das Grand Final ganz rechts; gleichzeitig gespielte Runden beider Brackets teilen sich einen Reiter. Öffentlich gibt es den Turnierbaum unter /public/tournaments/<slug>/bracket. Rundenbezeichnungen werden abgeleitet: Finale, Halbfinale, Viertelfinale, sonst 'Runde der 16/32/…', im Doppel-K.o. 'Upper R n', 'Upper-Finale', 'Lower R n', 'Lower-Finale' und 'Grand Final', dazu 'Spiel um Platz 3'.",
        },
      ],
    },
    {
      id: "dwz-auswertung",
      title: "DWZ: Liste, Vorschau & Auswertung",
      items: [
        {
          title: "Woher die DWZ-Liste kommt",
          content:
            "Die DWZ-Liste wird nicht hochgeladen, sondern automatisch über die REST-Schnittstelle des DSB-Wertungsportals synchronisiert. Auf /rating-lists erscheint die DWZ-Liste mit Zeitraum, Spielerzahl und Importdatum; einen Hochladen- oder Neu-synchronisieren-Knopf gibt es dort nur für die FIDE-Listen.",
          badges: ["REST", "Sync-only"],
        },
        {
          title: "Täglicher Abgleich",
          content:
            "Der DWZ-Sync läuft täglich um 03:00 Uhr und beim Serverstart, falls die vorhandene Liste älter als sieben Tage ist. Haben sich die Daten des Wertungsportals seit dem letzten Import nicht geändert, wird der Import übersprungen — eine scheinbar 'nicht aktualisierte' Liste ist also meist korrekt. Ein erzwungener Neuimport läuft nur über 'DWZ-Synchronisation starten' im Admin-Bereich. Jeder Lauf erzeugt einen Job-Eintrag; DWZ- und FIDE-Importe sperren sich gegenseitig aus, damit der Server nicht zwei große Importe gleichzeitig stemmen muss.",
          badges: ["Täglich 03:00", "Skip-if-unchanged"],
        },
        {
          title: "DWZ-Vorschau im Turnier",
          content:
            "Die Spalte 'DWZ-Vorschau' schätzt nach jeder Runde die neue DWZ nach DSB-Wertungsordnung (Entwicklungskoeffizient mit Jugend-Beschleunigung unter 20 Jahren und Bremsung unter DWZ 1300 bei negativem Ergebnis). Kampflose Partien und Freilose bleiben unberücksichtigt. Ungewertete Spieler bekommen eine Erst-DWZ erst nach mindestens fünf Partien gegen DWZ-Spieler. Grundlage sind die zum Turnierstart eingefrorenen Wertungen. Die Vorschau ist ausdrücklich inoffiziell — maßgeblich ist die DSB-Auswertung.",
          badges: ["Inoffiziell", "Erst-DWZ ab 5 Partien"],
        },
        {
          title: "Der DWZ-Index zählt mit",
          content:
            "Die DWZ wird als 'Wertung - Index' angezeigt (z. B. 1900 - 65). Der Index steuert die Obergrenze der Wertungsänderung; er kommt automatisch aus der DWZ-Liste. Bei einem von Hand angelegten Spieler ohne Index rechnet die Vorschau mit der Obergrenze für etablierte Spieler statt mit der sehr engen Anfänger-Grenze. Eine DWZ von 0 bedeutet 'keine nationale Wertung' — DSB-Mitglieder ohne DWZ stehen so in der Liste.",
        },
        {
          title: "DWZ-Auswertungsdatei erzeugen",
          content:
            "'DWZ exportieren' auf der Turnier-Übersicht erzeugt die XML-Datei für das Wertungsportal (Schema DSB_DWZ_TournamentReport 2.5), für alle Turnierarten. Enthalten sind nur abgeschlossene Runden; K.-o.-Stechkampf-Runden (Schnell, Blitz, Armageddon) bleiben ausgeschlossen, Stichkampf-Stufen dagegen enthalten. Mannschaftsturniere werden Brett für Brett als Einzelpartien gemeldet. Die Turnier-Kennung bleibt über Wiederholungs-Exporte hinweg stabil, damit Korrekturmeldungen zugeordnet werden können.",
          badges: ["Schema 2.5", "Wertungsportal"],
        },
        {
          title: "Was der Export verlangt",
          content:
            "Fehlen Pflichtangaben, bricht der Export mit einer konkreten Mängelliste ab statt eine unbrauchbare Datei zu erzeugen: Spielort, Bedenkzeit, Startdatum, gültige Rundenzahl, mindestens zwei Teilnehmer, mindestens eine wertbare Partie sowie Geburtsjahr und eindeutige Startnummer bei jedem Spieler. Die Meldung nennt die betroffenen Spieler namentlich — Angaben ergänzen und erneut exportieren.",
          badges: ["Vorabprüfung"],
        },
        {
          title: "Öffentliche DSB-Spielersuche",
          content:
            "Die Suche in der DWZ-Liste steht auch ohne Anmeldung zur Verfügung (Selbstanmeldung, Spielersuche): mindestens zwei Zeichen, pro IP auf 30 Anfragen je Minute begrenzt. Ein DSB-Spieler hat je Verein einen Datensatz — maßgeblich ist der aktive; danach richtet sich auch der angezeigte Verein.",
        },
      ],
    },
    {
      id: "turnier-assistent",
      title: "Assistent & Expertenmodus",
      items: [
        {
          title: "Geführter Assistent",
          content:
            "Neue Turniere legen Sie unter /tournaments/new in fünf Schritten an: Grunddaten, Modus und Stufen, Formate und Gewichtung, Anmeldung, Zusammenfassung. Für ein einfaches Turnier genügen Name, Modus und Runden; alles Weitere ist eingeklappt. Unter 'Formate und Gewichtung' können Sie mehrere Formate einschalten, je Begegnung oder in Abschnitten von Runden. 'Automatisch fair' gibt jedem Format dasselbe Gewicht. Falsche Angaben werden sofort genannt, und beim Zurückgehen bleibt alles erhalten. Die Zusammenfassung zeigt den ganzen Ablauf; dort können Sie das Turnier auch als Entwurf speichern.",
          badges: ["5 Schritte"],
        },
        {
          title: "Rundenvorschlag",
          content:
            "Tragen Sie die erwartete Teilnehmerzahl ein, schlägt der Assistent eine Rundenzahl vor (z. B. 5 Runden bis 8 Teilnehmer, 7 bis 32, 9 bis 64). Die Zahl dient nur dem Vorschlag und wird nicht gespeichert. Bei Rundenturnieren und K.-o.-Turnieren wird die Rundenzahl ohnehin aus der Teilnehmerliste berechnet.",
        },
        {
          title: "Expertenmodus",
          content:
            "Über 'Zum Expertenmodus wechseln' bekommen Sie unter /tournaments/new/expert dasselbe Formular wie in den Turnier-Einstellungen — alle Reiter auf einer Seite, ohne Schritt-für-Schritt-Führung. Gespeichert wird über denselben Weg, es gibt also keine Unterschiede im Ergebnis.",
          badges: ["Alle Reiter"],
        },
      ],
    },
    {
      id: "live-uebertragung",
      title: "Live-Übertragung der Partien",
      items: [
        {
          title: "Drei Quellen",
          content:
            "Im Reiter 'Übertragung' richten Sie eine Live-Quelle ein: 'PGN-URL' (eine laufend aktualisierte PGN-Datei, wie sie DGT LiveChess, LiveChess Cloud oder Lichess-Übertragungen bereitstellen), 'PGN-Upload' (Datei bis 2 MB, erneutes Hochladen ersetzt die vorherigen Partien) oder 'DGT LiveChess' (direkte Verbindung zum LiveChess-Server im Saalnetz, mit 'Verbindung testen'). Das Abfrageintervall ist einstellbar.",
          badges: ["PGN-URL", "PGN-Upload", "DGT"],
        },
        {
          title: "Relay für Cloud-Installationen",
          content:
            "Läuft OpenPairing in der Cloud, kommt der Server nicht ins Saal-Netzwerk. Dann starten Sie auf dem Turnier-Laptop das mitgelieferte Relay-Skript (scripts/broadcast-relay.ts) mit LiveChess-Adresse, Ingest-URL und dem beim Anlegen der Quelle angezeigten Token; es schiebt die Partien nach außen.",
          badges: ["Relay", "Token"],
        },
        {
          title: "Zuordnung zu Paarungen",
          content:
            "Partien werden den Paarungen in dieser Reihenfolge zugeordnet: manuelle Zuordnung, danach die Brettnummer aus der PGN (mit einstellbarem Brettnummern-Versatz), zuletzt der Namensabgleich. Bleibt es mehrdeutig, wird die Partie als 'Nicht zugeordnet' markiert und nie geraten — Sie ordnen sie im Dialog selbst zu.",
          badges: ["Versatz", "Manuell"],
        },
        {
          title: "Ergebnisse aus der Übertragung",
          content:
            "Optional schlägt die Übertragung Ergebnisse vor ('Ergebnisse aus der Übertragung vorschlagen'). Die Vorschläge landen in derselben Warteschlange wie Spielermeldungen und werden nie automatisch übernommen — die Freigabe bleibt bei Ihnen.",
          badges: ["Opt-in"],
        },
        {
          title: "Öffentliche Partienseite",
          content:
            "Zuschauer sehen die Bretter unter /public/tournaments/<slug>/games: Diagramm, Uhren, Ergebnis und ein Partie-Betrachter zum Durchklicken der Züge; laufende Partien stehen oben, die Seite aktualisiert sich selbst. Die PGN der Runde oder des ganzen Turniers lässt sich herunterladen. Chess960-Partien werden korrekt gelesen.",
          badges: ["PGN-Download"],
        },
      ],
    },
    {
      id: "medien-beschreibung",
      title: "Bilder, Fotos & Turniertext",
      items: [
        {
          title: "Banner & Fotogalerie",
          content:
            "Im Reiter 'Medien' laden Sie ein Banner für den Kopf der öffentlichen Turnierseite und bis zu 20 Galerie-Fotos hoch (je max. 5 MB, JPEG/PNG/WebP; sie werden serverseitig verkleinert und als WebP gespeichert). Die Reihenfolge ändern Sie per Ziehen, Bildunterschriften sind optional.",
          badges: ["max. 20 Fotos", "5 MB"],
        },
        {
          title: "Fotos von Spielern freigeben",
          content:
            "Spieler können über das Portal eigene Fotos beisteuern. Sie erscheinen erst nach Ihrer Freigabe unter 'Warten auf Freigabe'; öffentlich sichtbar sind ausschließlich freigegebene Galerie-Bilder. Bildunterschriften werden serverseitig von HTML befreit.",
          badges: ["Moderation"],
        },
        {
          title: "Turnierbeschreibung",
          content:
            "Der Reiter 'Beschreibung' enthält einen Rich-Text-Editor (Überschriften, Listen, Zitate, Links, Tabellen) für einen frei gestaltbaren Turniertext, der auf der öffentlichen Seite erscheint. Der Text lässt sich zweisprachig pflegen (Deutsch/Englisch).",
        },
        {
          title: "Ausschreibung importieren",
          content:
            "Statt abzutippen können Sie eine bestehende Ausschreibung als .docx, .odt, .pdf oder .rtf hochladen (max. 10 MB). Der Text wird umgewandelt und bleibt danach im Editor bearbeitbar; Bilder werden dabei nicht übernommen. Vor dem Speichern prüfen — der Import ersetzt den bisherigen Text.",
          badges: ["docx", "odt", "pdf", "rtf"],
        },
      ],
    },
    {
      id: "protokoll-streitfaelle",
      title: "Aktivitätsprotokoll & Streitfälle",
      items: [
        {
          title: "Verlauf des Turniers",
          content:
            "Der Reiter 'Verlauf' protokolliert jede Änderung am Turnier — von der Auslosung über Ergebniskorrekturen bis zum Stufenabschluss. Filtern können Sie nach Schweregrad (Info, Hinweis, Kritisch), Urheber (Schiedsrichter, System, Spieler im Portal), Bezug und Zeitraum; zu jedem Eintrag lässt sich der Vorher/Nachher-Vergleich aufklappen. Der Eigentümer kann das Protokoll als CSV exportieren.",
          badges: ["Filter", "Diff", "CSV"],
        },
        {
          title: "Öffentlicher Verlauf",
          content:
            "Ein Teil der Ereignisse erscheint zusätzlich unter /public/tournaments/<slug>/activity. Personenbezogene Felder (E-Mail, Telefon, Geburtsdatum, Adresse, Mitglieds- und FIDE-Nummern) werden dabei entfernt; interne Ereignisse bleiben ganz privat.",
          badges: ["Redigiert"],
        },
        {
          title: "Ergebnis-Streitfälle",
          content:
            "Ficht ein Spieler ein bestätigtes Ergebnis an, entsteht ein Streitfall. Unter /tournaments/<id>/disputes sehen Sie alle Fälle mit Runde, Beteiligten, beanspruchtem Ergebnis, Begründung und Status (offen, gelöst, abgelehnt). Die Seite ist derzeit nicht in der Reiterleiste verlinkt und wird direkt über die Adresse aufgerufen. Beim Auflösen kann ein korrigiertes Ergebnis mitgegeben werden — es wird in Paarung, Brettergebnis und Rundenstand zurückgeschrieben und protokolliert.",
          badges: ["offen", "gelöst", "abgelehnt"],
        },
      ],
    },
    {
      id: "sicherungen-wiederherstellen",
      title: "Sicherungen, Wiederherstellung & Import",
      items: [
        {
          title: "Automatische Sicherungspunkte",
          content:
            "Vor riskanten Schritten legt das System selbsttätig eine Sicherung an. Der Auslöser steht in der Liste: Paarungsgenerierung, Paarung neu generiert, Paarung bearbeitet, Ergebnis überschrieben, Rundenlöschung, Massenimport Spieler, Typkonvertierung, Vor Wiederherstellung — dazu 'Manuell' für selbst erstellte Punkte.",
          badges: ["Auto", "Manuell"],
        },
        {
          title: "Wiederherstellen & herunterladen",
          content:
            "Im Reiter 'Sicherungen' können Sie jeden Punkt herunterladen, löschen oder wiederherstellen. Beim Wiederherstellen werden alle aktuellen Turnierdaten durch die der Sicherung ersetzt — der Dialog weist darauf hin, dass das nicht rückgängig zu machen ist; vorher wird automatisch ein Punkt 'Vor Wiederherstellung' angelegt.",
        },
        {
          title: "Turnier aus einer Sicherungsdatei anlegen",
          content:
            "Auf der Turnierliste steht 'Backup importieren': Aus einer JSON-Sicherungsdatei wird ein neues Turnier erzeugt — praktisch, um ein Turnier von einer anderen Installation zu übernehmen oder ein Archiv wieder lesbar zu machen.",
          badges: ["JSON"],
        },
        {
          title: "Von einer TRF-URL importieren",
          content:
            "'Von URL importieren' lädt eine FIDE-TRF-Datei direkt von einer öffentlichen Adresse (z. B. ein Lichess-Swiss-TRF-Export oder ein von SwissChess, JaVaFo oder bbpPairings erzeugter Link) und legt daraus ein neues Turnier mit Spielern, Runden und Ergebnissen an. Es werden nur TRF-Dateien akzeptiert; interne Adressen sind gesperrt, Größe und Dauer sind begrenzt.",
          badges: ["TRF", "URL"],
        },
      ],
    },
    {
      id: "chess960-turniere",
      title: "Chess960 (Fischer-Random)",
      items: [
        {
          title: "Aktivieren & Modus wählen",
          content:
            "Mit dem Schalter 'Chess960 (Fischer-Random)' beginnen alle Partien mit einer ausgelosten Startstellung; Auslosung, Paarungen und Wertung bleiben unverändert. Der Startstellungs-Modus legt fest, wie oft neu ausgelost wird: eine Stellung für das ganze Turnier, eine pro Runde (üblich) oder eine pro Partie bzw. Brett.",
          badges: ["Turnier", "Runde", "Partie"],
        },
        {
          title: "Stellungsnummern",
          content:
            "Stellungen werden als Scharnagl-Nummer 0 bis 959 geführt; Nummer 518 ist die klassische Grundstellung. Für den Modus 'eine Stellung für das ganze Turnier' können Sie eine feste Nummer vorgeben; bleibt das Feld leer, wird zu Runde 1 zufällig ausgelost.",
        },
        {
          title: "Ändern & neu auslosen",
          content:
            "Über 'Stellung ändern' können Sie eine Runde oder eine einzelne Partie auf eine andere Nummer setzen, eine gültige Chess960-FEN eingeben, neu auslosen oder alle Partien einer Runde neu auslosen; die FEN lässt sich für Bretter und Anzeigen kopieren. Der Chess960-Schalter selbst ist nach dem Auslosen der ersten Runde gesperrt — Stellungen pro Runde bleiben trotzdem änderbar.",
          badges: ["FEN", "Neu auslosen"],
        },
      ],
    },
    {
      id: "arbiter-werkzeuge",
      title: "Weitere Werkzeuge im Turnieralltag",
      items: [
        {
          title: "Check-In-Dashboard & QR",
          content:
            "Ist der Check-In aktiviert, zählt das Dashboard eingecheckte, ausstehende und gesamte Spieler und zeigt die Methode je Eintrag. Mit 'QR-Code scannen' checken Sie Spieler über die Kamera ein (die Codes sind signiert und werden serverseitig geprüft). 'Abwesende inaktiv setzen' markiert alle nicht eingecheckten Spieler auf einen Schlag als inaktiv, sodass sie nicht gepaart werden.",
          badges: ["QR", "Abwesende"],
        },
        {
          title: "Checkliste vor der Auslosung",
          content:
            "Auf der Paarungsseite öffnet 'Checkliste' eine Übersicht je Spieler mit Punktestand, Farbverlauf über alle Runden, bisherigen Gegnern samt deren Punkten und dem Gleiter-Status (auf- oder abgestiegen). Das ist die klassische Kontrolle, bevor eine Auslosung veröffentlicht wird.",
          badges: ["Farben", "Gleiter"],
        },
        {
          title: "Zeitplan automatisch füllen",
          content:
            "Im Reiter 'Zeitplan' füllen Sie mit 'Automatisch ausfüllen' alle Rundentermine aus Startdatum, Startzeit und Intervall (täglich, alle 2 Tage, wöchentlich oder frei in Stunden). Einzelne Termine lassen sich danach überschreiben; 'Leeren' setzt alles zurück.",
        },
        {
          title: "Spieler in ein Schwester-Turnier verschieben",
          content:
            "Hat sich jemand in der falschen Gruppe angemeldet, verschieben Sie ihn mit 'Verschieben' in ein anderes Turnier derselben Veranstaltung. Das geht nur, solange in beiden Turnieren noch keine Runde läuft; Startnummer, Brettzuordnung und die eingefrorene Start-Wertung werden im Zielturnier neu gesetzt, der Vorgang wird protokolliert.",
          badges: ["nur vor Runde 1", "gleiches Event"],
        },
      ],
    },
    {
      id: "vor-runde-1-und-ux",
      title: "Vor Runde 1 & weitere UX-Hilfen",
      items: [
        {
          title: "Sortierwarnung vor Runde 1",
          content:
            "Bevor Runde 1 ausgelost wird, prüft das System, ob die Teilnehmer nach Wertung sortiert sind (bei Mannschaften zusätzlich die Brettrangfolge). Sind die Reihen falsch, erscheint eine Warnung mit der konkreten Liste der betroffenen Spieler/Bretter — zusätzlich ploppt ein hörbarer Toast auf, damit das Signal nicht untergeht, falls der Dialog übersehen wird. Sie können die Auslosung trotzdem starten oder zuerst korrekt sortieren.",
          badges: ["Pre-R1", "Toast"],
        },
        {
          title: "Erklärungen in den Turnier-Einstellungen",
          content:
            "Die Konfigurationsmasken für Feinwertungen, Kategorien und Preise enthalten direkt im Formular kurze Erklärtexte zu jedem Begriff. So müssen Sie für selten verwendete Optionen nicht extra das Handbuch öffnen.",
          badges: ["Tooltips"],
        },
        {
          title: "Feinwertungen mit zwei Nachkommastellen",
          content:
            "Tabellen-Feinwertungen werden konsequent mit zwei Nachkommastellen angezeigt (z. B. 12,50 statt 12.5). Das vermeidet Verwechslungen mit Punkten und passt zu DSB-Auswertungen.",
        },
        {
          title: "Anmeldung nur mit Einladung",
          content:
            "Im Turnier-Setup können Sie 'Nur mit Einladung' aktivieren. Das System erzeugt einen geheimen Anmelde-Token; die Anmeldeseite ist nur über die URL mit Token erreichbar. So bleibt das Turnier öffentlich sichtbar, aber die Teilnahme kontrolliert.",
          badges: ["Nur mit Einladung"],
        },
      ],
    },
  ],
  adminSection: [
    {
      id: "admin-uebersicht",
      title: "Admin-Bereich Übersicht",
      items: [
        {
          title: "Zugriff über /admin",
          content:
            "Benutzer mit der Rolle ADMIN oder SUPER_ADMIN sehen unter /admin einen eigenen Bereich mit drei Tabs: Jobs, System und Benutzer. Alle anderen Konten werden auf /tournaments umgeleitet.",
          badges: ["ADMIN", "SUPER_ADMIN"],
        },
        {
          title: "Rollen & Berechtigungen",
          content:
            "Ein Konto für alles: Jedes Konto kann mitspielen und eigene Turniere anlegen. Die Rechte gelten je Turnier: Wer es anlegt, ist die Turnierleitung und kann weitere Konten als Schiedsrichter hinzufügen; nur diese ändern Ergebnisse und Paarungen. Darüber stehen zwei Verwaltungsrollen: ADMIN (alle Turniere/Events/Wertungslisten, Benutzerverwaltung für Konten ohne Adminrechte) und SUPER_ADMIN (zusätzlich Beförderung in den Admin-Bereich, Zugriff auf /api/admin/system und destruktive Jobs wie Backup-Purge). Nur ein vorhandener SUPER_ADMIN kann jemanden zum ADMIN oder SUPER_ADMIN befördern.",
          badges: ["ADMIN", "SUPER_ADMIN"],
        },
      ],
    },
    {
      id: "admin-impersonation",
      title: "Stellvertretung (Impersonation)",
      items: [
        {
          title: "Als Benutzer einloggen",
          content:
            "Im Benutzer-Tab können Sie als ADMIN gezielt einen anderen Benutzer impersonieren — nützlich für Support und Reproduktion gemeldeter Probleme. Der Original-Admin bleibt im Hintergrund verknüpft.",
          badges: ["Support"],
        },
        {
          title: "Banner & Sicherheit",
          content:
            "Während einer aktiven Stellvertretung zeigt jede Seite ein Banner mit dem Namen des impersonierten Benutzers und dem Original-Admin. Das Banner sitzt im normalen Dokument-Fluss (nicht sticky), damit es die Navigation nicht überlappt.",
        },
        {
          title: "Stellvertretung beenden",
          content:
            "POST /api/auth/end-impersonation beendet die Sitzung und stellt das Original-Konto wieder her. Anonyme Aufrufer bekommen 401, eingeloggte ohne aktive Stellvertretung 400 — saubere Statuscodes für Monitoring.",
          badges: ["401 vs 400"],
        },
      ],
    },
    {
      id: "admin-benutzer",
      title: "Benutzerverwaltung",
      items: [
        {
          title: "Benutzer auflisten & anlegen",
          content:
            "Der Tab 'Benutzer' zeigt alle Konten mit E-Mail, Rolle und Erstelldatum. Über 'Neu anlegen' können Sie einen Benutzer mit temporärem Passwort erstellen — das Passwort wird einmalig angezeigt.",
        },
        {
          title: "Rolle ändern",
          content:
            "Per Klick ändern Sie die Rolle eines Benutzers. Der initiale System-Admin (Bootstrap-Konto) ist gegen versehentliche Herabstufung geschützt — er behält seine Adminrechte.",
          badges: ["Bootstrap-Schutz"],
        },
        {
          title: "Passwort zurücksetzen",
          content:
            "Mit 'Passwort zurücksetzen' wird für den Benutzer ein neues temporäres Passwort generiert. Der Benutzer wird beim nächsten Login zur Änderung aufgefordert.",
        },
        {
          title: "Benutzer löschen",
          content:
            "Beim Löschen werden auch alle vom Benutzer angelegten Turniere unbrauchbar (Datenbank-Cascade gemäß Schema). Verwenden Sie die Funktion mit Bedacht.",
        },
      ],
    },
    {
      id: "admin-jobs",
      title: "Jobs & manuelle Trigger",
      items: [
        {
          title: "Jobs ausführen",
          content:
            "Im Tab 'Jobs' können Sie drei Hintergrundjobs manuell starten: DWZ-Sync (Wertungsliste neu laden), DB-Backup (PostgreSQL-Dump) und Backup-Purge (alte Backups gemäß Aufbewahrungsregel löschen). Jeder Start erzeugt einen JobRun-Eintrag.",
          badges: ["DWZ", "DB-Backup", "Purge"],
        },
        {
          title: "Live-Ausgabe (SSE)",
          content:
            "Während ein Job läuft, wird die Ausgabe per Server-Sent-Events live in den Browser gestreamt. Sie sehen Fortschritt, Fehler und Endstatus, ohne die Seite neu laden zu müssen.",
        },
        {
          title: "Job-Verlauf",
          content:
            "Alle JobRuns bleiben mit Start-/End-Zeitpunkt, Dauer, Exit-Status und Output-Snippet in der Datenbank. So können Sie im Nachhinein prüfen, ob z. B. der nächtliche Backup-Cron erfolgreich war.",
        },
        {
          title: "DWZ-Force-Resync",
          content:
            "Der manuelle DWZ-Sync ignoriert Caching-Heuristiken und importiert die DSB-Liste komplett neu. Nutzlich, wenn nach einem Listenwechsel veraltete Daten im System bleiben.",
          badges: ["Force-Resync"],
        },
      ],
    },
    {
      id: "admin-system",
      title: "System-Status",
      items: [
        {
          title: "Datenbank & Migrationen",
          content:
            "Der Tab 'System' prüft die DB-Verbindung und zeigt die zuletzt angewandte Prisma-Migration. Hilft beim Vergleich, ob alle Pods/Container auf demselben Schema laufen.",
        },
        {
          title: "Cron-Status",
          content:
            "Für jeden eingebauten Cron (DWZ-Sync, Backup, Backup-Purge, Daily-Summary) wird der Zeitpunkt des letzten erfolgreichen Laufs angezeigt. Fehlt ein Eintrag, läuft der Job nicht oder ist deaktiviert.",
        },
        {
          title: "Umgebungsvariablen",
          content:
            "Die wichtigen Env-Variablen (DATABASE_URL, NEXTAUTH_URL, SMTP_*, ADMIN_NOTIFICATION_EMAIL etc.) werden mit ihrem Anwesenheitsstatus aufgelistet — Werte werden NICHT angezeigt, nur 'gesetzt' / 'fehlt'. So können Sie Konfigurationsfehler erkennen, ohne Geheimnisse offenzulegen.",
          badges: ["Maskiert"],
        },
        {
          title: "Laufzeit-Info",
          content:
            "Node-Version, Server-Uhrzeit und Container-Heap-Limit werden angezeigt. Das Heap-Limit ist bewusst auf 1536 MB gedeckelt, damit Out-of-Memory-Situationen sichtbar werden, bevor der Kernel den Prozess hart beendet.",
        },
      ],
    },
    {
      id: "admin-benachrichtigungen",
      title: "Fehler-Benachrichtigungen",
      items: [
        {
          title: "Wer wird benachrichtigt?",
          content:
            "Die E-Mail-Adresse aus ADMIN_NOTIFICATION_EMAIL erhält automatisch Benachrichtigungen zu kritischen Vorfällen. Konfigurieren Sie sie in der Server-Umgebung, sonst gehen Alerts verloren.",
        },
        {
          title: "Welche Ereignisse?",
          content:
            "Benachrichtigt wird bei: HTTP-5xx-Antworten, ausgewählten 4xx-Codes (403/409/413), fehlgeschlagenen Imports (Wertungslisten, TRF), fehlgeschlagenen Backups, unbehandelten Exceptions sowie OOM-Abbrüchen.",
          badges: ["5xx", "Import", "Backup", "OOM"],
        },
        {
          title: "Deduplizierung",
          content:
            "Identische Fehler werden über ein Zeitfenster (Fingerprint + Kategorie) zusammengefasst, damit ein 5xx-Sturm nicht hunderte E-Mails erzeugt. Die Fenstergröße ist über ADMIN_NOTIFICATION_DEDUP_MINUTES konfigurierbar.",
        },
        {
          title: "OOM-Watcher (Sidecar)",
          content:
            "Ein separater Docker-Container überwacht das App-Container-Logs auf OOM-/Abort-Muster und schickt eine Mail, falls der App-Prozess selbst nicht mehr funktionsfähig ist. So bleiben Sie auch bei harten Crashes informiert.",
          badges: ["Docker", "Sidecar"],
        },
        {
          title: "Tageszusammenfassung",
          content:
            "Optional sendet ein Cron eine Tagesübersicht aller in den letzten 24 h aufgetretenen Alerts — auch der dedupliziert unterdrückten. So sehen Sie, was im Hintergrund 'unter dem Radar' passierte.",
          badges: ["Daily Summary"],
        },
      ],
    },
    {
      id: "admin-verzeichnisse",
      title: "Verzeichnisse, Ranglisten & Audit-Log",
      items: [
        {
          title: "Weitere Reiter im Admin-Bereich",
          content:
            "Neben Jobs, System und Benutzer gibt es die Reiter 'Vereine' und — nur für SUPER_ADMIN — 'Audit-Log'. Das Audit-Log listet Benutzer-Ereignisse (angelegt, geändert, Rolle geändert, gelöscht, impersoniert, Passwort zurückgesetzt) und Änderungen an Systemeinstellungen mit Zeitpunkt, Urheber und betroffenem Konto, 50 Einträge je Seite.",
          badges: ["Vereine", "Audit-Log"],
        },
        {
          title: "Ranglisten- und Vereinsverzeichnis-Aufbau",
          content:
            "Das öffentliche Vereinsverzeichnis und die Spieler-Ranglisten sind aus den Wertungslisten abgeleitet und werden nach jedem erfolgreichen DWZ- oder FIDE-Import neu aufgebaut (Job-Arten 'Vereinsverzeichnis-Aufbau' und 'Ranglisten-Aufbau'). Ein Fehlschlag beim Neuaufbau lässt den Import selbst gültig; der Aufbau lässt sich zusätzlich von Hand anstoßen, und beim Serverstart wird nachgeholt, was fehlt.",
          badges: ["Nach Import", "Manuell"],
        },
        {
          title: "Vereinskoordinaten",
          content:
            "Im Reiter 'Vereine' lassen sich Koordinaten für die Vereinskarte hinterlegen; ein mitgeliefertes Ortsverzeichnis füllt fehlende Standorte automatisch. Vereine, die in keiner Liste mehr vorkommen, werden auf null gesetzt statt gelöscht — die einmal gepflegten Koordinaten bleiben so erhalten.",
          badges: ["Karte"],
        },
      ],
    },
    {
      id: "admin-rating-listen",
      title: "Wertungslisten-Import (idempotent)",
      items: [
        {
          title: "Resume nach Teilfehler",
          content:
            "Bricht ein Wertungslisten-Import zwischendrin ab (z. B. Netzwerk-Hänger), fängt der nächste Lauf nicht von vorn an, sondern setzt dort fort, wo er stehengeblieben ist. Realisiert über Partielle Unique Indexes (pkz für DWZ, fideId für FIDE) und skipDuplicates.",
        },
        {
          title: "Atomic Swap",
          content:
            "Beim erneuten Hochladen einer Liste wird die alte Tabelle nicht zuerst geleert — die Suche bleibt während des Imports verfügbar. Erst am Ende wird per atomarem Swap auf die neue Liste umgeschaltet, sodass es kein leeres Suchfenster gibt.",
          badges: ["No-Downtime"],
        },
        {
          title: "Schutz vor partiellen Daten",
          content:
            "Ein noch nicht abgeschlossener Import wird in der öffentlichen Suche nicht angezeigt. So vermeiden Sie, dass Spieler kurzzeitig eine 'halbe' Liste durchsuchen.",
        },
      ],
    },
  ],
  developerSection: [
    {
      id: "mcp",
      title: "KI-Assistenten (MCP)",
      items: [
        {
          title: "Was der MCP-Server bietet",
          content:
            "OpenPairing betreibt unter /api/mcp einen Model-Context-Protocol-Server (Streamable HTTP), über den KI-Assistenten wie Claude direkt auf Schachdaten zugreifen. Ohne Konto stehen die öffentlichen Werkzeuge bereit: veröffentlichte Turniere mit Tabelle, Paarungen, Kreuztabelle, KO-Baum, Zeitplan und Partien als PGN, DWZ-/FIDE-Spielersuche mit Wertungsverlauf, Vereine, Ranglisten und das historische DWZ-Archiv.",
          badges: ["MCP", "Streamable HTTP"],
          code: MCP_SNIPPETS.endpoint,
        },
        {
          title: "Konfigurationsdatei für HTTP-Clients",
          content:
            "Clients, die entfernte MCP-Server in einer mcpServers-JSON-Konfiguration akzeptieren (z. B. Cursor), brauchen nur diesen Eintrag — ganz ohne Konto. In Claude Desktop oder auf claude.ai tragen Sie die Adresse oben stattdessen als benutzerdefinierten Connector ein (Settings → Connectors).",
          badges: ["JSON"],
          code: MCP_SNIPPETS.httpConfig,
        },
        {
          title: "Claude Code (Kommandozeile)",
          content:
            "Führen Sie diesen Befehl in Ihrem Projekt aus, um den Server in Claude Code einzutragen; mit --scope user steht er in allen Projekten zur Verfügung. In Claude Code zeigt /mcp, ob die Verbindung steht.",
          badges: ["Claude Code"],
          code: MCP_SNIPPETS.claudeCode,
        },
        {
          title: "Clients nur mit stdio",
          content:
            "Clients, die nur lokale Programme starten können (stdio), etwa über claude_desktop_config.json in Claude Desktop, verbinden sich über die Brücke mcp-remote. Dafür wird Node.js benötigt; npx lädt das Paket beim ersten Start herunter.",
          badges: ["stdio", "mcp-remote"],
          code: MCP_SNIPPETS.stdioConfig,
        },
        {
          title: "Schiedsrichter & Admins: persönlicher API-Token",
          content:
            "Mit einem persönlichen API-Token, der als Authorization-Header mitgeschickt wird, bekommen Schiedsrichter und Admins den vollen Katalog: Turnier-Setup, Spieler, Runden, Ergebnisse, Exporte und Administration. Der Token darf, was Ihre Rolle darf — nur lesend oder lesend und schreibend; unumkehrbare Aktionen wie Löschen oder Zurücksetzen brauchen zusätzlich die Option 'Destruktive Aktionen erlauben'. Mit ?profile=lean (90 Werkzeuge), core (154, Standard) oder full (187) an der URL wählen Sie den Werkzeugumfang.",
          badges: ["Bearer"],
          code: MCP_SNIPPETS.httpConfigToken,
          href: { label: "API-Token erstellen", url: API_TOKENS_URL },
        },
        {
          title: "Token in Claude Code und stdio-Clients",
          content:
            "In Claude Code geben Sie den Token wie gezeigt mit --header mit. Bei mcp-remote ergänzen Sie in args \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" und setzen unter env OPENPAIRING_AUTH auf \"Bearer opk_…\" — so taucht der Token nicht in Prozesslisten auf.",
          badges: ["Claude Code", "mcp-remote"],
          code: MCP_SNIPPETS.claudeCodeToken,
        },
      ],
    },
    {
      id: "dev-projektstruktur",
      title: "Projektstruktur & Konventionen",
      items: [
        {
          title: "Verzeichnisse im Überblick",
          content:
            "src/app/ (Next.js App Router), src/lib/ (Geschäftslogik), src/components/ (UI), prisma/ (Schema, Migrationen, Seed), e2e/ (Playwright-Tests + Fixtures), bin/ (externe Pairing-Binaries). Pfad-Alias '@/' zeigt auf 'src/'.",
        },
        {
          title: "CLAUDE.md & AGENTS.md lesen",
          content:
            "Diese beiden Dateien im Repo-Root erklären die Projekt-Regeln und enthalten den Hinweis: Next.js 16 hat Breaking Changes — vor neuem Framework-Code immer die relevanten Docs unter node_modules/next/dist/docs/ konsultieren.",
        },
        {
          title: "Tech-Stack",
          content:
            "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (extern).",
        },
      ],
    },
    {
      id: "dev-skripte",
      title: "NPM-Skripte",
      items: [
        {
          title: "Dev, Build, Lint",
          content:
            "npm run dev (Dev-Server auf localhost:3000), npm run build (Produktions-Build), npm run lint (ESLint), npm test (Vitest einmalig), npm run test:watch (Vitest Watch).",
        },
        {
          title: "Externe Binaries holen",
          content:
            "npm run install-bbp lädt die bbpPairings-Binary nach ./bin/. npm run install-javafo lädt die alternative JaVaFo-Engine. Ohne diese Binaries schlägt das Generieren von Schweizer Paarungen fehl.",
        },
        {
          title: "Seed-Daten",
          content:
            "npm run seed führt prisma/seed.ts aus und legt rund 70 Demo-Turniere aller sieben Turnierarten (jeder Status) an, dazu eine Veranstaltung und zwei Ratinglisten. Alle tragen das Präfix 'DEMO ' (Slugs 'demo-…'); 'TEST '-Einträge eines älteren Seeds werden dabei aufgeräumt. Die Offline-Version lädt dieselben Daten aus ihrer leeren Turnierliste ('Demo-Turniere laden') und entfernt genau diese Daten wieder.",
        },
        {
          title: "End-to-End-Tests",
          content:
            "npm run test:e2e startet die Playwright-Suite via ./e2e/run.sh. test:e2e:api fährt nur den API-Driver, test:e2e:ui nur den UI-Driver. Beide nutzen dieselben Fixtures aus e2e/fixtures/.",
        },
      ],
    },
    {
      id: "dev-prisma",
      title: "Datenbank & Prisma",
      items: [
        {
          title: "Migration anlegen",
          content:
            "npx prisma migrate dev --name <name> erzeugt eine neue Migration aus dem geänderten prisma/schema.prisma. Die Migration läuft sofort gegen die Dev-DB.",
        },
        {
          title: "Client neu generieren",
          content:
            "npx prisma generate aktualisiert den generierten Prisma-Client. Output-Pfad: src/generated/prisma — wird per Konvention hierhin gelegt, nicht in node_modules.",
        },
        {
          title: "Modelle im Schema",
          content:
            "Kern-Modelle: User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Konfig: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin-/Ops-Modelle: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken.",
        },
        {
          title: "Postgres lokal starten",
          content:
            "docker compose up -d startet den PostgreSQL-16-Container plus die Backup- und OOM-Watcher-Sidecars. Das Caddy-Profil wird nur in 'prod' aktiv.",
        },
      ],
    },
    {
      id: "dev-tests",
      title: "Tests",
      items: [
        {
          title: "Vitest-Setup",
          content:
            "vitest.config.ts hat globals aktiv (kein Import von describe/it/expect nötig) und kennt den '@/'-Alias. Setup-Datei: src/test/setup-intl.ts (i18n-Fixtures).",
        },
        {
          title: "Einzelnen Test laufen lassen",
          content:
            "npx vitest run src/lib/category — gesamtes Verzeichnis. npx vitest run src/lib/tiebreak/koya.test.ts — einzelne Datei. Tests liegen in __tests__/-Ordnern direkt neben dem Quelltext.",
        },
        {
          title: "Echte TRF-Fixtures",
          content:
            "e2e/fixtures/ enthält 11 reale SwissChess-TRF-Dateien für den Smoke-Harness. Bei Datei-Format-Changes immer mit echten Producer-Dateien testen, nicht nur mit handgefertigten Beispielen.",
          badges: ["TRF", "Real-World"],
        },
        {
          title: "Playwright (E2E)",
          content:
            "e2e/run.sh kennt die Driver 'api' und 'ui'. Strategie-Pattern erlaubt, denselben Testfall sowohl als HTTP-Anfrage als auch über die UI auszuführen — schnelles Feedback und realistische Regression in einem.",
        },
      ],
    },
    {
      id: "dev-erweitern",
      title: "Erweiterungspunkte",
      items: [
        {
          title: "Pairing-Engine hinzufügen",
          content:
            "Neue Engine als Implementation des Engine-Interfaces in src/lib/pairing/ anlegen und in der Factory engine.ts registrieren. Kommunikation läuft über TRF (trf-writer.ts und output-parser.ts) — Round-Robin nutzt stattdessen Berger-Tabellen ohne externes Binary.",
        },
        {
          title: "Feinwertung hinzufügen",
          content:
            "Reine Funktion in src/lib/tiebreak/ schreiben (Signatur (context: TiebreakContext) => number[]) und in registry.ts registrieren. Bei Mannschafts-Variante zusätzlich in team-registry.ts/team-calculator.ts spiegeln. Tests im co-lokalen __tests__/.",
        },
        {
          title: "Kategorie-Filter",
          content:
            "src/lib/category/ definiert die vier Filter-Typen AGE (Jugend), AGE_MIN (Senioren), RATING und GRADE (Klassenstufen-Bereich). Neue Filter folgen demselben Pattern: pure Funktion + Schema in src/lib/validations/.",
        },
      ],
    },
    {
      id: "dev-i18n",
      title: "Internationalisierung",
      items: [
        {
          title: "next-intl-Setup",
          content:
            "next-intl mit Default-Locale Deutsch, Cookie-basiert und ohne URL-Präfix. Übersetzungen liegen in messages/de.json und messages/en.json. Server-seitig via getTranslations() aus next-intl/server.",
        },
        {
          title: "Hilfeseite ist separat",
          content:
            "Diese Hilfeseite (src/app/help/content.ts) hat bewusst eigene Literale (contentDe und contentEn), nicht in messages/. So bleiben In-App-Hilfetexte und die Hilfe-Übersicht entkoppelt — der Test src/i18n/__tests__/tournament-help-keys.test.ts überwacht das.",
        },
      ],
    },
    {
      id: "dev-instrumentation",
      title: "Instrumentation & Auth",
      items: [
        {
          title: "Server-Start-Hooks",
          content:
            "src/instrumentation.ts implementiert Next.js' register() (Env-Validation, Admin-Bootstrap, DWZ- und Backup-Purge-Cron, unhandledRejection/uncaughtException-Handler) sowie onRequestError(), das Routen-Fehler in den Admin-Notifier weitergibt.",
        },
        {
          title: "Auth-Helfer",
          content:
            "src/lib/auth-helpers.ts stellt requireAuth(), requireTournamentAccess() (Ownership + Collaborator-Check) und requireAdmin() (Rolle ADMIN) bereit. API-Routes immer durch eine dieser Helper-Funktionen schützen, statt eigene Checks zu schreiben.",
        },
        {
          title: "Admin-Notifier",
          content:
            "src/lib/notify/notify-admin.ts ist der zentrale Eingang für Alerts. Wirft niemals selbst, dedupliziert nach fingerprint+category+window und ist via SMTP konfiguriert. Kategorien sind in src/lib/notify/categories.ts gepflegt (HTTP_5XX, BACKUP_FAILURE, IMPORT_FAILURE, UNCAUGHT_EXCEPTION, OOM).",
        },
      ],
    },
  ],
};

// ─── English ────────────────────────────────────────────

export const contentEn: HelpContent = {
  pageTitle: "Help",
  pageSubtitle:
    "Welcome to OpenPairing — the chess tournament management system. Here you'll find an overview of all features.",
  tocTitle: "Contents",
  playerSectionTitle: "For Players, Parents & Trainers",
  arbiterSectionTitle: "For Arbiters & Tournament Directors",
  adminSectionTitle: "For Administrators",
  developerSectionTitle: "For Developers",
  playerSection: [
    {
      id: "public-tournament-view",
      title: "Public Tournament View",
      items: [
        {
          title: "Live Standings & Rankings",
          content:
            "Every published tournament has its own public page. You can view the current standings with points and tiebreak scores at any time without needing to log in.",
        },
        {
          title: "Pairings",
          content:
            "The pairings page shows current and past rounds — who plays whom, board numbers, and results.",
        },
        {
          title: "Crosstable",
          content:
            "The crosstable displays all individual results between players at a glance. Especially useful for round-robin tournaments.",
        },
        {
          title: "Player List",
          content:
            "A complete list of all registered players with their ratings (Elo, DWZ) and club affiliation.",
        },
        {
          title: "Events & Sister Tournaments",
          content:
            "Multiple tournaments can be grouped under one event (e.g., Open + U18 + Seniors at the same weekend, or Standard + Blitz at the same festival). Visit /public/events/[slug] for the shared hub with an overview and links into every sub-tournament. On each tournament page, a pill bar above the navigation lists the sister tournaments — one click switches between them without reopening the hub.",
          badges: ["Events", "Hub", "Sibling switcher"],
        },
        {
          title: "Notifications for New Rounds",
          content:
            "On the public tournament page, tap 'Notify me', allow notifications, search your name (or starting number) and save — no account, no email. You can pick up to 20 players per tournament (e.g. as a parent or coach), teams in team tournaments, or 'Whole tournament'. A confirmation arrives right after saving; if it does not, your device is blocking notifications. As soon as the arbiter pairs a round, you get one notification per player with board, colour and opponent (or 'bye'); for teams the match and — once the lineup is entered — board and colour. If the arbiter changes the pairings, a 'changed' notification replaces the earlier one, but only for the players affected; if the round is deleted, it reads 'withdrawn'. In round-robin tournaments the first round arrives at once, each later round when the previous round has been completed. Results and standings are not sent; a notification older than 2 hours is dropped.",
          badges: ["Push", "No account"],
        },
        {
          title: "Notifications: iPhone, Stopping, Per Device",
          content:
            "On iPhone and iPad (iOS 16.4 or later), notifications only work for sites on the home screen: tap Share in Safari, choose 'Add to Home Screen', open the new icon and tap 'Notify me' there. To stop, open 'Notify me' again and remove names or choose 'Stop all notifications'; you can also block notifications in the browser. Everything ends by itself 14 days after the tournament. Your selection applies only to the device you saved it on — on a second phone, set it up there. If the arbiter restores a backup of the tournament, the selections are lost and you need to save them again.",
          badges: ["iPhone", "Per device"],
        },
      ],
    },
    {
      id: "kiosk-display",
      title: "Kiosk display in the playing hall",
      items: [
        {
          title: "What is the kiosk?",
          content:
            "The kiosk is a chrome-less full-screen view for TVs or projectors in the playing hall. It auto-rotates through pairings, standings, latest results, crosstable, KO bracket and team standings — no navigation bar, no print banner. Open /public/kiosk/<slug> directly, or have the arbiter use the setup page.",
          badges: ["Full-screen", "Auto-rotate"],
        },
        {
          title: "Submit a result from the kiosk",
          content:
            "When the arbiter enables result entry (submit=1 in the kiosk URL), you can tap your name, see your pairing, and report the result (White / Draw / Black). The submission shows up as 'Pending' in the arbiter dashboard and is approved there.",
          badges: ["Tap-to-search", "Teams: no"],
        },
        {
          title: "External pages",
          content:
            "The kiosk can also rotate external web pages (sponsor sites, schedules, federations) between the tournament views via iframe. Some sites block iframe embedding — that becomes visible at runtime.",
        },
      ],
    },
    {
      id: "online-registration",
      title: "Online Registration",
      items: [
        {
          title: "Self-Registration",
          content:
            "Most tournaments show the registration form directly on the public tournament page; the organiser can switch it off. With an account, name, club and FIDE ID are filled in for you, the confirmation goes to your account's e-mail address, and 'Register another player' lets you enter further people. Without an account an e-mail address is required; the confirmation holds a personal link to change or withdraw the registration. Both work until registration closes, at the latest until the tournament starts. E-mail addresses are never shown publicly.",
        },
        {
          title: "DSB Player Search",
          content:
            "During registration, you can search for your name in the German Chess Federation database. Your DWZ rating and club data are then automatically filled in.",
          badges: ["DSB"],
        },
        {
          title: "Registration Status",
          content:
            "Depending on the settings, your registration will be reviewed and approved by the tournament director, or accepted immediately.",
        },
      ],
    },
    {
      id: "player-portal",
      title: "Player Portal & Account",
      items: [
        {
          title: "Magic Link Access",
          content:
            "Through the Player Portal, you can view your personal tournament data. Access is via a magic link sent to your email — no password needed.",
        },
        {
          title: "Personal Overview",
          content:
            "In the portal, you can see your pairings, results, and current standing. Stay up to date throughout the tournament.",
        },
        {
          title: "Player Account",
          content:
            "Registering for a tournament automatically creates a passwordless account for you. Sign in at /login with a magic link to your email — no password and no separate sign-up step.",
          badges: ["Passwordless"],
        },
        {
          title: "/me — Your Dashboard",
          content:
            "/me lists every tournament you're registered for, with live standings and your next pairing. Parents and trainers with multiple registered players get a multi-player layout that shows one card per player.",
          badges: ["Single", "Multi"],
        },
        {
          title: "Register Multiple Players",
          content:
            "Parents and trainers can register multiple players in a single flow. The relationship (self, child, ward) is captured — for 'self', the public profile is auto-claimed; for children, profile-claiming is preserved for the kid to do later.",
          badges: ["Parents", "Trainers"],
        },
        {
          title: "Graduate a Child Into Their Own Account",
          content:
            "Once a kid is old enough, the split flow moves them out of the parent/trainer account into their own account. All player records and the public profile transfer; an audit log records the move.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "player-profile",
      title: "Public Player Profile",
      items: [
        {
          title: "Profile page /public/players/…",
          content:
            "Every player has a public profile page with a career DWZ chart, lifetime stats (win-rate per rating band, color balance, top opponents), and the full list of tournaments they've played.",
        },
        {
          title: "Claim a Profile",
          content:
            "An unclaimed profile is a lightweight read-only page with a 'Claim' button. You can claim by email link or right at the venue using a walk-in code issued by the arbiter.",
          badges: ["Email-Claim", "Walk-In"],
        },
        {
          title: "Badges & Achievements",
          content:
            "Profiles collect per-tournament badges (e.g. board hero, giant slayer, club derby) and cumulative badges across all events.",
        },
        {
          title: "Returning-Player Recognition",
          content:
            "If you register with an email the system already knows, it recognises you as a returning player and surfaces your existing data plus a 'claim profile' prompt.",
        },
      ],
    },
    {
      id: "player-highlights",
      title: "Highlights, Reminders & Reports",
      items: [
        {
          title: "Highlights & Share Cards",
          content:
            "Once notable results are confirmed, the system creates highlights (giant-slayer, win streak, club derby, board hero) and shareable OG cards in 1200×630 (feed) and 1080×1920 (story).",
          badges: ["Giant-Slayer", "Streak", "Club-Derby", "Board-Hero"],
        },
        {
          title: "Round-Published Emails",
          content:
            "When a round is published, you get an email with your pairing — board number, color, and opponent info delivered to your inbox.",
        },
        {
          title: "T-7 / T-1 Reminders",
          content:
            "A cron sends reminders one week and one day before the tournament so nobody forgets to show up.",
          badges: ["Cron"],
        },
        {
          title: "Tournament Completion Report",
          content:
            "After the event ends you receive a personal report with your results, DWZ preview, final placement, and every highlight you earned.",
        },
        {
          title: "Withdraw or Request a Bye",
          content:
            "From the portal you can withdraw or request a bye. Requests go straight to the tournament director.",
          badges: ["Withdrawal", "Bye Request"],
        },
        {
          title: "Result Dispute",
          content:
            "If a confirmed result is wrong, you can dispute it from the portal. The arbiter sees the dispute on their dashboard and decides.",
          badges: ["Dispute"],
        },
      ],
    },
    {
      id: "player-data-rights",
      title: "Your Data & Rights (GDPR)",
      items: [
        {
          title: "Data Export",
          content:
            "From the portal you can download a signed JSON file containing all of your stored data — data portability under GDPR Art. 20.",
          badges: ["Art. 20"],
        },
        {
          title: "Erasure With 7-Day Grace",
          content:
            "You can request deletion. After a 7-day grace period the data is anonymised and dependent records (registrations, results) are cascaded correctly — historical tournament results stay statistically intact.",
          badges: ["Anonymisation"],
        },
      ],
    },
    {
      id: "check-in-en",
      title: "Check-In",
      items: [
        {
          title: "QR Code Check-In",
          content:
            "If the tournament director has enabled check-in, you can check in at the venue via QR code. This lets the organizers know who is present.",
        },
      ],
    },
    {
      id: "result-submission",
      title: "Result Submission",
      items: [
        {
          title: "Submitting Results",
          content:
            "Depending on the tournament settings, you can submit your game result yourself after the game. There are three modes:",
        },
        {
          title: "Mode: Arbiter Approve",
          content:
            "You submit the result and the arbiter reviews and confirms it. Until confirmed, it remains saved as a proposal.",
          badges: ["Arbiter Approve"],
        },
        {
          title: "Mode: Both Confirm",
          content:
            "Both players must confirm the result. If the submissions don't match, a dispute is created for the arbiter to resolve.",
          badges: ["Both Confirm"],
        },
        {
          title: "Mode: Direct Submit",
          content:
            "The submitted result is immediately accepted — no additional confirmation required.",
          badges: ["Direct Submit"],
        },
      ],
    },
    {
      id: "standings-tiebreaks",
      title: "Standings & Tiebreaks",
      items: [
        {
          title: "How Do Rankings Work?",
          content:
            "Players are first sorted by points. When players are tied on points, tiebreak scores determine the final ranking.",
        },
        {
          title: "Buchholz",
          content:
            "The Buchholz score is the sum of points of all your opponents. The stronger your opponents, the higher your Buchholz. Buchholz Cut 1 drops the weakest opponent's score.",
          badges: ["Swiss"],
        },
        {
          title: "Sonneborn-Berger (SB)",
          content:
            "The Sonneborn-Berger score counts the full points of opponents you beat, and half the points of opponents you drew with. Especially common in round-robin tournaments.",
          badges: ["Round Robin"],
        },
        {
          title: "Other Tiebreaks",
          content:
            "OpenPairing supports over 25 different tiebreak systems, including Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter, and many more.",
        },
        {
          title: "DWZ preview (unofficial)",
          content:
            "The 'DWZ preview' column shows each player's estimated new German DWZ rating after every round, based on completed games. It implements the DSB Wertungsordnung (Anhang 1.2: development coefficient with youth acceleration for under-20 players and braking for players below DWZ 1300 with negative results). Forfeits and byes are excluded. The official DWZ is set only by the DSB evaluation — this preview is non-binding. Click a player's name in the standings to see the round-by-round chart.",
          badges: ["DSB", "Preview"],
        },
        {
          title: "Live vs. Start Rating",
          content:
            "In long tournaments (e.g., half-year club championships) DWZ or Elo can change between rounds. The standings then show both the rating frozen at tournament start (used for seeding and tiebreaks) and the current live rating, side by side, when they diverge. Pairings and FIDE-compliant tiebreaks keep using the start rating; only the display follows the live value.",
          badges: ["Start", "Live"],
        },
      ],
    },
    {
      id: "reading-crosstable",
      title: "Reading the Crosstable",
      items: [
        {
          title: "What Does the Crosstable Show?",
          content:
            "The crosstable shows all results between players in a matrix. Each cell contains the result against the respective opponent (1 = win, ½ = draw, 0 = loss). It is the central overview especially in round-robin tournaments.",
        },
      ],
    },
    {
      id: "multi-stage-tournaments",
      title: "Multi-Stage Tournaments",
      items: [
        {
          title: "Qualifier and final in one tournament",
          content:
            "Some tournaments run in several stages: first a qualifier (Swiss or round-robin groups), then a final stage as a knockout or a placement bracket. It still remains a single tournament with a single public address — you never have to switch between two tournament pages. After a group stage several finals can also run at the same time, for example final A and final B. A bar at the top of the tournament page leads to the stages; the tournament list shows the tournament only once. After the end, 'Final table' shows every participant with their place in the whole tournament. Once the second stage has begun, nobody can register any more.",
          badges: ["1 tournament", "several stages"],
        },
        {
          title: "Stage tabs",
          content:
            "A tab strip listing every stage sits above the standings, the pairings and the crosstable. Each stage has its own table; round numbers run continuously across the whole tournament. Switching stages keeps your current view and category filter and only resets the round selection. A knockout stage has no crosstable — it shows the bracket instead.",
        },
        {
          title: "Final ranking across all stages",
          content:
            "Once the last stage is completed, the 'Final ranking' tab appears. It merges every stage into one closing table: whoever got further finishes ahead of everyone eliminated earlier, and inside a stage the standing there decides. Before that, a note explains that the final ranking is only settled after the last stage.",
          badges: ["Final ranking"],
        },
        {
          title: "Playoff and placement round",
          content:
            "If entrants are level on points and on every tiebreak at the qualification cut, the arbiter can insert a playoff — a short stage of its own that decides only the disputed seats; it is marked as a playoff in the tab strip. In a placement round nobody is eliminated: play continues after a loss until every place has been played out.",
          badges: ["Playoff", "Placement round"],
        },
      ],
    },
    {
      id: "player-rankings",
      title: "Rankings & Player Statistics",
      items: [
        {
          title: "Rankings from DWZ and Elo",
          content:
            "/public/players/rankings offers ranking lists built from the imported German DWZ and FIDE lists, filterable by rating type, state, DSB federation (Verband, e.g. Württemberg) and its districts (Bezirk), city, club, age bracket and sex. Ready-made landing pages exist for Germany, each federal state, women, U8 through U25, seniors 50+/65+ and Elo standard/rapid/blitz. Inactive players are hidden by default; the first 10,000 places are reachable (50 per page), and the full filtered list can be downloaded as JSON or CSV.",
          badges: ["DWZ", "Elo", "Filters"],
        },
        {
          title: "Talent finder",
          content:
            "The talent finder lists young players with the largest gain in their birth-year percentile over 1, 3, 6 or 12 months — rising curves stand out before the absolute rating does. Players without enough rating history simply do not appear.",
        },
        {
          title: "Age-adjusted rating (talent index)",
          content:
            "The age-adjusted rating is a player's rating minus the median rating of everyone born in the same year: positive means stronger than a typical player of that age. The list sorts by age percentile so strong juniors are not buried under stronger adults. Birth years with fewer than 30 rated players are left out.",
          badges: ["Cohort median"],
        },
        {
          title: "Percentile map",
          content:
            "The percentile map shows, for every birth year, the rating at the 5th, 10th, 25th, 50th, 75th, 90th and 95th percentile — 'how good is good at my age?'. It describes the players who exist today and is explicitly not a forecast of how a rating develops with age.",
        },
        {
          title: "Underrated players",
          content:
            "This list compares tournament performance on this platform with the published DWZ: performance rating (average opponent rating + 400 × (wins − losses) / games) minus DWZ, over a rolling 12-month window, standard time control only, at least 10 rated games. Forfeits, byes and unrated opponents do not count.",
          badges: ["Perf gap", "min. 10 games"],
        },
        {
          title: "Milestone records",
          content:
            "The boards 'youngest to reach 1200 / 1400 / 1600 / 1800 / 2000 / 2200' show who crossed a rating threshold earliest. Capture only started in July 2026, so the boards fill up over time; ages are derived from the birth year (the sources carry no birth date), and anyone already above the threshold when capture began is hidden by default.",
          badges: ["since July 2026"],
        },
        {
          title: "Where the numbers come from",
          content:
            "Every list is derived from the imported DWZ and FIDE rating lists and is recomputed after each list import — DWZ daily whenever the rating portal delivers changed data, FIDE monthly. This is an unofficial presentation; the publications of the German Chess Federation and FIDE remain authoritative. Percentiles, age-adjusted values and milestone comparisons need at least 30 players in a birth year, otherwise the field stays empty. Region and club come from the DWZ club key, so FIDE-only players carry no region.",
        },
      ],
    },
    {
      id: "clubs-and-overall-stats",
      title: "Clubs & Overall Statistics",
      items: [
        {
          title: "Club directory",
          content:
            "/public/clubs lets you search clubs by name, postcode or city and sort by member count, average DWZ, average Elo or name. Each club page shows member count, DWZ/Elo averages and top ratings, a location map and the member roster.",
        },
        {
          title: "Youth development index",
          content:
            "The youth development index ranks clubs by junior progress rather than top-board strength: median percentile gain of U25 members over 12 months, U25 headcount, number of top-10 % juniors and the median age-adjusted score. Only clubs with enough active U25 members are listed; the figures come from the DWZ list.",
          badges: ["U25", "DWZ"],
        },
        {
          title: "Statistics page",
          content:
            "/public/stats summarises every imported rating list: number of clubs, DWZ-rated and Elo-rated players, two rating-distribution histograms and the top clubs by average DWZ and average Elo.",
        },
        {
          title: "Export & print",
          content:
            "Every one of these lists can be exported as JSON and has its own print view — handy for club reports and youth-funding applications.",
          badges: ["JSON", "Print"],
        },
      ],
    },
    {
      id: "more-features",
      title: "More Features for Players",
      items: [
        {
          title: "Knockout Tournaments",
          content:
            "Knockout tournaments are displayed as a bracket tree. Lose a game and you're out (or drop into the loser side in double-elimination). Seeding is typically by rating. Some events also include a 3rd-place playoff.",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "WAM Tournaments",
          content:
            "WAM (Viennese Equalizing Mode) splits players into groups. Inside a group everybody plays everybody, or each group plays a small knockout. Each group has its own standings table. Some WAM events follow up with a knockout phase between the group winners.",
          badges: ["WAM"],
        },
        {
          title: "Invite-Only Registration",
          content:
            "Some tournaments are flagged as invite-only. Registration then works only via an invitation link the organiser sends you personally. The tournament is still publicly visible, but you cannot register without the token.",
          badges: ["Invite-Only"],
        },
        {
          title: "Install the App & Offline Access",
          content:
            "OpenPairing is a PWA: you can install it as an app from your browser (icon in the address bar on desktop, 'Add to Home Screen' on mobile). Public tournament pages — standings, pairings, crosstable, player list — stay readable offline once you've loaded them.",
          badges: ["PWA", "Offline"],
        },
        {
          title: "Magic Link Expired",
          content:
            "Player Portal magic links have a limited validity. If your link no longer works, just request a new one from the portal — it is sent immediately by email.",
        },
        {
          title: "Mobile & Print-Friendly",
          content:
            "Public tournament pages are optimised for smartphones and ship a dedicated print stylesheet, so standings and pairings come out cleanly on paper at the venue.",
        },
        {
          title: "Share Instead of Print",
          content:
            "A 'Save-Paper' confirm dialog appears before every print, surfacing the live URL, a copy button, and a QR code: spectators scan it on their phone and see standings, pairings, and crosstable live — no paper needed. Print is still one click away if you really need it. Every printed page also carries a discreet 'Live: …' banner with the URL.",
          badges: ["Save paper", "Confirm dialog"],
        },
        {
          title: "Landing With Search & Filters",
          content:
            "The public landing page features a live highlight, four key figures, search, and filters (format, status, sort) that are kept in the page address. Beside the list: the latest activity and the iCal / RSS subscriptions.",
          badges: ["Search", "Filter", "iCal", "RSS"],
        },
        {
          title: "Save Tournaments",
          content:
            "Tap the ⭐ on any card to save tournaments anonymously into a cookie (op2_saved, max 50 IDs). A 'Saved' row on the landing page brings them back.",
        },
        {
          title: "Mode Toggle (Public ↔ Edit)",
          content:
            "When you're signed in, an Eye/Wrench toggle is always visible — it switches between the public view and the edit page of the current tournament. Public tournament pages also show an 'Edit' pill for owners and admins.",
          badges: ["Eye", "Wrench"],
        },
        {
          title: "Imprint & Privacy",
          content:
            "Legal notices live at /impressum and /datenschutz (German regulatory pages). Both are reachable without logging in.",
        },
      ],
    },
  ],
  arbiterSection: [
    {
      id: "tournament-creation",
      title: "Tournament Creation",
      items: [
        {
          title: "Tournament Formats",
          content:
            "OpenPairing supports seven formats: Swiss System, Round Robin, Swiss System for Teams (Swiss Team), Round Robin for Teams (RR Team), WAM (Viennese Equalizing Mode), Knockout, and Knockout Team. Each format has its own pairing and scoring rules.",
          badges: ["Swiss", "Round Robin", "Swiss Team", "RR Team", "WAM", "Knockout", "Knockout Team"],
        },
        {
          title: "Time Controls",
          content:
            "Choose between Standard, Rapid, and Blitz. The time control affects which rating lists and Elo calculations apply.",
          badges: ["Standard", "Rapid", "Blitz"],
        },
        {
          title: "Basic Settings",
          content:
            "Set the number of rounds, venue, dates, organizer, chief arbiter, and tournament director. You can also specify whether the tournament is FIDE-rated and/or nationally rated.",
        },
        {
          title: "Public Slug",
          content:
            "Assign a user-friendly slug (e.g., 'club-championship-2026') for the public tournament URL.",
        },
      ],
    },
    {
      id: "events",
      title: "Events",
      items: [
        {
          title: "What Is an Event?",
          content:
            "An event groups multiple tournaments under one umbrella (e.g., Open + U18 + Seniors on the same weekend, or Standard + Blitz at the same festival). The relationship is opt-in — standalone tournaments without an event behave exactly as before.",
          badges: ["0..1:N", "Opt-in"],
        },
        {
          title: "Public Event Hub",
          content:
            "Every event has its own public page at /public/events/[slug] with an overview, key dates, and a list of all sub-tournaments. Players and spectators land in one place and jump from there into the right sub-tournament.",
        },
        {
          title: "Breadcrumb & Sister-Pill Bar",
          content:
            "When a tournament belongs to an event, a breadcrumb with the event name and a pill bar with the sister tournaments appears above the tab navigation — quick switching between sub-tournaments without reopening the hub.",
          badges: ["Breadcrumb", "Pill switcher"],
        },
        {
          title: "Cross-Owner Guard",
          content:
            "Creating or attaching a tournament to an event verifies that you also own the event. A single tested helper (assertEventAttachable) covers every path — POST/PUT on /api/tournaments and the focused PUT /api/tournaments/[id]/event — so an arbiter cannot claim another arbiter's event by attaching to it.",
          badges: ["Owner check"],
        },
      ],
    },
    {
      id: "player-management",
      title: "Player Management",
      items: [
        {
          title: "Adding Players",
          content:
            "Add players individually with name, rating, club, FIDE ID, and other fields. Or use the bulk import to add many players at once.",
        },
        {
          title: "Player Search",
          content:
            "Search the DSB database and imported rating lists (FIDE or national) to add players with correct DWZ/Elo ratings. By default, search matches from the start of the name. Prefix with * to search anywhere within the name.",
          badges: ["DSB", "FIDE"],
        },
        {
          title: "Sorting & Numbering",
          content:
            "Players can be re-sorted and renumbered by various criteria (e.g., by rating, name, or seeding). The display sort mode is configurable: national rating, international rating, both, or maximum.",
          badges: ["Resort", "Renumber"],
        },
        {
          title: "Bulk Import",
          content:
            "Import player lists from CSV or text files. Column mapping is flexible.",
          badges: ["Bulk Import"],
        },
      ],
    },
    {
      id: "rating-lists",
      title: "Rating Lists",
      items: [
        {
          title: "FIDE Lists",
          content:
            "Import official FIDE rating lists for Standard, Rapid, and Blitz. The lists are stored in the system and used for player search and rating assignment.",
          badges: ["FIDE Standard", "FIDE Rapid", "FIDE Blitz"],
        },
        {
          title: "National Lists",
          content:
            "Import national rating lists (e.g., DWZ). These are also used for player search and rating assignment.",
          badges: ["National"],
        },
      ],
    },
    {
      id: "mid-tournament-ratings",
      title: "Rating Maintenance During the Tournament",
      items: [
        {
          title: "Frozen Start Rating (Tournament-DWZ)",
          content:
            "When round 1 is generated, the system snapshots each player's current DWZ and Elo into ratingNationalAtStart / ratingInternationalAtStart. Pairings, FIDE-compliant tiebreaks, and the DSB tournament evaluation read only this snapshot afterwards — a later rating-list refresh therefore cannot retroactively change pairings or finished standings.",
          badges: ["atStart", "Frozen"],
        },
        {
          title: "Refresh the Rating List Mid-Tournament",
          content:
            "Half-year club championships used to hit a 409 lock once round 1 had started. That block is gone — you can refresh the DWZ / Elo list mid-tournament. Only live ratings change; atStart stays untouched, and every update is recorded as a TournamentAuditEvent (RATING_UPDATED_VIA_LIST).",
          badges: ["DWZ Sync", "Audit"],
        },
        {
          title: "Manual Player Edit",
          content:
            "Direct edits via the Edit Player dialog also work mid-tournament: national and international ratings are editable, atStart is preserved. An info banner inside the dialog flags this explicitly. Each manual change is logged as RATING_UPDATED_MANUALLY.",
          badges: ["Audit"],
        },
        {
          title: "Dual Columns & Sort Warning Chip",
          content:
            "The player table shows two columns — Start and Current — with a delta indicator. Sorting by current rating displays an amber chip warning that this sort order is not FIDE-compliant. In the standings, the current rating appears inline next to the frozen value as soon as they diverge.",
          badges: ["Dual display", "Warning chip"],
        },
        {
          title: "Regenerate Starting Rank — Danger Zone",
          content:
            "Before round 1 /players/resort works frictionlessly. Mid-tournament the action now requires a slug confirmation (type the publicSlug) — an intentional speed bump, because re-seeding can indirectly disturb board and colour distribution from rounds already played. For schedule-bound formats (Round Robin, RR Team, WAM, Knockout, Knockout Team) the system rejects the action outright with 409 — a built-in fail-safe helper (lib/resort-policy) defaults new tournament types to BLOCKED, so a forgotten case can never silently corrupt a bracket.",
          badges: ["Slug confirm", "Fail-safe", "Audit"],
        },
      ],
    },
    {
      id: "pairing-engines",
      title: "Pairing Engines",
      items: [
        {
          title: "bbpPairings",
          content:
            "The default pairing engine. Implements the official FIDE Dutch System (FIDE Handbook C.04). Runs as an external binary and is controlled via TRF files. Recommended for all FIDE-rated tournaments.",
          badges: ["FIDE Dutch", "Default"],
        },
        {
          title: "JaVaFo",
          content:
            "Alternative pairing engine. Can be used as a fallback if bbpPairings is not available.",
          badges: ["Alternative"],
        },
      ],
    },
    {
      id: "tiebreak-systems",
      title: "Tiebreak Systems",
      items: [
        {
          title: "Configuration",
          content:
            "Under 'Tiebreaks' in the tournament setup, you can define the tiebreak criteria in your preferred order. The order determines the priority when players are tied on points.",
        },
        {
          title: "Individual Tiebreaks (25+)",
          content:
            "Points, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progressive Score, FIDE Fine, Direct Encounter, Match Points, Rating Sum of Opponents, Rating Average of Opponents, Performance, Playoff Points, Game Points + Qualifying, Most Games as Black, Greater Number of Victories, Koya System, Manually Input, Arranz System, Games Descending, Recursive Rating Performance, Average Recursive Performance, Rating Performance Without 2, Sum Buchholz Variable, Results in Same Point Group.",
        },
        {
          title: "Team Tiebreaks",
          content:
            "For team tournaments: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          badges: ["Team"],
        },
      ],
    },
    {
      id: "round-management",
      title: "Round Management",
      items: [
        {
          title: "Creating Rounds & Generating Pairings",
          content:
            "Create new rounds and let the pairing engine generate pairings automatically. The engine considers points, color allocation, and rule requirements. A round robin can have any number of cycles; the settings show the resulting number of rounds. 'Print board slips' prints one slip per game to cut out, with a line per game for the result.",
        },
        {
          title: "Entering Results",
          content:
            "Enter results directly on the pairings page: White wins, Black wins, Draw, Forfeit (White or Black), Bye (1, ½, or 0 points), Double Forfeit, or Not Played.",
        },
        {
          title: "Completing & Reopening Rounds",
          content:
            "Complete a round to unlock the next round for pairing. If needed, you can reopen a completed round to correct results.",
        },
        {
          title: "Regenerating Pairings",
          content:
            "If a pairing is incorrect, it can be completely regenerated. Warning: any entered results will be lost.",
        },
        {
          title: "Pairing the Remaining Players Automatically",
          content:
            "Swiss tournaments: pair a few boards by hand in the pairing editor (e.g. in a round created with 'Pair manually'), then click 'Pair remaining automatically'. Every complete board is kept as it is; the pairing engine pairs all other players with the usual rules (forbidden pairs, club protection, acceleration). Requested byes are respected, and an odd player out gets the pairing-allocated bye. Unsaved edits are saved first.",
        },
        {
          title: "Round Exclusions",
          content:
            "Individual players can be excluded from specific rounds (e.g., due to absence). They will receive a bye or simply not be paired.",
          badges: ["Exclusions"],
        },
        {
          title: "Round Scheduling",
          content:
            "Schedule the date and time for each round. The schedule is displayed on the public tournament page and in the tournament overview.",
          badges: ["Schedule"],
        },
      ],
    },
    {
      id: "result-entry-modes",
      title: "Result Entry Modes",
      items: [
        {
          title: "Arbiter Approve",
          content:
            "Players submit results, the arbiter reviews and confirms them. The safest mode for official tournaments.",
          badges: ["Recommended"],
        },
        {
          title: "Both Confirm",
          content:
            "Both players must confirm the result. If submissions conflict, a dispute is created for the arbiter to resolve.",
        },
        {
          title: "Direct Submit",
          content:
            "The submitted result is immediately accepted. Suitable for casual tournaments or club-internal events.",
        },
        {
          title: "Managing Submissions",
          content:
            "Under 'Result Submissions', you can see all submitted results, confirmations, and disputes. Disputes can be resolved directly by the arbiter.",
        },
      ],
    },
    {
      id: "team-tournaments",
      title: "Team Tournaments",
      items: [
        {
          title: "Team Management",
          content:
            "Create teams and assign players. The board order determines which player plays on which board.",
          badges: ["Swiss Team", "RR Team"],
        },
        {
          title: "Board Pairings",
          content:
            "In team matches, boards within each team pairing are automatically assigned. Results are recorded both per board and as a team result (game points and match points).",
        },
        {
          title: "Team Scoring",
          content:
            "Team standings can be sorted by match points (2/1/0 or 3/1/0) and game points. Dedicated team tiebreaks (Buchholz, Sonneborn-Berger, Direct Encounter) are available.",
        },
      ],
    },
    {
      id: "categories-prizes",
      title: "Categories & Prizes",
      items: [
        {
          title: "Age Categories (Youth)",
          content:
            "Create age categories for youth ratings (e.g., U8, U10, U12). Players are automatically assigned based on their birth year.",
          badges: ["AGE"],
        },
        {
          title: "Age Categories (Seniors)",
          content:
            "For senior ratings (e.g., O50, O65), you can set up minimum-age categories.",
          badges: ["AGE_MIN"],
        },
        {
          title: "Rating Categories",
          content:
            "Group players by rating ranges (e.g., U1400, U1800) for separate category standings.",
          badges: ["RATING"],
        },
        {
          title: "School Grade Categories",
          content:
            "For school tournaments, group players by school grade (e.g., grades 1–4 or 5–7): a grade category covers a range from a lowest to a highest grade (up to 13). Players are assigned by the grade entered for them (e.g., 5, 5a, Kl. 5 or a range such as 3/4); a player without a recognizable grade is in no grade category.",
          badges: ["GRADE"],
        },
        {
          title: "Prize Configuration",
          content:
            "Define prizes per place of the overall ranking — the amount and how tied places share it; the prize list awards them (a knockout by its bracket, a multi-stage tournament by its final ranking). Category prizes: under 'Category prizes' each category (Categories tab) gets its 1st, 2nd, … prize; it goes to the category's best players in the same ranking and is not shared (the tiebreaks decide). 'No double prizes' (the default): a player receives one prize only, the higher one, the place prize on equal amounts; the other prize passes to the next player. 'Rounding to whole units' rounds shared prizes down and gives the units left over one each to the higher-placed players. Team tournaments award no category prizes.",
        },
      ],
    },
    {
      id: "registration-management",
      title: "Registration Management",
      items: [
        {
          title: "Managing Online Registrations",
          content:
            "Under 'Registrations', you can see all incoming online registrations and who entered them. You can approve or reject them individually or in bulk. A note appears when a FIDE ID could not be checked or the name differs slightly from the FIDE list.",
          badges: ["Approve", "Reject", "Bulk"],
        },
        {
          title: "Enabling/Disabling Registration",
          content:
            "New tournaments start with self-registration switched on; the form stands directly on the public tournament page. In the settings under 'Self-Service' you switch it off, set a maximum number of players and choose the required information: valid FIDE ID, club, year of birth, federation. A required FIDE ID must be in the imported FIDE list and match the name. You can still add players without this information yourself. Once the tournament runs, self-registration is closed.",
        },
      ],
    },
    {
      id: "publishing",
      title: "Publishing",
      items: [
        {
          title: "Publishing a Tournament",
          content:
            "Use the Publish toggle to make your tournament publicly visible. As long as a tournament is unpublished, it is only visible to logged-in users with access.",
        },
        {
          title: "Public Slug",
          content:
            "Assign a readable slug for a clean URL (e.g., /public/tournaments/club-championship-2026). Without a slug, the internal ID is used.",
        },
        {
          title: "What Becomes Public?",
          content:
            "Standings, pairings, crosstable, player list, and round schedule. Optionally also online registration and the player portal.",
        },
        {
          title: "Push Notifications for Players",
          content:
            "Players, parents and coaches can use 'Notify me' on the public tournament page to be notified when a round is paired. You do not need to do anything: there is no publish step, notifications go out seconds after the round is saved. The pairing preview sends nothing; unpublished tournaments and test copies never send anything. When you change pairings, only the players affected get a 'changed' notification; when you delete a round, its players get 'withdrawn'. You do not see who follows — subscriptions are anonymous. After a backup is restored, everyone has to follow again. The button only appears when the site operator has set up push.",
        },
      ],
    },
    {
      id: "reports-exports",
      title: "Reports & Exports",
      items: [
        {
          title: "Crosstable",
          content:
            "Generate print-ready crosstables with all results. Ideal for posting at the venue and for club websites.",
        },
        {
          title: "Statistics",
          content:
            "Tournament statistics with an overview of result distribution, rating development, and other metrics. Clicking a player's name opens their statistics with wins, draws, losses, colours, average opponent, performance and all games. In a tournament with several stages all stages count together.",
        },
        {
          title: "Custom Report Layouts",
          content:
            "Create and save custom column layouts for reports. Choose which columns (name, club, rating, points, tiebreaks, etc.) appear in which order.",
          badges: ["Custom Layouts"],
        },
        {
          title: "Excel Export",
          content:
            "Export player lists, standings, and results as an Excel file.",
        },
      ],
    },
    {
      id: "kiosk-setup",
      title: "Kiosk setup (hall display)",
      items: [
        {
          title: "Setup page",
          content:
            "At /public/kiosk/<slug>/setup there's a public form that builds the kiosk URL: checkboxes for views (pairings, standings, latest results, crosstable, KO bracket, team standings), rotate on/off, interval (5–600 s), custom title, and external URLs to embed. 'Launch kiosk' opens the URL in a new tab that you can run full-screen.",
          badges: ["Setup", "Stateless"],
        },
        {
          title: "URL parameters",
          content:
            "The configuration lives entirely in query params — no DB row needed. Example: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. You can save one URL per TV (e.g. Hall A: pairings + standings; Hall B: KO bracket + sponsor iframe).",
          badges: ["Query params"],
        },
        {
          title: "Player result entry (submit=1)",
          content:
            "For individual tournaments, `submit=1` enables a tap-to-search dialog. Players tap their name, see their pairing, and report the result. The submission lands in /tournaments/<id>/results with a 'Kiosk' badge, awaiting your approval. Team tournaments stay read-only on the kiosk.",
          badges: ["Tap-to-submit", "Pending"],
        },
        {
          title: "Embedding external pages",
          content:
            "You can rotate arbitrary web pages between the tournament views (sponsor pages, schedules, federations). They're embedded as iframes — some sites block this via X-Frame-Options/CSP, which surfaces visibly at runtime.",
        },
        {
          title: "Refresh",
          content:
            "The kiosk polls data every `interval` seconds in the background. New pairings and results appear automatically without a manual refresh.",
        },
      ],
    },
    {
      id: "dwz-trf-export",
      title: "DWZ, TRF & SWT Export",
      items: [
        {
          title: "DWZ Export (Wertungsportal XML)",
          content:
            "Export the tournament as a DWZ tournament file (schema DSB_DWZ_TournamentReport 2.5) for reporting to the German Chess Federation's Wertungsportal. The file contains all player data and games in the official format and is available for every tournament type.",
          badges: ["DSB", "Wertungsportal"],
        },
        {
          title: "TRF Export",
          content:
            "Export in TRF format (Tournament Report File) for FIDE rating calculation. The standard format for international tournaments.",
          badges: ["FIDE", "TRF"],
        },
        {
          title: "SWT Export (SwissChess, experimental)",
          content:
            "Export the tournament as a SwissChess .SWT file to continue it in SwissChess or hand it in from there: individual and team Swiss and round-robin tournaments; a WAM downloads as a ZIP with one .SWT file per group, and a stage pipeline offers one file per Swiss or round-robin stage. Knockout tournaments are not exported. The export is experimental: so far it has only been checked by importing it back, not yet in SwissChess itself. Before the download a dialog shows what was shortened or left out — open the file in SwissChess and check the lists, cross table and results before you rely on it.",
          badges: ["SwissChess", "SWT"],
        },
      ],
    },
    {
      id: "backup-utilities",
      title: "Backup & Utilities",
      items: [
        {
          title: "Tournament Backup",
          content:
            "Create a complete backup of your tournament as a file. Contains all players, rounds, pairings, and results.",
        },
        {
          title: "Duplicate Tournament",
          content:
            "Create a copy of an existing tournament with all settings and players, but without rounds. Ideal for recurring tournaments. A test copy can also take over the rounds and results, to try something out without touching the original.",
        },
        {
          title: "Convert Tournament Format",
          content:
            "Convert a tournament into another format of its family — individual or team (e.g., Swiss → Round Robin). Before round 1 the whole tournament is converted. After rounds were played, the played rounds are kept and the next round is paired by the new system; a knockout is appended as a new stage after a cut. Conversions that are not possible (e.g., out of a knockout or into WAM) are refused with an explanation and a way out.",
        },
        {
          title: "Split Tournament",
          content:
            "Split a tournament into multiple tournaments — e.g., by categories or groups. Useful for tournaments with separate rating classes.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "wam-tournaments",
      title: "WAM Tournaments",
      items: [
        {
          title: "Group Assignment",
          content:
            "Under 'Assign Groups' you set the group size (4 by default). If the numbers do not work out, only the last groups differ: 22 players make 4, 4, 4, 4, 3, 3. Group 1 is the strongest. Players of the same club are kept apart if nobody has to move by more than one group; what cannot be avoided is marked. The preview shows every move, and you can move players by hand before saving. The rating boost places a player higher for the draw, for example when a rating is out of date. It changes no displayed rating, and only the tournament directors see it.",
          badges: ["Serpentine", "Sequential", "Random"],
        },
        {
          title: "Phases",
          content:
            "A WAM runs in phases: group assignment → group rounds → optionally a knockout stage → final ranking. In the settings you choose the game form of the groups: round robin (the whole schedule at once) or knockout in groups (a small bracket per group, round by round). The game form is fixed after the first pairing. The knockout that follows is a stage of its own, with its own pairings, results and standings tab.",
        },
        {
          title: "Group Standings",
          content:
            "Every group has its own standings table with points and tiebreaks. The public tournament page renders all group tables side by side, and the final ranking merges them by the configured rules. Above pairings, standings and crosstable you choose one group or all. The choice is kept when you change the page and is part of the address, so you can share the link. 'Group sheets' prints one A4 page per group with an empty crosstable and the pairings by round, with the results so far if you want.",
        },
        {
          title: "Knockout Phase in WAM",
          content:
            "Once the group rounds are played, convert the WAM to Knockout on the overview; group rounds not played yet are deleted after you confirm. The same number of players advance from each group (at most the active players of the smallest group), group winners first and seeded across the groups: with two groups A1 meets B2 and B1 meets A2. With an even number of groups no two players of one group meet in the first knockout round; with an odd number they can. The bracket is paired like any knockout (single or double elimination); the players left out are ranked by their group place in the final ranking. If several finals are to follow, use the 'Stages' tab instead.",
        },
      ],
    },
    {
      id: "knockout-tournaments",
      title: "Knockout Tournaments",
      items: [
        {
          title: "Seeding & Bracket Generation",
          content:
            "For a knockout tournament you choose the seeding method (by rating, random, or manual). The bracket tree is generated from there — for non-power-of-two fields, byes are placed in round 1. Knockout Team (KNOCKOUT_TEAM) is also supported.",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "Advancement",
          content:
            "After each round the winners advance automatically into the next bracket round. For Knockout Team, the team result (board sum or match points, depending on configuration) drives advancement.",
        },
        {
          title: "Third-Place Match",
          content:
            "A third-place playoff between the semifinal losers can be enabled. It is paired in parallel with the final and counted in the final ranking.",
          badges: ["Optional"],
        },
      ],
    },
    {
      id: "collaborator-permissions",
      title: "Collaborators & Permissions",
      items: [
        {
          title: "Inviting Collaborators",
          content:
            "You can invite other arbiters as collaborators on your tournament. The setup screen shows a collaborator list with role badges. The search supports pagination so all arbiters are findable even in larger federations.",
          badges: ["Collaborators"],
        },
        {
          title: "Permission FULL",
          content:
            "With the FULL permission a collaborator can do everything you can: change tournament settings, configure tiebreaks, invite further collaborators.",
          badges: ["FULL"],
        },
        {
          title: "Permission OPERATIONS",
          content:
            "OPERATIONS lets a collaborator run the live tournament — generate rounds, enter results, add players, manage registrations, run check-in — without changing the tournament's foundational settings. Ideal for assistant arbiters on game day.",
          badges: ["OPERATIONS"],
        },
      ],
    },
    {
      id: "swt-import-update",
      title: "Import and update from a SwissChess file",
      items: [
        {
          title: "Which file?",
          content:
            "The tournament file (.SWT) as SwissChess saves it in the tournament's folder — not the .SWK, .TMP or .BAK file. A round backup (.R01, .R02, …) works when renamed to .SWT. Individual Swiss and round-robin, team Swiss and team round-robin tournaments; no knockout files; at most 2 MiB. Files of SwissChess 8 are known; a file of another layout is refused with an explanation (what was found, where — round, board, player —, which file is expected and what to do), never misread.",
          badges: ["SwissChess", "SWT"],
        },
        {
          title: "Update a tournament from its file",
          content:
            "If you run the tournament in SwissChess, upload its .SWT file after every pairing or result entry with 'Update from SWT' (tournament overview, or above the pairings): the tournament becomes the file's mirror. Before anything is written the dialog shows every change — players recognised, added, removed, withdrawn, rounds and results changed. Players are matched one by one: FIDE ID, DSB person ID (PKZ), ZPS and member number, name with birth date, unique name — never guessed. Recognised players keep their profile link, check-in and registration; the tournament's settings (name, tiebreaks, visibility, event) stay. A backup 'Before SWT update' is saved first and brings everything back.",
          badges: ["SwissChess", "Mirror"],
        },
        {
          title: "When the update refuses or asks",
          content:
            "Refused (nothing changes, the message names the rows): two players with the same name and no FIDE ID, PKZ or birth date, one ID twice, two teams with the same name, a file of another kind (individual instead of team, another board count), a knockout, WAM or multi-stage tournament. Asked (confirm once): the first update of a tournament not created from the file, a finished tournament, a file in which few players are recognised, a file older than what is entered here, and removing players with an account, a registration or a check-in. Tip: give the players a FIDE ID, PKZ or birth date in SwissChess — then every upload recognises them for certain.",
          badges: ["Explained"],
        },
      ],
    },
    {
      id: "trf-import-tournament",
      title: "Create Tournament from TRF",
      items: [
        {
          title: "FIDE TRF Import",
          content:
            "The TRF import dialog lets you create a complete tournament from a FIDE TRF (Tournament Report File) — including players, rounds, pairings, and results. Useful for continuing a tournament started in another tool, or importing an archive tournament for analysis. SwissChess .SWT files can also be imported directly with 'Import SWT' on the tournaments page: individual and team Swiss and round-robin tournaments (a WAM group file imports as a round robin), no knockout files; tiebreak settings are not taken from the file, and team scoring is read from the file where it shows it, otherwise 2-1-0 match points are assumed.",
          badges: ["FIDE", "TRF", "Import"],
        },
        {
          title: "Status Inferred From Rounds",
          content:
            "Imported tournaments now get the right status instead of always 'SETUP': all rounds played → COMPLETED, some → IN_PROGRESS, none → SETUP. If a finished tournament has no end date, it is back-filled from the start date — otherwise TRF-imported finished events would silently disappear from the public landing.",
          badges: ["Auto-status"],
        },
        {
          title: "German Date Format (DD.MM.YYYY)",
          content:
            "The importer now also recognises the German dotted format 'DD.MM.YYYY' used by Swiss-Chess in its TRF files — not only ISO dates.",
          badges: ["Swiss-Chess"],
        },
      ],
    },
    {
      id: "arbiter-profile",
      title: "Public Arbiter Profile",
      items: [
        {
          title: "Profile Page /public/arbiters/…",
          content:
            "Optionally set up a public arbiter profile: filterable, paginated list of tournaments you've directed, statistics, branding, and social links. Visibility defaults to private — you opt in deliberately from /account/profile.",
          badges: ["Opt-in"],
        },
        {
          title: "Claim TRF Aliases",
          content:
            "TRF imports collect chief-arbiter names as ArbiterAlias entries — every casing variant. Claim aliases on your profile and all matching tournaments are aggregated under your identity.",
          badges: ["Hybrid identity"],
        },
        {
          title: "Stub Pages for Unclaimed Names",
          content:
            "Unclaimed aliases still get a lightweight public stub page with a 'Claim profile' CTA, so the system stays browseable even before profiles are actively set up.",
        },
        {
          title: "Profile Settings (/account/profile)",
          content:
            "/account/profile is where you manage visibility, slug, identity, branding (logo, accent color), social links, and the list of your ArbiterAliases. Slugs are unique — conflicts surface as 409 'slugTaken'.",
        },
        {
          title: "Public APIs & Feeds",
          content:
            "Each arbiter exposes public APIs (tournaments, stats) plus iCal and RSS feeds, ready to embed on club sites or subscribe in calendars.",
          badges: ["iCal", "RSS"],
        },
      ],
    },
    {
      id: "danger-zone",
      title: "Danger Zone (Reset & Delete)",
      items: [
        {
          title: "Who Can Do What",
          content:
            "Reset and Delete sit at the bottom of the /edit page and are visible only to the OWNER — collaborators with FULL cannot trigger them. Both actions require typing the slug exactly; the server re-checks the slug before mutating.",
          badges: ["OWNER-only", "Slug-confirm"],
        },
        {
          title: "Reset: Drop the Play",
          content:
            "Reset writes an auto-backup first, then transactionally drops all rounds (cascading pairings, board pairings, exclusions, result submissions), forbidden pairs, registrations, check-ins, and magic-link tokens. Players, teams, members, and every config table are kept. Status falls back to SETUP.",
          badges: ["Reset", "Backup"],
        },
        {
          title: "Delete: Wipe Everything",
          content:
            "Delete removes the tournament entirely. Before you can confirm you must download a JSON backup — TournamentBackup hangs off the tournament and would otherwise cascade with it. The dialog shows a concrete impact summary ('7 rounds, 224 games, 64 players will be deleted').",
          badges: ["Delete"],
        },
        {
          title: "Auto-Backup Off Warning",
          content:
            "If auto-backup is disabled, the Reset dialog calls it out explicitly — you can still proceed, but the choice is conscious.",
        },
      ],
    },
    {
      id: "stage-pipeline",
      title: "Multi-Stage Tournaments: Building the Pipeline",
      items: [
        {
          title: "What is a stage?",
          content:
            "A tournament can consist of several consecutive stages — for example a Swiss qualifier followed by a knockout final. It stays one tournament with one public address; rounds, pairings and standings hang off their own stage. Classic tournaments are unaffected: internally they have exactly one stage. Up to eight stages are possible.",
          badges: ["1 tournament", "max. 8 stages"],
        },
        {
          title: "Authoring the pipeline in the wizard",
          content:
            "In the wizard, open 'Further stages' under 'System and stages' and set groups, finals and rules there. For an existing tournament, use the 'Stages' page. All stages belong to one tournament with one address; you can change a final's rounds, formats, time control and tiebreaks until its first round exists. Several finals can run at the same time. Under 'Who goes where' you assign places, also 'to the end' or 'only the best', such as all group winners and the 10 best runners-up. The share of points made out of points possible is compared, so the groups may differ in size; level entrants are decided by lot or by hand. Gaps and overlaps are reported. Once the first stage is finished, check the preview and click 'Transfer participants'. Places you do not name are eliminated. A Swiss can be played in groups too: each group is paired on its own and has its own table.",
          badges: ["Wizard"],
        },
        {
          title: "Templates",
          content:
            "The pipeline inside a single tournament is now set up only through the API or the MCP access; existing ones keep running unchanged. There are three templates for it: 'Qualifier + final' (Swiss as a qualifier, then a knockout), 'Groups + knockout' (round-robin groups, the group leaders advance into a knockout) and 'Placement tournament' (Swiss, then a bracket that plays out every place).",
          badges: ["3 templates"],
        },
        {
          title: "Suggestion assistant",
          content:
            "For an expected number of players or teams, optionally with the available rounds as a budget, the API and the MCP access propose matching splits, e.g. 'x Swiss rounds, then a knockout with the top n'.",
        },
        {
          title: "Systems per stage",
          content:
            "Available per stage: Swiss, round-robin (optionally split into 2 to 26 groups, optionally double round), knockout, placement bracket, plus the team variants Swiss team, RR team and knockout team. Rules: team and individual stages may not directly follow each other, a placement bracket cannot be the first stage, and placement brackets are currently individual-only. WAM is not offered here: a WAM tournament gets its knockout stage by converting it to Knockout once its group rounds are played (see WAM tournaments).",
          badges: ["Individual", "Team"],
        },
        {
          title: "Transition rule per stage",
          content:
            "Every stage except the last needs a transition rule: how many advance ('top K', at least 2, or 'top K per group', at least 1 per group) and how they are seeded into the next stage — 'preserve rank', 'cross groups (snake)', 'fixed seeding map' or 'manual at close'. A grouped stage must use 'top K per group'. A knockout stage takes any number of qualifiers: the top seeds get byes up to the next power of two. Only a placement bracket set to 'reject and report' needs a power of two — unless the tie policy is 'all tied entrants advance'.",
          badges: ["Top K", "Seeding"],
        },
        {
          title: "The pipeline is locked once round 1 exists",
          content:
            "Stages can be created, reordered and deleted while the tournament is in setup and no round has been generated; after that the pipeline is locked. A stage's pairing system is immutable in any case, and the last remaining stage cannot be deleted.",
          badges: ["Setup lock"],
        },
      ],
    },
    {
      id: "stage-transitions",
      title: "Multi-Stage Tournaments: Transitions & Final Ranking",
      items: [
        {
          title: "Stage stepper",
          content:
            "The pairings page shows a stepper with every stage, its status (pending, active, completed), the number of rounds played and a playoff badge where applicable. Rounds are only ever generated in the active stage; the generation controls are hidden on the other stages' tabs.",
        },
        {
          title: "Confirming the qualifiers",
          content:
            "Once a stage has been played out, 'Close stage → review advancement' appears. The dialog shows the table with the cut line, the qualifiers and the eliminated entrants, the tiebreak that decided, plus the next stage's seeding or first-round bracket. Only after 'Confirm advancement' can the next round be generated. If the standings change in the meantime, the preview reloads and has to be confirmed again.",
          badges: ["Preview", "Confirmation"],
        },
        {
          title: "Ties at the cut",
          content:
            "Three configurable policies: 'tiebreak decides' (the default — if every tiebreak is equal too, you pick the qualifiers yourself), 'playoff' (a playoff stage is inserted) and 'all tied entrants advance' (the bracket is padded with byes up to the next power of two). Withdrawn entrants never advance; the next active entrants move up and the dialog says so.",
          badges: ["Tiebreak", "Playoff", "All advance"],
        },
        {
          title: "Playoff stages",
          content:
            "A playoff between exactly two entrants is generated as a knockout stage and therefore falls into the configured knockout tiebreak chain if it is drawn; three or more entrants play a single round-robin. Qualifiers that are already settled are written into the next stage immediately, and the playoff winners are appended later. If several groups are tied at their own boundary at once, only manual selection is possible; team playoffs work with exactly two teams.",
          badges: ["2 = knockout", "3+ = round-robin"],
        },
        {
          title: "Manual selection, reopening, audit trail",
          content:
            "You can also set the qualifiers by hand in the dialog; a selection that deviates from the computed order is confirmed once more and recorded with your name. 'Reopen stage' undoes a close — the confirmed qualifiers are discarded and the next stage loses its roster. That only works while the next stage (or an inserted playoff) has no rounds yet. Both actions appear in the activity log as 'stage closed' / 'stage reopened'.",
          badges: ["Audit", "Reopen"],
        },
        {
          title: "Placement round",
          content:
            "A placement bracket plays out every place instead of just the winner: losers keep playing for the lower places, the rounds are labelled 'placement round n' and the individual matches read like 'match for place 5'. It needs a power-of-two field — in the builder you choose between 'pad with byes' and 'reject and report'. Byes go to the top seeds.",
        },
        {
          title: "Stage views, final ranking & exports",
          content:
            "The public tournament page, the pairings and the crosstable all gain a stage tab strip; a knockout stage shows the bracket instead of a crosstable. After the last stage completes, the 'Final ranking' tab merges every stage: whoever got further ranks ahead of everyone eliminated earlier. The Excel export writes one sheet per stage plus an overall sheet (with a partial-standings banner while the tournament is still running). TRF16 can only carry one stage per file, so the tournament overview shows one TRF button per exportable stage (Swiss and round-robin stages only — no knockout, placement or playoff stages). The DWZ export, by contrast, covers the whole tournament across all stages.",
          badges: ["Excel", "TRF16", "DWZ"],
        },
      ],
    },
    {
      id: "knockout-variants",
      title: "Knockout Variants: Double Elimination & Tiebreaks",
      items: [
        {
          title: "Single and double elimination",
          content:
            "Under 'Knockout Settings' you choose the bracket format: single or double elimination. In double elimination a loser moves from the upper to the lower bracket and is out after the next defeat; both brackets are played at the same time, and losers are spread so that rematches come as late as possible. With 'Everyone starts in the upper bracket' off, the lower seeded players start directly in the lower bracket. You say how many start above and below (for example 4 and 8); without numbers it is half and half. You see the byes and change the split on the pairings page before round 1. Double elimination is not yet available for team knockouts — the setting can be saved, but generating round 1 is then rejected.",
          badges: ["Single", "Double", "Team: single only"],
        },
        {
          title: "Grand final rematch",
          content:
            "Double elimination only: off, one match decides, even when its winner comes from the lower bracket. On, a second, deciding match follows if the player from the lower bracket wins the first one. A drawn grand final always has to be decided manually.",
          badges: ["Single final", "Bracket reset"],
        },
        {
          title: "Tiebreak policy for drawn matches",
          content:
            "Four modes: 'manual' (the arbiter picks the winner), 'armageddon only', 'blitz playoff → armageddon' and the 'FIDE chain: rapid → blitz → armageddon'. Rapid and blitz stages are two games each, armageddon is one. Armageddon is asymmetric: White must win, a draw counts as a Black win — which is why the chain always terminates there. Time controls for rapid, blitz and armageddon (White/Black) are configured alongside.",
          badges: ["MANUAL", "ARMAGEDDON", "BLITZ", "FIDE"],
        },
        {
          title: "How a tiebreak round runs",
          content:
            "When you generate the next round, the system creates a separate tiebreak round for the drawn matches only — containing just the affected pairings and labelled with its stage (rapid playoff, blitz playoff, armageddon). Play that round, then generate the next round again. For teams, rapid and blitz replay all boards while armageddon is board 1 only, with draw odds going to the away team. In individual tournaments it appears by itself as soon as a match is level after its games; you choose White of the Armageddon in the match dialog.",
        },
        {
          title: "Resolving drawn matches by hand",
          content:
            "In 'manual' mode — or once the chain is exhausted — the system reports that at least one match ended in a draw. The dialog 'Resolve drawn knockout matches' lets you pick a winner per match and generate the next round from there. The decision is audited and can be overwritten by selecting again.",
        },
        {
          title: "What locks after round 1",
          content:
            "As soon as round 1 is paired, bracket format, games per match, seeding method and, in double elimination, the start in the upper bracket and the grand final rematch are locked (HTTP 409); the tiebreak policy and its time controls stay editable. The drag-and-drop manual seeding editor is only available for individual knockouts with seeding method 'manual' and before the first round. Inside a multi-stage pipeline a knockout stage seeds its qualifiers from the transition, so the tournament's seeding method does not apply there.",
          badges: ["Lock", "409"],
        },
        {
          title: "Views and round labels",
          content:
            "On the pairings page you can switch between bracket tree and round list; in double elimination the upper bracket stands above the lower one with the grand final on the far right, and rounds of both brackets played at the same time share a tab. The public bracket lives at /public/tournaments/<slug>/bracket. Round labels are derived: final, semi-final, quarter-final, otherwise 'round of 16/32/…', in double elimination 'upper R n', 'upper final', 'lower R n', 'lower final' and 'grand final', plus 'match for 3rd place'.",
        },
      ],
    },
    {
      id: "dwz-reports",
      title: "DWZ: List, Preview & Report File",
      items: [
        {
          title: "Where the DWZ list comes from",
          content:
            "The DWZ list is not uploaded but synchronised automatically through the REST interface of the German federation's rating portal. On /rating-lists the DWZ list appears with its validity period, player count and import date; the upload and re-sync buttons there apply to the FIDE lists only.",
          badges: ["REST", "Sync-only"],
        },
        {
          title: "Daily synchronisation",
          content:
            "The DWZ sync runs daily at 03:00 and at server start if the existing list is older than seven days. If the rating portal's data has not changed since the last import, the import is skipped — a list that looks 'not updated' is usually correct rather than broken. A forced re-import is only available through the admin job trigger. Every run produces a job entry; DWZ and FIDE imports lock each other out so the server never carries two large imports at once.",
          badges: ["Daily 03:00", "Skip-if-unchanged"],
        },
        {
          title: "DWZ preview inside a tournament",
          content:
            "The 'DWZ preview' column estimates the new DWZ after every round following the German rating regulations (development coefficient with youth acceleration below 20 and braking below DWZ 1300 on a negative score). Forfeits and byes are ignored. Unrated players only get a first DWZ after at least five games against rated opponents. The basis is the rating frozen at tournament start. The preview is explicitly unofficial — the federation's own evaluation is authoritative.",
          badges: ["Unofficial", "First DWZ after 5 games"],
        },
        {
          title: "The DWZ index matters",
          content:
            "A DWZ is displayed as 'rating - index' (e.g. 1900 - 65). The index caps how far a rating can move and comes from the DWZ list automatically. For a hand-entered player without an index the preview uses the cap for established players rather than the very tight beginner cap. A DWZ of 0 means 'no national rating' — federation members without a DWZ appear that way in the list.",
        },
        {
          title: "Producing the DWZ report file",
          content:
            "'Export DWZ' on the tournament overview produces the XML file for the rating portal (schema DSB_DWZ_TournamentReport 2.5), for every tournament type. Only completed rounds are included; knockout tiebreak rounds (rapid, blitz, armageddon) are excluded, while playoff stages are included. Team events are reported board by board as individual games. The tournament identifier stays stable across repeated exports so corrections can be matched.",
          badges: ["Schema 2.5", "Rating portal"],
        },
        {
          title: "What the export requires",
          content:
            "If mandatory data is missing, the export aborts with a concrete list of defects instead of producing an unusable file: venue, time control, start date, a valid number of rounds, at least two participants, at least one ratable game, plus a birth year and a unique starting rank for every player. The message names the players concerned — fill in the data and export again.",
          badges: ["Pre-flight check"],
        },
        {
          title: "Public federation player search",
          content:
            "Searching the DWZ list also works without logging in (self-registration, player search): at least two characters, limited to 30 requests per IP per minute. A federation player has one record per club — the active one is authoritative and determines the club shown.",
        },
      ],
    },
    {
      id: "wizard-and-expert",
      title: "Wizard & Expert Mode",
      items: [
        {
          title: "Guided wizard",
          content:
            "New tournaments are created at /tournaments/new in five steps: basics, system and stages, formats and weights, registration, summary. A simple tournament needs only a name, a system and rounds; everything else is folded away. Under 'Formats and weights' you can turn on several formats, per pairing or in sections of rounds. 'Automatically fair' gives every format the same weight. Wrong entries are named at once, and nothing is lost when you go back. The summary shows the whole flow; there you can also save the tournament as a draft.",
          badges: ["5 steps"],
        },
        {
          title: "Round suggestion",
          content:
            "Enter the expected number of players and the wizard suggests a round count (e.g. 5 rounds up to 8 players, 7 up to 32, 9 up to 64). The figure is advisory and is not stored. For round-robin and knockout tournaments the round count is derived from the player list anyway.",
        },
        {
          title: "Expert mode",
          content:
            "'Switch to expert mode' opens /tournaments/new/expert with the same form as the tournament settings — every tab on one screen, without step-by-step guidance. It saves through the same path, so the result is identical.",
          badges: ["All tabs"],
        },
      ],
    },
    {
      id: "live-broadcast",
      title: "Live Game Broadcast",
      items: [
        {
          title: "Three source kinds",
          content:
            "The 'Broadcast' tab is where you set up a live source: 'PGN URL' (a continuously updated PGN file as published by DGT LiveChess, LiveChess Cloud or Lichess broadcasts), 'PGN upload' (a file up to 2 MB; re-uploading replaces the previous games) or 'DGT LiveChess' (a direct connection to the LiveChess server on the venue network, with a 'test connection' button). The polling interval is configurable.",
          badges: ["PGN URL", "PGN upload", "DGT"],
        },
        {
          title: "Relay for cloud installations",
          content:
            "If OpenPairing runs in the cloud it cannot reach the venue network. In that case run the bundled relay script (scripts/broadcast-relay.ts) on the tournament laptop with the LiveChess address, the ingest URL and the token shown when the source was created; it pushes the games outward.",
          badges: ["Relay", "Token"],
        },
        {
          title: "Matching games to pairings",
          content:
            "Games are matched to pairings in this order: a manual mapping, then the board number from the PGN (with a configurable board-number offset), and finally name matching. If it stays ambiguous the game is flagged as unmatched and never guessed — you assign it yourself in the dialog.",
          badges: ["Offset", "Manual"],
        },
        {
          title: "Results from the broadcast",
          content:
            "Optionally the broadcast can suggest results. The suggestions land in the same queue as player submissions and are never applied automatically — approval stays with you.",
          badges: ["Opt-in"],
        },
        {
          title: "Public games page",
          content:
            "Spectators watch the boards at /public/tournaments/<slug>/games: diagram, clocks, result and a game viewer for stepping through the moves; live games sort first and the page refreshes itself. The PGN of a round or of the whole tournament can be downloaded. Chess960 games are parsed correctly.",
          badges: ["PGN download"],
        },
      ],
    },
    {
      id: "media-and-description",
      title: "Images, Photos & Tournament Text",
      items: [
        {
          title: "Banner & photo gallery",
          content:
            "The 'Media' tab is where you upload a banner for the top of the public tournament page and up to 20 gallery photos (5 MB each, JPEG/PNG/WebP; they are resized server-side and stored as WebP). Reorder them by dragging; captions are optional.",
          badges: ["max. 20 photos", "5 MB"],
        },
        {
          title: "Approving player photos",
          content:
            "Players can contribute their own photos through the portal. They only appear after your approval under 'awaiting approval'; only approved gallery images are ever public. Captions are stripped of HTML server-side.",
          badges: ["Moderation"],
        },
        {
          title: "Tournament description",
          content:
            "The 'Description' tab holds a rich-text editor (headings, lists, quotes, links, tables) for free-form tournament text shown on the public page. The text can be maintained in both German and English.",
        },
        {
          title: "Importing an existing announcement",
          content:
            "Instead of retyping, upload an existing announcement as .docx, .odt, .pdf or .rtf (max. 10 MB). The text is converted and stays editable in the editor; images are not carried over. Check it before saving — the import replaces the current text.",
          badges: ["docx", "odt", "pdf", "rtf"],
        },
      ],
    },
    {
      id: "activity-and-disputes",
      title: "Activity Log & Result Disputes",
      items: [
        {
          title: "Tournament history",
          content:
            "The 'Activity' tab records every change to the tournament — from pairing generation through result corrections to closing a stage. Filter by severity (info, notice, critical), actor (arbiter, system, player in the portal), entity and time range; each entry expands into a before/after comparison. The owner can export the log as CSV.",
          badges: ["Filters", "Diff", "CSV"],
        },
        {
          title: "Public history",
          content:
            "A subset of the events also appears at /public/tournaments/<slug>/activity. Personal fields (email, phone, birth date, address, membership and FIDE numbers) are stripped, and internal events stay private altogether.",
          badges: ["Redacted"],
        },
        {
          title: "Result disputes",
          content:
            "When a player challenges a confirmed result, a dispute is created. /tournaments/<id>/disputes lists every case with round, players, claimed result, reason and status (pending, resolved, rejected). The page is currently not linked from the tab strip and is opened via its address. Resolving a dispute can carry a corrected result — it is written back into the pairing, the board result and the round score, and audited.",
          badges: ["pending", "resolved", "rejected"],
        },
      ],
    },
    {
      id: "backups-and-restore",
      title: "Backups, Restore & Import",
      items: [
        {
          title: "Automatic restore points",
          content:
            "Before risky operations the system takes a backup by itself. The trigger is listed alongside: pairing generation, pairing regenerated, pairing edited, result overridden, round deletion, bulk player import, type conversion, before restore — plus 'manual' for points you create yourself.",
          badges: ["Auto", "Manual"],
        },
        {
          title: "Restoring and downloading",
          content:
            "In the 'Backups' tab every point can be downloaded, deleted or restored. Restoring replaces all current tournament data with the backup's data — the dialog states that this cannot be undone, and a 'before restore' point is taken automatically first.",
        },
        {
          title: "Creating a tournament from a backup file",
          content:
            "The tournament list offers 'Import backup': a JSON backup file becomes a new tournament — useful for taking over a tournament from another installation or making an archived event readable again.",
          badges: ["JSON"],
        },
        {
          title: "Importing from a TRF URL",
          content:
            "'Import from URL' fetches a FIDE TRF file directly from a public address (e.g. a Lichess Swiss TRF export or a link produced by SwissChess, JaVaFo or bbpPairings) and creates a new tournament with players, rounds and results. Only TRF files are accepted; internal addresses are blocked and size and duration are capped.",
          badges: ["TRF", "URL"],
        },
      ],
    },
    {
      id: "chess960",
      title: "Chess960 (Fischer Random)",
      items: [
        {
          title: "Enabling it and choosing the mode",
          content:
            "The 'Chess960 (Fischer Random)' switch makes every game start from a drawn position; pairing, colours and rating are unchanged. The position mode decides how often a new position is drawn: one position for the whole tournament, one per round (the usual choice) or one per game/board.",
          badges: ["Tournament", "Round", "Game"],
        },
        {
          title: "Position numbers",
          content:
            "Positions are identified by their Scharnagl number 0 to 959; number 518 is the classical starting position. For the 'one position for the whole tournament' mode you can pin a fixed number; leaving the field empty draws randomly when round 1 is generated.",
        },
        {
          title: "Changing and redrawing",
          content:
            "'Change position' lets you set another number for a round or a single game, enter a valid Chess960 FEN, redraw, or redraw every game of a round; the FEN can be copied for boards and displays. The Chess960 switch itself locks once round 1 is paired — per-round positions remain changeable.",
          badges: ["FEN", "Redraw"],
        },
      ],
    },
    {
      id: "arbiter-tools",
      title: "More Tools for Tournament Day",
      items: [
        {
          title: "Check-in dashboard & QR",
          content:
            "When check-in is enabled, the dashboard counts checked-in, pending and total players and shows the method per entry. 'Scan QR code' checks players in through the camera (the codes are signed and verified server-side). 'Mark absentees inactive' flags every player who has not checked in as inactive in one go, so they are not paired.",
          badges: ["QR", "Absentees"],
        },
        {
          title: "Pre-pairing checklist",
          content:
            "On the pairings page, 'Checklist' opens a per-player overview with score, colour history across all rounds, previous opponents including their scores, and the float status (floated up or down). This is the classic check before a pairing is published.",
          badges: ["Colours", "Floats"],
        },
        {
          title: "Autofilling the schedule",
          content:
            "In the 'Schedule' tab, 'Autofill' derives every round date from start date, start time and interval (daily, every 2 days, weekly, or a free number of hours). Individual dates can be overwritten afterwards; 'Clear' resets everything.",
        },
        {
          title: "Moving players to a sibling tournament",
          content:
            "If someone registered in the wrong section, 'Move' transfers them to another tournament of the same event. That only works while neither tournament has started a round; starting rank, board assignment and the frozen start rating are recomputed in the destination, and the move is audited.",
          badges: ["before round 1", "same event"],
        },
      ],
    },
    {
      id: "pre-round-one-and-ux",
      title: "Pre-Round-1 Checks & UX Helpers",
      items: [
        {
          title: "Sort Warning Before Round 1",
          content:
            "Before round 1 is paired, the system checks whether participants are sorted by rating (and, for teams, the board order is correct). If not, a warning lists the affected players or boards — and an audible toast also fires, so the cue isn't lost if the dialog is missed. You can pair anyway or fix the sort first.",
          badges: ["Pre-R1", "Toast"],
        },
        {
          title: "Inline Help in Settings",
          content:
            "The configuration screens for tiebreaks, categories, and prizes carry short inline explanations of every term. Rarely-used options no longer require flipping back to the manual.",
          badges: ["Tooltips"],
        },
        {
          title: "Tiebreaks with Two Decimals",
          content:
            "Standings tiebreak values are rendered consistently with two decimal places (e.g., 12.50 instead of 12.5). This avoids confusion with points and matches DSB-style report output.",
        },
        {
          title: "Invite-Only Registration",
          content:
            "In tournament setup you can flag the event as invite-only. The system generates a secret registration token; the registration page is reachable only via the token URL. The tournament stays publicly visible but participation is controlled.",
          badges: ["Invite-Only"],
        },
      ],
    },
  ],
  adminSection: [
    {
      id: "admin-overview",
      title: "Admin Panel Overview",
      items: [
        {
          title: "Access via /admin",
          content:
            "Users with the ADMIN or SUPER_ADMIN role get a dedicated section under /admin with three tabs: Jobs, System, and Users. All other accounts are redirected to /tournaments.",
          badges: ["ADMIN", "SUPER_ADMIN"],
        },
        {
          title: "Roles & permissions",
          content:
            "One account for everything: every account can play and create its own tournaments. Rights apply per tournament: whoever creates it directs it and can add other accounts as arbiters; only they change results and pairings. Above that are two administration roles: ADMIN (all tournaments/events/rating-lists, user management for accounts without admin rights) and SUPER_ADMIN (everything above, plus promoting others into the admin tier, access to /api/admin/system, and destructive jobs like backup-purge). Only an existing SUPER_ADMIN can grant ADMIN or SUPER_ADMIN.",
          badges: ["ADMIN", "SUPER_ADMIN"],
        },
      ],
    },
    {
      id: "admin-impersonation",
      title: "Impersonation",
      items: [
        {
          title: "Sign In As Another User",
          content:
            "From the Users tab, an ADMIN can impersonate another user — useful for support and reproducing reported issues. The original admin stays linked in the background.",
          badges: ["Support"],
        },
        {
          title: "Banner & Safety",
          content:
            "While impersonation is active, every page shows a banner with the impersonated user's name and the original admin's name. The banner sits in normal document flow (not sticky), so it doesn't overlap with the navbar.",
        },
        {
          title: "Ending Impersonation",
          content:
            "POST /api/auth/end-impersonation ends the session and restores the original account. Anonymous callers get 401, authenticated callers without an active impersonation get 400 — clean status codes for monitoring.",
          badges: ["401 vs 400"],
        },
      ],
    },
    {
      id: "admin-users",
      title: "User Management",
      items: [
        {
          title: "List & Create Users",
          content:
            "The Users tab lists every account with email, role, and creation date. 'Create new' provisions a user with a temporary password — that password is shown once.",
        },
        {
          title: "Change Role",
          content:
            "A click changes a user's role. The bootstrap system admin is protected against accidental demotion — it keeps its admin rights.",
          badges: ["Bootstrap protection"],
        },
        {
          title: "Reset Password",
          content:
            "'Reset password' generates a new temporary password for the user. The user is prompted to change it on next login.",
        },
        {
          title: "Delete User",
          content:
            "Deleting a user cascades through their tournaments per the schema; it should be done deliberately.",
        },
      ],
    },
    {
      id: "admin-jobs",
      title: "Jobs & Manual Triggers",
      items: [
        {
          title: "Run Jobs",
          content:
            "From the Jobs tab you can manually trigger three background jobs: DWZ sync (re-import the rating list), DB backup (PostgreSQL dump), and backup purge (delete old backups per retention policy). Every start records a JobRun row.",
          badges: ["DWZ", "DB Backup", "Purge"],
        },
        {
          title: "Live Output (SSE)",
          content:
            "While a job runs its output streams to the browser via Server-Sent Events. You see progress, errors, and final status without reloading.",
        },
        {
          title: "Job History",
          content:
            "JobRuns persist with start/end timestamps, duration, exit status, and an output snippet. Use the history to verify, e.g., last night's backup cron actually succeeded.",
        },
        {
          title: "DWZ Force Resync",
          content:
            "The manual DWZ trigger ignores caching heuristics and re-imports the DSB list completely. Useful when stale data lingers after a list change.",
          badges: ["Force resync"],
        },
      ],
    },
    {
      id: "admin-system",
      title: "System Status",
      items: [
        {
          title: "Database & Migrations",
          content:
            "The System tab probes the DB connection and shows the latest applied Prisma migration. Helpful for confirming that all running pods/containers are on the same schema.",
        },
        {
          title: "Cron Status",
          content:
            "For every built-in cron (DWZ sync, backup, backup purge, daily summary) the timestamp of the last successful run is shown. A missing entry means the job did not run or is disabled.",
        },
        {
          title: "Environment Variables",
          content:
            "Critical env variables (DATABASE_URL, NEXTAUTH_URL, SMTP_*, ADMIN_NOTIFICATION_EMAIL, etc.) are listed with their presence status — values are NOT shown, only 'set' / 'missing'. Lets you spot configuration gaps without leaking secrets.",
          badges: ["Masked"],
        },
        {
          title: "Runtime Info",
          content:
            "Node version, server time, and the container's Node heap cap (1536 MB) are shown. The cap is intentional: it surfaces out-of-memory situations before the kernel OOM-killer terminates the process.",
        },
      ],
    },
    {
      id: "admin-notifications",
      title: "Failure Notifications",
      items: [
        {
          title: "Recipient",
          content:
            "Whoever is configured in ADMIN_NOTIFICATION_EMAIL receives critical-incident emails. If unset, alerts are silently dropped — set it.",
        },
        {
          title: "What Triggers an Alert",
          content:
            "Alerts fire on: HTTP 5xx responses, monitored 4xx codes (403/409/413), failed imports (rating lists, TRF), failed backups, uncaught exceptions, and OOM aborts.",
          badges: ["5xx", "Import", "Backup", "OOM"],
        },
        {
          title: "Deduplication",
          content:
            "Identical errors are coalesced over a sliding window (fingerprint + category) so a 5xx storm doesn't generate hundreds of emails. Window length is configurable via ADMIN_NOTIFICATION_DEDUP_MINUTES.",
        },
        {
          title: "OOM Watcher (Sidecar)",
          content:
            "A separate Docker container watches the app container's logs for OOM/abort patterns and emails the admin even if the app process is no longer functional. You stay informed across hard crashes.",
          badges: ["Docker", "Sidecar"],
        },
        {
          title: "Daily Summary",
          content:
            "Optionally a cron sends a daily digest of every alert from the last 24 h — including those suppressed by deduplication. Useful for spotting things that flew under the radar.",
          badges: ["Daily summary"],
        },
      ],
    },
    {
      id: "admin-directories",
      title: "Directories, Rankings & Audit Log",
      items: [
        {
          title: "Further admin tabs",
          content:
            "Besides Jobs, System and Users there are the 'Clubs' tab and — for SUPER_ADMIN only — 'Audit log'. The audit log lists user events (created, updated, role changed, deleted, impersonated, password reset) and changes to system settings with timestamp, actor and affected account, 50 entries per page.",
          badges: ["Clubs", "Audit log"],
        },
        {
          title: "Rebuilding the club directory and rankings",
          content:
            "The public club directory and the player rankings are derived from the rating lists and are rebuilt after every successful DWZ or FIDE import (job kinds 'club directory rebuild' and 'ranking rebuild'). A failed rebuild leaves the import itself valid; the rebuild can also be triggered by hand, and whatever is missing is caught up at server start.",
          badges: ["After import", "Manual"],
        },
        {
          title: "Club coordinates",
          content:
            "The 'Clubs' tab is where coordinates for the club map are maintained; a bundled place directory fills in missing locations automatically. Clubs that no longer appear in any list are zeroed rather than deleted, so coordinates entered once are preserved.",
          badges: ["Map"],
        },
      ],
    },
    {
      id: "admin-rating-lists",
      title: "Rating-List Import (Idempotent)",
      items: [
        {
          title: "Resume on Partial Failure",
          content:
            "If a rating-list import dies partway through (e.g. network hiccup), the next run resumes from where it left off rather than starting over. Implemented via partial unique indexes (pkz for DWZ, fideId for FIDE) and skipDuplicates.",
        },
        {
          title: "Atomic Swap",
          content:
            "Re-uploading a list does not first wipe the old table — search stays available throughout the import. Only at the end does the system atomically swap to the new list, so there is no empty-search window.",
          badges: ["No-downtime"],
        },
        {
          title: "Partial Data Hidden",
          content:
            "An import that has not completed yet is not exposed in the public search. Players never see a 'half-loaded' list mid-import.",
        },
      ],
    },
  ],
  developerSection: [
    {
      id: "mcp",
      title: "AI assistants (MCP)",
      items: [
        {
          title: "What the MCP server offers",
          content:
            "OpenPairing runs a Model Context Protocol server at /api/mcp (Streamable HTTP), so AI assistants such as Claude can look up chess data directly. No account is needed for the public tools: published tournaments with standings, pairings, crosstables, brackets, schedules and game PGNs, DWZ/FIDE player search and rating history, clubs, rankings and the legacy DWZ archive.",
          badges: ["MCP", "Streamable HTTP"],
          code: MCP_SNIPPETS.endpoint,
        },
        {
          title: "Config file for HTTP clients",
          content:
            "Clients that accept remote MCP servers in an mcpServers JSON configuration (for example Cursor) need only this entry, no account required. In Claude Desktop or on claude.ai, add the address above as a custom connector instead (Settings → Connectors).",
          badges: ["JSON"],
          code: MCP_SNIPPETS.httpConfig,
        },
        {
          title: "Claude Code (command line)",
          content:
            "Run this command in your project to register the server in Claude Code; add --scope user to make it available in all projects. Inside Claude Code, /mcp shows whether the connection works.",
          badges: ["Claude Code"],
          code: MCP_SNIPPETS.claudeCode,
        },
        {
          title: "Clients with stdio only",
          content:
            "Clients that can only start local programs (stdio), such as claude_desktop_config.json in Claude Desktop, connect through the mcp-remote bridge. It needs Node.js; npx downloads it on the first start.",
          badges: ["stdio", "mcp-remote"],
          code: MCP_SNIPPETS.stdioConfig,
        },
        {
          title: "Arbiters & admins: personal API token",
          content:
            "With a personal API token, sent as an Authorization header, arbiters and admins get the full catalogue: tournament setup, players, rounds, results, exports and administration. The token can do what your role allows, either read-only or read-write; irreversible actions such as deleting or resetting also need the separate 'Allow destructive actions' flag. Add ?profile=lean (90 tools), core (154, default) or full (187) to the URL to choose the tool set.",
          badges: ["Bearer"],
          code: MCP_SNIPPETS.httpConfigToken,
          href: { label: "Create an API token", url: API_TOKENS_URL },
        },
        {
          title: "Token in Claude Code and stdio clients",
          content:
            "In Claude Code, pass the token with --header as shown. For mcp-remote, append \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" to args and set OPENPAIRING_AUTH to \"Bearer opk_…\" under env, which keeps the token out of process listings.",
          badges: ["Claude Code", "mcp-remote"],
          code: MCP_SNIPPETS.claudeCodeToken,
        },
      ],
    },
    {
      id: "dev-project-layout",
      title: "Project Layout & Conventions",
      items: [
        {
          title: "Directories",
          content:
            "src/app/ (Next.js App Router), src/lib/ (business logic), src/components/ (UI), prisma/ (schema, migrations, seed), e2e/ (Playwright tests + fixtures), bin/ (external pairing binaries). Path alias '@/' points to 'src/'.",
        },
        {
          title: "Read CLAUDE.md & AGENTS.md",
          content:
            "Both files at the repo root cover project rules. They flag that Next.js 16 has breaking changes — consult node_modules/next/dist/docs/ before writing new framework code.",
        },
        {
          title: "Tech Stack",
          content:
            "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (external).",
        },
      ],
    },
    {
      id: "dev-scripts",
      title: "NPM Scripts",
      items: [
        {
          title: "Dev, Build, Lint",
          content:
            "npm run dev (dev server on localhost:3000), npm run build (production build), npm run lint (ESLint), npm test (Vitest run-once), npm run test:watch (Vitest watch).",
        },
        {
          title: "Fetch External Binaries",
          content:
            "npm run install-bbp downloads the bbpPairings binary into ./bin/. npm run install-javafo fetches the alternative JaVaFo engine. Without these, Swiss pairing generation fails.",
        },
        {
          title: "Seed Data",
          content:
            "npm run seed runs prisma/seed.ts and creates about 70 demo tournaments of all seven tournament types (every status), plus an event and two rating lists. All carry the prefix 'DEMO ' (slugs 'demo-…'); 'TEST ' rows of an older seed are cleaned up. The offline version loads the same data from its empty tournament list ('Load demo tournaments') and removes exactly that data again.",
        },
        {
          title: "End-to-End Tests",
          content:
            "npm run test:e2e launches the Playwright suite via ./e2e/run.sh. test:e2e:api runs only the API driver, test:e2e:ui only the UI driver. Both use the same fixtures from e2e/fixtures/.",
        },
      ],
    },
    {
      id: "dev-prisma",
      title: "Database & Prisma",
      items: [
        {
          title: "Create a Migration",
          content:
            "npx prisma migrate dev --name <name> generates a new migration from the modified prisma/schema.prisma and applies it to the dev DB.",
        },
        {
          title: "Regenerate the Client",
          content:
            "npx prisma generate refreshes the generated Prisma client. Output path: src/generated/prisma — by convention the client lives there, not in node_modules.",
        },
        {
          title: "Schema Models",
          content:
            "Core models: User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Config: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken.",
        },
        {
          title: "Local Postgres",
          content:
            "docker compose up -d starts the PostgreSQL 16 container plus the backup and OOM-watcher sidecars. The Caddy profile activates only in 'prod'.",
        },
      ],
    },
    {
      id: "dev-tests",
      title: "Tests",
      items: [
        {
          title: "Vitest Setup",
          content:
            "vitest.config.ts has globals enabled (no describe/it/expect imports needed) and knows the '@/' alias. Setup file: src/test/setup-intl.ts (i18n fixtures).",
        },
        {
          title: "Run a Single Test",
          content:
            "npx vitest run src/lib/category — the whole directory. npx vitest run src/lib/tiebreak/koya.test.ts — one file. Tests live in __tests__/ folders next to the source.",
        },
        {
          title: "Real-World TRF Fixtures",
          content:
            "e2e/fixtures/ holds 11 real SwissChess TRF files for the smoke harness. When changing file-format I/O, always test against real producer files, not just hand-crafted samples.",
          badges: ["TRF", "Real-world"],
        },
        {
          title: "Playwright (E2E)",
          content:
            "e2e/run.sh knows the 'api' and 'ui' drivers. The strategy pattern lets the same test case run as either an HTTP request or via the UI — fast feedback and realistic regression in one suite.",
        },
      ],
    },
    {
      id: "dev-extending",
      title: "Extension Points",
      items: [
        {
          title: "Adding a Pairing Engine",
          content:
            "Create a new engine implementing the Engine interface in src/lib/pairing/ and register it in the factory engine.ts. Communication is via TRF (trf-writer.ts and output-parser.ts) — Round-Robin uses Berger tables instead and needs no external binary.",
        },
        {
          title: "Adding a Tiebreak",
          content:
            "Write a pure function in src/lib/tiebreak/ with signature (context: TiebreakContext) => number[] and register it in registry.ts. For team variants mirror it in team-registry.ts/team-calculator.ts. Tests in the colocated __tests__/.",
        },
        {
          title: "Category Filters",
          content:
            "src/lib/category/ defines the four filter types: AGE (youth), AGE_MIN (seniors), RATING, and GRADE (school grade range). New filters follow the same pattern: pure function + Zod schema in src/lib/validations/.",
        },
      ],
    },
    {
      id: "dev-i18n",
      title: "Internationalisation",
      items: [
        {
          title: "next-intl Setup",
          content:
            "next-intl with default locale German, cookie-based, no URL prefix. Translations live in messages/de.json and messages/en.json. Server-side via getTranslations() from next-intl/server.",
        },
        {
          title: "Help Page Is Separate",
          content:
            "This Help page (src/app/help/content.ts) intentionally has its own literals (contentDe and contentEn), not in messages/. That keeps in-app help texts and the help overview decoupled — the test src/i18n/__tests__/tournament-help-keys.test.ts guards the boundary.",
        },
      ],
    },
    {
      id: "dev-instrumentation",
      title: "Instrumentation & Auth",
      items: [
        {
          title: "Server Startup Hooks",
          content:
            "src/instrumentation.ts implements Next.js' register() (env validation, admin bootstrap, DWZ + backup-purge crons, unhandledRejection/uncaughtException handlers) and onRequestError(), which forwards route-handler errors to the admin notifier.",
        },
        {
          title: "Auth Helpers",
          content:
            "src/lib/auth-helpers.ts provides requireAuth(), requireTournamentAccess() (ownership + collaborator check), and requireAdmin() (ADMIN role). API routes should always be guarded by one of these helpers rather than ad-hoc checks.",
        },
        {
          title: "Admin Notifier",
          content:
            "src/lib/notify/notify-admin.ts is the central entry point for alerts. It never throws, deduplicates by fingerprint+category+window, and is wired via SMTP. Categories are maintained in src/lib/notify/categories.ts (HTTP_5XX, BACKUP_FAILURE, IMPORT_FAILURE, UNCAUGHT_EXCEPTION, OOM).",
        },
      ],
    },
  ],
};

// Non-source-language help content lives in sibling files (content.<locale>.ts)
// to keep this module readable. Re-exported here so every supported locale
// imports from a single "./content" entry point. fr/ro are hand-translated;
// the rest are machine-translated to match the chess-results.com language set.
export { contentFr } from "./content.fr";
export { contentRo } from "./content.ro";
export { contentAr } from "./content.ar";
export { contentHy } from "./content.hy";
export { contentAz } from "./content.az";
export { contentBs } from "./content.bs";
export { contentBg } from "./content.bg";
export { contentCa } from "./content.ca";
export { contentZh } from "./content.zh";
export { contentHr } from "./content.hr";
export { contentCs } from "./content.cs";
export { contentDa } from "./content.da";
export { contentFi } from "./content.fi";
export { contentEl } from "./content.el";
export { contentId } from "./content.id";
export { contentIt } from "./content.it";
export { contentJa } from "./content.ja";
export { contentMk } from "./content.mk";
export { contentLt } from "./content.lt";
export { contentNl } from "./content.nl";
export { contentPl } from "./content.pl";
export { contentPt } from "./content.pt";
export { contentRu } from "./content.ru";
export { contentSr } from "./content.sr";
export { contentSk } from "./content.sk";
export { contentSv } from "./content.sv";
export { contentTr } from "./content.tr";
export { contentUk } from "./content.uk";
export { contentVi } from "./content.vi";
