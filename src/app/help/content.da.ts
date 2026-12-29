import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (da); structure mirrors content.ts.
export const contentDa: HelpContent = {
  "pageTitle": "Hjælp",
  "pageSubtitle": "Velkommen til OpenPairing — systemet til administration af skakturneringer. Her finder du et overblik over alle funktioner.",
  "tocTitle": "Indhold",
  "playerSectionTitle": "For spillere, forældre og trænere",
  "arbiterSectionTitle": "For dommere og turneringsledere",
  "adminSectionTitle": "For administratorer",
  "developerSectionTitle": "For udviklere",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Offentlig turneringsvisning",
      "icon": "🌐",
      "items": [
        {
          "title": "Live-stilling og placeringer",
          "content": "Hver offentliggjort turnering har sin egen offentlige side. Du kan se de aktuelle stilling med point og tiebreak score til enhver tid uden at skulle logge ind."
        },
        {
          "title": "Parringer",
          "content": "Pailings side viser aktuelle og tidligere runder - der spiller hvem, brætnumre, og resultater."
        },
        {
          "title": "Krydstabel",
          "content": "Den krydstabel viser alle individuelle resultater mellem spillere på et øjeblik. Især nyttigt til rund- robin turneringer."
        },
        {
          "title": "Spillerliste",
          "content": "En komplet liste over alle registrerede spillere med deres ratings (Elo, DWZ) og klub tilhørsforhold."
        },
        {
          "title": "Arrangementer og søsterturneringer",
          "content": "Flere turneringer kan grupperes under én arrangement (fx Open + U18 + seniorer på samme weekend, eller Standard + Blitz på samme festival). Besøg / offentlig / events / [slug] for den delte hub med et overblik og links til hver sub- turnering. På hver turnering side, en pille bar over navigation lister søster turneringer - et klik skifter mellem dem uden at genåbne hub.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Notifikationer om nye runder",
          "content": "Tryk på ”Giv mig besked” på den offentlige turneringsside, tillad notifikationer, søg efter dit navn (eller dit startnummer), og gem — uden konto og uden e-mail. Du kan vælge op til 20 spillere pr. turnering (f.eks. som forælder eller træner), hold i holdturneringer eller ”Hele turneringen”. Lige efter du har gemt, kommer en bekræftelse; kommer den ikke, blokerer din enhed notifikationer. Så snart dommeren parrer en runde, får du én notifikation pr. spiller med bræt, farve og modstander (eller ”oversidder”); for hold matchen og — når holdopstillingen er indtastet — bræt og farve. Hvis dommeren ændrer parringerne, erstatter en ”ændret”-notifikation den tidligere, men kun for de berørte spillere; hvis runden slettes, står der ”trukket tilbage”. I alle-mod-alle-turneringer kommer første runde med det samme og hver senere runde, når den foregående runde er færdigspillet. Resultater og stillinger sendes ikke; en notifikation, der er ældre end 2 timer, kasseres.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Notifikationer: iPhone, stop, pr. enhed",
          "content": "På iPhone og iPad (iOS 16.4 eller nyere) virker notifikationer kun for websteder på hjemmeskærmen: tryk på Del i Safari, vælg ”Føj til hjemmeskærm”, åbn det nye symbol, og tryk på ”Giv mig besked” dér. For at stoppe åbner du ”Giv mig besked” igen og fjerner navne eller vælger ”Stop alle notifikationer”; du kan også blokere notifikationer i browseren. Alt ophører af sig selv 14 dage efter turneringen. Dit valg gælder kun den enhed, du gemte det på — på en anden telefon sætter du det op dér. Hvis dommeren gendanner en backup af turneringen, går valgene tabt, og du skal gemme dem igen.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Kioskvisning i spillesalen",
      "icon": "📺",
      "items": [
        {
          "title": "Hvad er kiosken?",
          "content": "Kiosken er en krome- mindre fuldskærmsvisning til tv 'er eller projektorer i spillehallen. Det auto-roterer gennem parringer, stilling, nyeste resultater, krydstabel, KO-turneringstræ og holdstilling - ingen navigationslinje, ingen print banner. Åbn / offentlig / kiosk / < slug > direkte, eller få dommeren til at bruge opsætningssiden.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Indsend et resultat fra kiosken",
          "content": "Når dommeren gør det muligt at indtaste resultatet (send = 1 i kiosk- URL 'en), kan du trykke på dit navn, se din parring, og rapportere resultatet (White / Draw / Black). Indlægget viser sig som \"venter\" i dommerens kontrolpanel og er godkendt der.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Eksterne sider",
          "content": "Kiosken kan også rotere eksterne websider (sponsor sites, skemaer, forbund) mellem turneringsvisninger via iframe. Nogle steder blokerer iframe indlejring - der bliver synlig ved runtime."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Onlinetilmelding",
      "icon": "📝",
      "items": [
        {
          "title": "Selvtilmelding",
          "content": "Hvis turneringslederen har aktiveret online registrering, kan du tilmelde dig direkte via den offentlige turnering side. Indtast dit navn, klub og eventuelt dit FIDE-ID eller nationale ratingnummer."
        },
        {
          "title": "DSB-spillersøgning",
          "content": "Under registreringen kan du søge efter dit navn i den tyske Chess Federation database. Dine DWZ rating og club data bliver derefter automatisk udfyldt.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Tilmeldingsstatus",
          "content": "Afhængigt af indstillingerne, vil din registrering blive gennemgået og godkendt af turneringsdirektøren, eller accepteret med det samme."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Spillerportal og konto",
      "icon": "🔑",
      "items": [
        {
          "title": "Adgang via magisk link",
          "content": "Gennem spillerportalen kan du se dine personlige turneringsdata. Adgang er via et magisk link sendt til din e-mail - ingen adgangskode nødvendig."
        },
        {
          "title": "Personlig oversigt",
          "content": "I portalen kan du se dine parringer, resultater og nuværende stående. Hold dig opdateret i hele turneringen."
        },
        {
          "title": "Spillerkonto (PLAYER)",
          "content": "Registrering af en turnering skaber automatisk en password PLAYER konto for dig. Log ind på / login med et magisk link til din e-mail - ingen adgangskode og ingen separat sign-up trin.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — dit kontrolpanel",
          "content": "/ mig lister hver turnering du er registreret til, med live stilling og din næste parring. Forældre og trænere med flere registrerede spillere får en multi-player layout, der viser et kort per spiller.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Tilmeld flere spillere",
          "content": "Forældre og trænere kan registrere flere spillere i et enkelt flow. Forholdet (self, child, ward) er fanget - for \"self\", den offentlige profil er auto- hævdet; for børn, profile- hævder er bevaret for barnet at gøre senere.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Giv et barn sin egen konto",
          "content": "Når et barn er gammel nok, den split flow flytter dem ud af forælder / træner konto i deres egen PLAYER konto. Alle spillere registrerer og den offentlige profiloverførsel; en revisionslog registrerer flytningen.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Offentlig spillerprofil",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilside /public/players/…",
          "content": "Hver spiller har en offentlig profil side med en karriere DWZ diagram, livstidsstatistik (win- rate per rating band, farvebalance, top modstandere), og den fulde liste over turneringer, de har spillet."
        },
        {
          "title": "Gør krav på en profil",
          "content": "En upåstået profil er en letvægts-readonly side med en 'Claim' knap. Du kan kræve via e-mail-link eller højre på stedet ved hjælp af en walk- in kode udstedt af dommeren.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Badges og præstationer",
          "content": "Profiler indsamle per- turnering badges (fx bræthelt, kæmpe slagter, klub derby) og kumulative badges på tværs af alle arrangementer."
        },
        {
          "title": "Genkendelse af tilbagevendende spillere",
          "content": "Hvis du registrerer med en e-mail systemet allerede kender, det anerkender dig som en tilbagevendende spiller og overflader dine eksisterende data plus en \"krav profil\" prompt."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Højdepunkter, påmindelser og rapporter",
      "icon": "✨",
      "items": [
        {
          "title": "Højdepunkter og delekort",
          "content": "Når bemærkelsesværdige resultater er bekræftet, systemet skaber højdepunkter (giant- slayer, win streak, club derby, board helten) og delt OG- kort i 1200 × 630 (foder) og 1080 × 1920 (historie).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-mails ved offentliggjort runde",
          "content": "Når en runde er offentliggjort, får du en e-mail med din parring - brætnummer, farve og modstander info leveret til din indbakke."
        },
        {
          "title": "Påmindelser T-7 / T-1",
          "content": "En cron sender påmindelser en uge og en dag før turneringen, så ingen glemmer at dukke op.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Rapport ved turneringens afslutning",
          "content": "Efter arrangementet slutter modtager du en personlig rapport med dine resultater, DWZ preview, endelig placering, og hvert højdepunkt du tjente."
        },
        {
          "title": "Træk dig, eller anmod om at sidde over",
          "content": "Fra portalen kan du trække eller bede om en oversidder. Anmodninger går direkte til turneringsdirektøren.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Indsigelse mod resultat",
          "content": "Hvis et bekræftet resultat er forkert, kan du bestride det fra portalen. Dommeren ser striden på instrumentbrættet og beslutter sig.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Dine data og rettigheder (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Dataeksport",
          "content": "Fra portalen kan du downloade en signeret JSON fil, der indeholder alle dine lagrede data - data portability under GDPR Art. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Sletning med 7 dages frist",
          "content": "Du kan anmode om sletning. Efter en 7-dages afdragsfri periode er dataene anonymiserede og afhængige optegnelser (registreringer, resultater) er cascaded korrekt - historiske turnering resultater forbliver statistisk intakt.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Check-in",
      "icon": "✅",
      "items": [
        {
          "title": "Check-in med QR-kode",
          "content": "Hvis turneringslederen har aktiveret check-in, kan du tjekke ind på stedet via QR-kode. Dette lader arrangørerne vide, hvem der er til stede."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Resultatindsendelse",
      "icon": "📊",
      "items": [
        {
          "title": "Indsendelse af resultater",
          "content": "Afhængigt af turneringens indstillinger, kan du indsende dit spilresultat selv efter spillet. Der er tre tilstande:"
        },
        {
          "title": "Tilstand: Dommeren godkender",
          "content": "Du indsender resultatet og dommeren gennemgår og bekræfter det. Indtil det er bekræftet, er det stadig et forslag.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Tilstand: Begge bekræfter",
          "content": "Begge spillere skal bekræfte resultatet. Hvis indlægget ikke stemmer overens, er der skabt en tvist for mægleren at løse.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Tilstand: Direkte indsendelse",
          "content": "Det forelagte resultat accepteres straks - der kræves ingen yderligere bekræftelse.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Stilling og tiebreaks",
      "icon": "🏆",
      "items": [
        {
          "title": "Hvordan fungerer placeringen?",
          "content": "Spillere sorteres først efter point. Når spillerne er bundet på point, tiebreak scores bestemme den endelige placering."
        },
        {
          "title": "Buchholz",
          "content": "Den Buchholz score er summen af point af alle dine modstandere. Jo stærkere dine modstandere, jo højere din Buchholz. Buchholz Cut 1 fjerner den svageste modstanders score.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Den Sonneborn-Berger score tæller de fulde point af modstandere, du slår, og halvdelen af point af modstandere, du trak med. Især almindelig i round- Robin turneringer.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Andre tiebreaks",
          "content": "OpenPairing understøtter over 25 forskellige tiebreak-systemer, herunder Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter, og mange flere."
        },
        {
          "title": "DWZ forhåndsvisning (uofficiel)",
          "content": "Søjlen 'DWZ preview' viser hver spillers estimerede nye tyske DWZ rating efter hver runde, baseret på afsluttede spil. Det implementerer DSB Wertungsordnung (Anhang 1.2: udviklingskoefficient med ungdomsacceleration for under- 20 spillere og bremsning for spillere under DWZ 1300 med negative resultater). Forfeits og oversidder er udelukket. Den officielle DWZ er indstillet kun af DSB evaluering - denne forhåndsvisning er ikke-bindende. Klik på en spillers navn i stilling for at se rund- by- runde diagram.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Aktuel rating vs. startrating",
          "content": "I lange turneringer (fx halvårlige klub mesterskaber) DWZ eller Elo kan ændre mellem runder. De stilling derefter vise både rating frosset ved turneringen start (bruges til seedning og tiebreaks) og den aktuelle live rating, side om side, når de afviger. Pailings og FIDE-kompatible tiebreaks holde ved hjælp af start rating; kun displayet følger den levende værdi.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Sådan læses krydstabellen",
      "icon": "📋",
      "items": [
        {
          "title": "Hvad viser krydstabellen?",
          "content": "Den krydstabel viser alle resultater mellem spillere i en matrix. Hver celle indeholder resultatet mod den respektive modstander (1 = win, ½ = draw, 0 = tab). Det er den centrale oversigt især i round-robin turneringer."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Turneringer med flere faser",
      "icon": "🔗",
      "items": [
        {
          "title": "Kvalifikation og finale i én turnering",
          "content": "Nogle turneringer afvikles i flere trin: først en kvalifikation (schweizer- eller round-robin-grupper), derefter en sidste fase som knockout eller en placeringsbracket. Det er stadig en enkelt turnering med en enkelt offentlig adresse - du behøver aldrig at skifte mellem to turneringssider.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Fanerne for faserne",
          "content": "En faneliste, der viser hver fase, er placeret over stillingerne, parringerne og krydstabellen. Hver fase har sit eget bord; runde numre løber kontinuerligt over hele turneringen. Skift af trin bevarer din aktuelle visning og kategorifilter og nulstiller kun rundevalget. Et knockout-trin har ingen krydstabel – den viser i stedet parentesen."
        },
        {
          "title": "Slutstilling på tværs af alle faser",
          "content": "Når den sidste fase er afsluttet, vises fanen 'Endelig rangering'. Det slår hver fase sammen til et afsluttende bord: den, der kom videre foran alle, der blev elimineret tidligere, og inde i en fase bestemmer stillingen dér. Inden da forklarer en note, at den endelige placering først afgøres efter sidste fase.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Omkamp og placeringsrunde",
          "content": "Hvis deltagerne er lige på point og ved hver tiebreak ved kvalifikations-cut, kan dommeren indsætte et slutspil - en kort fase for sig selv, der kun afgør de omstridte pladser; det er markeret som et slutspil i fanebladet. I en placeringsrunde er ingen elimineret: Spillet fortsætter efter et tab, indtil hver plads er spillet ud.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Ranglister og spillerstatistik",
      "icon": "🧮",
      "items": [
        {
          "title": "Ranglister ud fra DWZ og Elo",
          "content": "/public/players/rankings tilbyder ranglister bygget fra de importerede tyske DWZ- og FIDE-lister, der kan filtreres efter ratingtype, forbund, stat, by, klub, aldersgruppe og køn. Der findes færdige landingssider for Tyskland, hver forbundsstat, kvinder, U8 til U25, seniorer 50+/65+ og Elo standard/hurtig/blitz. Inaktive spillere er skjult som standard; de første 10.000 pladser er tilgængelige (50 pr. side).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Talentfinder",
          "content": "Talentfinderen lister unge spillere med den største gevinst i deres fødselsårspercentil over 1, 3, 6 eller 12 måneder - stigende kurver skiller sig ud, før den absolutte rating gør det. Spillere uden tilstrækkelig vurderingshistorik dukker simpelthen ikke op."
        },
        {
          "title": "Aldersjusteret rating (talentindeks)",
          "content": "Den aldersjusterede vurdering er en spillers vurdering minus medianvurderingen for alle født i samme år: positiv betyder stærkere end en typisk spiller i den alder. Listen sorterer efter alderspercentil, så stærke juniorer ikke begraves under stærkere voksne. Fødselsår med færre end 30 bedømte spillere er udeladt.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Percentilkort",
          "content": "Percentilkortet viser for hvert fødselsår vurderingen på 5., 10., 25., 50., 75., 90. og 95. percentil - 'hvor god er god i min alder?'. Den beskriver de spillere, der eksisterer i dag og er udtrykkeligt ikke en prognose for, hvordan en rating udvikler sig med alderen."
        },
        {
          "title": "Undervurderede spillere",
          "content": "Denne liste sammenligner turneringspræstation på denne platform med den offentliggjorte DWZ: præstationsvurdering (gennemsnitlig modstandervurdering + 400 × (sejre − tab) / spil) minus DWZ, over et rullende 12-måneders vindue, kun standardtidskontrol, mindst 10 bedømte spil. Fortabelser, byes og ikke-vurderede modstandere tæller ikke.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Milepælsrekorder",
          "content": "Tavlerne 'yngste til at nå 1200 / 1400 / 1600 / 1800 / 2000 / 2200' viser, hvem der har krydset en vurderingstærskel tidligst. Capture startede først i juli 2026, så tavlerne fyldes over tid; aldre er afledt fra fødselsåret (kilderne har ingen fødselsdato), og enhver, der allerede er over tærsklen, da indfangningen begyndte, er skjult som standard.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Hvor kommer tallene fra",
          "content": "Hver liste er afledt fra de importerede DWZ- og FIDE-klassificeringslister og genberegnes efter hver listeimport — DWZ dagligt, når vurderingsportalen leverer ændrede data, FIDE månedligt. Dette er en uofficiel præsentation; publikationerne fra det tyske skakforbund og FIDE forbliver autoritative. Percentiler, aldersjusterede værdier og milepælssammenligninger har brug for mindst 30 spillere i et fødselsår, ellers forbliver feltet tomt. Region og klub kommer fra DWZ-klubnøglen, så spillere, der kun har FIDE, har ingen region."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Klubber og samlet statistik",
      "icon": "🏛️",
      "items": [
        {
          "title": "Klubkatalog",
          "content": "/public/clubs giver dig mulighed for at søge i klubber efter navn, postnummer eller by og sortere efter medlemsantal, gennemsnitlig DWZ, gennemsnitlig Elo eller navn. Hver klubside viser medlemsantal, DWZ/Elo-gennemsnit og topvurderinger, et stedskort og medlemsliste."
        },
        {
          "title": "Ungdomsudviklingsindeks",
          "content": "Ungdomsudviklingsindekset rangerer klubber efter juniorfremskridt frem for topstyrke: medianprocenttilvækst for U25-medlemmer over 12 måneder, U25-ansatte, antal top-10 % juniorer og den gennemsnitlige aldersjusterede score. Kun klubber med nok aktive U25-medlemmer er opført; tallene stammer fra DWZ-listen.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Statistikside",
          "content": "/public/stats opsummerer hver importeret ratingliste: antal klubber, DWZ-bedømte og Elo-vurderede spillere, to ratingfordelingshistogrammer og topklubberne efter gennemsnitlig DWZ og gennemsnitlig Elo."
        },
        {
          "title": "Eksport og udskrift",
          "content": "Hver af disse lister kan eksporteres som JSON og har sin egen printvisning - praktisk til klubrapporter og ansøgninger om ungdomsfinansiering.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Flere funktioner for spillere",
      "icon": "✨",
      "items": [
        {
          "title": "Knockoutturneringer",
          "content": "Knockout turneringer vises som et turneringstræ. Miste et spil, og du er ude (eller falde i tabersiden i dobbelt-eliminering). Sædning er typisk ved rating. Nogle arrangementer omfatter også en 3rd- sted afspilning.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM-turneringer",
          "content": "WAM (Viennese Equalizing Mode) splitter spillere i grupper, der spiller rund- Robin indbyrdes. Hver gruppe har sin egen stillingstabel. Nogle WAM arrangementer følger op med en knockout fase mellem gruppen vindere.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Tilmelding kun med invitation",
          "content": "Nogle turneringer er markeret som invasive-kun. Tilmelding virker kun via en invitation link arrangøren sender dig personligt. Turneringen er stadig offentligt synlig, men du kan ikke registrere uden token.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Installér appen og offlineadgang",
          "content": "OpenPairing er en PWA: du kan installere den som en app fra din browser (ikon i adresselinjen på skrivebordet, 'Tilføj til Home Screen' på mobil). Offentlige turnering sider - stilling, parringer, krydstabel, spiller liste - ophold læsbar offline, når du har indlæst dem.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Magisk link udløbet",
          "content": "Spiller Portal magiske links har en begrænset gyldighed. Hvis dit link ikke længere virker, skal du bare bede om en ny fra portalen - den sendes straks via e-mail."
        },
        {
          "title": "Mobil- og printvenlig",
          "content": "Offentlige turneringssider er optimeret til smartphones og sende en dedikeret print stilark, så stilling og pairs kommer ud rent på papir på stedet."
        },
        {
          "title": "Del i stedet for udskrift",
          "content": "En 'Save-Paper' bekræfter dialog vises før hvert print, der går ud over den levende URL, en kopiknap, og en QR-kode: tilskuere scanne det på deres telefon og se stilling, parringer, og krydstabel live - intet papir behov. Print er stadig et klik væk, hvis du virkelig har brug for det. Hver trykt side har også et diskret 'Live:...' banner med URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Forside med søgning og filtre",
          "content": "Den offentlige landing side har en levende højdepunkt, fire statistiske fliser, degraderet søgning, og filtre (format, status, sort) med URL- synkroniseret tilstand. Sidebjælken bærer et aktivitetsfeed, et leaderboards på tværs af turneringen og en iCal / RSS-abonnentkontrol.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Gem turneringer",
          "content": "Tap på et kort for at gemme turneringer anonymt ind i en cookie (op2 _ saved, max 50 ID 'er). En' Saved 'række på landingssiden bringer dem tilbage."
        },
        {
          "title": "Skift tilstand (offentlig ↔ redigér)",
          "content": "Når du er logget ind, er en Eye / Wrench toggle altid synlig - den skifter mellem den offentlige visning og redigeringssiden i den aktuelle turnering. Offentlige turneringssider viser også en 'Rediger' pille for ejere og administratorer.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impressum og privatliv",
          "content": "De juridiske meddelelser findes på / impressum og / datenschutz (tyske regulatoriske sider). Begge kan nås uden at logge ind."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Oprettelse af turnering",
      "icon": "🏗️",
      "items": [
        {
          "title": "Turneringsformater",
          "content": "OpenPairing understøtter syv formater: Swiss System, Round Robin, Swiss System for Team (Swiss Team), Round Robin for Team (RR Team), WAM (Viennese Equalizing Mode), Knockout, og Knockout Team. Hvert format har sine egne parring og scoring regler.",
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
          "title": "Betænkningstider",
          "content": "Vælg mellem Standard, Rapid og Blitz. Tidsstyringen påvirker, hvilke ratinglister og Elo-beregninger der gælder.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Grundlæggende indstillinger",
          "content": "Indstil antallet af runder, mødested, datoer, arrangør, Chief Arbiter, og turneringsdirektør. Du kan også angive, om turneringen er FIDE- rated og / eller nationalt rated."
        },
        {
          "title": "Offentlig slug",
          "content": "Tildel en brugervenlig slug (f.eks. 'club- championship-2026') til den offentlige turnering URL."
        }
      ]
    },
    {
      "id": "events",
      "title": "Arrangementer",
      "icon": "📅",
      "items": [
        {
          "title": "Hvad er et arrangement?",
          "content": "En arrangement grupper flere turneringer under én paraply (fx, Open + U18 + seniorer på samme weekend, eller Standard + Blitz på samme festival). Forholdet er opt- in - standalone turneringer uden et arrangement opføre sig præcis som før.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Offentlig arrangementsside",
          "content": "Hver arrangement har sin egen offentlige side på / offentlig / events / [slug] med en oversigt, vigtigste datoer, og en liste over alle sub- turneringer. Spillere og tilskuere lander på ét sted og hoppe derfra ind i den rigtige sub- turnering."
        },
        {
          "title": "Brødkrummesti og søsterlinjen",
          "content": "Når en turnering tilhører et arrangement, en brødkrumme med arrangementsnavnet og en pille bar med søster turneringer vises over fanen navigation - hurtig skifte mellem sub- turneringer uden at genåbne hub.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Beskyttelse på tværs af ejere",
          "content": "Oprette eller knytte en turnering til et arrangement bekræfter, at du også ejer arrangementet. En enkelt testet hjælper (assertEventAttachable) dækker hver sti - POST / PUT på / api / turneringer og den fokuserede PUT / api / turneringer / [id] / arrangement - så en dommer kan ikke kræve en anden arbiter arrangement ved at tilslutte sig det.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Spilleradministration",
      "icon": "👥",
      "items": [
        {
          "title": "Tilføjelse af spillere",
          "content": "Tilføj spillere individuelt med navn, rating, klub, FIDE ID, og andre felter. Eller bruge bulk import til at tilføje mange spillere på én gang."
        },
        {
          "title": "Spillersøgning",
          "content": "Søg i DSB-databasen og importerede ratinglister (FIDE eller national) for at tilføje spillere med korrekte DWZ / Elo ratings. Som standard, søger matcher fra begyndelsen af navnet. Præfiks med * for at søge overalt i navnet.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sortering og nummerering",
          "content": "Spillere kan omsorteres og omnummereres efter forskellige kriterier (f.eks. ved rating, navn eller seedning). Displaysorteringstilstanden kan indstilles: national rating, international rating, både, eller maksimal.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Masseimport",
          "content": "Importér spillerlister fra CSV eller tekstfiler. Kolonne mapping er fleksibel.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Ratinglister",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE-lister",
          "content": "Importer officielle FIDE rating lister for Standard, Rapid og Blitz. Listerne gemmes i systemet og bruges til spillersøgning og ratingopgave.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Nationale lister",
          "content": "Importér nationale kreditvurderingslister (f.eks. DWZ). Disse bruges også til spillersøgning og rating opgave.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Vedligeholdelse af ratings under turneringen",
      "icon": "🪜",
      "items": [
        {
          "title": "Fastfrosset startrating (turnerings-DWZ)",
          "content": "Når runde 1 genereres, er systemet snapshots hver spillers nuværende DWZ og Elo i ratingNationalAtStart / ratingInternationalAtStart. Pailings, FIDE-kompatible tiebreaks, og DSB turnering evaluering læse kun dette øjebliksbillede bagefter - en senere rating- liste opdatering derfor ikke med tilbagevirkende kraft ændre pailings eller færdige stillinger.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Opdatér ratinglisten midt i turneringen",
          "content": "Half-year klub mesterskaber plejede at ramme en 409 lås når runde 1 var startet. Den blok er væk - du kan opdatere DWZ / Elo listen midt-turnering. Kun live ratings ændres; atStart forbliver uberørt, og hver opdatering registreres som en TournamentAuditEvent (RATING _ UPDATED _ VIA _ LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Manuel spillerredigering",
          "content": "Direkte redigeringer via dialogen Redigér spiller fungerer også midt-turnering: nationale og internationale vurderinger er redigerbare, atStart er bevaret. Et info banner inde i dialogen flag dette eksplicit. Hver manuel ændring er logget som RATING _ UPDATED _ MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dobbelte kolonner og sorteringsadvarsel",
          "content": "Spilletabellen viser to kolonner - Start og Nuværende - med en delta indikator. Sortering af nuværende rating viser en ravgul chip advarsel om, at denne sorteringsrækkefølge ikke er FIDE-kompatibel. I stilling, vises den aktuelle rating inline ved siden af den frosne værdi, så snart de afviger.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Dan startnumre igen — farezone",
          "content": "Før runde 1 / spillere / resort virker frictionless. Midt- turnering handlingen nu kræver en slug bekræftelse (type den publicSlug) - en bevidst hastighed bump, fordi re-seeding kan indirekte forstyrre bord og farve distribution fra runder allerede spillet. For schedule- bundne formater (Round Robin, RR Team, WAM, Knockout, Knockout Team) systemet afviser handlingen direkte med 409 - en build- in fail- safe helper (lib / resort-policy) standard nye turnering typer til BLOCKED, så en glemt sag kan aldrig lydløst ødelægge et turneringstræ.",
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
      "title": "Parringsmotorer",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Standardparringsmotoren. Implementerer det officielle FIDE Hollandsk System (FIDE Handbook C.04). Kører som en ekstern binær og styres via TRF-filer. Anbefales til alle FIDE-rated turneringer.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternativ parringsmotor. Kan bruges som en fallback, hvis bbpPairings ikke er tilgængelig.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Tiebreak-systemer",
      "icon": "⚖️",
      "items": [
        {
          "title": "Indstilling",
          "content": "Under 'Tiebreaks' i turneringen setup, kan du definere tiebreak kriterier i din foretrukne rækkefølge. Ordren bestemmer den prioritet, når spillerne er bundet på punkter."
        },
        {
          "title": "Individuelle tiebreaks (25+)",
          "content": "Points, Buchholz, Buchholz Cut 1, Sonneborn- Berger, Progressive Score, FIDE Fine, Direkte Encounter, Match Points, Rating Summen af modstandere, Rating Gennemsnit af modstandere, Performance, Playoff Points, Game Points + Qualifying, De fleste spil som sort, større antal sejre, Koya System, Manuelt input, Arranz System, Spil Descending, Recursive Rating Performance, Gennemsnitlig Recursive Performance, Rating Performance uden 2, Sum Buchholz Variable, Resultater i samme punkt gruppe."
        },
        {
          "title": "Tiebreaks for hold",
          "content": "For team turneringer: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Rundeadministration",
      "icon": "🔄",
      "items": [
        {
          "title": "Oprettelse af runder og dannelse af parringer",
          "content": "Opret nye runder og lad parringsmotoren generere parring automatisk. Motoren overvejer punkter, farvefordeling og regelkrav."
        },
        {
          "title": "Indtastning af resultater",
          "content": "Indtast resultater direkte på siden med par: Hvide gevinster, Sorte gevinster, Tegn, Forfeit (hvid eller sort), Farvel (1, ½, eller 0 point), Dobbelt Forfeit, eller Ikke spillet."
        },
        {
          "title": "Afslutning og genåbning af runder",
          "content": "Gennemfør en runde for at låse op for næste runde til parring. Hvis det er nødvendigt, kan du genåbne en afsluttet runde for at korrigere resultater."
        },
        {
          "title": "Ny dannelse af parringer",
          "content": "Hvis en parring er forkert, kan den regenereres fuldstændigt. Advarsel: Alle indtastede resultater vil gå tabt."
        },
        {
          "title": "Par de resterende spillere automatisk",
          "content": "Schweizersystem: par først nogle brætter manuelt i editoren (f.eks. i en runde oprettet med 'Pair manually'), og klik derefter på 'Par resten automatisk'. Hvert komplet bræt bevares; motoren parrer alle andre spillere efter de sædvanlige regler (forbudte par, klubbeskyttelse, acceleration). Ønskede byes respekteres, og en ulige spiller får bye. Ikke-gemte ændringer gemmes først."
        },
        {
          "title": "Udelukkelser fra runden",
          "content": "Individuelle spillere kan udelukkes fra specifikke runder (f.eks. på grund af fravær). De vil få en oversidder eller simpelthen ikke blive parret.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Planlægning af runder",
          "content": "Planlæg dato og tidspunkt for hver runde. Tidsplanen vises på den offentlige turnering side og i turneringen oversigt.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Tilstande for resultatindtastning",
      "icon": "📝",
      "items": [
        {
          "title": "Dommeren godkender",
          "content": "Spillere indsende resultater, dommeren gennemgår og bekræfter dem. Den sikreste måde for officielle turneringer.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Begge bekræfter",
          "content": "Begge spillere skal bekræfte resultatet. Hvis indlægget er i konflikt, opstår der en tvist, som mægleren kan løse."
        },
        {
          "title": "Direkte indsendelse",
          "content": "Det forelagte resultat accepteres straks. Egnet til casual turneringer eller club- interne arrangementer."
        },
        {
          "title": "Håndtering af indsendelser",
          "content": "Under \"Resultatindlæg\" kan du se alle indsendte resultater, bekræftelser og tvister. Tvister kan løses direkte af mægleren."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Holdturneringer",
      "icon": "🏅",
      "items": [
        {
          "title": "Holdadministration",
          "content": "Opret hold og tildele spillere. Brætordren bestemmer hvilken spiller der spiller på hvilket bræt.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Brætparringer",
          "content": "I holdkampe tildeles der automatisk bestyrelser inden for hvert hold parring. Resultaterne registreres både pr. bord og som et holdresultat (spilpoint og matchpoint)."
        },
        {
          "title": "Holdpointgivning",
          "content": "Holdets stilling kan sorteres efter matchpoint (2 / 1 / 0 eller 3 / 1 / 0) og spilpoint. Dedikerede hold tiebreaks (Buchholz, Sonneborn- Berger, Direct Encounter) er tilgængelige."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategorier og præmier",
      "icon": "🎖️",
      "items": [
        {
          "title": "Alderskategorier (unge)",
          "content": "Skabe aldersgrupper for ungdomsvurderinger (f.eks. U8, U10, U12). Spillere tildeles automatisk baseret på deres fødselsår.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Alderskategorier (seniorer)",
          "content": "For senior ratings (fx, O50, O65), kan du oprette minimumsalder kategorier.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Ratingkategorier",
          "content": "Gruppér spillere efter ratingintervaller (fx U1400, U1800) til separate kategoristillinger.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategorier efter klassetrin",
          "content": "Ved skoleturneringer grupperer du spillere efter klassetrin (fx 1.–4. eller 5.–7. klasse): en klassetrinskategori dækker et interval fra det laveste til det højeste klassetrin (op til 13). Spillere placeres efter det klassetrin, der er indtastet for dem (fx 5, 5a, Kl. 5 eller et interval som 3/4); en spiller uden genkendeligt klassetrin er ikke i nogen klassetrinskategori.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Præmieopsætning",
          "content": "Definér præmier pr. placering i den samlede stilling — beløbet og hvordan spillere på samme placering deler det; præmielisten uddeler dem (en knockoutturnering efter sit turneringstræ, en turnering med flere faser efter sin slutstilling). Kategoripræmier: under 'Kategoripræmier' får hver kategori (fanen Kategorier) sin 1., 2., … præmie; den går til kategoriens bedste spillere i samme stilling og deles ikke (tiebreak afgør). 'Ingen dobbeltpræmier' (standard): en spiller får kun én præmie, den højeste, ved samme beløb pladspræmien; den anden præmie går videre til næste spiller. 'Afrunding til hele enheder' runder delte præmier ned og giver de resterende enheder én til hver til de højest placerede spillere. Holdturneringer uddeler ingen kategoripræmier."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Tilmeldingsadministration",
      "icon": "📋",
      "items": [
        {
          "title": "Håndtering af onlinetilmeldinger",
          "content": "Under 'Registreringer', kan du se alle indgående online registreringer. Du kan godkende eller afvise dem individuelt eller i løs vægt.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Aktivering/deaktivering af tilmelding",
          "content": "I turneringen setup, kan du skifte online registrering til og fra. Når aktiveret, vises tilmeldingslinket på den offentlige turnering side."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Offentliggørelse",
      "icon": "🌐",
      "items": [
        {
          "title": "Offentliggørelse af en turnering",
          "content": "Brug Publish skifte for at gøre din turnering offentligt synlig. Så længe en turnering er ikke offentliggjort, er det kun synligt at logge-i brugere med adgang."
        },
        {
          "title": "Offentlig slug",
          "content": "Tildel en læsbar slug til en ren URL (fx, / offentlig / turneringer / club- championship- 2026). Uden en slug anvendes det interne id."
        },
        {
          "title": "Hvad bliver offentligt?",
          "content": "Stilling, parringer, krydstabel, spiller liste, og runde tidsplan. Muligvis også online registrering og spilleren portal."
        },
        {
          "title": "Push-notifikationer til spillere",
          "content": "Spillere, forældre og trænere kan bruge ”Giv mig besked” på den offentlige turneringsside for at få besked, når en runde er parret. Du skal ikke gøre noget: der er intet trin for offentliggørelse, notifikationerne sendes sekunder efter, at runden er gemt. Forhåndsvisningen af parringer sender intet; turneringer, der ikke er offentliggjort, og testkopier sender aldrig noget. Når du ændrer parringer, får kun de berørte spillere en ”ændret”-notifikation; når du sletter en runde, får dens spillere ”trukket tilbage”. Du kan ikke se, hvem der følger — tilmeldingerne er anonyme. Efter gendannelse af en backup skal alle tilmelde sig igen. Knappen vises kun, hvis webstedets operatør har sat push op."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Rapporter og eksport",
      "icon": "🖨️",
      "items": [
        {
          "title": "Krydstabel",
          "content": "Generér print- klar krydstables med alle resultater. Ideel til udstationering på stedet og for klubben hjemmesider."
        },
        {
          "title": "Statistik",
          "content": "Tournament statistik med en oversigt over resultatfordeling, rating udvikling, og andre målinger."
        },
        {
          "title": "Brugerdefineret rapportlayout",
          "content": "Opret og gem brugerdefinerede kolonnelayout til rapporter. Vælg hvilke kolonner (navn, klub, rating, point, tiebreak, etc.) vises i hvilken rækkefølge.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel-eksport",
          "content": "Eksportér spillerlister, stilling og resultater som en Excel-fil."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Kioskopsætning (visning i salen)",
      "icon": "📺",
      "items": [
        {
          "title": "Opsætningsside",
          "content": "På / offentlig / kiosk / < slug > / setup er der en offentlig form, der bygger kiosk URL: afkrydsningsfelter for visninger (parringer, stilling, nyeste resultater, krydstabel, KO-turneringstræ, holdstilling), rotere på / off, interval (5-600 s), brugerdefineret titel, og eksterne URL 'er til montering. \"Launch kiosk\" åbner URL' en i et nyt faneblad, som du kan køre full- screen.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL-parametre",
          "content": "Konfigurationen ligger udelukkende i query-parametre — ingen databaserække nødvendig. Eksempel: /public/kiosk/<slug>?views=pairings,stilling,latest&rotate=1&interval=30&submit=1. Du kan gemme én URL pr. tv (f.eks. Sal A: parringer + stilling; Sal B: KO-skema + sponsor-iframe).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Resultatindtastning for spillere (submit=1)",
          "content": "For individuelle turneringer, 'submit = 1' muliggør en tap-to-søgning dialog. Spillere trykke på deres navn, se deres parring, og rapportere resultatet. Indsendelsen lander i / turneringer / < id > / resultater med et 'Kiosk' skilt, afventer din godkendelse. Teamturneringer holder sig klar kun på kiosken.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Indlejring af eksterne sider",
          "content": "Du kan rotere vilkårlige websider mellem turneringsvisninger (sponsorsider, skemaer, forbund). De er indlejret som iframes - nogle steder blokere dette via X- Frame-Options / CSP, som overflader synligt på runtime."
        },
        {
          "title": "Opdatering",
          "content": "Kiosk meningsmålingerne data hvert \"interval\" sekunder i baggrunden. Nye parringer og resultater vises automatisk uden en manuel opdatering."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ-, TRF- og SWT-eksport",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ-eksport (Wertungsportal XML)",
          "content": "Eksportér turneringen som en DWZ-turneringsfil (skema DSB_DWZ_TournamentReport 2.5) til indberetning til Det Tyske Skakforbunds (DSB) Wertungsportal. Filen indeholder alle spillerdata og partier i det officielle format og er tilgængelig for alle turneringstyper.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF-eksport",
          "content": "Eksportér i TRF format (Turnament Report File) til FIDE rating beregning. Standardformatet for internationale turneringer.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT-eksport (SwissChess, eksperimentel)",
          "content": "Eksportér turneringen som en SwissChess .SWT-fil for at fortsætte den i SwissChess eller indsende den derfra: individuelle turneringer og holdturneringer efter schweizersystem og alle-mod-alle; en WAM downloades som en ZIP med én .SWT-fil pr. gruppe, og en turnering med flere faser tilbyder én fil pr. fase efter schweizersystem eller alle-mod-alle. Knockoutturneringer eksporteres ikke. Eksporten er eksperimentel: indtil videre er den kun kontrolleret ved at importere den igen, endnu ikke i selve SwissChess. Før download viser en dialog, hvad der er forkortet eller udeladt — åbn filen i SwissChess, og kontrollér lister, krydstabel og resultater, før du stoler på den.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Sikkerhedskopi og værktøjer",
      "icon": "🛠️",
      "items": [
        {
          "title": "Sikkerhedskopi af turnering",
          "content": "Opret en komplet backup af din turnering som en fil. Indeholder alle spillere, runder, parringer og resultater."
        },
        {
          "title": "Duplikér turnering",
          "content": "Opret en kopi af en eksisterende turnering med alle indstillinger og spillere, men uden runder. Ideel til tilbagevendende turneringer. En testkopi kan også overtage runderne og resultaterne, så du kan prøve noget uden at røre originalen."
        },
        {
          "title": "Konvertér turneringsformat",
          "content": "Konvertér en turnering til et andet format i samme familie — individuel eller hold (fx Swiss → Round Robin). Før 1. runde konverteres hele turneringen. Efter spillede runder bevares de, og næste runde parres efter det nye system; en knockout tilføjes som en ny fase efter en udskilning. Konverteringer, der ikke er mulige (fx ud af en knockout eller til WAM), afvises med en forklaring og en udvej."
        },
        {
          "title": "Opdel turnering",
          "content": "Opdel en turnering i flere turneringer - f.eks. efter kategorier eller grupper. Nyttig for turneringer med separate ratingklasser.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM-turneringer",
      "icon": "🎯",
      "items": [
        {
          "title": "Gruppefordeling",
          "content": "I WAM-tilstand deler man først feltet i grupper. Dialogen \"Tildel grupper\" tilbyder serpentin-, sekventiel og tilfældig distribution. Gruppestørrelser balanceres automatisk.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Forløb",
          "content": "En WAM afvikles i faser: gruppeinddeling → alle-mod-alle i grupperne (hele programmet på én gang) → eventuelt en knockout-fase → slutstilling. Knockout er en selvstændig fase med egne parringer, resultater og stillingsfane."
        },
        {
          "title": "Gruppestillinger",
          "content": "Hver gruppe har sin egen stilling tabel med point og pauser. Den offentlige turnering side gør alle gruppe borde side om side, og den endelige placering sammenfletter dem efter de konfigurerede regler."
        },
        {
          "title": "Knockoutfase i WAM",
          "content": "Når grupperunderne er spillet, konverterer du WAM til knockout på oversigten; grupperunder, der endnu ikke er spillet, slettes, når du bekræfter. Det samme antal spillere går videre fra hver gruppe (højst så mange aktive spillere, som den mindste gruppe har), gruppevinderne først og seedet på tværs af grupperne: med to grupper møder A1 B2 og B1 A2. Med et lige antal grupper mødes to spillere fra samme gruppe aldrig i første knockoutrunde; med et ulige antal kan det ske. Skemaet parres som enhver knockout (enkelt eller dobbelt eliminering); de spillere, der ikke går videre, placeres i slutstillingen efter deres gruppeplacering."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Knockoutturneringer",
      "icon": "🥇",
      "items": [
        {
          "title": "Seedning og dannelse af turneringstræ",
          "content": "For en knockout turnering du vælger seedning metode (efter rating, tilfældig, eller manuel). Turneringstræet genereres derfra - for ikke-power- of- to felter, er bortfald placeret i runde 1. Knockout Team (KNOCKOUT _ TEAM) er også understøttet.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Videregang",
          "content": "Efter hver runde går vinderne automatisk videre til næste strikkerunde. For Knockout Team, holdet resultat (board sum eller match point, afhængigt af konfiguration) drev fremskridt."
        },
        {
          "title": "Kamp om 3. pladsen",
          "content": "En tredjeplads playoff mellem semifinalen tabere kan være aktiveret. Den parres parallelt med den endelige og tælles i den endelige rangorden.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Medarbejdere og rettigheder",
      "icon": "🤝",
      "items": [
        {
          "title": "Invitation af medarbejdere",
          "content": "Du kan invitere andre mæglere som samarbejdspartnere på din turnering. Opsætningsskærmen viser en samarbejdsliste med rolleskilte. Søgningen understøtter paginering, så alle dommere er findable selv i større forbund.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Rettighed FULL",
          "content": "Med FULL tilladelse en samarbejdspartner kan gøre alt, hvad du kan: ændre turneringsindstillinger, konfigurere tiebreaks, invitere yderligere samarbejdspartnere.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Rettighed OPERATIONS",
          "content": "OPERATIONER lader en samarbejdspartner køre live turnering - generere runder, indtaste resultater, tilføje spillere, administrere registreringer, køre check-in - uden at ændre turneringens grundlæggende indstillinger. Ideel til assisterende dommere på spildagen.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Importér og opdater fra en SwissChess-fil",
      "icon": "🔄",
      "items": [
        {
          "title": "Hvilken fil?",
          "content": "Turneringsfilen (.SWT), som SwissChess gemmer den i turneringens mappe, ikke .SWK-, .TMP- eller .BAK-filen. En rundesikkerhedskopi (.R01, .R02, …) virker, hvis den omdøbes til .SWT. Individuelle schweizer- og alle-mod-alle-turneringer, hold-schweizer- og hold-alle-mod-alle-turneringer; ingen knockoutfiler; højst 2 MiB. Filer fra SwissChess 8 er kendt; en fil med et andet layout afvises med en forklaring (hvad der blev fundet, hvor — runde, bræt, spiller —, hvilken fil der forventes, og hvad du skal gøre) og læses aldrig forkert.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Opdater en turnering fra dens fil",
          "content": "Hvis du afvikler turneringen i SwissChess, så upload dens .SWT-fil efter hver parring eller indtastning af resultater med “Opdater fra SWT” (turneringsoversigten eller over parringerne): turneringen bliver filens spejl. Før noget skrives, viser dialogen hver ændring — genkendte, tilføjede, fjernede, trukne spillere, ændrede runder og resultater. Spillere matches én for én: FIDE ID, DSB-personID (PKZ), ZPS og medlemsnummer, navn med fødselsdato, entydigt navn — aldrig gættet. Genkendte spillere beholder deres profillink, indtjekning og tilmelding; turneringens indstillinger (navn, tiebreaks, synlighed, event) bevares. En sikkerhedskopi “Før SWT-opdatering” gemmes først og genskaber alt.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Når opdateringen afviser eller spørger",
          "content": "Afvist (intet ændres, meddelelsen nævner rækkerne): to spillere med samme navn og uden FIDE ID, PKZ eller fødselsdato, ét ID to gange, to hold med samme navn, en fil af en anden slags (individuel i stedet for hold, et andet antal brætter), en knockout-, WAM- eller flerfaseturnering. Spurgt (bekræft én gang): den første opdatering af en turnering, der ikke er oprettet fra filen, en afsluttet turnering, en fil, hvor få spillere genkendes, en fil, der er ældre end det, der er indtastet her, og fjernelse af spillere med en konto, en tilmelding eller en indtjekning. Tip: giv spillerne et FIDE ID, PKZ eller en fødselsdato i SwissChess — så genkender hver upload dem med sikkerhed.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Opret turnering fra TRF",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF Import",
          "content": "Den TRF import dialog kan du oprette en komplet turnering fra en FIDE TRF (Turnerapport File) - herunder spillere, runder, parringer, og resultater. Nyttig for at fortsætte en turnering startede i et andet værktøj, eller importere en arkivturnering til analyse. SwissChess .SWT-filer kan også importeres direkte med 'Importér SWT' på turneringssiden: individuelle turneringer og holdturneringer efter schweizersystem og alle-mod-alle (en WAM-gruppefil importeres som alle-mod-alle), ingen knockoutfiler; tiebreak-indstillinger hentes ikke fra filen, og holdenes pointsystem læses fra filen, hvor den viser det, ellers antages matchpoint 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Status udledt af runderne",
          "content": "Importerede turneringer får nu den rigtige status i stedet for altid 'SETUP': alle runder spillet → UDFYLDT, nogle → IN _ PROGRESS, ingen → SETUP. Hvis en færdig turnering ikke har nogen slutdato, er det tilbage-fyldt fra startdatoen - ellers TRF-importerede færdige arrangementer ville stille forsvinde fra den offentlige landing.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Tysk datoformat (DD.MM.YYYY)",
          "content": "Importøren anerkender nu også det tyske stiplede format 'DD.MM.YYY', som Swiss- Chess anvender i sine TRF-filer - ikke kun ISO-datoer.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Offentlig dommerprofil",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilside /public/arbiters/…",
          "content": "Valgfrit oprette en offentlig dommerprofil: filtrerbar, pagineret liste over turneringer, du har instrueret, statistik, branding, og sociale links. Sigtbarhed standard til privat - du vælger bevidst fra / konto / profil.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Gør krav på TRF-aliasser",
          "content": "TRF import indsamle chief- arbiter navne som ArbiterAlias poster - hver patron variant. Påstand aliaser på din profil og alle matchende turneringer er aggregeret under din identitet.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Pladsholdersider for navne uden ejer",
          "content": "Usagte aliaser får stadig en letvægts offentlig stub side med en 'Claim profil' CTA, så systemet forbliver browseable, selv før profiler er aktivt sat op."
        },
        {
          "title": "Profilindstillinger (/account/profile)",
          "content": "/ konto / profil er hvor du håndterer synlighed, slug, identitet, branding (logo, accent farve), sociale links, og listen over dine ArbiterAliases. Slugs er unikke - konflikter overflade som 409 'slugTaken'."
        },
        {
          "title": "Offentlige API'er og feeds",
          "content": "Hver dommer udsætter offentlige Api 'er (turneringer, statistik) plus iCal og RSS-feeds, klar til at integrere på klub sites eller abonnere i kalendere.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Farezone (nulstil og slet)",
      "icon": "💣",
      "items": [
        {
          "title": "Hvem kan gøre hvad",
          "content": "Nulstil og slet sidde nederst på siden / redigere og er kun synlige for OWNER - samarbejdspartnere med FULL kan ikke udløse dem. Begge handlinger kræver indtastning af sneglen præcist; serveren genkontrollerer sneglen før mutation.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Nulstil: fjern spillet",
          "content": "Nulstil skriver en auto- backup først, derefter transaktionsmæssigt falder alle runder (cascading pailings, board pailings, udelukkelser, resultat indlæg), forbudte par, registreringer, checkins, og magic- link tokens. Spillere, hold, medlemmer og alle config borde er holdt. Status falder tilbage til SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Slet: fjern alt",
          "content": "Slet fjerner turneringen helt. Før du kan bekræfte, skal du downloade en JSON backup - TournamentBackup hænger ud af turneringen og ville ellers kaskade med det. Dialogen viser et konkret slagresumé ('7 runder, 224 spil, 64 spillere vil blive slettet').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Advarsel når automatisk sikkerhedskopi er slået fra",
          "content": "Hvis auto- backup er deaktiveret, kalder dialogen Nulstil det eksplicit ud - du kan stadig fortsætte, men valget er bevidst."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Turneringer med flere faser: opbygning af forløbet",
      "icon": "🔗",
      "items": [
        {
          "title": "Hvad er en fase?",
          "content": "En turnering kan bestå af flere på hinanden følgende faser - for eksempel en schweizisk kvalifikationskamp efterfulgt af en knockout-finale. Det forbliver én turnering med én offentlig adresse; runder, parringer og stillinger hænger fra deres egen scene. Klassiske turneringer er upåvirkede: internt har de præcis én fase. Op til otte trin er mulige.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Opsætning af forløbet i guiden",
          "content": "Guidens typetrin tilbyder et 'Multi-stage'-kort. Scenebyggeren dukker derefter op: et kort pr. fase med navn, system, antal runder og en sammenklappelig konfigurationsblok, der kan omarrangeres ved at trække og slippe. Hvert kort undtagen det sidste har en overgangsstrimmel; den sidste er mærket som den endelige placering.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Skabeloner",
          "content": "Tre skabeloner fylder bygherren med ét klik: 'Kvalifikation + finale' (schweizer som kvalifikation, derefter en knockout), 'Grupper + knockout' (round-robin-grupper, gruppelederne går videre til en knockout) og 'Placeringsturnering' (schweizer, derefter en parentes, der spiller ud hver plads). Alt forbliver redigerbart bagefter.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Forslagsassistent",
          "content": "Indtast det forventede antal spillere eller hold - eventuelt de tilgængelige runder som et budget - og assistenten foreslår matchende opdelinger, f.eks. 'x schweiziske runder, derefter en knockout med top n'. 'Anvend' gør forslaget til faser; 'Afvis' kasserer den."
        },
        {
          "title": "Systemer pr. fase",
          "content": "Tilgængeligt pr. fase: schweizisk system, alle-mod-alle (valgfrit delt i 2 til 26 grupper, valgfrit dobbeltrundet), knockout, placeringsskema samt holdvarianterne schweizisk for hold, alle-mod-alle for hold og knockout for hold. Regler: hold- og individuelle faser må ikke følge direkte efter hinanden, et placeringsskema kan ikke være første fase og er indtil videre kun for individuelle turneringer. WAM tilbydes ikke her: En WAM-turnering får sin knockoutfase ved at blive konverteret til knockout, når grupperunderne er spillet (se WAM-turneringer).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Overgangsregel pr. fase",
          "content": "Hver fase undtagen den sidste skal have en overgangsregel: hvor mange går videre ('top K', mindst 2, eller 'top K pr. gruppe', mindst 1 pr. gruppe) og hvordan de seedes i næste fase — 'bevar placering', 'kryds grupper (slange)', 'fast seedningskort' eller 'manuelt ved afslutning'. En gruppeopdelt fase skal bruge 'top K pr. gruppe'. En knockoutfase tager et vilkårligt antal kvalificerede: de højest seedede får bye op til næste potens af to. Kun et placeringsskema sat til 'afvis og meld' kræver en potens af to — undtagen med pointlighedsreglen 'alle med lige score går videre'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Forløbet er låst, når runde 1 findes",
          "content": "Stadier kan oprettes, omarrangeres og slettes, mens turneringen er i opsætning og ingen runde er blevet genereret; derefter er rørledningen låst. Et trins parringssystem er under alle omstændigheder uforanderligt, og det sidste resterende trin kan ikke slettes. Bygherren validerer løbende og markerer problemer på kortet, der forårsager dem.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Turneringer med flere faser: overgange og slutstilling",
      "icon": "🏁",
      "items": [
        {
          "title": "Fasestepper",
          "content": "Pairingssiden viser en stepper med hver fase, dens status (afventer, aktiv, gennemført), antallet af runder spillet og et slutspilsbadge, hvor det er relevant. Runder genereres kun i den aktive fase; generationskontrollerne er skjult på de andre trins faner."
        },
        {
          "title": "Bekræftelse af de kvalificerede",
          "content": "Når en fase er blevet spillet ud, vises 'Luk fasen → gennemgå avancement'. Dialogen viser tabellen med klippelinjen, kvalifikationerne og de eliminerede deltagere, tiebreaket, der afgjorde, plus næste fases seedning eller første runde. Først efter 'Bekræft avancement' kan næste runde genereres. Hvis stillingen ændres i mellemtiden, genindlæses forhåndsvisningen og skal bekræftes igen.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Pointlighed ved grænsen",
          "content": "Tre konfigurerbare politikker: 'tiebreak afgør' (standard - hvis alle tiebreak også er lige, vælger du selv kvalifikationerne), 'playoff' (en playoff-fase er indsat) og 'alle uafgjorte deltagere går videre' (turneringstræet er polstret med byes op til næste potens af to). Tilbagetrukket deltagere går aldrig videre; de næste aktive deltagere rykker op, og dialogen siger det.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Omkampsfaser",
          "content": "Et slutspil mellem præcis to deltagere genereres som en knockout-fase og falder derfor ind i den konfigurerede knockout-tiebreak-kæde, hvis den bliver trukket; tre eller flere deltagere spiller en enkelt round-robin. Kvalifikationer, der allerede er afgjort, skrives ind i næste fase med det samme, og slutspillets vindere tilføjes senere. Hvis flere grupper er bundet ved deres egen grænse på én gang, er kun manuel valg mulig; holdslutspil fungerer med præcis to hold.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Manuelt valg, genåbning, revisionsspor",
          "content": "Du kan også indstille kvalifikationerne manuelt i dialogen; et valg, der afviger fra den beregnede rækkefølge, bekræftes endnu en gang og registreres med dit navn. 'Reopen stage' fortryder en lukning — de bekræftede kvalifikationer kasseres, og den næste fase mister sin liste. Det virker kun, mens næste fase (eller et indsat slutspil) ikke har nogen runder endnu. Begge handlinger vises i aktivitetsloggen som 'fase lukket' / 'fase genåbnet'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Placeringsrunde",
          "content": "En placeringsbracket udspiller hver plads i stedet for kun vinderen: tabere fortsætter med at spille om de lavere pladser, runderne er mærket 'placeringsrunde n', og de individuelle kampe læses som 'kamp om plads 5'. Det har brug for et to-power-felt — i builderen vælger du mellem 'blok med byes' og 'afvis og rapporter'. Byes gå til de topseedede."
        },
        {
          "title": "Fasevisninger, slutstilling og eksport",
          "content": "Den offentlige turneringsside, parringerne og krydstabellen får alle en fasefane-stribe; et knockout-trin viser turneringstræet i stedet for en krydstabel. Efter at den sidste fase er fuldført, fusionerer fanen 'Endelig rangering' hver fase: den, der fik yderligere rækker foran alle elimineret tidligere. Excel-eksporten skriver et ark pr. fase plus et samlet ark (med et delvist stillingsbanner, mens turneringen stadig kører). TRF16 kan kun bære én fase pr. fil, så turneringsoversigten viser én TRF-knap pr. eksporterbar fase (kun schweiziske og round-robin-faser - ingen knockout-, placerings- eller playoff-faser). DWZ-eksporten dækker derimod hele turneringen på tværs af alle faser.",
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
      "title": "Knockoutvarianter: dobbelt eliminering og tiebreaks",
      "icon": "🌳",
      "items": [
        {
          "title": "Enkelt og dobbelt eliminering",
          "content": "Under 'Knockout-indstillinger' vælger du parentes-formatet: enkelt eller dobbelt eliminering. I dobbelt eliminering falder en taber fra vindergruppen ind i tabergruppen og er først ude efter et andet nederlag; tabere af en vinderrunde møder vinderne af den matchende taberrunde, så der er ingen umiddelbar omkamp. Dobbelt eliminering er endnu ikke tilgængelig for hold knockouts - indstillingen kan gemmes, men generering af runde 1 afvises derefter.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Storfinaletilstand",
          "content": "Kun dobbelt eliminering: med 'enkelt finale (ingen nulstilling)' vinder vinderen af den store finale turneringen, selv når han kommer fra taberne. Med 'Bracket reset (fair double final)' er et enkelt nulstillet spil planlagt, hvis taber-bracket-spilleren vinder den første store finale - så har begge præcis ét nederlag. En trukket storfinale skal altid afgøres manuelt.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Tiebreak-politik for uafgjorte matcher",
          "content": "Fire tilstande: 'manuel' (dommeren vælger vinderen), 'kun armageddon', 'blitz playoff → armageddon' og 'FIDE-kæden: hurtig → blitz → armageddon'. Hurtige og blitz-faser er to spil hver, Armageddon er et. Armageddon er asymmetrisk: Hvid skal vinde, uafgjort tæller som en sort sejr - hvorfor kæden altid slutter der. Tidskontroller for hurtig, blitz og armageddon (hvid/sort) er konfigureret ved siden af.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Sådan afvikles en omkampsrunde",
          "content": "Når du genererer den næste runde, opretter systemet en separat tiebreak-runde kun for de uafgjorte kampe - kun indeholdende de berørte parringer og mærket med dens fase (hurtigt slutspil, blitz-slutspil, armageddon). Spil den runde, og generer derefter den næste runde igen. For hold afspiller hurtig og blitz alle brætter, mens Armageddon kun er bræt 1, med uafgjort odds til udeholdet."
        },
        {
          "title": "Manuel afgørelse af uafgjorte matcher",
          "content": "I \"manuel\" tilstand - eller når kæden er opbrugt - rapporterer systemet, at mindst én kamp endte uafgjort. Dialogen 'Løs udtrukne knockout-kampe' lader dig vælge en vinder pr. kamp og generere den næste runde derfra. Beslutningen revideres og kan overskrives ved at vælge igen."
        },
        {
          "title": "Hvad låses efter runde 1",
          "content": "Så snart runde 1 er parret, låses bracket-format, spil pr. kamp og seedningsmetode (HTTP 409); tiebreak-politikken og dens tidskontroller forbliver redigerbare. Den manuelle træk-og-slip-editor er kun tilgængelig for individuelle knockouts med seedmetoden 'manuel' og før første runde. Inde i en flertrins pipeline seedser en knockout-fase sine kvalifikationer fra overgangen, så turneringens seedningsmetode gælder ikke der.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Visninger og rundebetegnelser",
          "content": "På parringssiden kan du skifte mellem parentestræ og rundliste; i dobbelt eliminering gengives vindergruppen, tabergruppen og den store finale separat. Den offentlige parentes findes på /public/tournaments/<slug>/bracket. Rundeetiketter udledes: finale, semifinale, kvartfinale, ellers 'runde af 32/16/...', plus 'tabere R n', 'grand final', 'grand final (nulstil)' og 'kamp om 3. plads'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: liste, forhåndsvisning og rapportfil",
      "icon": "🧾",
      "items": [
        {
          "title": "Hvor DWZ-listen kommer fra",
          "content": "DWZ-listen uploades ikke, men synkroniseres automatisk gennem REST-grænsefladen på det tyske forbunds vurderingsportal. På /rating-lister vises DWZ-listen med dens gyldighedsperiode, spillerantal og importdato; upload- og re-sync-knapperne der gælder kun for FIDE-listerne.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Daglig synkronisering",
          "content": "DWZ-synkroniseringen kører dagligt kl. 03:00 og ved serverstart, hvis den eksisterende liste er ældre end syv dage. Hvis vurderingsportalens data ikke har ændret sig siden den seneste import, springes importen over - en liste, der ser 'ikke opdateret' ud, er normalt korrekt snarere end brudt. En tvungen genimport er kun tilgængelig via administratorjob-udløseren. Hver kørsel producerer en jobindtastning; DWZ- og FIDE-importer låser hinanden ude, så serveren aldrig udfører to store importer på én gang.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "DWZ forhåndsvisning i en turnering",
          "content": "Kolonnen 'DWZ preview' estimerer den nye DWZ efter hver runde efter de tyske ratingregler (udviklingskoefficient med ungdomsacceleration under 20 og bremsning under DWZ 1300 på en negativ score). Fortabelser og byes ignoreres. Uvurderede spillere får kun en første DWZ efter mindst fem kampe mod vurderede modstandere. Grundlaget er ratingen fastfrosset ved turneringsstart. Forhåndsvisningen er udtrykkeligt uofficiel - forbundets egen evaluering er autoritativ.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ-indekset har betydning",
          "content": "En DWZ vises som 'rating - index' (f.eks. 1900 - 65). Indekset begrænser, hvor langt en vurdering kan bevæge sig og kommer automatisk fra DWZ-listen. For en håndindtastet spiller uden et indeks bruger forhåndsvisningen hætten for etablerede spillere i stedet for den meget stramme begynderhætte. En DWZ på 0 betyder \"ingen national rating\" - forbundsmedlemmer uden en DWZ vises på denne måde på listen."
        },
        {
          "title": "Fremstilling af DWZ-rapportfilen",
          "content": "'Eksporter DWZ' på turneringsoversigten producerer XML-filen til ratingportalen (skema DSB_DWZ_TournamentReport 2.5), for hver turneringstype. Kun gennemførte runder er inkluderet; knockout tiebreak-runder (hurtig, blitz, armageddon) er udelukket, mens slutspillet er inkluderet. Holdbegivenheder rapporteres tavle for tavle som individuelle spil. Turnerings-id'et forbliver stabilt på tværs af gentagne eksporter, så rettelser kan matches.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Hvad eksporten kræver",
          "content": "Hvis obligatoriske data mangler, afbrydes eksporten med en konkret liste over defekter i stedet for at producere en ubrugelig fil: spillested, tidskontrol, startdato, et gyldigt antal runder, mindst to deltagere, mindst et ratet parti, plus et fødselsår og en unik startrangering for hver spiller. Meddelelsen navngiver de pågældende spillere — udfyld dataene og eksporter igen.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Offentlig søgning efter forbundsspillere",
          "content": "Søgning på DWZ-listen fungerer også uden at logge ind (selvregistrering, spillersøgning): mindst to tegn, begrænset til 30 anmodninger pr. IP pr. minut. En forbundsspiller har én rekord pr. klub - den aktive er autoritativ og bestemmer den viste klub."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Guide og eksperttilstand",
      "icon": "🧭",
      "items": [
        {
          "title": "Trinvis guide",
          "content": "Nye turneringer oprettes på /tournaments/new i fem trin: type, grundlæggende, format & runder, score & rating, gennemgå & oprette. Ved at vælge 'Multi-stage'-kortet på typetrinnet tilføjes stage-pipeline-trinnet. Gennemgangstrinnet viser præcis, hvad der vil blive gemt.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Forslag til antal runder",
          "content": "Indtast det forventede antal spillere, og guiden foreslår en rundetælling (f.eks. 5 runder op til 8 spillere, 7 op til 32, 9 op til 64). Figuren er vejledende og opbevares ikke. For round-robin og knockout-turneringer afledes rundeantallet alligevel fra spillerlisten."
        },
        {
          "title": "Eksperttilstand",
          "content": "'Skift til eksperttilstand' åbner /tournaments/new/expert med samme form som turneringsindstillingerne — hver fane på én skærm uden trin-for-trin vejledning. Den gemmer gennem samme vej, så resultatet er identisk.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Livetransmission af partier",
      "icon": "🎥",
      "items": [
        {
          "title": "Tre kildetyper",
          "content": "Fanen 'Broadcast' er, hvor du opsætter en livekilde: 'PGN URL' (en løbende opdateret PGN-fil som udgivet af DGT LiveChess, LiveChess Cloud eller Lichess-udsendelser), 'PGN-upload' (en fil på op til 2 MB; genupload erstatter de tidligere spil) eller 'DGT LiveChess' (en direkte forbindelse til LiveChess-netværket, med en knap til 'Test-forbindelseChess'-serveren). Polling-intervallet kan konfigureres.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relæ til cloud-installationer",
          "content": "Hvis OpenPairing kører i skyen, kan den ikke nå mødestedsnetværket. Kør i så fald det medfølgende relay-script (scripts/broadcast-relay.ts) på turneringens bærbare computer med LiveChess-adressen, indlæsnings-URL'en og tokenet vist, da kilden blev oprettet; det presser spillene udad.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Tilknytning af partier til parringer",
          "content": "Spil matches til parringer i denne rækkefølge: en manuel mapping, derefter brætnummeret fra PGN (med en konfigurerbar brætnummerforskydning) og til sidst navnematchning. Hvis det forbliver tvetydigt, markeres spillet som umatchede og aldrig gættet - du tildeler det selv i dialogen.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Resultater fra transmissionen",
          "content": "Eventuelt kan udsendelsen foreslå resultater. Forslagene lander i samme kø som spillerindsendelser og anvendes aldrig automatisk - godkendelsen forbliver hos dig.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Offentlig partiside",
          "content": "Tilskuere ser brætterne på /public/tournaments/<slug>/games: diagram, ure, resultat og en spilfremviser til at træde gennem træk; live spil sorteres først, og siden opdaterer sig selv. PGN for en runde eller for hele turneringen kan downloades. Chess960-spil er parset korrekt.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Billeder, fotos og turneringstekst",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner og fotogalleri",
          "content": "Fanen 'Media' er, hvor du uploader et banner til toppen af den offentlige turneringsside og op til 20 galleribilleder (5 MB hver, JPEG/PNG/WebP; de ændres størrelse på serversiden og gemmes som WebP). Omarranger dem ved at trække; billedtekster er valgfrie.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Godkendelse af spillerbilleder",
          "content": "Spillere kan bidrage med deres egne billeder gennem portalen. De vises først efter din godkendelse under 'afventer godkendelse'; kun godkendte galleribilleder er nogensinde offentlige. Billedtekster fjernes for HTML-serversiden.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Turneringsbeskrivelse",
          "content": "Fanen 'Beskrivelse' indeholder en rig tekst-editor (overskrifter, lister, citater, links, tabeller) til frit-formede turneringstekster vist på den offentlige side. Teksten kan vedligeholdes på både tysk og engelsk."
        },
        {
          "title": "Import af en eksisterende indbydelse",
          "content": "I stedet for at skrive igen, upload en eksisterende meddelelse som.docx,.odt,.pdf eller.rtf (maks. 10 MB). Teksten konverteres og forbliver redigerbar i editoren; billeder overføres ikke. Tjek det før du gemmer - importen erstatter den aktuelle tekst.",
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
      "title": "Aktivitetslog og indsigelser mod resultater",
      "icon": "📜",
      "items": [
        {
          "title": "Turneringens historik",
          "content": "Fanen 'Aktivitet' registrerer hver ændring af turneringen - fra generering af parring over resultatkorrektioner til lukning af en fase. Filtrer efter sværhedsgrad (info, meddelelse, kritisk), aktør (dommer, system, spiller i portalen), enhed og tidsinterval; hver post udvides til en før/efter sammenligning. Ejeren kan eksportere loggen som CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Offentlig historik",
          "content": "Et undersæt af arrangementerne vises også på /public/tournaments/<slug>/activity. Personlige felter (e-mail, telefon, fødselsdato, adresse, medlemskab og FIDE-numre) fjernes, og interne arrangementer forbliver helt private.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Indsigelser mod resultater",
          "content": "Når en spiller udfordrer et bekræftet resultat, opstår der en tvist. /tournaments/<id>/disputes lister hver sag med runde, spillere, påstået resultat, årsag og status (afventer, løst, afvist). Siden er i øjeblikket ikke linket fra fanebladet og åbnes via dens adresse. Løsning af en tvist kan medføre et korrigeret resultat - det skrives tilbage i parringen, brætresultatet og runderesultatet og revideres.",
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
      "title": "Sikkerhedskopier, gendannelse og import",
      "icon": "💾",
      "items": [
        {
          "title": "Automatiske gendannelsespunkter",
          "content": "Før risikable operationer tager systemet en sikkerhedskopi af sig selv. Udløseren er angivet ved siden af: generering af parring, gendannelse af parring, redigeret parring, tilsidesat resultat, rund sletning, import af bulk afspiller, typekonvertering før gendannelse - plus 'manual' for point, du selv opretter.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Gendannelse og download",
          "content": "På fanen 'Sikkerhedskopier' kan hvert punkt downloades, slettes eller gendannes. Gendannelse erstatter alle aktuelle turneringsdata med sikkerhedskopiens data — dialogen angiver, at dette ikke kan fortrydes, og et 'før gendannelse'-punkt tages automatisk først."
        },
        {
          "title": "Oprettelse af en turnering fra en sikkerhedskopifil",
          "content": "Turneringslisten tilbyder 'Importér backup': en JSON-sikkerhedskopifil bliver en ny turnering — nyttig til at overtage en turnering fra en anden installation eller gøre en arkiveret arrangement læsbar igen.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Import fra en TRF-URL",
          "content": "'Importer fra URL' henter en FIDE TRF-fil direkte fra en offentlig adresse (f.eks. en Lichess Swiss TRF-eksport eller et link produceret af SwissChess, JaVaFo eller bbpPairings) og opretter en ny turnering med spillere, runder og resultater. Kun TRF-filer accepteres; interne adresser er blokeret, og størrelse og varighed er begrænset.",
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
          "title": "Aktivering og valg af tilstand",
          "content": "'Chess960 (Fischer Random)'-kontakten får hvert spil til at starte fra en trukket position; parring, farver og vurdering er uændrede. Positionstilstanden bestemmer, hvor ofte en ny position trækkes: én position for hele turneringen, én per runde (det sædvanlige valg) eller én per spil/bræt.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Stillingsnumre",
          "content": "Positioner identificeres ved deres Scharnagl-nummer 0 til 959; nummer 518 er den klassiske startposition. For tilstanden 'én position for hele turneringen' kan du fastgøre et fast nummer; ved at lade feltet stå tomt trækkes der tilfældigt, når runde 1 genereres."
        },
        {
          "title": "Ændring og ny lodtrækning",
          "content": "'Skift position' giver dig mulighed for at indstille et andet tal for en runde eller et enkelt spil, indtaste et gyldigt Chess960 FEN, tegne om eller tegne igen hvert parti i en runde; FEN kan kopieres til tavler og displays. Selve Chess960-kontakten låser, når runde 1 er parret - positioner pr. runde forbliver udskiftelige.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Flere værktøjer til turneringsdagen",
      "icon": "🧰",
      "items": [
        {
          "title": "Læseadgang til andre dommeres turneringer",
          "content": "Som dommer kan du læse hver turnering på platformen - oversigt, spillere, hold, parringer, stillinger, rapporter og indstillingerne som en visningsoverflade plus TRF, DWZ og Excel dataeksport. Områder med personlige eller følsomme data forbliver skjult: aktivitetslog, samarbejdsliste, sikkerhedskopier, registreringer, check-ins, medier og tvister. Du kan ikke ændre noget - det kræver ejerskab eller et samarbejde.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Check-in-oversigt og QR",
          "content": "Når check-in er aktiveret, tæller dashboardet indtjekkede, ventende og samlede spillere og viser metoden pr. 'Scan QR-kode' tjekker spillere ind gennem kameraet (koderne er signeret og verificeret på serversiden). 'Mark fraværende som inaktiv' markerer alle spillere, der ikke har tjekket ind, som inaktive på én gang, så de ikke er parret.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Tjekliste før parring",
          "content": "På parringssiden åbner 'Tjekliste' en oversigt pr. spiller med score, farvehistorik på tværs af alle runder, tidligere modstandere inklusive deres scoringer og flydestatus (svævet op eller ned). Dette er den klassiske kontrol, før en parring offentliggøres.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatisk udfyldning af tidsplanen",
          "content": "På fanen 'Schedule' udleder 'Autofill' hver rundedato fra startdato, starttidspunkt og interval (dagligt, hver anden dag, ugentligt eller et gratis antal timer). Individuelle datoer kan overskrives efterfølgende; 'Slet' nulstiller alt."
        },
        {
          "title": "Flytning af spillere til en søsterturnering",
          "content": "Hvis nogen er registreret i den forkerte sektion, overfører 'Move' vedkommende til en anden turnering i samme arrangement. Det virker kun, mens ingen af ​​turneringerne har startet en runde; startrang, brættildeling og den fastfrosne startvurdering genberegnes på destinationen, og flytningen revideres.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Kontroller før runde 1 og hjælpefunktioner",
      "icon": "⚠️",
      "items": [
        {
          "title": "Sorteringsadvarsel før runde 1",
          "content": "Før første runde parres, kontrollerer systemet, om deltagerne sorteres efter rating (og for hold er bestyrelsens ordre korrekt). Hvis ikke, en advarsel lister de berørte spillere eller boards - og en hørbar toast også brande, så cue er ikke tabt, hvis dialogen er savnet. Du kan parre alligevel eller ordne den slags først.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Indbygget hjælp i indstillingerne",
          "content": "Konfigurationsskærme til tiebreaks, kategorier og præmier har korte inline forklaringer af hvert udtryk. Rarely- brugte muligheder behøver ikke længere at vende tilbage til manualen.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Tiebreaks med to decimaler",
          "content": "Standarder tiebreak værdier er givet konsekvent med to decimaler (fx 12.50 i stedet for 12,5). Dette undgår forvirring med punkter og matcher DSB- stil rapport output."
        },
        {
          "title": "Tilmelding kun med invitation",
          "content": "I turneringsopsætning kan du markere arrangementet som kun interesseret. Systemet genererer en hemmelig registrering token; registreringssiden er kun tilgængelig via token URL. Turneringen forbliver offentligt synlig, men deltagelse kontrolleres.",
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
      "title": "Adminpaneloversigt",
      "icon": "🛡️",
      "items": [
        {
          "title": "Adgang via /admin",
          "content": "Brugere med ADMIN eller SUPER _ ADMIN rolle få en dedikeret sektion under / admin med tre faner: Jobs, System, og Brugere. ARBITER, PLAYER, og VIEWER roller kan ikke komme ind og er omdirigeret til / turneringer (eller / mig for PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Roller og rettigheder",
          "content": "Fem roller, laveste til højeste adgang: VIRWER (forbeholdt en fremtidig arbiter-ydet read- only rolle; kan ikke tildeles i denne udgivelse). PLAYER (egen spiller data + læse adgang; kan holde flere forbundne spiller rækker på vegne af børn eller praktikanter). ARBITER (egne turneringer + accepterede samarbejder). ADMIN (alle turneringer / arrangementer / rating- lister, brugerstyring for ikke-admin- tier roller). SUPER _ ADMIN (alt ovenfor, plus fremme andre ind i admin niveau, adgang til / api / admin / system, og destruktive job som backup- udrensning). Kun en eksisterende SUPER _ ADMIN kan give ADMIN eller SUPER _ ADMIN.",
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
      "title": "Optræden som anden bruger",
      "icon": "🎭",
      "items": [
        {
          "title": "Log ind som en anden bruger",
          "content": "Fra fanen Brugere, kan en ADMIN udgive sig for en anden bruger - nyttigt til støtte og gengivelse rapporterede problemer. Den oprindelige admin forbliver knyttet i baggrunden.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner og sikkerhed",
          "content": "Mens imitation er aktiv, hver side viser et banner med den imiterede brugers navn og den oprindelige admin navn. Banneret sidder i normal dokumentstrøm (ikke klæbrig), så det ikke overlapper med navbar."
        },
        {
          "title": "Afslutning af optræden som anden bruger",
          "content": "POST / api / auth / end- imitation afslutter sessionen og genopretter den oprindelige konto. Anonyme opkaldere får 401, autentificerede opkaldere uden en aktiv imitation får 400 - rene statuskoder til overvågning.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Brugeradministration",
      "icon": "👤",
      "items": [
        {
          "title": "Vis og opret brugere",
          "content": "Fanebladet Brugere lister hver konto med e-mail, rolle og oprettelsesdato. \"Opret nye\" bestemmelser en bruger med en midlertidig adgangskode - denne adgangskode vises én gang."
        },
        {
          "title": "Ændr rolle",
          "content": "Et klik ændrer en brugers rolle. Bootstrap systemet admin er beskyttet mod utilsigtet degradering - det kan ikke nedgraderes til ARBITER eller PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Nulstil adgangskode",
          "content": "'Nulstil adgangskode' genererer en ny midlertidig adgangskode for brugeren. Brugeren bliver bedt om at ændre det ved næste login."
        },
        {
          "title": "Slet bruger",
          "content": "Sletning af en bruger kaskader gennem deres turneringer pr skema; det skal gøres bevidst."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Jobs og manuelle udløsere",
      "icon": "⚙️",
      "items": [
        {
          "title": "Kør job",
          "content": "Fra fanebladet Job kan du manuelt udløse tre baggrundsjob: DWZ sync (re- import rating list), DB backup (PostgreSQL dump), og backup udrensning (slette gamle sikkerhedskopier per retention policy). Hver start optager en JobRun række.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Live-output (SSE)",
          "content": "Mens et job kører sin output streams til browseren via Server- Sendt Events. Du kan se fremskridt, fejl, og endelig status uden genindlæsning."
        },
        {
          "title": "Jobhistorik",
          "content": "JobRuns fortsætter med start / end tidsstempler, varighed, exit status, og en output snuppet. Brug historien til at verificere, fx i går aftes backup cron faktisk lykkedes."
        },
        {
          "title": "Tvungen ny DWZ-synkronisering",
          "content": "Den manuelle DWZ udløser ignorerer caching heuristics og re- importere DSB listen helt. Nyttig når gamle data daler efter en liste ændring.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Systemstatus",
      "icon": "📈",
      "items": [
        {
          "title": "Database og migreringer",
          "content": "Fanebladet System sonder DB-forbindelsen og viser den senest anvendte PRISMA migration. Hjælper med at bekræfte, at alle løbende kapsler / containere er på samme skema."
        },
        {
          "title": "Cron-status",
          "content": "For hver build- in cron (DWZ sync, backup, backup udrensning, daglige resumé) tidsstempel for den sidste vellykkede kørsel vises. En manglende indgang betyder, at jobbet ikke kørte eller er deaktiveret."
        },
        {
          "title": "Miljøvariabler",
          "content": "Kritiske env variabler (DATABASE _ URL, NEXTAUTH _ URL, SMTP _ *, ADMIN _ NOTIfication _ EMAIL, etc.) er opført med deres tilstedeværelse status - værdier er IKKE vist, kun 'set' / 'mangler'. Lader dig se konfigurationshuller uden at lække hemmeligheder.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Kørselsinfo",
          "content": "Knudeversion, servertid og beholderens Node hop cap (1536 MB) vises. Låget er tilsigtet: det overflader ud-af-hukommelse situationer, før kernen OOM-dræber afslutter processen."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Fejlmeddelelser",
      "icon": "📧",
      "items": [
        {
          "title": "Modtager",
          "content": "Hvem der end er konfigureret i ADMIN _ ANMELDELSE _ EMAIL modtager kritiske hændelser e-mails. Hvis de ikke er indstillet, droppes advarslerne - sæt dem."
        },
        {
          "title": "Hvad udløser en advarsel",
          "content": "Indgiver brand på: HTTP 5xx svar, overvåget 4xx koder (403 / 409 / 413), mislykket import (ratinglister, TRF), mislykkede sikkerhedskopier, ufangede undtagelser, og OMOM aborts.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplikering",
          "content": "Identiske fejl kobles over et glidende vindue (fingeraftryk + kategori), så en 5xx storm ikke genererer hundredvis af e-mails. Vinduets længde kan indstilles via ADMIN _ ANMELDELSE _ DEDUP _ MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "En separat Docker container ser app-containerens logfiler til OOM / abort mønstre og e-mails admin selv om app-processen ikke længere er funktionel. Du holder dig informeret om hårdt styrt.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Daglig oversigt",
          "content": "Muligvis sender en cron en daglig fordøje af hver alarm fra de sidste 24 timer - herunder dem, der undertrykkes af dobbeltarbejde. Nyttigt for at se ting, der fløj under radaren.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Oversigter, ranglister og revisionslog",
      "icon": "🗂️",
      "items": [
        {
          "title": "Yderligere admin-faner",
          "content": "Udover job, system og brugere er der fanen 'Klubber' og - kun for SUPER_ADMIN - 'Revisionslog'. Revisionsloggen viser brugerhændelser (oprettet, opdateret, ændret rolle, slettet, efterlignet, nulstilling af adgangskode) og ændringer af systemindstillinger med tidsstempel, skuespiller og berørt konto, 50 poster pr. side.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Genopbygning af kluboversigt og ranglister",
          "content": "Den offentlige kluboversigt og spillerrangeringerne er afledt af ratinglisterne og genopbygges efter hver succesfuld DWZ- eller FIDE-import (jobtyperne 'ombygning af klubmappe' og 'genopbygning af rangliste'). En mislykket genopbygning efterlader selve importen gyldig; genopbygningen kan også udløses manuelt, og det, der mangler, bliver indhentet ved serverstart.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Klubkoordinater",
          "content": "Fanen 'Klubber' er det sted, hvor koordinaterne for klubkortet vedligeholdes; en bundtet stedmappe udfylder manglende placeringer automatisk. Klubber, der ikke længere vises på nogen liste, nulstilles i stedet for at blive slettet, så koordinater, der er indtastet én gang, bevares.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Import af ratinglister (idempotent)",
      "icon": "🔁",
      "items": [
        {
          "title": "Genoptag ved delvis svigt",
          "content": "Hvis en rating- list import dør halvvejs igennem (f.eks. netværk hikke), det næste løb genoptager fra hvor det slap, snarere end at starte forfra. Implementeret via partielle unikke indekser (pkz for DWZ, fideId for FIDE) og skipDuplicater."
        },
        {
          "title": "Atomisk udskiftning",
          "content": "Genupload af en liste sletter ikke først det gamle bord - søgning forbliver tilgængelig i hele importen. Kun i slutningen skifter systemet atomisk til den nye liste, så der er ingen empty- søgningsvindue.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Delvise data skjult",
          "content": "En import, der endnu ikke er afsluttet, er ikke blevet afsløret i den offentlige søgning. Spillerne ser aldrig en 'halvbelastet' liste midt-import."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "AI-assistenter (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Hvad MCP-serveren tilbyder",
          "content": "OpenPairing kører en Model Context Protocol-server på /api/mcp (Streamable HTTP), så AI-assistenter som Claude kan slå skakdata op direkte. De offentlige værktøjer kræver ingen konto: offentliggjorte turneringer med stillinger, parringer, krydstabeller, knockout-skemaer, tidsplaner og partier i PGN, søgning efter DWZ/FIDE-spillere og ratinghistorik, klubber, ranglister og det gamle DWZ-arkiv.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Konfigurationsfil til HTTP-klienter",
          "content": "Klienter, der understøtter eksterne MCP-servere i en mcpServers-konfiguration i JSON (for eksempel Cursor), behøver kun denne post, og der kræves ingen konto. I Claude Desktop eller på claude.ai tilføjer du i stedet adressen ovenfor som en brugerdefineret connector (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (kommandolinje)",
          "content": "Kør denne kommando i dit projekt for at registrere serveren i Claude Code; tilføj --scope user for at gøre den tilgængelig i alle projekter. Inde i Claude Code viser /mcp, om forbindelsen virker.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klienter med kun stdio",
          "content": "Klienter, der kun kan starte lokale programmer (stdio), såsom claude_desktop_config.json i Claude Desktop, forbinder via broen mcp-remote. Den kræver Node.js; npx henter den ved første start.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Dommere og administratorer: personligt API-token",
          "content": "Med et personligt API-token, sendt som Authorization-header, får dommere og administratorer hele kataloget: turneringsopsætning, spillere, runder, resultater, eksport og administration. Tokenet kan det, din rolle tillader, enten kun læsning eller læsning og skrivning; uigenkaldelige handlinger som sletning eller nulstilling kræver desuden det separate flag 'Allow destructive actions' (tillad destruktive handlinger). Tilføj ?profile=lean (90 værktøjer), core (154, standard) eller full (187) til URL'en for at vælge værktøjssættet.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Opret et API-token", "url": API_TOKENS_URL }
        },
        {
          "title": "Token i Claude Code og stdio-klienter",
          "content": "I Claude Code sender du tokenet med --header som vist. For mcp-remote tilføjer du \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" til args og sætter OPENPAIRING_AUTH til \"Bearer opk_…\" under env, så tokenet ikke vises i proceslister.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Projektstruktur og konventioner",
      "icon": "📁",
      "items": [
        {
          "title": "Mapper",
          "content": "src / app / (Next.js App Router), src / lib / (business logik), src / components / (UI), prisma / (schema, migrations, seed), e2e / (Playwright tests + inventar), bin / (eksterne parring binære filer). Sti alias \"@ /\" peger på \"src /\"."
        },
        {
          "title": "Læs CLAUDE.md og AGENTS.md",
          "content": "Begge filer på repo root cover projekt regler. De flag, at Next.js 16 har bryde ændringer - høre node _ moduler / næste / dist / docs / før du skriver nye rammekoder."
        },
        {
          "title": "Teknologistak",
          "content": "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Valgt, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shapcn / ui (Base UI), Vitest, bbbpPairs v6 (ekstern)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM scripts",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (udviklingsserver på localhost:3000), npm run build (produktionsbuild), npm run lint (ESLint), npm test (Vitest én gang), npm run test:watch (Vitest i overvågningstilstand)."
        },
        {
          "title": "Hent eksterne binærfiler",
          "content": "npm run install-bbp henter bbpPairings-programmet til ./bin/. npm run install-javafo henter det alternative JaVaFo-program. Uden dem mislykkes parringen efter schweizersystemet."
        },
        {
          "title": "Seed-data",
          "content": "npm run seed kører prisma/seed.ts og opretter omkring 70 demoturneringer af alle syv turneringstyper (alle statusser) samt et arrangement og to ratinglister. Alle har præfikset 'DEMO ' (slugs 'demo-…'); 'TEST '-rækker fra et ældre seed ryddes op. Offlineversionen indlæser de samme data fra sin tomme turneringsliste ('Indlæs demoturneringer') og fjerner præcis de data igen."
        },
        {
          "title": "End-to-end-tests",
          "content": "npm run test:e2e starter Playwright-testsuiten via ./e2e/run.sh. test:e2e:api kører kun API-driveren, test:e2e:ui kun UI-driveren. Begge bruger de samme testdata fra e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Database & Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Opret en migrering",
          "content": "npx prisma migrere dev -- name < name > genererer en ny migration fra den modificerede prisma / schema. prisma og anvende det på dev DB."
        },
        {
          "title": "Dan klienten igen",
          "content": "npx prisma genererer genopfriskninger den genererede Prisma klient. Output path: src / generated / prisma - efter konvention klienten bor der, ikke i node _ moduler."
        },
        {
          "title": "Skemamodeller",
          "content": "Kernemodeller: Bruger, Tournament, Player, Team / TeamMember, Round, Parring, TeamParing / BoardParing. Config: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin / ops: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokal Postgres",
          "content": "docker komponere op -d starter PostgreSQL 16 container plus backup og OOM- watcher sidevogne. Caddy profilen aktiveres kun i \"prod\"."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Tests",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest-opsætning",
          "content": "vitest.config.ts har globals aktiveret (ingen beskrivelse / det / forvente import nødvendig) og kender \"@ /\" alias. Opsætning fil: src / test / setup- intl.ts (i18n inventar)."
        },
        {
          "title": "Kør en enkelt test",
          "content": "npx vitesest run src / lib / category - hele mappen. npx vitesest run src / lib / tiebreak / koya.test.ts - en fil. Test live i _ _ tests _ _ / mapper ved siden af kilden."
        },
        {
          "title": "TRF-fixtures fra virkeligheden",
          "content": "e2e / inventar / holder 11 rigtige SwissChess TRF-filer til røgtøjet. Når du ændrer filformat I / O, altid teste mod rigtige producent filer, ikke bare håndlavede prøver.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e / run.sh kender \"api\" og \"ui\" chauffører. Strategimønsteret lader den samme test sag køre som enten en HTTP anmodning eller via UI - hurtig feedback og realistisk regression i én suite."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Udvidelsespunkter",
      "icon": "🧩",
      "items": [
        {
          "title": "Tilføjelse af en parringsmotor",
          "content": "Opret en ny motor, der implementerer motorgrænsefladen i src / lib / pair / og registrer den i fabrikkens profil.ts. Kommunikation er via TRF (trf- witch.ts og output- parser.ts) - Round-Robin bruger Berger borde i stedet og har brug for ingen ekstern binære."
        },
        {
          "title": "Tilføjelse af en tiebreak",
          "content": "Skriv en ren funktion i src / lib / tiebreak / med underskrift (kontekst: TiebreakContext) = > nummer [] og registrer den i registry.ts. For team varianter spejl det i team- registry.ts / team- calculator.ts. Prøvninger i samspillet _ _ tests _ _ /."
        },
        {
          "title": "Kategorifiltre",
          "content": "src/lib/category/ definerer de fire filtertyper: AGE (ungdom), AGE_MIN (seniorer), RATING og GRADE (interval af klassetrin). Nye filtre følger samme mønster: ren funktion + Zod-skema i src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internationalisering",
      "icon": "🌍",
      "items": [
        {
          "title": "next-intl-opsætning",
          "content": "next- intl med standard locale tysk, madlavning-baseret, ingen URL præfiks. Oversættelser live i beskeder / de.json og beskeder / en.json. Server- side via getTranslations () fra next- intl / server."
        },
        {
          "title": "Hjælpesiden er separat",
          "content": "Denne Hjælp side (src / app / help / content.ts) bevidst har sine egne litterære (indholdDe og indholdEn), ikke i meddelelser /. Det holder in-app hjælp tekster og hjælp overblik afkobles - test src / i18n / _ tests _ _ / Mester- help-keys.test.ts beskytter grænsen."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentering og auth",
      "icon": "🔬",
      "items": [
        {
          "title": "Server Startup Hooks",
          "content": "src / instrumentation.ts implementerer Next.js 'register () (env validering, admin bootstrap, DWZ + backup- purge crons, unhandledRejection / uncaughtExemption handlers) og onRequestError (), som videresender route- handler fejl til admin anmelderen."
        },
        {
          "title": "Auth Helpers",
          "content": "src / lib / auth- helpers.ts giver requireAuth (), requireTournamentAccess () (ejerskab + samarbejdskontrol), og requireAdmin () (ADMIN rolle). API-ruter bør altid bevogtes af en af disse hjælpere i stedet for ad hoc-kontroller."
        },
        {
          "title": "Admin-notifikation",
          "content": "src / lib / notification / notify- admints er det centrale indgangssted for indberetninger. Det kaster aldrig, duplikerer ved fingeraftryk + kategori + vindue, og er kappet via SMTP. Kategorier vedligeholdes i src / lib / notification / categoriests (HTTP _ 5XX, BACKUP _ FAILURE, IMPORT _ FAILURE, UNCAUTH _ EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
