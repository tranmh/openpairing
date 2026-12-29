/**
 * The user guide of team leagues (docs/plans/team-leagues.md, Phase 6):
 * `/help/leagues`. Hand-authored in German and English, like the offline
 * guide (`/help/offline`); the other 29 locales show the English guide with
 * a note — the guide names screens and rules that change with the feature,
 * and a machine translation would drift from them. The SVW WTO sections
 * follow docs/plans/league-wto-rules.md (the WTO text decides).
 */
import type { Locale } from "@/i18n/config";

export interface LeagueGuideSection {
  id: string;
  title: string;
  paragraphs: string[];
}

export interface LeagueGuide {
  title: string;
  intro: string;
  sections: LeagueGuideSection[];
  untranslatedNote: string;
}

export const LEAGUE_GUIDE_TRANSLATED = ["de", "en"] as const;

const de: LeagueGuide = {
  title: "Mannschaftsligen",
  intro:
    "Eine Ligasaison fasst die Staffeln einer Saison zusammen: jede Staffel ist ein Mannschaftsturnier (Rundenturnier, Schweizer System oder Pokal), die Saison eine Veranstaltung der Art „Ligasaison“. Vereine mit ihren Spiellokalen, Mannschaftsführer, Ergebnismeldungen und die öffentlichen Ligaseiten bauen darauf auf.",
  sections: [
    {
      id: "saison",
      title: "Saison und Staffeln",
      paragraphs: [
        "Eine Veranstaltung der Art „Ligasaison“ anlegen, dann die Staffeln als Mannschaftsturniere in ihr. Im Ligenplan der Saison bekommt jede Staffel ihre Spielklasse, die Staffel darüber und die Zahl der Auf- und Absteiger; eine Vorlage der Turnierordnung (z. B. SVW) setzt Wertung, Optionen und Feinwertungen zusammen.",
        "Am Saisonende legt „Nächste Saison anlegen“ (im Ligenplan) die neue Saison an: Auf- und Absteiger wechseln die Staffel, die Mannschaften und Einstellungen werden übernommen. Eine Staffel, deren Tabelle noch nicht endgültig ist, verhindert das mit einer Erklärung. Was dabei nach der WTO gilt, steht unter „Nächste Saison“.",
      ],
    },
    {
      id: "wto",
      title: "Die SVW-WTO als Vorgabe",
      paragraphs: [
        "Grundlage ist die Wettkampf- und Turnierordnung (WTO) des Schachverbands Württemberg in der Fassung vom 28.06.2025. Eine Staffel, die in einer Ligasaison angelegt oder in eine verschoben wird und noch keine eigene Ligaeinstellung hat, bekommt die SVW-Vorlage automatisch: Mannschaftspunkte 2 / 1 / 0, Feinwertung nach Brettpunkten, direktem Vergleich und Berliner Wertung der direkten Begegnungen (§ 15 (1), (2)), Abzug nach § 15 (6) auch beim Titel, Streichung bzw. kampflose Wertung zurückgezogener Mannschaften ab 50 % (§ 8 (2)), Meldung durch den Heim-Mannschaftsführer (§ 13 (1) e) und die Regeln zu Meldelisten, Aufstellungen und Verlegungen unten.",
        "Die Vorgabe überschreibt nie etwas: eine Staffel mit eigenen Einstellungen behält sie, „Nächste Saison anlegen“ übernimmt die der Vorgängerstaffel. Jeder Wert ist unter Einstellungen → Sonstiges änderbar, z. B. für eine Ober- oder Verbandsliga (Spitzenbretter, Jugendplätze 17 / 18, Nachmeldungen bis 31.12.) oder eine Frauenliga (vier Bretter, Gastspielerinnen). Die Vorlagen anderer Verbände (Hessen, NRW, Bundesliga) wählt man im Ligenplan; die Regeln zu Listen und Aufstellungen sind dort die der SVW-WTO.",
      ],
    },
    {
      id: "vereine",
      title: "Vereine, Spiellokale, Mannschaften",
      paragraphs: [
        "Unter „Ligavereine“ stehen die Vereine mit Spiellokalen und Kontaktdaten. Die Kontaktdaten sehen nur der Anleger des Vereins und seine Vereinsadministratoren; öffentlich erscheinen Name, Internetseite und Spiellokale.",
        "Eine Mannschaft wird in der Mannschaftsliste einem Verein und einer Mannschaftsnummer zugeordnet („SK Beispiel II“). Den ersten Vereinsadministrator ernennt der Anleger des Vereins auf der Vereinsseite.",
        "Eine Spielgemeinschaft (§ 7) bekommt im selben Dialog einen Zweitverein; ihre Liste steht auf der Meldeliste des Hauptvereins. Ob eine Staffel Spielgemeinschaften zulässt und ob sie aufsteigen dürfen (§ 7 (3): nicht aus der Kreisklasse), stellt der Staffelleiter ein.",
        "Solange keine der beiden Staffeln eine Runde hat, verschiebt der Staffelleiter eine Mannschaft in der Mannschaftsliste in eine andere Staffel derselben Saison; Spieler, Verein, Nummer und Mannschaftsführer gehen mit.",
      ],
    },
    {
      id: "mannschaftsmeldung",
      title: "Mannschaftsmeldung (§ 12)",
      paragraphs: [
        "Jeder Verein führt eine Meldeliste je Saison (Saison → Mannschaftsmeldungen). Daraus ergibt sich die Liste jeder Mannschaft: ihre Stammspieler in der Reihenfolge der Vereinsliste, dann ihre Ersatzspieler auf den Plätzen dahinter. Eine Liste hat höchstens 16 Spieler; die ersten acht (so viele wie Bretter) müssen Stammspieler sein — mehr Stammspieler sind erlaubt (§ 12 (1)). Eine Ober- oder Verbandsliga kann zwei Jugendliche unter 20 auf den Plätzen 17 und 18 zulassen und verlangen, dass an den ersten beiden Brettern zwei der fünf wertungsstärksten Spieler der Liste stehen (DWZ vor Elo).",
        "Ein Spieler steht auf höchstens zwei Mannschaftslisten der Saison, ist Stammspieler nur einer Mannschaft und Ersatzspieler nur in einer ranghöheren (§ 12 (3)). Gastspieler gibt es in der Männerliga nicht (§ 6 (1)). Ein Verstoß ist eine erklärte Sperre: der Staffelleiter kann sie annehmen, ein Vereinsadministrator nicht. Zu wenige Stammspieler werden erst bei der Teilnahmebestätigung geprüft — eine Liste entsteht Eintrag für Eintrag.",
        "Festgespielt (§ 12 (3) Satz 3): Nach der dritten Nominierung in der ranghöheren Mannschaft ist ein Ersatzspieler für den Rest der Saison nicht mehr in der rangniederen Mannschaft spielberechtigt, deren Stammspieler er ist. Nominierung heißt: auf dem Spielbericht notiert, ob mit Ergebnis oder nicht.",
        "Jede Mannschaft wird jede Saison neu gemeldet: der Mannschaftsführer (oder ein Vereinsadministrator einer delegierten Mannschaft) bestätigt die Teilnahme auf seiner Seite unter „Meine Mannschaften“, der Staffelleiter in der Mannschaftsliste. Nach der Frist oder mit zu wenigen Stammspielern nimmt nur der Staffelleiter die Bestätigung an. Vor Runde 1 nennt die Bereitschaftsanzeige die Mannschaften ohne Bestätigung.",
      ],
    },
    {
      id: "nachmeldungen",
      title: "Änderungen während der Saison (§ 12 (2))",
      paragraphs: [
        "Vor Runde 1 gilt die Meldefrist der Saison. Ab Runde 1 sind Nachmeldungen bis zur drittletzten Runde der Staffel möglich (in der Ober- und Verbandsliga stellt der Staffelleiter stattdessen den 31.12. ein); danach lehnt das Programm die Änderung eines Vereins ab, der Staffelleiter bekommt eine erklärte Sperre. Ein Nachgemeldeter darf an beliebiger Stelle der Reihenfolge stehen.",
        "Jede Änderung eines Vereins ab Runde 1 bleibt „offen“ und als Nachmeldung markiert, bis der Staffelleiter sie genehmigt — die endgültige Spielberechtigung erteilt die Spielleitung (§ 6 (3)). Bei einer Genehmigung bekommen die Mannschaftsführer der Staffeln, in denen der Verein spielt, eine E-Mail, bei einer Ablehnung die Vereinsadministratoren.",
        "Ummeldungen sind nicht statthaft: einen Spieler auf eine andere Mannschaft umsetzen, einen schon nominierten Spieler streichen oder die Reihenfolge einer begonnenen Mannschaft ändern ist eine Sperre, die nur der Staffelleiter annimmt (z. B. für eine Korrektur).",
      ],
    },
    {
      id: "spieltage",
      title: "Spieltage, Termine, Verlegungen",
      paragraphs: [
        "Ein Rundenturnier erzeugt den ganzen Spielplan auf einmal. Termin und Spiellokal eines Kampfes kommen aus dem Rundenplan und dem Heimverein; abweichende Angaben trägt der Staffelleiter am Kampf ein.",
        "Eine Verlegung beantragt ein Mannschaftsführer, die andere Mannschaft stimmt zu, der Staffelleiter entscheidet. Verlegte Kämpfe sind in allen Spielplänen und Kalendern markiert.",
        "Grenzen nach § 14 (6): Kämpfe der letzten Runde werden nicht verlegt, weder vor noch zurück; ein verlegter Kampf ist bis zur nächsten Runde zu spielen — ein Termin nach dem Spieltag der nächsten Runde ist eine Sperre, derselbe Tag nicht (ohne Spieltag der nächsten Runde keine Sperre). Beides sind erklärte Sperren, die der Staffelleiter annehmen kann; ein Antrag nennt sie schon vorher. Antrag, Zustimmung und Entscheidung gehen per E-Mail an die Beteiligten: Mannschaftsführer, Staffelleiter und bei der Entscheidung auch die Kontaktadressen beider Vereine.",
      ],
    },
    {
      id: "meldung",
      title: "Aufstellungen und Ergebnismeldung",
      paragraphs: [
        "Mit Aufstellungen melden die Mannschaftsführer ihre Bretter vor dem Kampf; die Gegner sehen sie erst, wenn beide gemeldet haben. Der Heim-Mannschaftsführer meldet das Ergebnis (§ 13 (1) e). Was dann gilt, bestimmt die Einstellung „Wer über die Meldung eines Mannschaftsführers entscheidet“: „Die Meldung gilt sofort“ (Vorgabe) — das Ergebnis zählt, der Gegner kann widersprechen, auch nach Rundenabschluss; „Der andere Mannschaftsführer bestätigt“ — es zählt nach der Bestätigung; „Der Staffelleiter genehmigt“ — es zählt erst mit der Genehmigung. Ein Widerspruch hält die Runde offen, bis der Staffelleiter entscheidet.",
        "Ob ein noch nicht genehmigtes Ergebnis öffentlich erscheint, entscheidet die Einstellung „Ergebnisse der Mannschaftsführer vor der Freigabe öffentlich zeigen“: an — es zählt in der Tabelle und ist als „unbestätigt“ markiert; aus — es bleibt bis zur Genehmigung zurückgehalten und zählt nirgends öffentlich. Ebenso werden Aufstellungen nur veröffentlicht, wenn die Staffel es erlaubt oder ein Ergebnis des Kampfes öffentlich ist.",
        "Eine Wertung durch den Staffelleiter (z. B. kampflos gewertet) ersetzt für Tabelle und Statistik das gespielte Ergebnis und ist als solche gekennzeichnet.",
      ],
    },
    {
      id: "spieltag-regeln",
      title: "Regelverstöße am Spieltag (§ 12 (4), § 14 (3), § 15)",
      paragraphs: [
        "Eine Aufstellung mit Regelverstoß wird gespielt und danach gewertet: Mit der Vorgabe „Bretter bilden, Staffelleiter warnen“ werden die Bretter gebildet, jeder Verstoß als Befund gespeichert und der Staffelleiter per E-Mail informiert; die Mannschaftsführer sehen die Befunde ihrer Aufstellung, öffentlich erscheinen sie nie. „Auf den Staffelleiter warten“ hält die Aufstellung bis zu seiner Entscheidung. Abgelehnt wird nur, was nicht geht: derselbe Spieler zweimal oder ein Spieler, der auf keiner Liste des Vereins steht.",
        "Geprüft werden u. a.: die Reihenfolge der Mannschaftsliste (§ 13 (1) a), nur Spieler der eigenen Liste, festgespielt, ein Spieler je Spieltag nur für eine Mannschaft — Samstag und Sonntag eines Wochenendes sind ein Spieltag, bei einer Verlegung zählt auch der ursprüngliche Tag (§ 12 (4)) — und zweimal unentschuldigt kampflos in derselben Mannschaft (§ 14 (3) Satz 4: danach nicht mehr spielberechtigt). Bei der Ergebnismeldung wird erneut geprüft; bei zwei Nominierungen am selben Spieltag trifft der Befund nur die falsche (§ 15 (4) Satz 3, § 15 (3) Satz 4).",
        "Weniger als vier Spieler an den Brettern (bei acht Brettern; sonst die Hälfte, § 15 (7)): der Kampf wird mit der Meldung automatisch für den Gegner gewonnen gewertet (§ 15 (3) Satz 1); der Staffelleiter kann das aufheben. Falsche Reihenfolge (§ 15 (3) Satz 3) und nicht spielberechtigte Spieler (§ 15 (4): der ganze Kampf 0:8) wertet der Staffelleiter mit einem Klick im Spielbericht, die Folge wird vorher angezeigt. Die gespielten Partien bleiben für die DWZ-Auswertung erhalten.",
      ],
    },
    {
      id: "rueckzug",
      title: "Rückzug einer Mannschaft (§ 8 (2))",
      paragraphs: [
        "Zieht sich in einem Rundenturnier eine Mannschaft nach Beginn zurück, zeigt der Dialog vor dem Speichern, was folgt: Sind weniger als 50 % ihrer Kämpfe regulär beendet (mit mindestens einer gespielten Partie; ein rein kampfloser Kampf zählt nicht), werden alle ihre Kämpfe gestrichen und nicht gewertet. Ab 50 % werden ihre restlichen Kämpfe als kampflos verloren gewertet (jedes Brett -:+); in einem unterbrochenen Kampf behält eine schon gespielte Partie ihr Ergebnis für die DWZ.",
        "Gestrichene Kämpfe halten keine Runde offen und nehmen keine Aufstellung, Meldung, Verlegung oder Ergebnis mehr an. Wird die Mannschaft wieder aufgenommen, werden die kampflosen Wertungen zurückgesetzt, soweit niemand sie geändert hat. Im Schweizer System und im Pokal gibt es nur die Streichung. Am Saisonende steigt die zurückgezogene Mannschaft ab (§ 11 (3)).",
      ],
    },
    {
      id: "naechste-saison",
      title: "Nächste Saison (§ 11)",
      paragraphs: [
        "„Nächste Saison anlegen“ zeigt zuerst einen Vorschlag zur Prüfung: jede Staffel der neuen Saison mit ihrer Größe gegen die Sollgröße, die Zahl der Absteiger und eine Auswahl der Staffel für jede Mannschaft. Jede Änderung berechnet den Vorschlag neu. Abstiegszahl: so viele, dass die Staffel wieder ihre Sollgröße hat, höchstens die eingestellte Obergrenze; „Absteiger von außerhalb“ (z. B. aus der Baden-Württemberg-Liga) zählen mit (§ 11 (1), (2)).",
        "Eine zurückgezogene Mannschaft steigt zusätzlich zu den Abstiegsplätzen ab; die Staffel darunter spielt dann mit einer Mannschaft mehr (§ 11 (3)). Verzichtet ein Aufsteiger, steigt der erste Nichtaufsteiger nach; verzichtet auch der, steigt aus der Staffel darüber eine Mannschaft weniger ab; verzichtet die so gehaltene Mannschaft auf den Klassenerhalt, steigt der 2. Nachrücker auf (§ 11 (4)). Geteilte Plätze an einer Grenze entscheidet der Staffelleiter im Dialog; jede Mannschaft kann er von Hand einteilen oder „nimmt nicht teil“ wählen.",
        "Beim Anlegen werden Mannschaften, Einstellungen und Mannschaftsführer übernommen und — wenn angekreuzt — die Meldelisten der Vereine als offene Einträge (Rang, Mannschaftsnummern, Ersatzplätze); der Staffelleiter genehmigt sie neu. Jede Mannschaft muss ihre Teilnahme neu bestätigen; die Mannschaftsführer bekommen eine E-Mail.",
      ],
    },
    {
      id: "oeffentlich",
      title: "Die öffentlichen Ligaseiten",
      paragraphs: [
        "Die Saisonseite zeigt den Ligenplan: alle veröffentlichten Staffeln nach Spielklasse, mit Spitzenreiter, gespielten Runden, nächstem Spieltag und wohin auf- und abgestiegen wird. Dazu die Vereine und die Spielerstatistik der Saison.",
        "Jede Staffel hat die Reiter „Staffel“ (Tabelle mit Kreuztabelle, Auf- und Abstiegsrängen, Feinwertungen mit Namen, Fußnoten, Fortschrittstabelle und Spieltage) und „Statistik“. Von dort führen Links zu jedem Spielbericht (Bretter, Spieler, Ergebnisse, Termin, Spiellokal) und jeder Mannschaft (Platz, Kader mit Einsätzen, Punkten, Prozent und Leistung, Spielplan mit Kalender zum Abonnieren).",
        "Die Vereinsseite zeigt die Mannschaften eines Vereins in allen Staffeln, seine Spiellokale, den Spielplan aller Mannschaften (auch nur Heimspiele, als Kalender) und die Statistik seiner Spieler. Nur veröffentlichte Staffeln erscheinen; E-Mail-Adressen, Geburtsdaten, Kennungen und Kontaktdaten nie.",
      ],
    },
    {
      id: "statistik",
      title: "Spielerstatistik",
      paragraphs: [
        "Topscorer, beste Prozentwertung und Beste je Brett zählen die am Brett gespielten Partien mit dem gewerteten Ergebnis. Kampflose Partien stehen getrennt; ein kampfloser Sieg zählt als Einsatz, nicht als Punkt. Spielfreie Runden und gestrichene Kämpfe zählen nicht. Die Leistung zählt wie die DWZ-Auswertung nur gespielte Partien gegen gewertete Gegner.",
        "Für die Prozentwertung braucht es eine Mindestzahl Partien: die Einstellung der Staffel (Einstellungen → Sonstiges → Spielerstatistik), sonst die Hälfte der gewerteten Runden, aufgerundet. Über mehrere Staffeln oder Mannschaften eines Vereins zählt eine Person einmal.",
      ],
    },
    {
      id: "aushang-berichte",
      title: "Aushang, Berichte, Offline",
      paragraphs: [
        "Der Aushang (Kiosk) zeigt für eine Staffel die Tabelle mit Auf- und Abstiegsrängen und die Ansicht „Spieltag“ mit allen Spielberichten der laufenden Runde.",
        "Unter Berichte stehen für eine Staffel die Topscorer und die Saisonblätter der Mannschaften (HTML und Excel); die Tabelle zeigt die Auf- und Abstiegsränge.",
        "Die Offline-Version spielt eine Staffel vor Ort: Paarungen, Aufstellungen, Ergebnisse, Tabelle und die öffentlichen Seiten der Staffel im lokalen Netz. Ligenplan, Vereinsseiten, Saisonstatistik, Mannschaftsführer-Konten und Verlegungsanträge gibt es nur online.",
      ],
    },
  ],
  untranslatedNote: "",
};

