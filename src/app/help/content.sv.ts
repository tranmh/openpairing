import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (sv); structure mirrors content.ts.
export const contentSv: HelpContent = {
  "pageTitle": "Hjälp",
  "pageSubtitle": "Välkommen till OpenPairing – systemet för att administrera schackturneringar. Här hittar du en översikt över alla funktioner.",
  "tocTitle": "Innehåll",
  "playerSectionTitle": "För spelare, föräldrar och tränare",
  "arbiterSectionTitle": "För domare och tävlingsledare",
  "adminSectionTitle": "För administratörer",
  "developerSectionTitle": "För utvecklare",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Offentlig turneringsvy",
      "icon": "🌐",
      "items": [
        {
          "title": "Liveställning och rankning",
          "content": "Varje publicerad turnering har sin egen offentliga sida. Du kan se aktuella ställningar med poäng och särskiljningspoäng när som helst utan att behöva logga in."
        },
        {
          "title": "Lottning",
          "content": "Lottningssidan visar aktuella och tidigare ronder - som spelar vem, bordsnummer och resultat."
        },
        {
          "title": "Korstabell",
          "content": "Korstabellen visar alla individuella resultat mellan spelare vid en blick. Särskilt användbar för alla mot alla-turneringar."
        },
        {
          "title": "Spelarlista",
          "content": "En komplett lista över alla registrerade spelare med sina rating (Elo, DWZ) och klubbanslutning."
        },
        {
          "title": "Evenemang och systerturneringar",
          "content": "Flera turneringar kan grupperas under ett evenemang (t.ex. Open + U18 + Seniors på samma helg eller Standard + Blitz på samma festival). Besök/public/events/[slug] för det delade navet med en översikt och länkar till varje underturnering. På varje turneringssida listar en pillerbar ovanför navigeringen systerturneringarna - ett klick växlar mellan dem utan att öppna navet.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Notiser om nya ronder",
          "content": "Tryck på ”Meddela mig” på den offentliga turneringssidan, tillåt notiser, sök efter ditt namn (eller startnummer) och spara — utan konto, utan e-post. Du kan välja upp till 20 spelare per turnering (t.ex. som förälder eller tränare), lag i lagturneringar eller ”Hela turneringen”. En bekräftelse kommer direkt efter att du har sparat; om den inte kommer blockerar din enhet notiser. Så snart domaren lottar en rond får du en notis per spelare med bord, färg och motståndare (eller ”frirond”); för lag matchen och — när laguppställningen har matats in — bord och färg. Om domaren ändrar lottningen ersätter en ”ändrad”-notis den tidigare, men bara för de berörda spelarna; om ronden raderas får du ett meddelande om att lottningen har dragits tillbaka. I turneringar alla mot alla kommer första ronden direkt och varje senare rond när den föregående ronden är färdigspelad. Resultat och ställning skickas inte; en notis som är äldre än 2 timmar kastas.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Notiser: iPhone, avsluta, per enhet",
          "content": "På iPhone och iPad (iOS 16.4 eller senare) fungerar notiser bara för webbplatser på hemskärmen: tryck på Dela i Safari, välj ”Lägg till på hemskärmen”, öppna den nya symbolen och tryck på ”Meddela mig” där. Om du vill avsluta öppnar du ”Meddela mig” igen och tar bort namn eller väljer ”Stäng av alla notiser”; du kan också blockera notiser i webbläsaren. Allt upphör av sig självt 14 dagar efter turneringen. Ditt val gäller bara den enhet där du sparade det — på en andra telefon ställer du in det där. Om domaren återställer en backup av turneringen försvinner valen och du måste spara dem igen.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Kioskvisning i spelsalen",
      "icon": "📺",
      "items": [
        {
          "title": "Vad är kiosken?",
          "content": "Kiosk är en kromfri fullskärmsvy för TV-apparater eller projektorer i spelhallen. Det roterar automatiskt genom lottningar, ställningar, senaste resultat, korstabell, KO-träd och lagställningar - ingen navigeringsfält, ingen utskriftsbanner. Öppna / offentliga / kiosk / <slug> direkt, eller har domaren använda installationssidan.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Skicka in ett resultat från kiosken",
          "content": "När domaren möjliggör resultatinmatning (submit=1 i kiosk URL), kan du trycka på ditt namn, se din lottning och rapportera resultatet (White / Draw / Black). Inlämningen visas som \"Pending\" i arbiter dashboard och är godkänd där.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Externa sidor",
          "content": "Kiosk kan också rotera externa webbsidor (sponsorwebbplatser, scheman, federationer) mellan turneringsvyerna via iframe. Vissa webbplatser blockerar iframe inbäddning - som blir synlig vid runtime."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Onlineanmälan",
      "icon": "📝",
      "items": [
        {
          "title": "Självanmälan",
          "content": "Om turneringsdirektören har aktiverat onlineregistrering kan du registrera dig direkt via den offentliga turneringssidan. Ange ditt namn, klubb och valfritt ditt FIDE-ID eller nationellt rating-ID."
        },
        {
          "title": "Spelarsökning i DSB",
          "content": "Under registreringen kan du söka efter ditt namn i tyska Chess Federation-databasen. Din DWZ-rating och klubbdata fylls sedan automatiskt in.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Anmälningsstatus",
          "content": "Beroende på inställningarna kommer din registrering att granskas och godkännas av turneringsdirektören eller accepteras omedelbart."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Spelarportal och konto",
      "icon": "🔑",
      "items": [
        {
          "title": "Åtkomst via inloggningslänk",
          "content": "Genom Player Portal kan du se dina personliga turneringsdata. Access är via en magisk länk som skickas till din e-post - inget lösenord behövs."
        },
        {
          "title": "Personlig översikt",
          "content": "I portalen kan du se dina lottningar, resultat och nuvarande placering. Håll dig uppdaterad under turneringen."
        },
        {
          "title": "Spelarkonto (PLAYER)",
          "content": "Registrering för en turnering skapar automatiskt ett lösenordslöst PLAYER-konto för dig. Logga in på /login med en magisk länk till din e-post - inget lösenord och inget separat registreringssteg.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me – din översikt",
          "content": "/me listar varje turnering du är registrerad för, med levande ställningar och din nästa lottning. Föräldrar och tränare med flera registrerade spelare får en multiplayer-layout som visar ett kort per spelare.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registrera flera spelare",
          "content": "Föräldrar och tränare kan registrera flera spelare i ett enda flöde. Förhållandet (själv, barn, avdelning) fångas - för \"själv\", är den offentliga profilen självutnämnd; för barn är profil-claiming bevarad för att barnet ska göra senare.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Flytta ett barn till ett eget konto",
          "content": "När ett barn är gammalt nog flyttar splitflödet dem ur föräldern / tränaren konto till sitt eget PLAYER-konto. Alla spelarrekord och offentlig profilöverföring; en revisionslogg registrerar flytten.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Offentlig spelarprofil",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilsidan /public/players/…",
          "content": "Varje spelare har en offentlig profilsida med en karriär DWZ diagram, livstid statistik (win-rate per rating band, färgbalans, toppmotståndare) och hela listan över turneringar de har spelat."
        },
        {
          "title": "Gör anspråk på en profil",
          "content": "En oclaimed profil är en lättläst sida med en \"Claim\" -knapp. Du kan begära via e-postlänk eller rätt på platsen med hjälp av en walk-in-kod som utfärdats av domaren.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Märken och prestationer",
          "content": "Profiler samlar per-turneringsmärken (t.ex. bordshjälte, jätteslayer, klubb derby) och kumulativa märken över alla händelser."
        },
        {
          "title": "Igenkänning av återkommande spelare",
          "content": "Om du registrerar dig med ett e-postmeddelande som systemet redan vet, erkänner det dig som en återvändande spelare och yttrar dina befintliga data plus en \"reklamprofil\" -prompt."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Höjdpunkter, påminnelser och rapporter",
      "icon": "✨",
      "items": [
        {
          "title": "Höjdpunkter och delningskort",
          "content": "När anmärkningsvärda resultat bekräftas skapar systemet höjdpunkter (jätte-slayer, win streak, club derby, board hero) och delbara OG-kort i 1200 × 630 (feed) och 1080 × 1920 (historia).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-post när en rond publiceras",
          "content": "När en rond publiceras får du ett e-postmeddelande med din lottning - brädnummer, färg och motståndare info levereras till din inkorg."
        },
        {
          "title": "T-7 / T-1 påminnelser",
          "content": "En cron skickar påminnelser en vecka och en dag före turneringen så ingen glömmer att dyka upp.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Rapport när turneringen avslutas",
          "content": "Efter händelsen slutar du få en personlig rapport med dina resultat, DWZ förhandsgranskning, slutplacering och varje höjdpunkt du tjänat."
        },
        {
          "title": "Dra dig ur eller begär en frirond",
          "content": "Från portalen kan du ta ut eller begära en bie. Begäran går direkt till turneringsdirektören.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Resultattvist",
          "content": "Om ett bekräftat resultat är fel kan du bestrida det från portalen. Domaren ser tvisten på deras instrumentbräda och bestämmer.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Dina data och rättigheter (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Dataexport",
          "content": "Från portalen kan du ladda ner en signerad JSON-fil som innehåller alla dina lagrade data - dataportabilitet under GDPR Art. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Radering med 7 dagars ångerfrist",
          "content": "Du kan begära radering. Efter en 7-dagars graceperiod är data anonymiserade och beroende poster (registreringar, resultat) kaskad korrekt - historiska turneringsresultat stannar statistiskt intakt.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Incheckning",
      "icon": "✅",
      "items": [
        {
          "title": "Incheckning med QR-kod",
          "content": "Om turneringsdirektören har aktiverat incheckningen kan du checka in på platsen via QR-kod. Detta låter arrangörerna veta vem som är närvarande."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Resultatinlämning",
      "icon": "📊",
      "items": [
        {
          "title": "Skicka in resultat",
          "content": "Beroende på turneringsinställningarna kan du skicka in ditt spelresultat själv efter matchen. Det finns tre lägen:"
        },
        {
          "title": "Läge: domaren godkänner",
          "content": "Du skickar in resultatet och domaren recensioner och bekräftar det. Fram till bekräftat, förblir det sparat som ett förslag.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Läge: båda bekräftar",
          "content": "Båda spelarna måste bekräfta resultatet. Om inlämningarna inte matchar skapas en tvist för domaren att lösa.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Läge: direkt inlämning",
          "content": "Det inlämnade resultatet accepteras omedelbart - ingen ytterligare bekräftelse krävs.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Ställning och särskiljning",
      "icon": "🏆",
      "items": [
        {
          "title": "Hur fungerar ställningen?",
          "content": "Spelare sorteras först efter poäng. När spelare har lika poäng bestämmer särskiljningspoängen slutrankningen."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz poäng är summan av poäng av alla dina motståndare. Ju starkare dina motståndare, desto högre Buchholz. Buchholz Cut 1 stryker den svagaste motståndarens poäng.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Berger poäng räknar alla punkter av motståndare du slår, och halva poäng av motståndare du drog med. Särskilt vanligt i rund-robin turneringar.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Andra särskiljningar",
          "content": "OpenPairing stöder över 25 olika särskiljningssystem, bland annat Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter och många fler."
        },
        {
          "title": "DWZ-förhandsvisning (inofficiell)",
          "content": "Kolumnen \"DWZ\" visar varje spelares uppskattade nya tyska DWZ-rating efter varje rond, baserat på färdiga spel. Det implementerar DSB Wertungsordnung (Anhang 1.2: utvecklingskoefficient med ungdomsacceleration för under-20 spelare och bromsning för spelare under DWZ 1300 med negativa resultat). Walkover och frironder är uteslutna. Den officiella DWZ är endast inställd av DSB-utvärderingen - denna förhandsgranskning är icke-bindande. Klicka på en spelares namn i ställningarna för att se rund-by-round-diagrammet.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Liverating och startrating",
          "content": "I långa turneringar (t.ex. halvårs klubbmästerskap) kan DWZ eller Elo byta mellan ronder. Ställningarna visar sedan både ratingen fryst vid turneringen start (används för att se och särskiljningar) och den nuvarande live rating, sida vid sida, när de avviker. Lottning och FIDE-kompatibla särskiljningar fortsätter att använda startratingen; endast displayen följer live-värdet.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Läsa korstabellen",
      "icon": "📋",
      "items": [
        {
          "title": "Vad visar korstabellen?",
          "content": "Korstabellen visar alla resultat mellan spelare i en matris. Varje cell innehåller resultatet mot respektive motståndare (1 = win, 1⁄2 = draw, 0 = förlust). Det är den centrala översikten, särskilt i rund-robin turneringar."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Turneringar i flera faser",
      "icon": "🔗",
      "items": [
        {
          "title": "Kval och final i en turnering",
          "content": "Vissa turneringar går i flera steg: först ett kval (schweizer- eller round-robin-grupper), sedan ett sista steg som ett utslagsspel eller en placeringsklass. Det är fortfarande en enda turnering med en enda offentlig adress - du behöver aldrig byta mellan två turneringssidor.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Fasflikar",
          "content": "En flikremsa som listar varje fas sitter ovanför ställningarna, lottningarna och korstabellen. Varje fas har sin egen tabell; rond nummer löper kontinuerligt över hela turneringen. Att byta steg behåller din nuvarande vy och kategorifilter och återställer bara valet av rond. En utslagsfas har ingen korstabell – den visar turneringsträdet istället."
        },
        {
          "title": "Slutställning över alla faser",
          "content": "När den sista fasen är klar visas fliken 'Slutlig rankning'. Det slår samman varje fas till en avslutande tabell: den som fick ytterligare avslutningar före alla eliminerade tidigare, och inne i en fas avgör ställningen där. Dessförinnan förklarar en anteckning att den slutliga rankingen avgörs först efter den sista fasen.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Särspel och placeringsrond",
          "content": "Om deltagarna är jämna med poäng och vid varje särskiljning vid kvalificeringsskärningen, kan domaren lägga till ett slutspel — en kort egen fas som endast avgör de omtvistade platserna; det är markerat som ett slutspel i flikremsan. I en placeringsomgång elimineras ingen: spelet fortsätter efter förlust tills varje plats har spelats ut.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Ranking och spelarstatistik",
      "icon": "🧮",
      "items": [
        {
          "title": "Ranking från DWZ och Elo",
          "content": "/public/players/rankings erbjuder rankinglistor byggda från de importerade tyska DWZ- och FIDE-listorna, filtrerbara efter ratingtyp, förbund, stat, stad, klubb, åldersgrupp och kön. Färdiga målsidor finns för Tyskland, varje delstat, kvinnor, U8 till U25, seniorer 50+/65+ och Elo standard/rapid/blitz. Inaktiva spelare är dolda som standard; de första 10 000 platserna är tillgängliga (50 per sida).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Talangsökare",
          "content": "Talangfinnaren listar unga spelare med den största ökningen i sin födelseårspercentil över 1, 3, 6 eller 12 månader – stigande kurvor sticker ut innan det absoluta ratingen gör det. Spelare utan tillräckligt med ratinghistorik dyker helt enkelt inte upp."
        },
        {
          "title": "Åldersjusterad rating (talangindex)",
          "content": "Det åldersjusterade ratingen är en spelares rating minus medianratingen för alla födda samma år: positivt betyder starkare än en typisk spelare i den åldern. Listan sorteras efter ålderspercentil så starka juniorer begravs inte under starkare vuxna. Födelseår med färre än 30 ratade spelare utelämnas.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Percentilkarta",
          "content": "Percentilkartan visar, för varje födelseår, ratingen på 5:e, 10:e, 25:e, 50:e, 75:e, 90:e och 95:e percentilen – \"hur bra är bra i min ålder?\". Den beskriver de spelare som finns idag och är uttryckligen inte en prognos för hur en rating utvecklas med åldern."
        },
        {
          "title": "Underskattade spelare",
          "content": "Den här listan jämför turneringsprestanda på den här plattformen med den publicerade DWZ: prestationsrating (genomsnittligt motståndarrating + 400 × (vinster − förluster) / spel) minus DWZ, över ett rullande 12-månadersfönster, endast standardtidskontroll, minst 10 rankade spel. Förluster, frironder och oklassade motståndare räknas inte.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Milstolpsrekord",
          "content": "De brädorna \"yngsta att nå 1200 / 1400 / 1600 / 1800 / 2000 / 2200\" visar vem som passerade en värderingströskel tidigast. Capture startade först i juli 2026, så brädorna fylls upp med tiden; åldrarna härleds från födelseåret (källorna har inget födelsedatum), och alla som redan överstiger tröskeln när fångsten började döljs som standard.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Varifrån kommer siffrorna",
          "content": "Varje lista härleds från de importerade DWZ- och FIDE-klassificeringslistorna och beräknas om efter varje listimport — DWZ dagligen när ratingportalen levererar ändrade data, FIDE varje månad. Detta är en inofficiell presentation; Tyska schackförbundets och FIDEs publikationer förblir auktoritativa. Percentiler, åldersjusterade värden och milstolpsjämförelser behöver minst 30 spelare under ett födelseår, annars förblir fältet tomt. Region och klubb kommer från DWZ-klubbnyckeln, så spelare med endast FIDE har ingen region."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Klubbar och övergripande statistik",
      "icon": "🏛️",
      "items": [
        {
          "title": "Klubbkatalog",
          "content": "/public/clubs låter dig söka klubbar efter namn, postnummer eller stad och sortera efter medlemsantal, genomsnittlig DWZ, genomsnittlig Elo eller namn. Varje klubbsida visar medlemsantal, DWZ/Elo-medelvärden och toppratingar, en platskarta och medlemslistan."
        },
        {
          "title": "Ungdomsutvecklingsindex",
          "content": "Ungdomsutvecklingsindexet rangordnar klubbar efter juniorframsteg snarare än styrkan på toppborden: medianpercentilökning för U25-medlemmar under 12 månader, U25-anställda, antal topp-10 % juniorer och medianåldersjusterad poäng. Endast klubbar med tillräckligt många aktiva U25-medlemmar är listade; siffrorna kommer från DWZ-listan.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Statistiksida",
          "content": "/public/stats sammanfattar varje importerad ratinglista: antal klubbar, DWZ-rankade och Elo-klassade spelare, två rating-fördelningshistogram och toppklubbarna efter genomsnittlig DWZ och genomsnittlig Elo."
        },
        {
          "title": "Export och utskrift",
          "content": "Var och en av dessa listor kan exporteras som JSON och har sin egen utskriftsvy — praktiskt för klubbrapporter och ansökningar om ungdomsfinansiering.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Fler funktioner för spelare",
      "icon": "✨",
      "items": [
        {
          "title": "Utslagsturneringar",
          "content": "Utslagsturneringar visas som ett turneringsträd. Förlora ett spel och du är ute (eller släpp i förlorarsidan i dubbel-eliminering). Seeding är vanligtvis genom rating. Vissa händelser inkluderar också en 3rd-place playoff.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM-turneringar",
          "content": "WAM (Viennese Equalizing Mode) delar spelarna i grupper som spelar rund-robin mellan sig själva. Varje grupp har sin egen ställning. Vissa WAM-händelser följer upp med en utslagsfas mellan gruppvinnarna.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Anmälan endast med inbjudan",
          "content": "Vissa turneringar flaggas som inbjudan endast. Registrering fungerar då endast via en inbjudningslänk som arrangören skickar dig personligen. Turneringen är fortfarande offentligt synlig, men du kan inte registrera dig utan token.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Installera appen och offlineåtkomst",
          "content": "OpenPairing är en PWA: du kan installera den som en app från din webbläsare (ikon i adressfältet på skrivbordet, \"Lägg till hemskärm\" på mobilen). Offentliga turneringssidor - ställning, lottning, korstabell, spelarlista - stanna läsbar offline när du har laddat dem.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Inloggningslänken har gått ut",
          "content": "Player Portal magiska länkar har en begränsad giltighet. Om din länk inte längre fungerar, begär bara en ny från portalen - den skickas omedelbart via e-post."
        },
        {
          "title": "Mobil- och utskriftsvänligt",
          "content": "Offentliga turneringssidor är optimerade för smartphones och skickar ett dedikerat utskriftsblad, så ställningar och lottningar kommer ut rent på papper på platsen."
        },
        {
          "title": "Dela i stället för att skriva ut",
          "content": "En \"Save-Paper\" bekräftar dialogruta visas före varje utskrift, surfa på live URL, en kopia-knapp och en QR-kod: åskådare skanna den på sin telefon och se ställningar, lottningar och korstabell live - inget papper behövs. Skriv ut är fortfarande ett klick bort om du verkligen behöver det. Varje tryckt sida bär också en diskret \"Live:...\" banner med webbadressen.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Startsida med sökning och filter",
          "content": "Den offentliga landningssidan har en levande höjdpunkt, fyra statliga plattor, debounced sökning och filter (format, status, sort) med URL-synkroniserat tillstånd. Sidofältet bär ett aktivitetsflöde, tvärturneringsledartavlor och en iCal / RSS prenumererar widget.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Spara turneringar",
          "content": "Tryck på { på alla kort för att spara turneringar anonymt i en cookie (op2 saved, max 50 ID). En \"Saved\" rad på landningssidan ger dem tillbaka."
        },
        {
          "title": "Lägesväxling (offentlig ↔ redigering)",
          "content": "När du är inloggad är en Eye/Wrench-tong alltid synlig - den växlar mellan den allmänna vyn och redigeringssidan för den aktuella turneringen. Offentliga turneringssidor visar också ett \"Edit\" piller för ägare och administratörer.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Utgivaruppgifter och integritet",
          "content": "Juridiska meddelanden lever på /impressum och /datenschutz (tyska regleringssidor). Båda kan nås utan att logga in."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Skapa turnering",
      "icon": "🏗️",
      "items": [
        {
          "title": "Turneringsformat",
          "content": "OpenPairing stöder sju format: Schweizersystem, Alla mot alla, Schweizersystem för lag (Swiss Team), Alla mot alla för lag (RR Team), WAM (Viennese Equalizing Mode), Utslagsturnering och Utslagsturnering för lag. Varje format har sina egna lottnings- och poängregler.",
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
          "title": "Betänketider",
          "content": "Välj mellan Standard, Rapid och Blitz. Tidskontrollen påverkar vilka ratinglistor och Eloberäkningar som gäller.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Grundläggande inställningar",
          "content": "Ange antalet ronder, arena, datum, arrangör, chief arbiter och turneringsdirektör. Du kan också ange om turneringen är FIDE-rankad och/eller nationellt rankad."
        },
        {
          "title": "Offentlig slug",
          "content": "Tilldela en användarvänlig slug (t.ex. \"club-championship-2026\") för den offentliga turneringen URL."
        }
      ]
    },
    {
      "id": "events",
      "title": "Evenemang",
      "icon": "📅",
      "items": [
        {
          "title": "Vad är ett evenemang?",
          "content": "Ett evenemang grupperar flera turneringar under ett paraply (t.ex. Open + U18 + Seniors på samma helg eller Standard + Blitz på samma festival). Relationen är opt-in - fristående turneringar utan en händelse beter sig precis som tidigare.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Offentlig evenemangssida",
          "content": "Varje händelse har sin egen offentliga sida på/public/events/[slug] med en översikt, nyckeldatum och en lista över alla underturneringar. Spelare och åskådare landar på ett ställe och hoppar därifrån till höger underturnering."
        },
        {
          "title": "Brödsmulor och systerknappsrad",
          "content": "När en turnering tillhör ett evenemang visas en brödcrumb med evenemangsnamnet och en pillerbar med systerturneringarna ovanför fliken navigering - snabb växling mellan underturneringar utan att öppna navet.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Skydd mellan ägare",
          "content": "Skapa eller fästa en turnering till ett evenemang verifierar att du också äger evenemanget. En enda testad hjälpare (assertEventAttachable) täcker varje väg - POST / PUT på /api / turneringar och den fokuserade PUT /api / turneringar / [id] / händelse - så en skiljeman kan inte hävda en annan skiljemans händelse genom att fästa på det.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Spelarhantering",
      "icon": "👥",
      "items": [
        {
          "title": "Lägga till spelare",
          "content": "Lägg till spelare individuellt med namn, rating, klubb, FIDE ID och andra fält. Eller använd bulkimporten för att lägga till många spelare samtidigt."
        },
        {
          "title": "Spelarsökning",
          "content": "Sök DSB-databasen och importerade ratinglistor (FIDE eller nationell) för att lägga till spelare med korrekta DWZ/Elo-rating. Som standard, sök matcher från början av namnet. Prefix med * för att söka var som helst i namnet.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sortering och numrering",
          "content": "Spelare kan omsorteras och nekas av olika kriterier (t.ex. efter rating, namn eller seeding). Display-sortläget är konfigurerbart: nationell rating, internationell rating, både eller maximum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Massimport",
          "content": "Importera spelarlistor från CSV eller textfiler. Kolumnkartläggning är flexibel.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Ratinglistor",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE-listor",
          "content": "Importera officiella FIDE-värderingslistor för Standard, Rapid och Blitz. Listorna lagras i systemet och används för spelarens sök- och ratinguppdateringar.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Nationella listor",
          "content": "Importera nationella ratinglistor (t.ex. DWZ). Dessa används också för spelares sök- och ratinguppdateringar.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Ratingunderhåll under turneringen",
      "icon": "🪜",
      "items": [
        {
          "title": "Fryst startrating (turnerings-DWZ)",
          "content": "När rond 1 genereras snapshots varje spelares nuvarande DWZ och Elo till ratingNationalAtStart / ratingInternationalAtStart. Lottning, FIDE-kompatibla särskiljningar, och DSB-turneringsutvärderingen läste bara denna ögonblicksbild efteråt - en senare ratinglistuppdatering kan därför inte retroaktivt ändra lottningar eller färdiga ställningar.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Uppdatera ratinglistan under turneringen",
          "content": "Halvårs klubbmästerskap som användes för att slå ett 409 lås när rond 1 hade börjat. Det blocket är borta - du kan uppdatera DWZ / Elo lista mitten av turneringen. Endast levande rating ändras; atStart stannar orörd, och varje uppdatering registreras som en TournamentAuditEvent (RATING UPDATED VIA LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Manuell redigering av spelare",
          "content": "Direkta redigeringar via dialogrutan Redigera Spelare fungerar också mitten av turneringen: nationella och internationella rating är redigerbara, atStart bevaras. En infobanner inuti dialogrutan flaggar detta uttryckligen. Varje manuell förändring är inloggad som RATING UPDATED MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dubbla kolumner och sorteringsvarning",
          "content": "Spelarbordet visar två kolumner - Start och Current - med en deltaindikator. Sortering genom nuvarande rating visar en bärnsten varning om att denna typ av ordning inte är FIDE-kompatibel. I ställningarna visas det aktuella ratingen inline bredvid det frusna värdet så snart de avviker.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Generera om startlistan – riskzon",
          "content": "Innan rond 1/players/resort fungerar friktionslöst. Mid-turnering åtgärden nu kräver en slug bekräftelse (typ offentligSlug) - en avsiktlig hastighet bump, eftersom återfödning kan indirekt störa brädan och färgfördelning från ronder som redan spelats. För schemabundna format (Alla mot alla, Alla mot alla för lag, WAM, Utslagsturnering, Utslagsturnering för lag) avvisar systemet åtgärden direkt med 409 - en inbyggd felsäker hjälpare (lib/resort-policy) standarder nya turneringstyper till BLOCKED, så ett bortglömt fall kan aldrig tyst korrumpera ett turneringsträd.",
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
      "title": "Lottningsprogram",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Standardparmotorn. Implementerar det officiella FIDE Dutch System (FIDE Handbook C.04). Körs som en extern binär och styrs via TRF-filer. Rekommenderas för alla FIDE-rankade turneringar.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternativ lottningsprogram. Kan användas som en nedgång om bbpPairings inte är tillgängligt.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Särskiljningssystem",
      "icon": "⚖️",
      "items": [
        {
          "title": "Konfiguration",
          "content": "Under \"Tiebreaks\" i turneringsinställningen kan du definiera särskiljningskriterierna i din föredragna ordning. Ordern bestämmer prioritet när spelare har lika poäng."
        },
        {
          "title": "Individuella särskiljningar (25+)",
          "content": "Poäng, Buchholz, Buchholz Cut 1, Sonneborn-Berger, progressiv score, FIDE Fine, Direct Encounter, Match Points, Rating Sum of Opponents, Rating Average of Opponents, Performance, Playoff Points, Game Points + Qualifying, Most Games as Black, Greater Number of Victories, Koya System, Manuellt Input, Arranz System, Games Descending, Recursive Rating Performance, Average Recursive Rating Performance."
        },
        {
          "title": "Särskiljningar för lag",
          "content": "För lag turneringar: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Rondhantering",
      "icon": "🔄",
      "items": [
        {
          "title": "Skapa ronder och generera lottning",
          "content": "Skapa nya ronder och låt lottningsprogrammet generera lottningar automatiskt. Motorn anser poäng, färgtilldelning och regelkrav."
        },
        {
          "title": "Ange resultat",
          "content": "Ange resultat direkt på lottningssidan: White wins, Black wins, Draw, Forfeit (White or Black), Frirond (1, 1⁄2 eller 0 poäng), Double Forfeit eller Not Played."
        },
        {
          "title": "Avsluta och återöppna ronder",
          "content": "Slutföra en rond för att låsa upp nästa rond för lottning. Om det behövs kan du öppna en färdig rond för att rätta till resultat."
        },
        {
          "title": "Generera om lottningen",
          "content": "Om en lottning är felaktig kan den regenereras helt. Varning: alla ingångna resultat kommer att gå förlorade."
        },
        {
          "title": "Lotta de återstående spelarna automatiskt",
          "content": "Schweizersystem: lotta först några bord manuellt i redigeraren (t.ex. i en rond skapad med 'Pair manually') och klicka sedan på 'Lotta resten automatiskt'. Varje komplett bord behålls; motorn lottar alla andra spelare enligt de vanliga reglerna (förbjudna par, klubbskydd, acceleration). Begärda frironder respekteras och en udda spelare får frirond. Osparade ändringar sparas först."
        },
        {
          "title": "Undantag per rond",
          "content": "Individuella spelare kan uteslutas från specifika ronder (t.ex. på grund av frånvaro). De kommer att få en bie eller helt enkelt inte paras ihop.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Rondschema",
          "content": "Planera datum och tid för varje rond. Schemat visas på den offentliga turneringssidan och i turneringsöversikten.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Lägen för resultatinmatning",
      "icon": "📝",
      "items": [
        {
          "title": "Domaren godkänner",
          "content": "Spelare skickar resultat, domaren recensioner och bekräftar dem. Det säkraste läget för officiella turneringar.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Båda bekräftar",
          "content": "Båda spelarna måste bekräfta resultatet. Om inlämningskonflikt skapas en tvist för domaren att lösa."
        },
        {
          "title": "Direkt inlämning",
          "content": "Det inlämnade resultatet accepteras omedelbart. Lämplig för tillfälliga turneringar eller klubbinterna evenemang."
        },
        {
          "title": "Hantera inlämningar",
          "content": "Under \"Resultatinlämningar\" kan du se alla inlämnade resultat, bekräftelser och tvister. Tvister kan lösas direkt av domaren."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Lagturneringar",
      "icon": "🏅",
      "items": [
        {
          "title": "Laghantering",
          "content": "Skapa lag och tilldela spelare. Bordsordningen bestämmer vilken spelare som spelar ombord.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Bordslottning",
          "content": "I lagmatcher tilldelas bord inom varje lagpar automatiskt. Resultat registreras både per bord och som ett lagresultat (spelpoäng och matchpoäng)."
        },
        {
          "title": "Poängräkning för lag",
          "content": "Lagställningar kan sorteras efter matchpunkter (2/1/0 eller 3/1/0) och spelpoäng. Dedikerade särskiljningar för lag (Buchholz, Sonneborn-Berger, Direct Encounter) finns tillgängliga."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategorier och priser",
      "icon": "🎖️",
      "items": [
        {
          "title": "Ålderskategorier (ungdom)",
          "content": "Skapa ålderskategorier för ungdomsrating (t.ex. U8, U10, U12). Spelare tilldelas automatiskt baserat på deras födelseår.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Ålderskategorier (seniorer)",
          "content": "För ledande rating (t.ex. O50, O65), kan du ställa in minimiålderskategorier.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Ratingkategorier",
          "content": "Gruppera spelare efter ratingintervall (t.ex. U1400, U1800) för separata kategoritabeller.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategorier efter årskurs",
          "content": "I skolturneringar grupperar du spelare efter årskurs (t.ex. årskurs 1–4 eller 5–7): en årskurskategori omfattar ett intervall från lägsta till högsta årskurs (upp till 13). Spelare placeras efter den årskurs som angetts för dem (t.ex. 5, 5a, Kl. 5 eller ett intervall som 3/4); en spelare utan igenkännbar årskurs hamnar inte i någon årskurskategori.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Priskonfiguration",
          "content": "Ange priser per placering i totalställningen — beloppet och hur spelare på samma placering delar det; prislistan delar ut dem (en utslagsturnering enligt sitt spelträd, en turnering i flera faser enligt sin slutställning). Kategoripriser: under 'Kategoripriser' får varje kategori (fliken Kategorier) sitt 1:a, 2:a, … pris; det går till kategorins bästa spelare i samma ställning och delas inte (särskiljningen avgör). 'Inga dubbelpriser' (standard): en spelare får bara ett pris, det högre, vid lika belopp placeringspriset; det andra priset går vidare till nästa spelare. 'Avrundning till hela enheter' avrundar delade priser nedåt och ger överblivna enheter en till var och en av de högst placerade spelarna. Lagturneringar delar inte ut några kategoripriser."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Anmälningshantering",
      "icon": "📋",
      "items": [
        {
          "title": "Hantera onlineanmälningar",
          "content": "Under \"Registrationer\" kan du se alla inkommande online-registreringar. Du kan godkänna eller avvisa dem individuellt eller i bulk.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Aktivera/inaktivera anmälan",
          "content": "I turneringsinställningen kan du växla online-registrering på och av. När det är aktiverat visas registreringslänken på den offentliga turneringssidan."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Publicering",
      "icon": "🌐",
      "items": [
        {
          "title": "Publicera en turnering",
          "content": "Använd Publish Toggle för att göra din turnering offentligt synlig. Så länge en turnering är opublicerad är den endast synlig för inloggade användare med åtkomst."
        },
        {
          "title": "Offentlig slug",
          "content": "Tilldela en läsbar snigel för en ren URL (t.ex. /public / turneringar / klubb-mästerskap-2026). Utan en snigel används det interna ID."
        },
        {
          "title": "Vad blir offentligt?",
          "content": "Ställning, lottning, korstabell, spelarlista och rond schema. Alternativt även onlineregistrering och spelarportalen."
        },
        {
          "title": "Pushnotiser för spelare",
          "content": "Spelare, föräldrar och tränare kan via ”Meddela mig” på den offentliga turneringssidan få en notis när en rond har lottats. Du behöver inte göra något: det finns inget publiceringssteg, notiserna skickas några sekunder efter att ronden har sparats. Förhandsvisningen av lottningen skickar ingenting; opublicerade turneringar och testkopior skickar aldrig något. När du ändrar lottningen får bara de berörda spelarna en ”ändrad”-notis; när du raderar en rond får dess spelare ett meddelande om att lottningen har dragits tillbaka. Du ser inte vem som följer — prenumerationerna är anonyma. Efter att en backup har återställts måste alla följa igen. Knappen visas bara om webbplatsens operatör har ställt in push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Rapporter och export",
      "icon": "🖨️",
      "items": [
        {
          "title": "Korstabell",
          "content": "Generera tryckklara korstabeller med alla resultat. Perfekt för inlägg på platsen och för klubbens webbplatser."
        },
        {
          "title": "Statistik",
          "content": "Turneringsstatistik med en översikt över resultatdistribution, rating development och andra mätvärden."
        },
        {
          "title": "Anpassade rapportlayouter",
          "content": "Skapa och spara anpassade kolumnlayouter för rapporter. Välj vilka kolumner (namn, klubb, rating, poäng, särskiljningar etc.) som visas i vilken ordning.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel-export",
          "content": "Exportspelare listor, ställningar och resultat som en Excel-fil."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Kioskinställning (visning i spelsalen)",
      "icon": "📺",
      "items": [
        {
          "title": "Inställningssida",
          "content": "På /public / kiosk / <slug>/setup finns det en offentlig form som bygger kiosk-URL: kryssrutor för vyer (lottningar, ställningar, senaste resultat, korstabell, KO-träd, lagställningar), rotera på / av, intervall (5-600 s), anpassad titel och externa URL:er att bädda in. \"Launch kiosk\" öppnar webbadressen i en ny flik som du kan köra full-screen.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL-parametrar",
          "content": "Konfigurationen ligger helt i query-parametrar — ingen databasrad behövs. Exempel: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Du kan spara en URL per tv (t.ex. Sal A: lottning + ställning; Sal B: KO-schema + sponsor-iframe).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Resultatinmatning av spelare (submit=1)",
          "content": "För enskilda turneringar möjliggör ”submit=1” en dialogruta för att söka efter. Spelare trycker på sitt namn, ser sina par och rapporterar resultatet. Inlämningen landar i /turneringar / <id> / resultat med en \"Kiosk\" märke, väntar på ditt godkännande. Team-turneringar stannar bara på kiosk.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Inbäddning av externa sidor",
          "content": "Du kan rotera godtyckliga webbsidor mellan turneringsvyerna (sponsorsidor, scheman, federationer). De är inbäddade som iframes - vissa platser blockerar detta via X-Frame-Options / CSP, som ytor synligt vid runtime."
        },
        {
          "title": "Uppdatering",
          "content": "Kiosk undersöker data varje \"intervall\" sekunder i bakgrunden. Nya par och resultat visas automatiskt utan manuell uppfriskning."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ-, TRF- och SWT-export",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ-export (Wertungsportal XML)",
          "content": "Exportera turneringen som en DWZ-turneringsfil (schema DSB_DWZ_TournamentReport 2.5) för rapportering till Tyska schackförbundets (DSB) Wertungsportal. Filen innehåller alla spelardata och partier i det officiella formatet och är tillgänglig för alla turneringstyper.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF-export",
          "content": "Export i TRF-format (turneringsrapportfil) för FIDE-beräkning. Standardformatet för internationella turneringar.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT-export (SwissChess, experimentell)",
          "content": "Exportera turneringen som en SwissChess .SWT-fil för att fortsätta den i SwissChess eller lämna in den därifrån: individuella turneringar och lagturneringar i schweizersystem och alla mot alla; en WAM laddas ner som ZIP med en .SWT-fil per grupp, och en faspipeline erbjuder en fil per fas i schweizersystem eller alla mot alla. Utslagsturneringar exporteras inte. Exporten är experimentell: hittills har den bara kontrollerats genom att importera den igen, ännu inte i SwissChess självt. Före nedladdningen visar en dialog vad som har kortats eller utelämnats — öppna filen i SwissChess och kontrollera listorna, korstabellen och resultaten innan du förlitar dig på den.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Säkerhetskopiering och verktyg",
      "icon": "🛠️",
      "items": [
        {
          "title": "Turneringsbackup",
          "content": "Skapa en komplett backup av din turnering som en fil. Innehåller alla spelare, ronder, lottningar och resultat."
        },
        {
          "title": "Duplicera turnering",
          "content": "Skapa en kopia av en befintlig turnering med alla inställningar och spelare, men utan ronder. Perfekt för återkommande turneringar. En testkopia kan också ta med ronderna och resultaten, så att du kan prova något utan att röra originalet."
        },
        {
          "title": "Konvertera turneringsformat",
          "content": "Konvertera en turnering till ett annat format i samma familj — individuell eller lag (t.ex. Swiss → Round Robin). Före rond 1 konverteras hela turneringen. Efter spelade ronder behålls de och nästa rond lottas med det nya systemet; en utslagsturnering läggs till som en ny fas efter en utgallring. Konverteringar som inte är möjliga (t.ex. från en utslagsturnering eller till WAM) avvisas med en förklaring och en utväg."
        },
        {
          "title": "Dela upp turnering",
          "content": "Dela upp en turnering i flera turneringar – t.ex. genom kategorier eller grupper. Användbart för turneringar med separata klasser.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM-turneringar",
      "icon": "🎯",
      "items": [
        {
          "title": "Gruppindelning",
          "content": "I WAM-läge delar du först fältet i grupper. dialogen \"Assign Groups\" erbjuder serpentin, sekventiell och slumpmässig distribution. Gruppstorlekar balanseras automatiskt.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Förlopp",
          "content": "En WAM spelas i faser: gruppindelning → allsvenska grupper (hela spelschemat på en gång) → valfritt ett utslagsskede → slutställning. Utslagsskedet är en egen fas med egna lottningar, resultat och tabellflik."
        },
        {
          "title": "Gruppställning",
          "content": "Varje grupp har sin egen ställning med punkter och särskiljningar. Den offentliga turneringssidan gör alla gruppbord sida vid sida, och den slutliga rankningen sammanfogar dem med de konfigurerade reglerna."
        },
        {
          "title": "Utslagsfas i WAM",
          "content": "När grupprundorna är spelade konverterar du WAM till utslagsturnering i översikten; grupprundor som inte spelats än tas bort när du bekräftar. Lika många spelare går vidare från varje grupp (högst så många aktiva spelare som den minsta gruppen har), gruppvinnarna först och seedade korsvis mellan grupperna: med två grupper möter A1 B2 och B1 möter A2. Med ett jämnt antal grupper möts två spelare från samma grupp aldrig i första utslagsronden; med ett udda antal kan det hända. Schemat lottas som vilken utslagsturnering som helst (enkel eller dubbel utslagning); spelarna som inte går vidare placeras i slutställningen efter sin gruppplacering."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Utslagsturneringar",
      "icon": "🥇",
      "items": [
        {
          "title": "Seedning och generering av turneringsträd",
          "content": "För en utslagsturnering väljer du seedningsmetoden (efter rating, slumpmässig eller manuell). Turneringsträdet genereras därifrån - för icke-power-of-two fält, frironder placeras i rond 1. Knockout Team (KNOCKOUT TEAM) stöds också.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Avancemang till nästa rond",
          "content": "Efter varje rond går vinnarna automatiskt in i nästa rond i turneringsträdet. För utslagsturneringar för lag avgör lagresultatet (bordspoäng eller matchpoäng, beroende på konfiguration) vem som går vidare."
        },
        {
          "title": "Bronsmatch",
          "content": "En tredjeplats playoff mellan semifinal förlorare kan aktiveras. Det paras parallellt med finalen och räknas i den slutliga rankningen.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Samarbetare & behörigheter",
      "icon": "🤝",
      "items": [
        {
          "title": "Bjuda in medarbetare",
          "content": "Du kan bjuda in andra domare som medarbetare på din turnering. Inställningsskärmen visar en samarbetslista med rollmärken. Sökningen stöder paginering så att alla domare kan hittas även i större federationer.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Behörighet FULL",
          "content": "Med FULL-tillståndet kan en medarbetare göra allt du kan: ändra turneringsinställningar, konfigurera särskiljningar, bjud in ytterligare medarbetare.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Behörighet OPERATIONS",
          "content": "OPERATIONS låter en samarbetspartner köra live-turneringen - generera ronder, ange resultat, lägga till spelare, hantera registreringar, köra incheckning - utan att ändra turneringens grundläggande inställningar. Perfekt för assistent arbiters på speldagen.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Importera och uppdatera från en SwissChess-fil",
      "icon": "🔄",
      "items": [
        {
          "title": "Vilken fil?",
          "content": "Tävlingsfilen (.SWT) som SwissChess sparar den i tävlingens mapp — inte filen .SWK, .TMP eller .BAK. En rondsäkerhetskopia (.R01, .R02, …) fungerar om den byter namn till .SWT. Individuella Schweizer- och alla mot alla-tävlingar, lag-Schweizer- och lag-alla-mot-alla-tävlingar; inga utslagsfiler; högst 2 MiB. Filer från SwissChess 8 är kända; en fil med annan layout avvisas med en förklaring (vad som hittades, var — rond, bord, spelare —, vilken fil som förväntas och vad du kan göra) och läses aldrig fel.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Uppdatera en tävling från dess fil",
          "content": "Om du kör tävlingen i SwissChess, ladda upp dess .SWT-fil efter varje lottning eller resultatinmatning med “Uppdatera från SWT” (tävlingsöversikten eller ovanför lottningarna): tävlingen blir filens spegel. Innan något skrivs visar dialogen varje ändring — igenkända, tillagda, borttagna, utträdda spelare, ändrade ronder och resultat. Spelare matchas en och en: FIDE ID, DSB-personnummer (PKZ), ZPS och medlemsnummer, namn med födelsedatum, unikt namn — aldrig gissat. Igenkända spelare behåller sin profillänk, incheckning och anmälan; tävlingens inställningar (namn, särskiljning, synlighet, event) behålls. En säkerhetskopia “Före SWT-uppdatering” sparas först och återställer allt.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "När uppdateringen avvisar eller frågar",
          "content": "Avvisas (inget ändras, meddelandet nämner raderna): två spelare med samma namn och utan FIDE ID, PKZ eller födelsedatum, ett ID två gånger, två lag med samma namn, en fil av annat slag (individuell i stället för lag, annat antal bord), en utslags-, WAM- eller flerstegstävling. Frågas (bekräfta en gång): den första uppdateringen av en tävling som inte skapats från filen, en avslutad tävling, en fil där få spelare känns igen, en fil som är äldre än det som är inmatat här och borttagning av spelare med ett konto, en anmälan eller en incheckning. Tips: ge spelarna ett FIDE ID, PKZ eller födelsedatum i SwissChess — då känner varje uppladdning igen dem med säkerhet.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Skapa turnering från TRF",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF Import",
          "content": "TRF-importdialogen låter dig skapa en komplett turnering från en FIDE TRF (turneringsrapportfil) - inklusive spelare, ronder, lottningar och resultat. Användbart för att fortsätta en turnering startade i ett annat verktyg eller importera en arkivturnering för analys. SwissChess .SWT-filer kan också importeras direkt med \"Importera SWT\" på turneringssidan: individuella tävlingar och lagtävlingar i Schweizersystem och alla mot alla (en WAM-gruppfil importeras som alla mot alla), inga utslagsfiler; särskiljningsinställningar hämtas inte från filen, och lagpoängräkningen läses från filen där den visar den, annars antas matchpoäng 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Status härledd från ronderna",
          "content": "Importerade turneringar får nu rätt status istället för alltid \"SETUP\": alla ronder spelade → KOMPLETED, några → IN PROGRESS, ingen → SETUP. Om en färdig turnering inte har slutdatum, är den tillbaka fylld från startdatumet - annars skulle TRF-importerade färdiga händelser tyst försvinna från den offentliga landningen.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Tyskt datumformat (DD.MM.ÅÅÅÅ)",
          "content": "Importören erkänner nu också det tyska prickade formatet \"DD.MM.YYYY\" som används av schweizisk-Chess i sina TRF-filer - inte bara ISO-datum.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Offentlig domarprofil",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilsida /public/arbiters/…",
          "content": "Alternativt ställa in en offentlig domarprofil: filtrerbar, paginerad lista över turneringar du har riktat, statistik, branding och sociala länkar. Synlighetsstandarder för privat - du väljer medvetet från /konto / profil.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Gör anspråk på TRF-alias",
          "content": "TRF importerar huvudarbiter namn som ArbiterAlias poster - varje hölje variant. Anspråk alias på din profil och alla matchande turneringar är aggregerade under din identitet.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Platshållarsidor för namn utan anspråk",
          "content": "Unclaimed alias får fortfarande en lätt offentlig stub sida med en \"Claim-profil\" CTA, så systemet förblir surfbart även innan profiler är aktivt inrättade."
        },
        {
          "title": "Profilinställningar (/account/profile)",
          "content": "/account / profil är där du hanterar synlighet, slug, identitet, branding (logotyp, accentfärg), sociala länkar och listan över dina ArbiterAliases. Slugs är unika - konflikter dyker upp som 409 \"slugTaken\"."
        },
        {
          "title": "Publika API:er och flöden",
          "content": "Varje domare avslöjar offentliga API (turneringar, statistik) plus iCal och RSS-flöden, redo att bädda in på klubbsidor eller prenumerera i kalendrar.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Farozon (återställ och radera)",
      "icon": "💣",
      "items": [
        {
          "title": "Vem kan göra vad",
          "content": "Återställ och Delete sitter längst ner på /editsidan och är synliga endast för OWNER - medarbetare med FULL kan inte utlösa dem. Båda åtgärderna kräver att du skriver snigeln exakt; servern kontrollerar snigeln innan muterar.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Återställ: ta bort spelet",
          "content": "Återställ skriver en auto-backup först, sedan faller transaktionellt alla ronder (cascading lottning, board pairings, exclusions, result submissions), förbjudna par, registreringar, incheckningar och magiska-länkar. Spelare, lag, medlemmar och varje konfigbord hålls. Status faller tillbaka till SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Radera: ta bort allt",
          "content": "Delete tar bort turneringen helt. Innan du kan bekräfta måste du ladda ner en JSON-backup - TournamentBackup hänger av turneringen och skulle annars kaskad med det. Dialogrutan visar en konkret sammanfattning av effekten (\"7 ronder, 224 spel, 64 spelare kommer att raderas\").",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Varning när automatisk säkerhetskopiering är av",
          "content": "Om auto-backup är inaktiverad, ringer återställningsdialogen ut det uttryckligen - du kan fortfarande fortsätta, men valet är medveten."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Turneringar i flera faser: bygg upplägget",
      "icon": "🔗",
      "items": [
        {
          "title": "Vad är en fas?",
          "content": "En turnering kan bestå av flera på varandra följande faser — till exempel en schweizisk kvalmatch följt av en utslagsfinal. Det förblir en turnering med en offentlig adress; ronder, lottningar och ställningar hänger utanför sin egen fas. Klassiska turneringar påverkas inte: internt har de exakt ett steg. Upp till åtta steg är möjliga.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Skapa upplägget i guiden",
          "content": "Guidens typsteg erbjuder ett \"flerstegs\"-kort. Fasbyggaren dyker sedan upp: ett kort per steg med namn, system, antal ronder och ett hopfällbart konfigurationsblock, som kan omordnas genom att dra och släppa. Varje kort utom det sista har en övergångsremsa; den sista är markerad som den slutliga rankingen.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Mallar",
          "content": "Tre mallar fyller byggaren med ett klick: 'Qualifier + final' (schweizer som kval, sedan ett utslagsspel), 'Grupper + utslagsspel' (round-robin-grupper, gruppledarna går vidare till ett utslagsspel) och 'Placeringsturnering' (schweizer, sedan ett turneringsträd som spelar ut varje plats). Allt förblir redigerbart efteråt.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Förslagsassistent",
          "content": "Ange det förväntade antalet spelare eller lag — eventuellt tillgängliga ronder som en budget — och assistenten föreslår matchningsdelningar, t.ex. 'x schweiziska ronder, sedan ett utslagsspel med topp n'. 'Apply' förvandlar förslaget till steg; \"Avvisa\" kasserar det."
        },
        {
          "title": "System per fas",
          "content": "Tillgängligt per fas: schweizersystem, alla-mot-alla (valfritt uppdelat i 2 till 26 grupper, valfritt dubbelrond), utslagning, placeringsschema samt lagvarianterna schweizer för lag, alla-mot-alla för lag och utslagning för lag. Regler: lag- och individuella faser får inte följa direkt på varandra, ett placeringsschema kan inte vara första fasen och finns tills vidare bara för individuella turneringar. WAM erbjuds inte här: en WAM-turnering får sin utslagsfas genom att konverteras till utslagning när grupprundorna är spelade (se WAM-turneringar).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Övergångsregel per fas",
          "content": "Varje fas utom den sista behöver en övergångsregel: hur många som går vidare ('topp K', minst 2, eller 'topp K per grupp', minst 1 per grupp) och hur de seedas i nästa fas — 'behåll placering', 'korsa grupper (orm)', 'fast seedningskarta' eller 'manuellt vid avslut'. En gruppindelad fas måste använda 'topp K per grupp'. En utslagsfas tar emot hur många kvalificerade som helst: de högst seedade får frirond upp till nästa tvåpotens. Bara ett placeringsschema inställt på 'avvisa och rapportera' kräver en tvåpotens — utom med likalägesregeln 'alla med samma resultat går vidare'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Upplägget låses när rond 1 finns",
          "content": "Faser kan skapas, ordnas om och tas bort medan turneringen är i konfiguration och ingen rond har genererats; efter det är rörledningen låst. Ett stegs lottningssystem är i alla fall oföränderligt, och det sista återstående steget kan inte tas bort. Byggaren validerar kontinuerligt och flaggar problem på kortet som orsakar dem.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Turneringar i flera faser: övergångar och slutställning",
      "icon": "🏁",
      "items": [
        {
          "title": "Fasstegning",
          "content": "Lottningssidan visar en stepper för varje fas, dess status (väntande, aktiv, avslutad), antalet spelade ronder och ett slutspelsmärke där så är tillämpligt. Omgångar genereras bara i det aktiva skedet; genereringskontrollerna är dolda på de andra stegens flikar."
        },
        {
          "title": "Bekräfta de kvalificerade",
          "content": "När en fas har spelats ut, visas 'Stäng fas → granska framsteg'. Dialogrutan visar tabellen med klipplinjen, kvalificeringarna och de eliminerade deltagarna, särskiljningen som avgjorde, plus nästa etapps seedning eller första ronden. Först efter 'Bekräfta avancemang' kan nästa rond genereras. Om ställningen ändras under tiden laddas förhandsvisningen om och måste bekräftas igen.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Lika poäng vid gränsen",
          "content": "Tre konfigurerbara policyer: 'särskiljningen avgör' (standard – om alla särskiljningar också är lika väljer du kvalificeringarna själv), 'playoff' (ett slutspelssteg infogas) och 'alla oavgjort deltagare går vidare' (turneringsträdet är fylld med frironder upp till nästa potens av två). Deltagare som dragit sig ur går aldrig vidare; nästa aktiva deltagare flyttar upp och dialogen säger det.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Särspelsfaser",
          "content": "Ett slutspel mellan exakt två deltagare genereras som en utslagsfas och faller därför in i den konfigurerade särspelskedjan för utslagsspel om den lottas; tre eller fler deltagare spelar en enda round-robin. Kvalificeringar som redan är avgjorda skrivs in i nästa steg omedelbart, och slutspelsvinnarna läggs till senare. Om flera grupper har lika poäng vid sin egen gräns samtidigt är endast manuellt val möjligt; lagslutspel fungerar med exakt två lag.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Manuellt val, återöppning, revisionsspår",
          "content": "Du kan också ställa in kvalificeringarna för hand i dialogrutan; ett val som avviker från den beräknade ordningen bekräftas ännu en gång och registreras med ditt namn. 'Reopen stage' ångrar en stängning — de bekräftade kvalificeringarna kasseras och nästa fas förlorar sin spellista. Det fungerar bara medan nästa steg (eller ett infogat slutspel) inte har några ronder ännu. Båda åtgärderna visas i aktivitetsloggen som 'stadiet stängt' / 'stadiet öppnat igen'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Placeringsrond",
          "content": "En placeringsgrupp spelar ut varje plats istället för bara vinnaren: förlorare fortsätter att spela om de lägre platserna, ronderna är märkta med \"placeringsomgång n\" och de individuella matcherna läses som \"match för plats 5\". Det behöver ett tvåkraftigt fält — i byggaren väljer du mellan \"block with byes\" och \"reject and report\". Frironder går till de högst seedade."
        },
        {
          "title": "Fasvyer, slutställning och export",
          "content": "Den offentliga turneringssidan, lottningarna och korstabellen får alla en rad med fasflikar; en utslagsfas visar turneringsträdet istället för en korstabell. Efter att det sista steget är klart, slår fliken 'Slutlig rankning' samman varje steg: den som fick ytterligare rankningar före alla som eliminerats tidigare. Excel-exporten skriver ett ark per steg plus ett övergripande ark (med en partiell ställningsbanner medan turneringen fortfarande pågår). TRF16 kan bara bära en fas per fil, så turneringsöversikten visar en TRF-knapp per exporterbar fas (endast schweiziska och round-robin-steg – inga utslags-, placerings- eller slutspelssteg). DWZ-exporten täcker däremot hela turneringen över alla faser.",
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
      "title": "Utslagsvarianter: dubbel utslagning och särspel",
      "icon": "🌳",
      "items": [
        {
          "title": "Enkel och dubbel utslagning",
          "content": "Under 'Knockoutinställningar' väljer du format för turneringsträdet: enkel eller dubbel eliminering. I dubbel eliminering faller en förlorare från vinnargruppen till förlorargruppen och är ute först efter ett andra nederlag; förlorare i en vinnarrunda möter vinnarna i den matchande förloraromgången så det blir ingen omedelbar rematch. Dubbel eliminering är ännu inte tillgänglig för utslagsturneringar för lag – inställningen kan sparas, men generering av rond 1 avvisas då.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Läge för stora finalen",
          "content": "Endast dubbeleliminering: med 'enkel final (ingen återställning)' vinner vinnaren av den stora finalen turneringen även när han kommer från förlorarna. Med 'bracket reset (fair double final)' schemaläggs ett spel med enkel återställning om spelaren från förlorarsidan vinner den första stora finalen — då har båda exakt ett nederlag. En lottad storfinal måste alltid avgöras manuellt.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Särspelsregel för oavgjorda matcher",
          "content": "Fyra lägen: 'manuell' (domaren utser vinnaren), 'endast armageddon', 'blitz-slutspel → armageddon' och 'FIDE-kedjan: snabb → blitz → armageddon'. Snabb- och blitzsärspelen är två partier vardera, armageddon är ett. Armageddon är asymmetrisk: Vit måste vinna, oavgjort räknas som en svart vinst - varför kedjan alltid slutar där. Tidskontroller för snabb, blitz och armageddon (vit/svart) konfigureras vid sidan av.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Hur en särspelsrond går till",
          "content": "När du genererar nästa rond, skapar systemet en separat särspelsrond endast för de oavgjorda matcherna – som bara innehåller de berörda paren och märkt med dess stadium (snabbt slutspel, blitz-slutspel, armageddon). Spela den ronden och generera sedan nästa rond igen. För lag spelar snabb och blixt om alla brädor medan armageddon endast är bräda 1, med oavgjort odds till bortalaget."
        },
        {
          "title": "Avgöra oavgjorda matcher manuellt",
          "content": "I \"manuellt\" läge – eller när kedjan är slut – rapporterar systemet att minst en match slutade oavgjort. Dialogrutan \"Lös oavgjorda utslagsmatcher\" låter dig välja en vinnare per match och generera nästa rond därifrån. Beslutet granskas och kan skrivas över genom att välja igen."
        },
        {
          "title": "Vad som låses efter rond 1",
          "content": "Så snart rond 1 är parad, låses format för turneringsträdet, spel per match och seedningsmetod (HTTP 409); särspelsregeln och dess tidskontroller förblir redigerbara. Den manuella seedningsredigeraren för dra och släpp är endast tillgänglig för individuella utslagsturneringar med seedningsmetoden \"manuell\" och före den första ronden. Inuti en flerstegspipeline seedar en utslagsfas sina kvalificeringar från övergången, så turneringens seedningsmetod gäller inte där.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Vyer och rondbeteckningar",
          "content": "På lottningssidan kan du växla mellan turneringsträd och rondlista; i dubbel eliminering renderas vinnargruppen, förlorargruppen och den stora finalen separat. Den offentliga turneringsträdet finns på /public/tournaments/<slug>/bracket. Rondbeteckningar härleds: final, semifinal, kvartsfinal, annars \"rond 32/16/...\", plus \"förlorare R n\", \"stor final\", \"stor final (återställning)\" och \"match om 3:e plats\"."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lista, förhandsvisning och rapportfil",
      "icon": "🧾",
      "items": [
        {
          "title": "Varifrån kommer DWZ-listan",
          "content": "DWZ-listan laddas inte upp utan synkroniseras automatiskt via REST-gränssnittet på det tyska förbundets ratingportal. På /rating-lists visas DWZ-listan med dess giltighetstid, spelarantal och importdatum; Uppladdnings- och återsynkroniseringsknapparna där gäller endast FIDE-listorna.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Daglig synkronisering",
          "content": "DWZ-synkroniseringen körs dagligen kl. 03:00 och vid serverstart om den befintliga listan är äldre än sju dagar. Om ratingportalens data inte har ändrats sedan den senaste importen, hoppas importen över — en lista som ser \"inte uppdaterad\" ut är vanligtvis korrekt snarare än trasig. En påtvingad återimport är endast tillgänglig via admin jobbutlösaren. Varje körning producerar ett jobbinlägg; DWZ- och FIDE-importer låser varandra så att servern aldrig genomför två stora importer samtidigt.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "DWZ-förhandsvisning i en turnering",
          "content": "Kolumnen 'DWZ preview' uppskattar den nya DWZ efter varje rond enligt de tyska ratingbestämmelserna (utvecklingskoefficient med ungdomsacceleration under 20 och inbromsning under DWZ 1300 på en negativ poäng). Förluster och frironder ignoreras. Oklassade spelare får bara en första DWZ efter minst fem matcher mot ratade motståndare. Grunden är det rating som frystes vid turneringens start. Förhandsvisningen är uttryckligen inofficiell — förbundets egen utvärdering är auktoritativ.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ-indexet har betydelse",
          "content": "En DWZ visas som 'rating - index' (t.ex. 1900 - 65). Indexet begränsar hur långt en rating kan flyttas och kommer automatiskt från DWZ-listan. För en handskriven spelare utan ett index använder förhandsgranskningen kepsen för etablerade spelare snarare än den mycket snäva nybörjarmössan. En DWZ på 0 betyder \"ingen nationell rating\" - förbundsmedlemmar utan en DWZ visas på det sättet i listan."
        },
        {
          "title": "Skapa DWZ-rapportfilen",
          "content": "'Exportera DWZ' i turneringsöversikten producerar XML-filen för ratingportalen (schema DSB_DWZ_TournamentReport 2.5), för varje turneringstyp. Endast genomförda ronder ingår; särspelsronder i utslagsturneringar (snabb, blitz, armageddon) är uteslutna, medan särspelsfaser ingår. Lagmatcher rapporteras bord för bord som individuella partier. Turneringsidentifieraren förblir stabil över upprepade exporter så att korrigeringar kan matchas.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Vad exporten kräver",
          "content": "Om obligatoriska uppgifter saknas avbryts exporten med en konkret lista över defekter istället för att producera en oanvändbar fil: plats, tidskontroll, startdatum, ett giltigt antal ronder, minst två deltagare, minst ett ratingberättigat spel, plus ett födelseår och en unik startrankning för varje spelare. Meddelandet namnger de berörda spelarna — fyll i uppgifterna och exportera igen.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Offentlig spelarsökning i förbundets lista",
          "content": "Att söka i DWZ-listan fungerar även utan inloggning (självregistrering, spelarsökning): minst två tecken, begränsat till 30 förfrågningar per IP per minut. En förbundsspelare har ett rekord per klubb – den aktiva är auktoritativ och bestämmer vilken klubb som visas."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Guide och expertläge",
      "icon": "🧭",
      "items": [
        {
          "title": "Steg-för-steg-guide",
          "content": "Nya turneringar skapas på /tournaments/new i fem steg: typ, grunderna, format & ronder, poäng & rating, granska & skapa. Genom att välja \"Multi-stage\"-kortet på typsteget läggs steg-pipeline-steget till. Granskningssteget visar exakt vad som kommer att sparas.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Förslag på antal ronder",
          "content": "Ange det förväntade antalet spelare och guiden föreslår ett antal ronder (t.ex. 5 ronder upp till 8 spelare, 7 upp till 32, 9 upp till 64). Figuren är rådgivande och lagras inte. För round-robin och utslagsturneringar härleds antalet ronder från spelarlistan ändå."
        },
        {
          "title": "Expertläge",
          "content": "'Byt till expertläge' öppnar /tournaments/new/expert med samma form som turneringsinställningarna — varje flik på en skärm, utan steg-för-steg-vägledning. Den sparar genom samma väg, så resultatet är identiskt.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Livesändning av partier",
      "icon": "🎥",
      "items": [
        {
          "title": "Tre källsorter",
          "content": "Fliken 'Broadcast' är där du ställer in en livekälla: 'PGN URL' (en kontinuerligt uppdaterad PGN-fil som publicerats av DGT LiveChess, LiveChess Cloud eller Lichess broadcasts), 'PGN upload' (en fil upp till 2 MB; återuppladdning ersätter de tidigare spelen) eller 'DGT LiveChess' (en direkt anslutning till 'Test-anslutningen' Chess-servern på en 'Test-anslutningen'-servern). Avfrågningsintervallet är konfigurerbart.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relä för molninstallationer",
          "content": "Om OpenPairing körs i molnet kan den inte nå lokalnätverket. Kör i så fall det medföljande reläskriptet (scripts/broadcast-relay.ts) på turneringens bärbara dator med LiveChess-adressen, intags-URL och token som visades när källan skapades; det pressar spelen utåt.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Koppla partier till lottningen",
          "content": "Spel matchas till lottningar i denna ordning: en manuell mappning, sedan brädnumret från PGN (med en konfigurerbar brädnummerförskjutning) och slutligen namnmatchning. Om det förblir tvetydigt flaggas spelet som oöverträffat och aldrig gissat - du tilldelar det själv i dialogrutan.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Resultat från sändningen",
          "content": "Alternativt kan sändningen föreslå resultat. Förslagen hamnar i samma kö som spelarbidrag och tillämpas aldrig automatiskt – godkännandet stannar hos dig.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Offentlig partisida",
          "content": "Åskådare tittar på brädorna på /public/tournaments/<slug>/games: diagram, klockor, resultat och en spelvisare för att gå igenom dragen; livespel sorteras först och sidan uppdateras av sig själv. PGN för en rond eller för hela turneringen kan laddas ner. Chess960-spel är korrekt tolkade.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Bilder, foton och turneringstext",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner & fotogalleri",
          "content": "Fliken 'Media' är där du laddar upp en banner för toppen av den offentliga turneringssidan och upp till 20 gallerifoton (5 MB vardera, JPEG/PNG/WebP; de ändras storlek på serversidan och lagras som WebP). Ordna om dem genom att dra; bildtexter är valfria.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Godkänna spelarfoton",
          "content": "Spelare kan bidra med sina egna bilder via portalen. De visas först efter ditt godkännande under \"väntar på godkännande\"; endast godkända galleribilder är någonsin offentliga. Bildtexter tas bort från HTML-serversidan.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Turneringsbeskrivning",
          "content": "Fliken 'Beskrivning' innehåller en redigerare för rik text (rubriker, listor, citat, länkar, tabeller) för turneringstext i fritt format som visas på den offentliga sidan. Texten kan underhållas på både tyska och engelska."
        },
        {
          "title": "Importera en befintlig inbjudan",
          "content": "Istället för att skriva om, ladda upp ett befintligt meddelande som.docx,.odt,.pdf eller.rtf (max. 10 MB). Texten konverteras och förblir redigerbar i editorn; bilder överförs inte. Kontrollera det innan du sparar - importen ersätter den aktuella texten.",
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
      "title": "Aktivitetslogg och resultattvister",
      "icon": "📜",
      "items": [
        {
          "title": "Turneringshistorik",
          "content": "Fliken 'Aktivitet' registrerar varje förändring av turneringen — från generering av lottning via resultatkorrigeringar till att avsluta en fas. Filtrera efter svårighetsgrad (info, meddelande, kritisk), aktör (domare, system, spelare i portalen), enhet och tidsintervall; varje post expanderar till en före/efter jämförelse. Ägaren kan exportera loggen som CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Offentlig historik",
          "content": "En delmängd av evenemangen visas också på /public/tournaments/<slug>/activity. Personliga fält (e-post, telefon, födelsedatum, adress, medlemskap och FIDE-nummer) tas bort och interna evenemang förblir privata helt och hållet.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Resultattvister",
          "content": "När en spelare utmanar ett bekräftat resultat skapas en tvist. /tournaments/<id>/disputes listar varje fall med rond, spelare, påstådda resultat, orsak och status (väntande, löst, avvisat). Sidan är för närvarande inte länkad från flikremsan och öppnas via dess adress. Att lösa en tvist kan medföra ett korrigerat resultat – det skrivs tillbaka i lottningen, brädresultatet och ronden och granskas.",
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
      "title": "Säkerhetskopiering, återställning och import",
      "icon": "💾",
      "items": [
        {
          "title": "Automatiska återställningspunkter",
          "content": "Innan riskfyllda operationer tar systemet en säkerhetskopia av sig själv. Triggern listas bredvid: lottning, lottning återskapad, lottning redigerad, resultat åsidosatt, rundradering, bulkspelareimport, typkonvertering, före återställning – plus \"manual\" för poäng du skapar själv.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Återställa och ladda ner",
          "content": "På fliken \"Säkerhetskopiering\" kan varje punkt laddas ner, raderas eller återställas. Återställning ersätter alla aktuella turneringsdata med backupens data — dialogen anger att detta inte kan ångras, och en \"före återställning\"-punkt tas automatiskt först."
        },
        {
          "title": "Skapa en turnering från en säkerhetskopia",
          "content": "Turneringslistan erbjuder \"Importera säkerhetskopia\": en JSON-backupfil blir en ny turnering — användbar för att ta över en turnering från en annan installation eller göra en arkiverad händelse läsbar igen.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Importera från en TRF-URL",
          "content": "\"Importera från URL\" hämtar en FIDE TRF-fil direkt från en offentlig adress (t.ex. en Lichess Swiss TRF-export eller en länk producerad av SwissChess, JaVaFo eller bbpPairings) och skapar en ny turnering med spelare, ronder och resultat. Endast TRF-filer accepteras; interna adresser är blockerade och storlek och varaktighet är begränsade.",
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
          "title": "Aktivera det och välja läge",
          "content": "Omkopplaren 'Chess960 (Fischer Random)' gör att varje spel börjar från oavgjort position; lottning, färger och rating är oförändrade. Positionsläget avgör hur ofta en ny position dras: en position för hela turneringen, en per rond (det vanliga valet) eller en per spel/bräde.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Positionsnummer",
          "content": "Positioner identifieras med deras Scharnagl-nummer 0 till 959; nummer 518 är den klassiska startpositionen. För läget 'en position för hela turneringen' kan du fästa ett fast nummer; lämnar fältet tomt dras slumpmässigt när rond 1 genereras."
        },
        {
          "title": "Ändra och lotta om",
          "content": "'Ändra position' låter dig ställa in ett annat nummer för en rond eller ett enskilt parti, ange ett giltigt Chess960 FEN, dra om eller dra om varje parti i en rond; FEN kan kopieras för tavlor och displayer. Själva Chess960-omkopplaren låses när rond 1 har parats – positionerna per rond förblir ändringsbara.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Fler verktyg för turneringsdagen",
      "icon": "🧰",
      "items": [
        {
          "title": "Läsa andra domares turneringar",
          "content": "Som domare kan du läsa alla turneringar på plattformen — översikt, spelare, lag, lottningar, tabellställningar, rapporter och inställningarna som en yta för visning, plus TRF, DWZ och Excel dataexport. Områden med personlig eller känslig data förblir dolda: aktivitetslogg, samarbetslista, säkerhetskopior, registreringar, incheckningar, media och tvister. Du kan inte ändra någonting - det kräver ägande eller ett samarbete.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Incheckningsöversikt och QR",
          "content": "När incheckning är aktiverad, räknar instrumentpanelen incheckade, väntande och totalt antal spelare och visar metoden per inträde. \"Skanna QR-kod\" checkar in spelare via kameran (koderna är signerade och verifierade på serversidan). \"Markera frånvarande inaktiva\" flaggar alla spelare som inte har checkat in som inaktiva på en gång, så att de inte är parade.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Checklista före lottning",
          "content": "På lottningssidan öppnar \"Checklista\" en översikt per spelare med poäng, färghistorik över alla ronder, tidigare motståndare inklusive deras poäng och flytstatus (flyttade upp eller ner). Detta är den klassiska kontrollen innan en sammankoppling publiceras.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Fylla i schemat automatiskt",
          "content": "På fliken \"Schema\" härleder \"Autofyll\" varje ronddatum från startdatum, starttid och intervall (dagligen, varannan dag, veckovis eller ett ledigt antal timmar). Enskilda datum kan skrivas över i efterhand; \"Rensa\" återställer allt."
        },
        {
          "title": "Flytta spelare till en syskonturnering",
          "content": "Om någon registrerat sig i fel sektion, överför 'Move' dem till en annan turnering i samma evenemang. Det fungerar bara medan ingen av turneringarna har startat en rond; startrankning, brädtilldelning och det frusna startratingen räknas om i destinationen och flytten granskas.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Kontroller före rond 1 och hjälpmedel",
      "icon": "⚠️",
      "items": [
        {
          "title": "Sorteringsvarning före rond 1",
          "content": "Innan rond 1 är parad kontrollerar systemet om deltagarna sorteras efter rating (och för lag är bordsordningen korrekt). Om inte, listar en varning de drabbade spelarna eller brädorna - och en hörbar skål också bränder, så cue är inte förlorad om dialogen missas. Du kan para ändå eller fixa sorten först.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Inbyggd hjälp i inställningarna",
          "content": "Konfigurationsskärmarna för särskiljningar, kategorier och priser bär korta inline förklaringar av varje term. Sällan använda alternativ behöver inte längre vända tillbaka till handboken.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Särskiljning med två decimaler",
          "content": "Särskiljningsvärden görs konsekvent med två decimaler (t.ex. 12,50 i stället för 12,5). Detta undviker förvirring med poäng och matchar DSB-stil rapportutgång."
        },
        {
          "title": "Anmälan endast med inbjudan",
          "content": "I turneringsinställningar kan du flagga evenemanget som inbjudan endast. Systemet genererar ett hemligt registreringstoken; registreringssidan är endast tillgänglig via token URL. Turneringen är offentligt synlig men deltagandet styrs.",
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
      "title": "Översikt över adminpanelen",
      "icon": "🛡️",
      "items": [
        {
          "title": "Tillgång via /admin",
          "content": "Användare med ADMIN eller SUPER ADMIN-rollen får en dedikerad sektion under /admin med tre flikar: jobb, system och användare. ARBITER, PLAYER och VIEWER-roller kan inte komma in och omdirigeras till /turneringar (eller /me för PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Roller & behörigheter",
          "content": "Fem roller, lägst till högsta tillträde: VIEWER (reserverad för en framtida beviljad av domaren roll endast; kan inte tilldelas i denna release). PLAYER (egen spelare data + läsåtkomst; kan hålla flera länkade spelare rader på uppdrag av barn eller praktikanter). ARBITER (egna turneringar + accepterade samarbeten). ADMIN (alla turneringar/evenemang/rating-listor, användarhantering för icke-admin-tier-roller). SUPER ADMIN (allt ovan, plus att främja andra i administratören, tillgång till /api / admin / system och destruktiva jobb som backup-purge). Endast en befintlig SUPER ADMIN kan bevilja ADMIN eller SUPER ADMIN.",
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
      "title": "Logga in som annan användare",
      "icon": "🎭",
      "items": [
        {
          "title": "Logga in som en annan användare",
          "content": "Från fliken Användare kan en ADMIN personifiera en annan användare - användbar för stöd och reproducera rapporterade problem. Den ursprungliga administratören förblir länkad i bakgrunden.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner och säkerhet",
          "content": "Medan impersonation är aktiv, visar varje sida en banner med den opersonerade användarens namn och den ursprungliga adminens namn. Banderollen sitter i normalt dokumentflöde (inte klibbig), så det överlappar inte med navbar."
        },
        {
          "title": "Avsluta inloggning som annan användare",
          "content": "POST/api/auth/end-impersonation avslutar sessionen och återställer det ursprungliga kontot. Anonyma anropare får 401, autentiserade anropare utan aktiv imitation får 400 - rena statuskoder för övervakning.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Användarhantering",
      "icon": "👤",
      "items": [
        {
          "title": "Lista & Skapa användare",
          "content": "Fliken Användare listar varje konto med e-post, roll och skapandedatum. \"Skapa nya\" bestämmelser en användare med ett tillfälligt lösenord - det lösenordet visas en gång."
        },
        {
          "title": "Ändra roll",
          "content": "Ett klick ändrar en användares roll. Bootstrap system admin skyddas mot oavsiktlig demotion - det kan inte nedgraderas till ARBITER eller PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Återställ lösenord",
          "content": "Återställ lösenord genererar ett nytt tillfälligt lösenord för användaren. Användaren uppmanas att ändra den på nästa inloggning."
        },
        {
          "title": "Ta bort användare",
          "content": "Ta bort en användarkaskader genom sina turneringar per schemat; det bör göras medvetet."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Jobb och manuella utlösare",
      "icon": "⚙️",
      "items": [
        {
          "title": "Kör jobb",
          "content": "Från fliken Jobs kan du manuellt utlösa tre bakgrundsjobb: DWZ sync (återimportera ratinglistan), DB backup (PostgreSQL dump) och backup purge (ta bort gamla säkerhetskopior per lagringspolicy). Varje start registrerar en JobRun rad.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Liveutdata (SSE)",
          "content": "Medan ett jobb kör sina utgångsströmmar till webbläsaren via Server-Sent Events. Du ser framsteg, fel och slutstatus utan att ladda om."
        },
        {
          "title": "Jobbhistorik",
          "content": "JobRuns kvarstår med start / slut tidsstämplar, varaktighet, exit status och en utgångsnippet. Använd historien för att verifiera, t.ex. igår kvälls backup-krona lyckades faktiskt."
        },
        {
          "title": "Tvingad omsynkning av DWZ",
          "content": "Den manuella DWZ trigger ignorerar caching heuristics och återimporterar DSB-listan helt. Användbar när stale data dröjer efter en lista förändring.",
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
          "title": "Databas och migreringar",
          "content": "fliken System sondar DB-anslutningen och visar den senaste tillämpade Prisma migration. Hjälpa till att bekräfta att alla löpande pods/containers finns på samma schema."
        },
        {
          "title": "Cron-status",
          "content": "För varje inbyggd cron (DWZ sync, backup, backup purge, daglig sammanfattning) tidsstämpeln för den sista framgångsrika körningen visas. En saknad post innebär att jobbet inte körs eller är inaktiverat."
        },
        {
          "title": "Miljövariabler",
          "content": "Kritiska avundsvariabler (DATABASE URL, NEXTAUTH URL, SMTP *, ADMIN NOTIFICATION EMAIL, etc.) är listade med deras närvarostatus - värden visas inte, bara \"uppsättning\" / \"saknad\". Låt dig upptäcka konfigurationsluckor utan att läcka hemligheter.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Körtidsinformation",
          "content": "Nodversion, servertid och behållarens Node Heap cap (1536 MB) visas. Capen är avsiktlig: den ytor out-of-memory situationer innan kärnan OOM-killer avslutar processen."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Felaviseringar",
      "icon": "📧",
      "items": [
        {
          "title": "Mottagare",
          "content": "Den som är konfigurerad i ADMIN NOTIFICATION EMAIL tar emot kritiskt förekommande e-postmeddelanden. Om det är osett, är varningar tyst tappade - ange det."
        },
        {
          "title": "Vad utlöser en varning",
          "content": "Varningar brand på: HTTP 5xx svar, övervakade 4xx-koder (403/409/413), misslyckad import (rating lists, TRF), misslyckade säkerhetskopior, uncaught undantag och OOM aborter.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplicering",
          "content": "Identiska fel koalesceras över ett glidfönster (fingerprint + kategori) så en 5xx storm genererar inte hundratals e-postmeddelanden. Fönsterlängden är konfigurerbar via ADMIN NOTIFICATION DEDUP MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "En separat Docker-behållare tittar på appbehållarens loggar för OOM/abort-mönster och e-post admin även om appprocessen inte längre är funktionell. Du håller dig informerad över hårda kraschar.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Daglig sammanfattning",
          "content": "Alternativt skickar en krona en daglig smältning av varje varning från den senaste 24 h - inklusive de som undertrycks av deduplicering. Användbart för att upptäcka saker som flög under radarn.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Kataloger, rankningar & revisionslogg",
      "icon": "🗂️",
      "items": [
        {
          "title": "Ytterligare adminflikar",
          "content": "Förutom jobb, system och användare finns fliken 'Klubbar' och — endast för SUPER_ADMIN — 'Revisionslogg'. Granskningsloggen listar användarhändelser (skapade, uppdaterade, ändrade roller, raderade, efterliknade, lösenordsåterställning) och ändringar av systeminställningar med tidsstämpel, aktör och påverkat konto, 50 poster per sida.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Bygga om klubbkatalogen och rankingen",
          "content": "Den offentliga klubbkatalogen och spelarrankingen härleds från ratinglistorna och byggs om efter varje lyckad DWZ- eller FIDE-import (jobbtyperna 'ombyggnad av klubbkatalog' och 'ombyggnad av ranking'). En misslyckad ombyggnad lämnar själva importen giltig; återuppbyggnaden kan också utlösas för hand, och allt som saknas fångas upp vid serverstart.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Klubbkoordinater",
          "content": "Fliken \"Klubbar\" är där koordinaterna för klubbkartan upprätthålls; en buntad platskatalog fyller i saknade platser automatiskt. Klubbar som inte längre förekommer i någon lista nollställs snarare än raderas, så koordinater som angetts en gång bevaras.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Import av ratinglistor (idempotent)",
      "icon": "🔁",
      "items": [
        {
          "title": "Återuppta efter delvis fel",
          "content": "Om en rating-list import dör delvis genom (t.ex. nätverk hicka), återupptar nästa körning varifrån den slutade snarare än att börja om. Genomföras via partiella unika index (pkz för DWZ, fideId för FIDE) och skipDuplicates."
        },
        {
          "title": "Atomiskt byte",
          "content": "Re-uploading en lista torkar inte först den gamla tabellen - sökningen stannar tillgänglig under hela importen. Först i slutet byter systemet atomiskt till den nya listan, så det finns inget tomt sökfönster.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Deldata dold",
          "content": "En import som inte har slutförts ännu inte exponeras i den offentliga sökningen. Spelare ser aldrig en \"halvbelastad\" lista mitten av importen."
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
          "title": "Vad MCP-servern erbjuder",
          "content": "OpenPairing kör en server för Model Context Protocol på /api/mcp (Streamable HTTP), så att AI-assistenter som Claude kan slå upp schackdata direkt. Inget konto behövs för de publika verktygen: publicerade turneringar med ställningar, lottningar, korstabeller, slutspelsträd, spelscheman och partier i PGN, spelarsökning och ratinghistorik för DWZ/FIDE, klubbar, rankningar och det äldre DWZ-arkivet.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Konfigurationsfil för HTTP-klienter",
          "content": "Klienter som accepterar fjärranslutna MCP-servrar i en JSON-konfiguration med mcpServers (till exempel Cursor) behöver bara den här posten, inget konto krävs. I Claude Desktop eller på claude.ai lägger du i stället till adressen ovan som en anpassad koppling (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (kommandoraden)",
          "content": "Kör det här kommandot i ditt projekt för att registrera servern i Claude Code; lägg till --scope user för att göra den tillgänglig i alla projekt. Inne i Claude Code visar /mcp om anslutningen fungerar.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klienter med enbart stdio",
          "content": "Klienter som bara kan starta lokala program (stdio), till exempel claude_desktop_config.json i Claude Desktop, ansluter via bryggan mcp-remote. Den kräver Node.js; npx laddar ner den vid första starten.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Domare och administratörer: personlig API-token",
          "content": "Med en personlig API-token, som skickas som Authorization-header, får domare och administratörer hela katalogen: turneringsinställningar, spelare, ronder, resultat, exporter och administration. Tokenen kan göra det som din roll tillåter, antingen endast läsning eller läsning och skrivning; oåterkalleliga åtgärder som att radera eller återställa kräver dessutom den separata flaggan 'Allow destructive actions' (tillåt destruktiva åtgärder). Lägg till ?profile=lean (90 verktyg), core (154, standard) eller full (187) i URL:en för att välja verktygsuppsättning.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Skapa en API-token", "url": API_TOKENS_URL }
        },
        {
          "title": "Token i Claude Code och stdio-klienter",
          "content": "I Claude Code skickar du tokenen med --header som visas. För mcp-remote lägger du till \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" i args och sätter OPENPAIRING_AUTH till \"Bearer opk_…\" under env, vilket håller tokenen borta från processlistor.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Projektstruktur och konventioner",
      "icon": "📁",
      "items": [
        {
          "title": "Kataloger",
          "content": "src/app/ (Next.js App Router), src/lib/ (business logic), src/components/ (UI), prisma/ (schema, migrationer, frö), e2e/ (Playwright tester + fixturer), bin/ (externa parbinärer). Path alias '@/' pekar på 'src/'."
        },
        {
          "title": "Läs CLAUDE.md och AGENTS.md",
          "content": "Båda filerna på repo root cover-projektreglerna. De flaggar att Next.js 16 har brytande förändringar - konsultera node modules/next/dist/docs/ innan du skriver ny ramkod."
        },
        {
          "title": "Teknikstack",
          "content": "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, Shadcn/ui (Base UI), Vitest, bbpPairings v6 (external)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM-skript",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (utvecklingsserver på localhost:3000), npm run build (produktionsbygge), npm run lint (ESLint), npm test (Vitest en gång), npm run test:watch (Vitest i bevakningsläge)."
        },
        {
          "title": "Hämta externa binärfiler",
          "content": "npm run install-bbp laddar ned bbpPairings-programmet till ./bin/. npm run install-javafo hämtar det alternativa JaVaFo-programmet. Utan dem misslyckas lottningen enligt schweizersystemet."
        },
        {
          "title": "Testdata",
          "content": "npm run seed kör prisma/seed.ts och skapar omkring 70 demoturneringar av alla sju turneringstyper (alla statusar) samt ett evenemang och två ratinglistor. Alla har prefixet 'DEMO ' (slugs 'demo-…'); 'TEST '-rader från ett äldre seed städas bort. Offlineversionen läser in samma data från sin tomma turneringslista ('Läs in demoturneringar') och tar bort exakt de data igen."
        },
        {
          "title": "End-to-end-tester",
          "content": "npm run test:e2e startar Playwright-testsviten via ./e2e/run.sh. test:e2e:api kör bara API-drivrutinen, test:e2e:ui bara UI-drivrutinen. Båda använder samma testdata från e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Databas och Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Skapa en migration",
          "content": "npx prisma migrerar dev -namn <namn> genererar en ny migrering från den modifierade prisma/schema. prisma och tillämpa den på dev DB."
        },
        {
          "title": "Generera om klienten",
          "content": "npx prisma genererar uppdateringar den genererade Prisma-klienten. Utgångsväg: src/genererad/prisma - genom konventionen bor kunden där, inte i node moduler."
        },
        {
          "title": "Schemamodeller",
          "content": "Kärnmodeller: Användare, Turnering, Spelare, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Config: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokal Postgres",
          "content": "docker komponera -d startar PostgreSQL 16 container plus backup och OOM-watcher sidovagnar. Caddy-profilen aktiveras endast i \"prod\"."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Tester",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest-konfiguration",
          "content": "vitest.config.ts har globalt aktiverat (ingen beskrivning/det/expect import behövs) och vet alias @/. Inställningsfil: src/test/setup-intl.ts (i18n fixturer)."
        },
        {
          "title": "Kör ett enda test",
          "content": "npx vitest kör src/lib/kategori – hela katalogen. npx vitest kör src/lib/tiebreak/koya.test.ts – en fil. Tester lever i tests / mappar bredvid källan."
        },
        {
          "title": "TRF-fixturer från verkligheten",
          "content": "e2e/fixtures/ har 11 riktiga schweiziska TRF-filer för röktålighet. När du ändrar filformat I/O, testa alltid mot riktiga producentfiler, inte bara handgjorda prover.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh vet \"api\" och \"ui\" förare. Strategimönstret låter samma testfall köras som antingen en HTTP-förfrågan eller via UI - snabb återkoppling och realistisk regression i en svit."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Utbyggnadspunkter",
      "icon": "🧩",
      "items": [
        {
          "title": "Lägga till ett lottningsprogram",
          "content": "Skapa en ny motor som implementerar motorgränssnittet i src/lib/pairing/ och registrera den i fabriksmotorn.ts. Kommunikation är via TRF (trf-writer.ts och output-parser.ts) - Round-Robin använder Berger-bord istället och behöver ingen extern binär."
        },
        {
          "title": "Lägga till en särskiljning",
          "content": "Skriv en ren funktion i src/lib/tiebreak/ med signatur (kontext: TiebreakContext) => nummer[] och registrera den i registry.ts. För lagvarianter speglar det i team-registry.ts/team-calculator.ts. Tester i colocated tests /."
        },
        {
          "title": "Kategorifilter",
          "content": "src/lib/category/ definierar de fyra filtertyperna: AGE (ungdom), AGE_MIN (seniorer), RATING och GRADE (intervall av årskurser). Nya filter följer samma mönster: ren funktion + Zod-schema i src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internationalisering",
      "icon": "🌍",
      "items": [
        {
          "title": "Konfiguration av next-intl",
          "content": "Next-intl med standard locale tyska, cookie-baserade, ingen URL prefix. Översättningar lever i meddelanden/de.json och meddelanden/en.json. Server-side via getTranslations() från next-intl/server."
        },
        {
          "title": "Hjälpsidan är separat",
          "content": "Denna hjälpsida (src/app/help/content.ts) har avsiktligt sina egna bokstavliga (contentDe och contentEn), inte i meddelanden/. Det håller i appen hjälper texter och hjälpöversikten frikopplad - testet src / i18n / tests /tournament-help-keys.test.ts vaktar gränsen."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentering och autentisering",
      "icon": "🔬",
      "items": [
        {
          "title": "Startkrokar för servern",
          "content": "src/instrumentation.ts implementerar Next.js register() (env validering, admin bootstrap, DWZ + backup-purge crons, unhandledRejection/uncaughtException handlers) och onRequestError(), som vidarebefordrar route-handler fel till admin notifier."
        },
        {
          "title": "Autentiseringshjälpare",
          "content": "src/lib/auth-helpers.ts tillhandahåller kravAuth(), kräverTournamentAccess() (ägande + samarbetskontroll) och kräverAdmin() (ADMIN roll). API-rutter bör alltid skyddas av en av dessa hjälpare snarare än ad hoc-kontroller."
        },
        {
          "title": "Adminavisering",
          "content": "src/lib/notify/notify-admin.ts är den centrala punkten för varningar. Den kastar aldrig, deduplicerar med fingeravtryck + kategori + fönster, och är trådbunden via SMTP. Kategorier upprätthålls i src/lib/notify/categories.ts (HTTP 5XX, BACKUP FAILURE, IMPORT FAILURE, UNCAUGHT EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
