import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (cs); structure mirrors content.ts.
export const contentCs: HelpContent = {
  "pageTitle": "Nápověda",
  "pageSubtitle": "Vítejte v OpenPairing — systému pro řízení šachových turnajů. Zde najdete přehled všech funkcí.",
  "tocTitle": "Obsah",
  "playerSectionTitle": "Pro hráče, rodiče a trenéry",
  "arbiterSectionTitle": "Pro rozhodčí a ředitele turnajů",
  "adminSectionTitle": "Pro správce",
  "developerSectionTitle": "Pro vývojáře",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Veřejná stránka turnaje",
      "icon": "🌐",
      "items": [
        {
          "title": "Živé pořadí a žebříčky",
          "content": "Každý zveřejněný turnaj má svou vlastní veřejnou stránku. Aktuální pořadí můžete zobrazit s body a pomocným hodnocením kdykoliv, aniž byste se museli přihlásit."
        },
        {
          "title": "Párování",
          "content": "Stránka párování ukazuje aktuální i minulá kola - kdo hraje koho, čísla desek a výsledky."
        },
        {
          "title": "Křížová tabulka",
          "content": "Křížová tabulka zobrazuje všechny individuální výsledky mezi hráči na první pohled. Zvláště užitečné pro turnaje systémem každý s každým."
        },
        {
          "title": "Seznam hráčů",
          "content": "Kompletní seznam všech registrovaných hráčů s jejich ratingy (Elo, DWZ) a klubové příslušnosti."
        },
        {
          "title": "Události a sesterské turnaje",
          "content": "Vícenásobné turnaje lze seskupit pod jednu událost (např. Open + U18 + senioři o jednom víkendu, nebo Standard + Blitz na stejném festivalu). Návštěva /public/events/[slug] pro sdílené centrum s přehledem a odkazy na každý sub- turnaj. Na každé stránce turnaje, pilulkový bar nad navigací seznamy sesterských turnajů - jedno kliknutí přepíná mezi nimi bez opětovného otevření náboje.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Oznámení o novém kole",
          "content": "Na veřejné stránce turnaje klepněte na „Upozornit mě“, povolte oznámení, vyhledejte své jméno (nebo startovní číslo) a uložte — bez účtu a bez e-mailu. Můžete vybrat až 20 hráčů na turnaj (např. jako rodič nebo trenér), v turnajích družstev také týmy, nebo „Celý turnaj“. Hned po uložení přijde potvrzení; pokud nepřijde, vaše zařízení oznámení blokuje. Jakmile rozhodčí vylosuje kolo, dostanete za každého hráče jedno oznámení se šachovnicí, barvou a soupeřem (nebo „volno“); u týmů zápas a — jakmile je zadaná sestava — šachovnici a barvu. Pokud rozhodčí párování změní, předchozí oznámení nahradí nové s označením „změna“, ale jen u dotčených hráčů; pokud je kolo smazáno, oznámení zní „staženo“. V turnajích každý s každým přijde první kolo hned, každé další, jakmile je předchozí kolo dohráno. Výsledky a pořadí se neposílají; oznámení starší než 2 hodiny se zahodí.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Oznámení: iPhone, vypnutí, pro každé zařízení",
          "content": "Na iPhonu a iPadu (iOS 16.4 nebo novější) fungují oznámení jen u webů na ploše: v Safari klepněte na Sdílet, zvolte „Přidat na plochu“, otevřete novou ikonu a klepněte tam na „Upozornit mě“. Chcete-li oznámení zastavit, znovu otevřete „Upozornit mě“ a odeberte jména nebo zvolte „Zastavit všechna oznámení“; oznámení můžete také zablokovat v prohlížeči. Vše samo skončí 14 dní po turnaji. Váš výběr platí jen pro zařízení, na kterém jste ho uložili — na druhém telefonu ho nastavte tam. Pokud rozhodčí obnoví zálohu turnaje, výběry se ztratí a musíte je uložit znovu.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Kiosk v hracím sále",
      "icon": "📺",
      "items": [
        {
          "title": "Co je kiosk?",
          "content": "Kiosek je bezchromovaný pohled na televizi nebo projektory v herně. To autorotuje přes párování, pořadí, nejnovější výsledky, křížová tabulka, vyřazovací pavouk a pořadí družstev - žádný navigační bar, žádný tisk banner. Otevřít /public/kiosk/<slug> přímo, nebo nechte rozhodčího použít stránku nastavení.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Odeslat výsledek z kiosku",
          "content": "Pokud rozhodčí umožňuje zadání výsledku (odešlete = 1 v URL kiosku), můžete klepnout na své jméno, vidět párování a nahlásit výsledek (bílá / černá). Předložení se v přehledu rozhodčího zobrazí jako \"čeká\" a je tam schváleno.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Externí stránky",
          "content": "Kiosek může také otočit externí webové stránky (sponzoři stránky, plány, federace) mezi výhledem na turnaj přes iframe. Některé stránky blokují iframe vkládání - které se stává viditelné v runtime."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Online registrace",
      "icon": "📝",
      "items": [
        {
          "title": "Samoregistrace",
          "content": "Pokud ředitel turnaje povolil online registraci, můžete se zaregistrovat přímo prostřednictvím veřejné turnajové stránky. Zadejte své jméno, klub, a volitelně ID FIDE nebo národní ratingové číslo."
        },
        {
          "title": "Vyhledávání hráčů DSB",
          "content": "Během registrace můžete hledat své jméno v německé databázi Chess Federation. Vaše DWZ a údaje o klubu jsou pak automaticky vyplněna.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Stav registrace",
          "content": "V závislosti na nastavení bude vaše registrace přezkoumána a schválena ředitelem turnaje, nebo okamžitě přijata."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portál hráče a účet",
      "icon": "🔑",
      "items": [
        {
          "title": "Přístup přes magický odkaz",
          "content": "Prostřednictvím hráčského portálu si můžete prohlédnout svá osobní turnajová data. Přístup je přes magický odkaz odeslaný na váš e-mail - není potřeba heslo."
        },
        {
          "title": "Osobní přehled",
          "content": "V portálu můžete vidět vaše dvojice, výsledky a aktuální pořadí. Zůstaňte v obraze po celou dobu turnaje."
        },
        {
          "title": "Účet hráče (PLAYER)",
          "content": "Registrace na turnaj automaticky vytvoří bezbariérový účet PLAYER pro vás. Přihlaste se na / přihlášení s magickým odkazem na Váš e-mail - bez hesla a bez samostatného sign- up kroku.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Váš přehled",
          "content": "/ Já vypíše každý turnaj, na který jste registrováni, s přímými pozicemi a dalším párováním. Rodiče a trenéři s více registrovanými hráči získat vícehráčské rozložení, které ukazuje jednu kartu na hráče.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registrovat více hráčů",
          "content": "Rodiče a trenéři mohou zaregistrovat více hráčů v jednom toku. Vztah (já, dítě, oddělení) je zachycen - pro \"sebe\", veřejný profil je automaticky požadován; pro děti, profile-tvrzení je zachována pro dítě dělat později.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Převést dítě na vlastní účet",
          "content": "Jakmile je dítě dost staré, rozdělený tok je přesune z rodičovského / trenérského účtu na vlastní účet PLAYER. Všechny záznamy hráčů a přenos veřejného profilu; záznam auditu zaznamenává pohyb.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Veřejný profil hráče",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilová stránka /public/players/…",
          "content": "Každý hráč má veřejnou profilovou stránku s kariérní DWZ graf, celoživotní statistiky (win- rate per rating band, barevný zůstatek, nejlepší soupeři), a plný seznam turnajů, které hráli."
        },
        {
          "title": "Převzít profil",
          "content": "Nežádaný profil je lehká stránka pouze pro čtení s tlačítkem 'Tvrzení'. Můžete si nárokovat e-mailovou linkou nebo přímo v místě konání pomocí walk-in kód vydaný rozhodcem.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Odznaky a ocenění",
          "content": "Profily shromažďují per- turnaje odznaky (např. stolní hrdina, obří přemožitelka, klub derby) a kumulativní odznaky napříč všemi událostmi."
        },
        {
          "title": "Rozpoznání vracejících se hráčů",
          "content": "Pokud se zaregistrujete e-mailem, který již systém zná, rozpozná vás jako navrátilce a zobrazí vaše stávající data plus příkaz \"profil nároku\"."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Zajímavosti, připomínky a zprávy",
      "icon": "✨",
      "items": [
        {
          "title": "Zajímavosti a karty ke sdílení",
          "content": "Jakmile jsou potvrzeny významné výsledky, systém vytváří vrcholy (giantslayer, win pruh, klub derby, hrdina šachovnice) a sdílené OG karty v 1200 × 630 (krmivo) a 1080 × 1920 (příběh).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-maily o zveřejnění kola",
          "content": "Když je vydáno kolo, dostanete e-mail s párováním - číslo šachovnice, barva a informace o soupeři doručen do vaší schránky."
        },
        {
          "title": "Připomínky T-7 / T-1",
          "content": "Cron posílá upomínky jeden týden a jeden den před turnajem, takže nikdo zapomene ukázat.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Zpráva o dokončení turnaje",
          "content": "Po skončení akce obdržíte osobní zprávu s výsledky, DWZ náhled, konečné umístění a každý zvýraznění, které jste získali."
        },
        {
          "title": "Odhlásit se nebo požádat o volno",
          "content": "Z portálu můžete stáhnout nebo požádat o volno. Žádosti jdou přímo k řediteli turnaje.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Rozporování výsledku",
          "content": "Pokud je potvrzený výsledek chybný, můžete to zpochybnit z portálu. Rozhodčí vidí spor ve svém přehledu a rozhodne.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Vaše data a práva (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Export dat",
          "content": "Z portálu si můžete stáhnout podepsaný soubor JSON obsahující všechna uložená data - přenositelnost dat podle GDPR Art.20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Výmaz se 7denní lhůtou",
          "content": "Můžete požádat o vymazání. Po 7denním období zpoždění jsou data anonymizována a závislé záznamy (registrace, výsledky) jsou zachyceny správně - historické turnajové výsledky zůstávají statisticky neporušené.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Prezence",
      "icon": "✅",
      "items": [
        {
          "title": "Prezence pomocí QR kódu",
          "content": "Pokud ředitel turnaje povolil check-in, můžete se přihlásit na místě přes QR kód. To dává organizátorům vědět, kdo je přítomen."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Hlášení výsledků",
      "icon": "📊",
      "items": [
        {
          "title": "Odeslání výsledků",
          "content": "V závislosti na nastavení turnaje, můžete předložit výsledek hry sami po hře. Existují tři režimy:"
        },
        {
          "title": "Režim: schválení rozhodčím",
          "content": "Předložíte výsledky a rozhodčí recenze a potvrdí to. Dokud to nebude potvrzeno, zůstane zachováno jako návrh.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Režim: potvrzení oběma hráči",
          "content": "Oba hráči musí potvrdit výsledek. Pokud se podání neshodují, vznikne spor, který rozhodčí vyřeší.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Režim: přímé zadání",
          "content": "Předložený výsledek je okamžitě přijat - není nutné další potvrzení.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Pořadí a pomocná hodnocení",
      "icon": "🏆",
      "items": [
        {
          "title": "Jak funguje pořadí?",
          "content": "Hráči jsou nejprve řazeni podle bodů. Mají-li hráči stejný počet bodů, rozhodne o konečném pořadí pomocné hodnocení."
        },
        {
          "title": "Buchholz",
          "content": "Buchholzovo hodnocení je součet bodů všech vašich soupeřů. Čím silnější soupeři, tím vyšší Buchholz. Buchholz Cut 1 vynechává body nejslabšího soupeře.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Berger skóre počítá plné body soupeřů jste porazil, a polovina bodů soupeřů jste nakreslil s. Obvyklé zejména v turnajích systémem každý s každým.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Další pomocná hodnocení",
          "content": "OpenPairing podporuje více než 25 různých systémů pomocného hodnocení, včetně progresivní skóre, hodnocení výkonnosti, FIDE Fine, Koya systém, Direct Encounter, a mnoho dalších."
        },
        {
          "title": "Náhled DWZ (neoficiální)",
          "content": "Sloupec 'DWZ náhled' ukazuje odhadované nové DWZ každého hráče po každém kole na základě dokončených her. Provádí DSB Wertungsordnung (Anhang 1.2: vývojový koeficient s akcelerací mládeže pro méně než 20 hráčů a brzdí hráče pod DWZ 1300 s negativními výsledky). Forfeits and baye are excluded. Oficiální DWZ je nastaveno pouze hodnocením DSB - tento náhled je nezávazný. Kliknutím na jméno hráče v pořadí se zobrazí graf kolo po kole.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Aktuální vs. startovní rating",
          "content": "V dlouhých turnajích (např., půlroční klubové mistrovství) DWZ nebo Elo může změnit mezi koly. V pořadí se pak zobrazuje jak rating zmrazený na startu turnaje (používá se pro nasazení a pomocná hodnocení) a aktuální live rating, bok po boku, když se liší. Párování a pomocná hodnocení podle FIDE nadále používají startovní rating; pouze displej sleduje živou hodnotu.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Jak číst křížovou tabulku",
      "icon": "📋",
      "items": [
        {
          "title": "Co ukazuje křížová tabulka?",
          "content": "Křížová tabulka ukazuje všechny výsledky mezi hráči v matice. Každá buňka obsahuje výsledek proti příslušnému soupeři (1 = výhra, ½ = tah, 0 = ztráta). Je to centrální přehled zejména v turnajích systémem každý s každým."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Vícefázové turnaje",
      "icon": "🔗",
      "items": [
        {
          "title": "Kvalifikace a finále v jednom turnaji",
          "content": "Některé turnaje probíhají v několika fázích: nejprve kvalifikace (švýcarské skupiny nebo skupiny systémem každý s každým), poté finálová fáze jako vyřazovací pavouk nebo pavouk o umístění. Stále jde o jediný turnaj s jedinou veřejnou adresou — nikdy nemusíte přepínat mezi dvěma stránkami turnaje.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Karty fáze",
          "content": "Nad pořadím, dvojicemi a křížovou tabulkou se nachází lišta se seznamem každé fáze. Každá fáze má vlastní tabulku; čísla kol běží průběžně napříč celým turnajem. Přepínání fází zachová váš aktuální pohled a filtr kategorií a pouze resetuje výběr kola. Vyřazovací fáze nemá křížovou tabulku – místo toho zobrazuje pavouka."
        },
        {
          "title": "Konečné pořadí ve všech fázích",
          "content": "Po dokončení poslední fáze se zobrazí karta 'Konečné pořadí'. Sloučí všechny fáze do jedné závěrečné tabulky: kdo se dostal dále, skončí před všemi, kteří byli dříve vyřazeni, a uvnitř etapy rozhoduje umístění na místě. Předtím poznámka vysvětluje, že konečné pořadí se vypořádává až po poslední fázi.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Rozstřel a kolo o umístění",
          "content": "Pokud jsou účastníci vyrovnaní v bodech a v každém pomocném hodnocení na hranici postupu, může rozhodčí vložit rozstřel – vlastní krátkou fázi, která rozhoduje pouze o sporných místech; je na liště karet označeno jako play-off. V kole o umístění není nikdo vyřazen: hra pokračuje po prohře, dokud není dohráno každé místo.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Žebříčky a statistiky hráčů",
      "icon": "🧮",
      "items": [
        {
          "title": "Žebříčky podle DWZ a Elo",
          "content": "/public/players/rankings nabízí žebříčky sestavené z importovaných německých seznamů DWZ a FIDE, které lze filtrovat podle typu ratingu, federace, státu, města, klubu, věkové skupiny a pohlaví. Hotové vstupní stránky existují pro Německo, každou spolkovou zemi, ženy, U8 až U25, seniory 50+/65+ a Elo standard/rapid/blitz. Neaktivní hráči jsou ve výchozím nastavení skryti; prvních 10 000 míst je dosažitelných (50 na stránku).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Hledač talentů",
          "content": "Vyhledávač talentů uvádí mladé hráče s největším ziskem v percentilu roku narození za 1, 3, 6 nebo 12 měsíců – rostoucí křivky vyčnívají před absolutním ratingem. Hráči bez dostatečné historie ratingu se prostě neobjevují."
        },
        {
          "title": "Rating vážený věkem (index talentu)",
          "content": "Rating upravený podle věku je rating hráče mínus medián ratingu všech narozených ve stejném roce: kladné znamená silnější než typický hráč daného věku. Seznam je řazen podle věkového percentilu, takže silní junioři nejsou pohřbeni pod silnějšími dospělými. Roky narození s méně než 30 hodnocenými hráči jsou vynechány.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Percentilová mapa",
          "content": "Percentilová mapa ukazuje pro každý ročník narození rating na 5., 10., 25., 50., 75., 90. a 95. percentilu – „jak dobrý je v mém věku dobrý?“. Popisuje hráče, kteří dnes existují, a není výslovně předpovědí toho, jak se rating vyvíjí s věkem."
        },
        {
          "title": "Podceňovaní hráči",
          "content": "Tento seznam porovnává turnajovou výkonnost na této platformě s publikovaným DWZ: turnajový výkon (průměrný rating soupeřů + 400 × (výhry − prohry) / hry) mínus DWZ, za okénko 12 měsíců, pouze standardní časová kontrola, alespoň 10 hodnocených her. Propady, byes a nehodnocení soupeři se nepočítají.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Rekordy milníků",
          "content": "Tabule „nejmladší, kdo dosáhl 1 200 / 1 400 / 1 600 / 1 800 / 2 000 / 2 200“ ukazují, kdo překročil hranici ratingu dříve. Capture začalo až v červenci 2026, takže tabulky se časem zaplní; věk se odvozuje od roku narození (zdroje neobsahují žádné datum narození) a každý, kdo již překročil prahovou hodnotu, když začalo zachycení, je ve výchozím nastavení skrytý.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Odkud čísla pocházejí",
          "content": "Každý seznam je odvozen z importovaných ratingových listin DWZ a FIDE a je přepočítán po každém importu seznamu – DWZ denně, kdykoli ratingový portál dodá změněná data, FIDE měsíčně. Toto je neoficiální prezentace; směrodatné zůstávají publikace Německé šachové federace a FIDE. Percentily, hodnoty upravené podle věku a srovnání milníků potřebují alespoň 30 hráčů v roce narození, jinak zůstane pole prázdné. Region a klub pocházejí z klubového klíče DWZ, takže hráči pouze FIDE nenesou žádný region."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Kluby a celkové statistiky",
      "icon": "🏛️",
      "items": [
        {
          "title": "Adresář klubů",
          "content": "/public/clubs vám umožňuje vyhledávat kluby podle názvu, PSČ nebo města a třídit je podle počtu členů, průměrného DWZ, průměrného Elo nebo jména. Každá klubová stránka zobrazuje počet členů, průměry DWZ/Elo a nejvyšší rating, mapu umístění a seznam členů."
        },
        {
          "title": "Index rozvoje mládeže",
          "content": "Index rozvoje mládeže řadí kluby spíše podle juniorského pokroku než podle nejvyšší síly: medián percentilového zisku členů U25 za 12 měsíců, počet zaměstnanců U25, počet nejlepších 10 % juniorů a střední skóre upravené podle věku. Jsou uvedeny pouze kluby s dostatkem aktivních členů U25; čísla pocházejí ze seznamu DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Stránka statistik",
          "content": "/public/stats shrnuje každou importovanou ratingovou listinu: počet klubů, hráče s DWZ a Elo, dva histogramy rozdělení ratingu a nejlepší kluby podle průměrného DWZ a průměrného Elo."
        },
        {
          "title": "Export a tisk",
          "content": "Každý z těchto seznamů lze exportovat jako JSON a má své vlastní tiskové zobrazení – užitečné pro klubové zprávy a aplikace pro financování mládeže.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Další funkce pro hráče",
      "icon": "✨",
      "items": [
        {
          "title": "Vyřazovací turnaje",
          "content": "Vyřazovací turnaje se zobrazují jako pavouk. Prohrajete partii a vypadáváte (nebo pokles do poražené straně v double- eliminace). Nasazení je obvykle podle ratingu. Některé události také zahrnují 3rdplace playoff.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM turnaje",
          "content": "WAM (Vídeňský režim vyrovnávání) rozděluje hráče do skupin, které hrají mezi sebou systémem každý s každým. Každá skupina má vlastní tabulku pořadí. Některé WAM události navazují vyřazovací fází mezi vítězi skupin.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Registrace pouze na pozvánku",
          "content": "Některé turnaje jsou označeny jako invite- pouze. Registrace pak funguje pouze prostřednictvím pozvánky odkaz organizátor vám pošle osobně. Turnaj je stále veřejně viditelný, ale bez žetonu se nemůžete zaregistrovat.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Instalace aplikace a offline přístup",
          "content": "OpenPairing je PWA: můžete jej nainstalovat jako aplikaci z vašeho prohlížeče (ikona v panelu adres na ploše, 'Add to Home Screen' na mobilu). Veřejné turnajové stránky - pořadí, párování, křížová tabulka, seznam hráčů - zůstanou čitelné offline, jakmile jste je načíst.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Platnost magického odkazu vypršela",
          "content": "Magické odkazy na Player Portal mají omezenou platnost. Pokud váš odkaz již nefunguje, stačí požádat o nový z portálu - je zaslán okamžitě e-mailem."
        },
        {
          "title": "Pro mobil a tisk",
          "content": "Veřejné turnajové stránky jsou optimalizovány pro smartphony a loď vyhrazený tisk stylesheet, takže pořadí a párování vyjít čistě na papíře na místě."
        },
        {
          "title": "Sdílet místo tisku",
          "content": "Dialog 'Save- Paper' se objeví před každým tiskem, na kterém je zobrazeno živé URL, tlačítko kopírování a QR kód: diváci jej skenují na svém telefonu a vidí živě pořadí, párování a křížovou tabulku - není potřeba žádný papír. Tisk je ještě jedno kliknutí, pokud ho opravdu potřebujete. Každá vytištěná stránka také nese diskrétní 'Live:...' banner s URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Úvodní stránka s vyhledáváním a filtry",
          "content": "Veřejná přistávací stránka obsahuje živý zvýraznění, čtyři statické dlaždice, debutované vyhledávání a filtry (formát, stav, seřazení) se syndikovaným stavem URL-. Sidebar nese aktivní kanál, cross-turnajové žebříčky, a iCal / RSS widget.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Uložení turnajů",
          "content": "Klepněte na kartu a anonymně uložte turnaje do cookies (op2 _ save, max. 50 ID). Záchranná řada na přistávací stránce je přivádí zpět."
        },
        {
          "title": "Přepínač režimu (veřejný ↔ úpravy)",
          "content": "Když jste přihlášeni, je vždy vidět přepínač Oko / Klíč - přepíná se mezi veřejným pohledem a editační stránkou aktuálního turnaje. Veřejné turnajové stránky také ukazují 'Edit' pilulku pro majitele a administrátory.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Tiráž a ochrana osobních údajů",
          "content": "Legal notifications live at / impresum and / datenschutz (German regulatory pages). Obě jsou dosažitelné bez přihlášení."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Vytvoření turnaje",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formáty turnajů",
          "content": "OpenPairing podporuje sedm formátů: švýcarský systém, každý s každým, švýcarský systém družstev, každý s každým družstev, WAM, vyřazovací systém a vyřazovací systém družstev. Každý formát má svá vlastní pravidla párování a bodování.",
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
          "content": "Vyberte si mezi Standard, Rapid a Blitz. Časová kontrola ovlivňuje, které ratingové seznamy a výpočty Elo platí.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Základní nastavení",
          "content": "Nastavte počet kol, místo konání, data, organizátor, hlavní rozhodčí a ředitel turnaje. Můžete také určit, zda je turnaj je FIDE-rated a / nebo národně."
        },
        {
          "title": "Veřejný slug",
          "content": "Přiřadit srozumitelný slug (např., 'club- championship -2026') pro URL veřejných turnajů."
        }
      ]
    },
    {
      "id": "events",
      "title": "Události",
      "icon": "📅",
      "items": [
        {
          "title": "Co je to událost?",
          "content": "Událost sdružuje více turnajů pod jedním deštníkem (např. Open + U18 + senioři o stejném víkendu, nebo Standard + Blitz na stejném festivalu). Vztah je opt- in - samostatné turnaje bez události chovat přesně jako předtím.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Veřejný rozcestník události",
          "content": "Každá událost má vlastní veřejnou stránku na / public / events / [slig] s přehledem, klíčovými daty a seznamem všech sub- turnajů. Hráči a diváci přistávají na jednom místě a skáčou odtamtud do správného sub- turnaje."
        },
        {
          "title": "Drobečková navigace a lišta sesterských turnajů",
          "content": "Když turnaj patří k události, strouhanka s názvem události a pilulkový bar se sesterskými turnaji se objeví nad tabulkou navigace - rychlé přepínání mezi sub- turnaje bez znovuotevření náboje.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Ochrana mezi vlastníky",
          "content": "Vytvoření nebo připojení turnaje na událost ověřuje, že jste také vlastní událost. Jeden testovaný pomocník (asertEventAttacable) pokrývá každou cestu - POST / PUT on / api / turnaje a soustředěný PUT / api / turnaje / [id] / event - takže rozhodčí nemůže převzít událost jiného rozhodčího připojením k němu.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Správa hráčů",
      "icon": "👥",
      "items": [
        {
          "title": "Přidání hráčů",
          "content": "Přidat hráče individuálně s názvem, rating, klub, FIDE ID a další pole. Nebo použít hromadný import přidat mnoho hráčů najednou."
        },
        {
          "title": "Vyhledávání hráčů",
          "content": "Vyhledávání databáze DSB a importovaných ratingových seznamů (FIDE nebo národní) pro přidání hráčů se správnými ratingy DWZ / Elo. Ve výchozím nastavení, vyhledávání zápasy od začátku názvu. Prefix * pro vyhledávání kdekoli v názvu.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Řazení a číslování",
          "content": "Hráče lze přetřídit a přečíslovat podle různých kritérií (např. podle ratingu, jména nebo nasazení). Režim typu zobrazení je konfigurovatelný: národní rating, mezinárodní rating, obojí, nebo maximum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Hromadný import",
          "content": "Importovat seznamy hráčů z CSV nebo textových souborů. Mapování kolon je flexibilní.",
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
          "content": "Importovat oficiální ratingovou listinu FIDE pro Standard, Rapid a Blitz. Seznamy se ukládají v systému a používají se pro vyhledávání hráčů a jejich ratingy.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Národní listiny",
          "content": "Importovat národní ratingové seznamy (např. DWZ). Používají se také pro vyhledávání hráčů a jejich ratingy.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Údržba ratingů během turnaje",
      "icon": "🪜",
      "items": [
        {
          "title": "Zmrazený startovní rating (turnajové DWZ)",
          "content": "Když je vygenerováno 1. kolo, systém snímá aktuální DWZ a Elo každého hráče do ratingNationalAtStart / ratingInternationalAtStart. Párování, pomocná hodnocení podle FIDE a turnajové DWZ číst pouze tento snímek poté - pozdější rating- seznam obnova proto nemůže se zpětnou účinností změnit párování nebo dokončené pořadí.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Obnovení ratingové listiny během turnaje",
          "content": "Půlroční klubový šampionát kdysi zasáhl zámek 409. Tento blok je pryč - můžete obnovit DWZ / Elo seznam mid- turnaje. Pouze živé ratingy se mění; atStart zůstává nedotčen, a každá aktualizace je zaznamenána jako TournamentAuditEvent (RATING _ UPDATED _ VIA _ LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Ruční úprava hráče",
          "content": "Přímé úpravy prostřednictvím dialogu Edit Player také pracují mid- turnaje: národní a mezinárodní rating lze upravit, atStart je zachován. Information banner uvnitř dialogového okna to značí explicitně. Každá manuální změna je zaznamenána jako RATING _ UPDATED _ MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dvojité sloupce a varování o řazení",
          "content": "Tabulka hráčů ukazuje dva sloupce - Start a Proud - s delta indikátorem. Třídění podle aktuálního ratingu zobrazuje výstrahu oranžového čipu, že tento typ objednávky není vyhovující FIDE-. V pořadí, aktuální rating se objeví inline vedle zmrazené hodnoty, jakmile se liší.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Znovu vytvořit startovní pořadí — nebezpečná zóna",
          "content": "Před 1. kolem funguje přeřazení hráčů bez omezení. Mid- turnaj akce nyní vyžaduje potvrzení slugem (zadejte veřejný slug) - záměrný speed bump, protože reseting může nepřímo narušit přiřazení šachovnic a rozdělení barev z již odehraných kol. Pro naplánované formáty (každý s každým, každý s každým družstev, WAM, vyřazovací systém, vyřazovací systém družstev) systém odmítá akci přímo s 409 - built- in failt- safe helper (lib / resort- policy) defaults nové typy turnajů BlocKED, takže zapomenutý případ nemůže nikdy tiše poškodit pavouka.",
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
      "title": "Párovací programy",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Výchozí párovací program. Provádí oficiální nizozemský systém FIDE (Příručka FIDE C.04). Vede jako externí binární a je ovládán prostřednictvím TRF souborů. Doporučeno pro všechny FIDE- hodnocené turnaje.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternativní párovací program. Pokud není k dispozici bbpPairings, lze jej použít jako zálohu.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Systémy pomocného hodnocení",
      "icon": "⚖️",
      "items": [
        {
          "title": "Nastavení",
          "content": "V části „Pomocné hodnocení“ v nastavení turnaje můžete určit kritéria pomocného hodnocení v požadovaném pořadí. Pořadí určuje prioritu, když jsou hráči vázáni na body."
        },
        {
          "title": "Pomocná hodnocení jednotlivců (25+)",
          "content": "Body, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progresivní skóre, Fide Fine, Přímý Encounter, Zápas bodů, Součet ratingů soupeřů, Průměrný rating soupeřů, Výkon, Playoff body, Game Points + Kvalifikace, Většina her jako černá, Větší počet Victories, Koya System, Ručně Input, Arranz systém, Hry Descenting, Rekurzivní turnajový výkon, Průměr Rekurzivní výkon, Turnajový výkon bez 2, Sum Buchholz Variable, Výsledky ve stejném bodu Group."
        },
        {
          "title": "Pomocná hodnocení družstev",
          "content": "Pro týmové turnaje: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Řízení kol",
      "icon": "🔄",
      "items": [
        {
          "title": "Vytváření kol a generování párování",
          "content": "Vytvořit nová kola a nechte párovací program automaticky vygenerovat párování. Program zohledňuje body, rozdělení barev a požadavky na pravidla."
        },
        {
          "title": "Zadání výsledků",
          "content": "Zadejte výsledky přímo na stránce párování: výhra bílého, výhra černého, Draw, Forfeit (White nebo Black), Bye (1, ½, nebo 0 bodů), Double Forfeit, nebo Nehrál."
        },
        {
          "title": "Uzavření a znovuotevření kol",
          "content": "Dokončit kolo odemknout další kolo pro párování. V případě potřeby můžete znovu otevřít dokončené kolo pro opravu výsledků."
        },
        {
          "title": "Opětovné vygenerování párování",
          "content": "Pokud je párování nesprávné, může být zcela regenerováno. Varování: všechny výsledky budou ztraceny."
        },
        {
          "title": "Automatické spárování zbývajících hráčů",
          "content": "Švýcarský systém: nejprve ručně spárujte několik šachovnic v editoru (např. v kole vytvořeném pomocí 'Pair manually') a poté klikněte na 'Spárovat zbytek automaticky'. Každá úplná šachovnice zůstane beze změny; program spáruje všechny ostatní hráče podle obvyklých pravidel (zakázané dvojice, ochrana oddílu, akcelerace). Požadovaná volna jsou respektována a lichý hráč dostane volno. Neuložené změny se nejprve uloží."
        },
        {
          "title": "Vyloučení z kola",
          "content": "Jednotlivé hráče lze vyloučit ze specifických kol (např. z důvodu nepřítomnosti). Dostanou volno, nebo prostě nebudou spárováni.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Rozpis kol",
          "content": "Naplánujte datum a čas pro každé kolo. Plán je zobrazen na stránce veřejného turnaje a v přehledu turnaje.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Režimy zadávání výsledků",
      "icon": "📝",
      "items": [
        {
          "title": "Schválení rozhodčím",
          "content": "Hráči předkládají výsledky, rozhodčí recenze a potvrzuje je. Nejbezpečnější režim pro oficiální turnaje.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Potvrzení oběma hráči",
          "content": "Oba hráči musí potvrdit výsledek. Pokud se podání střetnou, vznikne spor, který rozhodčí vyřeší."
        },
        {
          "title": "Přímé zadání",
          "content": "Předložený výsledek je okamžitě přijat. Vhodné pro neformální turnaje nebo klub- interní akce."
        },
        {
          "title": "Správa nahlášených výsledků",
          "content": "V rubrice \"Result Submissions\" můžete vidět všechny předložené výsledky, potvrzení a spory. Spory může vyřešit přímo rozhodčí."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Turnaje družstev",
      "icon": "🏅",
      "items": [
        {
          "title": "Správa družstev",
          "content": "Vytvořit týmy a přiřadit hráče. Pořadí na šachovnicích určuje, který hráč hraje na které šachovnici.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Párování na šachovnicích",
          "content": "V týmových zápasech se automaticky přiřazují šachovnice v rámci každého družstva. Výsledky se zaznamenávají jak na šachovnici, tak jako výsledek družstva (partiové body a body zápasu)."
        },
        {
          "title": "Bodování družstev",
          "content": "Počet členů týmu lze řadit podle bodů utkání (2 / 1 / 0 nebo 3 / 1 / 0) a bodů hry. Vlastní pomocná hodnocení družstev (Buchholz, Sonneborn-Berger, Direct Encounter) jsou k dispozici."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategorie a ceny",
      "icon": "🎖️",
      "items": [
        {
          "title": "Věkové kategorie (mládež)",
          "content": "Vytvořit věkové kategorie pro mládež (např. U8, U10, U12). Hráči jsou automaticky přiděleni na základě svého rodného roku.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Věkové kategorie (Senioři)",
          "content": "Pro seniory (např. O50, O65) můžete nastavit kategorie minimálního věku.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Ratingové kategorie",
          "content": "Seskupte hráče podle ratingových rozpětí (např. U1400, U1800) pro samostatná pořadí kategorií.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategorie podle školního ročníku",
          "content": "Na školních turnajích seskupte hráče podle ročníku (např. 1.–4. nebo 5.–7. ročník): kategorie ročníků pokrývá rozsah od nejnižšího po nejvyšší ročník (až 13). Hráči se zařazují podle ročníku, který je u nich zadán (např. 5, 5a, Kl. 5 nebo rozsah jako 3/4); hráč bez rozpoznatelného ročníku nepatří do žádné kategorie ročníků.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Nastavení cen",
          "content": "Definujte ceny pro jednotlivá místa celkového pořadí — částku a to, jak si ji dělí hráči na stejném místě; seznam cen je udělí (vyřazovací turnaj podle svého pavouka, vícefázový turnaj podle konečného pořadí). Ceny kategorií: v části 'Ceny kategorií' dostane každá kategorie (karta Kategorie) svou 1., 2., … cenu; připadne nejlepším hráčům kategorie ve stejném pořadí a nedělí se (rozhoduje pomocné hodnocení). 'Bez kumulace cen' (výchozí): hráč obdrží jen jednu cenu, tu vyšší, při stejných částkách cenu za umístění; druhá cena přechází na dalšího hráče. 'Zaokrouhlení na celé jednotky' zaokrouhlí dělené ceny dolů a zbývající jednotky dá po jedné výše umístěným hráčům. Turnaje družstev neudělují ceny kategorií."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Správa registrace",
      "icon": "📋",
      "items": [
        {
          "title": "Správa online registrací",
          "content": "Pod 'Registrací' můžete vidět všechny příchozí online registrace. Můžete je schválit nebo odmítnout jednotlivě nebo ve velkém.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Zapnutí/vypnutí registrace",
          "content": "V nastavení turnaje, můžete přepínat on-line registraci zapnuto a vypnuto. Jakmile je povolen, registrační odkaz se objeví na stránce veřejného turnaje."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Zveřejnění",
      "icon": "🌐",
      "items": [
        {
          "title": "Zveřejnění turnaje",
          "content": "Použijte publish přepínač, aby váš turnaj veřejně viditelné. Dokud je turnaj nepublikován, je viditelný pouze pro logged- u uživatelů s přístupem."
        },
        {
          "title": "Veřejná slug",
          "content": "Přiřadit čitelný slug pro přehledné URL (např. /public/tournaje / club- šampionát - 2026). Bez kulky se použije vnitřní ID."
        },
        {
          "title": "Co se zveřejní?",
          "content": "Pořadí, párování, křížová tabulka, seznam hráčů a rozpis kol. Volitelně také on-line registrace a hráčský portál."
        },
        {
          "title": "Push oznámení pro hráče",
          "content": "Hráči, rodiče a trenéři se mohou na veřejné stránce turnaje přes „Upozornit mě“ nechat upozornit, když je kolo vylosováno. Nemusíte nic dělat: neexistuje žádný krok zveřejnění, oznámení odcházejí několik sekund po uložení kola. Náhled párování nic neposílá; nezveřejněné turnaje a testovací kopie nikdy nic neposílají. Když změníte párování, dostanou oznámení „změna“ jen dotčení hráči; když kolo smažete, jeho hráči dostanou „staženo“. Nevidíte, kdo sleduje — přihlášení k odběru jsou anonymní. Po obnovení zálohy se musí všichni přihlásit znovu. Tlačítko se zobrazí, jen pokud provozovatel webu nastavil push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Sestavy a exporty",
      "icon": "🖨️",
      "items": [
        {
          "title": "Křížová tabulka",
          "content": "Generovat print- ready crossstables se všemi výsledky. Ideální pro vysílání na místě a pro klubové stránky."
        },
        {
          "title": "Statistika",
          "content": "Statistiky turnajů s přehledem distribuce výsledků, vývoje ratingů a dalších metrik."
        },
        {
          "title": "Vlastní rozvržení sestav",
          "content": "Vytvořit a uložit vlastní sloupce rozložení pro hlášení. Vyberte si, které sloupce (jméno, klub, rating, body, pomocná hodnocení atd.) se zobrazí v jakém pořadí.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Export Excel",
          "content": "Exportovat seznam hráčů, pořadí a výsledky jako soubor Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Nastavení kiosku (zobrazení v sále)",
      "icon": "📺",
      "items": [
        {
          "title": "Stránka nastavení",
          "content": "Na / public / kiosek / < slug > / setup je veřejná forma, která staví kiosek URL: checkboxy pro zobrazení (párování, pořadí, nejnovější výsledky, křížová tabulka, vyřazovací pavouk, pořadí družstev), zapnutí / vypnutí, interval (5-600 s), vlastní název a externí URL zadávat. 'Spustit kiosek' otevře URL v nové kartě, kterou můžete spustit full- screen.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL parametry",
          "content": "Konfigurace žije výhradně v dotazovacích paramech - není potřeba žádný řádek DB. Příklad: / public / kiosek / < slug >? view = pairings, standings, latest & rotage = 1 & interval = 30 & submit = 1. Můžete uložit jednu URL na TV (např. Hall A: párování + pořadí; Hall B: vyřazovací pavouk + iframe sponzora).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Zadávání výsledků hráči (submit=1)",
          "content": "Pro jednotlivé turnaje, 'submit = 1' umožňuje dialogové okno tap-to-search. Hráči ťukají na své jméno, vidět jejich párování, a hlásit výsledek. Odeslání přistává / turnaje / < id > / výsledky s odznakem 'Kiosk', čeká na váš souhlas. Týmové turnaje zůstávají read- pouze na kiosku.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Vkládání externích stránek",
          "content": "Můžete otočit libovolné webové stránky mezi zobrazení turnaje (sponzorské stránky, plány, federace). Jsou vloženy jako iframes - některé stránky blokují to přes X- Frame-Možnosti / CSP, které se viditelně v runtime."
        },
        {
          "title": "Obnovit",
          "content": "V kiosku jsou údaje o každém \"intervalu\" v pozadí. Nové dvojice a výsledky se automaticky objeví bez manuálního osvěžení."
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
          "content": "Exportujte turnaj jako turnajový soubor DWZ (schéma DSB_DWZ_TournamentReport 2.5) pro hlášení do Wertungsportalu Německého šachového svazu (DSB). Soubor obsahuje všechna data hráčů a partie v oficiálním formátu a je k dispozici pro všechny typy turnajů.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Export TRF",
          "content": "Export ve formátu TRF (Tournament Report File) pro výpočet ratingu FIDE. Standardní formát pro mezinárodní turnaje.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Export SWT (SwissChess, experimentální)",
          "content": "Exportujte turnaj jako soubor SwissChess .SWT, abyste v něm mohli pokračovat ve SwissChess nebo ho odtud odevzdat: turnaje jednotlivců i družstev hrané švýcarským systémem a každý s každým; WAM se stáhne jako ZIP s jedním souborem .SWT pro každou skupinu a turnaj s více fázemi nabídne jeden soubor pro každou fázi hranou švýcarským systémem nebo každý s každým. Vyřazovací turnaje se neexportují. Export je experimentální: zatím byl ověřen jen zpětným importem, ne v samotném SwissChess. Před stažením dialog ukáže, co bylo zkráceno nebo vynecháno — než se na soubor spolehnete, otevřete ho ve SwissChess a zkontrolujte listiny, turnajovou tabulku a výsledky.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Zálohy a nástroje",
      "icon": "🛠️",
      "items": [
        {
          "title": "Záloha turnaje",
          "content": "Vytvořte kompletní zálohu vašeho turnaje jako souboru. Obsahuje všechny hráče, kola, párování, a výsledky."
        },
        {
          "title": "Duplikovat turnaj",
          "content": "Vytvořte kopii existujícího turnaje se všemi nastaveními a hráči, ale bez kol. Ideální pro opakované turnaje. Testovací kopie může převzít i kola a výsledky, abyste si mohli něco vyzkoušet bez zásahu do originálu."
        },
        {
          "title": "Převést formát turnaje",
          "content": "Převeďte turnaj na jiný formát téže rodiny — jednotlivci nebo družstva (např. švýcarský systém → každý s každým). Před 1. kolem se převede celý turnaj. Po odehraných kolech se tato kola zachovají a další kolo se nalosuje novým systémem; vyřazovací část se připojí jako nová fáze po výběru postupujících. Nemožné převody (např. z vyřazovacího turnaje nebo na WAM) se odmítnou s vysvětlením a náhradním řešením."
        },
        {
          "title": "Rozdělení turnaje",
          "content": "Rozdělit turnaj na více turnajů - např. podle kategorií nebo skupin. Užitečné pro turnaje se samostatnými ratingovými třídami.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM turnaje",
      "icon": "🎯",
      "items": [
        {
          "title": "Přidělení skupiny",
          "content": "V režimu WAM poprvé rozdělíte pole do skupin. Dialogové okno 'Assign Groups' nabízí serpentine, sekvenční a náhodné rozdělení. Velikost skupiny je vyvážená automaticky.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Průběh",
          "content": "WAM probíhá ve fázích: rozdělení do skupin → turnaje každý s každým ve skupinách (celý rozpis najednou) → volitelně vyřazovací fáze → konečné pořadí. Vyřazovací část je samostatná fáze s vlastním losováním, výsledky a kartou tabulky."
        },
        {
          "title": "Pořadí ve skupinách",
          "content": "Každá skupina má vlastní tabulku s body a pomocným hodnocením. Veřejná turnajová stránka uvádí všechny skupinové tabulky vedle sebe a konečné pořadí je spojuje s nastavenými pravidly."
        },
        {
          "title": "Vyřazovací fáze ve WAM",
          "content": "Po odehrání skupinových kol převeďte WAM v přehledu na vyřazovací turnaj; dosud neodehraná skupinová kola se po vašem potvrzení smažou. Z každé skupiny postupuje stejný počet hráčů (nejvýše tolik, kolik má nejmenší skupina aktivních hráčů), nejprve vítězové skupin, nasazení křížem přes skupiny: při dvou skupinách hraje A1 proti B2 a B1 proti A2. Při sudém počtu skupin se dva hráči ze stejné skupiny v prvním vyřazovacím kole nikdy nesetkají, při lichém se to stát může. Pavouk se losuje jako každý vyřazovací turnaj (jednoduchá nebo dvojitá eliminace); nepostupující hráči jsou v konečném pořadí seřazeni podle umístění ve skupině."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Vyřazovací turnaje",
      "icon": "🥇",
      "items": [
        {
          "title": "Nasazení a vytvoření pavouka",
          "content": "Pro vyřazovací turnaj zvolte metodu nasazení (podle ratingu, náhodně nebo ručně). Pavouk se vygeneruje odtud - pro non-power- of- dvě pole se v 1. kole umístí barviva. Podporován je také vyřazovací systém družstev (KNOCKOUT_TEAM).",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Postup",
          "content": "Po každém kole se vítězové automaticky přesunou do dalšího kola. U vyřazovacího systému družstev výsledek družstva (součet bodů ze šachovnic nebo zápasy bodů, v závislosti na konfiguraci) řídí pokrok."
        },
        {
          "title": "Zápas o 3. místo",
          "content": "Třetí místo play-off mezi semifinále poražených může být povoleno. Je spárován souběžně s finálním a počítá se v konečném pořadí.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Spolupracovníci a oprávnění",
      "icon": "🤝",
      "items": [
        {
          "title": "Pozvání spolupracovníků",
          "content": "Můžete pozvat další rozhodčí jako spolupracovníky ve vašem turnaji. Stránka nastavení ukazuje seznam spolupracovníků s odznaky rolí. Hledání podporuje pohanění, takže všichni rozhodci jsou k nalezení i ve větších federacích.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Oprávnění FULL",
          "content": "Se svolením FULL může spolupracovník dělat vše, co můžete: změnit nastavení turnaje, konfigurovat pomocná hodnocení, zvát další spolupracovníky.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Oprávnění OPERATIONS",
          "content": "OPERACE umožňuje spolupracovníkovi řídit živý turnaj - generovat kola, zadat výsledky, přidat hráče, spravovat registrace, spustit check- in - beze změny výchozí nastavení turnaje. Ideální pro asistenty rozhodčích v den hry.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Import a aktualizace ze souboru SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "Který soubor?",
          "content": "Soubor turnaje (.SWT), jak ho SwissChess ukládá do složky turnaje – ne soubor .SWK, .TMP ani .BAK. Záloha kola (.R01, .R02, …) funguje po přejmenování na .SWT. Turnaje jednotlivců i družstev švýcarským systémem a každý s každým; žádné soubory vyřazovacích turnajů; nejvýše 2 MiB. Soubory SwissChess 8 jsou podporovány; soubor jiného formátu se odmítne s vysvětlením (co bylo nalezeno, kde – kolo, šachovnice, hráč –, jaký soubor se očekává a co dělat), nikdy se nenačte chybně.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Aktualizace turnaje ze souboru",
          "content": "Pokud turnaj vedete ve SwissChess, nahrajte jeho soubor .SWT po každém losování nebo zadání výsledků pomocí „Aktualizovat ze SWT“ (přehled turnaje nebo nad losováním): turnaj se stane zrcadlem souboru. Před zápisem dialog ukáže každou změnu – rozpoznané, přidané, odstraněné a odhlášené hráče, změněná kola a výsledky. Hráči se přiřazují jeden po druhém: FIDE ID, ID osoby DSB (PKZ), ZPS a členské číslo, jméno s datem narození, jedinečné jméno – nikdy se nehádá. Rozpoznaní hráči si ponechají propojení s profilem, prezenci a registraci; nastavení turnaje (název, pomocné hodnocení, viditelnost, akce) zůstane. Nejprve se uloží záloha „Před aktualizací ze SWT“, která vše vrátí zpět.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Kdy aktualizace odmítne nebo se zeptá",
          "content": "Odmítnuto (nic se nezmění, zpráva uvádí řádky): dva hráči se stejným jménem bez FIDE ID, PKZ nebo data narození, jedno ID dvakrát, dvě družstva se stejným názvem, soubor jiného druhu (jednotlivci místo družstev, jiný počet šachovnic), vyřazovací turnaj, WAM nebo turnaj o více fázích. Dotaz (potvrdí se jednou): první aktualizace turnaje, který nebyl vytvořen ze souboru, dokončený turnaj, soubor, v němž je rozpoznáno málo hráčů, soubor starší než zde zadaná data a odstranění hráčů s účtem, registrací nebo prezencí. Tip: dejte hráčům ve SwissChess FIDE ID, PKZ nebo datum narození – pak je každé nahrání rozpozná bezpečně.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Vytvořit turnaj z TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Import FIDE TRF",
          "content": "Dialog importu TRF umožňuje vytvořit kompletní turnaj z FIDE TRF (Tournament Report File) - včetně hráčů, kol, párování a výsledků. Užitečné pro pokračování turnaje začal v jiném nástroji, nebo import archivního turnaje pro analýzu. Soubory SwissChess .SWT lze také importovat přímo tlačítkem „Importovat SWT“ na stránce turnajů: turnaje jednotlivců i družstev hrané švýcarským systémem a každý s každým (soubor skupiny WAM se importuje jako turnaj každý s každým), bez vyřazovacích turnajů; nastavení pomocného hodnocení se ze souboru nepřebírá a bodování družstev se čte ze souboru, pokud ho uvádí, jinak se použijí body za zápas 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Stav odvozený z kol",
          "content": "Importované turnaje nyní získat správný status místo vždy 'SETUP': všechna kola hrála → COMPLETED, některé → IN _ PROGRESS, žádný → SETUP. V případě, že dokončený turnaj nemá konečné datum, je zaplněn od data zahájení - jinak by dokončené události dovezené TRF tiše zmizely z veřejného přistání.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Německý formát data (DD.MM.YYYY)",
          "content": "Dovozce nyní také uznává německý tečkovaný formát \"DD.MM.YYY\" používaný Swiss-Chess ve svých souborech TRF - nejen data ISO.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Veřejný profil rozhodčího",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilová stránka /public/arbiters/…",
          "content": "Volitelně nastavit veřejný profil rozhodčího: filterable, paginated seznam turnajů, které jste režírovali, statistiky, značky a sociální odkazy. Viditelnost selhává soukromému - rozhodnete se záměrně z / účtu / profilu.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Převzetí aliasů z TRF",
          "content": "Dovozy TRF shromažďují hlavní názvy jako ArbiterAlias vstupy - každou variantu pouzdra. Tvrzení aliasy na vašem profilu a všechny odpovídající turnaje jsou agregovány pod vaší identitou.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Zástupné stránky pro nepřevzatá jména",
          "content": "Nevyžádané přezdívky stále dostávají lehkou veřejnou stránku s CTA profilem \"Claim\", takže systém zůstává prohledatelný i před tím, než jsou profily aktivně nastaveny."
        },
        {
          "title": "Nastavení profilu (/account/profile)",
          "content": "/ účet / profil je místo, kde spravujete viditelnost, slug, identity, značkování (logo, barva přízvuku), sociální odkazy a seznam vašich ArbiterAliass. Slugs jsou jedinečné - konflikty povrch jako 409 'slugTaken'."
        },
        {
          "title": "Veřejná API a feedy",
          "content": "Každý rozhodčí má veřejné API (turnaje, statistiky) plus iCal a RSS kanály, připraven vstoupit na klubové stránky nebo přihlásit se do kalendářů.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Nebezpečná zóna (reset a smazání)",
      "icon": "💣",
      "items": [
        {
          "title": "Kdo může dělat co",
          "content": "Obnovit a smazat sedět v dolní části / editovat stránky a jsou viditelné pouze pro OWNER - spolupracovníci s FULL je nemohou spustit. Obě akce vyžadují přesný zápis kulky, server ji před mutací znovu kontroluje.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Reset: zahodit odehrané",
          "content": "Reset píše autozálohování nejprve, pak přechodně klesá všechny kola (kaskádově párování, párování šachovnic, vyloučení, nahlášené výsledky), zakázané dvojice, registrace, prezence, a magic-link tokens. Hráči, týmy, členové, a všechny konfigurační tabulky zůstávají zachovány. Stav se vrací do SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Smazat: Smazat vše",
          "content": "Smazat zcela odstraní turnaj. Než budete moci potvrdit, musíte si stáhnout zálohu JSON - TournamentBackup visí na turnaji a jinak kaskáda s ním. Dialog ukazuje konkrétní shrnutí dopadu (\"7 kol, 224 her, 64 hráčů bude smazán\").",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Varování: automatické zálohy vypnuty",
          "content": "Pokud je vypnuto automatické zálohování, dialogové okno Reset to explicitně vyvolá - stále můžete pokračovat, ale volba je vědomá."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Vícefázové turnaje: sestavení posloupnosti fází",
      "icon": "🔗",
      "items": [
        {
          "title": "Co je fáze?",
          "content": "Turnaj se může skládat z několika po sobě jdoucích fází — například švýcarská kvalifikace následovaná vyřazovacím finále. Zůstane jeden turnaj s jednou veřejnou adresou; kola, dvojice a umístění visí mimo vlastní pódium. Klasické turnaje nejsou ovlivněny: interně mají přesně jednu fázi. Je možných až osm stupňů.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Sestavení fází v průvodci",
          "content": "Typový krok průvodce nabízí „Vícestupňovou“ kartu. Poté se objeví stavitel fáze: jedna karta na fázi s názvem, systémem, počtem kol a skládacím konfiguračním blokem, který lze změnit přetažením. Každá karta kromě poslední nese přechodový proužek; poslední je označen jako konečné pořadí.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Šablony",
          "content": "Tři šablony vyplní tvůrce jedním kliknutím: 'Kvalifikace + finále' (Švýcaři jako kvalifikace, pak vyřazovací), 'Skupiny + vyřazovací' (skupiny s každým, vedoucí skupiny postupují do vyřazovací části) a 'Turnaj o umístění' (švýcarský systém, poté se hraje o každé místo). Vše pak zůstává upravitelné.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Asistent návrhů",
          "content": "Zadejte očekávaný počet hráčů nebo týmů – volitelně dostupná kola jako rozpočet – a asistent navrhne odpovídající rozdělení, např. 'x kol švýcarským systémem, pak vyřazovací systém pro nejlepších n'. „Použít“ změní návrh na fáze; 'Zrušit' to zahodí."
        },
        {
          "title": "Systémy jednotlivých fází",
          "content": "Pro každou fázi: švýcarský systém, každý s každým (volitelně rozdělený do 2 až 26 skupin, volitelně dvoukolově), vyřazovací systém, pavouk o umístění a také týmové varianty: týmový švýcarský, týmový každý s každým a týmový vyřazovací. Pravidla: týmové a individuální fáze nesmějí následovat přímo po sobě, pavouk o umístění nemůže být první fází a zatím je jen pro jednotlivce. WAM se zde nenabízí: turnaj WAM získá vyřazovací fázi tak, že ho po odehrání skupinových kol převedete na vyřazovací turnaj (viz Turnaje WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Pravidlo postupu pro každou fázi",
          "content": "Každá fáze kromě poslední potřebuje přechodové pravidlo: kolik postupuje ('top K', alespoň 2, nebo 'top K ze skupiny', alespoň 1 ze skupiny) a jak jsou nasazeni do další fáze — 'zachovat pořadí', 'křížit skupiny (had)', 'pevná nasazovací mapa' nebo 'ručně při uzavření'. Fáze rozdělená do skupin musí použít 'top K ze skupiny'. Vyřazovací fáze přijme libovolný počet postupujících: nejvýše nasazení dostanou volno až do nejbližší mocniny dvou. Mocninu dvou potřebuje jen pavouk o umístění nastavený na 'odmítnout a nahlásit' — kromě pravidla pro rovnost 'postupují všichni se stejným výsledkem'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Jakmile existuje 1. kolo, fáze jsou uzamčeny",
          "content": "Fáze lze vytvářet, měnit jejich pořadí a mazat, když je turnaj v nastavení a nebylo vygenerováno žádné kolo; poté je posloupnost fází uzamčena. Systém párování fáze je v každém případě neměnný a poslední zbývající stupeň nelze smazat. Tvůrce průběžně ověřuje a označuje problémy na kartě, která je způsobuje.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Vícefázové turnaje: postupy a konečné pořadí",
      "icon": "🏁",
      "items": [
        {
          "title": "Ukazatel fází",
          "content": "Stránka párování zobrazuje krok s každou fází, její stav (nevyřízeno, aktivní, dokončeno), počet odehraných kol a případně odznak play-off. Kola jsou vždy generována pouze v aktivní fázi; ovládací prvky generování jsou skryté na kartách ostatních fází."
        },
        {
          "title": "Potvrzení postupujících",
          "content": "Po odehrání fáze se zobrazí 'Zavřít fázi → postup kontroly'. Dialog zobrazuje tabulku s čárou cutu, kvalifikující se a vyřazené účastníky, pomocné hodnocení, které rozhodlo, a nasazení do další fáze nebo sestavu prvního kola. Teprve po 'Potvrdit postup' může být vygenerováno další kolo. Pokud se mezitím změní pořadí, náhled se znovu načte a musí být znovu potvrzen.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Shoda bodů na hranici postupu",
          "content": "Tři konfigurovatelné zásady: „rozhoduje pomocné hodnocení“ (výchozí – pokud jsou všechna pomocná hodnocení stejná, kvalifikaci si vybíráte sami), „playoff“ (je vložena fáze play-off) a „všichni remízovaní účastníci postupují“ (pavouk je doplněn volny až do další mocniny dvou). Odhlášení účastníci nikdy nepostoupí; další aktivní účastníci se posunou nahoru a dialog to říká.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Fáze rozstřelu",
          "content": "Playoff mezi přesně dvěma účastníky je generováno jako vyřazovací fáze, a proto spadá do konfigurovaného řetězce rozstřelu vyřazovacího systému, pokud skončí nerozhodně; tři nebo více účastníků hrají jedno kolo. Již vyřízené kvalifikace jsou okamžitě zapsány do další fáze a vítězové play-off jsou přidáni později. Pokud je několik skupin svázáno na vlastní hranici najednou, je možný pouze ruční výběr; týmové play off funguje přesně se dvěma týmy.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Ruční výběr, znovuotevření, auditní záznam",
          "content": "Kvalifikátory můžete také nastavit ručně v dialogu; výběr, který se odchyluje od vypočteného pořadí, je ještě jednou potvrzen a zaznamenán s vaším jménem. 'Reopen stage' ruší uzávěrku – potvrzení kvalifikanti jsou vyřazeni a další fáze ztrácí svůj seznam. To funguje pouze tehdy, když další fáze (nebo vložené playoff) ještě nemá žádná kola. Obě akce se objeví v protokolu aktivit jako 'fáze uzavřena' / 'fáze znovu otevřena'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Kolo o umístění",
          "content": "Umístění hraje o každé místo, nikoli pouze o vítěze: poražení pokračují ve hře o nižší místa, kola jsou označena jako „kolo o umístění n“ a jednotlivé zápasy se čtou jako „zápas o místo 5“. Potřebuje pole s mocninou dvou – v staviteli si můžete vybrat mezi „pad with byes“ a „reject and report“. Nashledanou, jděte do horních semen."
        },
        {
          "title": "Zobrazení fází, konečné pořadí a exporty",
          "content": "Veřejná stránka turnaje, párování a křížová tabulka – to vše získá pás karet fáze; vyřazovací fáze ukazuje pavouka místo křížové tabulky. Po dokončení poslední fáze se na kartě 'Konečné pořadí' sloučí každá fáze: kdo se dostal o další pořadí před všechny, vypadl dříve. Export do Excelu zapíše jeden list na fázi plus celkový list (s bannerem částečného pořadí, když turnaj stále běží). TRF16 může obsahovat pouze jednu fázi na soubor, takže přehled turnaje zobrazuje jedno tlačítko TRF na exportovatelnou fázi (pouze fáze švýcarským systémem a každý s každým – žádné vyřazovací fáze, fáze umístění nebo fáze play-off). Export DWZ naopak pokrývá celý turnaj napříč všemi fázemi.",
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
      "title": "Varianty vyřazovacího systému: dvojitá eliminace a rozstřely",
      "icon": "🌳",
      "items": [
        {
          "title": "Jednoduchá a dvojitá eliminace",
          "content": "V části „Nastavení vyřazovacího systému“ zvolíte formát pavouka: jednoduchá nebo dvojitá eliminace. Při dvojité eliminaci poražený ze skupiny vítězů klesá do skupiny poražených a vypadne až po druhé porážce; poražení kola vítězů se setkají s vítězi kola odpovídajících poražených, takže nedojde k okamžitému odvetnému zápasu. Dvojitá eliminace zatím není k dispozici pro vyřazovací turnaje družstev — nastavení lze uložit, ale generování 1. kola je poté odmítnuto.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Režim velkého finále",
          "content": "Pouze dvojitá eliminace: s „jednotným finále (bez resetu)“ vítěz velkého finále vyhrává turnaj, i když pochází ze skupiny poražených. V případě „resetu pavouka (spravedlivé dvojité finále)“ je naplánována hra s jedním resetem, pokud poražený hráč v závorce vyhraje první velké finále – oba pak mají přesně jednu porážku. Vylosované velké finále se musí vždy rozhodnout ručně.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Pravidla rozstřelu pro nerozhodné zápasy",
          "content": "Čtyři režimy: „manuální“ (rozhodčí vybere vítěze), „pouze armagedon“, „blitz playoff → armageddon“ a „řetěz FIDE: rychlý → bleskový → armageddon“. Rapid a blitz stage jsou dvě hry, armagedon je jedna. Armagedon je asymetrický: Bílý musí vyhrát, remíza se počítá jako výhra černého — a proto tam řetěz vždy končí. Vedle toho jsou nakonfigurovány časové kontroly pro rychlý, bleskový a armageddon (bílá/černá).",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Jak probíhá kolo rozstřelu",
          "content": "Když vygenerujete další kolo, systém vytvoří samostatné kolo rozstřelu pouze pro nerozhodné zápasy – obsahuje jen dotčené dvojice a je označeno svou fází (rapid rozstřel, bleskové playoff, armagedon). Zahrajte si toto kolo a poté vygenerujte další kolo znovu. Pro týmy, rychlé a bleskové přehrání všech šachovnicích, zatímco armageddon jen na 1. šachovnici, s kurzem na remízu připadne hostujícímu týmu."
        },
        {
          "title": "Ruční rozhodnutí nerozhodných zápasů",
          "content": "V „manuálním“ režimu – nebo po vyčerpání řetězce – systém hlásí, že alespoň jeden zápas skončil remízou. Dialog 'Vyřešit vylosované vyřazovací zápasy' vám ​​umožní vybrat vítěze na zápas a vygenerovat další kolo odtud. Rozhodnutí je auditováno a lze jej přepsat opětovným výběrem."
        },
        {
          "title": "Co se uzamkne po 1. kole",
          "content": "Jakmile je spárováno 1. kolo, formát pavouka, počet partií na zápas a metoda nasazení jsou uzamčeny (HTTP 409); pravidla rozstřelu a jejich tempo hry zůstávají upravitelné. Editor ručního nasazení (drag-and-drop) je k dispozici pouze pro jednotlivá vyřazení s metodou nasazení „ručně“ a před prvním kolem. Ve vícefázovém turnaji vyřazovací fáze nasazuje své postupujícíory z přechodu, takže zde neplatí turnajová metoda nasazování.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Zobrazení a označení kol",
          "content": "Na stránce párování můžete přepínat mezi pavoukem a seznamem po kolech; ve dvojité eliminaci se vítězná skupina, skupina poražených a velké finále vykreslují samostatně. Veřejný pavouk se nachází na /public/turnaje/<slug>/bracket. Označení kol jsou odvozena: finále, semifinále, čtvrtfinále, jinak „kolo 16/32/…“, plus „poražení R n“, „velké finále“, „velké finále (reset)“ a „zápas o 3. místo“."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: listina, náhled a soubor hlášení",
      "icon": "🧾",
      "items": [
        {
          "title": "Odkud pochází listina DWZ",
          "content": "Seznam DWZ se nenahrává, ale synchronizuje se automaticky prostřednictvím rozhraní REST ratingového portálu německé federace. Na /rating-listech se objeví seznam DWZ s dobou platnosti, počtem hráčů a datem importu; tlačítka upload a re-sync tam platí pouze pro FIDE seznamy.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Denní synchronizace",
          "content": "Synchronizace DWZ se spouští denně ve 3:00 a při spuštění serveru, pokud je existující seznam starší než sedm dní. Pokud se data ratingového portálu od posledního importu nezměnila, import je přeskočen – seznam, který vypadá „neaktualizovaný“, je obvykle správný, spíše než poškozený. Vynucený opětovný import je dostupný pouze prostřednictvím spouštěče úlohy správce. Každý běh vytváří záznam úlohy; Importy DWZ a FIDE se vzájemně blokují, takže server nikdy neprovádí dva velké importy najednou.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Náhled DWZ uvnitř turnaje",
          "content": "Sloupec 'Náhled DWZ' odhaduje nový DWZ po každém kole podle německých ratingových předpisů (vývojový koeficient se zrychlením mládeže pod 20 a brzděním pod DWZ 1300 se záporným skóre). Propadnutí a byes jsou ignorovány. Nehodnocení hráči získají první DWZ až po minimálně pěti hrách proti hodnoceným soupeřům. Základem je rating zmrazený na začátku turnaje. Náhled je vysloveně neoficiální — směrodatný je vlastní výpočet federace.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "Důležitý je index DWZ",
          "content": "DWZ se zobrazí jako „rating – index“ (např. 1900 – 65). Index omezuje, jak daleko se rating může posunout, a automaticky pochází ze seznamu DWZ. Pro hráče zadaného rukou bez indexu náhled používá čepici pro zavedené hráče spíše než velmi těsnou čepici pro začátečníky. DWZ 0 znamená „žádný národní rating“ – členové federace bez DWZ se v seznamu objeví tímto způsobem."
        },
        {
          "title": "Vytvoření souboru hlášení DWZ",
          "content": "'Export DWZ' v přehledu turnaje vytvoří soubor XML pro ratingový portál (schéma DSB_DWZ_TournamentReport 2.5) pro každý typ turnaje. Jsou zahrnuta pouze dokončená kola; kola rozstřelu vyřazovacího systému (rapid, blitz, armageddon) jsou vyloučena, zatímco fáze play-off jsou zahrnuty. Zápasy družstev se hlásí šachovnici po šachovnici jako jednotlivé partie. Identifikátor turnaje zůstává stabilní při opakovaných exportech, takže lze porovnat opravy.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Co export vyžaduje",
          "content": "Pokud chybí povinné údaje, export se přeruší s konkrétním seznamem vad namísto vytvoření nepoužitelného souboru: místo konání, časová kontrola, datum zahájení, platný počet kol, alespoň dva účastníci, alespoň jedna hodnotitelná hra, plus rok narození a jedinečné startovní pořadí pro každého hráče. Zpráva jmenuje dotčené hráče — vyplňte údaje a znovu exportujte.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Veřejné vyhledávání hráčů federace",
          "content": "Prohledávání seznamu DWZ funguje i bez přihlášení (samoregistrace, vyhledávání hráčů): minimálně dva znaky, omezeno na 30 požadavků na IP za minutu. Hráč federace má jeden záznam za klub — ten aktivní je směrodatný a určuje zobrazený klub."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Průvodce a expertní režim",
      "icon": "🧭",
      "items": [
        {
          "title": "Průvodce krok za krokem",
          "content": "Nové turnaje se vytvářejí na /tournaments/new v pěti krocích: typ, základní údaje, formát a kola, bodování a rating, kontrola a vytvoření. Výběrem karty „Vícestupňové“ v kroku typu se přidá krok s posloupností fází. Krok kontroly přesně ukazuje, co bude uloženo.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Návrh počtu kol",
          "content": "Zadejte očekávaný počet hráčů a průvodce navrhne počet kol (např. 5 kol do 8 hráčů, 7 do 32, 9 do 64). Obrázek je informativní a neukládá se. U turnajů systémem každý s každým a vyřazovacím systémem se počet kol odvozuje ze seznamu hráčů."
        },
        {
          "title": "Expertní režim",
          "content": "'Přepnout do expertního režimu' otevře /turnaje/nové/expert se stejným formulářem jako nastavení turnaje – každá karta na jedné obrazovce, bez podrobného průvodce. Ukládá stejnou cestou, takže výsledek je identický.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Živý přenos partií",
      "icon": "🎥",
      "items": [
        {
          "title": "Tři druhy zdrojů",
          "content": "Na kartě 'Vysílání' můžete nastavit zdroj živého vysílání: 'PGN URL' (neustále aktualizovaný soubor PGN, jak je zveřejňován vysíláním DGT LiveChess, LiveChess Cloud nebo Lichess), 'PGN upload' (soubor do 2 MB; opětovné nahrání nahrazuje předchozí hry) nebo 'DGT LiveChess' (přímé připojení k serveru LiveChess's tlačítkem LiveChess). Interval dotazování je konfigurovatelný.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relay pro cloudové instalace",
          "content": "Pokud OpenPairing běží v cloudu, nemůže se dostat do sítě místa konání. V takovém případě spusťte přiložený reléový skript (scripts/broadcast-relay.ts) na turnajovém notebooku s adresou LiveChess, adresou URL pro příjem a tokenem zobrazeným při vytvoření zdroje; to tlačí hry ven.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Přiřazení partií k párování",
          "content": "Hry jsou spárovány do párování v tomto pořadí: ruční mapování, pak číslo šachovnice z PGN (s nastavitelným posunem čísla šachovnice) a nakonec porovnávání jmen. Pokud to zůstane nejednoznačné, hra je označena jako nepřiřazená a nikdy nebyla uhodnuta – přiřadíte ji sami v dialogu.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Výsledky z přenosu",
          "content": "Volitelně může vysílání navrhnout výsledky. Návrhy jsou ve stejné frontě jako příspěvky hráčů a nikdy se nepoužijí automaticky – schválení zůstává na vás.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Veřejná stránka partií",
          "content": "Diváci sledují partie na /public/turnaje/<slug>/hry: diagram, hodiny, výsledek a prohlížeč hry pro procházení tahů; živé hry se nejprve seřadí a stránka se sama obnoví. PGN kola nebo celého turnaje lze stáhnout. Hry Chess960 jsou analyzovány správně.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Obrázky, fotografie a text turnaje",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner a fotogalerie",
          "content": "Záložka 'Média' je místo, kam nahrajete banner pro horní část stránky veřejného turnaje a až 20 fotografií galerie (po 5 MB, JPEG/PNG/WebP; jejich velikost se změní na straně serveru a uloží se jako WebP). Změňte jejich pořadí přetažením; titulky jsou volitelné.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Schvalování fotografií hráčů",
          "content": "Hráči mohou prostřednictvím portálu přispívat vlastními fotografiemi. Objeví se až po vašem schválení pod 'Čeká na schválení'; pouze schválené obrázky galerie jsou vždy veřejné. Titulky jsou na straně serveru HTML odstraněny.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Popis turnaje",
          "content": "Záložka 'Popis' obsahuje bohatý textový editor (nadpisy, seznamy, citace, odkazy, tabulky) pro volně formátovaný turnajový text zobrazený na veřejné stránce. Text lze udržovat v němčině i angličtině."
        },
        {
          "title": "Import existujícího oznámení",
          "content": "Místo přepisování nahrajte existující oznámení jako.docx,.odt,.pdf nebo.rtf (max. 10 MB). Text se převede a zůstane upravitelný v editoru; obrázky se nepřenášejí. Před uložením to zkontrolujte — import nahradí aktuální text.",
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
      "title": "Protokol činností a rozporované výsledky",
      "icon": "📜",
      "items": [
        {
          "title": "Historie turnaje",
          "content": "Karta „Aktivita“ zaznamenává každou změnu v turnaji – od generování párování přes opravy výsledků až po uzavření fáze. Filtrujte podle závažnosti (informace, upozornění, kritický), aktéra (rozhodčí, systém, hráč na portálu), entity a časového rozsahu; každý záznam se rozšíří na srovnání před/po. Vlastník může protokol exportovat jako CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Veřejná historie",
          "content": "Podmnožina událostí se také objeví na /public/turnaje/<slug>/activity. Osobní pole (e-mail, telefon, datum narození, adresa, členská a FIDE čísla) jsou odstraněna a interní události zůstávají soukromé.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Rozporované výsledky",
          "content": "Když hráč napadne potvrzený výsledek, vznikne spor. /turnaje/<id>/disputes uvádí každý případ s kolem, hráči, nárokovaným výsledkem, důvodem a stavem (nevyřízeno, vyřešeno, zamítnuto). Stránka v současné době není propojena z lišty karet a otevírá se přes její adresu. Řešení sporu může nést opravený výsledek — je zapsáno zpět do párování, výsledku na šachovnici a skóre kola a auditováno.",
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
      "title": "Zálohy, obnovení a import",
      "icon": "💾",
      "items": [
        {
          "title": "Automatické body obnovení",
          "content": "Před rizikovými operacemi si systém udělá zálohu sám. Spouštěč je uveden vedle: generování párování, regenerace párování, úpravy párování, přepsání výsledku, mazání kola, hromadný import hráče, konverze typu, před obnovením — plus „manuál“ pro body, které si sami vytvoříte.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Obnovení a stahování",
          "content": "Na záložce 'Zálohy' lze stáhnout, odstranit nebo obnovit každý bod. Obnovení nahradí všechna aktuální turnajová data daty ze zálohy – v dialogovém okně se uvádí, že to nelze vrátit zpět a jako první se automaticky zaznamená bod „před obnovením“."
        },
        {
          "title": "Vytvoření turnaje ze souboru zálohy",
          "content": "Seznam turnajů nabízí 'Import backup': záložní soubor JSON se stane novým turnajem — užitečné pro převzetí turnaje z jiné instalace nebo pro opětovné zpřístupnění archivované události.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Import z URL TRF",
          "content": "„Importovat z URL“ načte soubor FIDE TRF přímo z veřejné adresy (např. export Lichess Swiss TRF nebo odkaz vytvořený SwissChess, JaVaFo nebo bbpPairings) a vytvoří nový turnaj s hráči, koly a výsledky. Jsou přijímány pouze soubory TRF; interní adresy jsou blokovány a velikost a doba trvání jsou omezeny.",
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
          "title": "Zapnutí a volba režimu",
          "content": "Přepínač „Chess960 (Fischer Random)“ způsobí, že každá hra začíná z vylosované pozice; párování, barvy a ratingy se nemění. Režim pozice rozhoduje o tom, jak často se losuje nová pozice: jedna pozice pro celý turnaj, jedna na kolo (obvyklá volba) nebo jedna na hru/kartu.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Čísla pozic",
          "content": "Pozice jsou označeny jejich Scharnaglovým číslem 0 až 959; číslo 518 je klasická výchozí pozice. Pro režim „jedna pozice pro celý turnaj“ můžete připnout pevné číslo; ponechání pole prázdného losuje náhodně, když je vygenerováno 1. kolo."
        },
        {
          "title": "Změna a nové vylosování",
          "content": "'Změnit pozici' vám umožní nastavit jiné číslo pro kolo nebo jednu hru, zadat platný Chess960 FEN, překreslit nebo překreslit každou partii kola; FEN lze kopírovat pro šachovnice a displeje. Samotný spínač Chess960 se zablokuje, jakmile je spárováno 1. kolo – pozice na kolo zůstávají měnitelné.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Další nástroje pro turnajový den",
      "icon": "🧰",
      "items": [
        {
          "title": "Prohlížení turnajů jiných rozhodčích",
          "content": "Jako rozhodčí si můžete přečíst každý turnaj na platformě – přehled, hráče, družstva, párování, pořadí, sestavy a nastavení jako plochu pouze pro prohlížení, plus exporty dat TRF, DWZ a Excel. Oblasti s osobními nebo citlivými údaji zůstávají skryté: protokol aktivit, seznam spolupracovníků, zálohy, registrace, přihlášení, média a spory. Nemůžete nic změnit – to vyžaduje vlastnictví nebo spolupráci.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Přehled prezence a QR",
          "content": "Když je check-in povolen, řídicí panel počítá přihlášené, čekající a celkový počet hráčů a zobrazuje metodu pro každý záznam. „Skenovat QR kód“ kontroluje hráče prostřednictvím kamery (kódy jsou podepsané a ověřené na straně serveru). 'Označit nepřítomné neaktivní' označí každého hráče, který se nepřihlásil, jako neaktivního najednou, takže nejsou spárováni.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Kontrolní seznam před párováním",
          "content": "Na stránce párování otevře 'Kontrolní seznam' přehled pro hráče se skóre, historií barev ve všech kolech, předchozími soupeři včetně jejich skóre a stavem plovoucí (plovoucí nahoru nebo dolů). Toto je klasická kontrola před zveřejněním párování.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatické vyplnění rozpisu",
          "content": "Na kartě „Plán“ odvozuje „Automatické vyplňování“ každé datum kola z data zahájení, času zahájení a intervalu (denně, každé 2 dny, týdně nebo bezplatný počet hodin). Jednotlivá data lze dodatečně přepsat; 'Clear' resetuje vše."
        },
        {
          "title": "Přesun hráčů do sesterského turnaje",
          "content": "Pokud se někdo zaregistroval ve špatné sekci, 'Přesunout' jej přesune do jiného turnaje stejné události. To funguje pouze tehdy, když žádný z turnajů nezačalo kolo; počáteční pozice, přiřazení šachovnic a zmrazený startovní rating jsou přepočítány v cíli a tah je auditován.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Kontroly před 1. kolem a pomůcky",
      "icon": "⚠️",
      "items": [
        {
          "title": "Varování o řazení před 1. kolem",
          "content": "Před párováním 1. kola systém kontroluje, zda jsou účastníci seřazeni podle pořadí (a v případě týmů je pořadí na tabuli správné). Pokud ne, varování uvádí dotčené hráče nebo šachovnice - a slyšitelný toast také hoří, takže tágo není ztraceno, pokud dialog je vynechán. Můžete spárovat stejně nebo opravit druh jako první.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Nápověda přímo v nastavení",
          "content": "Konfigurační obrazovky pro pomocná hodnocení, kategorie a ceny nesou krátké inline vysvětlení každého termínu. Použité možnosti již nevyžadují přepnutí zpět do manuálu.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Pomocná hodnocení na dvě desetinná místa",
          "content": "Hodnoty pomocného hodnocení jsou vyjádřeny v souladu se dvěma desetinnými místy (např. 12.50 místo 12.5). To zabraňuje záměně s body a odpovídá DSB- styl report výstup."
        },
        {
          "title": "Registrace pouze",
          "content": "V nastavení turnaje můžete označit událost jako invita- pouze. Systém generuje tajný registrační token; registrační stránka je dostupná pouze přes token URL. Turnaj zůstává veřejně viditelný, ale účast je řízena.",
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
      "title": "Přehled administrace",
      "icon": "🛡️",
      "items": [
        {
          "title": "Přístup přes /admin",
          "content": "Uživatelé s úlohou ADMIN nebo SUPER _ ADMIN dostanou vyhrazenou sekci pod / admin se třemi kartami: Práce, systém a uživatelé. ARBITER, PLAYER, a VIEWER role nemohou vstoupit a jsou přesměrovány na / turnaje (nebo / já pro PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Role a oprávnění",
          "content": "Pět rolí, nejnižší až nejvyšší přístup: VIEWER (vyhrazeno pro budoucí rozhodčí - udělen pouze read- role; nelze přiřadit v tomto vydání). PLAYER (vlastní data hráče + přístup ke čtení; může držet více propojených řádků hráčů jménem dětí nebo stážistů). ARBITER (vlastní turnaje + přijatá spolupráce). ADMIN (všechny turnaje / události / rating-listy, uživatelská správa pro non-administrátorské role). SUPER _ ADMIN (vše výše, plus podpora ostatních do admin úrovně, přístup k / api / admin / systém, a destruktivní pracovní místa, jako je backup-purge). Pouze stávající SUPER _ ADMIN může udělit ADMIN nebo SUPER _ ADMIN.",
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
      "title": "Vystupování za jiného uživatele",
      "icon": "🎭",
      "items": [
        {
          "title": "Přihlášení jako jiný uživatel",
          "content": "Ze záložky Uživatelé, ADMIN může imitovat jiného uživatele - užitečné pro podporu a reprodukci hlášených problémů. Původní admin zůstává připojen v pozadí.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner a bezpečnost",
          "content": "Zatímco imitace je aktivní, každá stránka zobrazuje banner s imitovaným uživatelským jménem a původním jménem admina. Banner je v normálním toku dokumentu (není lepkavý), takže se nepřekrývá s navbar."
        },
        {
          "title": "Ukončení vystupování za jiného uživatele",
          "content": "POST / api / auth / end- impersonation ukončí relaci a obnoví původní účet. Anonymní volající dostanou 401, ověřené volající bez aktivního napodobování dostanou 400 - čisté kódy pro sledování.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Správa uživatelů",
      "icon": "👤",
      "items": [
        {
          "title": "Seznam a vytvoření uživatelů",
          "content": "Záložka Uživatelé zobrazuje každý účet s e-mailem, rolí a datem vytvoření. 'Vytvořit nové' poskytuje uživateli dočasné heslo - toto heslo se zobrazí jednou."
        },
        {
          "title": "Změnit roli",
          "content": "Kliknutím změníte roli uživatele. Admin systému bootstrap je chráněn proti náhodnému degradaci - nelze jej snížit na ARBITER nebo PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Obnovit heslo",
          "content": "'Obnovit heslo' vytváří nové dočasné heslo pro uživatele. Uživatel je vyzván, aby jej při dalším přihlášení změnil."
        },
        {
          "title": "Smazat uživatele",
          "content": "Odstranění uživatelských kaskád přes jejich turnaje podle schématu; to by mělo být provedeno úmyslně."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Úlohy a ruční spouštění",
      "icon": "⚙️",
      "items": [
        {
          "title": "Spuštění úloh",
          "content": "Ze záložky Jobs můžete ručně spustit tři práce na pozadí: DWZ synchronizace (reimportovat ratingový seznam), DB zálohování (PostgreSQL skládka) a zálohování (odstranit staré zálohy na retenční politiku). Každý start nahrává řádek JobRun.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Živý výstup (SSE)",
          "content": "Zatímco práce běží své výstupní proudy do prohlížeče přes Server- Sent Události. Vidíte pokrok, chyby a konečný stav bez nahrávání."
        },
        {
          "title": "Historie úloh",
          "content": "JobRuns přetrvávají se startovním / koncovým časovým razítkem, trváním, statusem výstupu a výstupním snippetem. Použít historii k ověření, např., včerejší záložní cron skutečně uspěl."
        },
        {
          "title": "Vynucená resynchronizace DWZ",
          "content": "Ruční DWZ spoušť ignoruje caching heuristics a reimportovat DSB seznam úplně. Užitečné, když se po změně seznamu utuží data.",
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
          "title": "Databáze a migrace",
          "content": "Záložka System zkoumá připojení DB a zobrazí nejnovější aplikovanou migraci Prisma. Pomáhá potvrdit, že všechny běžící lusky / kontejnery jsou na stejném schématu."
        },
        {
          "title": "Stav cronu",
          "content": "Pro každou built- in cron (DWZ synchronizace, záloha, záloha, denní shrnutí) je zobrazen časový údaj posledního úspěšného běhu. Chybějící záznam znamená, že práce nebyla spuštěna nebo je zakázána."
        },
        {
          "title": "Proměnné prostředí",
          "content": "Kritické env proměnné (DATABASE _ URL, NEXTAUTH _ URL, SMTP _ *, ADMIN _ OTITION _ EMAIL, atd.) jsou uvedeny s jejich statusem přítomnosti - hodnoty nejsou zobrazeny, pouze 'set' / 'chybí'. Umožní vám rozpoznat konfigurační mezery bez úniku tajemství.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informace o běhovém prostředí",
          "content": "Zobrazí se uzel, čas serveru a uzávěr kontejneru (1536 MB). Kšiltovka je úmyslná: před ukončením procesu se vynoří z paměti."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Oznámení o selhání",
      "icon": "📧",
      "items": [
        {
          "title": "Příjemce",
          "content": "Kdo je nakonfigurován v ADMIN _ OZNÁMENÍ _ EMAIL obdrží kritický-incident e-maily. Pokud dojde k odstavení, upozornění budou tiše zahozena - nastavte ji."
        },
        {
          "title": "Co spouští upozornění",
          "content": "Upozornění na oheň: HTTP 5xx odpovědi, monitorované 4xx kódy (403 / 409 / 413), neúspěšný dovoz (ratingové seznamy, TRF), neúspěšné zálohování, nezachycené výjimky, a OOM potraty.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplikace",
          "content": "Identické chyby jsou spojeny přes posuvné okno (otisk prstu + kategorie), takže 5xx bouře nevytváří stovky e-mailů. Délka okna je konfigurovatelná pomocí ADMIN _ OZNÁMENÍ _ DEDUP _ MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "Samostatný kontejner Docker sleduje protokoly kontejneru aplikace pro OOM / přerušení vzorů a emaily admin, i když proces aplikace již není funkční. Zůstaneš informovaný přes tvrdé nehody.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Denní souhrn",
          "content": "Volitelně cron vysílá denní strávení každé výstrahy z posledních 24 hodin - včetně těch, které potlačuje duplikace. Hodí se na pozorování věcí, které se dostaly pod radar.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Adresáře, žebříčky a auditní protokol",
      "icon": "🗂️",
      "items": [
        {
          "title": "Další záložky pro správu",
          "content": "Kromě Jobs, System a Users je zde záložka 'Clubs' a — pouze pro SUPER_ADMIN — 'Audit log'. Protokol auditu uvádí uživatelské události (vytvořené, aktualizované, změněné role, smazané, zosobněné, resetování hesla) a změny nastavení systému s časovým razítkem, aktérem a dotčeným účtem, 50 záznamů na stránku.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Přestavba adresáře klubů a žebříčků",
          "content": "Veřejný adresář klubů a žebříčky hráčů jsou odvozeny z ratingových seznamů a jsou znovu vytvořeny po každém úspěšném importu DWZ nebo FIDE (druhy práce 'obnovení klubového adresáře' a 'přestavba žebříčku'). Neúspěšné opětovné sestavení ponechá samotný import platný; přestavbu lze také spustit ručně a vše, co chybí, je dohoněno při startu serveru.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Souřadnice klubů",
          "content": "Záložka 'Kluby' je místo, kde jsou uchovávány souřadnice pro mapu klubu; adresář svázaných míst automaticky doplní chybějící místa. Kluby, které se již neobjevují v žádném seznamu, jsou vynulovány, nikoli smazány, takže jednou zadané souřadnice jsou zachovány.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Import ratingové listiny (idempotentní)",
      "icon": "🔁",
      "items": [
        {
          "title": "Pokračování po částečném selhání",
          "content": "Pokud import rating- list zemře na půl cesty (např. síťový škytavka), další běh pokračuje z místa, kde skončil, spíše než začít znovu. Provedeno prostřednictvím částečných unikátních indexů (pkz pro DWZ, fideId pro FIDE) a skipDuplicates."
        },
        {
          "title": "Atomická výměna",
          "content": "Znovu nahrát seznam není nejprve smazat starou tabulku - vyhledávání zůstává k dispozici po celou dobu importu. Pouze na konci se systém atomicky přepíná na nový seznam, takže není žádné prázdné okno.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Neúplná data jsou skryta",
          "content": "Dovoz, který dosud nebyl dokončen, není ve veřejném pátrání vystaven. Hráči nikdy vidět 'polonaložený' seznam mid- import."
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
          "title": "Co nabízí server MCP",
          "content": "OpenPairing provozuje na adrese /api/mcp (Streamable HTTP) server Model Context Protocol, takže AI asistenti jako Claude mohou šachová data vyhledávat přímo. Pro veřejné nástroje nepotřebujete účet: zveřejněné turnaje s pořadím, párováním, křížovými tabulkami, pavouky, harmonogramy a partiemi v PGN, vyhledávání hráčů DWZ/FIDE a historie ratingu, kluby, žebříčky a starší archiv DWZ.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Konfigurační soubor pro HTTP klienty",
          "content": "Klientům, kteří přijímají vzdálené servery MCP v konfiguraci JSON mcpServers (například Cursor), stačí tento záznam a účet nepotřebují. V Claude Desktop nebo na claude.ai místo toho přidejte výše uvedenou adresu jako vlastní konektor (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (příkazový řádek)",
          "content": "Spusťte tento příkaz ve svém projektu, abyste server zaregistrovali v Claude Code; přidáte-li --scope user, bude dostupný ve všech projektech. V Claude Code příkaz /mcp ukáže, zda připojení funguje.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klienti pouze se stdio",
          "content": "Klienti, kteří umí spouštět jen místní programy (stdio), například claude_desktop_config.json v Claude Desktop, se připojují přes most mcp-remote. Ten vyžaduje Node.js; npx jej stáhne při prvním spuštění.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Rozhodčí a správci: osobní API token",
          "content": "S osobním API tokenem, zasílaným v hlavičce Authorization, získají rozhodčí a správci úplný katalog: nastavení turnaje, hráče, kola, výsledky, exporty a správu systému. Token smí to, co povoluje vaše role, buď jen čtení, nebo čtení i zápis; nevratné akce jako mazání nebo resetování navíc vyžadují samostatný příznak 'Allow destructive actions' (povolit destruktivní akce). Přidáním ?profile=lean (90 nástrojů), core (154, výchozí) nebo full (187) k URL zvolíte sadu nástrojů.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Vytvořit API token", "url": API_TOKENS_URL }
        },
        {
          "title": "Token v Claude Code a klientech stdio",
          "content": "V Claude Code předejte token pomocí --header, jak je uvedeno. U mcp-remote přidejte do args \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" a v env nastavte OPENPAIRING_AUTH na \"Bearer opk_…\", takže se token neobjeví ve výpisech procesů.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Struktura projektu a konvence",
      "icon": "📁",
      "items": [
        {
          "title": "Adresáře",
          "content": "src / app / (Next.js App Router), src / lib / (business logic), src / components / (UI), prisma / (schema, migrations, seed), e2e / (Playwright tests + fixtures), bin / (external párování bináries). Path alias '@ /' points to 'src /'."
        },
        {
          "title": "Přečtěte si CLAUDE.md a AGENTS.md",
          "content": "Oba soubory v repo root cover pravidlech projektu. Označují, že Next.js 16 má porušující změny - konzultujte uzel _ moduly / next / dist / docs / před zapsáním nového rámcového kódu."
        },
        {
          "title": "Technologie",
          "content": "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Kreditations, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn / ui (Base UI), Vitest, bbpPairings v6 (external)."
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
          "content": "npm run dev (vývojový server na localhost:3000), npm run build (produkční build), npm run lint (ESLint), npm test (jednorázový běh Vitestu), npm run test:watch (Vitest v režimu sledování)."
        },
        {
          "title": "Stažení externích binárek",
          "content": "npm run install-bbp stáhne spustitelný soubor bbpPairings do ./bin/. npm run install-javafo stáhne alternativní párovací program JaVaFo. Bez nich generování párování švýcarského systému selže."
        },
        {
          "title": "Testovací data (seed)",
          "content": "npm run seed spustí prisma/seed.ts a vytvoří asi 70 ukázkových turnajů všech sedmi typů turnajů (každý stav), k tomu akci a dvě listiny ratingů. Všechny mají předponu 'DEMO ' (slugy 'demo-…'); řádky 'TEST ' ze staršího seedu se uklidí. Offline verze načte stejná data ze svého prázdného seznamu turnajů ('Načíst ukázkové turnaje') a zase odstraní přesně tato data."
        },
        {
          "title": "End-to-end testy",
          "content": "npm run test:e2e spustí sadu testů Playwright přes ./e2e/run.sh. test:e2e:api spouští jen API driver, test:e2e:ui jen UI driver. Oba používají stejná testovací data z e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Databáze & Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Vytvořit migraci",
          "content": "npx prisma migrate dev -- name < name > generuje novou migraci z modifikovaného prisma / schema. Prisma a aplikuje to na Dev DB."
        },
        {
          "title": "Znovu vygenerovat klienta",
          "content": "npx prisma generuje osvěžení generovaného klienta Prisma. Výstupní cesta: src / generovaný / prisma - dle konvence tam klient žije, ne v nódu _ modules."
        },
        {
          "title": "Modely schématu",
          "content": "Základní modely: Uživatel, Turnaj, Player, Team / TeamMemmember, Round, Pairing, TeamPairing / BoardPairing. Nastavení: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin / ops: JobRun, TournamentCollaborator, ErrorNotification, Backup Heartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokální Postgres",
          "content": "docker složí -d spustí PostgreSQL 16 kontejner plus záložní a OOM- pozorovatel sidecars. Profil Caddy se aktivuje pouze v 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testy",
      "icon": "🧪",
      "items": [
        {
          "title": "Nastavení Vitestu",
          "content": "vitest.config.ts má zapnuté globals (bez popisu / it / očekávat potřebné dovozy) a zná alias '@ /'. Soubor nastavení: src / test / setup-intl.ts (i18n fixtures)."
        },
        {
          "title": "Spustit jeden test",
          "content": "npx vitest run src / lib / category - celý adresář. npx vitest run src/lib/tiebreak/koya.test.ts - jeden soubor. Testy živě v _ _ tests _ _ / složkách vedle zdroje."
        },
        {
          "title": "Reálné fixtures TRF",
          "content": "e2e / fixtures / drží 11 skutečných SwissChess TRF souborů pro kouřový postroj. Při změně formátu souborů I / O, vždy test proti skutečným produkčních souborů, ne jen ručně vyrobené vzorky.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e / run.sh zná řidiče 'api' a 'ui'. Strategický vzor umožňuje spustit stejný zkušební případ buď jako HTTP požadavek nebo prostřednictvím UI - rychlá zpětná vazba a realistická regrese v jednom apartmá."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Body rozšíření",
      "icon": "🧩",
      "items": [
        {
          "title": "Přidání párovacího programu",
          "content": "Vytvořte nový program implementující rozhraní engine v src/lib/pairing/ a zaregistrujte jej v továrně.t. Komunikace je přes TRF (trf- writer.ts a output- parser.ts) - každý s každým používá Bergerovy tabulky místo a nepotřebuje externí binární."
        },
        {
          "title": "Přidání pomocného hodnocení",
          "content": "Napište čistou funkci v src/lib/tiebreak/ se signaturou (context: TiebreakContext) => number[] a zaregistrujte ji do registry. Pro varianty týmu zrcadlit v team- registry. Zkoušky v kódovaných _ _ testech _ _ /."
        },
        {
          "title": "Filtry kategorií",
          "content": "src/lib/category/ definuje čtyři typy filtrů: AGE (mládež), AGE_MIN (senioři), RATING a GRADE (rozsah školních ročníků). Nové filtry mají stejný vzor: čistá funkce + schéma Zod v src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacionalizace",
      "icon": "🌍",
      "items": [
        {
          "title": "Nastavení next-intl",
          "content": "next- intl s výchozí locale německy, cookie-based, bez URL prefix. Překlady žijí ve zprávách / de.json a vzkazy / en.json. Server- side přes getTranslations () from next- intl / server."
        },
        {
          "title": "Stránka nápovědy je oddělená",
          "content": "Tato stránka nápovědy (src / app / help / content.ts) má záměrně vlastní literatury (contentDe a contenten), ne ve zprávách /. To udržuje in- app help texty a přehled nápovědy odděleny - test src / i18n / _ tests _ _ / tournament-help-keys.test.ts chrání hranice."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentace a autentizace",
      "icon": "🔬",
      "items": [
        {
          "title": "Hooky při startu serveru",
          "content": "src / instrumentation.ts implementuje registr Next.js () (validace env, admin bootstrap, DWZ + backup-purge crons, unhandRejektion / uncaughtException handlers) a onRequestError (), který přenese chyby route- handler na admin oznamovatele."
        },
        {
          "title": "Pomocné funkce autentizace",
          "content": "src / lib / auth-helpers.ts poskytuje applicAuth (), applicTournamentAccess () (vlastnictví + kontrola spolupracovníků) a applicAdmin () (ADMIN role). Trasy API by měly být vždy hlídány jedním z těchto pomocníků spíše než ad- hoc kontrolami."
        },
        {
          "title": "Upozorňování administrátorů",
          "content": "src / lib / notification / notificy-admin.ts je centrální vstupní místo pro záznamy. Nikdy nehází, deduplikuje pomocí otisku prstu + kategorie + okna a je připojen přes SMTP. Kategorie jsou udržovány v src / lib / notificaries.ts (HTTP _ 5XX, BACKUP _ FAIURE, import _ failure, UNCAUGHT _ EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