const en: LeagueGuide = {
  title: "Team leagues",
  intro:
    "A league season groups the divisions of one season: each division is a team tournament (round robin, Swiss or cup), the season an event of the kind \"league season\". Clubs with their venues, team captains, result reports and the public league pages build on it.",
  sections: [
    {
      id: "saison",
      title: "Season and divisions",
      paragraphs: [
        "Create an event of the kind \"league season\", then the divisions as team tournaments in it. In the season's league plan each division gets its level, the division above it and the number of promoted and relegated teams; a regulation preset (e.g. SVW) sets scoring, options and tiebreaks in one go.",
        "At the end of the season, \"Roll over to the next season\" (on the league plan) creates the new one: promoted and relegated teams change division, teams and settings are carried over. A division whose table is not final yet prevents it, with an explanation. What the WTO says about it is under \"Next season\".",
      ],
    },
    {
      id: "wto",
      title: "The SVW WTO as the default",
      paragraphs: [
        "The rules are those of the Württemberg chess federation's competition rules (SVW WTO, Wettkampf- und Turnierordnung) as of 28 June 2025. A division created in a league season, or moved into one, without a league setting of its own gets the SVW preset automatically: match points 2 / 1 / 0, ties broken by board points, the direct encounter and the Berlin count of the direct encounters (§ 15 (1), (2)), the § 15 (6) deduction including the title, a withdrawn team struck or its remaining matches lost by forfeit from 50 % (§ 8 (2)), the home captain reporting (§ 13 (1) e) and the rules on lists, lineups and postponements below.",
        "The default never overwrites anything: a division with settings of its own keeps them, \"Roll over to the next season\" carries the previous division's. Every value can be changed under Settings → Other, e.g. for an Oberliga or Verbandsliga (top boards, youth places 17 / 18, late entries until 31 December) or a women's league (four boards, guest players). Other federations' presets (Hessen, NRW, Bundesliga) are chosen on the league plan; their list and lineup rules are the SVW WTO's.",
      ],
    },
    {
      id: "vereine",
      title: "Clubs, venues, teams",
      paragraphs: [
        "\"League clubs\" lists the clubs with their venues and contact data. Only the club's creator and its club admins see the contact data; the public sees the name, website and venues.",
        "In the team list a team is assigned a club and a team number (\"SK Example II\"). The club's creator appoints its first club admin on the club page.",
        "A joint team (Spielgemeinschaft, § 7) gets a second club in the same dialog; its list is on the main club's squad list. Whether a division allows joint teams and whether they may be promoted (§ 7 (3): not out of the Kreisklasse) is the director's setting.",
        "As long as neither division has a round, the director moves a team to another division of the same season from the team list; players, club, number and captains go with it.",
      ],
    },
    {
      id: "mannschaftsmeldung",
      title: "Team lists (§ 12)",
      paragraphs: [
        "Each club keeps one squad list per season (Season → Squad lists). It gives each team's list: its regulars in the order of the club's list, then its reserves on the places after them. A list holds at most 16 players; the first eight (as many as boards) must be regulars — more regulars are allowed (§ 12 (1)). An Oberliga or Verbandsliga can allow two youth players under 20 on places 17 and 18 and require two of the list's five highest-rated players on the first two boards (DWZ before Elo).",
        "A player is on at most two team lists of the season, a regular of one team only and a reserve only in a higher-ranked one (§ 12 (3)). The men's league has no guest players (§ 6 (1)). A breach is an explained block: the director can accept it, a club admin cannot. Too few regulars are checked only when the participation is confirmed — a list is built entry by entry.",
        "Locked in (festgespielt, § 12 (3) S. 3): after the third nomination in the higher-ranked team a reserve is no longer eligible, for the rest of the season, in the lower team he is a regular of. A nomination means: named on the match report, with a result or not.",
        "Each team is entered again every season: its captain (or a club admin of a delegated team) confirms the participation on his page under \"My teams\", the director in the team list. After the deadline or with too few regulars only the director accepts the confirmation. Before round 1 the readiness panel names the teams that have not confirmed.",
      ],
    },
    {
      id: "nachmeldungen",
      title: "Changes during the season (§ 12 (2))",
      paragraphs: [
        "Before round 1 the season's squad deadline applies. From round 1 late entries are possible until the division's third-last round (in the Oberliga and Verbandsliga the director sets 31 December instead); after that a club's change is refused, the director gets an explained block. A late entry may go anywhere in the order.",
        "Every change a club makes from round 1 stays \"pending\" and is marked as a late entry until the director approves it — the final eligibility is granted by the director (§ 6 (3)). On approval the captains of the divisions the club plays in get an e-mail, on rejection the club admins.",
        "Moving a player is not allowed: putting a player on another team, removing a player already nominated or changing the order of a started team's list is a block only the director accepts (e.g. for a correction).",
      ],
    },
    {
      id: "spieltage",
      title: "Match days, dates, postponements",
      paragraphs: [
        "A round robin creates its whole schedule at once. A match's date and venue come from the round schedule and the home club; the league director enters anything different on the match.",
        "A captain requests a postponement, the other team agrees, the league director decides. Postponed matches are marked in every fixture list and calendar.",
        "Limits under § 14 (6): matches of the last round are not moved, neither earlier nor later; a postponed match must be played before the next round — a date after the next round's match day is a block, the same day is not (no match day for the next round: no block). Both are explained blocks the director can accept; a request names them beforehand. Request, consent and decision are mailed to those involved: the captains, the directors and, on the decision, both clubs' contact addresses too.",
      ],
    },
    {
      id: "meldung",
      title: "Lineups and result reports",
      paragraphs: [
        "With lineups the captains submit their boards before the match; the opponents see them only once both have submitted. The home captain reports the result (§ 13 (1) e). What happens then depends on the setting \"Who decides a captain's report\": \"The report counts at once\" (default) — the result counts, the opponent may dispute it, also after the round is completed; \"The other captain confirms\" — it counts once confirmed; \"The director approves\" — it counts only once approved. A dispute holds the round open until the director decides.",
        "Whether a result not yet approved is public depends on the setting \"Show captains' results publicly before approval\": on — it counts in the table and is marked \"unconfirmed\"; off — it is held back until approved and counts nowhere public. Likewise lineups are published only when the division allows it or a result of the match is public.",
        "A score set by the league director (e.g. a forfeit decision) replaces the played result for the table and the statistics and is marked as such.",
      ],
    },
    {
      id: "spieltag-regeln",
      title: "Rule breaches on the match day (§ 12 (4), § 14 (3), § 15)",
      paragraphs: [
        "A lineup that breaks a rule is played and scored afterwards: with the default \"Build the boards, warn the director\" the boards are built, each breach is stored as a finding and the director is told by e-mail; the captains see the findings of their lineup, the public never does. \"Wait for the director\" holds the lineup until he decides. Only what cannot be played is refused: the same player twice or a player on no list of the club.",
        "Checked are, among others: the order of the team's list (§ 13 (1) a), players of the own list only, locked-in players, one team per player and match day — Saturday and Sunday of a weekend are one match day, after a postponement the original day counts too (§ 12 (4)) — and two no-shows in the same team (§ 14 (3) S. 4: no longer eligible after that). The report is checked again; when a player was named twice on one match day the finding lands only on the wrong nomination (§ 15 (4) S. 3, § 15 (3) S. 4).",
        "Fewer than four players at the boards (with eight boards; otherwise half, § 15 (7)): the match is scored as won by the opponent automatically with the report (§ 15 (3) S. 1); the director can lift it. A wrong order (§ 15 (3) S. 3) and ineligible players (§ 15 (4): the whole match 0:8) are scored by the director with one click in the match report, the consequence shown beforehand. The games played stay for the DWZ evaluation.",
      ],
    },
    {
      id: "rueckzug",
      title: "A team withdraws (§ 8 (2))",
      paragraphs: [
        "When a team of a round robin withdraws after the start, the dialog shows what follows before anything is saved: with fewer than 50 % of its matches regularly finished (at least one game played; a match decided by forfeits only does not count), all its matches are struck and not scored. From 50 % its remaining matches are lost by forfeit (every board -:+); in an unfinished match a game already played keeps its result for the DWZ.",
        "Struck matches never hold a round open and take no lineup, report, postponement or result. Reinstating the team resets the forfeits nobody has changed. In a Swiss or a cup there is only the strike. At the end of the season the withdrawn team is relegated (§ 11 (3)).",
      ],
    },
    {
      id: "naechste-saison",
      title: "Next season (§ 11)",
      paragraphs: [
        "\"Roll over to the next season\" first shows a proposal to review: each division of the new season with its size against the target size, the number relegated and a division select for each team. Every change previews again. Relegation count: as many as bring the division back to its target size, at most the set ceiling; teams \"coming down from outside\" (e.g. from the Baden-Württemberg-Liga) are counted (§ 11 (1), (2)).",
        "A withdrawn team is relegated in addition to the relegation places; the division below then plays with one team more (§ 11 (3)). If a promoted team declines, the first team not promoted goes up instead; if that one declines too, the division above relegates one team fewer; if the team kept up that way waives staying up, the second next team goes up (§ 11 (4)). Shared places at a border are decided by the director in the dialog; he can place any team by hand or choose \"Does not enter\".",
        "On creation teams, settings and captains are carried over and — when ticked — the clubs' squad lists as pending entries (rank, team numbers, reserve places); the director approves them again. Each team must confirm its participation again; the captains get an e-mail.",
      ],
    },
    {
      id: "oeffentlich",
      title: "The public league pages",
      paragraphs: [
        "The season page shows the league plan: every published division by level, with its leader, the rounds played, the next match day and where teams are promoted and relegated to. Below it the clubs and the season's player statistics.",
        "Each division has the tabs \"Division\" (the table with crosstable, promotion and relegation zones, named tiebreaks, footnotes, progress table and match days) and \"Statistics\". Links lead from there to every match card (boards, players, results, date, venue) and every team (rank, squad with appearances, points, percentage and performance, fixtures with a calendar to subscribe to).",
        "The club page shows a club's teams in every division, its venues, the fixtures of all its teams (home matches only too, as a calendar) and its players' statistics. Only published divisions appear; never e-mail addresses, birth dates, identity numbers or contact data.",
      ],
    },
    {
      id: "statistik",
      title: "Player statistics",
      paragraphs: [
        "Top scorers, best percentage and best per board count the games played at the board with the result that counts. Forfeits are listed apart; a forfeit win counts as an appearance, not as a point. Byes and struck matches do not count. The performance counts, as the DWZ evaluation does, games played against rated opponents only.",
        "The percentage list needs a minimum number of games: the division's setting (Settings → Other → Player statistics), otherwise half the rounds counted, rounded up. Across divisions or a club's teams a person counts once.",
      ],
    },
    {
      id: "aushang-berichte",
      title: "Kiosk, reports, offline",
      paragraphs: [
        "For a division the kiosk shows the table with its promotion and relegation zones and the \"Match day\" view with every match card of the current round.",
        "Under Reports a division has the top scorers and the teams' season sheets (HTML and Excel); the standings show the promotion and relegation zones.",
        "The offline version plays a division at the venue: pairings, lineups, results, the table and the division's public pages on the local network. The league plan, club pages, season statistics, captain accounts and postponement requests are online only.",
      ],
    },
  ],
  untranslatedNote: "This guide is available in German and English; it is shown in English here.",
};

export const LEAGUE_GUIDES = { de, en } as const;

/** The guide for a locale (German, English; every other locale: English with its note). */
export function leagueGuideFor(locale: Locale | string): { guide: LeagueGuide; lang: "de" | "en"; translated: boolean } {
  if (locale === "de") return { guide: de, lang: "de", translated: true };
  return { guide: en, lang: "en", translated: locale === "en" };
}
