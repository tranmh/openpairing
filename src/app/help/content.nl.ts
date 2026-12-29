import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (nl); structure mirrors content.ts.
export const contentNl: HelpContent = {
  "pageTitle": "Hulp",
  "pageSubtitle": "Welkom bij OpenPairing, het beheersysteem voor schaaktoernooien. Hier vindt u een overzicht van alle functies.",
  "tocTitle": "Inhoud",
  "playerSectionTitle": "Voor spelers, ouders & trainers",
  "arbiterSectionTitle": "Voor arbiters & toernooileiders",
  "adminSectionTitle": "Voor beheerders",
  "developerSectionTitle": "Voor ontwikkelaars",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Openbare toernooiweergave",
      "icon": "🌐",
      "items": [
        {
          "title": "Live stand & ranglijsten",
          "content": "Elk gepubliceerd toernooi heeft een eigen openbare pagina. U kunt daar op elk moment de actuele stand met punten en tiebreakwaarden bekijken, zonder in te loggen."
        },
        {
          "title": "Paringen",
          "content": "De pagina met paringen toont de huidige en eerdere ronden — wie tegen wie speelt, bordnummers en uitslagen."
        },
        {
          "title": "Kruistabel",
          "content": "De kruistabel toont alle onderlinge uitslagen tussen de spelers in één oogopslag. Vooral handig bij round-robintoernooien."
        },
        {
          "title": "Spelerslijst",
          "content": "Een volledige lijst van alle ingeschreven spelers met hun ratings (Elo, DWZ) en club."
        },
        {
          "title": "Evenementen & Zustertoernooien",
          "content": "Meerdere toernooien kunnen onder één evenement worden gegroepeerd (bijv. Open + U18 + Senioren in hetzelfde weekend, of standaard + blitz op hetzelfde festival). Op /public/events/[slug] vindt u de gezamenlijke pagina met een overzicht en links naar elk deeltoernooi. Op elke toernooipagina staat boven de navigatie een balk met de zustertoernooien — met één klik wisselt u ertussen zonder de evenementpagina opnieuw te openen.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Meldingen bij nieuwe ronden",
          "content": "Tik op de openbare toernooipagina op “Houd me op de hoogte”, sta meldingen toe, zoek uw naam (of startnummer) en sla op — zonder account, zonder e-mail. U kunt per toernooi tot 20 spelers kiezen (bijv. als ouder of trainer), bij teamtoernooien ook teams, of “Heel toernooi”. Direct na het opslaan komt er een bevestiging; komt die niet, dan blokkeert uw apparaat de meldingen. Zodra de arbiter een ronde paart, krijgt u per speler een melding met bord, kleur en tegenstander (of “bye”); bij teams de wedstrijd en — zodra de opstelling is ingevoerd — bord en kleur. Wijzigt de arbiter de paringen, dan vervangt een melding “gewijzigd” de eerdere, maar alleen voor de betrokken spelers; wordt de ronde verwijderd, dan staat er “ingetrokken”. Bij round-robintoernooien komt de eerste ronde meteen, elke volgende ronde zodra de vorige ronde is uitgespeeld. Uitslagen en standen worden niet verstuurd; een melding die ouder is dan 2 uur wordt weggegooid.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Meldingen: iPhone, stoppen, per apparaat",
          "content": "Op iPhone en iPad (iOS 16.4 of nieuwer) werken meldingen alleen voor sites op het beginscherm: tik in Safari op de deelknop, kies “Zet op beginscherm”, open het nieuwe pictogram en tik daar op “Houd me op de hoogte”. Om te stoppen opent u “Houd me op de hoogte” opnieuw en verwijdert u namen of kiest u “Alle meldingen stoppen”; u kunt meldingen ook in de browser blokkeren. Alles stopt vanzelf 14 dagen na het einde van het toernooi. Uw selectie geldt alleen voor het apparaat waarop u ze hebt opgeslagen — op een tweede telefoon stelt u het daar in. Zet de arbiter een back-up van het toernooi terug, dan gaan de selecties verloren en moet u ze opnieuw opslaan.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Kiosk-display in de speelhal",
      "icon": "📺",
      "items": [
        {
          "title": "Wat is de kiosk?",
          "content": "De kiosk is een schermvullende weergave zonder menu's voor tv's of projectoren in de speelzaal. Hij wisselt automatisch tussen paringen, stand, laatste uitslagen, kruistabel, knock-outschema en teamstand — zonder navigatiebalk en zonder printbanner. Open /public/kiosk/<slug> direct, of laat de arbiter de instellingenpagina gebruiken.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Een uitslag via de kiosk doorgeven",
          "content": "Als de arbiter uitslaginvoer inschakelt (submit=1 in de kiosk-URL), kunt u op uw naam tikken, uw paring zien en de uitslag doorgeven (wit wint / remise / zwart wint). De melding verschijnt als 'In afwachting' in het dashboard van de arbiter en wordt daar goedgekeurd.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Externe pagina's",
          "content": "De kiosk kan tussen de toernooiweergaven ook externe webpagina's tonen (sponsorsites, schema's, bonden) via een iframe. Sommige sites blokkeren insluiten via een iframe — dat wordt pas tijdens het tonen zichtbaar."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Online registratie",
      "icon": "📝",
      "items": [
        {
          "title": "Zelfregistratie",
          "content": "Als de toernooileider online registratie heeft ingeschakeld, kunt u zich direct aanmelden via de publieke toernooipagina. Vul uw naam, club en eventueel uw FIDE-ID of nationaal ratingnummer in."
        },
        {
          "title": "DSB-speler zoeken",
          "content": "Bij het inschrijven kunt u uw naam opzoeken in de database van de Duitse Schaakbond. Uw DWZ-rating en clubgegevens worden dan automatisch ingevuld.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Registratiestatus",
          "content": "Afhankelijk van de instellingen, wordt uw registratie beoordeeld en goedgekeurd door de toernooileider, of onmiddellijk geaccepteerd."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Spelersportaal & account",
      "icon": "🔑",
      "items": [
        {
          "title": "Toegang via inloglink",
          "content": "In het spelersportaal kunt u uw persoonlijke toernooigegevens bekijken. U krijgt toegang via een inloglink die naar uw e-mailadres wordt gestuurd — zonder wachtwoord."
        },
        {
          "title": "Persoonlijk overzicht",
          "content": "In het portaal ziet u uw paringen, uitslagen en huidige plaats in de stand. Zo blijft u het hele toernooi op de hoogte."
        },
        {
          "title": "Speleraccount (PLAYER)",
          "content": "Wie zich voor een toernooi inschrijft, krijgt automatisch een PLAYER-account zonder wachtwoord. Meld u aan op /login met een inloglink naar uw e-mailadres — geen wachtwoord en geen aparte registratiestap.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — uw dashboard",
          "content": "/me toont elk toernooi waarvoor u bent ingeschreven, met de live stand en uw volgende paring. Ouders en trainers met meerdere ingeschreven spelers krijgen een weergave met één kaart per speler.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registreer meerdere spelers",
          "content": "Ouders en trainers kunnen meerdere spelers in één keer inschrijven. De relatie (zelf, kind, pupil) wordt vastgelegd — bij 'zelf' wordt het openbare profiel automatisch geclaimd; bij kinderen blijft het claimen van het profiel voorbehouden aan het kind, voor later.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Een kind een eigen account geven",
          "content": "Zodra een kind oud genoeg is, verplaatst de splitsfunctie het uit het account van de ouder/trainer naar een eigen PLAYER-account. Alle spelersgegevens en het openbare profiel gaan mee; een auditlogboek legt de verhuizing vast.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Publiek spelersprofiel",
      "icon": "🪪",
      "items": [
        {
          "title": "Profielpagina /public/players/...",
          "content": "Elke speler heeft een openbare profielpagina met een DWZ-verloop over de hele loopbaan, totaalstatistieken (winstpercentage per ratingklasse, kleurenbalans, vaakste tegenstanders) en de volledige lijst van gespeelde toernooien."
        },
        {
          "title": "Een profiel claimen",
          "content": "Een niet-geclaimd profiel is een eenvoudige alleen-lezenpagina met een knop 'Claimen'. U kunt het claimen via een e-maillink of ter plaatse met een walk-incode van de arbiter.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Badges & prestaties",
          "content": "Profielen verzamelen badges per toernooi (bijv. bordheld, reuzendoder, clubderby) en cumulatieve badges over alle evenementen."
        },
        {
          "title": "Erkenning van terugkerende spelers",
          "content": "Als je je registreert met een e-mail die het systeem al kent, herkent het je als een terugkerende speler en geeft het je bestaande gegevens weer plus een 'claim profiel' prompt."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Hoogtepunten, herinneringen & rapporten",
      "icon": "✨",
      "items": [
        {
          "title": "Hoogtepunten & deelkaarten",
          "content": "Zodra opvallende uitslagen zijn bevestigd, maakt het systeem hoogtepunten (reuzendoder, winstreeks, clubderby, bordheld) en deelbare OG-kaarten van 1200×630 (feed) en 1080×1920 (story).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-mails bij gepubliceerde ronde",
          "content": "Zodra een ronde wordt gepubliceerd, krijgt u een e-mail met uw paring — bordnummer, kleur en gegevens van uw tegenstander."
        },
        {
          "title": "T-7 / T-1 herinneringen",
          "content": "Een cron stuurt herinneringen een week en een dag voor het toernooi zodat niemand vergeet te komen.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Eindrapport van het toernooi",
          "content": "Na afloop van het evenement ontvangt u een persoonlijk rapport met uw uitslagen, DWZ-voorbeeld, eindplaats en alle behaalde hoogtepunten."
        },
        {
          "title": "Terugtrekken of een bye aanvragen",
          "content": "Vanaf het portaal kunt u zich terugtrekken of een bye aanvragen. Verzoeken gaan rechtstreeks naar de toernooileider.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Uitslagbezwaar",
          "content": "Als een bevestigde uitslag niet klopt, kunt u er vanuit het portaal bezwaar tegen maken. De arbiter ziet het bezwaar in het dashboard en beslist.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Uw gegevens & rechten (AVG)",
      "icon": "🔒",
      "items": [
        {
          "title": "Gegevensexport",
          "content": "Vanuit het portaal kunt u een ondertekend JSON-bestand downloaden met al uw opgeslagen gegevens — gegevensoverdraagbaarheid volgens art. 20 AVG.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Verwijdering met 7 dagen bedenktermijn",
          "content": "U kunt verwijdering aanvragen. Na een bedenktermijn van 7 dagen worden de gegevens geanonimiseerd en worden afhankelijke records (inschrijvingen, uitslagen) correct meeverwerkt — historische toernooiuitslagen blijven statistisch intact.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Inchecken",
      "icon": "✅",
      "items": [
        {
          "title": "Inchecken met QR-code",
          "content": "Als de toernooileider het inchecken heeft ingeschakeld, kunt u via QR-code inchecken bij de locatie. Dit laat de organisatoren weten wie er aanwezig is."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Uitslagen doorgeven",
      "icon": "📊",
      "items": [
        {
          "title": "Uitslagen doorgeven",
          "content": "Afhankelijk van de toernooi-instellingen kunt u na de partij zelf de uitslag doorgeven. Er zijn drie modi:"
        },
        {
          "title": "Modus: goedkeuring door arbiter",
          "content": "U geeft de uitslag door en de arbiter controleert en bevestigt hem. Tot de bevestiging blijft hij als voorstel opgeslagen.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Modus: beiden bevestigen",
          "content": "Beide spelers moeten de uitslag bevestigen. Als de meldingen niet overeenkomen, ontstaat er een bezwaar dat de arbiter moet afhandelen.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Modus: direct doorgeven",
          "content": "De doorgegeven uitslag wordt direct overgenomen — er is geen extra bevestiging nodig.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Stand & tiebreaks",
      "icon": "🏆",
      "items": [
        {
          "title": "Hoe werkt de stand?",
          "content": "Spelers worden eerst op punten gesorteerd. Staan spelers gelijk in punten, dan bepalen de tiebreakwaarden de eindstand."
        },
        {
          "title": "Buchholz",
          "content": "De Buchholz score is de som van punten van al je tegenstanders. Hoe sterker je tegenstanders, hoe hoger je Buchholz. Buchholz Cut 1 laat de score van de zwakste tegenstander vallen.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "De Sonneborn-Bergerscore telt de volledige punten van de tegenstanders van wie u won en de helft van de punten van de tegenstanders tegen wie u remise speelde. Vooral gebruikelijk bij round-robintoernooien.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Andere tiebreaks",
          "content": "OpenPairing ondersteunt meer dan 25 verschillende tiebreaks, waaronder progressieve score, toernooiprestatie, FIDE Fine, Koya-systeem, onderling resultaat en nog veel meer."
        },
        {
          "title": "DWZ-voorbeeld (niet officieel)",
          "content": "De kolom 'DWZ-voorbeeld' toont na elke ronde de geschatte nieuwe Duitse DWZ-rating van elke speler, op basis van de gespeelde partijen. Hij volgt de DSB-Wertungsordnung (Anhang 1.2: ontwikkelingscoëfficiënt met jeugdversnelling voor spelers onder 20 jaar en afremming voor spelers onder DWZ 1300 met negatieve resultaten). Reglementaire uitslagen en byes tellen niet mee. De officiële DWZ wordt alleen door de DSB-verwerking vastgesteld — dit voorbeeld is niet bindend. Klik in de stand op de naam van een speler om de grafiek per ronde te zien.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Live- vs. startrating",
          "content": "In lange toernooien (bijv. clubkampioenschappen over een half jaar) kan de DWZ of Elo tussen de ronden veranderen. De stand toont dan, als ze verschillen, zowel de rating die bij de start van het toernooi is vastgezet (gebruikt voor plaatsing en tiebreaks) als de huidige live rating naast elkaar. Paringen en FIDE-conforme tiebreaks blijven de startrating gebruiken; alleen de weergave volgt de live waarde.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "De kruistabel lezen",
      "icon": "📋",
      "items": [
        {
          "title": "Wat toont de kruistabel?",
          "content": "De kruistabel toont alle uitslagen tussen de spelers in een matrix. Elke cel bevat de uitslag tegen de betreffende tegenstander (1 = winst, ½ = remise, 0 = verlies). Vooral bij round-robintoernooien is dit het centrale overzicht."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Toernooien met meerdere fasen",
      "icon": "🔗",
      "items": [
        {
          "title": "Kwalificatie en finale in één toernooi",
          "content": "Sommige toernooien worden in meerdere fasen gespeeld: eerst een kwalificatie (Zwitsers of round-robingroepen), daarna een eindfase als knock-out of plaatsingsschema. Het blijft één toernooi met één openbaar adres — u hoeft nooit tussen twee toernooipagina's te wisselen.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Fase-tabbladen",
          "content": "Boven de stand, de paringen en de kruistabel staat een rij tabbladen met alle fasen. Elke fase heeft een eigen tabel; de rondenummers lopen door over het hele toernooi. Bij het wisselen van fase blijven uw huidige weergave en categoriefilter behouden; alleen de rondekeuze wordt teruggezet. Een knock-outfase heeft geen kruistabel — daar wordt het schema getoond."
        },
        {
          "title": "Eindstand over alle fasen",
          "content": "Zodra de laatste fase is afgerond, verschijnt het tabblad 'Eindstand'. Dat voegt alle fasen samen tot één eindtabel: wie verder is gekomen, eindigt vóór iedereen die eerder is uitgeschakeld, en binnen een fase beslist de stand van die fase. Daarvóór legt een melding uit dat de eindstand pas na de laatste fase vaststaat.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Barrage en plaatsingsronde",
          "content": "Als deelnemers op de kwalificatiegrens gelijk staan in punten en in elke tiebreak, kan de arbiter een barrage invoegen — een korte eigen fase die alleen over de betwiste plaatsen beslist; in de tabbladen is die als barrage gemarkeerd. In een plaatsingsronde wordt niemand uitgeschakeld: na een verlies wordt doorgespeeld tot elke plaats is uitgespeeld.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Ranglijsten & spelersstatistieken",
      "icon": "🧮",
      "items": [
        {
          "title": "Ranglijsten op basis van DWZ en Elo",
          "content": "/public/players/rankings biedt ranglijsten die zijn opgebouwd uit de geïmporteerde Duitse DWZ- en FIDE-lijsten, filterbaar op ratingtype, federatie, staat, stad, club, leeftijdscategorie en geslacht. Er zijn kant-en-klare landingspagina's voor Duitsland, elke deelstaat, vrouwen, U8 tot en met U25, senioren 50+/65+ en Elo standaard/rapid/blitz. Inactieve spelers worden standaard verborgen; de eerste 10.000 plaatsen zijn bereikbaar (50 per pagina).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Talentvinder",
          "content": "De talentvinder toont jonge spelers met de grootste stijging van hun geboortejaarpercentiel over 1, 3, 6 of 12 maanden — stijgende curven vallen op voordat de absolute rating dat doet. Spelers zonder voldoende ratinghistorie verschijnen niet."
        },
        {
          "title": "Leeftijdsgecorrigeerde rating (talentindex)",
          "content": "De leeftijdsgecorrigeerde rating is de rating van een speler min de mediaanrating van iedereen die in hetzelfde jaar is geboren: positief betekent sterker dan een gemiddelde speler van die leeftijd. De lijst is gesorteerd op leeftijdspercentiel, zodat sterke jeugdspelers niet onder sterkere volwassenen verdwijnen. Geboortejaren met minder dan 30 spelers met rating worden weggelaten.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Percentielkaart",
          "content": "De percentielkaart toont voor elk geboortejaar de rating op het 5e, 10e, 25e, 50e, 75e, 90e en 95e percentiel — 'hoe goed is goed op mijn leeftijd?'. Ze beschrijft de spelers van vandaag en is uitdrukkelijk geen voorspelling van hoe een rating zich met de leeftijd ontwikkelt."
        },
        {
          "title": "Ondergewaardeerde spelers",
          "content": "Deze lijst vergelijkt de toernooiprestatie op dit platform met de gepubliceerde DWZ: toernooiprestatie (gemiddelde rating van de tegenstanders + 400 × (winst − verlies) / partijen) min DWZ, over een voortschrijdende periode van 12 maanden, alleen standaard bedenktijd, minstens 10 partijen voor de rating. Reglementaire uitslagen, byes en tegenstanders zonder rating tellen niet mee.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Mijlpaalrecords",
          "content": "De lijsten 'jongste die 1200 / 1400 / 1600 / 1800 / 2000 / 2200 bereikte' tonen wie een ratingdrempel het vroegst overschreed. De registratie begon pas in juli 2026, dus de lijsten vullen zich in de loop van de tijd; de leeftijd wordt afgeleid uit het geboortejaar (de bronnen bevatten geen geboortedatum), en wie al boven de drempel zat toen de registratie begon, is standaard verborgen.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Waar de cijfers vandaan komen",
          "content": "Elke lijst is afgeleid van de geïmporteerde DWZ- en FIDE-ratinglijsten en wordt na elke import opnieuw berekend — DWZ dagelijks als het ratingportaal gewijzigde gegevens levert, FIDE maandelijks. Dit is een onofficiële weergave; de publicaties van de Duitse Schaakbond en de FIDE blijven leidend. Percentielen, leeftijdsgecorrigeerde waarden en mijlpaalvergelijkingen vereisen minstens 30 spelers in een geboortejaar; anders blijft het veld leeg. Regio en club komen uit de DWZ-clubcode, dus spelers met alleen een FIDE-rating hebben geen regio."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Clubs & algemene statistieken",
      "icon": "🏛️",
      "items": [
        {
          "title": "Clubgids",
          "content": "Op /public/clubs kunt u clubs zoeken op naam, postcode of plaats en sorteren op ledenaantal, gemiddelde DWZ, gemiddelde Elo of naam. Elke clubpagina toont het ledenaantal, DWZ-/Elo-gemiddelden en hoogste ratings, een kaart met de locatie en de ledenlijst."
        },
        {
          "title": "Jeugdontwikkelingsindex",
          "content": "De jeugdontwikkelingsindex rangschikt clubs naar de vooruitgang van hun jeugd in plaats van naar de sterkte aan de topborden: mediane percentielwinst van de U25-leden over 12 maanden, aantal U25-leden, aantal top-10%-jeugdspelers en de mediane leeftijdsgecorrigeerde score. Alleen clubs met voldoende actieve U25-leden worden vermeld; de cijfers komen uit de DWZ-lijst.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Statistiekenpagina",
          "content": "/public/stats vat elke geïmporteerde ratinglijst samen: aantal clubs, spelers met DWZ en met Elo, twee histogrammen van de ratingverdeling en de beste clubs naar gemiddelde DWZ en gemiddelde Elo."
        },
        {
          "title": "Exporteren & afdrukken",
          "content": "Al deze lijsten kunnen als JSON worden geëxporteerd en hebben een eigen afdrukweergave – handig voor clubrapporten en aanvragen voor jeugdfinanciering.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Meer functies voor spelers",
      "icon": "✨",
      "items": [
        {
          "title": "Knock-outtoernooien",
          "content": "Knock-outtoernooien worden weergegeven als een schema. Wie een partij verliest, ligt eruit (of gaat bij dubbele eliminatie naar de verliezerskant). De plaatsing gebeurt meestal op rating. Sommige toernooien hebben ook een match om de 3e plaats.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM-toernooien",
          "content": "WAM (Weense Ausgleichsmodus) verdeelt de spelers in groepen die onderling een round-robin spelen. Elke groep heeft een eigen stand. Sommige WAM-toernooien hebben daarna een knock-outfase tussen de groepswinnaars.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Inschrijving alleen op uitnodiging",
          "content": "Sommige toernooien zijn gemarkeerd als alleen uitnodiging. Inschrijving werkt dan alleen via een uitnodigingslink die de organisator u persoonlijk stuurt. Het toernooi is nog steeds publiekelijk zichtbaar, maar je kunt je niet registreren zonder de token.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "De app installeren & offline toegang",
          "content": "OpenPairing is een PWA: u kunt het vanuit uw browser als app installeren (pictogram in de adresbalk op de computer, 'Toevoegen aan beginscherm' op mobiel). Openbare toernooipagina's — stand, paringen, kruistabel, spelerslijst — blijven offline leesbaar zodra u ze eenmaal hebt geladen.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Inloglink verlopen",
          "content": "Inloglinks voor het spelersportaal zijn beperkt geldig. Werkt uw link niet meer, vraag dan via het portaal een nieuwe aan — die wordt direct per e-mail verstuurd."
        },
        {
          "title": "Mobiel- & printvriendelijk",
          "content": "Openbare toernooipagina's zijn geoptimaliseerd voor smartphones en hebben een eigen printopmaak, zodat stand en paringen ter plaatse netjes op papier komen."
        },
        {
          "title": "Delen in plaats van afdrukken",
          "content": "Vóór elke afdruk verschijnt een venster 'Papier besparen' met de live URL, een kopieerknop en een QR-code: toeschouwers scannen die met hun telefoon en zien stand, paringen en kruistabel live — zonder papier. Afdrukken blijft één klik verwijderd als het echt nodig is. Elke afgedrukte pagina bevat ook een onopvallende banner 'Live: …' met de URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Startpagina met zoeken & filters",
          "content": "De openbare startpagina heeft een live hoogtepunt, vier tegels met cijfers, een zoekveld en filters (format, status, sortering) waarvan de stand in de URL wordt bewaard. De zijbalk bevat een activiteitenfeed, ranglijsten over toernooien heen en een widget om op iCal/RSS te abonneren.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Toernooien opslaan",
          "content": "Tik op de ⭐ van een kaart om toernooien anoniem in een cookie op te slaan (op2_saved, max. 50 ID's). Een rij 'Opgeslagen' op de startpagina toont ze weer."
        },
        {
          "title": "Modus wisselen (openbaar ↔ bewerken)",
          "content": "Als u bent ingelogd, is er altijd een schakelaar met oog/moersleutel zichtbaar — die wisselt tussen de openbare weergave en de bewerkpagina van het huidige toernooi. Openbare toernooipagina's tonen voor eigenaren en beheerders ook een knop 'Bewerken'.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Colofon & privacy",
          "content": "De wettelijke vermeldingen staan op /impressum en /datenschutz (pagina's die de Duitse wet voorschrijft). Beide zijn zonder inloggen bereikbaar."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Toernooi aanmaken",
      "icon": "🏗️",
      "items": [
        {
          "title": "Toernooiformaten",
          "content": "OpenPairing ondersteunt zeven formats: Zwitsers systeem, round-robin, Zwitsers systeem voor teams, round-robin voor teams, WAM (Weense Ausgleichsmodus), knock-out en knock-out voor teams. Elk format heeft eigen regels voor indeling en puntentelling.",
          "badges": [
            "Swiss",
            "Round Robin",
            "Swiss Team",
            "RR Team",
            "WAM",
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Bedenktijd",
          "content": "Kies tussen standaard, rapid en blitz. De bedenktijd bepaalt welke ratinglijsten en Elo-berekeningen van toepassing zijn.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Basisinstellingen",
          "content": "Stel het aantal ronden, de speellocatie, de data, de organisator, de hoofdarbiter en de toernooileider in. U kunt ook aangeven of het toernooi FIDE-gerated en/of nationaal gerated is."
        },
        {
          "title": "Openbare slug",
          "content": "Kies een gebruiksvriendelijke slug (bijv. 'clubkampioenschap-2026') voor de openbare URL van het toernooi."
        }
      ]
    },
    {
      "id": "events",
      "title": "Evenementen",
      "icon": "📅",
      "items": [
        {
          "title": "Wat is een evenement?",
          "content": "Een evenement groepeert meerdere toernooien onder één paraplu (bijv. Open + U18 + Senioren in hetzelfde weekend, of standaard + blitz op hetzelfde festival). De koppeling is optioneel — losse toernooien zonder evenement werken precies zoals voorheen.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Openbare evenementpagina",
          "content": "Elk evenement heeft zijn eigen publieke pagina op /public/events/[slug] met een overzicht, sleuteldata en een lijst van alle sub-toernooien. Spelers en toeschouwers landen op één plek en springen van daar in het juiste sub-toernooi."
        },
        {
          "title": "Kruimelpad & balk met zustertoernooien",
          "content": "Als een toernooi bij een evenement hoort, verschijnen boven de tabbladen een kruimelpad met de naam van het evenement en een balk met de zustertoernooien — zo wisselt u snel tussen deeltoernooien zonder de evenementpagina opnieuw te openen.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Bescherming tussen eigenaren",
          "content": "Bij het aanmaken van een toernooi in een evenement of het koppelen eraan wordt gecontroleerd of u ook eigenaar van het evenement bent. Eén geteste helper (assertEventAttachable) dekt elk pad — POST/PUT op /api/tournaments en de gerichte PUT /api/tournaments/[id]/event — zodat een arbiter zich het evenement van een andere arbiter niet kan toe-eigenen door er een toernooi aan te koppelen.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Spelersbeheer",
      "icon": "👥",
      "items": [
        {
          "title": "Spelers toevoegen",
          "content": "Voeg spelers individueel toe met naam, rating, club, FIDE ID en andere velden. Of gebruik de bulk import om veel spelers tegelijk toe te voegen."
        },
        {
          "title": "Spelers zoeken",
          "content": "Doorzoek de DSB database en geïmporteerde ratinglijsten (FIDE of nationaal) om spelers met de juiste DWZ/Elo ratings toe te voegen. Standaard komt zoeken overeen met het begin van de naam. Voorvoegsel met * om overal binnen de naam te zoeken.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sorteren & nummeren",
          "content": "Spelers kunnen op verschillende criteria opnieuw worden gesorteerd en genummerd (bijv. op rating, naam of plaatsing). De sorteermodus voor de weergave is instelbaar: nationale rating, internationale rating, beide of maximum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Bulkimport",
          "content": "Importeer spelerslijsten uit CSV- of tekstbestanden. De toewijzing van kolommen is flexibel.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Ratinglijsten",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE-lijsten",
          "content": "Importeer officiële FIDE ratinglijsten voor Standard, Rapid en Blitz. De lijsten worden opgeslagen in het systeem en gebruikt voor speler zoeken en rating toewijzing.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Nationale lijsten",
          "content": "Nationale ratinglijsten importeren (bv. DWZ). Deze worden ook gebruikt voor speler zoeken en rating toewijzing.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Ratingbeheer tijdens het toernooi",
      "icon": "🪜",
      "items": [
        {
          "title": "Bevroren startrating (toernooi-DWZ)",
          "content": "Bij het genereren van ronde 1 legt het systeem de huidige DWZ en Elo van elke speler vast in ratingNationalAtStart / ratingInternationalAtStart. Paringen, FIDE-conforme tiebreaks en de DSB-toernooiverwerking lezen daarna alleen deze momentopname — een latere vernieuwing van de ratinglijst kan paringen of afgesloten standen dus niet met terugwerkende kracht wijzigen.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "De ratinglijst tijdens het toernooi vernieuwen",
          "content": "Clubkampioenschappen over een half jaar liepen vroeger tegen een 409-blokkade aan zodra ronde 1 was begonnen. Die blokkade is weg — u kunt de DWZ-/Elo-lijst tijdens het toernooi vernieuwen. Alleen de live ratings veranderen; atStart blijft onaangeroerd, en elke wijziging wordt vastgelegd als TournamentAuditEvent (RATING_UPDATED_VIA_LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Speler handmatig bewerken",
          "content": "Directe wijzigingen via het venster 'Speler bewerken' werken ook midden in het toernooi: nationale en internationale ratings zijn bewerkbaar, atStart blijft behouden. Een infobanner in het venster vermeldt dit uitdrukkelijk. Elke handmatige wijziging wordt vastgelegd als RATING_UPDATED_MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dubbele kolommen & sorteerwaarschuwing",
          "content": "De spelerstabel toont twee kolommen — Start en Huidig — met een indicator voor het verschil. Sorteren op huidige rating toont een oranje waarschuwingslabel dat deze sorteervolgorde niet FIDE-conform is. In de stand verschijnt de huidige rating naast de vastgezette waarde zodra ze verschillen.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Startnummers opnieuw bepalen — gevarenzone",
          "content": "Vóór ronde 1 werkt /players/resort zonder drempel. Tijdens het toernooi vereist de actie een bevestiging met de slug (typ de publicSlug over) — een bewuste drempel, omdat een nieuwe plaatsing indirect de bord- en kleurverdeling van al gespeelde ronden kan verstoren. Voor formats met een vast schema (round-robin, round-robin voor teams, WAM, knock-out, knock-out voor teams) weigert het systeem de actie direct met 409 — een ingebouwde fail-safe helper (lib/resort-policy) zet nieuwe toernooitypen standaard op BLOCKED, zodat een vergeten geval nooit ongemerkt een schema kan beschadigen.",
          "badges": [
            "Slug confirm",
            "Fail-safe",
            "Audit"
          ]
        }
      ]
    },
    {
      "id": "pairing-engines",
      "title": "Indelingsengines",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "De standaard indelingsengine. Implementeert het officiële Nederlandse systeem van de FIDE (FIDE-handboek C.04). Draait als externe binary en wordt aangestuurd via TRF-bestanden. Aanbevolen voor alle FIDE-gerate toernooien.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternatieve indelingsengine. Kan als terugvaloptie worden gebruikt als bbpPairings niet beschikbaar is.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Tiebreak-systemen",
      "icon": "⚖️",
      "items": [
        {
          "title": "Instellingen",
          "content": "Onder 'Tiebreaks' in de toernooi-instellingen legt u de tiebreaks in de gewenste volgorde vast. De volgorde bepaalt de prioriteit als spelers gelijk staan in punten."
        },
        {
          "title": "Individuele tiebreaks (25+)",
          "content": "Punten, Buchholz, Buchholz Cut 1, Sonneborn-Berger, progressieve score, FIDE Fine, onderling resultaat, matchpunten, ratingsom van de tegenstanders, gemiddelde rating van de tegenstanders, toernooiprestatie, barragepunten, partijpunten + kwalificatie, meeste partijen met zwart, aantal overwinningen, Koya-systeem, handmatig invoeren, Arranz-systeem, partijen aflopend, recursieve ratingprestatie, gemiddelde recursieve prestatie, ratingprestatie zonder 2, som Buchholz variabel, resultaten in dezelfde puntengroep."
        },
        {
          "title": "Teamtiebreaks",
          "content": "Voor teamtoernooien: matchpunten, bordpunten, Buchholz (team), Sonneborn-Berger (team), onderling resultaat (team).",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Rondebeheer",
      "icon": "🔄",
      "items": [
        {
          "title": "Ronden aanmaken & paringen genereren",
          "content": "Maak nieuwe ronden aan en laat de indelingsengine de paringen automatisch genereren. De engine houdt rekening met punten, kleurtoewijzing en de regels."
        },
        {
          "title": "Uitslagen invoeren",
          "content": "Voer de uitslagen direct in op de pagina met paringen: wit wint, zwart wint, remise, reglementair (wit of zwart), bye (1, ½ of 0 punten), dubbel reglementair verlies of niet gespeeld."
        },
        {
          "title": "Ronden afsluiten & heropenen",
          "content": "Sluit een ronde af om de volgende ronde voor indeling vrij te geven. Indien nodig kunt u een afgesloten ronde heropenen om uitslagen te corrigeren."
        },
        {
          "title": "Paringen opnieuw genereren",
          "content": "Als een indeling niet klopt, kan ze volledig opnieuw worden gegenereerd. Let op: alle ingevoerde uitslagen gaan dan verloren."
        },
        {
          "title": "De overige spelers automatisch indelen",
          "content": "Zwitsers systeem: deel eerst enkele borden handmatig in via de editor (bijv. in een ronde gemaakt met 'Handmatig indelen') en klik dan op 'Rest automatisch indelen'. Elk volledig bord blijft ongewijzigd; de engine deelt alle andere spelers in volgens de gebruikelijke regels (verboden paringen, clubbescherming, versnelling). Aangevraagde byes worden gerespecteerd en een overblijvende speler krijgt de bye van de indeling. Niet-opgeslagen wijzigingen worden eerst opgeslagen."
        },
        {
          "title": "Uitsluitingen per ronde",
          "content": "Afzonderlijke spelers kunnen van bepaalde ronden worden uitgesloten (bijv. wegens afwezigheid). Ze krijgen een bye of worden gewoon niet ingedeeld.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Rondeplanning",
          "content": "Stel de datum en tijd voor elke ronde in. Het schema wordt weergegeven op de publieke toernooi pagina en in het toernooi overzicht.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Modi voor uitslaginvoer",
      "icon": "📝",
      "items": [
        {
          "title": "Goedkeuring door arbiter",
          "content": "Spelers geven uitslagen door, de arbiter controleert en bevestigt ze. De veiligste modus voor officiële toernooien.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Beiden bevestigen",
          "content": "Beide spelers moeten de uitslag bevestigen. Als de meldingen tegenstrijdig zijn, ontstaat er een bezwaar dat de arbiter afhandelt."
        },
        {
          "title": "Direct doorgeven",
          "content": "Het ingediende resultaat wordt onmiddellijk aanvaard. Geschikt voor casual toernooien of club-interne evenementen."
        },
        {
          "title": "Inzendingen beheren",
          "content": "Onder 'Ingediende uitslagen' ziet u alle doorgegeven uitslagen, bevestigingen en bezwaren. De arbiter kan bezwaren daar direct afhandelen."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Teamtoernooien",
      "icon": "🏅",
      "items": [
        {
          "title": "Teambeheer",
          "content": "Teams aanmaken en spelers toewijzen. De volgorde bepaalt op welk bord de speler speelt.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Bordparingen",
          "content": "Bij teammatches worden de borden binnen elke teamparing automatisch toegewezen. Uitslagen worden per bord en daarnaast als teamuitslag (bordpunten en matchpunten) vastgelegd."
        },
        {
          "title": "Teamscores",
          "content": "De teamstand kan worden gesorteerd op matchpunten (2/1/0 of 3/1/0) en bordpunten. Er zijn aparte teamtiebreaks beschikbaar (Buchholz, Sonneborn-Berger, onderling resultaat)."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Categorieën en prijzen",
      "icon": "🎖️",
      "items": [
        {
          "title": "Leeftijdscategorieën (jeugd)",
          "content": "Maak leeftijdscategorieën voor jeugdklassementen (bijv. U8, U10, U12). Spelers worden automatisch ingedeeld op basis van hun geboortejaar.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Leeftijdscategorieën (senioren)",
          "content": "Voor seniorenklassementen (bijv. 50+, 65+) kunt u categorieën met een minimumleeftijd instellen.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Ratingcategorieën",
          "content": "Groepeer spelers op ratingbereik (bijv. U1400, U1800) voor aparte categorieklassementen.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Categorieën per schooljaar",
          "content": "Groepeer bij schooltoernooien spelers per leerjaar (bijv. groep 1–4 of 5–7): een leerjaarcategorie omvat een bereik van het laagste tot het hoogste leerjaar (tot 13). Spelers worden ingedeeld op het leerjaar dat voor hen is ingevoerd (bijv. 5, 5a, Kl. 5 of een bereik zoals 3/4); een speler zonder herkenbaar leerjaar valt in geen enkele leerjaarcategorie.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Prijsconfiguratie",
          "content": "Definieer prijzen per plaats in de eindstand — het bedrag en hoe gedeelde plaatsen het verdelen; de prijzenlijst kent ze toe (een knock-out volgens zijn schema, een toernooi met meerdere fasen volgens de eindstand). Categorieprijzen: onder „Categorieprijzen” krijgt elke categorie (tabblad Categorieën) haar 1e, 2e, … prijs; die gaat naar de besten van de categorie in dezelfde stand en wordt niet gedeeld (de tiebreaks beslissen). „Geen dubbele prijzen” (standaard): een speler krijgt maar één prijs, de hoogste, bij gelijke bedragen de plaatsprijs; de andere prijs gaat naar de volgende speler. „Op hele eenheden” rondt gedeelde prijzen naar beneden af en geeft de overgebleven eenheden één voor één aan de hoger geplaatste spelers. Teamtoernooien kennen geen categorieprijzen toe."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Registratiebeheer",
      "icon": "📋",
      "items": [
        {
          "title": "Online registraties beheren",
          "content": "Onder 'Registraties' kunt u alle inkomende online registraties zien. U kunt ze individueel of in bulk goedkeuren of afwijzen.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Inschrijving in-/uitschakelen",
          "content": "In de toernooi-instellingen kunt u online inschrijving in- en uitschakelen. Zodra die is ingeschakeld, verschijnt de inschrijflink op de openbare toernooipagina."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Publicatie",
      "icon": "🌐",
      "items": [
        {
          "title": "Een toernooi publiceren",
          "content": "Gebruik de schakelaar 'Publiceren' om uw toernooi openbaar zichtbaar te maken. Zolang een toernooi niet is gepubliceerd, is het alleen zichtbaar voor ingelogde gebruikers met toegang."
        },
        {
          "title": "Openbare slug",
          "content": "Kies een leesbare slug voor een nette URL (bijv. /public/tournaments/clubkampioenschap-2026). Zonder slug wordt de interne ID gebruikt."
        },
        {
          "title": "Wat wordt openbaar?",
          "content": "Stand, paringen, kruistabel, spelerslijst en rondeschema. Optioneel ook online inschrijving en het spelersportaal."
        },
        {
          "title": "Pushmeldingen voor spelers",
          "content": "Spelers, ouders en trainers kunnen op de openbare toernooipagina met “Houd me op de hoogte” een melding krijgen wanneer een ronde is gepaard. U hoeft niets te doen: er is geen publicatiestap, de meldingen gaan enkele seconden na het opslaan van de ronde de deur uit. Het voorbeeld van de paringen verstuurt niets; niet-gepubliceerde toernooien en testkopieën versturen nooit iets. Wijzigt u paringen, dan krijgen alleen de betrokken spelers een melding “gewijzigd”; verwijdert u een ronde, dan krijgen de spelers daarvan “ingetrokken”. U ziet niet wie er volgt — de aanmeldingen zijn anoniem. Na het terugzetten van een back-up moet iedereen zich opnieuw aanmelden. De knop verschijnt alleen als de beheerder van de site push heeft ingesteld."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Rapporten & exports",
      "icon": "🖨️",
      "items": [
        {
          "title": "Kruistabel",
          "content": "Maak printklare kruistabellen met alle uitslagen. Ideaal om in de speelzaal op te hangen en voor clubwebsites."
        },
        {
          "title": "Statistieken",
          "content": "Toernooistatistieken met een overzicht van resultaatdistributie, ratingontwikkeling en andere metrics."
        },
        {
          "title": "Aangepaste rapportage-indelingen",
          "content": "Aangepaste kolomindelingen voor rapporten maken en opslaan. Kies welke kolommen (naam, club, rating, punten, tiebreaks, enz.) in welke volgorde verschijnen.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel-export",
          "content": "Exporteer spelerslijsten, standen en uitslagen als Excel-bestand."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Kiosk instellen (zaalscherm)",
      "icon": "📺",
      "items": [
        {
          "title": "Instellingenpagina",
          "content": "Op /public/kiosk/<slug>/setup staat een openbaar formulier dat de kiosk-URL samenstelt: selectievakjes voor de weergaven (paringen, stand, laatste uitslagen, kruistabel, knock-outschema, teamstand), automatisch wisselen aan/uit, interval (5–600 s), eigen titel en externe URL's om in te sluiten. 'Kiosk starten' opent de URL in een nieuw tabblad dat u schermvullend kunt weergeven.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL-parameters",
          "content": "De configuratie zit volledig in de queryparameters — er is geen databaserij nodig. Voorbeeld: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. U kunt één URL per tv opslaan (bijv. zaal A: paringen + stand; zaal B: knock-outschema + sponsor-iframe).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Uitslaginvoer door spelers (submit=1)",
          "content": "Bij individuele toernooien schakelt `submit=1` een zoekvenster in. Spelers tikken op hun naam, zien hun paring en geven de uitslag door. De melding komt in /tournaments/<id>/results terecht met een badge 'Kiosk' en wacht op uw goedkeuring. Bij teamtoernooien blijft de kiosk alleen-lezen.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Externe pagina's insluiten",
          "content": "U kunt willekeurige webpagina's tussen de toernooiweergaven laten wisselen (sponsorpagina's, schema's, bonden). Ze worden als iframe ingesloten — sommige sites blokkeren dat via X-Frame-Options/CSP, wat tijdens het tonen zichtbaar wordt."
        },
        {
          "title": "Verversen",
          "content": "De kiosk haalt elke `interval` seconden op de achtergrond nieuwe gegevens op. Nieuwe paringen en uitslagen verschijnen automatisch, zonder handmatig te vernieuwen."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ-, TRF- & SWT-export",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ-export (Wertungsportal XML)",
          "content": "Exporteer het toernooi als een DWZ-toernooibestand (schema DSB_DWZ_TournamentReport 2.5) voor rapportage aan het Wertungsportal van de Duitse Schaakbond (DSB). Het bestand bevat alle spelersgegevens en partijen in het officiële formaat en is beschikbaar voor alle toernooitypen.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF-export",
          "content": "Exporteer in TRF-formaat (Tournament Report File) voor de FIDE-ratingverwerking. Het standaardformaat voor internationale toernooien.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT-export (SwissChess, experimenteel)",
          "content": "Exporteer het toernooi als SwissChess .SWT-bestand om het in SwissChess voort te zetten of van daaruit in te dienen: individuele en teamtoernooien volgens Zwitsers systeem en round-robin; een WAM wordt gedownload als ZIP met één .SWT-bestand per groep, en een toernooi met meerdere fasen biedt één bestand per fase in Zwitsers systeem of round-robin. Knock-outtoernooien worden niet geëxporteerd. De export is experimenteel: tot nu toe is hij alleen gecontroleerd door hem opnieuw te importeren, nog niet in SwissChess zelf. Vóór het downloaden toont een dialoogvenster wat is ingekort of weggelaten — open het bestand in SwissChess en controleer de lijsten, de kruistabel en de uitslagen voordat u erop vertrouwt.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Back-up & hulpmiddelen",
      "icon": "🛠️",
      "items": [
        {
          "title": "Toernooiback-up",
          "content": "Maak een volledige back-up van uw toernooi als bestand. Bevat alle spelers, ronden, paringen en uitslagen."
        },
        {
          "title": "Toernooi dupliceren",
          "content": "Maak een kopie van een bestaand toernooi met alle instellingen en spelers, maar zonder rondes. Ideaal voor terugkerende toernooien. Een testkopie kan ook de rondes en uitslagen overnemen, om iets uit te proberen zonder het origineel aan te raken."
        },
        {
          "title": "Toernooiformaat omzetten",
          "content": "Zet een toernooi om naar een ander formaat binnen zijn familie — individueel of team (bijv. Swiss → Round Robin). Vóór ronde 1 wordt het hele toernooi omgezet. Na gespeelde rondes blijven die behouden en wordt de volgende ronde met het nieuwe systeem ingedeeld; een knock-out wordt na een selectie als nieuwe fase toegevoegd. Omzettingen die niet mogelijk zijn (bijv. vanuit een knock-out of naar WAM) worden geweigerd met uitleg en een uitweg."
        },
        {
          "title": "Toernooi splitsen",
          "content": "Splits een toernooi in meerdere toernooien, bijvoorbeeld per categorie of groep. Handig voor toernooien met aparte rating klassen.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM-toernooien",
      "icon": "🎯",
      "items": [
        {
          "title": "Groepstoewijzing",
          "content": "In de WAM-modus verdeelt u eerst het veld in groepen. Het venster 'Groepen indelen' biedt slangsysteem, verdeling op volgorde en willekeurige verdeling. De groepsgroottes worden automatisch in evenwicht gebracht.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Verloop",
          "content": "Een WAM verloopt in fasen: groepsindeling → rondes iedereen-tegen-iedereen binnen de groepen (het hele schema in één keer) → optioneel een knock-outfase → eindstand. De knock-out is een eigen fase met eigen paringen, uitslagen en standentab."
        },
        {
          "title": "Groepsstanden",
          "content": "Elke groep heeft een eigen stand met punten en tiebreaks. De openbare toernooipagina toont alle groepsstanden naast elkaar, en de eindstand voegt ze samen volgens de ingestelde regels."
        },
        {
          "title": "Knock-outfase in WAM",
          "content": "Zijn de groepsronden gespeeld, zet het WAM dan in het overzicht om naar knock-out; nog niet gespeelde groepsronden worden na je bevestiging verwijderd. Uit elke groep gaan evenveel spelers door (hoogstens zoveel als de kleinste groep actieve spelers heeft), eerst de groepswinnaars, kruislings over de groepen geplaatst: bij twee groepen speelt A1 tegen B2 en B1 tegen A2. Bij een even aantal groepen treffen twee spelers uit dezelfde groep elkaar nooit in de eerste knock-outronde; bij een oneven aantal kan dat wel. Het schema wordt ingedeeld zoals elke knock-out (enkele of dubbele eliminatie); de spelers die niet doorgaan, staan in de eindrangschikking op volgorde van hun groepsplaats."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Knock-outtoernooien",
      "icon": "🥇",
      "items": [
        {
          "title": "Plaatsing & schema genereren",
          "content": "Voor een knock-outtoernooi kiest u de plaatsingsmethode (op rating, willekeurig of handmatig). Daaruit wordt het schema gegenereerd — bij een aantal deelnemers dat geen macht van twee is, worden in ronde 1 byes geplaatst. Knock-out voor teams (KNOCKOUT_TEAM) wordt ook ondersteund.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Doorgaan naar de volgende ronde",
          "content": "Na elke ronde gaan de winnaars automatisch door naar de volgende ronde van het schema. Bij knock-out voor teams bepaalt de teamuitslag (bordpuntentotaal of matchpunten, afhankelijk van de configuratie) wie doorgaat."
        },
        {
          "title": "Match om de derde plaats",
          "content": "Een match om de derde plaats tussen de verliezers van de halve finales kan worden ingeschakeld. Die wordt tegelijk met de finale ingedeeld en telt mee in de eindstand.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Medewerkers & rechten",
      "icon": "🤝",
      "items": [
        {
          "title": "Medewerkers uitnodigen",
          "content": "U kunt andere arbiters als medewerkers uitnodigen op uw toernooi. Het instellingenscherm toont een lijst met medewerkers met rolbadges. Het zoeken ondersteunt paginering zodat alle arbiters te vinden zijn, zelfs in grotere federaties.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Recht FULL",
          "content": "Met de FULL toestemming kan een medewerker alles doen wat je kunt: het wijzigen van toernooiinstellingen, het configureren van tiebreaks, het uitnodigen van verdere medewerkers.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Recht OPERATIONS",
          "content": "Met OPERATIONS kan een medewerker het lopende toernooi uitvoeren — ronden genereren, uitslagen invoeren, spelers toevoegen, inschrijvingen beheren, check-in doen — zonder de basisinstellingen van het toernooi te wijzigen. Ideaal voor assistent-arbiters op de speeldag.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Importeren en bijwerken vanuit een SwissChess-bestand",
      "icon": "🔄",
      "items": [
        {
          "title": "Welk bestand?",
          "content": "Het toernooibestand (.SWT) zoals SwissChess het in de map van het toernooi opslaat — niet het .SWK-, .TMP- of .BAK-bestand. Een rondeback-up (.R01, .R02, …) werkt als je die hernoemt naar .SWT. Individuele Zwitserse en round-robintoernooien, team-Zwitserse en team-round-robintoernooien; geen knock-outbestanden; maximaal 2 MiB. Bestanden van SwissChess 8 zijn bekend; een bestand met een andere opbouw wordt met uitleg geweigerd (wat is gevonden, waar — ronde, bord, speler —, welk bestand wordt verwacht en wat te doen) en nooit verkeerd gelezen.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Een toernooi bijwerken vanuit zijn bestand",
          "content": "Als je het toernooi in SwissChess leidt, upload dan na elke indeling of invoer van uitslagen het .SWT-bestand met “Bijwerken vanuit SWT” (toernooioverzicht, of boven de indelingen): het toernooi wordt de spiegel van het bestand. Voordat er iets wordt geschreven, toont het dialoogvenster elke wijziging — herkende, toegevoegde, verwijderde en teruggetrokken spelers, gewijzigde ronden en uitslagen. Spelers worden een voor een gekoppeld: FIDE ID, DSB-persoons-ID (PKZ), ZPS en lidnummer, naam met geboortedatum, unieke naam — nooit gegokt. Herkende spelers behouden hun profielkoppeling, check-in en inschrijving; de instellingen van het toernooi (naam, tiebreaks, zichtbaarheid, evenement) blijven behouden. Eerst wordt een back-up “Vóór SWT-update” opgeslagen, die alles terugzet.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Wanneer de update weigert of vraagt",
          "content": "Geweigerd (er verandert niets, de melding noemt de rijen): twee spelers met dezelfde naam en zonder FIDE ID, PKZ of geboortedatum, één ID twee keer, twee teams met dezelfde naam, een bestand van een andere soort (individueel in plaats van team, een ander aantal borden), een knock-out-, WAM- of meerfasig toernooi. Gevraagd (eenmalig bevestigen): de eerste update van een toernooi dat niet uit het bestand is aangemaakt, een afgelopen toernooi, een bestand waarin weinig spelers worden herkend, een bestand dat ouder is dan wat hier is ingevoerd, en het verwijderen van spelers met een account, een inschrijving of een check-in. Tip: geef de spelers in SwissChess een FIDE ID, PKZ of geboortedatum — dan herkent elke upload ze met zekerheid.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Toernooi van TRF aanmaken",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE-TRF-import",
          "content": "Met het TRF-importvenster maakt u een volledig toernooi aan uit een FIDE-TRF-bestand (Tournament Report File) — inclusief spelers, ronden, paringen en uitslagen. Handig om een toernooi voort te zetten dat in andere software is begonnen, of om een archieftoernooi voor analyse te importeren. SwissChess .SWT-bestanden kunnen ook rechtstreeks worden geïmporteerd met 'SWT importeren' op de toernooienpagina: individuele en teamtoernooien volgens Zwitsers systeem en round-robin (een WAM-groepsbestand wordt als round-robin geïmporteerd), geen knock-outbestanden; tiebreak-instellingen worden niet uit het bestand overgenomen, en de teamwaardering wordt uit het bestand gelezen als het die toont, anders gelden matchpunten 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Status afgeleid uit rondes",
          "content": "Geïmporteerde toernooien krijgen nu de juiste status in plaats van altijd 'SETUP': alle ronden gespeeld → COMPLETED, een deel → IN_PROGRESS, geen → SETUP. Heeft een afgerond toernooi geen einddatum, dan wordt die aangevuld met de startdatum — anders zouden via TRF geïmporteerde afgeronde toernooien ongemerkt van de openbare startpagina verdwijnen.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Duits datumformaat (DD.MM.JJJJ)",
          "content": "De importfunctie herkent nu ook de Duitse notatie met punten 'DD.MM.JJJJ' die Swiss-Chess in zijn TRF-bestanden gebruikt — niet alleen ISO-datums.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Openbaar arbiterprofiel",
      "icon": "🪪",
      "items": [
        {
          "title": "Profielpagina /public/arbiters/…",
          "content": "Optioneel kunt u een openbaar arbiterprofiel instellen: een filterbare lijst met paginering van de toernooien die u hebt geleid, statistieken, eigen huisstijl en sociale links. Standaard is het profiel privé — u kiest er bewust voor via /account/profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "TRF-aliassen claimen",
          "content": "TRF-imports verzamelen de namen van hoofdarbiters als ArbiterAlias-vermeldingen — elke schrijfwijze apart. Claim aliassen op uw profiel, en alle bijbehorende toernooien worden onder uw identiteit samengevoegd.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Basispagina's voor niet-geclaimde namen",
          "content": "Niet-geclaimde aliassen krijgen toch een eenvoudige openbare basispagina met een knop 'Profiel claimen', zodat alles al doorzoekbaar is voordat profielen actief worden ingericht."
        },
        {
          "title": "Profielinstellingen (/account/profile)",
          "content": "Op /account/profile beheert u zichtbaarheid, slug, identiteit, huisstijl (logo, accentkleur), sociale links en de lijst van uw ArbiterAliases. Slugs zijn uniek — conflicten verschijnen als 409 'slugTaken'."
        },
        {
          "title": "Openbare API's & feeds",
          "content": "Elke arbiter biedt openbare API's (toernooien, statistieken) plus iCal- en RSS-feeds, klaar om op clubsites in te sluiten of in een agenda te abonneren.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Gevarenzone (resetten & verwijderen)",
      "icon": "💣",
      "items": [
        {
          "title": "Wie mag wat?",
          "content": "Resetten en Verwijderen staan onderaan de pagina /edit en zijn alleen zichtbaar voor de OWNER — medewerkers met FULL kunnen ze niet starten. Voor beide acties moet de slug exact worden overgetypt; de server controleert de slug opnieuw voordat er iets wordt gewijzigd.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Resetten: het gespeelde wissen",
          "content": "Resetten maakt eerst een automatische back-up en verwijdert daarna in één transactie alle ronden (met paringen, bordparingen, uitsluitingen en ingediende uitslagen), verboden paringen, inschrijvingen, check-ins en inloglinktokens. Spelers, teams, leden en alle configuratietabellen blijven behouden. De status gaat terug naar SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Verwijderen: Alles wissen",
          "content": "Verwijderen wist het toernooi volledig. Voordat u kunt bevestigen, moet u een JSON-back-up downloaden — TournamentBackup hangt aan het toernooi en zou anders via cascade mee worden verwijderd. Het dialoogvenster toont een concrete samenvatting van de gevolgen ('7 rondes, 224 partijen, 64 spelers worden verwijderd').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Waarschuwing: automatische back-up uit",
          "content": "Als de automatische back-up is uitgeschakeld, vermeldt het resetvenster dat uitdrukkelijk — u kunt toch doorgaan, maar dan als bewuste keuze."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Toernooien met meerdere fasen: de fasen opbouwen",
      "icon": "🔗",
      "items": [
        {
          "title": "Wat is een fase?",
          "content": "Een toernooi kan uit meerdere opeenvolgende fasen bestaan — bijvoorbeeld een Zwitserse kwalificatie gevolgd door een knock-outfinale. Het blijft één toernooi met één openbaar adres; ronden, paringen en standen horen bij hun eigen fase. Klassieke toernooien merken er niets van: intern hebben ze precies één fase. Er zijn maximaal acht fasen mogelijk.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "De fasen opzetten in de wizard",
          "content": "De typestap van de wizard biedt een kaart 'Meerdere fasen'. Daarna verschijnt de fasenopbouw: één kaart per fase met naam, systeem, aantal ronden en een inklapbaar configuratieblok, te herschikken met slepen en neerzetten. Elke kaart behalve de laatste heeft een strook met de overgangsregel; de laatste is gemarkeerd als eindstand.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Sjablonen",
          "content": "Drie sjablonen vullen de opbouw met één klik: 'Kwalificatie + eindronde' (Zwitsers als kwalificatie, daarna een knock-out), 'Groepen + knock-out' (round-robingroepen, de groepsleiders gaan door naar een knock-out) en 'Plaatsingstoernooi' (Zwitsers, daarna een schema waarin elke plaats wordt uitgespeeld). Alles blijft daarna bewerkbaar.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Suggestie-assistent",
          "content": "Voer het verwachte aantal spelers of teams in – optioneel de beschikbare rondes als budget – en de assistent stelt passende verdelingen voor, b.v. 'x Zwitserse rondes, daarna knock-out met de top n'. Met 'Toepassen' wordt de suggestie in fasen omgezet; Met 'Afwijzen' wordt het weggegooid."
        },
        {
          "title": "Systemen per fase",
          "content": "Per fase beschikbaar: Zwitsers systeem, round-robin (optioneel verdeeld in 2 tot 26 groepen, optioneel dubbelrondig), knock-out, plaatsingsschema en de teamvarianten Zwitsers voor teams, round-robin voor teams en knock-out voor teams. Regels: team- en individuele fasen mogen niet direct op elkaar volgen, een plaatsingsschema kan niet de eerste fase zijn en is voorlopig alleen individueel. WAM wordt hier niet aangeboden: een WAM-toernooi krijgt zijn knock-outfase door het na de groepsronden om te zetten naar knock-out (zie WAM-toernooien).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Overgangsregel per fase",
          "content": "Elke fase behalve de laatste heeft een overgangsregel nodig: hoeveel er doorgaan ('top K', minstens 2, of 'top K per groep', minstens 1 per groep) en hoe ze in de volgende fase geplaatst worden — 'plaats behouden', 'groepen kruisen (slang)', 'vaste plaatsingstabel' of 'handmatig bij afsluiten'. Een in groepen verdeelde fase moet 'top K per groep' gebruiken. Een knock-outfase neemt elk aantal doorgaande spelers: de hoogst geplaatsten krijgen een bye tot de volgende macht van twee. Alleen een plaatsingsschema ingesteld op 'weigeren en melden' vraagt een macht van twee — behalve met de gelijkstandsregel 'alle gelijk geëindigden gaan door'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "De fasen worden vergrendeld zodra ronde 1 bestaat",
          "content": "Fasen kunnen worden aangemaakt, herschikt en verwijderd zolang het toernooi in de opzetfase is en er nog geen ronde is gegenereerd; daarna liggen de fasen vast. Het indelingssysteem van een fase kan nooit worden gewijzigd, en de laatste overgebleven fase kan niet worden verwijderd. De opbouw controleert voortdurend en markeert problemen op de kaart die ze veroorzaakt.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Toernooien met meerdere fasen: overgangen & eindstand",
      "icon": "🏁",
      "items": [
        {
          "title": "Fasebalk",
          "content": "De pagina met paringen toont een fasebalk met elke fase, de status ervan (gepland, actief, afgerond), het aantal gespeelde ronden en waar van toepassing een barragebadge. Ronden worden alleen in de actieve fase gegenereerd; op de tabbladen van de andere fasen zijn de knoppen om te genereren verborgen."
        },
        {
          "title": "De gekwalificeerden bevestigen",
          "content": "Zodra een fase is uitgespeeld, verschijnt 'Fase afsluiten → gekwalificeerden controleren'. Het venster toont de tabel met de kwalificatiegrens, de gekwalificeerden en de uitgeschakelde deelnemers, de beslissende tiebreak, plus de plaatsing van de volgende fase of het schema van de eerste ronde. Pas na 'Gekwalificeerden bevestigen' kan de volgende ronde worden gegenereerd. Verandert de stand intussen, dan wordt het voorbeeld opnieuw geladen en moet het opnieuw worden bevestigd.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Gelijke stand op de grens",
          "content": "Drie instelbare regels: 'een tiebreak beslist' (standaard — zijn ook alle tiebreaks gelijk, dan kiest u de gekwalificeerden zelf), 'barrage' (er wordt een barragefase ingevoegd) en 'alle gelijk geëindigde deelnemers gaan door' (het schema wordt met byes aangevuld tot de volgende macht van twee). Teruggetrokken deelnemers gaan nooit door; de volgende actieve deelnemers schuiven op en het venster vermeldt dat.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Barragefasen",
          "content": "Een barrage tussen precies twee deelnemers wordt als knock-outfase gegenereerd en valt bij remise dus onder de ingestelde reeks knock-out-tiebreaks; drie of meer deelnemers spelen een enkelrondige round-robin. Gekwalificeerden die al vaststaan, worden direct in de volgende fase gezet; de winnaars van de barrage worden later toegevoegd. Als meerdere groepen tegelijk op hun eigen grens gelijk staan, is alleen een handmatige keuze mogelijk; barrages voor teams werken met precies twee teams.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Handmatige keuze, heropenen, auditspoor",
          "content": "U kunt de gekwalificeerden in het venster ook handmatig kiezen; een keuze die afwijkt van de berekende volgorde wordt nog een keer bevestigd en met uw naam vastgelegd. 'Fase heropenen' maakt een afsluiting ongedaan — de bevestigde gekwalificeerden vervallen en de volgende fase verliest haar deelnemerslijst. Dat werkt alleen zolang de volgende fase (of een ingevoegde barrage) nog geen ronden heeft. Beide acties verschijnen in het activiteitenlogboek als 'fase afgesloten' / 'fase heropend'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Plaatsingsronde",
          "content": "Een plaatsingsschema speelt elke plaats uit in plaats van alleen de winnaar: verliezers spelen verder om de lagere plaatsen, de ronden heten 'plaatsingsronde n' en de afzonderlijke matches heten bijvoorbeeld 'match voor plaats 5'. Het aantal deelnemers moet een macht van twee zijn — in de opbouw kiest u tussen 'aanvullen met byes' en 'afwijzen en rapporteren'. Byes gaan naar de hoogst geplaatsten."
        },
        {
          "title": "Faseweergaven, eindstand & exports",
          "content": "De openbare toernooipagina, de paringen en de kruistabel krijgen allemaal tabbladen per fase; een knock-outfase toont het schema in plaats van een kruistabel. Na de laatste fase voegt het tabblad 'Eindstand' alle fasen samen: wie verder kwam, staat vóór iedereen die eerder werd uitgeschakeld. De Excel-export schrijft één werkblad per fase plus een totaalblad (met een melding over de voorlopige stand zolang het toernooi loopt). TRF16 kan maar één fase per bestand bevatten, dus het toernooioverzicht toont één TRF-knop per exporteerbare fase (alleen Zwitserse en round-robinfasen — geen knock-out-, plaatsings- of barragefasen). De DWZ-export omvat daarentegen het hele toernooi over alle fasen.",
          "badges": [
            "Excel",
            "TRF16",
            "DWZ"
          ]
        }
      ]
    },
    {
      "id": "knockout-variants",
      "title": "Knock-outvarianten: dubbele eliminatie & tiebreaks",
      "icon": "🌳",
      "items": [
        {
          "title": "Enkele en dubbele eliminatie",
          "content": "Onder 'Knock-outinstellingen' kiest u de vorm van het schema: enkele of dubbele eliminatie. Bij dubbele eliminatie gaat een verliezer uit het winnaarsschema naar het verliezersschema en ligt pas na een tweede nederlaag uit; verliezers van een winnaarsronde treffen de winnaars van de overeenkomstige verliezersronde, zodat er geen directe herhaling van een partij is. Dubbele eliminatie is nog niet beschikbaar voor knock-outs voor teams — de instelling kan worden opgeslagen, maar het genereren van ronde 1 wordt dan geweigerd.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Modus van de grote finale",
          "content": "Alleen bij dubbele eliminatie: met 'één finale (geen reset)' wint de winnaar van de grote finale het toernooi, ook als hij of zij uit het verliezersschema komt. Met 'schemareset (eerlijke dubbele finale)' wordt één extra resetpartij gepland als de speler uit het verliezersschema de eerste grote finale wint — dan hebben beiden precies één nederlaag. Een grote finale die in remise eindigt, moet altijd handmatig worden beslist.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Beslissing bij gelijk geëindigde matches",
          "content": "Vier modi: 'handmatig' (de arbiter kiest de winnaar), 'alleen armageddon', 'blitzbarrage → armageddon' en de 'FIDE-reeks: rapid → blitz → armageddon'. Rapid- en blitzfasen bestaan elk uit twee partijen, armageddon uit één. Armageddon is asymmetrisch: wit moet winnen, remise telt als winst voor zwart — daarom eindigt de reeks altijd daar. De bedenktijden voor rapid, blitz en armageddon (wit/zwart) worden daarnaast ingesteld.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Hoe een tiebreakronde verloopt",
          "content": "Wanneer u de volgende ronde genereert, maakt het systeem eerst een aparte tiebreakronde voor alleen de matches die gelijk eindigden — met alleen de betrokken paringen en benoemd naar de fase (rapidbarrage, blitzbarrage, armageddon). Speel die ronde en genereer daarna opnieuw de volgende ronde. Bij teams worden bij rapid en blitz alle borden opnieuw gespeeld, terwijl armageddon alleen op bord 1 wordt gespeeld, waarbij remise in het voordeel van het uitspelende team telt."
        },
        {
          "title": "Gelijk geëindigde matches met de hand beslissen",
          "content": "In de modus 'handmatig' — of zodra de reeks is uitgeput — meldt het systeem dat minstens één match gelijk is geëindigd. In het venster 'Gelijk geëindigde knock-outmatches beslissen' kiest u per match een winnaar en genereert u van daaruit de volgende ronde. De beslissing wordt in het auditlogboek vastgelegd en kan worden overschreven door opnieuw te kiezen."
        },
        {
          "title": "Wat na ronde 1 vergrendeld is",
          "content": "Zodra ronde 1 is ingedeeld, liggen de vorm van het schema, het aantal partijen per match en de plaatsingsmethode vast (HTTP 409); de beslissingsregel bij gelijke stand en de bijbehorende bedenktijden blijven bewerkbaar. De editor voor handmatige plaatsing met slepen en neerzetten is alleen beschikbaar bij individuele knock-outs met plaatsingsmethode 'handmatig' en vóór de eerste ronde. In een toernooi met meerdere fasen plaatst een knock-outfase haar gekwalificeerden volgens de overgangsregel, dus de plaatsingsmethode van het toernooi geldt daar niet.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Weergaven en rondenamen",
          "content": "Op de pagina met paringen kunt u wisselen tussen schema en rondelijst; bij dubbele eliminatie worden winnaarsschema, verliezersschema en grote finale apart weergegeven. Het openbare schema staat op /public/tournaments/<slug>/bracket. De rondenamen worden afgeleid: finale, halve finale, kwartfinale, anders 'achtste finale' enz. (ronde van 16/32/…), plus 'verliezers R n', 'grote finale', 'grote finale (reset)' en 'match om de 3e plaats'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lijst, voorbeeld & rapportbestand",
      "icon": "🧾",
      "items": [
        {
          "title": "Waar de DWZ-lijst vandaan komt",
          "content": "De DWZ-lijst wordt niet geüpload maar automatisch gesynchroniseerd via de REST-interface van het ratingportaal van de Duitse bond. Op /rating-lists verschijnt de DWZ-lijst met geldigheidsperiode, aantal spelers en importdatum; de knoppen voor uploaden en opnieuw synchroniseren daar gelden alleen voor de FIDE-lijsten.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Dagelijkse synchronisatie",
          "content": "De DWZ-synchronisatie draait dagelijks om 03:00 en bij het starten van de server als de bestaande lijst ouder is dan zeven dagen. Als de gegevens van het ratingportaal sinds de laatste import niet zijn veranderd, wordt de import overgeslagen — een lijst die 'niet bijgewerkt' lijkt, is meestal correct en niet defect. Een geforceerde herimport is alleen mogelijk via het starten van een beheertaak. Elke uitvoering levert een taakvermelding op; DWZ- en FIDE-imports sluiten elkaar uit, zodat de server nooit twee grote imports tegelijk verwerkt.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "DWZ-voorbeeld binnen een toernooi",
          "content": "De kolom 'DWZ-voorbeeld' schat na elke ronde de nieuwe DWZ volgens de Duitse ratingregels (ontwikkelingscoëfficiënt met jeugdversnelling onder 20 jaar en afremming onder DWZ 1300 bij een negatieve score). Reglementaire uitslagen en byes tellen niet mee. Spelers zonder rating krijgen pas een eerste DWZ na minstens vijf partijen tegen tegenstanders met rating. Basis is de rating die bij de start van het toernooi is vastgezet. Het voorbeeld is uitdrukkelijk onofficieel — de verwerking door de bond zelf is leidend.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "De DWZ-index doet ertoe",
          "content": "Een DWZ wordt weergegeven als 'rating - index' (bijvoorbeeld 1900 - 65). De index beperkt hoe ver een rating kan bewegen en komt automatisch uit de DWZ-lijst. Voor een met de hand ingevoerde speler zonder index gebruikt de preview de limiet voor gevestigde spelers in plaats van de zeer strakke beginnerslimiet. Een DWZ van 0 betekent 'geen nationale rating'; federatieleden zonder DWZ verschijnen zo in de lijst."
        },
        {
          "title": "Het maken van het DWZ-rapportbestand",
          "content": "'DWZ exporteren' op het toernooioverzicht maakt het XML-bestand voor het ratingportaal (schema DSB_DWZ_TournamentReport 2.5), voor elk toernooitype. Alleen afgesloten ronden worden meegenomen; tiebreakronden van een knock-out (rapid, blitz, armageddon) niet, barragefasen wel. Teamcompetities worden per bord als individuele partijen gemeld. De toernooi-ID blijft bij herhaalde exports gelijk, zodat correcties kunnen worden toegeordend.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Wat de export nodig heeft",
          "content": "Als verplichte gegevens ontbreken, breekt de export af met een concrete lijst van tekortkomingen in plaats van een onbruikbaar bestand te maken: speellocatie, bedenktijd, startdatum, een geldig aantal ronden, minstens twee deelnemers, minstens één partij die voor de rating telt, plus een geboortejaar en een uniek startnummer voor elke speler. De melding noemt de betrokken spelers — vul de gegevens aan en exporteer opnieuw.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Openbaar spelers zoeken bij de bond",
          "content": "Zoeken in de DWZ-lijst werkt ook zonder inloggen (zelfregistratie, zoeken naar spelers): minimaal twee tekens, beperkt tot 30 verzoeken per IP per minuut. Een federatiespeler heeft één record per club; het actieve record is gezaghebbend en bepaalt welke club wordt getoond."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Wizard & Expertmodus",
      "icon": "🧭",
      "items": [
        {
          "title": "Begeleide wizard",
          "content": "Nieuwe toernooien worden op /tournaments/new in vijf stappen aangemaakt: type, basisgegevens, format & ronden, puntentelling & rating, controleren & aanmaken. Kiest u bij de stap type de kaart 'Meerdere fasen', dan komt er een stap voor de fasen bij. De controlestap toont precies wat er wordt opgeslagen.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Voorstel voor het aantal ronden",
          "content": "Voer het verwachte aantal spelers in en de wizard stelt een rondetelling voor (bijvoorbeeld 5 ronden tot 8 spelers, 7 tot 32, 9 tot 64). Het cijfer is adviserend en wordt niet opgeslagen. Voor round-robin- en knock-outtoernooien wordt het aantal rondes sowieso afgeleid van de spelerslijst."
        },
        {
          "title": "Expert-modus",
          "content": "'Overschakelen naar expertmodus' opent /tournaments/new/expert met hetzelfde formulier als de toernooi-instellingen: alle tabbladen op één scherm, zonder stapsgewijze begeleiding. Er wordt via hetzelfde pad opgeslagen, dus het resultaat is identiek.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Live uitzending van partijen",
      "icon": "🎥",
      "items": [
        {
          "title": "Drie soorten bronnen",
          "content": "Op het tabblad 'Uitzending' stelt u een live bron in: 'PGN URL' (een continu bijgewerkt PGN-bestand zoals gepubliceerd door DGT LiveChess, LiveChess Cloud of Lichess-uitzendingen), 'PGN-upload' (een bestand van maximaal 2 MB; opnieuw uploaden vervangt de vorige partijen) of 'DGT LiveChess' (een directe verbinding met de LiveChess-server op het locatienetwerk, met een 'testverbinding'-knop). Het polling-interval is configureerbaar.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relay voor cloudinstallaties",
          "content": "Als OpenPairing in de cloud draait, kan het niet bij het netwerk van de speellocatie. Voer in dat geval het meegeleverde relay-script (scripts/broadcast-relay.ts) uit op de toernooilaptop, met het LiveChess-adres, de ingest-URL en het token dat werd getoond bij het aanmaken van de bron; het script stuurt de partijen naar buiten.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Partijen aan paringen koppelen",
          "content": "Partijen worden in deze volgorde aan paringen gekoppeld: een handmatige toewijzing, dan het bordnummer uit de PGN (met een instelbare verschuiving van het bordnummer) en ten slotte op naam. Blijft het onduidelijk, dan wordt de partij als niet gekoppeld gemarkeerd en nooit geraden — u wijst haar zelf toe in het venster.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Resultaten van de uitzending",
          "content": "Optioneel kan de uitzending resultaten suggereren. De suggesties komen in dezelfde wachtrij terecht als de inzendingen van spelers en worden nooit automatisch toegepast; de goedkeuring blijft bij jou.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Openbare partijenpagina",
          "content": "Toeschouwers volgen de borden op /public/tournaments/<slug>/games: diagram, klokken, uitslag en een partijviewer om door de zetten te bladeren; lopende partijen staan bovenaan en de pagina ververst zichzelf. De PGN van een ronde of van het hele toernooi kan worden gedownload. Chess960-partijen worden correct verwerkt.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Afbeeldingen, foto's & Toernooitekst",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner & fotogalerij",
          "content": "Op het tabblad 'Media' uploadt u een banner voor bovenaan de openbare toernooipagina en maximaal 20 galerijfoto's (elk 5 MB, JPEG/PNG/WebP; het formaat ervan wordt aan de serverzijde aangepast en opgeslagen als WebP). Herschik ze door te slepen; bijschriften zijn optioneel.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Spelersfoto's goedkeuren",
          "content": "Spelers kunnen via het portaal eigen foto's insturen. Die verschijnen eerst onder 'wacht op goedkeuring'; alleen goedgekeurde galerijfoto's worden ooit openbaar. Op de server wordt HTML uit de onderschriften verwijderd.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Toernooibeschrijving",
          "content": "Het tabblad 'Beschrijving' bevat een rich-text-editor (koppen, lijsten, citaten, links, tabellen) voor toernooitekst in vrije vorm die op de openbare pagina wordt weergegeven. De tekst kan zowel in het Duits als in het Engels worden onderhouden."
        },
        {
          "title": "Een bestaande mededeling importeren",
          "content": "In plaats van opnieuw te typen, uploadt u een bestaande aankondiging als .docx, .odt, .pdf of .rtf (max. 10 MB). De tekst wordt omgezet en blijft in de editor bewerkbaar; afbeeldingen worden niet overgenomen. Controleer de tekst voordat u opslaat — de import vervangt de huidige tekst.",
          "badges": [
            "docx",
            "odt",
            "pdf",
            "rtf"
          ]
        }
      ]
    },
    {
      "id": "activity-and-disputes",
      "title": "Activiteitenlog & uitslagbezwaren",
      "icon": "📜",
      "items": [
        {
          "title": "Toernooigeschiedenis",
          "content": "Het tabblad 'Activiteit' legt elke wijziging aan het toernooi vast — van het genereren van paringen via uitslagcorrecties tot het afsluiten van een fase. Filter op ernst (info, melding, kritiek), uitvoerder (arbiter, systeem, speler in het portaal), object en periode; elke vermelding klapt uit tot een voor/na-vergelijking. De eigenaar kan het logboek als CSV exporteren.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Openbare geschiedenis",
          "content": "Een deel van de gebeurtenissen verschijnt ook op /public/tournaments/<slug>/activity. Persoonlijke velden (e-mailadres, telefoon, geboortedatum, adres, lidmaatschaps- en FIDE-nummers) worden verwijderd, en interne gebeurtenissen blijven volledig privé.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Uitslagbezwaren",
          "content": "Als een speler een bevestigde uitslag betwist, ontstaat er een bezwaar. /tournaments/<id>/disputes toont elk geval met ronde, spelers, geclaimde uitslag, reden en status (open, opgelost, afgewezen). De pagina is momenteel niet vanuit de tabbladen gelinkt en wordt via haar adres geopend. Bij het afhandelen van een bezwaar kan een gecorrigeerde uitslag worden meegegeven — die wordt teruggeschreven in de paring, de borduitslag en de rondescore, en in het auditlogboek vastgelegd.",
          "badges": [
            "pending",
            "resolved",
            "rejected"
          ]
        }
      ]
    },
    {
      "id": "backups-and-restore",
      "title": "Back-ups, herstel & import",
      "icon": "💾",
      "items": [
        {
          "title": "Automatische herstelpunten",
          "content": "Vóór risicovolle bewerkingen maakt het systeem zelf een back-up. De aanleiding staat erbij: paringen gegenereerd, paringen opnieuw gegenereerd, paringen bewerkt, uitslag overschreven, ronde verwijderd, bulkimport van spelers, typeconversie, vóór terugzetten — plus 'handmatig' voor herstelpunten die u zelf maakt.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Herstellen en downloaden",
          "content": "In het tabblad 'Back-ups' kan elk punt worden gedownload, verwijderd of hersteld. Bij het herstellen worden alle huidige toernooigegevens vervangen door de gegevens uit de back-up. In het dialoogvenster staat dat dit niet ongedaan kan worden gemaakt, en er wordt automatisch eerst een 'vóór herstel'-punt genomen."
        },
        {
          "title": "Een toernooi maken vanuit een back-upbestand",
          "content": "De toernooilijst biedt 'Back-up importeren': een JSON-back-upbestand wordt een nieuw toernooi - handig om een toernooi van een andere installatie over te nemen of een gearchiveerd evenement weer leesbaar te maken.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Importeren vanaf een TRF-URL",
          "content": "'Importeren via URL' haalt een FIDE-TRF-bestand rechtstreeks op van een openbaar adres (bijv. een Lichess-Swiss-TRF-export of een link uit SwissChess, JaVaFo of bbpPairings) en maakt een nieuw toernooi aan met spelers, ronden en uitslagen. Alleen TRF-bestanden worden geaccepteerd; interne adressen worden geblokkeerd en grootte en duur zijn begrensd.",
          "badges": [
            "TRF",
            "URL"
          ]
        }
      ]
    },
    {
      "id": "chess960",
      "title": "Chess960 (Fischer Random)",
      "icon": "♟️",
      "items": [
        {
          "title": "Schakel het in en kies de modus",
          "content": "De schakelaar 'Chess960 (Fischer Random)' laat elke partij beginnen vanuit een gelote beginstelling; indeling, kleuren en rating blijven ongewijzigd. De stellingsmodus bepaalt hoe vaak een nieuwe stelling wordt geloot: één stelling voor het hele toernooi, één per ronde (de gebruikelijke keuze) of één per partij/bord.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Positienummers",
          "content": "Posities worden geïdentificeerd door hun Scharnagl-nummer 0 tot 959; nummer 518 is de klassieke startpositie. Voor de 'één positie voor het hele toernooi'-modus kun je een vast nummer pinnen; Als je het veld leeg laat, wordt er willekeurig geloot als ronde 1 wordt gegenereerd."
        },
        {
          "title": "Wijzigen en opnieuw loten",
          "content": "Met 'Stelling wijzigen' kunt u een ander nummer instellen voor een ronde of een enkele partij, een geldige Chess960-FEN invoeren, opnieuw loten of alle partijen van een ronde opnieuw loten; de FEN kan worden gekopieerd voor borden en schermen. De Chess960-schakelaar zelf wordt vergrendeld zodra ronde 1 is ingedeeld — de stellingen per ronde blijven wijzigbaar.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Meer hulpmiddelen voor de toernooidag",
      "icon": "🧰",
      "items": [
        {
          "title": "Toernooien van andere arbiters lezen",
          "content": "Als arbiter kun je elk toernooi op het platform lezen: overzicht, spelers, teams, paringen, standen, rapporten en de instellingen als alleen-lezen oppervlak, plus de TRF-, DWZ- en Excel-gegevensexports. Gebieden met persoonlijke of gevoelige gegevens blijven verborgen: activiteitenlogboek, samenwerkingslijst, back-ups, registraties, check-ins, media en geschillen. Je kunt niets veranderen; daarvoor is eigenaarschap of samenwerking nodig.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Incheckdashboard & QR",
          "content": "Als inchecken is ingeschakeld, telt het dashboard ingecheckte, nog verwachte en alle spelers en toont het per vermelding de methode. 'QR-code scannen' checkt spelers in via de camera (de codes zijn ondertekend en worden op de server gecontroleerd). 'Afwezigen op inactief zetten' markeert alle spelers die niet hebben ingecheckt in één keer als inactief, zodat ze niet worden ingedeeld.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Controlelijst vóór het indelen",
          "content": "Op de pagina met paringen opent 'Checklist' een overzicht per speler met score, kleurenverloop over alle ronden, eerdere tegenstanders met hun scores en de floatstatus (omhoog of omlaag gefloat). Dit is de klassieke controle voordat een indeling wordt gepubliceerd.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatisch invullen van het schema",
          "content": "Op het tabblad 'Planning' leidt 'Automatisch invullen' elke rondedatum af uit startdatum, begintijd en interval (dagelijks, om de 2 dagen, wekelijks of een vrij aantal uren). Afzonderlijke data kunnen daarna worden overschreven; 'Wissen' zet alles terug."
        },
        {
          "title": "Spelers verplaatsen naar een zustertoernooi",
          "content": "Heeft iemand zich in de verkeerde groep ingeschreven, dan verplaatst 'Verplaatsen' hem of haar naar een ander toernooi van hetzelfde evenement. Dat werkt alleen zolang in geen van beide toernooien een ronde is begonnen; startnummer, bordtoewijzing en de vastgezette startrating worden in het doeltoernooi opnieuw berekend, en de verplaatsing wordt in het auditlogboek vastgelegd.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Controles vóór ronde 1 en UX-hulpmiddelen",
      "icon": "⚠️",
      "items": [
        {
          "title": "Sorteerwaarschuwing vóór ronde 1",
          "content": "Voordat ronde 1 wordt ingedeeld, controleert het systeem of de deelnemers op rating zijn gesorteerd (en bij teams of de bordvolgorde klopt). Zo niet, dan toont een waarschuwing de betrokken spelers of borden — en klinkt er ook een hoorbare melding, zodat de waarschuwing niet verloren gaat als het venster over het hoofd wordt gezien. U kunt toch indelen of eerst de sortering corrigeren.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Inline-hulp bij instellingen",
          "content": "De configuratieschermen voor tiebreaks, categorieën en prijzen geven bij elke term een korte uitleg. Voor zelden gebruikte opties hoeft u niet meer in de handleiding te zoeken.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Tiebreaks met twee decimalen",
          "content": "Tiebreakwaarden in de stand worden consequent met twee decimalen weergegeven (bijv. 12,50 in plaats van 12,5). Dat voorkomt verwarring met punten en komt overeen met de rapporten in DSB-stijl."
        },
        {
          "title": "Inschrijving alleen op uitnodiging",
          "content": "In toernooi setup kunt u het evenement als alleen uitnodiging markeren. Het systeem genereert een geheime registratie token; de registratie pagina is alleen bereikbaar via de token URL. Het toernooi blijft publiekelijk zichtbaar, maar deelname wordt gecontroleerd.",
          "badges": [
            "Invite-Only"
          ]
        }
      ]
    }
  ],
  "adminSection": [
    {
      "id": "admin-overview",
      "title": "Overzicht beheerpaneel",
      "icon": "🛡️",
      "items": [
        {
          "title": "Toegang via /admin",
          "content": "Gebruikers met de rol ADMIN of SUPER_ADMIN krijgen onder /admin een eigen sectie met drie tabbladen: Taken, Systeem en Gebruikers. De rollen ARBITER, PLAYER en VIEWER hebben geen toegang en worden doorgestuurd naar /tournaments (of /me voor PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Rollen & rechten",
          "content": "Vijf rollen, van laagste naar hoogste toegang: VIEWER (gereserveerd voor een toekomstige alleen-lezenrol die arbiters toekennen; kan in deze versie niet worden toegewezen). PLAYER (eigen spelersgegevens + leestoegang; kan meerdere gekoppelde spelers beheren namens kinderen of pupillen). ARBITER (eigen toernooien + geaccepteerde samenwerkingen). ADMIN (alle toernooien/evenementen/ratinglijsten, gebruikersbeheer voor rollen onder het beheerdersniveau). SUPER_ADMIN (alles hierboven, plus anderen tot beheerder promoveren, toegang tot /api/admin/system en destructieve taken zoals backup-purge). Alleen een bestaande SUPER_ADMIN kan ADMIN of SUPER_ADMIN toekennen.",
          "badges": [
            "VIEWER",
            "PLAYER",
            "ARBITER",
            "ADMIN",
            "SUPER_ADMIN"
          ]
        }
      ]
    },
    {
      "id": "admin-impersonation",
      "title": "Inloggen als andere gebruiker",
      "icon": "🎭",
      "items": [
        {
          "title": "Aanmelden als een andere gebruiker",
          "content": "Vanuit het tabblad Gebruikers kan een ADMIN als een andere gebruiker inloggen — handig voor ondersteuning en om gemelde problemen na te bootsen. De oorspronkelijke beheerder blijft op de achtergrond gekoppeld.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner & veiligheid",
          "content": "Zolang u als andere gebruiker bent ingelogd, toont elke pagina een banner met de naam van die gebruiker en die van de oorspronkelijke beheerder. De banner staat in de normale paginaopbouw (niet vastgezet), zodat hij de navigatiebalk niet overlapt."
        },
        {
          "title": "Inloggen als andere gebruiker beëindigen",
          "content": "POST /api/auth/end-impersonation beëindigt de sessie en herstelt het oorspronkelijke account. Anonieme aanroepers krijgen 401, aangemelde aanroepers zonder actieve overname krijgen 400 — duidelijke statuscodes voor monitoring.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Gebruikersbeheer",
      "icon": "👤",
      "items": [
        {
          "title": "Gebruikers weergeven en aanmaken",
          "content": "Het tabblad Gebruikers toont elk account met e-mailadres, rol en aanmaakdatum. 'Nieuw aanmaken' maakt een gebruiker aan met een tijdelijk wachtwoord — dat wachtwoord wordt één keer getoond."
        },
        {
          "title": "Rol wijzigen",
          "content": "Met één klik wijzigt u de rol van een gebruiker. De bij de installatie aangemaakte systeembeheerder is beschermd tegen per ongeluk degraderen — die kan niet naar ARBITER of PLAYER worden teruggezet.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Wachtwoord resetten",
          "content": "'Wachtwoord resetten' genereert een nieuw tijdelijk wachtwoord voor de gebruiker. De gebruiker wordt gevraagd het bij volgende aanmelding te wijzigen."
        },
        {
          "title": "Gebruiker verwijderen",
          "content": "Het verwijderen van een gebruiker werkt volgens het schema door in zijn of haar toernooien; doe dit dus bewust."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Taken & handmatig starten",
      "icon": "⚙️",
      "items": [
        {
          "title": "Taken uitvoeren",
          "content": "Vanuit het tabblad Taken kunt u handmatig drie achtergrondtaken starten: DWZ-synchronisatie (de ratinglijst opnieuw importeren), DB-back-up (PostgreSQL-dump) en back-ups opschonen (oude back-ups verwijderen volgens het bewaarbeleid). Elke start legt een JobRun-rij vast.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Live uitvoer (SSE)",
          "content": "Terwijl een taak draait, wordt de uitvoer via Server-Sent Events naar de browser gestreamd. U ziet voortgang, fouten en de eindstatus zonder te herladen."
        },
        {
          "title": "Takengeschiedenis",
          "content": "JobRuns worden bewaard met begin- en eindtijd, duur, exitstatus en een fragment van de uitvoer. Gebruik de geschiedenis om bijvoorbeeld na te gaan of de back-upcron van afgelopen nacht echt is gelukt."
        },
        {
          "title": "DWZ geforceerd opnieuw synchroniseren",
          "content": "De handmatige DWZ-trigger negeert de cacheheuristiek en importeert de DSB-lijst volledig opnieuw. Handig als na een lijstwijziging verouderde gegevens blijven hangen.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Systeemstatus",
      "icon": "📈",
      "items": [
        {
          "title": "Database en migraties",
          "content": "Het tabblad Systeem test de databaseverbinding en toont de laatst toegepaste Prisma-migratie. Handig om te controleren of alle draaiende pods/containers op hetzelfde schema staan."
        },
        {
          "title": "Cron-status",
          "content": "Voor elke ingebouwde cron (DWZ-synchronisatie, back-up, back-ups opschonen, dagelijkse samenvatting) wordt het tijdstip van de laatste geslaagde uitvoering getoond. Ontbreekt een vermelding, dan is de taak niet uitgevoerd of uitgeschakeld."
        },
        {
          "title": "Omgevingsvariabelen",
          "content": "Kritieke omgevingsvariabelen (DATABASE_URL, NEXTAUTH_URL, SMTP_*, ADMIN_NOTIFICATION_EMAIL enz.) worden met hun aanwezigheidsstatus getoond — waarden worden NIET getoond, alleen 'ingesteld' / 'ontbreekt'. Zo ziet u hiaten in de configuratie zonder geheimen prijs te geven.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Runtime-informatie",
          "content": "De Node-versie, de servertijd en de heaplimiet van Node in de container (1536 MB) worden getoond. Die limiet is bewust: zo worden geheugentekorten zichtbaar voordat de OOM-killer van de kernel het proces beëindigt."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Foutmeldingen",
      "icon": "📧",
      "items": [
        {
          "title": "Ontvanger",
          "content": "Wie in ADMIN_NOTIFICATION_EMAIL is ingesteld, ontvangt e-mails over kritieke incidenten. Is die niet ingesteld, dan gaan waarschuwingen ongemerkt verloren — stel hem dus in."
        },
        {
          "title": "Wat triggert een waarschuwing",
          "content": "Waarschuwingen worden verstuurd bij: HTTP 5xx-antwoorden, bewaakte 4xx-codes (403/409/413), mislukte imports (ratinglijsten, TRF), mislukte back-ups, niet-afgevangen excepties en OOM-afbrekingen.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplicatie",
          "content": "Identieke fouten worden binnen een schuivend tijdvenster (vingerafdruk + categorie) samengevoegd, zodat een golf van 5xx-fouten geen honderden e-mails oplevert. De lengte van het venster is instelbaar via ADMIN_NOTIFICATION_DEDUP_MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "Een aparte Docker-container bewaakt de logs van de app-container op OOM-/abort-patronen en mailt de beheerder, ook als het app-proces niet meer werkt. Zo blijft u ook bij harde crashes op de hoogte.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Dagelijkse samenvatting",
          "content": "Optioneel verstuurt een cron dagelijks een overzicht van alle waarschuwingen van de laatste 24 uur — ook van de waarschuwingen die door deduplicatie werden onderdrukt. Handig om dingen te zien die onder de radar bleven.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Overzichten, ranglijsten & auditlogboek",
      "icon": "🗂️",
      "items": [
        {
          "title": "Verdere beheerderstabbladen",
          "content": "Naast Taken, Systeem en Gebruikers zijn er het tabblad 'Clubs' en — alleen voor SUPER_ADMIN — 'Auditlogboek'. Het auditlogboek toont gebruikersgebeurtenissen (aangemaakt, bijgewerkt, rol gewijzigd, verwijderd, als gebruiker ingelogd, wachtwoord gereset) en wijzigingen van systeeminstellingen met tijdstempel, uitvoerder en betrokken account, 50 vermeldingen per pagina.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Het opnieuw opbouwen van de clubdirectory en ranglijsten",
          "content": "Het openbare cluboverzicht en de spelersranglijsten worden afgeleid van de ratinglijsten en na elke geslaagde DWZ- of FIDE-import opnieuw opgebouwd (taaktypen 'clubgids opnieuw opbouwen' en 'ranglijsten opnieuw opbouwen'). Mislukt het opnieuw opbouwen, dan blijft de import zelf geldig; het opbouwen kan ook met de hand worden gestart, en wat ontbreekt wordt bij het starten van de server ingehaald.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Clubcoördinaten",
          "content": "Op het tabblad 'Clubs' worden de coördinaten voor de clubkaart bijgehouden; een gebundelde plaatsenlijst vult ontbrekende locaties automatisch in. Clubs die niet langer in een lijst voorkomen, worden op nul gezet in plaats van verwijderd, zodat eenmaal ingevoerde coördinaten behouden blijven.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Import van ratinglijsten (idempotent)",
      "icon": "🔁",
      "items": [
        {
          "title": "Hervatten bij gedeeltelijke fout",
          "content": "Als de import van een ratinglijst halverwege afbreekt (bijv. door een netwerkstoring), gaat de volgende uitvoering verder waar de vorige stopte in plaats van opnieuw te beginnen. Geïmplementeerd via gedeeltelijke unieke indexen (pkz voor DWZ, fideId voor FIDE) en skipDuplicates."
        },
        {
          "title": "Atomaire wissel",
          "content": "Bij het opnieuw uploaden van een lijst wordt de oude tabel niet eerst gewist — zoeken blijft tijdens de hele import beschikbaar. Pas aan het eind schakelt het systeem in één atomaire stap over naar de nieuwe lijst, dus er is geen moment met lege zoekresultaten.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Gedeeltelijke gegevens verborgen",
          "content": "Een import die nog niet is voltooid, verschijnt nog niet in de openbare zoekfunctie. Spelers zien nooit een 'half geladen' lijst tijdens een import."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "AI-assistenten (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Wat de MCP-server biedt",
          "content": "OpenPairing draait een Model Context Protocol-server op /api/mcp (Streamable HTTP), zodat AI-assistenten zoals Claude schaakgegevens rechtstreeks kunnen opzoeken. Voor de openbare tools is geen account nodig: gepubliceerde toernooien met standen, indelingen, kruistabellen, knock-outschema's, speelschema's en partijen in PGN, zoeken naar DWZ/FIDE-spelers en ratinggeschiedenis, clubs, ranglijsten en het oude DWZ-archief.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Configuratiebestand voor HTTP-clients",
          "content": "Clients die externe MCP-servers accepteren in een mcpServers-configuratie in JSON (bijvoorbeeld Cursor), hebben alleen deze vermelding nodig, zonder account. Voeg in Claude Desktop of op claude.ai in plaats daarvan het bovenstaande adres toe als aangepaste connector (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (opdrachtregel)",
          "content": "Voer deze opdracht uit in uw project om de server in Claude Code te registreren; voeg --scope user toe om hem in alle projecten beschikbaar te maken. Binnen Claude Code laat /mcp zien of de verbinding werkt.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Clients met alleen stdio",
          "content": "Clients die alleen lokale programma's kunnen starten (stdio), zoals claude_desktop_config.json in Claude Desktop, maken verbinding via de brug mcp-remote. Daarvoor is Node.js nodig; npx downloadt hem bij de eerste start.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Arbiters en beheerders: persoonlijk API-token",
          "content": "Met een persoonlijk API-token, meegestuurd als Authorization-header, krijgen arbiters en beheerders de volledige catalogus: toernooi-instellingen, spelers, ronden, uitslagen, exports en beheer. Het token kan wat uw rol toestaat, alleen-lezen of lezen en schrijven; onomkeerbare acties zoals verwijderen of resetten vereisen daarnaast de aparte optie 'Destructieve acties toestaan'. Voeg ?profile=lean (90 tools), core (154, standaard) of full (187) toe aan de URL om de toolset te kiezen.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Een API-token aanmaken", "url": API_TOKENS_URL }
        },
        {
          "title": "Token in Claude Code en stdio-clients",
          "content": "Geef in Claude Code het token mee met --header zoals getoond. Voeg voor mcp-remote \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" toe aan args en stel onder env OPENPAIRING_AUTH in op \"Bearer opk_…\", zodat het token niet in proceslijsten verschijnt.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Projectstructuur & conventies",
      "icon": "📁",
      "items": [
        {
          "title": "Mappen",
          "content": "src/app/ (Next.js App Router), src/lib/ (bedrijfslogica), src/components/ (UI), prisma/ (schema, migraties, seed), e2e/ (Playwright-tests + fixtures), bin/ (externe indelingsbinaries). De padalias '@/' verwijst naar 'src/'."
        },
        {
          "title": "Lees CLAUDE.md & AGENTS.md",
          "content": "Beide bestanden in de hoofdmap van de repo beschrijven de projectregels. Ze wijzen erop dat Next.js 16 ingrijpende wijzigingen bevat — raadpleeg node_modules/next/dist/docs/ voordat u nieuwe frameworkcode schrijft."
        },
        {
          "title": "Technologie",
          "content": "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (externe)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM-scripts",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (ontwikkelserver op localhost:3000), npm run build (productiebuild), npm run lint (ESLint), npm test (Vitest, één keer), npm run test:watch (Vitest in watch-modus)."
        },
        {
          "title": "Externe binaries ophalen",
          "content": "npm run install-bbp downloadt de bbpPairings-binary naar ./bin/. npm run install-javafo haalt de alternatieve JaVaFo-engine op. Zonder deze mislukt het genereren van Zwitserse paringen."
        },
        {
          "title": "Seeddata",
          "content": "npm run seed voert prisma/seed.ts uit en maakt ongeveer 70 demotoernooien van alle zeven toernooisoorten (elke status), plus een evenement en twee ratinglijsten. Alle hebben het voorvoegsel 'DEMO ' (slugs 'demo-…'); 'TEST '-rijen van een oudere seed worden opgeruimd. De offlineversie laadt dezelfde gegevens vanuit haar lege toernooilijst ('Demotoernooien laden') en verwijdert precies die gegevens weer."
        },
        {
          "title": "End-to-end-tests",
          "content": "npm run test:e2e start de Playwright-suite via ./e2e/run.sh. test:e2e:api draait alleen de API-driver, test:e2e:ui alleen de UI-driver. Beide gebruiken dezelfde fixtures uit e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Database en Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Een migratie creëren",
          "content": "npx prisma migrate dev --name <name> maakt een nieuwe migratie op basis van het gewijzigde prisma/schema.prisma en past die toe op de ontwikkeldatabase."
        },
        {
          "title": "De client regenereren",
          "content": "npx prisma generate werkt de gegenereerde Prisma-client bij. Uitvoerpad: src/generated/prisma — volgens afspraak staat de client daar, niet in node_modules."
        },
        {
          "title": "Schemamodellen",
          "content": "Kernmodellen: User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Configuratie: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Beheer/ops: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokale postgres",
          "content": "docker compose up -d start de PostgreSQL 16-container plus de sidecars voor back-up en OOM-bewaking. Het Caddy-profiel wordt alleen in 'prod' actief."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Tests",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest-configuratie",
          "content": "vitest.config.ts heeft globals ingeschakeld (geen imports van describe/it/expect nodig) en kent de alias '@/'. Setupbestand: src/test/setup-intl.ts (i18n-fixtures)."
        },
        {
          "title": "Een enkele test uitvoeren",
          "content": "npx vitest run src/lib/category — de hele map. npx vitest run src/lib/tiebreak/koya.test.ts — één bestand. Tests staan in mappen __tests__/ naast de broncode."
        },
        {
          "title": "Echte TRF-fixtures",
          "content": "e2e/fixtures/ bevat 11 echte TRF-bestanden van SwissChess voor de smoketests. Test bij wijzigingen aan bestandsformaat-I/O altijd met echte bestanden van de producenten, niet alleen met zelfgemaakte voorbeelden.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh kent de drivers 'api' en 'ui'. Het strategiepatroon laat dezelfde testcase draaien als HTTP-verzoek of via de UI — snelle feedback en realistische regressietests in één suite."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Extensiepunten",
      "icon": "🧩",
      "items": [
        {
          "title": "Een paring-engine toevoegen",
          "content": "Maak een nieuwe engine die de interface Engine in src/lib/pairing/ implementeert en registreer die in de factory engine.ts. De communicatie loopt via TRF (trf-writer.ts en output-parser.ts) — round-robin gebruikt in plaats daarvan Bergertabellen en heeft geen externe binary nodig."
        },
        {
          "title": "Een tiebreak toevoegen",
          "content": "Schrijf een pure functie in src/lib/tiebreak/ met de signatuur (context: TiebreakContext) => number[] en registreer die in registry.ts. Spiegel haar voor teamvarianten in team-registry.ts/team-calculator.ts. Tests staan in de bijbehorende map __tests__/."
        },
        {
          "title": "Categoriefilters",
          "content": "src/lib/category/ definieert de vier filtertypen: AGE (jeugd), AGE_MIN (senioren), RATING en GRADE (bereik van leerjaren). Nieuwe filters volgen hetzelfde patroon: pure functie + Zod-schema in src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internationalisering",
      "icon": "🌍",
      "items": [
        {
          "title": "next-intl instellen",
          "content": "next-intl met Duits als standaardtaal, op basis van een cookie, zonder URL-prefix. Vertalingen staan in messages/de.json en messages/en.json. Aan de serverkant via getTranslations() uit next-intl/server."
        },
        {
          "title": "Hulppagina staat apart",
          "content": "Deze helppagina (src/app/help/content.ts) heeft bewust eigen teksten (contentDe en contentEn), niet in messages/. Zo blijven helpteksten in de app en het helpoverzicht ontkoppeld — de test src/i18n/__tests__/tournament-help-keys.test.ts bewaakt die grens."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentatie & Auth",
      "icon": "🔬",
      "items": [
        {
          "title": "Opstarthooks van de server",
          "content": "src/instrumentation.ts implementeert register() van Next.js (validatie van omgevingsvariabelen, admin-bootstrap, crons voor DWZ en backup-purge, handlers voor unhandledRejection/uncaughtException) en onRequestError(), dat fouten van route-handlers doorstuurt naar de beheerdersmelding."
        },
        {
          "title": "Auth Helpers",
          "content": "src/lib/auth-helpers.ts biedt requireAuth(), requireTournamentAccess() (eigendom + collaborator check), en requireAdmin() (ADMIN rol). API-routes moeten altijd worden bewaakt door een van deze helpers in plaats van ad-hoccontroles."
        },
        {
          "title": "Beheerdersmeldingen",
          "content": "src/lib/notify/notify-admin.ts is het centrale ingangspunt voor waarschuwingen. Het gooit nooit een fout, dedupliceert per vingerafdruk + categorie + tijdvenster en verstuurt via SMTP. De categorieën staan in src/lib/notify/categories.ts (HTTP_5XX, BACKUP_FAILURE, IMPORT_FAILURE, UNCAUGHT_EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
