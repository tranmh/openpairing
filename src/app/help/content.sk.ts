import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (sk); structure mirrors content.ts.
export const contentSk: HelpContent = {
  "pageTitle": "Pomocník",
  "pageSubtitle": "Vitajte v OpenPairing — systéme na riadenie šachových turnajov. Tu nájdete prehľad všetkých funkcií.",
  "tocTitle": "Obsah",
  "playerSectionTitle": "Pre hráčov, rodičov a trénerov",
  "arbiterSectionTitle": "Pre rozhodcov a riaditeľov turnajov",
  "adminSectionTitle": "Pre správcov",
  "developerSectionTitle": "Pre vývojárov",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Verejná stránka turnaja",
      "icon": "🌐",
      "items": [
        {
          "title": "Živé poradie a rebríčky",
          "content": "Každý uverejnený turnaj má svoju vlastnú verejnú stránku. Aktuálne postoje môžete kedykoľvek zobraziť s bodmi a skóre prestávok bez nutnosti prihlásiť sa."
        },
        {
          "title": "Párovanie",
          "content": "Stránka spárovania zobrazuje aktuálne a minulé kolá, kto hrá, kto, čísla šachovníc a výsledky."
        },
        {
          "title": "Krížová tabuľka",
          "content": "Krížová tabuľka zobrazuje všetky individuálne výsledky medzi hráčmi na prvý pohľad. Zvlášť užitočné pre turnaje round-robin."
        },
        {
          "title": "Zoznam hráčov",
          "content": "Kompletný zoznam všetkých registrovaných hráčov s ich ratingmi (Elo, DWZ) a členstvo v klube."
        },
        {
          "title": "Podujatia a sesterské turnaje",
          "content": "Viaceré turnaje je možné zoskupiť do jedného podujatia (napr. Open + U18 + Seniori na ten istý víkend, alebo Standard + Blitz na tom istom festivale). Návšteva /verejné/podujatia/[slug] pre zdieľané centrum s prehľadom a odkazmi na každú podturnaj. Na každej stránke turnaja, pilulku nad navigačné zoznamy sesterské turnaje",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Upozornenia na nové kolá",
          "content": "Na verejnej stránke turnaja ťuknite na „Upozorniť ma“, povoľte upozornenia, vyhľadajte svoje meno (alebo štartové číslo) a uložte — bez účtu, bez e-mailu. Môžete vybrať až 20 hráčov na turnaj (napr. ako rodič alebo tréner), v turnajoch družstiev aj družstvá, alebo „Celý turnaj“. Hneď po uložení príde potvrdenie; ak nepríde, vaše zariadenie blokuje upozornenia. Hneď ako rozhodca spáruje kolo, dostanete za každého hráča jedno upozornenie so šachovnicou, farbou a súperom (alebo „voľno“); pri družstvách zápas a — keď je zadaná zostava — šachovnicu a farbu. Ak rozhodca párovanie zmení, upozornenie „zmena“ nahradí predchádzajúce, ale iba pre dotknutých hráčov; ak sa kolo vymaže, príde správa, že párovanie bolo stiahnuté. V turnajoch každý s každým príde prvé kolo hneď, každé ďalšie, keď je predchádzajúce kolo dohrané. Výsledky a poradie sa neposielajú; upozornenie staršie ako 2 hodiny sa zahodí.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Upozornenia: iPhone, zastavenie, pre každé zariadenie",
          "content": "Na iPhone a iPade (iOS 16.4 alebo novší) fungujú upozornenia iba pre stránky na ploche: v Safari ťuknite na Zdieľať, zvoľte „Pridať na plochu“, otvorte novú ikonu a ťuknite tam na „Upozorniť ma“. Ak chcete upozornenia zastaviť, znova otvorte „Upozorniť ma“ a odstráňte mená alebo zvoľte „Zastaviť všetky upozornenia“; upozornenia môžete zablokovať aj v prehliadači. Všetko sa samo skončí 14 dní po turnaji. Výber platí iba pre zariadenie, na ktorom ste ho uložili — na druhom telefóne si ho nastavte tam. Ak rozhodca obnoví zálohu turnaja, výbery sa stratia a musíte ich uložiť znova.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Zobrazenie kiosku v hracej sále",
      "icon": "📺",
      "items": [
        {
          "title": "Čo je to kiosk?",
          "content": "Kiosk je bezchromozómový celoobrazový pohľad na televízory alebo projektory v herni. Automaticky strieda párovanie, poradie, najnovšie výsledky, krížovú tabuľku, KO pavúky a poradie družstiev. Otvorte priamo /public/kiosk/<slug> alebo nechajte rozhodcu použiť stránku nastavenia.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Nahlásenie výsledku z kiosku",
          "content": "Keď rozhodca povolí zadať výsledok (odoslať = 1 v URL kiosku), môžete ťuknúť na svoje meno, vidieť vaše párovanie a nahlásiť výsledok (biela / Draw / čierna). Podaním sa v prehľade rozhodcu zobrazí označenie \"Pending\" a tam sa schváli.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Externé stránky",
          "content": "Kiosk môže tiež otáčať externé webové stránky (sponzor stránky, rozvrhy, federácie) medzi turnajové pohľady cez iframe. Niektoré stránky blokujú iframe vkladanie"
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Online prihlasovanie",
      "icon": "📝",
      "items": [
        {
          "title": "Samoprihlásenie",
          "content": "Ak riaditeľ turnaja umožnil online registráciu, môžete sa prihlásiť priamo cez stránku verejného turnaja. Zadajte svoje meno, klub a voliteľne vaše FIDE ID alebo národné ratingové číslo."
        },
        {
          "title": "Hľadanie hráča DSB",
          "content": "Počas registrácie si môžete vyhľadať svoje meno v databáze nemeckej šachovej federácie. Vaše DWZ a klubové údaje sú potom automaticky vyplnené.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Stav prihlášky",
          "content": "V závislosti od nastavenia bude Vaša registrácia preskúmaná a schválená riaditeľom turnaja, alebo okamžite prijatá."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portál hráča a účet",
      "icon": "🔑",
      "items": [
        {
          "title": "Prístup cez magický odkaz",
          "content": "Prostredníctvom portálu hráčov si môžete pozrieť svoje osobné údaje o turnaji. Prístup je cez magický odkaz zaslaný na váš e-mail"
        },
        {
          "title": "Osobný prehľad",
          "content": "Na portáli môžete vidieť vaše dvojice, výsledky a aktuálne postavenie. Zostaňte aktuálne počas celého turnaja."
        },
        {
          "title": "Účet hráča (PLAYER)",
          "content": "Registrácia na turnaj automaticky vytvorí bez hesla účet PLAYER. Prihláste sa na / prihláste sa s magickým odkazom na váš e-mail",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — váš prehľad",
          "content": "/mám zoznam každého turnaja, na ktorý ste registrovaní, so živými miestami a vašim ďalším párovaním. Rodičia a školitelia s viacerými registrovanými hráčmi dostanú rozloženie pre viacerých hráčov, ktoré zobrazuje jednu kartu na jedného hráča.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Prihlásenie viacerých hráčov",
          "content": "Rodičia a tréneri môžu zaregistrovať viacero hráčov v jednom toku. Vzťah (seba, dieťa, oddelenie) je zachytený",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Prevedenie dieťaťa do vlastného účtu",
          "content": "Akonáhle dieťa je dosť starý, split tok ich presunie z rodičovského účtu / trénera do svojho vlastného účtu PLAYER. Všetky záznamy hráčov a verejný prenos profilu; audit log zaznamenáva ťah.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Verejný profil hráča",
      "icon": "🪪",
      "items": [
        {
          "title": "Stránka profilu /public/players/…",
          "content": "Každý hráč má verejný profil stránku s kariérou DWZ graf, celoživotné štatistiky (win-rate per rating band, farebná rovnováha, top súpera), a kompletný zoznam turnajov, ktoré hrali."
        },
        {
          "title": "Prevzatie profilu",
          "content": "Netvrdený profil je ľahká stránka iba na čítanie s tlačidlom 'Claim'. Môžete požiadať e-mailom odkaz alebo priamo na mieste konania pomocou walk-in kód vydaný rozhodca.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Odznaky a úspechy",
          "content": "Profily zbierajú odznaky na turnaji (napr. stravný hrdina, premožiteľ obrov, klubové derby) a súhrnné odznaky na všetkých podujatiach."
        },
        {
          "title": "Rozpoznanie vracajúceho sa hráča",
          "content": "Ak sa zaregistrujete s e-mailom, ktorý systém už pozná, rozpozná vás ako vracajúceho sa hráča a surfuje vaše existujúce dáta plus \"claim profil.\""
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Zaujímavosti, pripomienky a správy",
      "icon": "✨",
      "items": [
        {
          "title": "Zaujímavosti a karty na zdieľanie",
          "content": "Akonáhle sú potvrdené významné výsledky, systém vytvára zvýrazňovače (premožiteľ obrov, win pruh, klub derby, hrdina šachovnice) a zdieľateľné OG karty 1200×630 (feed) a 1080×1920 (príbeh).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-maily o zverejnení kola",
          "content": "Keď kolo je publikovaný, dostanete e-mail s vaším párovanie"
        },
        {
          "title": "Pripomienky T-7 / T-1",
          "content": "Cron posiela pripomienky jeden týždeň a jeden deň pred turnajom, takže nikto nezabudne prísť.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Správa o dokončení turnaja",
          "content": "Po skončení podujatia dostanete osobnú správu s Vašimi výsledkami, náhľadom DWZ, konečným umiestnením a každým zvýraznením, ktoré ste získali."
        },
        {
          "title": "Odhlásenie alebo žiadosť o voľno",
          "content": "Z portálu môžete stiahnuť alebo požiadať o apartmán. Žiadosti idú priamo do turnaja riaditeľ.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Spor o výsledok",
          "content": "Ak je potvrdený výsledok chybný, môžete ho spochybňovať z portálu. Rozhodca vidí spor vo svojom prehľade a rozhoduje.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Vaše údaje a práva (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Export údajov",
          "content": "Z portálu si môžete stiahnuť podpísaný JSON súbor obsahujúci všetky vaše uložené dáta",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Vymazanie so 7-dňovou lehotou",
          "content": "Môžete požiadať o vymazanie. Po 7-dňovej dobe odkladu sú dáta anonymizované a závislé záznamy (registrácie, výsledky) sú kaskádové správne",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Prezentácia",
      "icon": "✅",
      "items": [
        {
          "title": "Prezentácia cez QR kód",
          "content": "Ak riaditeľ turnaja povolil prihlásenie, môžete sa prihlásiť na mieste konania prostredníctvom QR kódu. To dáva organizátorom vedieť, kto je prítomný."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Nahlasovanie výsledkov",
      "icon": "📊",
      "items": [
        {
          "title": "Nahlásenie výsledkov",
          "content": "V závislosti od nastavenia turnaja, môžete predložiť výsledok hry sami po hre. Existujú tri režimy:"
        },
        {
          "title": "Režim: schvaľuje rozhodca",
          "content": "Predložíte výsledok a rozhodca recenzie a potvrdzuje to. Kým sa to nepotvrdí, zostáva zachránená ako návrh.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Režim: potvrdzujú obaja",
          "content": "Obaja hráči musia potvrdiť výsledok. Ak sa podania nezhodujú, vznikne spor na vyriešenie rozhodcu.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Režim: priame zadanie",
          "content": "Predložený výsledok je okamžite akceptovaný.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Poradie a pomocné hodnotenia",
      "icon": "🏆",
      "items": [
        {
          "title": "Ako funguje poradie?",
          "content": "Hráči sú najprv zoradené podľa bodov. Keď hráči sú viazané na body, o konečnom poradí rozhodujú pomocné hodnotenia."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz skóre je súčet bodov všetkých vašich súperov. Čím silnejší súperi, tým vyššia je Buchholz. Buchholzstar name Strih 1 kvapky najslabšie súperove skóre.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Berger skóre počíta plné body súpera ste porazili, a polovicu bodov súperov, s ktorými ste remizovali. Zvlášť bežné v turnaji round-robin.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Ďalšie pomocné hodnotenia",
          "content": "OpenPairing podporuje viac ako 25 rôznych systémov viazania, vrátane Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter a mnoho ďalších."
        },
        {
          "title": "Náhľad DWZ (neoficiálny)",
          "content": "Stĺpec 'DWZ preview' zobrazuje odhadované nové nemecké hodnotenie DWZ každého hráča po každom kole na základe dokončených hier. Vykonáva DSB Wertungsordnung (Anhang 1.2: koeficient vývoja s akceleráciou mládeže pre menej ako 20 hráčov a brzdenie hráčov pod 1300 DWZ s negatívnymi výsledkami). Forfeits a byes sú vylúčené. Oficiálne hodnotenie DWZ je stanovené iba na základe hodnotenia OUS, ktoré nie je záväzné. Kliknite na meno hráča v poradí vidieť round-by-round graf.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Aktuálny vs. štartový rating",
          "content": "V dlhých turnajoch (napr. polročné klubové majstrovstvá) sa DWZ alebo Elo môžu meniť medzi kolami. Poradie potom zobrazí ako rating zmrazený na turnaji štart (používa sa na nasadenie a pomocné hodnotenia) a aktuálne live rating, vedľa seba, keď sa líšia. Spárovanie a prestávky v súlade s FIDE pokračujú s použitím štartovacieho hodnotenia; iba displej sleduje živú hodnotu.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Ako čítať krížovú tabuľku",
      "icon": "📋",
      "items": [
        {
          "title": "Čo ukazuje krížová tabuľka?",
          "content": "Krížová tabuľka zobrazuje všetky výsledky medzi hráčmi v matici. Každá bunka obsahuje výsledok proti príslušnému súperovi (1 = výhra, 1⁄2 = žrebovanie, 0 = strata). Je to centrálny prehľad najmä v turnajoch round-robin."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Viacfázové turnaje",
      "icon": "🔗",
      "items": [
        {
          "title": "Kvalifikácia a finále v jednom turnaji",
          "content": "Niektoré turnaje prebiehajú vo viacerých fázach: najprv kvalifikácia (švajčiarske skupiny alebo skupiny systémom každý s každým), potom finálová fáza ako vyraďovací pavúk alebo pavúk o umiestnenie. Stále ide o jediný turnaj s jedinou verejnou adresou — nikdy nemusíte prepínať medzi dvoma stránkami turnaja.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Karty fáz",
          "content": "Pás kariet so zoznamom každej fázy sa nachádza nad umiestnením, párovaním a tabuľkou. Každá fáza má vlastnú tabuľku; čísla kôl prebiehajú priebežne počas celého turnaja. Prepínanie fáz zachová vaše aktuálne zobrazenie a filter kategórií a obnoví iba výber kola. Vyraďovacia fáza nemá krížovú tabuľku – namiesto toho zobrazuje pavúk."
        },
        {
          "title": "Konečné poradie vo všetkých fázach",
          "content": "Po dokončení poslednej fázy sa zobrazí karta „Konečné poradie“. Zlúči všetky fázy do jednej záverečnej tabuľky: kto sa dostal ďalej, skončí pred všetkými, ktorí boli vyradení skôr, a v rámci etapy rozhoduje poradie, ktoré tam bude. Predtým poznámka vysvetľuje, že konečné poradie sa určuje až po poslednej etape.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Play-off a kolo o umiestnenie",
          "content": "Ak sú účastníci bodovo vyrovnaní a v každom pomocnom hodnotení v kvalifikačnom rozdelení, rozhodca môže vložiť play-off – krátku vlastnú fázu, ktorá rozhodne iba o sporných miestach; v páse kariet je to označené ako play-off. V kole o umiestnenie nikto nevypadne: hra pokračuje po prehre, kým sa nehrá o každé miesto.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Rebríčky a štatistiky hráčov",
      "icon": "🧮",
      "items": [
        {
          "title": "Rebríčky podľa DWZ a Elo",
          "content": "/public/players/rankings ponúka rebríčky zostavené z importovaných nemeckých zoznamov DWZ a FIDE, filtrovateľné podľa typu hodnotenia, federácie, štátu, mesta, klubu, vekovej kategórie a pohlavia. Hotové vstupné stránky existujú pre Nemecko, každú spolkovú krajinu, ženy, U8 až U25, seniorov 50+/65+ a Elo štandard/rýchly/blitz. Neaktívni hráči sú štandardne skrytí; prvých 10 000 miest je dosiahnuteľných (50 na stránku).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Hľadač talentov",
          "content": "Vyhľadávač talentov uvádza mladých hráčov s najväčším prírastkom percentilu narodenia za 1, 3, 6 alebo 12 mesiacov – stúpajúce krivky vyčnievajú pred absolútnym hodnotením. Hráči bez dostatočnej histórie hodnotení sa jednoducho neobjavia."
        },
        {
          "title": "Vekovo upravený rating (index talentu)",
          "content": "Vekovo upravený rating je rating hráča mínus medián ratingu všetkých narodených v tom istom roku: pozitívny znamená silnejší ako typický hráč v tomto veku. Zoznam je zoradený podľa vekového percentilu, takže silní juniori nie sú pochovaní pod silnejšími dospelými. Roky narodenia s menej ako 30 hodnotenými hráčmi sú vynechané.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Percentilová mapa",
          "content": "Percentilová mapa zobrazuje pre každý rok narodenia hodnotenie na 5., 10., 25., 50., 75., 90. a 95. percentile – „aký dobrý je dobrý v mojom veku?“. Popisuje hráčov, ktorí dnes existujú, a nie je vyslovene prognózou vývoja hodnotenia s vekom."
        },
        {
          "title": "Podceňovaní hráči",
          "content": "Tento zoznam porovnáva turnajovú výkonnosť na tejto platforme so zverejneným DWZ: turnajový výkon (priemerný rating súperov + 400 × (výhry – prehry) / hry) mínus DWZ, počas 12-mesačného okna, iba štandardná časová kontrola, najmenej 10 hodnotených hier. Prehry, byes a nehodnotení súperi sa nepočítajú.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Rekordy míľnikov",
          "content": "Tabule „najmladšie, ktoré dosiahli 1 200 / 1 400 / 1 600 / 1 800 / 2 000 / 2 200“ ukazujú, kto prekročil hranicu ratingu najskôr. Zachytávanie začalo až v júli 2026, takže tabuľky sa časom zaplnia; vek je odvodený od roku narodenia (zdroje neuvádzajú dátum narodenia) a každý, kto už v čase začiatku zachytávania prekročil prah, je štandardne skrytý.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Odkiaľ pochádzajú čísla",
          "content": "Každý zoznam je odvodený z importovaných zoznamov hodnotení DWZ a FIDE a je prepočítaný po každom importe zoznamu – DWZ denne, kedykoľvek portál hodnotenia dodá zmenené údaje, FIDE mesačne. Toto je neoficiálna prezentácia; smerodajné zostávajú publikácie Nemeckej šachovej federácie a FIDE. Percentily, hodnoty upravené podľa veku a porovnania míľnikov potrebujú aspoň 30 hráčov v roku narodenia, inak zostane pole prázdne. Región a klub pochádzajú z klubového kľúča DWZ, takže hráči len FIDE nemajú žiadny región."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Kluby a celkové štatistiky",
      "icon": "🏛️",
      "items": [
        {
          "title": "Adresár klubov",
          "content": "/public/clubs vám umožňuje vyhľadávať kluby podľa názvu, PSČ alebo mesta a triediť podľa počtu členov, priemerného DWZ, priemerného Elo alebo mena. Každá klubová stránka zobrazuje počet členov, priemery DWZ/Elo a najvyššie hodnotenia, mapu umiestnenia a zoznam členov."
        },
        {
          "title": "Index rozvoja mládeže",
          "content": "Index rozvoja mládeže zoraďuje kluby podľa progresu juniorov a nie podľa sily prvej šachovnice: priemerný percentilový zisk členov U25 za 12 mesiacov, počet zamestnancov U25, počet najlepších 10 % juniorov a medián skóre upraveného podľa veku. Uvedené sú len kluby s dostatkom aktívnych členov U25; čísla pochádzajú zo zoznamu DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Stránka so štatistikami",
          "content": "/public/stats sumarizuje každý importovaný zoznam hodnotení: počet klubov, hráčov s hodnotením DWZ a Elo, dva histogramy rozdelenia ratingu a najlepšie kluby podľa priemerného DWZ a priemerného Elo."
        },
        {
          "title": "Export a tlač",
          "content": "Každý z týchto zoznamov je možné exportovať ako JSON a má svoje vlastné zobrazenie tlače – užitočné pre klubové správy a aplikácie na financovanie mládeže.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Ďalšie funkcie pre hráčov",
      "icon": "✨",
      "items": [
        {
          "title": "Vyraďovacie turnaje",
          "content": "Vyraďovacie turnaje sa zobrazujú ako pavúk. Prehrajte hru a ste mimo (alebo pokles do porazený strane v dvojitej eliminácii). Seedovanie je zvyčajne podľa ratingu. Niektoré akcie tiež zahŕňajú 3. miesto play-off.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Turnaje WAM",
          "content": "WAM (Viennese Equalizing Mode) rozdeľuje hráčov do skupín, ktoré hrajú round-robin medzi sebou. Každá skupina má vlastnú tabuľku. Niektoré akcie WAM sledujú vyraďovaciu fázu medzi víťazmi skupiny.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Prihlasovanie iba na pozvánku",
          "content": "Niektoré turnaje sú označené len ako pozvánky. Registrácia potom funguje iba prostredníctvom odkazu na pozvánky, ktorý vám organizátor pošle osobne. Turnaj je stále verejne viditeľný, ale bez žetónu sa nemôžete zaregistrovať.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Inštalácia aplikácie a offline prístup",
          "content": "OpenPairing je PWA: môžete ho nainštalovať ako aplikáciu zo svojho prehliadača (ikon v paneli adries na ploche, 'Add to Home Screen' na mobile). Verejné stránky turnaja",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Magický odkaz vypršal",
          "content": "Magické odkazy na portál hráčov majú obmedzenú platnosť. Ak váš odkaz už nefunguje, stačí požiadať o nový z portálu"
        },
        {
          "title": "Vhodné pre mobil a tlač",
          "content": "Verejné stránky turnaja sú optimalizované pre smartfóny a odosielajú vyhradený tlačový styleshet, takže poradie a párovanie vyjdú čisto na papieri na mieste konania."
        },
        {
          "title": "Zdieľať namiesto tlače",
          "content": "'Save-Paper' potvrdí dialóg sa zobrazí pred každou tlačou, surfacing the live URL, copy tlačidlo, a QR kód: diváci skenovať na svojom telefóne a vidia poradie, párovanie a krížovú tabuľku naživo. Tlač je stále jedno kliknutie preč, ak naozaj potrebujete. Každá vytlačená stránka obsahuje aj diskrétny banner s URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Úvodná stránka s vyhľadávaním a filtrami",
          "content": "Verejná pristávacia stránka ponúka živé zvýraznenie, štyri stat dlaždice, odhalené vyhľadávanie, a filtre (formát, stav, druh) s URL-synchronizovaný stav. Bočný panel nesie aktivitu kanál, cross-turnament leaderboards, a iCal / RSS prihlásiť widget.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Uložiť turnaje",
          "content": "Ťuknite na ľubovoľnú kartu pre uloženie turnajov anonymne do cookie (op2 saved, max 50 ID). Zachovaný rad na pristávacej stránke ich privádza späť."
        },
        {
          "title": "Prepínač režimu (verejné ↔ úpravy)",
          "content": "Keď ste prihlásení, Eye / wrench toggle je vždy viditeľný Verejné stránky turnaja tiež ukazujú tabletku \"Upraviť\" pre majiteľov a administrátorov.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impressum a ochrana súkromia",
          "content": "Právne oznámenia naživo /impresum a /datenschutz (nemecké regulačné stránky). Oba sú dosiahnuteľné bez prihlásenia."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Vytvorenie turnaja",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formáty turnajov",
          "content": "OpenPairing podporuje sedem formátov: švajčiarsky systém, každý s každým, švajčiarsky systém pre družstvá (Swiss Team), každý s každým pre družstvá (RR Team), WAM (Viennese Equalizing Mode), vyraďovací systém a vyraďovací systém pre družstvá (Knockout Team). Každý formát má svoje vlastné pravidlá párovania a bodovania.",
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
          "title": "Tempo hry",
          "content": "Vyberte si medzi Standard, Rapid, a Blitz. Časová kontrola ovplyvňuje, ktoré ratingové zoznamy a výpočty Elo sa uplatňujú.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Základné nastavenia",
          "content": "Nastavte počet kôl, miesto konania, dátumy, organizátor, hlavný rozhodca a riaditeľ turnaja. Môžete tiež zadať, či je turnaj označený FIDE a/alebo hodnotený na národnej úrovni."
        },
        {
          "title": "Verejný slug",
          "content": "Priradiť užívateľsky prívetivý slug (napr. 'club-championship-2026') pre URL verejného turnaja."
        }
      ]
    },
    {
      "id": "events",
      "title": "Podujatia",
      "icon": "📅",
      "items": [
        {
          "title": "Čo je podujatie?",
          "content": "Eventové skupiny viac turnajov pod jedným dáždnikom (napr, Open + U18 + Seniori na ten istý víkend, alebo Standard + Blitz na tom istom festivale). Vzťah je opt-in",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Verejný hub podujatia",
          "content": "Každé podujatie má svoju vlastnú verejnú stránku na adrese /public/ events/[slug] s prehľadom, kľúčovými dátumami a zoznamom všetkých podturnajov. Hráči a diváci pristanú na jednom mieste a skáču odtiaľ do správneho podturnaja."
        },
        {
          "title": "Navigačná cesta a lišta sesterských turnajov",
          "content": "Keď turnaj patrí k podujatiu, navigačná cesta s názvom podujatia a pilulka bar so sesterskými turnajmi sa objaví nad záložkou navigáciu",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Ochrana pri rôznych vlastníkoch",
          "content": "Vytvorenie alebo pripojenie turnaja k podujatiu overí, že ste tiež vlastní podujatie. Jeden testovaný pomocník (asertEventAttachable) pokrýva každú cestu",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Správa hráčov",
      "icon": "👥",
      "items": [
        {
          "title": "Pridávanie hráčov",
          "content": "Pridať hráčov individuálne s názvom, rating, klub, FIDE ID, a ďalšie polia. Alebo použiť hromadný import pridať mnoho hráčov naraz."
        },
        {
          "title": "Hľadanie hráča",
          "content": "Prehľadajte databázu DSB a importované ratingové zoznamy (FIDE alebo národné) a pridajte hráčov so správnym hodnotením DWZ/Elo. Štandardne sa vyhľadávanie zhoduje od začiatku názvu. Prefix s * hľadať kdekoľvek v rámci názvu.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Zoraďovanie a číslovanie",
          "content": "Hráči môžu byť pretriedení a prečíslovaní podľa rôznych kritérií (napr. podľa ratingu, mena alebo nasadenia). Režim triedenia displeja je konfigurovateľný: národný rating, medzinárodný rating, oboje, alebo maximálne.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Hromadný import",
          "content": "Import zoznamu hráčov z CSV alebo textových súborov. Mapovanie stĺpcov je flexibilné.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Ratingové listiny",
      "icon": "📊",
      "items": [
        {
          "title": "Listiny FIDE",
          "content": "Importovať oficiálne zoznamy FIDE ratingu pre Standard, Rapid, a Blitz. Zoznamy sú uložené v systéme a používajú sa na vyhľadávanie hráčov a priradenie ratingu.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Národné listiny",
          "content": "Importovať národné ratingové zoznamy (napr. DWZ). Tie sú tiež používané pre vyhľadávanie hráčov a rating priradenie.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Údržba ratingu počas turnaja",
      "icon": "🪜",
      "items": [
        {
          "title": "Zmrazený štartový rating (turnajové DWZ)",
          "content": "Keď je vygenerované 1. kolo, systém snímky každého hráča aktuálne DWZ a Elo do hodnoteniaNationalAtStart / ratingInternationalAtStart. Spárovanie, prestávky v súlade s FIDE a vyhodnotenie turnaja DSB si prečítali iba tento snímok a neskôr sa zoznam hodnotenia obnoví, preto nemôže spätne zmeniť párovanie alebo konečné poradie.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Obnovenie ratingovej listiny počas turnaja",
          "content": "Polročné majstrovstvá klubu zvykli zasiahnuť 409 zámok raz kolo 1 začal. Tento blok je preč, môžete obnoviť DWZ / Elo list mid-turnaj. Iba živé ratingy sa menia; atStart zostáva nedotknutý, a každá aktualizácia je zaznamenaná ako turnajAuditEvent (RATING UPDAED VIA LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Ručná úprava hráča",
          "content": "Priame úpravy cez dialóg Edit Player tiež pracujú v polovici turnaja: národné a medzinárodné hodnotenia sú editovateľné, atStart je zachovaná. Info banner vnútri dialógu vlajky to explicitne. Každá manuálna zmena je zaznamenaná ako RATING UPDAED MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dvojité stĺpce a výstražný štítok zoradenia",
          "content": "Hráč tabuľka ukazuje dva stĺpce Triedenie podľa aktuálneho ratingu zobrazuje upozornenie z jantárového čipu, že tento druh rádu nie je v súlade s FIDE. V poradí, aktuálne hodnotenie sa objaví v riadku vedľa zmrazenej hodnoty, akonáhle sa rozchádzajú.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Nové štartové poradie — nebezpečná zóna",
          "content": "Pred 1. kola /hráči / rezort funguje bez trenia. Mid-turnament akcia teraz vyžaduje potvrdenie slugom (typ publicSlug) Pre rozpis-viazané formáty (Round Robin, RR Team, WAM, Knockout, Knockout Team) systém odmieta akciu priamo s 409",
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
      "title": "Párovacie programy",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Štandardný párovací program. Vykonáva oficiálny holandský systém FIDE (Príručka FIDE C.04). Spúšťa sa ako externý binárny systém a je riadený prostredníctvom súborov TRF. Odporúčame pre všetky turnaje s označením FIDE.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternatívny párovací program. Môže byť použitý ako núdzové, ak bbpPairings nie je k dispozícii.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Systémy pomocných hodnotení",
      "icon": "⚖️",
      "items": [
        {
          "title": "Nastavenie",
          "content": "V časti „Pomocné hodnotenia“ v nastaveniach turnaja môžete definovať kritériá pomocného hodnotenia v preferovanom poradí. Objednávka určuje prioritu, keď sú hráči zviazaní na body."
        },
        {
          "title": "Pomocné hodnotenia jednotlivcov (25+)",
          "content": "Body, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progressive Score, FIDE Fine, Direct Encounter, Match Points, Rating Sum of Opponents, Rating Average of Opponents, Performance, Playoff Points, Game Points + Kvalifikácia, Väčšina hier ako čierna, väčší počet víťazstiev, Koya System, Manually Input, Arranz System, Games Descensing, Recursive Rating Performance, Average Recursive Performance, Rating Performance Bez 2, Sum Buchholz Premenná, Výsledky v rovnakej Point Group."
        },
        {
          "title": "Pomocné hodnotenia družstiev",
          "content": "Pre tímové turnaje: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Správa kôl",
      "icon": "🔄",
      "items": [
        {
          "title": "Vytváranie kôl a generovanie párovania",
          "content": "Vytvorte nové kolá a nechajte párovací program automaticky vygenerovať párovanie. Program zvažuje body, rozdelenie farieb a požiadavky na pravidlá."
        },
        {
          "title": "Zadávanie výsledkov",
          "content": "Zadajte výsledky priamo na stránke spárovanie: Biele výhry, Čierne výhry, Draw, Forfeit (biela alebo čierna), Bye (1, 1⁄2, alebo 0 bodov), Double Forfeit, alebo Nehral."
        },
        {
          "title": "Dokončenie a opätovné otvorenie kôl",
          "content": "Kompletné kolo odomknúť ďalšie kolo pre párovanie. V prípade potreby môžete znovu otvoriť dokončené kolo pre opravu výsledkov."
        },
        {
          "title": "Opätovné generovanie párovania",
          "content": "Ak je dvojica nesprávna, môže sa úplne regenerovať. Upozornenie: akékoľvek zadané výsledky budú stratené."
        },
        {
          "title": "Automatické spárovanie zvyšných hráčov",
          "content": "Švajčiarsky systém: najprv ručne spárujte niekoľko šachovníc v editore (napr. v kole vytvorenom pomocou 'Pair manually') a potom kliknite na 'Spárovať zvyšok automaticky'. Každá úplná šachovnica zostane nezmenená; program spáruje všetkých ostatných hráčov podľa obvyklých pravidiel (zakázané dvojice, ochrana klubu, akcelerácia). Požadované voľná sa rešpektujú a nepárny hráč dostane voľno. Neuložené zmeny sa najprv uložia."
        },
        {
          "title": "Vylúčenia z kola",
          "content": "Jednotliví hráči môžu byť vylúčení zo špecifických kôl (napr. z dôvodu neprítomnosti). Dostanú voľno alebo jednoducho nebudú párované.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Harmonogram kôl",
          "content": "Naplánujte si dátum a čas pre každé kolo. Rozvrh je zobrazený na verejnej stránke turnaja a v prehľade turnaja.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Režimy zadávania výsledkov",
      "icon": "📝",
      "items": [
        {
          "title": "Schvaľuje rozhodca",
          "content": "Hráči predkladajú výsledky, rozhodca hodnotí a potvrdzuje ich. Najbezpečnejší režim pre oficiálne turnaje.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Potvrdzujú obaja",
          "content": "Obaja hráči musia potvrdiť výsledok. V prípade rozporu je pre rozhodcu vytvorený spor."
        },
        {
          "title": "Priame zadanie",
          "content": "Predložený výsledok je okamžite prijatý. Vhodné pre príležitostné turnaje alebo klubové interné akcie."
        },
        {
          "title": "Správa nahlásených výsledkov",
          "content": "Podľa \"Výsledky\" môžete vidieť všetky predložené výsledky, potvrdenia a spory. Spory môže vyriešiť priamo rozhodca."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Turnaje družstiev",
      "icon": "🏅",
      "items": [
        {
          "title": "Správa družstiev",
          "content": "Vytvoriť tímy a priradiť hráčov. Rada poradie určuje, ktorý hráč hrá na ktorej palube.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Párovanie na šachovniciach",
          "content": "V tímových zápasoch sú tabule v rámci každého párovania automaticky pridelené. Výsledky sú zaznamenané ako výsledok na šachovnici aj ako výsledok družstva (partiové body a zápasové body)."
        },
        {
          "title": "Bodovanie družstiev",
          "content": "Pozície tímov je možné zoradiť podľa bodov zápasu (2/1/08 alebo 3/1/08) a bodov zápasu. K dispozícii sú špecializované tímy (Buchholz, Sonneborn-Berger, Direct Encounter)."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategórie a ceny",
      "icon": "🎖️",
      "items": [
        {
          "title": "Vekové kategórie (mládež)",
          "content": "Vytvoriť vekové kategórie pre mládež (napr. U8, U10, U12). Hráči sú automaticky priradení na základe ich roku narodenia.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Vekové kategórie (Seniori)",
          "content": "Pre vyššie uvedené ratingy (napr. O50, O65) môžete vytvoriť kategórie minimálneho veku.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Ratingové kategórie",
          "content": "Zoskupte hráčov podľa ratingových rozpätí (napr. U1400, U1800) pre samostatné poradia kategórií.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategórie podľa školského ročníka",
          "content": "Na školských turnajoch zoskupte hráčov podľa ročníka (napr. 1.–4. alebo 5.–7. ročník): kategória ročníkov pokrýva rozsah od najnižšieho po najvyšší ročník (až 13). Hráči sa zaraďujú podľa ročníka, ktorý je pri nich zadaný (napr. 5, 5a, Kl. 5 alebo rozsah ako 3/4); hráč bez rozpoznateľného ročníka nepatrí do žiadnej kategórie ročníkov.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Nastavenie cien",
          "content": "Definujte ceny pre jednotlivé miesta celkového poradia — sumu a to, ako si ju delia hráči na rovnakom mieste; zoznam cien ich udelí (vyraďovací turnaj podľa svojho pavúka, viacfázový turnaj podľa konečného poradia). Ceny kategórií: v časti 'Ceny kategórií' dostane každá kategória (karta Kategórie) svoju 1., 2., … cenu; pripadne najlepším hráčom kategórie v tom istom poradí a nedelí sa (rozhoduje pomocné hodnotenie). 'Bez kumulácie cien' (predvolené): hráč dostane iba jednu cenu, tú vyššiu, pri rovnakých sumách cenu za umiestnenie; druhá cena prechádza na ďalšieho hráča. 'Zaokrúhľovanie na celé jednotky' zaokrúhli delené ceny nadol a zvyšné jednotky dá po jednej lepšie umiestneným hráčom. Turnaje družstiev neudeľujú ceny kategórií."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Správa prihlášok",
      "icon": "📋",
      "items": [
        {
          "title": "Správa online prihlášok",
          "content": "Pod \"registráciami\" môžete vidieť všetky prichádzajúce online registrácie. Môžete ich schváliť alebo odmietnuť individuálne alebo hromadne.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Zapnutie/vypnutie prihlasovania",
          "content": "V nastavení turnaja môžete prepnúť online registráciu zapnutím a vypnutím. Po zapnutí sa na stránke verejného turnaja zobrazí registračný odkaz."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Zverejnenie",
      "icon": "🌐",
      "items": [
        {
          "title": "Zverejnenie turnaja",
          "content": "Použite prepínač Publish, aby bol váš turnaj verejne viditeľný. Pokiaľ turnaj nie je zverejnený, je viditeľný len pre prihlásených užívateľov s prístupom."
        },
        {
          "title": "Verejný slug",
          "content": "Priradiť čitateľný slug pre čisté URL (napr, /public/tournaments/club-championship-2026). Bez guľky sa používa interné ID."
        },
        {
          "title": "Čo sa zverejní?",
          "content": "Poradie, párovanie, krížová tabuľka, zoznam hráčov a rozvrh. Voliteľne aj online registrácia a portál pre hráčov."
        },
        {
          "title": "Push upozornenia pre hráčov",
          "content": "Hráči, rodičia a tréneri sa môžu cez „Upozorniť ma“ na verejnej stránke turnaja prihlásiť na upozornenia, keď je kolo spárované. Nemusíte nič robiť: neexistuje žiadny krok zverejnenia, upozornenia odchádzajú niekoľko sekúnd po uložení kola. Náhľad párovania nič neposiela; nezverejnené turnaje a testovacie kópie nikdy nič neposielajú. Keď zmeníte párovanie, upozornenie „zmena“ dostanú iba dotknutí hráči; keď kolo vymažete, jeho hráči dostanú správu, že párovanie bolo stiahnuté. Kto sleduje, nevidíte — odbery sú anonymné. Po obnovení zálohy sa všetci musia prihlásiť znova. Tlačidlo sa zobrazí iba vtedy, ak prevádzkovateľ stránky nastavil push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Zostavy a exporty",
      "icon": "🖨️",
      "items": [
        {
          "title": "Krížová tabuľka",
          "content": "Vygenerujte krížovú tabuľku pripravený na tlač so všetkými výsledkami. Ideálne pre vysielanie na mieste a pre klubové webové stránky."
        },
        {
          "title": "Štatistika",
          "content": "Štatistiky turnaja s prehľadom distribúcie výsledkov, ratingového vývoja a ďalších metrík."
        },
        {
          "title": "Vlastné rozloženia zostáv",
          "content": "Vytvoriť a uložiť vlastné rozvrhy stĺpcov pre správy. Vyberte, ktoré stĺpce (meno, klub, rating, body, pomocné hodnotenia atď.) sa objavia v poradí.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Export Excel",
          "content": "Export hráč zoznamy, poradí, a výsledky ako súbor Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Nastavenie kiosku (obrazovka v sále)",
      "icon": "📺",
      "items": [
        {
          "title": "Stránka nastavenia",
          "content": "At /public/kiosk/<slug>/setup there's a public form that building the kiosk URL: checkboxes for views (pairings, standings, latest results, crossable, KO rate, team standings), rotating on/off, interval (5 'Launch kiosk' otvorí URL v novej karte, ktorú môžete spustiť na celú obrazovku.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "Parametre URL",
          "content": "Konfigurácia je celá v parametroch URL — nie je potrebný žiadny záznam v databáze. Príklad: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Pre každý televízor si môžete uložiť jednu URL (napr. Sála A: párovanie + poradie; Sála B: KO pavúk + iframe sponzora).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Zadávanie výsledkov hráčmi (submit=1)",
          "content": "Pre jednotlivé turnaje, Hráči ťuknite na ich meno, uvidíte ich párovanie a nahláste výsledok. Predloženie pozemky /turnaje/ <id>/výsledky s odznakom Kiosk, čaká na váš súhlas. Tímové turnaje zostávajú iba na kiosku.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Vkladanie externých stránok",
          "content": "Môžete otáčať ľubovoľné webové stránky medzi turnajové pohľady (strany sponzorov, harmonogramy, federácie). Sú vložené ako iframes"
        },
        {
          "title": "Obnoviť",
          "content": "Kiosk prieskumy dáta každý zintervalov a sekúnd v pozadí. Nové dvojice a výsledky sa objavujú automaticky bez manuálneho obnovovania."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "Export DWZ, TRF a SWT",
      "icon": "📤",
      "items": [
        {
          "title": "Export DWZ (Wertungsportal XML)",
          "content": "Exportujte turnaj ako turnajový súbor DWZ (schéma DSB_DWZ_TournamentReport 2.5) pre hlásenie do Wertungsportalu Nemeckej šachovej federácie (DSB). Súbor obsahuje všetky údaje hráčov a partie v oficiálnom formáte a je k dispozícii pre všetky typy turnajov.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Export TRF",
          "content": "Export vo formáte TRF (Tournament Report File) pre výpočet ratingu FIDE. Štandardný formát pre medzinárodné turnaje.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Export SWT (SwissChess, experimentálny)",
          "content": "Exportujte turnaj ako súbor SwissChess .SWT, aby ste v ňom mohli pokračovať v SwissChess alebo ho odtiaľ odovzdať: turnaje jednotlivcov a družstiev švajčiarskym systémom a systémom každý s každým; WAM sa stiahne ako ZIP s jedným súborom .SWT pre každú skupinu a viacfázový turnaj ponúka jeden súbor pre každú fázu švajčiarskym systémom alebo systémom každý s každým. Vyraďovacie turnaje sa neexportujú. Export je experimentálny: zatiaľ bol overený len opätovným importom, ešte nie v samotnom programe SwissChess. Pred stiahnutím dialóg ukáže, čo bolo skrátené alebo vynechané — skôr než sa naň spoľahnete, otvorte súbor v SwissChess a skontrolujte zoznamy, krížovú tabuľku a výsledky.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Zálohovanie a nástroje",
      "icon": "🛠️",
      "items": [
        {
          "title": "Záloha turnaja",
          "content": "Vytvorte kompletnú zálohu turnaja ako súbor. Obsahuje všetkých hráčov, kolá, páry, a výsledky."
        },
        {
          "title": "Duplikovať turnaj",
          "content": "Vytvorte kópiu existujúceho turnaja so všetkými nastaveniami a hráčmi, ale bez kôl. Ideálne pre opakujúce sa turnaje. Testovacia kópia môže prevziať aj kolá a výsledky, aby ste si mohli niečo vyskúšať bez zásahu do originálu."
        },
        {
          "title": "Previesť formát turnaja",
          "content": "Preveďte turnaj na iný formát tej istej rodiny — jednotlivci alebo družstvá (napr. švajčiarsky → každý s každým). Pred 1. kolom sa prevedie celý turnaj. Po odohraných kolách sa tieto kolá zachovajú a ďalšie kolo sa vylosuje novým systémom; vyraďovacia časť sa pripojí ako nová fáza po výbere postupujúcich. Nemožné prevody (napr. z vyraďovacieho turnaja alebo na WAM) sa odmietnu s vysvetlením a náhradným riešením."
        },
        {
          "title": "Rozdelenie turnaja",
          "content": "Rozdeliť turnaj do viacerých turnajov Užitočné pre turnaje so samostatnými triedami.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "Turnaje WAM",
      "icon": "🎯",
      "items": [
        {
          "title": "Priradenie do skupín",
          "content": "V režime WAM najprv rozdelíte pole do skupín. Dialóg 'Assign Groups' ponúka serpentín, sekvenčnú a náhodnú distribúciu. Veľkosti skupín sú automaticky vyvážené.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Priebeh",
          "content": "WAM prebieha vo fázach: rozdelenie do skupín → turnaje každý s každým v skupinách (celý rozpis naraz) → voliteľne vyraďovacia fáza → konečné poradie. Vyraďovacia časť je samostatná fáza s vlastným žrebovaním, výsledkami a kartou tabuľky."
        },
        {
          "title": "Poradie v skupinách",
          "content": "Každá skupina má vlastnú tabuľku s bodmi a pomocnými hodnoteniami. Verejná stránka turnaja robí všetky skupinové stoly vedľa seba a konečné poradie ich spája nakonfigurovanými pravidlami."
        },
        {
          "title": "Vyraďovacia fáza vo WAM",
          "content": "Po odohraní skupinových kôl premeňte WAM v prehľade na vyraďovací turnaj; ešte neodohrané skupinové kolá sa po vašom potvrdení vymažú. Z každej skupiny postupuje rovnaký počet hráčov (najviac toľko, koľko aktívnych hráčov má najmenšia skupina), najprv víťazi skupín, nasadení krížom cez skupiny: pri dvoch skupinách hrá A1 proti B2 a B1 proti A2. Pri párnom počte skupín sa dvaja hráči z rovnakej skupiny v prvom vyraďovacom kole nikdy nestretnú, pri nepárnom sa to môže stať. Pavúk sa losuje ako každý vyraďovací turnaj (jednoduchá alebo dvojitá eliminácia); nepostupujúci hráči sú v konečnom poradí zoradení podľa umiestnenia v skupine."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Vyraďovacie turnaje",
      "icon": "🥇",
      "items": [
        {
          "title": "Nasadenie a vytvorenie pavúka",
          "content": "Pre vyraďovací turnaj si vyberiete spôsob nasadenia (podľa ratingu, náhodne alebo manuálne). Z toho sa vygeneruje pavúk. Knockout Team (KNOCKOUT TEAM) je tiež podporovaný.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Postup",
          "content": "Po každom kole víťazi automaticky postúpia do ďalšieho kola. Pre Knockout Team, výsledok tímu (board sum alebo match points, v závislosti od konfigurácie) poháňa postup."
        },
        {
          "title": "Zápas o 3. miesto",
          "content": "Tretie miesto playoff medzi semifinále porazených môže byť povolená. Je spárovaný paralelne s konečným a počíta sa v konečnom poradí.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Spolupracovníci a oprávnenia",
      "icon": "🤝",
      "items": [
        {
          "title": "Pozvanie spolupracovníkov",
          "content": "Môžete pozvať ďalších rozhodcov ako spolupracovníkov na vašom turnaji. Na obrazovke nastavenia je zobrazený zoznam spolupracovníkov s odznakmi. Hľadanie podporuje pagináciu, takže sa nájdu všetci rozhodcovia aj vo väčších federáciách.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Oprávnenie FULL",
          "content": "S povolením FULL môže spolupracovník urobiť všetko, čo môžete: zmeniť nastavenia turnaja, nastaviť prestávky, pozvať ďalších spolupracovníkov.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Oprávnenie OPERATIONS",
          "content": "OPERÁCIE umožňuje spolupracovníka spustiť live turnaj Ideálne pre asistenta rozhodcu v deň hry.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Import a aktualizácia zo súboru SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "Ktorý súbor?",
          "content": "Súbor turnaja (.SWT), ako ho SwissChess ukladá do priečinka turnaja – nie súbor .SWK, .TMP ani .BAK. Záloha kola (.R01, .R02, …) funguje po premenovaní na .SWT. Turnaje jednotlivcov aj družstiev švajčiarskym systémom a každý s každým; žiadne súbory vyraďovacích turnajov; najviac 2 MiB. Súbory SwissChess 8 sú podporované; súbor iného formátu sa odmietne s vysvetlením (čo sa našlo, kde – kolo, šachovnica, hráč –, aký súbor sa očakáva a čo robiť), nikdy sa nenačíta chybne.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Aktualizácia turnaja zo súboru",
          "content": "Ak turnaj vediete vo SwissChess, nahrajte jeho súbor .SWT po každom žrebovaní alebo zadaní výsledkov pomocou „Aktualizovať zo SWT“ (prehľad turnaja alebo nad žrebovaním): turnaj sa stane zrkadlom súboru. Pred zápisom dialóg ukáže každú zmenu – rozpoznaných, pridaných, odstránených a odhlásených hráčov, zmenené kolá a výsledky. Hráči sa priraďujú jeden po druhom: FIDE ID, ID osoby DSB (PKZ), ZPS a členské číslo, meno s dátumom narodenia, jedinečné meno – nikdy sa nehádá. Rozpoznaní hráči si ponechajú prepojenie s profilom, prezenciu a registráciu; nastavenia turnaja (názov, pomocné hodnotenie, viditeľnosť, podujatie) zostanú. Najprv sa uloží záloha „Pred aktualizáciou zo SWT“, ktorá všetko vráti späť.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Kedy aktualizácia odmietne alebo sa opýta",
          "content": "Odmietnuté (nič sa nezmení, správa uvádza riadky): dvaja hráči s rovnakým menom bez FIDE ID, PKZ alebo dátumu narodenia, jedno ID dvakrát, dve družstvá s rovnakým názvom, súbor iného druhu (jednotlivci namiesto družstiev, iný počet šachovníc), vyraďovací turnaj, WAM alebo turnaj s viacerými fázami. Otázka (potvrdí sa raz): prvá aktualizácia turnaja, ktorý nebol vytvorený zo súboru, dokončený turnaj, súbor, v ktorom je rozpoznaných málo hráčov, súbor starší než tu zadané údaje a odstránenie hráčov s účtom, registráciou alebo prezenciou. Tip: dajte hráčom vo SwissChess FIDE ID, PKZ alebo dátum narodenia – potom ich každé nahratie rozpozná bezpečne.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Vytvoriť turnaj z TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Import FIDE TRF",
          "content": "Dialóg o importe TRF umožňuje vytvoriť kompletný turnaj z FIDE TRF (Tournament Report File) Užitočné pre pokračovanie turnaja začal v inom nástroji, alebo import archív turnaja pre analýzu. Súbory SwissChess .SWT možno importovať aj priamo tlačidlom „Importovať SWT“ na stránke turnajov: turnaje jednotlivcov a družstiev švajčiarskym systémom a každý s každým (súbor skupiny WAM sa importuje ako turnaj každý s každým), bez súborov vyraďovacích turnajov; nastavenia pomocného hodnotenia sa zo súboru nepreberajú a hodnotenie družstiev sa načíta zo súboru, ak ho obsahuje, inak sa predpokladajú zápasové body 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Stav vyvodený z kôl",
          "content": "Importované turnaje teraz získajú správny status namiesto vždy 'SETUP': všetky hrané kolá → DOKONČENÉ, niektoré → IN PROGRESS, žiadne → SETUP. Ak hotový turnaj nemá konečný termín, je back-plnené od dátumu začiatku",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Nemecký formát dátumu (DD.MM.RRRR)",
          "content": "Dovozca teraz tiež uznáva nemecký formát bodkovaný \"DD.MM.RRRR,\" ktorý používajú švajčiarske šeky vo svojich súboroch TRF a nielen dátumy ISO.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Verejný profil rozhodcu",
      "icon": "🪪",
      "items": [
        {
          "title": "Stránka profilu /public/arbiters/…",
          "content": "Voliteľne nastavte profil verejného rozhodcu: filtrovateľný, paginovaný zoznam turnajov, ktoré ste nasmerovali, štatistiky, značkovanie a sociálne odkazy. Viditeľnosť predvolené súkromné",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Prevzatie aliasov z TRF",
          "content": "TRF importy zbierať meno hlavného rozhodcu ako ArbiterAlias položky Reklamácia aliasy vo vašom profile a všetky zodpovedajúce turnaje sú agregované pod vašou identitou.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Zástupné stránky pre neprevzaté mená",
          "content": "Nežiadané prezývky stále dostanú ľahkú verejnú stub stránku s 'Claim profilom' CTA, takže systém zostáva prehliadateľný ešte predtým, ako sú profily aktívne nastavené."
        },
        {
          "title": "Nastavenia profilu (/account/profile)",
          "content": "/account/profil je miesto, kde môžete riadiť viditeľnosť, slug, identity, branding (logo, farba akcentu), sociálne odkazy, a zoznam vašich ArbiteraAliases. Slugs sú unikátne"
        },
        {
          "title": "Verejné API a feedy",
          "content": "Každý rozhodca odhaľuje verejné API (turnaje, štatistiky) plus iCal a RSS kanály, pripravené na vloženie na klubových stránkach alebo prihlásiť do kalendárov.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Nebezpečná zóna (reset a odstránenie)",
      "icon": "💣",
      "items": [
        {
          "title": "Kto môže robiť čo",
          "content": "Resetovať a Vymazať sedieť v spodnej časti stránky / edit a sú viditeľné len pre AJUDER Obe akcie vyžadujú presné zadanie slugu; server znovu skontroluje slug pred mutáciou.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Reset: zahodiť odohrané",
          "content": "Reset píše automatické zálohovanie najprv, potom transakcie padá všetky kolá (kaskádovo párovanie, párovanie na šachovniciach, vylúčenia, výsledky podania), zakázané dvojice, registrácie, check-in, a magické-link žetóny. Hráči, tímy, členovia, a každý konfiguračný stôl sú uchovávané. Stav sa vracia do SETUPu.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Odstránenie: vymazať všetko",
          "content": "Odstrániť odstráni turnaj úplne. Než si môžete potvrdiť, že si musíte stiahnuť zálohu JSON Dialóg zobrazuje konkrétne zhrnutie vplyvu (7 kôl, 224 hier, 64 hráčov bude vymazaných).",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Upozornenie na vypnuté automatické zálohovanie",
          "content": "Ak je automatická záloha vypnutá, dialóg Reset ju výslovne volá, môžete pokračovať, ale voľba je pri vedomí."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Viacfázové turnaje: zostavenie postupnosti fáz",
      "icon": "🔗",
      "items": [
        {
          "title": "Čo je fáza?",
          "content": "Turnaj môže pozostávať z niekoľkých po sebe nasledujúcich fáz – napríklad švajčiarska kvalifikácia, po ktorej nasleduje vyraďovacie finále. Zostáva jeden turnaj s jednou verejnou adresou; kolá, dvojice a poradie visia z vlastného pódia. Klasické turnaje nie sú ovplyvnené: interne majú presne jednu fázu. Je možných až osem stupňov.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Zostavenie postupnosti fáz v sprievodcovi",
          "content": "Typový krok sprievodcu ponúka „Viacstupňovú“ kartu. Potom sa objaví tvorca štádia: jedna karta na štádium s názvom, systémom, počtom kôl a skladacím konfiguračným blokom, ktorý možno zmeniť presunutím. Každá karta okrem poslednej nesie prechodový pásik; posledný je označený ako konečné poradie.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Šablóny",
          "content": "Tri šablóny vyplnia zostavovač jedným kliknutím: „Kvalifikácia + finále“ (Švajčiari ako kvalifikácia, potom vypadnutie), „Skupiny + vyradenie“ (skupiny s každým, vedúci skupiny postupujú do vyraďovacej časti) a „Turnaj o umiestnenie“ (Švajčiar, potom skupina, ktorá sa hrá o každé miesto). Všetko potom zostane upraviteľné.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Asistent návrhov",
          "content": "Zadajte očakávaný počet hráčov alebo tímov – voliteľne dostupné kolá ako rozpočet – a asistent navrhne zodpovedajúce rozdelenia, napr. 'x švajčiarske kolá, potom vyraďovací systém s najlepšími n'. „Použiť“ zmení návrh na etapy; 'Zrušiť' ho zahodí."
        },
        {
          "title": "Systémy pre jednotlivé fázy",
          "content": "Pre každú fázu: švajčiarsky systém, každý s každým (voliteľne rozdelený do 2 až 26 skupín, voliteľne dvojkolovo), vyraďovací systém, pavúk o umiestnenie a tímové varianty: tímový švajčiarsky, tímový každý s každým a tímový vyraďovací. Pravidlá: tímové a individuálne fázy nesmú nasledovať priamo po sebe, pavúk o umiestnenie nemôže byť prvou fázou a zatiaľ je len pre jednotlivcov. WAM sa tu neponúka: turnaj WAM získa vyraďovaciu fázu tak, že ho po skupinových kolách premeníte na vyraďovací turnaj (pozri Turnaje WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Pravidlo prechodu pre každú fázu",
          "content": "Každá fáza okrem poslednej potrebuje prechodové pravidlo: koľkí postupujú ('top K', aspoň 2, alebo 'top K zo skupiny', aspoň 1 zo skupiny) a ako sa nasadia do ďalšej fázy — 'zachovať poradie', 'krížiť skupiny (had)', 'pevná nasadzovacia mapa' alebo 'ručne pri uzavretí'. Fáza rozdelená do skupín musí použiť 'top K zo skupiny'. Vyraďovacia fáza prijme ľubovoľný počet postupujúcich: najvyššie nasadení dostanú voľno až po najbližšiu mocninu dvoch. Mocninu dvoch potrebuje iba pavúk o umiestnenie nastavený na 'odmietnuť a nahlásiť' — okrem pravidla pri rovnosti 'postupujú všetci s rovnakým výsledkom'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Postupnosť fáz sa uzamkne, keď existuje 1. kolo",
          "content": "Etapy je možné vytvárať, meniť ich poradie a mazať, kým je turnaj nastavený a nebolo vygenerované žiadne kolo; potom je postupnosť fáz zablokovaná. Systém párovania stupňa je v každom prípade nemenný a posledný zostávajúci stupeň nemožno vymazať. Staviteľ neustále overuje a označuje problémy na karte, ktorá ich spôsobuje.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Viacfázové turnaje: prechody a konečné poradie",
      "icon": "🏁",
      "items": [
        {
          "title": "Krokovač fáz",
          "content": "Na stránke párov sa zobrazuje krok s každou fázou, jej stav (nevybavené, aktívne, dokončené), počet odohraných kôl a prípadne odznak play-off. Kolá sa generujú iba v aktívnom štádiu; ovládacie prvky generovania sú skryté na kartách ostatných fáz."
        },
        {
          "title": "Potvrdenie postupujúcich",
          "content": "Po odohraní fázy sa zobrazí 'Zatvoriť fázu → postup kontroly'. V dialógovom okne sa zobrazí tabuľka s líniou strihu, kvalifikáciami a vyradenými účastníkmi, pomocným hodnotením, ktoré rozhodlo, plus nasadzovanie do ďalšej fázy alebo zostava prvého kola. Až po 'Potvrdiť postup' môže byť vygenerované ďalšie kolo. Ak sa medzitým poradie zmení, náhľad sa znova načíta a musí sa znova potvrdiť.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Rovnosť na hranici postupu",
          "content": "Tri konfigurovateľné pravidlá: „rozhoduje pomocné hodnotenie“ (predvolené — ak je aj každé pomocné hodnotenie rovnaké, kvalifikáciu si vyberiete sami), „play-off“ (vloží sa fáza play-off) a „všetci zhodne postupujú“ (pavúk sa doplní voľnami až do ďalšej mocniny dvojky). Stiahnutí účastníci nikdy nepostúpia; ďalší aktívni účastníci sa posunú vyššie a dialógové okno to povie.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Fázy play-off",
          "content": "Playoff medzi presne dvoma účastníkmi sa generuje ako vyraďovacia fáza, a preto spadá do konfigurovaného vyraďovacieho reťazca rozstrelov, ak je nerozhodnutý; traja alebo viacerí účastníci hrajú jedno kolo. Kvalifikácia, ktorá je už vyrovnaná, sa okamžite zapíše do ďalšej fázy a víťazi play-off sa pridajú neskôr. Ak je niekoľko skupín zviazaných na vlastnej hranici naraz, je možný iba manuálny výber; tímové play off funguje rovno s dvoma tímami.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Ručný výber, opätovné otvorenie, záznam zmien",
          "content": "Kvalifikátory môžete nastaviť aj ručne v dialógovom okne; výber, ktorý sa odchyľuje od vypočítaného poradia, sa ešte raz potvrdí a zaznamená s vaším menom. 'Reopen stage' ruší zatvorenie – potvrdení kvalifikanti sú vyradení a nasledujúca fáza stráca svoju súpisku. Funguje to len vtedy, keď ďalšia fáza (alebo vložené play-off) ešte nemá žiadne kolá. Obidve akcie sa v protokole aktivít zobrazia ako 'fáza uzavretá' / 'etapa znovu otvorená'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Kolo o umiestnenie",
          "content": "O každé miesto sa hrá o každé miesto, nie len o víťaza: porazení pokračujú v hre o nižšie miesta, kolá sú označené ako „kolo o umiestnenie n“ a jednotlivé zápasy sa čítajú ako „zápas o miesto 5“. Vyžaduje si to mocnina dvoch polí – v tvorca si vyberáte medzi „podložka s byes“ a „odmietnuť a nahlásiť“. Voľná dostanú najvyššie nasadení."
        },
        {
          "title": "Zobrazenia fáz, konečné poradie a exporty",
          "content": "Stránka s verejnými turnajmi, páry a krížová tabuľka získajú pásik s kartami fázy; vyraďovacia fáza zobrazuje pavúk namiesto krížovej tabuľky. Po dokončení poslednej fázy sa na karte „Final ranking“ zlúčia všetky fázy: ktokoľvek, kto sa dostal ďalej, pred všetkými, vypadol skôr. Export do Excelu zapíše jeden hárok na etapu plus celkový hárok (s bannerom čiastočného poradia, kým turnaj stále prebieha). TRF16 môže obsahovať iba jednu fázu na súbor, takže prehľad turnaja zobrazuje jedno tlačidlo TRF na exportovateľnú fázu (iba švajčiarske a kruhové fázy – žiadne vyraďovacie fázy, fázy umiestnenia alebo play-off). Export DWZ naopak pokrýva celý turnaj vo všetkých fázach.",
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
      "title": "Varianty vyraďovacieho systému: dvojitá eliminácia a rozstrely",
      "icon": "🌳",
      "items": [
        {
          "title": "Jednoduchá a dvojitá eliminácia",
          "content": "Pod 'Knockout Settings' si vyberiete formát pavúka: jednoduché alebo dvojité odstránenie. Pri dvojitej eliminácii porazený zo skupiny víťazov klesá do skupiny porazených a vypadne až po druhej porážke; porazení v kole víťazov sa stretnú s víťazmi zhodujúceho sa kola porazených, takže nedochádza k okamžitému odvetnému zápasu. Dvojitá eliminácia zatiaľ nie je dostupná pre tímové knockouty – nastavenie je možné uložiť, ale generovanie 1. kola je potom odmietnuté.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Režim veľkého finále",
          "content": "Iba dvojitá eliminácia: s „jednotným finále (bez resetu)“ víťaz veľkého finále vyhrá turnaj, aj keď pochádza zo skupiny porazených. Pri „resetovaní pavúka (spravodlivé dvojité finále)“ je naplánovaná hra s jedným resetom, ak porazený hráč z pavúka porazených vyhrá prvé veľké finále – potom majú obaja presne jednu porážku. Vyžrebované veľké finále sa musí vždy rozhodnúť ručne.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Pravidlá rozstrelu pre nerozhodnuté zápasy",
          "content": "Štyri režimy: „manuálny“ (rozhodca vyberie víťaza), „iba armagedon“, „blitz playoff → armageddon“ a „reťaz FIDE: rýchly → blitz → armageddon“. Rýchla a blesková fáza sú dve hry, armagedon je jedna. Armagedon je asymetrický: biely musí vyhrať, remíza sa počíta ako víťazstvo čierneho — preto reťaz vždy končí. Súčasne sú nakonfigurované časové ovládacie prvky pre rýchly, bleskový a armagedon (biela/čierna).",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Ako prebieha kolo rozstrelu",
          "content": "Keď vygenerujete ďalšie kolo, systém vytvorí samostatné kolo rozstrelu iba pre nerozhodnuté zápasy – obsahujúce iba dotknuté dvojice a označené svojou fázou (rýchle play-off, bleskové play-off, armagedon). Zahrajte si toto kolo a potom vygenerujte ďalšie kolo znova. Pre tímy rýchle a bleskové prehratie všetkých dosiek, zatiaľ čo armagedon je iba hracia plocha 1, s kurzom na remízu, ktorý pripadá hosťujúcemu tímu."
        },
        {
          "title": "Ručné rozhodnutie nerozhodnutých zápasov",
          "content": "V „manuálnom“ režime – alebo po vyčerpaní reťazca – systém hlási, že aspoň jeden zápas skončil remízou. Dialógové okno „Vyriešenie vyžrebovaných vyraďovacích zápasov“ vám umožňuje vybrať víťaza na zápas a vygenerovať ďalšie kolo. Rozhodnutie je kontrolované a je možné ho prepísať opätovným výberom."
        },
        {
          "title": "Čo sa zablokuje po 1. kole",
          "content": "Hneď ako je 1. kolo spárované, formát pavúka, hry na zápas a spôsob seedovania sú uzamknuté (HTTP 409); pravidlo rozstrelu a jej ovládacie prvky času zostávajú upraviteľné. Editor ručného výsevu drag-and-drop je k dispozícii len pre jednotlivé vyraďovačky s „ručným“ spôsobom výsevu a pred prvým kolom. V rámci viacfázovej postupnosti vyraďovacia fáza nasadzuje svoje kvalifikácie z prechodu, takže tam neplatí turnajová metóda nasadzovania.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Zobrazenia a označenia kôl",
          "content": "Na stránke párovania môžete prepínať medzi stromom pavúka a zoznamom kôl; pri dvojitej eliminácii sa víťazná skupina, skupina porazených a veľké finále vykresľujú oddelene. Verejný pavúk sa nachádza na /public/tournaments/<slug>/bracket. Označenia kôl sú odvodené: finále, semifinále, štvrťfinále, inak „kolo 16/32/...“, plus „porazení R n“, „veľké finále“, „veľké finále (reset)“ a „zápas o 3. miesto“."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: listina, náhľad a súbor hlásenia",
      "icon": "🧾",
      "items": [
        {
          "title": "Odkiaľ pochádza listina DWZ",
          "content": "Zoznam DWZ sa nenahráva, ale synchronizuje sa automaticky cez rozhranie REST na portáli hodnotenia nemeckej federácie. Na /rating-listoch sa zobrazí zoznam DWZ s dobou platnosti, počtom hráčov a dátumom importu; tlačidlá pre nahrávanie a opätovnú synchronizáciu sa vzťahujú len na zoznamy FIDE.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Denná synchronizácia",
          "content": "Synchronizácia DWZ sa spúšťa denne o 03:00 a pri spustení servera, ak je existujúci zoznam starší ako sedem dní. Ak sa údaje portálu hodnotenia od posledného importu nezmenili, import sa preskočí – zoznam, ktorý vyzerá ako „neaktualizovaný“, je zvyčajne správny a nie poškodený. Nútený opätovný import je dostupný iba prostredníctvom spúšťača úlohy správcu. Každý chod vytvára záznam úlohy; Importy DWZ a FIDE sa navzájom blokujú, takže server nikdy nevykonáva dva veľké importy naraz.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Náhľad DWZ v turnaji",
          "content": "Stĺpec „Ukážka DWZ“ odhaduje nový DWZ po každom kole podľa nemeckých ratingových predpisov (koeficient rozvoja s akceleráciou mládeže pod 20 a brzdením pod DWZ 1300 so záporným skóre). Prepadnutia a byes sú ignorované. Nehodnotení hráči získajú prvé DWZ až po najmenej piatich hrách proti hodnoteným súperom. Základom je rating zmrazený na začiatku turnaja. Náhľad je vyslovene neoficiálny — smerodajné je vlastné hodnotenie federácie.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "Dôležitý je index DWZ",
          "content": "DWZ sa zobrazí ako „hodnotenie – index“ (napr. 1900 – 65). Index obmedzuje, ako ďaleko sa môže hodnotenie posunúť, a automaticky pochádza zo zoznamu DWZ. Pre hráča zadaného rukou bez indexu náhľad používa skôr čiapku pre etablovaných hráčov než veľmi tesnú čiapku pre začiatočníkov. DWZ 0 znamená „žiadne národné hodnotenie“ – členovia federácie bez DWZ sa v zozname zobrazujú takto."
        },
        {
          "title": "Vytvorenie súboru hlásenia DWZ",
          "content": "„Export DWZ“ v prehľade turnaja vytvorí súbor XML pre hodnotiaci portál (schéma DSB_DWZ_TournamentReport 2.5) pre každý typ turnaja. Zahrnuté sú len dokončené kolá; vyraďovacie kolá rozstrelu (rýchly, bleskový, armagedon) sú vylúčené, kým fázy play-off sú zahrnuté. Tímové udalosti sú hlásené tabuľkou po tabuli ako jednotlivé hry. Identifikátor turnaja zostáva stabilný pri opakovaných exportoch, takže je možné porovnať opravy.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Čo si export vyžaduje",
          "content": "Ak chýbajú povinné údaje, export sa preruší s konkrétnym zoznamom nedostatkov namiesto vytvorenia nepoužiteľného súboru: miesto konania, časová kontrola, dátum začiatku, platný počet kôl, minimálne dvaja účastníci, aspoň jedna hodnotiteľná hra, plus rok narodenia a jedinečné štartovné poradie pre každého hráča. V správe sú mená dotknutých hráčov — vyplňte údaje a znova exportujte.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Verejné vyhľadávanie hráčov zväzu",
          "content": "Vyhľadávanie v zozname DWZ funguje aj bez prihlásenia (samoregistrácia, vyhľadávanie hráčov): minimálne dva znaky, obmedzené na 30 požiadaviek na IP za minútu. Hráč federácie má jeden záznam za klub – ten aktívny je smerodajný a určuje zobrazený klub."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Sprievodca a expertný režim",
      "icon": "🧭",
      "items": [
        {
          "title": "Sprievodca krok za krokom",
          "content": "Nové turnaje sa vytvárajú na /tournaments/new v piatich krokoch: typ, základné údaje, formát a kolá, bodovanie a rating, kontrola a vytvorenie. Výberom karty „Viacstupňové“ v kroku typu sa pridá krok s postupnosťou fáz. Krok kontroly presne ukazuje, čo sa uloží.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Návrh počtu kôl",
          "content": "Zadajte očakávaný počet hráčov a sprievodca navrhne počet kôl (napr. 5 kôl do 8 hráčov, 7 do 32, 9 do 64). Obrázok je informatívny a neukladá sa. Pri turnajoch s každým a vyraďovacím turnajom sa počet kôl aj tak odvodzuje zo zoznamu hráčov."
        },
        {
          "title": "Expertný režim",
          "content": "'Prepnúť do expertného režimu' otvorí /turnaje/nové/expert s rovnakým formulárom ako nastavenia turnaja – každá karta na jednej obrazovke, bez sprievodcu krok za krokom. Ukladá tou istou cestou, takže výsledok je rovnaký.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Živý prenos partií",
      "icon": "🎥",
      "items": [
        {
          "title": "Tri druhy zdrojov",
          "content": "Karta „Vysielanie“ je miesto, kde nastavíte živý zdroj: „PGN URL“ (nepretržite aktualizovaný súbor PGN publikovaný vysielaním DGT LiveChess, LiveChess Cloud alebo Lichess), „PGN upload“ (súbor do veľkosti 2 MB; opätovné nahranie nahrádza predchádzajúce hry) alebo „DGT LiveChess“ (priame pripojenie k serveru LiveChess na serveri LiveChess). Interval dotazovania je konfigurovateľný.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relé pre cloudové inštalácie",
          "content": "Ak OpenPairing beží v cloude, nemôže sa dostať do siete miesta konania. V takom prípade spustite pribalený reléový skript (scripts/broadcast-relay.ts) na turnajovom notebooku s adresou LiveChess, adresou URL na príjem a tokenom zobrazeným pri vytváraní zdroja; posúva to hry smerom von.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Priradenie partií k párovaniu",
          "content": "Hry sa priraďujú k párovaniu v tomto poradí: manuálne mapovanie, potom číslo šachovnice z PGN (s nastaviteľným posunom čísla šachovnice) a nakoniec priraďovanie mien. Ak to zostane nejednoznačné, hra sa označí ako nezodpovedaná a nikdy sa neuhádne – priradíte to sami v dialógovom okne.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Výsledky z prenosu",
          "content": "Voliteľne môže vysielanie navrhnúť výsledky. Návrhy sú v rovnakom rade ako príspevky hráčov a nikdy sa nepoužijú automaticky – schválenie zostáva na vás.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Verejná stránka partií",
          "content": "Diváci sledujú nástenky na /public/turnaje/<slug>/hry: diagram, hodiny, výsledok a prehliadač hry na prechádzanie ťahmi; živé hry najskôr zoradiť a stránka sa sama obnoví. PGN kola alebo celého turnaja si môžete stiahnuť. Hry Chess960 sú analyzované správne.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Obrázky, fotografie a text turnaja",
      "icon": "🖼️",
      "items": [
        {
          "title": "Baner a fotogaléria",
          "content": "Karta 'Médiá' je miesto, kde môžete nahrať banner pre vrchnú časť stránky verejného turnaja a až 20 fotografií galérie (každá 5 MB, JPEG/PNG/WebP; ich veľkosť sa zmení na strane servera a uložia sa ako WebP). Zmeňte ich poradie potiahnutím; titulky sú voliteľné.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Schvaľovanie fotografií hráčov",
          "content": "Hráči môžu prostredníctvom portálu prispievať vlastnými fotografiami. Zobrazia sa až po vašom schválení v časti „čaká na schválenie“; verejné sú vždy iba schválené obrázky z galérie. Titulky sú odstránené zo strany servera HTML.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Popis turnaja",
          "content": "Karta 'Popis' obsahuje bohatý textový editor (nadpisy, zoznamy, citáty, odkazy, tabuľky) pre voľný turnajový text zobrazený na verejnej stránke. Text môže byť udržiavaný v nemeckom aj anglickom jazyku."
        },
        {
          "title": "Importovanie existujúceho oznámenia",
          "content": "Namiesto prepisovania nahrajte existujúce oznámenie ako.docx,.odt,.pdf alebo.rtf (max. 10 MB). Text sa skonvertuje a zostane upraviteľný v editore; obrázky sa neprenášajú. Pred uložením to skontrolujte – import nahradí aktuálny text.",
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
      "title": "Záznam činností a spory o výsledky",
      "icon": "📜",
      "items": [
        {
          "title": "História turnaja",
          "content": "Karta „Aktivita“ zaznamenáva každú zmenu v turnaji – od generovania párov cez opravy výsledkov až po uzavretie fázy. Filtrujte podľa závažnosti (informácie, upozornenie, kritický), aktéra (rozhodca, systém, hráč na portáli), entity a časového rozsahu; každý záznam sa rozšíri na porovnanie pred/po. Vlastník môže protokol exportovať ako CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Verejná história",
          "content": "Podmnožina udalostí sa tiež objavuje na /public/turnaje/<slug>/activity. Osobné polia (e-mail, telefón, dátum narodenia, adresa, členské a FIDE čísla) sú odstránené a interné udalosti zostanú úplne súkromné.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Spory o výsledky",
          "content": "Keď hráč napadne potvrdený výsledok, vznikne spor. /turnaje/<id>/disputes uvádza každý prípad s kolom, hráčmi, nárokovaným výsledkom, dôvodom a stavom (nevybavený, vyriešený, zamietnutý). Stránka momentálne nie je prepojená z panela kariet a otvára sa prostredníctvom svojej adresy. Vyriešenie sporu môže priniesť opravený výsledok – zapíše sa späť do párovania, výsledku na šachovnici a skóre kola a skontroluje sa.",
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
      "title": "Zálohy, obnovenie a import",
      "icon": "💾",
      "items": [
        {
          "title": "Automatické body obnovenia",
          "content": "Pred rizikovými operáciami si systém urobí zálohu sám. Spúšťač je uvedený vedľa: generovanie párovania, regenerované párovanie, upravené párovanie, prepísanie výsledku, vymazanie kola, hromadný import prehrávača, konverzia typu, pred obnovením — plus „manuál“ pre body, ktoré si sami vytvoríte.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Obnovenie a sťahovanie",
          "content": "Na karte „Zálohy“ je možné stiahnuť, odstrániť alebo obnoviť každý bod. Obnovenie nahradí všetky aktuálne turnajové dáta dátami zo zálohy – dialógové okno uvádza, že to nie je možné vrátiť späť a najskôr sa automaticky zaznamená bod „pred obnovením“."
        },
        {
          "title": "Vytvorenie turnaja zo záložného súboru",
          "content": "Zoznam turnajov ponúka „Importovať zálohu“: záložný súbor JSON sa stane novým turnajom – užitočný na prevzatie turnaja z inej inštalácie alebo na opätovné čítanie archivovanej udalosti.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Import z TRF URL",
          "content": "„Importovať z URL“ načíta súbor FIDE TRF priamo z verejnej adresy (napr. export Lichess Swiss TRF alebo odkaz vytvorený SwissChess, JaVaFo alebo bbpPairings) a vytvorí nový turnaj s hráčmi, kolami a výsledkami. Akceptované sú iba súbory TRF; interné adresy sú zablokované a veľkosť a trvanie sú obmedzené.",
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
          "title": "Povolenie a výber režimu",
          "content": "Prepínač „Chess960 (Fischer Random)“ spôsobí, že každá hra začína od vylosovanej pozície; párovanie, farby a hodnotenie sú nezmenené. Režim pozície rozhoduje o tom, ako často sa žrebuje nová pozícia: jedna pozícia na celý turnaj, jedna na kolo (bežná voľba) alebo jedna na hru/kartu.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Čísla pozícií",
          "content": "Pozície sú označené ich Scharnaglovým číslom 0 až 959; číslo 518 je klasická štartovacia pozícia. Pre režim „jedna pozícia pre celý turnaj“ môžete pripnúť pevné číslo; ponechanie poľa prázdne žrebuje náhodne, keď sa vygeneruje 1. kolo."
        },
        {
          "title": "Zmena a nové žrebovanie",
          "content": "„Zmeniť pozíciu“ vám umožňuje nastaviť iné číslo pre kolo alebo jednu hru, zadať platný Chess960 FEN, prekresliť alebo prekresliť každú partiu kola; FEN je možné skopírovať pre dosky a displeje. Samotný spínač Chess960 sa uzamkne, keď je spárované kolo 1 – pozície na kolo zostávajú meniteľné.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Ďalšie nástroje pre deň turnaja",
      "icon": "🧰",
      "items": [
        {
          "title": "Prezeranie turnajov iných rozhodcov",
          "content": "Ako rozhodca si môžete prečítať každý turnaj na platforme – prehľad, hráčov, tímy, páry, poradie, správy a nastavenia ako plochu určenú len na zobrazenie, plus exporty údajov TRF, DWZ a Excel. Oblasti s osobnými alebo citlivými údajmi zostanú skryté: denník aktivít, zoznam spolupracovníkov, zálohy, registrácie, nahlásenia, médiá a spory. Nemôžete nič zmeniť – to si vyžaduje vlastníctvo alebo spoluprácu.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Prehľad prezentácie a QR",
          "content": "Keď je check-in povolený, informačný panel počíta prihlásených, čakajúcich a celkový počet hráčov a zobrazuje metódu pre každý záznam. „Naskenovať QR kód“ kontroluje hráčov cez kameru (kódy sú podpísané a overené na strane servera). „Označiť neprítomných ako neaktívnych“ označí každého hráča, ktorý sa neprihlásil, ako neaktívneho naraz, takže nie sú spárovaní.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Kontrolný zoznam pred párovaním",
          "content": "Na stránke párovania otvorí „Kontrolný zoznam“ prehľad jednotlivých hráčov so skóre, históriou farieb vo všetkých kolách, predchádzajúcimi súpermi vrátane ich skóre a stavom plaváka (nahor alebo nadol). Toto je klasická kontrola pred zverejnením párovania.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatické vyplnenie harmonogramu",
          "content": "Na karte „Plán“ „Automatické dopĺňanie“ odvodzuje dátum každého kola od dátumu začiatku, času začiatku a intervalu (denne, každé 2 dni, týždenne alebo bezplatný počet hodín). Jednotlivé dátumy je možné dodatočne prepísať; 'Clear' resetuje všetko."
        },
        {
          "title": "Presun hráčov do sesterského turnaja",
          "content": "Ak sa niekto zaregistroval v nesprávnej sekcii, „Presunúť“ ho presunie do iného turnaja toho istého podujatia. Funguje to len vtedy, keď ani jeden turnaj nezačalo kolo; začiatočné poradie, priradenie rady a zmrazené počiatočné hodnotenie sa prepočítajú v cieli a pohyb sa skontroluje.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Kontroly pred 1. kolom a UX pomocníci",
      "icon": "⚠️",
      "items": [
        {
          "title": "Upozornenie na zoradenie pred 1. kolom",
          "content": "Pred spárovaním prvého kola systém kontroluje, či sú účastníci triedení ratingom (a pre tímy je správna rada). Ak nie, varovanie uvádza postihnutých hráčov alebo šachovnice. Môžete spárovať tak ako tak, alebo opraviť druh skôr.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Nápoveda priamo v nastaveniach",
          "content": "Konfiguračné obrazovky pre prestávky, kategórie a výhry nesú krátke vysvetlenie každého termínu. Zriedkavo použité možnosti už nevyžadujú prevrátenie späť do príručky.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Pomocné hodnotenia na dve desatinné miesta",
          "content": "Hodnoty tesnosti stožiarov sa kladú na dve desatinné miesta (napr. 12,50 namiesto 12,5). Tým sa zabráni zámene s bodmi a zhoduje sa s výstupom správy typu DSB."
        },
        {
          "title": "Prihlasovanie iba na pozvánku",
          "content": "V nastavení turnaja môžete udalosť označiť len ako pozvánku. Systém generuje tajný registračný token; registračná stránka je dosiahnuteľná iba cez token URL. Turnaj zostáva verejne viditeľný, ale účasť je kontrolovaná.",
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
      "title": "Prehľad administrácie",
      "icon": "🛡️",
      "items": [
        {
          "title": "Prístup cez /admin",
          "content": "Užívatelia s úlohou ADMIN alebo SUPER ADMIN získať špecializovanú sekciu pod /admin s tromi záložkami: Práca, Systém, a Užívatelia. ARBITER, PLAYER a VIEWER role nemôžu vstúpiť a sú presmerované na /turnaje (alebo /me pre PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Roly a oprávnenia",
          "content": "Päť rolí, najnižší až najvyšší prístup: VIEWER (vyhradený pre budúcu úlohu čítaného len rozhodcu; nemôže byť pridelený v tomto vydaní). PLAYER (vlastné údaje hráča + prístup k čítaniu; môže držať viac prepojených riadkov hráča v mene detí alebo stážistov). ARBITER (vlastné turnaje + akceptovaná spolupráca). ADMIN (všetky turnaje/podujatia/ratingové zoznamy, správa používateľov pre roly, ktoré nie sú admin-tier). SUPER ADMIN (všetko vyššie, plus podpora ostatných do úrovne admin, prístup k /api/admin/systém, a deštruktívne práce, ako je záložný-purger). Iba existujúci SUPER ADMIN môže udeliť ADMIN alebo SUPER ADMIN.",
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
      "title": "Vystupovanie za iného používateľa",
      "icon": "🎭",
      "items": [
        {
          "title": "Prihlásenie ako iný používateľ",
          "content": "Z záložky Užívatelia, ADMIN môže napodobňovať iného užívateľa Pôvodný admin zostáva prepojený v pozadí.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Baner a bezpečnosť",
          "content": "Zatiaľ čo napodobňovanie je aktívne, každá stránka zobrazuje banner s menom napodobňovaného používateľa a meno pôvodného správcu. Banner sedí v normálnom toku dokumentov (nie lepkavé), takže sa neprekrýva s navbarom."
        },
        {
          "title": "Ukončenie vystupovania za iného používateľa",
          "content": "POST /api/auth/end-impersonation ukončí reláciu a obnoví pôvodný účet. Anonymní volajúci získať 401, overené volajúci bez aktívneho napodobňovania získať 400",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Správa používateľov",
      "icon": "👤",
      "items": [
        {
          "title": "Zoznam a vytvorenie používateľov",
          "content": "Karta Užívatelia uvádza každý účet s e-mailom, rolou a dátumom vytvorenia. \"Vytvorte si nové\" ustanovenia pre používateľa s dočasným heslom, že heslo je zobrazené raz."
        },
        {
          "title": "Zmena roly",
          "content": "Kliknutím sa zmení úloha užívateľa. Systém boottrap admin je chránený proti náhodnému demotion",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Obnovenie hesla",
          "content": "'Resetovať heslo' generuje nové dočasné heslo pre užívateľa. Užívateľ je vyzvaný, aby ho zmenil pri ďalšom prihlásení."
        },
        {
          "title": "Odstránenie používateľa",
          "content": "Odstránenie užívateľských kaskád prostredníctvom svojich turnajov podľa schémy; to by malo byť vykonané zámerne."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Úlohy a manuálne spúšťače",
      "icon": "⚙️",
      "items": [
        {
          "title": "Spustiť úlohy",
          "content": "Z karty Jobs môžete ručne spustiť tri pozadie úlohy: DWZ synchronizácia (opätovne importovať zoznam hodnotení), DB zálohovanie (postreSQL skládka), a zálohovanie čistiť (vymazať staré zálohy za zachovanie politiky). Každý štart zaznamenáva JobRun riadok.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Živý výstup (SSE)",
          "content": "Zatiaľ čo práca beží svoje výstupné prúdy do prehliadača cez Server-Sent Events. Vidíte pokrok, chyby a konečný stav bez opätovného načítania."
        },
        {
          "title": "História úloh",
          "content": "JobRuns pretrvávajú so štartovými/koncovými časovými pečiatkami, trvaním, stavom výstupu a výstupom. Použite históriu na overenie, napr. včerajší záložný krokodíl skutočne uspel."
        },
        {
          "title": "Vynútená resynchronizácia DWZ",
          "content": "Manuálne DWZ spúšťa ignoruje heuristiku a opätovne dováža zoznam DSB úplne. Užitočné, keď stale dáta pretrváva po zmene zoznamu.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Stav systému",
      "icon": "📈",
      "items": [
        {
          "title": "Databáza a migrácie",
          "content": "Systémová záložka sonduje DB pripojenie a zobrazuje najnovšiu použitú migráciu Prismy. Užitočné pre potvrdenie, že všetky bežiace struky/kontajnery sú na rovnakej schéme."
        },
        {
          "title": "Stav cronu",
          "content": "Pre každý vstavaný cron (DWZ synchronizácia, zálohovanie, záložná čistka, denné zhrnutie) je zobrazená časová pečiatka posledného úspešného spustenia. Chýbajúci záznam znamená, že práca nebola vykonaná alebo je zdravotne postihnutá."
        },
        {
          "title": "Premenné prostredia",
          "content": "Kritické env premenné (DATABASE URL, NEXTAUTH URL, SMTP *, ADMIN NOTIFICATION EMAIL, atď.) sú uvedené so stavom ich prítomnosti Umožňuje rozpoznať konfiguračné medzery bez úniku tajomstiev.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informácie o behu",
          "content": "Zobrazí sa verzia uzla, čas servera a uzáver uzol kontajnera (1536 MB). Čiapka je zámerná: vystaví sa mimopamäti pred ukončením procesu OOM-zabijak jadra."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Upozornenia na chyby",
      "icon": "📧",
      "items": [
        {
          "title": "Príjemca",
          "content": "Ktokoľvek je nakonfigurovaný v ADMIN NOTIFICATION EMAIL prijíma kritické e-maily. Ak je deaktivovaný, upozornenia sú ticho upustil"
        },
        {
          "title": "Čo spustí upozornenie",
          "content": "Upozornenia na: HTTP 5xx odpovede, monitorované 4xx kódy (403/409/413), neúspešný dovoz (ratingové zoznamy, TRF), neúspešné zálohy, nezachytené výnimky a OOM ruší.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplikácia",
          "content": "Identické chyby sú vytesnené cez posuvné okno (odtlačok prsta + kategória), takže 5xx búrka nevytvára stovky e-mailov. Dĺžka okna je konfigurovateľná prostredníctvom ADMIN NOTIFICATION DEDUP MINUTES."
        },
        {
          "title": "Pozorovateľ OOM (Sidecar)",
          "content": "Samostatný Docker kontajner sleduje protokoly kontajnera aplikácie pre OOM / prerušiť vzory a e-maily admin aj v prípade, že proces aplikácie už nie je funkčný. Zostaňte informovaní cez ťažké havárie.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Denný súhrn",
          "content": "Nepovinne kron odošle denne stráviť každé varovanie z posledných 24 hodín Užitočné na sledovanie vecí, ktoré lietali pod radarom.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Adresáre, rebríčky a záznam auditu",
      "icon": "🗂️",
      "items": [
        {
          "title": "Ďalšie karty správcu",
          "content": "Okrem Jobs, System a Users je tu záložka 'Clubs' a – len pre SUPER_ADMIN – 'Audit log'. V protokole auditu sú uvedené používateľské udalosti (vytvorené, aktualizované, zmenená rola, vymazaná, odcudzená identita, reset hesla) a zmeny systémových nastavení s časovou pečiatkou, aktérom a dotknutým účtom, 50 záznamov na stránku.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Opätovné zostavenie adresára klubov a rebríčkov",
          "content": "Verejný klubový adresár a hodnotenie hráčov sú odvodené od ratingových zoznamov a sú prebudované po každom úspešnom importe DWZ alebo FIDE (druhy práce „prebudovanie klubového adresára“ a „prebudovanie rebríčka“). Neúspešné prebudovanie ponechá samotný import platný; prestavbu je možné spustiť aj ručne a všetko, čo chýba, sa doplní pri štarte servera.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Súradnice klubu",
          "content": "Karta 'Kluby' je miesto, kde sa uchovávajú súradnice pre mapu klubu; združený adresár miest automaticky doplní chýbajúce miesta. Kluby, ktoré sa už nenachádzajú v žiadnom zozname, sa vynulujú, nie vymažú, takže raz zadané súradnice sa zachovajú.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Import ratingovej listiny (idempotentný)",
      "icon": "🔁",
      "items": [
        {
          "title": "Pokračovanie po čiastočnom zlyhaní",
          "content": "V prípade, že import do ratingového zoznamu prejde (napr. sieťový štikút), ďalší beh pokračuje tam, kde skončil, a nie od začiatku. Implementované prostredníctvom čiastočných jedinečných indexov (pkz pre DWZ, fideId pre FIDE) a skipDuplicáty."
        },
        {
          "title": "Atomická výmena",
          "content": "Opätovné nahrávanie zoznamu nie je najprv utrieť starý stôl Až na konci sa systém atómovo vymení na nový zoznam, takže nie je žiadne prázdne vyhľadávacie okno.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Čiastočné údaje sú skryté",
          "content": "Pri verejnom vyhľadávaní nie je vystavený dovoz, ktorý ešte nie je dokončený. Hráči nikdy nevidia \"pol-naložené\" zoznam uprostred importu."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "AI asistenti (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Čo ponúka server MCP",
          "content": "OpenPairing prevádzkuje server Model Context Protocol na adrese /api/mcp (Streamable HTTP), takže AI asistenti ako Claude môžu priamo vyhľadávať šachové údaje. Na verejné nástroje nepotrebujete účet: zverejnené turnaje s poradím, párovaniami, krížovými tabuľkami, pavúkmi, harmonogramami a partiami v PGN, vyhľadávanie hráčov DWZ/FIDE a história ratingu, kluby, rebríčky a starý archív DWZ.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Konfiguračný súbor pre klientov HTTP",
          "content": "Klienti, ktorí prijímajú vzdialené servery MCP v konfigurácii JSON mcpServers (napríklad Cursor), potrebujú len tento záznam, bez účtu. V Claude Desktop alebo na claude.ai namiesto toho pridajte vyššie uvedenú adresu ako vlastný konektor (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (príkazový riadok)",
          "content": "Spustite tento príkaz vo svojom projekte, aby ste zaregistrovali server v Claude Code; pridajte --scope user, aby bol dostupný vo všetkých projektoch. V Claude Code príkaz /mcp ukáže, či pripojenie funguje.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klienti iba so stdio",
          "content": "Klienti, ktorí dokážu spúšťať iba lokálne programy (stdio), napríklad claude_desktop_config.json v Claude Desktop, sa pripájajú cez most mcp-remote. Vyžaduje Node.js; npx ho stiahne pri prvom spustení.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Rozhodcovia a správcovia: osobný API token",
          "content": "S osobným API tokenom, odosielaným ako hlavička Authorization, získajú rozhodcovia a správcovia celý katalóg: nastavenie turnaja, hráčov, kolá, výsledky, exporty a administráciu. Token môže to, čo povoľuje vaša rola, buď len čítanie, alebo čítanie aj zápis; nevratné akcie, ako je mazanie alebo resetovanie, navyše vyžadujú samostatný príznak 'Allow destructive actions' (povoliť deštruktívne akcie). Pridajte do URL ?profile=lean (90 nástrojov), core (154, predvolené) alebo full (187) a vyberte si tak sadu nástrojov.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Vytvoriť API token", "url": API_TOKENS_URL }
        },
        {
          "title": "Token v Claude Code a klientoch stdio",
          "content": "V Claude Code odovzdajte token pomocou --header, ako je znázornené. Pre mcp-remote pridajte \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" do args a v env nastavte OPENPAIRING_AUTH na \"Bearer opk_…\", vďaka čomu sa token neobjaví vo výpisoch procesov.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Štruktúra projektu a konvencie",
      "icon": "📁",
      "items": [
        {
          "title": "Adresáre",
          "content": "src/app/ (Next.js App Router), src/lib/ (obchodná logika), src/components/ (UI), prisma/ (schema, migrácie, seed), e2e/ (Playwrightove testy + upínacie zariadenia), bin/ (externé dvojice). Cesta alias '@/' poukazuje na 'src/'."
        },
        {
          "title": "Prečítajte si CLAUDE.md a AGENTS.md",
          "content": "Oba súbory v koreňovom kryte projektových pravidiel. Zaznamenajú, že Next.js 16 má prelomové zmeny"
        },
        {
          "title": "Tech Stack",
          "content": "Ďalšie.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (external)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "Skripty NPM",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (vývojový server na localhost:3000), npm run build (produkčný build), npm run lint (ESLint), npm test (jednorazový beh Vitestu), npm run test:watch (Vitest v režime sledovania)."
        },
        {
          "title": "Stiahnutie externých binárnych súborov",
          "content": "npm run install-bbp stiahne spustiteľný súbor bbpPairings do ./bin/. npm run install-javafo stiahne alternatívny párovací program JaVaFo. Bez nich generovanie párovania švajčiarskeho systému zlyhá."
        },
        {
          "title": "Testovacie údaje (seed)",
          "content": "npm run seed spustí prisma/seed.ts a vytvorí asi 70 ukážkových turnajov všetkých siedmich typov turnajov (každý stav), k tomu podujatie a dve listiny ratingov. Všetky majú predponu 'DEMO ' (slugy 'demo-…'); riadky 'TEST ' zo staršieho seedu sa upracú. Offline verzia načíta rovnaké údaje zo svojho prázdneho zoznamu turnajov ('Načítať ukážkové turnaje') a znova odstráni presne tieto údaje."
        },
        {
          "title": "End-to-end testy",
          "content": "npm run test:e2e spustí sadu testov Playwright cez ./e2e/run.sh. test:e2e:api spúšťa iba API driver, test:e2e:ui iba UI driver. Oba používajú rovnaké testovacie dáta z e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Databáza a Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Vytvorenie migrácie",
          "content": "npx prisma migrant dev --name <name> generuje novú migráciu z modifikovanej prisma/schema. Prisma a platí pre dev DB."
        },
        {
          "title": "Regenerovať klienta",
          "content": "npx prisma generuje obnovenie generovaného klienta Prisma. Výstupná cesta: src/genered/prisma"
        },
        {
          "title": "Modely schémy",
          "content": "Základné modely: Užívateľ, Turnaj, Hráč, Team/TeamMembly, Round, Pairing, TeamPairing/BoardPairing. Konfig: TibreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops: JobRun, turnajCollaborator, ErrorNotifikation, ZálohaHeartbeat, MagicLinkToken, HesloResetToken."
        },
        {
          "title": "Lokálny Postgres",
          "content": "Docker compose up -d spustí PostgreSQL 16 kontajner plus zálohovanie a Sidecars OOM-watcher. Profil Caddy sa aktivuje iba v 'produ'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testy",
      "icon": "🧪",
      "items": [
        {
          "title": "Nastavenie Vitest",
          "content": "Vitest.config.ts má globály povolené (nepopisuje/neopisuje/očakáva dovoz potrebný) a pozná alias \"@/.\" Súbor nastavenia: src/test/setup-intl.ts (i18n upínacie prípravky)."
        },
        {
          "title": "Spustenie jedného testu",
          "content": "npx vitest beh src/lib/kategória npx vitest run src/lib/tiebreak/koya.test.ts jeden súbor. Testy naživo tests / priečinky vedľa zdroja."
        },
        {
          "title": "Reálne TRF fixtures",
          "content": "e2e/fixtures/ drží 11 skutočných súborov SwissChess TRF pre dymový postroj. Pri zmene formátu súborov I/O vždy testujte proti skutočným súborom výrobcov, nielen ručne vyrábané vzorky.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "E2e/run.sh pozná vodičov \"api\" a \"ui.\" Stratégia vzor umožňuje rovnaký skúšobný prípad spustiť buď žiadosť HTTP alebo prostredníctvom UI"
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Body rozšírenia",
      "icon": "🧩",
      "items": [
        {
          "title": "Pridanie párovacieho programu",
          "content": "Vytvorte nový párovací program implementujúci rozhranie programu v src/lib/pairing/ a zaregistrovať ho v engine.ts. Komunikácia je cez TRF (trf-writer.ts a výstup-parser.ts)"
        },
        {
          "title": "Pridanie pomocného hodnotenia",
          "content": "Napíšte čistú funkciu do src/lib/tiebreak/ s podpisom (kontext: TiebreakContext) => číslo[] a zaregistrujte ju v registri.ts. Pre tímové varianty sa odráža v tímovom registri.ts/team-calculator.ts. Testy v spoločnom umiestnení tests /."
        },
        {
          "title": "Filtre kategórií",
          "content": "src/lib/category/ definuje štyri typy filtrov: AGE (mládež), AGE_MIN (seniori), RATING a GRADE (rozsah školských ročníkov). Nové filtre majú rovnaký vzor: čistá funkcia + schéma Zod v src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacionalizácia",
      "icon": "🌍",
      "items": [
        {
          "title": "Nastavenie next-intl",
          "content": "next-intl s predvolenou locale nemčinou, cookie-based, bez predpony URL. Preklady žijú v správach/de.json a správach/en.json. Stránka servera cez GetPreklady (() od next-intl/server."
        },
        {
          "title": "Stránka pomocníka je samostatná",
          "content": "Táto stránka Pomocníka (src/app/help/content.ts) zámerne má svoje vlastné doslova (contentDe a obsahEn), nie v správach/. To udržuje v-applic pomoc texty a nápovedu odčlenený"
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Inštrumentácia a autentifikácia",
      "icon": "🔬",
      "items": [
        {
          "title": "Háky pri štarte servera",
          "content": "Src/inštrumentation.ts implementuje register Next.js' [] (env validation, admin bootstrap, DWZ + backup-purger crons, unhandledRejection/necaughtFrection manipulants) a onRequestError [], ktorý presmeruje chyby route-handler na administrátora."
        },
        {
          "title": "Pomocné funkcie autentifikácie",
          "content": "Src/lib/auth-helpers.ts poskytuje požiadavkuAuth [], vyžadujeTournamentAccess() (vlastníctvo + kontrola spolupracovníka) a vyžadujeAdmin() (ADMIN role). Trasy API by mal vždy strážiť jeden z týchto pomocníkov a nie ad hoc kontroly."
        },
        {
          "title": "Notifikátor pre administrátorov",
          "content": "src/lib/notify/notify-admin.ts je centrálne miesto vstupu pre zápisy. Nikdy nehádže, deduplikuje odtlačkom prsta+kategóriou+okná a je drôtová cez SMTP. Kategórie sa uchovávajú v src/lib/notify/kategórie.ts (HTTP 5XX, BACKUP FAILURE, DOVOZ FAILURE, UNCAUGHT EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
