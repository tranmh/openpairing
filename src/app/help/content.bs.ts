import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (bs); structure mirrors content.ts.
export const contentBs: HelpContent = {
  "pageTitle": "Pomoć",
  "pageSubtitle": "Dobrodošli u OpenPairing — sistem upravljanja šahovskim turnirima. Ovdje ćete naći pregled svih funkcija.",
  "tocTitle": "Sadržaj",
  "playerSectionTitle": "Za igrače, roditelje & trenere",
  "arbiterSectionTitle": "Za sudije & direktore turnira",
  "adminSectionTitle": "Za administratore",
  "developerSectionTitle": "Za programere",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Javni prikaz turnira",
      "icon": "🌐",
      "items": [
        {
          "title": "Tabela uživo & rang lista",
          "content": "Svaki objavljeni turnir ima svoju javnu stranicu. Možete pogledati trenutni poredak sa poenima i rezultatom u tajbrejku u bilo kom trenutku bez potrebe da se prijavite."
        },
        {
          "title": "Parovi",
          "content": "Stranica za uparivanje prikazuje trenutne i prošle runde — ko s kim igra, brojeve odbora i rezultate."
        },
        {
          "title": "Ukrštena tabela",
          "content": "Ukrštena tabela prikazuje sve pojedinačne rezultate između igrača na prvi pogled. Posebno korisno za turnire u krugu."
        },
        {
          "title": "Lista igrača",
          "content": "Potpuna lista svih registrovanih igrača sa njihovim rejtinzima (Elo, DWZ) i klubskom pripadnosti."
        },
        {
          "title": "Događaji & srodni turniri",
          "content": "Više turnira može biti grupisano u okviru jednog događaja (npr. Open + U18 + Seniori na istom vikendu ili Standard + Blitz na istom festivalu). Posjetite /public/events/[slug] za zajednički centar sa pregledom i linkovima na svaki podturnir. Na svakoj stranici turnira, traka sa tabletama iznad navigacije navodi sestrinske turnire - jednim klikom se prebacujete između njih bez ponovnog otvaranja čvorišta.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Obavještenja o novom kolu",
          "content": "Na javnoj stranici turnira dodirnite „Obavijesti me“, dozvolite obavještenja, potražite svoje ime (ili startni broj) i sačuvajte — bez računa, bez e-pošte. Možete odabrati do 20 igrača po turniru (npr. kao roditelj ili trener), timove na ekipnim turnirima ili „Cijeli turnir“. Odmah nakon čuvanja stiže potvrda; ako ne stigne, Vaš uređaj blokira obavještenja. Čim sudija upari kolo, dobijate po jedno obavještenje za svakog igrača s tablom, bojom i protivnikom (ili „slobodno kolo“); za timove meč i — kada se unese postava — tablu i boju. Ako sudija izmijeni parove, obavještenje „izmjena“ zamjenjuje prethodno, ali samo za igrače kojih se to tiče; ako se kolo obriše, u obavještenju piše „povučeni“. Na turnirima po kružnom sistemu prvo kolo stiže odmah, a svako sljedeće kada se prethodno kolo završi. Rezultati i tabela se ne šalju; obavještenje starije od 2 sata se odbacuje.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Obavještenja: iPhone, zaustavljanje, po uređaju",
          "content": "Na iPhoneu i iPadu (iOS 16.4 ili noviji) obavještenja rade samo za stranice na početnom ekranu: u Safariju dodirnite Dijeli, odaberite „Dodaj na početni ekran“, otvorite novu ikonu i tamo dodirnite „Obavijesti me“. Da biste ih zaustavili, ponovo otvorite „Obavijesti me“ i uklonite imena ili odaberite „Zaustavi sva obavještenja“; obavještenja možete blokirati i u pregledniku. Sve prestaje samo od sebe 14 dana nakon turnira. Vaš odabir važi samo za uređaj na kojem ste ga sačuvali — na drugom telefonu podesite ga tamo. Ako sudija vrati rezervnu kopiju turnira, odabiri se gube i morate ih ponovo sačuvati.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Prikaz kioska u sali za igru",
      "icon": "📺",
      "items": [
        {
          "title": "Šta je kiosk?",
          "content": "Kiosk je bezhromirani prikaz preko celog ekrana za televizore ili projektore u sali za igru. Automatski se rotira kroz parove, tabelu, najnovije rezultate, ukrštenu tabelu, KO stablo i timski poredak — nema trake za navigaciju, nema ispisa banera. Otvorite /public/kiosk/<slug> direktno ili neka sudija koristi stranicu za podešavanje.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Pošaljite rezultat sa kioska",
          "content": "Kada sudija omogući unos rezultata (submit=1 u URL-u kioska), možete dodirnuti svoje ime, vidjeti svoje uparivanje i prijaviti rezultat (bijeli / remi / crni). Podnošenje se prikazuje kao 'Na čekanju' na kontrolnoj tabli sudije i tamo je odobreno.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Eksterne stranice",
          "content": "Kiosk također može rotirati vanjske web stranice (sponzorske stranice, rasporedi, federacije) između prikaza turnira putem iframea. Neke web-lokacije blokiraju ugrađivanje iframe-a — to postaje vidljivo tokom izvođenja."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Online registracija",
      "icon": "📝",
      "items": [
        {
          "title": "Samoregistracija",
          "content": "Ako je direktor turnira omogućio online registraciju, možete se prijaviti direktno putem javne stranice turnira. Unesite svoje ime, klub i po želji vaš FIDE ID ili nacionalni rejting broj."
        },
        {
          "title": "Pretraga igrača DSB-a",
          "content": "Prilikom registracije, možete potražiti svoje ime u bazi podataka njemačkog šahovskog saveza. Vaš DWZ rejting i podaci kluba se tada automatski popunjavaju.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Status registracije",
          "content": "Ovisno o postavkama, vašu registraciju će pregledati i odobriti direktor turnira ili će odmah biti prihvaćena."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portal igrača & Račun",
      "icon": "🔑",
      "items": [
        {
          "title": "Pristup putem magičnog linka",
          "content": "Preko Portala za igrače možete vidjeti svoje lične podatke o turniru. Pristup je putem čarobne veze koja se šalje na vašu e-poštu — nije potrebna lozinka."
        },
        {
          "title": "Lični pregled",
          "content": "Na portalu možete vidjeti svoje parove, rezultate i trenutnu poziciju. Budite u toku tokom turnira."
        },
        {
          "title": "Račun igrača (PLAYER)",
          "content": "Registracijom za turnir automatski kreirate PLAYER nalog bez lozinke za vas. Prijavite se na /login sa čarobnom vezom do vaše e-pošte — bez lozinke i bez posebnog koraka za registraciju.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Vaša kontrolna tabla",
          "content": "/me navodi svaki turnir za koji ste registrovani, sa stanjem uživo i vašim sljedećim parovima. Roditelji i treneri sa više registrovanih igrača dobijaju raspored za više igrača koji prikazuje jednu kartu po igraču.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registrujte više igrača",
          "content": "Roditelji i treneri mogu registrovati više igrača u jednom toku. Veza (ja, dijete, štićenik) je snimljena — za 'sebe', javni profil se automatski polaže; za djecu, polaganje profila je sačuvano da bi dijete moglo kasnije.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Prebacivanje djeteta na vlastiti račun",
          "content": "Kada dijete bude dovoljno staro, podijeljeni tok ga premješta sa roditeljskog/trenerskog računa na njegov vlastiti PLAYER račun. Svi podaci o igračima i prijenos javnog profila; dnevnik revizije bilježi kretanje.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Javni profil igrača",
      "icon": "🪪",
      "items": [
        {
          "title": "Stranica profila /public/players/…",
          "content": "Svaki igrač ima javnu profilnu stranicu sa DWZ grafikonom karijere, statistikom za život (pobjeda po rangu, balans boja, najbolji protivnici) i potpunu listu turnira na kojima su igrali."
        },
        {
          "title": "Preuzimanje profila",
          "content": "Profil za koji nije tražen je lagana stranica samo za čitanje s dugmetom 'Zahtjev'. Možete podnijeti zahtjev putem e-mail linka ili direktno na mjestu događaja koristeći kod za ulazak koji izdaje sudija.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Značke & Dostignuća",
          "content": "Profili prikupljaju značke po turniru (npr. heroj na tabli, ubojica divova, klupski derbi) i kumulativne značke za sve događaje."
        },
        {
          "title": "Prepoznavanje igrača koji se vraćaju",
          "content": "Ako se registrujete putem e-pošte koju sistem već poznaje, prepoznaje vas kao igrača koji se vraća i prikazuje vaše postojeće podatke plus prompt za 'profil za potraživanje'."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Izdvajamo, podsjetnici & izvještaji",
      "icon": "✨",
      "items": [
        {
          "title": "Izdvajamo & kartice za dijeljenje",
          "content": "Kada se potvrde zapaženi rezultati, sistem kreira najzanimljivije tačke (ubica divova, niz pobeda, klupski derbi, heroj na tabli) i deljive OG kartice u 1200×630 (feed) i 1080×1920 (priča).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-poruke o objavi kola",
          "content": "Kada se runda objavi, dobijate e-poruku sa vašim uparivanjem — brojem odbora, bojom i podacima o protivniku koji se dostavljaju u vašu pristiglu poštu."
        },
        {
          "title": "T-7 / T-1 Podsjetnici",
          "content": "Cron šalje podsjetnike jednu sedmicu i jedan dan prije turnira tako da niko ne zaboravi da se pojavi.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Izvještaj o završetku turnira",
          "content": "Nakon završetka događaja dobijate lični izvještaj sa svojim rezultatima, DWZ pregledom, konačnim plasmanom i svakim istaknutim mjestom koje ste zaradili."
        },
        {
          "title": "Povlačenje ili zahtjev za slobodno kolo",
          "content": "Sa portala se možete povući ili zatražiti slobodno kolo. Zahtjevi idu direktno direktoru turnira.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Spor o rezultatu",
          "content": "Ako je potvrđeni rezultat pogrešan, možete ga osporiti na portalu. Sudija vidi spor na svojoj kontrolnoj tabli i odlučuje.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Vaši podaci & prava (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Izvoz podataka",
          "content": "Sa portala možete preuzeti potpisanu JSON datoteku koja sadrži sve vaše pohranjene podatke — prenosivost podataka prema GDPR Art. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Brisanje s rokom od 7 dana",
          "content": "Možete zatražiti brisanje. Nakon 7-dnevnog grejs perioda, podaci su anonimizirani i zavisni zapisi (registracije, rezultati) su pravilno kaskadni — istorijski rezultati turnira ostaju statistički netaknuti.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Potvrda dolaska",
      "icon": "✅",
      "items": [
        {
          "title": "Potvrda dolaska QR kodom",
          "content": "Ako je direktor turnira omogućio prijavu, možete se prijaviti na mjestu događaja putem QR koda. Ovo omogućava organizatorima da znaju ko je prisutan."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Podnošenje rezultata",
      "icon": "📊",
      "items": [
        {
          "title": "Slanje rezultata",
          "content": "Ovisno o postavkama turnira, možete sami poslati rezultat nakon partije. Postoje tri načina rada:"
        },
        {
          "title": "Režim: sudija odobrava",
          "content": "Vi dostavljate rezultat i sudija ga pregledava i potvrđuje. Dok se ne potvrdi, ostaje sačuvan kao prijedlog.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Režim: oba potvrđuju",
          "content": "Oba igrača moraju potvrditi rezultat. Ako se podnesci ne poklapaju, stvara se spor koji sudija treba da riješi.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Način: Direktno podnošenje",
          "content": "Dostavljeni rezultat se odmah prihvata — nije potrebna dodatna potvrda.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Tabela & dodatni kriteriji",
      "icon": "🏆",
      "items": [
        {
          "title": "Kako funkcioniše poredak?",
          "content": "Igrači se prvo sortiraju po bodovima. Kada su igrači izjednačeni po poenima, rezultati u tajbrejku određuju konačan plasman."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz rezultat je zbir bodova svih vaših protivnika. Što su vaši protivnici jači, to je veći vaš Buchholz. Buchholz Cut 1 ispušta rezultat najslabijeg protivnika.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Bergerov rezultat broji pune bodove protivnika koje ste pobijedili i polovinu poena protivnika s kojima ste remizirali. Posebno je uobičajeno na turnirima po krugu.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Ostali dodatni kriteriji",
          "content": "OpenPairing podržava preko 25 različitih sistema za taj brejk, uključujući progresivni rezultat, ocenu performansi, FIDE Fine, Koya sistem, direktan susret i mnoge druge."
        },
        {
          "title": "DWZ pregled (nezvanično)",
          "content": "Kolona 'DWZ preview' prikazuje procijenjeni novi njemački DWZ rejting svakog igrača nakon svake runde, na osnovu završenih igara. Implementira DSB Wertungsordnung (Anhang 1.2: razvojni koeficijent sa ubrzanjem mladih za igrače ispod 20 godina i kočenjem za igrače ispod DWZ 1300 sa negativnim rezultatima). Partije bez borbe i slobodna kola su isključeni. Zvanični DWZ utvrđuje samo obračun DSB-a — ovaj pregled nije obavezujući. Kliknite na ime igrača na ljestvici da biste vidjeli grafikon po rundi.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Trenutni naspram početnog rejtinga",
          "content": "Na dugim turnirima (npr. polugodišnja klupska prvenstva) DWZ ili Elo se mogu mijenjati između kola. Na tabeli tada se prikazuje i rejting zamrznut na početku turnira (koji se koristi za uparivanje i dodatne kriterije) i trenutni rejting uživo, jedan pored drugog, kada se razlikuju. Parovi i dodatni kriteriji u skladu sa FIDE nastavljaju da koriste startni rejting; samo prikaz prati živu vrijednost.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Čitanje ukrštene tabele",
      "icon": "📋",
      "items": [
        {
          "title": "Šta pokazuje ukrštena tabela?",
          "content": "Ukrštena tabela prikazuje sve rezultate između igrača u matrici. Svaka ćelija sadrži rezultat protiv odgovarajućeg protivnika (1 = pobjeda, ½ = neriješeno, 0 = poraz). To je centralni pregled posebno na turnirima po krugu."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Turniri u više faza",
      "icon": "🔗",
      "items": [
        {
          "title": "Kvalifikacije i finale na jednom turniru",
          "content": "Neki turniri se odvijaju u nekoliko faza: prvo kvalifikacije (švicarske ili round-robin grupe), zatim finalna faza kao nokaut ili plasman. I dalje ostaje jedan turnir sa jednom javnom adresom — nikada ne morate da prelazite sa jedne na drugu stranicu turnira.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Kartice faza",
          "content": "Iznad poretka, parova i ukrštene tabele nalazi se traka sa karticama koja navodi svaku fazu. Svaka faza ima svoj stol; krugovi se kreću kontinuirano kroz cijeli turnir. Prebacivanje faza zadržava vaš trenutni prikaz i filter kategorije i samo resetuje izbor kruga. Nokaut faza nema ukrštenu tabelu – umjesto toga prikazuje nosač."
        },
        {
          "title": "Konačni poredak u svim fazama",
          "content": "Kada se završi posljednja faza, pojavljuje se kartica 'Konačno rangiranje'. On spaja svaku fazu u jednu završnu tabelu: ko god je dobio dalje, završava ispred svih eliminisanih ranije, a unutar faze odlučuje pozicija. Prije toga, u napomeni se objašnjava da se konačan plasman utvrđuje tek nakon posljednje faze.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Doigravanje i kolo za plasman",
          "content": "Ako su takmičari izjednačeni po bodovima i po svakom dodatnom kriteriju na granici prolaza, sudija može umetnuti doigravanje – zasebnu kratku fazu koja odlučuje samo o spornim mjestima; na traci s karticama označeno je kao doigravanje. U kolu za plasman niko nije eliminisan: igra se nastavlja nakon poraza sve dok se ne odigraju sva mjesta.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Rangiranje & Statistika igrača",
      "icon": "🧮",
      "items": [
        {
          "title": "Rangiranje sa DWZ-a i Elo-a",
          "content": "/public/players/rankings nudi rang liste napravljene od uvezenih njemačkih DWZ i FIDE lista, koje se mogu filtrirati prema vrsti rejtinga, federaciji, državi, gradu, klubu, starosnoj grupi i polu. Gotove odredišne ​​stranice postoje za Njemačku, svaku saveznu državu, žene, U8 do U25, seniore 50+/65+ i Elo standard/rapid/blitz. Neaktivni igrači su podrazumevano skriveni; prvih 10.000 mjesta je dostupno (50 po stranici).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Traženje talenata",
          "content": "Pronalazač talenata navodi mlade igrače sa najvećim porastom u procentilu godine rođenja tokom 1, 3, 6 ili 12 mjeseci - rastuće krive se ističu prije apsolutnog rejtinga. Igrači bez dovoljno istorije rejtinga jednostavno se ne pojavljuju."
        },
        {
          "title": "Rejting prilagođen dobi (indeks talenta)",
          "content": "Rejting prilagođen uzrastu je rejting igrača minus srednji rejting svih rođenih u istoj godini: pozitivno znači jači od tipičnog igrača tog uzrasta. Lista je sortirana po dobnom postotku tako da jaki juniori nisu zakopani pod jačim odraslim osobama. Godine rođenja s manje od 30 igrača s rejtingom su izostavljene.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Karta percentila",
          "content": "Mapa percentila prikazuje, za svaku godinu rođenja, rejting na 5., 10., 25., 50., 75., 90. i 95. percentilu — „koliko je dobro u mojim godinama?“. Opisuje igrače koji postoje danas i nije eksplicitno prognoza kako se rejting razvija s godinama."
        },
        {
          "title": "Podcijenjeni igrači",
          "content": "Ova lista upoređuje performanse turnira na ovoj platformi sa objavljenim DWZ-om: rejting performansi (prosječan rejting protivnika + 400 × (pobjede − porazi) / partije) minus DWZ, kroz klizni period od 12 mjeseci, samo standardni tempo igre, najmanje 10 partija za rejting. Partije bez borbe, slobodna kola i protivnici bez rejtinga se ne računaju.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Rekordi prekretnica",
          "content": "Tablice 'najmlađi koji su dostigli 1200 / 1400 / 1600 / 1800 / 2000 / 2200 pokazuju ko je najranije prešao prag rejtinga. Hvatanje je počelo tek u julu 2026., tako da se ploče vremenom popunjavaju; godine su izvedene iz godine rođenja (izvori ne sadrže datum rođenja), a svi koji su već bili iznad praga kada je snimanje započelo su skriveni po defaultu.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Odakle dolaze brojke",
          "content": "Svaka lista je izvedena iz uvezenih DWZ i FIDE rejting lista i ponovo se izračunava nakon svakog uvoza liste — DWZ svakodnevno kad god portal za obračun isporuči promijenjene podatke, FIDE mjesečno. Ovo je nezvanična prezentacija; publikacije Njemačkog šahovskog saveza i FIDE ostaju mjerodavne. Percentili, starosno prilagođene vrijednosti i poređenja prekretnica trebaju najmanje 30 igrača u godini rođenja, inače polje ostaje prazno. Region i klub dolaze iz DWZ klupskog ključa, tako da igrači samo FIDE ne nose regiju."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Klubovi & Ukupna statistika",
      "icon": "🏛️",
      "items": [
        {
          "title": "Imenik klubova",
          "content": "/public/clubs vam omogućava da pretražujete klubove po imenu, poštanskom broju ili gradu i sortirate po broju članova, prosječnom DWZ-u, prosječnom Elo-u ili imenu. Svaka stranica kluba prikazuje broj članova, DWZ/Elo prosjeke i najbolje rejtinge, mapu lokacija i popis članova."
        },
        {
          "title": "Indeks razvoja mladih",
          "content": "Indeks razvoja mladih rangira klubove prema napretku juniora, a ne prema snazi u vrhu: srednji procenat povećanja članova U25 tokom 12 mjeseci, broj U25 članova, broj najboljih 10% juniora i srednji rezultat prilagođen uzrastu. Navedeni su samo klubovi sa dovoljno aktivnih U25 članova; brojke dolaze sa DWZ liste.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Stranica statistike",
          "content": "/public/stats sumira svaku uvezenu rejting listu: broj klubova, igrače sa DWZ i Elo rejtingom, dva histograma distribucije rejtinga i najbolji klubovi po prosječnom DWZ-u i prosječnom Elo-u."
        },
        {
          "title": "Izvoz & ispis",
          "content": "Svaka od ovih lista može se izvesti kao JSON i ima svoj vlastiti prikaz za štampanje — zgodno za izvještaje klubova i aplikacije za finansiranje mladih.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Više funkcija za igrače",
      "icon": "✨",
      "items": [
        {
          "title": "Nokaut turniri",
          "content": "Nokaut turniri su prikazani kao turnirsko stablo. Izgubite igru ​​i ispadate (ili ispadnete na stranu gubitnika u dvostrukoj eliminaciji). Sjetva se obično vrši po rejtingu. Neki događaji uključuju i doigravanje za 3. mjesto.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM turniri",
          "content": "WAM (bečki način izjednačavanja) dijeli igrače u grupe koje igraju round-robin među sobom. Svaka grupa ima svoju tabelu na tabeli. Neki WAM događaji prate nokaut fazu između pobjednika grupa.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Registracija samo po pozivu",
          "content": "Neki turniri su označeni kao samo po pozivu. Registracija tada funkcionira samo putem pozivnog linka koji vam organizator šalje lično. Turnir je još uvijek javno vidljiv, ali se ne možete prijaviti bez tokena.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Instalirajte aplikaciju & pristup van mreže",
          "content": "OpenPairing je PWA: možete ga instalirati kao aplikaciju iz vašeg pretraživača (ikona u adresnoj traci na desktopu, 'Dodaj na početni ekran' na mobilnom). Javne stranice turnira — poredak, parovi, ukrštene tabele, lista igrača — ostaju čitljive van mreže nakon što ih učitate.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Magični link je istekao",
          "content": "Magične veze Portala igrača imaju ograničenu važnost. Ako vaša veza više ne radi, samo zatražite novu na portalu — odmah se šalje e-poštom."
        },
        {
          "title": "Mobilno & pogodno za ispis",
          "content": "Stranice za javne turnire optimizovane su za pametne telefone i isporučuju namjensku listu stilova za štampanje, tako da poredak i parovi budu jasno na papiru na mestu održavanja."
        },
        {
          "title": "Dijeli umjesto štampanja",
          "content": "Dijalog za potvrdu 'Sačuvaj papir' pojavljuje se prije svakog ispisa, pojavljuje se URL uživo, dugme za kopiranje i QR kod: gledaoci ga skeniraju na svom telefonu i vide poredak, parove i tabelu uživo - papir nije potreban. Ispis je još uvijek udaljen samo jednim klikom ako vam je zaista potreban. Svaka odštampana stranica takođe nosi diskretni baner 'Uživo: …' sa URL-om.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Početna stranica s pretragom & filterima",
          "content": "Javna odredišna stranica sadrži istaknuti dio uživo, četiri pločice statistike, pretragu bez odbijanja i filtere (format, status, sortiranje) sa URL-sinhroniziranim stanjem. Bočna traka sadrži feed aktivnosti, liste lidera na više turnira i iCal/RSS widget za pretplatu.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Sačuvaj turnire",
          "content": "Dodirnite ⭐ na bilo kojoj kartici da anonimno sačuvate turnire u kolačić (op2_saved, maksimalno 50 ID-ova). Red 'Saved' na odredišnoj stranici vraća ih nazad."
        },
        {
          "title": "Prebacivanje načina (Javno ↔ Uredi)",
          "content": "Kada ste prijavljeni, prekidač Eye/Wrench je uvijek vidljiv — on se prebacuje između javnog prikaza i stranice za uređivanje trenutnog turnira. Stranice javnih turnira također prikazuju tabletu 'Edit' za vlasnike i administratore.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impresum & Privatnost",
          "content": "Pravna obaveštenja su dostupna na /impressum i /datenschutz (stranice sa propisima na Nemačkoj). Oba su dostupna bez prijave."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Kreiranje turnira",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formati turnira",
          "content": "OpenPairing podržava sedam formata: Švicarski sistem, Round Robin, Švicarski sistem za timove (Swiss Team), Round Robin za timove (RR Team), WAM (Bečki Equalizing Mode), Knockout i Knockout Team. Svaki format ima svoja pravila za uparivanje i bodovanje.",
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
          "title": "Tempo igre",
          "content": "Birajte između Standard, Rapid i Blitz. Tempo igre utiče na to koje liste rejtinga i Elo kalkulacije se primenjuju.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Osnovne postavke",
          "content": "Odredite broj rundi, mjesto održavanja, datume, organizatora, glavnog sudiju i direktora turnira. Takođe možete odrediti da li je turnir rangiran FIDE i/ili nacionalno."
        },
        {
          "title": "Javni kratki naziv (slug)",
          "content": "Za URL javnog turnira dodijelite lak za korisnika (npr. 'club-championship-2026')."
        }
      ]
    },
    {
      "id": "events",
      "title": "Događaji",
      "icon": "📅",
      "items": [
        {
          "title": "Šta je događaj?",
          "content": "Događaj grupiše više turnira pod jednim kišobranom (npr. Open + U18 + Seniori istog vikenda ili Standard + Blitz na istom festivalu). Odnos je opt-in — samostalni turniri bez događaja se ponašaju kao i prije.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Javna stranica događaja",
          "content": "Svaki događaj ima svoju javnu stranicu na /public/events/[slug] sa pregledom, ključnim datumima i listom svih podturnira. Igrači i gledaoci sleću na jedno mesto i odatle skaču u pravi podturnir."
        },
        {
          "title": "Navigacijska putanja & traka srodnih turnira",
          "content": "Kada turnir pripada nekom događaju, iznad navigacije karticama se pojavljuje krušna mrvica s nazivom događaja i tabla sa sestrinskim turnirima — brzo prebacivanje između podturnira bez ponovnog otvaranja čvorišta.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Zaštita od miješanja vlasnika",
          "content": "Kreiranje ili dodavanje turnira događaju potvrđuje da i vi posjedujete događaj. Jedan testirani pomoćnik (assertEventAttachable) pokriva svaku putanju — POST/PUT na /api/tournaments i fokusirani PUT /api/tournaments/[id]/event — tako da sudija ne može tražiti događaj drugog sudije tako što će ga priložiti.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Upravljanje igračima",
      "icon": "👥",
      "items": [
        {
          "title": "Dodavanje igrača",
          "content": "Dodajte igrače pojedinačno sa imenom, rejtingom, klubom, FIDE ID-om i drugim poljima. Ili koristite masovni uvoz da dodate više igrača odjednom."
        },
        {
          "title": "Pretraga igrača",
          "content": "Pretražite DSB bazu podataka i uvezene rejting liste (FIDE ili nacionalne) da dodate igrače sa ispravnim DWZ/Elo rejtinzima. Podrazumevano, pretraga se podudara od početka imena. Prefiks sa * za pretraživanje bilo gdje unutar imena.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sortiranje & Numeracija",
          "content": "Igrači se mogu ponovo sortirati i numerisati prema različitim kriterijumima (npr. po rejtingu, imenu ili rasporedu). Način sortiranja prikaza je podesiv: nacionalni rejting, međunarodni rejting, oba ili maksimum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Masovni uvoz",
          "content": "Uvezite liste igrača iz CSV ili tekstualnih datoteka. Mapiranje kolona je fleksibilno.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Liste rejtinga",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE liste",
          "content": "Uvezite zvanične FIDE rejting liste za Standard, Rapid i Blitz. Liste se pohranjuju u sistemu i koriste za pretragu igrača i dodjeljivanje rejtinga.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Nacionalne liste",
          "content": "Uvezite nacionalne rang liste (npr. DWZ). Oni se također koriste za pretraživanje igrača i dodjelu rejtinga.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Održavanje rejtinga tokom turnira",
      "icon": "🪜",
      "items": [
        {
          "title": "Zamrznuti početni rejting (turnirski DWZ)",
          "content": "Kada se generira 1. krug, sistem snima trenutni DWZ i Elo svakog igrača u ratingNationalAtStart / ratingInternationalAtStart. Parovi, dodatni kriteriji u skladu sa FIDE i DSB obračun turnira čitaju samo ovaj snimak kasnije — kasnije osvežavanje liste rejtinga stoga ne može retroaktivno promeniti parove ili gotovi plasman.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Osvježite listu rejtinga usred turnira",
          "content": "Polugodišnja klupska prvenstva su nekada pogađala 409 kada je počelo prvo kolo. Taj blok je nestao — možete osvježiti DWZ / Elo listu usred turnira. Mijenja se samo trenutni rejting; atStart ostaje netaknut, a svako ažuriranje se bilježi kao TournamentAuditEvent (RATING_UPDATED_VIA_LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Ručno uređivanje igrača",
          "content": "Direktna uređivanja putem dijaloga Uredi igrača također rade usred turnira: nacionalni i međunarodni rejting se mogu uređivati, atStart se čuva. Info banner unutar dijaloga to eksplicitno označava. Svaka ručna promjena se evidentira kao RATING_UPDATED_MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dvije kolone & upozorenje o sortiranju",
          "content": "Tabela igrača prikazuje dvije kolone — Start i Current — sa delta indikatorom. Sortiranje po trenutnom rejtingu prikazuje žuto upozorenje da ovaj redoslijed sortiranja nije u skladu sa FIDE. Na tabeli, trenutni rejting se pojavljuje u liniji pored zamrznute vrijednosti čim se raziđu.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Regeneracija početnog ranga — Zona opasnosti",
          "content": "Prije 1. kola /players/resort radi bez trenja. Sredinom turnira akcija sada zahtijeva potvrdu kratkog naziva (ukucajte publicSlug) — namjerno smanjenje brzine, jer ponovno postavljanje može indirektno poremetiti raspored tabli i boje iz već odigranih rundi. Za formate vezane za raspored (Round Robin, RR Team, WAM, Knockout, Knockout Team) sistem odbacuje akciju direktno sa 409 — ugrađeni pomoćnik za sigurnost od kvarova (lib/resort-policy) postavlja nove tipove turnira na BLOCKED, tako da zaboravljeni slučaj nikada ne može tiho pokvariti turnirsko stablo.",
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
      "title": "Programi za uparivanje",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Zadani mehanizam za uparivanje. Implementira zvanični FIDE holandski sistem (FIDE priručnik C.04). Radi kao eksterni binarni fajl i kontroliše se preko TRF fajlova. Preporučeno za sve FIDE turnire.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternativni program za uparivanje. Može se koristiti kao rezervni ako bbpPairings nije dostupan.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Sistemi dodatnih kriterija",
      "icon": "⚖️",
      "items": [
        {
          "title": "Konfiguracija",
          "content": "Na kartici 'Dodatni kriteriji' u podešavanjima turnira, možete definisati kriterijume za taj brejk po svom željenom redosledu. Redoslijed određuje prioritet kada su igrači izjednačeni po bodovima."
        },
        {
          "title": "Pojedinačni dodatni kriteriji (25+)",
          "content": "Poeni, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progresivni rezultat, FIDE Fine, Direktan susret, Poeni iz mečeva, Zbir rejtinga protivnika, Prosjek rejtinga protivnika, Performanse, Poeni iz doigravanja, Poeni iz partija + kvalifikacije, Najviše partija crnim figurama, Veći broj pobjeda, Koya sistem, Ručni unos, Arranz sistem, Partije silazno, Rekurzivni rejting performansi, Prosječne rekurzivne performanse, Rejting performansi bez 2, Zbir varijabilnog Buchholza, rezultati u istoj grupi bodova."
        },
        {
          "title": "Timski dodatni kriteriji",
          "content": "Za timske turnire: timski meč bodovi, timski bodovi za igru, tim Buchholz, tim Sonneborn-Berger, timski direktni susret.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Upravljanje kolima",
      "icon": "🔄",
      "items": [
        {
          "title": "Kreiranje kola & generisanje parova",
          "content": "Kreirajte nove runde i pustite mašinu za uparivanje da automatski generiše parove. Program uzima u obzir bodove, dodjelu boja i zahtjeve pravila."
        },
        {
          "title": "Unos rezultata",
          "content": "Unesite rezultate direktno na stranicu za uparivanje: pobjeda bijelih, pobjeda crnih, neriješeno, bez borbe (bijeli ili crni), slobodno kolo (1, ½ ili 0 poena), obostrano bez borbe ili nije odigrano."
        },
        {
          "title": "Završavanje & ponovno otvaranje kola",
          "content": "Završite krug da otključate sljedeću rundu za uparivanje. Ako je potrebno, možete ponovo otvoriti završenu rundu da ispravite rezultate."
        },
        {
          "title": "Ponovno generisanje parova",
          "content": "Ako uparivanje nije ispravno, može se potpuno regenerirati. Upozorenje: svi uneseni rezultati će biti izgubljeni."
        },
        {
          "title": "Automatsko uparivanje preostalih igrača",
          "content": "Švicarski sistem: prvo ručno uparite nekoliko tabli u uređivaču (npr. u kolu kreiranom pomoću 'Pair manually'), a zatim kliknite 'Upari ostatak automatski'. Svaka potpuna tabla ostaje nepromijenjena; program uparuje sve ostale igrače po uobičajenim pravilima (zabranjeni parovi, zaštita kluba, ubrzanje). Zatraženi slobodni krugovi se poštuju, a neparni igrač dobija slobodan krug. Nesačuvane promjene se prvo sačuvaju."
        },
        {
          "title": "Izuzeća iz kola",
          "content": "Pojedinačni igrači mogu biti isključeni iz određenih rundi (npr. zbog odsustva). Oni će dobiti slobodno kolo ili jednostavno neće biti upareni.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Raspored kola",
          "content": "Zakažite datum i vrijeme za svaku rundu. Raspored je prikazan na javnoj stranici turnira iu pregledu turnira.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Načini unosa rezultata",
      "icon": "📝",
      "items": [
        {
          "title": "Sudija odobrava",
          "content": "Igrači dostavljaju rezultate, sudija ih pregledava i potvrđuje. Najsigurniji način za zvanične turnire.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Oba potvrđuju",
          "content": "Oba igrača moraju potvrditi rezultat. Ako se podnesci sukobljavaju, stvara se spor koji sudija treba da riješi."
        },
        {
          "title": "Direktan unos",
          "content": "Dostavljeni rezultat se odmah prihvata. Pogodno za ležerne turnire ili interne događaje u klubu."
        },
        {
          "title": "Upravljanje podnescima",
          "content": "Pod 'Prijave rezultata' možete vidjeti sve poslane rezultate, potvrde i sporove. Sporove može rješavati direktno sudija."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Timski turniri",
      "icon": "🏅",
      "items": [
        {
          "title": "Upravljanje timom",
          "content": "Kreirajte timove i dodijelite igrače. Redoslijed na tabli određuje koji igrač igra na kojoj ploči.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Parovi po tablama",
          "content": "U timskim mečevima table u svakom timskom paru dodjeljuju se automatski. Rezultati se bilježe i po tabli i kao timski (poeni iz partija i poeni iz mečeva)."
        },
        {
          "title": "Timsko bodovanje",
          "content": "Poredak timova može se sortirati po meč bodovima (2/1/0 ili 3/1/0) i poenima u igri. Dostupni su namjenski timski dodatni kriteriji (Buchholz, Sonneborn-Berger, Direct Encounter)."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategorije & Nagrade",
      "icon": "🎖️",
      "items": [
        {
          "title": "Dobne kategorije (mladi)",
          "content": "Kreirajte starosne kategorije za mlade igrače (npr. U8, U10, U12). Igrači se automatski dodjeljuju na osnovu godine rođenja.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Starosne kategorije (seniori)",
          "content": "Za seniore (npr. O50, O65), možete postaviti kategorije minimalne dobi.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Kategorije po rejtingu",
          "content": "Grupirajte igrače po rasponima rejtinga (npr. U1400, U1800) za zasebne tabele kategorija.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategorije po školskom razredu",
          "content": "Na školskim turnirima grupirajte igrače po razredu (npr. razredi 1–4 ili 5–7): kategorija razreda obuhvata raspon od najnižeg do najvišeg razreda (do 13). Igrači se raspoređuju prema razredu koji je za njih unesen (npr. 5, 5a, Kl. 5 ili raspon kao 3/4); igrač bez prepoznatljivog razreda nije ni u jednoj kategoriji razreda.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Konfiguracija nagrada",
          "content": "Definirajte nagrade po mjestu ukupnog poretka — iznos i kako ga dijele igrači na istom mjestu; lista nagrada ih dodjeljuje (nokaut turnir prema svom žrijebu, turnir s više faza prema konačnom poretku). Nagrade po kategorijama: u „Nagrade po kategorijama“ svaka kategorija (kartica „Kategorije“) dobija svoju 1., 2., … nagradu; ona pripada najboljima iz kategorije u istom poretku i ne dijeli se (odlučuju dodatni kriteriji). „Bez dvostrukih nagrada“ (zadano): igrač dobija samo jednu nagradu, veću, pri istom iznosu nagradu za mjesto; druga nagrada prelazi na sljedećeg igrača. „Na cijele jedinice“ zaokružuje podijeljene nagrade naniže i preostale jedinice daje po jednu bolje plasiranim igračima. U ekipnim turnirima nema nagrada po kategorijama."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Upravljanje registracijom",
      "icon": "📋",
      "items": [
        {
          "title": "Upravljanje online registracijama",
          "content": "Pod 'Registracije', možete vidjeti sve dolazne online registracije. Možete ih odobriti ili odbiti pojedinačno ili grupno.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Omogućavanje/onemogućavanje registracije",
          "content": "U podešavanju turnira možete uključiti i isključiti online registraciju. Kada se omogući, link za registraciju se pojavljuje na javnoj stranici turnira."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Objavljivanje",
      "icon": "🌐",
      "items": [
        {
          "title": "Objavljivanje turnira",
          "content": "Upotrijebite prekidač za objavljivanje kako bi vaš turnir bio javno vidljiv. Sve dok turnir nije objavljen, vidljiv je samo prijavljenim korisnicima koji imaju pristup."
        },
        {
          "title": "Javni kratki naziv (slug)",
          "content": "Dodijelite čitljivu oznaku za čist URL (npr. /public/tournaments/club-championship-2026). Bez slug-a, koristi se interni ID."
        },
        {
          "title": "Šta postaje javno?",
          "content": "Tablica, parovi, ukrštene tabele, lista igrača i raspored kola. Opciono i online registracija i portal igrača."
        },
        {
          "title": "Push obavještenja za igrače",
          "content": "Igrači, roditelji i treneri mogu putem „Obavijesti me“ na javnoj stranici turnira dobiti obavještenje kada je kolo upareno. Ne morate ništa raditi: ne postoji korak objavljivanja, obavještenja odlaze nekoliko sekundi nakon što se kolo sačuva. Pregled parova ne šalje ništa; neobjavljeni turniri i testne kopije nikada ništa ne šalju. Kada izmijenite parove, samo igrači kojih se to tiče dobijaju obavještenje „izmjena“; kada obrišete kolo, njegovi igrači dobijaju „povučeni“. Ne vidite ko prati — pretplate su anonimne. Nakon vraćanja rezervne kopije svi se moraju ponovo pretplatiti. Dugme se pojavljuje samo ako je operater stranice podesio push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Izvještaji & Izvoz",
      "icon": "🖨️",
      "items": [
        {
          "title": "Ukrštena tabela",
          "content": "Generirajte ukrštene tabele spremne za ispis sa svim rezultatima. Idealno za objavljivanje na mjestu događaja i za web stranice klubova."
        },
        {
          "title": "Statistika",
          "content": "Statistika turnira sa pregledom distribucije rezultata, razvojem rejtinga i drugim metrikama."
        },
        {
          "title": "Prilagođeni izgledi izvještaja",
          "content": "Kreirajte i sačuvajte prilagođene izglede kolona za izvještaje. Odaberite koje će se kolone (ime, klub, rejting, bodovi, dodatni kriteriji itd.) pojavljivati ​​kojim redoslijedom.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Izvoz u Excel",
          "content": "Izvezite liste igrača, stanje na tabeli i rezultate kao Excel fajl."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Postavljanje kioska (prikaz u dvorani)",
      "icon": "📺",
      "items": [
        {
          "title": "Stranica za podešavanje",
          "content": "Na /public/kiosk/<slug>/setup postoji javna forma koja gradi URL kioska: potvrdni okviri za preglede (parovi, poredak, najnoviji rezultati, ukrštena tabela, KO stablo, poredak tima), rotiranje/isključivanje, interval (5–600 s), prilagođeni naslov i eksterni URL-ovi za ugradnju. 'Pokreni kiosk' otvara URL u novoj kartici koju možete pokrenuti preko cijelog ekrana.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL parametri",
          "content": "Konfiguracija u potpunosti živi u parametrima upita — nije potreban DB red. Primjer: /public/kiosk/<slug>?views=parovi, poredak, najnoviji & rotate=1 & interval=30 & submit=1. Možete sačuvati jedan URL po TV-u (npr. dvorana A: parovi + poredak; dvorana B: KO stablo + iframe sponzora).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Unos rezultata igrača (submit=1)",
          "content": "Za pojedinačne turnire, `submit=1` omogućava dijalog dodirom za pretraživanje. Igrači dodiruju svoje ime, vide svoje uparivanje i prijavljuju rezultat. Prijava dolazi u /tournaments/<id>/rezultat sa značkom 'Kiosk' i čeka vaše odobrenje. Timski turniri ostaju samo za čitanje na kiosku.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Ugrađivanje vanjskih stranica",
          "content": "Možete rotirati proizvoljne web stranice između prikaza turnira (stranice sponzora, rasporedi, federacije). Oni su ugrađeni kao iframe-ovi — neke web lokacije to blokiraju preko X-Frame-Options/CSP-a, koji se vidljivo pojavljuje u toku rada."
        },
        {
          "title": "Osvježi",
          "content": "Kiosk ispituje podatke svaki `interval` sekundi u pozadini. Nova uparivanja i rezultati se pojavljuju automatski bez ručnog osvježavanja."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ, TRF & SWT izvoz",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ izvoz (Wertungsportal XML)",
          "content": "Izvezite turnir kao DWZ turnirsku datoteku (šema DSB_DWZ_TournamentReport 2.5) za prijavu na Wertungsportal Njemačkog šahovskog saveza (DSB). Datoteka sadrži sve podatke igrača i partije u zvaničnom formatu i dostupna je za sve vrste turnira.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF izvoz",
          "content": "Izvezi u TRF format (Tournament Report File) za obračun FIDE rejtinga. Standardni format za međunarodne turnire.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT izvoz (SwissChess, eksperimentalno)",
          "content": "Izvezite turnir kao SwissChess .SWT datoteku da ga nastavite u SwissChessu ili odatle predate: pojedinačni i timski turniri po švicarskom i kružnom sistemu; WAM se preuzima kao ZIP s jednom .SWT datotekom po grupi, a turnir s više faza nudi po jednu datoteku za svaku švicarsku ili kružnu fazu. Nokaut turniri se ne izvoze. Izvoz je eksperimentalan: do sada je provjeren samo ponovnim uvozom, još ne u samom SwissChessu. Prije preuzimanja dijalog prikazuje šta je skraćeno ili izostavljeno — otvorite datoteku u SwissChessu i provjerite liste, ukrštenu tabelu i rezultate prije nego što se na nju oslonite.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Sigurnosna kopija & alati",
      "icon": "🛠️",
      "items": [
        {
          "title": "Sigurnosna kopija turnira",
          "content": "Napravite potpunu sigurnosnu kopiju vašeg turnira kao fajl. Sadrži sve igrače, runde, parove i rezultate."
        },
        {
          "title": "Dupliciraj turnir",
          "content": "Kreirajte kopiju postojećeg turnira sa svim postavkama i igračima, ali bez rundi. Idealno za turnire koji se ponavljaju. Testna kopija može preuzeti i runde i rezultate, da nešto isprobate bez diranja originala."
        },
        {
          "title": "Pretvori format turnira",
          "content": "Pretvorite turnir u drugi format iste porodice — pojedinačni ili ekipni (npr. Švicarski → Round Robin). Prije 1. runde pretvara se cijeli turnir. Nakon odigranih rundi one se zadržavaju, a sljedeća runda se upari po novom sistemu; nokaut se dodaje kao nova faza nakon selekcije. Nemoguće pretvorbe (npr. iz nokaut turnira ili u WAM) odbijaju se uz objašnjenje i zaobilazno rješenje."
        },
        {
          "title": "Podjela turnira",
          "content": "Podijelite turnir na više turnira - na primjer, po kategorijama ili grupama. Korisno za turnire sa odvojenim klasama rejtinga.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM turniri",
      "icon": "🎯",
      "items": [
        {
          "title": "Raspoređivanje u grupe",
          "content": "U WAM modu prvo podijelite polje u grupe. Dijalog 'Dodijeli grupe' nudi serpentinastu, sekvencijalnu i slučajnu distribuciju. Veličina grupa se automatski balansira.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Tok",
          "content": "WAM se odvija u fazama: raspodjela u grupe → kružni turniri unutar grupa (cijeli raspored odjednom) → po želji nokaut faza → konačni plasman. Nokaut je zasebna faza sa svojim parovima, rezultatima i karticom tabele."
        },
        {
          "title": "Grupni poredak",
          "content": "Svaka grupa ima svoju tabelu na tabeli sa poenima i dodatnim kriterijima. Javna stranica turnira prikazuje sve grupne tabele jednu pored druge, a konačni rang ih spaja prema konfigurisanim pravilima."
        },
        {
          "title": "Nokaut faza u WAM-u",
          "content": "Kada se odigraju kola u grupama, pretvorite WAM u nokaut turnir na pregledu; neodigrana kola u grupama brišu se nakon vaše potvrde. Iz svake grupe prolazi isti broj igrača (najviše koliko najmanja grupa ima aktivnih igrača), prvo pobjednici grupa, raspoređeni unakrsno po grupama: s dvije grupe A1 igra protiv B2, a B1 protiv A2. S parnim brojem grupa dva igrača iz iste grupe nikad se ne sastaju u prvom nokaut kolu, s neparnim se to može dogoditi. Žrijeb se pravi kao za svaki nokaut (jednostruka ili dvostruka eliminacija); ostali igrači rangiraju se u konačnom poretku prema mjestu u grupi."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Nokaut turniri",
      "icon": "🥇",
      "items": [
        {
          "title": "Nosioci & izrada turnirskog stabla",
          "content": "Za nokaut turnir birate metodu raspoređivanja (po rejtingu, slučajnim odabirom ili ručno). Turnirsko stablo je generisano odatle — za polja koja nemaju moć dva, bojovi se postavljaju u 1. rundu. Nokaut tim (KNOCKOUT_TEAM) je takođe podržan.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Prolaz dalje",
          "content": "Nakon svake runde, pobjednici automatski napreduju u sljedeći krug. Za Knockout tim, timski rezultat (zbir na tabli ili meč poeni, ovisno o konfiguraciji) pokreće napredak."
        },
        {
          "title": "Meč za treće mjesto",
          "content": "Može se omogućiti doigravanje za treće mjesto između poraženih u polufinalu. Uparuje se paralelno sa finalom i ubraja se u konačni rang.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Saradnici & Dozvole",
      "icon": "🤝",
      "items": [
        {
          "title": "Pozivamo saradnike",
          "content": "Možete pozvati druge sudije kao saradnike na vašem turniru. Ekran za podešavanje prikazuje listu saradnika sa značkama uloga. Pretraživanje podržava paginaciju tako da se sve sudije mogu pronaći čak i u većim federacijama.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Dozvola PUNA",
          "content": "Sa FULL dozvolom, saradnik može učiniti sve što možete: promijeniti postavke turnira, konfigurisati dodatne kriterije, pozvati dodatne saradnike.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Dozvola OPERACIJE",
          "content": "OPERATIONS omogućava saradniku da vodi turnir uživo — da generiše runde, unese rezultate, doda igrače, upravlja registracijama, pokrene check-in — bez promene osnovnih postavki turnira. Idealno za pomoćne sudije na dan turnira.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Uvoz i ažuriranje iz SwissChess datoteke",
      "icon": "🔄",
      "items": [
        {
          "title": "Koja datoteka?",
          "content": "Datoteka turnira (.SWT) kako je SwissChess sprema u mapu turnira — ne datoteka .SWK, .TMP ili .BAK. Sigurnosna kopija kola (.R01, .R02, …) radi ako se preimenuje u .SWT. Pojedinačni turniri po švajcarskom i kružnom sistemu, timski turniri po švajcarskom i kružnom sistemu; nema nokaut datoteka; najviše 2 MiB. Datoteke SwissChessa 8 su poznate; datoteka drugačijeg rasporeda se odbija uz objašnjenje (šta je pronađeno, gdje — kolo, tabla, igrač —, koja se datoteka očekuje i šta učiniti), nikad se ne čita pogrešno.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Ažuriranje turnira iz njegove datoteke",
          "content": "Ako turnir vodite u SwissChessu, nakon svakog uparivanja ili unosa rezultata učitajte njegovu .SWT datoteku putem „Ažuriraj iz SWT“ (pregled turnira ili iznad uparivanja): turnir postaje odraz datoteke. Prije upisa dijalog prikazuje svaku promjenu — prepoznati, dodani, uklonjeni, povučeni igrači, promijenjena kola i rezultati. Igrači se povezuju jedan po jedan: FIDE ID, DSB ID osobe (PKZ), ZPS i broj člana, ime s datumom rođenja, jedinstveno ime — nikad nagađanjem. Prepoznati igrači zadržavaju vezu s profilom, potvrdu dolaska i registraciju; postavke turnira (naziv, dodatni kriteriji, vidljivost, događaj) ostaju. Prvo se sprema sigurnosna kopija „Prije SWT ažuriranja“ koja sve vraća.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Kada ažuriranje odbije ili pita",
          "content": "Odbijeno (ništa se ne mijenja, poruka navodi redove): dva igrača istog imena bez FIDE ID-a, PKZ-a ili datuma rođenja, isti ID dvaput, dva tima istog naziva, datoteka druge vrste (pojedinačna umjesto timske, drugi broj tabli), nokaut, WAM ili turnir s više faza. Pita se (potvrda jednom): prvo ažuriranje turnira koji nije kreiran iz datoteke, završen turnir, datoteka u kojoj je prepoznato malo igrača, datoteka starija od onoga što je ovdje uneseno te uklanjanje igrača s računom, registracijom ili potvrdom dolaska. Savjet: dajte igračima FIDE ID, PKZ ili datum rođenja u SwissChessu — tada ih svako učitavanje sigurno prepoznaje.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Kreirajte turnir iz TRF-a",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF uvoz",
          "content": "Dijalog za uvoz TRF-a vam omogućava da kreirate kompletan turnir iz FIDE TRF-a (Tournament Report File) — uključujući igrače, runde, parove i rezultate. Korisno za nastavak turnira započetog u drugom alatu ili uvoz arhive turnira za analizu. SwissChess .SWT datoteke mogu se uvesti i direktno putem 'Uvezi SWT' na stranici turnira: pojedinačni i timski turniri po švajcarskom i kružnom sistemu (datoteka WAM grupe uvozi se kao kružni turnir), bez nokaut datoteka; postavke dodatnih kriterija ne preuzimaju se iz datoteke, a bodovanje timova čita se iz datoteke ako ga ona prikazuje, inače se pretpostavljaju meč-bodovi 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Status zaključen iz rundi",
          "content": "Uvezeni turniri sada dobijaju pravi status umesto uvek 'POSTAVKE': svi odigrani krugovi → ZAVRŠENI, neki → U_PROGRESU, nijedan → PODEŠAVANJE. Ako završeni turnir nema datum završetka, on se popunjava od datuma početka — inače bi završeni događaji uvezeni TRF-om tiho nestali sa javnog slijetanja.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "njemački format datuma (DD.MM.GGGG)",
          "content": "Uvoznik sada takođe prepoznaje nemački tačkasti format 'DD.MM.GGGG' koji koristi Swiss-Chess u svojim TRF datotekama - ne samo ISO datume.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Javni profil sudije",
      "icon": "🪪",
      "items": [
        {
          "title": "Stranica profila /public/arbiters/…",
          "content": "Po želji postavite javni profil sudije: lista turnira koje možete filtrirati, paginirana, statistika, brendiranje i društvene veze. Vidljivost je podrazumevano postavljena na privatnu – namerno se uključite sa /account/profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Preuzimanje TRF pseudonima",
          "content": "TRF uvozi prikupljaju imena glavnog sudije kao ArbiterAlias unose — svaka varijanta velikih i malih slova. Zatražite pseudonime na svom profilu i svi odgovarajući turniri su agregirani pod vašim identitetom.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Privremene stranice za nepreuzeta imena",
          "content": "Nezatraženi pseudonimi i dalje dobijaju laganu javnu stub stranicu sa CTA-om 'Zatraži profil', tako da sistem ostaje za pregledavanje čak i pre nego što se profili aktivno podese."
        },
        {
          "title": "Postavke profila (/account/profile)",
          "content": "/account/profile je mjesto gdje upravljate vidljivošću, slovom, identitetom, brendiranjem (logotip, boja naglaska), društvenim vezama i listom vaših ArbiterAliases-a. Kratki nazivi su jedinstveni — sukobi se pojavljuju kao 409 'slugTaken'."
        },
        {
          "title": "Javni API-ji & feedovi",
          "content": "Svaki sudija izlaže javne API-je (turnire, statistike) plus iCal i RSS feedove, spremne za ugradnju na klupske stranice ili pretplatu na kalendare.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Zona opasnosti (resetovanje & brisanje)",
      "icon": "💣",
      "items": [
        {
          "title": "Ko šta može",
          "content": "Reset i Delete nalaze se na dnu stranice /edit i vidljivi su samo VLASNIKU — saradnici sa FULL ne mogu ih pokrenuti. Obje radnje zahtijevaju tačan unos kratkog naziva; server ponovo provjerava kratki naziv prije mutiranja.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Resetovanje: brisanje odigranog",
          "content": "Reset prvo piše automatsku sigurnosnu kopiju, a zatim transakcijski ispušta sve runde (kaskadno uparivanje, uparivanje ploča, isključenja, podnošenje rezultata), zabranjene parove, registracije, prijave i tokene magične veze. Igrači, timovi, članovi i svaka konfiguraciona tabela se čuvaju. Status se vraća na SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Izbriši: Obriši sve",
          "content": "Brisanje u potpunosti uklanja turnir. Prije nego što možete potvrditi morate preuzeti JSON sigurnosnu kopiju — TournamentBackup visi s turnira i inače bi se srušio s njom. Dijalog prikazuje konkretan sažetak učinka ('7 rundi, 224 igre, 64 igrača će biti izbrisano').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Upozorenje: automatska sigurnosna kopija isključena",
          "content": "Ako je automatsko pravljenje rezervnih kopija onemogućeno, dijalog Reset ga eksplicitno poziva – i dalje možete nastaviti, ali izbor je svjestan."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Turniri u više faza: izrada faza",
      "icon": "🔗",
      "items": [
        {
          "title": "Šta je faza?",
          "content": "Turnir se može sastojati od nekoliko uzastopnih faza — na primjer švicarske kvalifikacije nakon kojih slijedi nokaut finale. Ostaje jedan turnir sa jednom javnom adresom; kola, parovi i poredak pripadaju svojoj fazi. Klasični turniri nisu pogođeni: interno imaju tačno jednu fazu. Moguće je do osam faza.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Izrada faza u čarobnjaku",
          "content": "Korak tipa čarobnjaka nudi karticu 'Višestepena'. Zatim se pojavljuje program za pravljenje bina: jedna kartica po fazi sa imenom, sistemom, brojem rundi i sklopivim blokom konfiguracije, koji se može preurediti prevlačenjem i ispuštanjem. Svaka karta osim zadnje nosi prelaznu traku; posljednji je označen kao konačni rang.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Predlošci",
          "content": "Tri šablona ispunjavaju gradilište jednim klikom: 'Kvalifikator + finale' (Švicarac kao kvalifikacija, zatim nokaut), 'Grupe + nokaut' (grupe u krugu, lideri grupa napreduju u nokaut) i 'Turnir za plasman' (Švicarac, a zatim igra u svakoj kategoriji). Sve se može uređivati ​​nakon toga.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Asistent za prijedloge",
          "content": "Unesite očekivani broj igrača ili timova — opciono dostupne runde kao budžet — i pomoćnik predlaže odgovarajuće podjele, npr. 'x švicarske runde, zatim nokaut sa gornjim n'. 'Primijeni' pretvara prijedlog u faze; 'Odbaci' to odbacuje."
        },
        {
          "title": "Sistemi po fazi",
          "content": "Za svaku fazu: švicarski sistem, kružni sistem (po izboru podijeljen u 2 do 26 grupa, po izboru dvokružni), nokaut, žrijeb za plasman, te ekipne varijante: ekipni švicarski, ekipni kružni i ekipni nokaut. Pravila: ekipne i pojedinačne faze ne smiju direktno slijediti jedna drugu, žrijeb za plasman ne može biti prva faza i zasad je samo za pojedinačne turnire. WAM se ovdje ne nudi: WAM turnir dobija nokaut fazu tako što ga nakon kola u grupama pretvorite u nokaut turnir (vidi WAM turniri).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Pravilo prelaska po fazi",
          "content": "Svaka faza osim posljednje treba pravilo prelaza: koliko ih prolazi ('najboljih K', najmanje 2, ili 'najboljih K po grupi', najmanje 1 po grupi) i kako se raspoređuju u sljedećoj fazi — 'zadrži plasman', 'ukrsti grupe (zmija)', 'fiksna mapa nositelja' ili 'ručno pri zatvaranju'. Faza podijeljena u grupe mora koristiti 'najboljih K po grupi'. Nokaut faza prima bilo koji broj prolaznika: najbolji nositelji dobijaju slobodna kola do sljedećeg stepena broja dva. Samo žrijeb za plasman podešen na 'odbij i prijavi' traži stepen broja dva — osim kod pravila za neriješeno 'svi izjednačeni prolaze'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Faze se zaključavaju čim postoji 1. kolo",
          "content": "Faze se mogu kreirati, preuređivati i brisati dok je turnir u postavljanju i nijedna runda nije generisana; nakon toga se faze zaključavaju. Sistem uparivanja faze je nepromjenjiv u svakom slučaju, a posljednja preostala faza ne može se izbrisati. Graditelj kontinuirano potvrđuje i označava probleme na kartici koja ih uzrokuje.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Turniri u više faza: prelasci & konačni poredak",
      "icon": "🏁",
      "items": [
        {
          "title": "Prikaz koraka faza",
          "content": "Stranica za uparivanje prikazuje stepera sa svakom etapom, njenim statusom (na čekanju, aktivnom, završenom), brojem odigranih rundi i značkom za doigravanje gdje je primjenjivo. Runde se generišu samo u aktivnoj fazi; kontrole generisanja su skrivene na karticama drugih faza."
        },
        {
          "title": "Potvrđivanje kvalifikanata",
          "content": "Kada se faza odigra, pojavljuje se 'Zatvori fazu → pregled napredovanja'. Dijalog prikazuje tabelu sa linijom preseka, kvalifikatorima i eliminisanim učesnicima, dodatnim kriterijem koji je odlučio, plus sljedeću fazu ili prvu rundu. Tek nakon 'Potvrdi napredovanje' može se generirati sljedeći krug. Ako se u međuvremenu stanje na tabeli promijeni, pregled se ponovo učitava i mora se ponovo potvrditi.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Izjednačenja na granici prolaza",
          "content": "Tri konfigurabilna pravila: 'odlučuje dodatni kriterij' (podrazumijevano — ako je i svaki dodatni kriterij jednak, sami birate kvalifikante), 'doigravanje' (umeće se faza doigravanja) i 'svi izjednačeni učesnici napreduju' (turnirsko stablo dopunjava se slobodnim kolima do sljedećeg stepena dvojke). Povučeni učesnici nikada ne napreduju; sljedeći aktivni učesnici se pomiču prema gore i to piše u dijalogu.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Faze doigravanja",
          "content": "Doigravanje između tačno dva učesnika se generiše kao nokaut faza i stoga spada pod konfigurisani lanac doigravanja nokauta ako završi neriješeno; tri ili više učesnika igraju jednu rundu. Kvalifikacije koje su već riješene se odmah upisuju u sljedeću fazu, a pobjednici doigravanja se dodaju kasnije. Ako je nekoliko grupa istovremeno vezano na vlastitoj granici, moguć je samo ručni odabir; timsko doigravanje radi sa tačno dva tima.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Ručni odabir, ponovno otvaranje, revizijski trag",
          "content": "Kvalifikatore možete postaviti i ručno u dijalogu; izbor koji odstupa od izračunatog redosleda se još jednom potvrđuje i beleži pod vašim imenom. 'Reopen stage' poništava zatvaranje — potvrđene kvalifikacije se odbacuju i sljedeća faza gubi svoj popis. To funkcionira samo dok sljedeća faza (ili umetnuti play-off) još nema runde. Obje radnje se pojavljuju u dnevniku aktivnosti kao 'faza zatvorena' / 'faza ponovo otvorena'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Kolo za plasman",
          "content": "Stablo za plasman igra za svako mjesto umjesto samo pobjednika: poraženi nastavljaju da igraju za niža mjesta, kola su označena kao 'kolo za plasman n', a pojedinačni mečevi se čitaju kao 'meč za 5. mjesto'. Potreban je broj učesnika koji je stepen dvojke — u alatu za izradu birate između 'dopuni slobodnim kolima' i 'odbij i prijavi'. Slobodna kola dobijaju prvi nosioci."
        },
        {
          "title": "Prikazi faza, konačni poredak & izvozi",
          "content": "Javna stranica turnira, parovi i ukrštena tabela dobijaju traku s karticama faza; nokaut faza prikazuje konzolu umjesto poprečnog stola. Nakon što se završi posljednja faza, kartica 'Konačno rangiranje' spaja svaku fazu: ko god je dobio dalje rangove ispred svih eliminiranih ranije. Izvoz u Excelu upisuje jedan list po fazi plus ukupni list (sa banerom za djelomični plasman dok turnir još traje). TRF16 može da nosi samo jednu fazu po fajlu, tako da pregled turnira prikazuje jedno TRF dugme po fazi koja se može izvesti (samo švajcarske i round-robin faze — bez nokaut faza, stabala za plasman ili doigravanja). DWZ izvoz, naprotiv, pokriva cijeli turnir u svim fazama.",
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
      "title": "Nokaut varijante: dvostruka eliminacija & doigravanje",
      "icon": "🌳",
      "items": [
        {
          "title": "Jednostruka i dvostruka eliminacija",
          "content": "U postavkama nokauta birate format turnirskog stabla: jednostruka ili dvostruka eliminacija. U dvostrukoj eliminaciji gubitnik iz pobjedničke grupe pada u grupu gubitnika i ispada tek nakon drugog poraza; gubitnici pobjedničke runde sastaju se s pobjednicima odgovarajućeg kruga poraženih tako da nema odmah revanša. Dvostruka eliminacija još nije dostupna za timske nokaute — postavka se može sačuvati, ali se generiranje prve runde tada odbija.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Način velikog finala",
          "content": "Samo dvostruka eliminacija: sa 'Pojedinačno finale (bez resetiranja)' pobjednik velikog finala osvaja turnir čak i kada dolazi iz stabla poraženih. Sa 'resetiranjem stabla (pošteno dvostruko finale)' zakazuje se jedna dodatna partija ako igrač iz stabla poraženih pobijedi u prvom velikom finalu — tada obojica imaju tačno jedan poraz. Neriješeno veliko finale uvijek se mora odlučiti ručno.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Pravilo doigravanja za neriješene mečeve",
          "content": "Četiri načina rada: 'ručno' (sudija bira pobjednika), 'samo armagedon', 'doigravanje u blicu → armagedon' i 'FIDE lanac: ubrzani → blic → armagedon'. Ubrzane i blic faze imaju po dvije partije, armagedon jednu. Armagedon je asimetričan: bijeli moraju pobijediti, remi se računa kao pobjeda crnih — zbog čega se lanac uvijek završava tamo. Tempo igre za ubrzani, blic i armagedon (bijeli/crni) podešava se uz to.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Kako teče kolo doigravanja",
          "content": "Kada generišete sljedeću rundu, sistem kreira zasebno kolo doigravanja samo za neriješene mečeve — sadrži samo te parove i označeno je svojom fazom (doigravanje u ubrzanom, doigravanje u blicu, armagedon). Odigrajte to kolo, a zatim ponovo generišite sljedeće kolo. Kod timova se u ubrzanom i blic doigravanju ponovo igraju sve table, a armagedon samo na tabli 1, pri čemu remi ide u korist gostujućeg tima."
        },
        {
          "title": "Ručno rješavanje neriješenih mečeva",
          "content": "U 'ručnom' načinu rada — ili kada se lanac iscrpi — sistem javlja da je barem jedan meč završio neriješeno. Dijalog 'Riješi neriješene nokaut mečeve' vam omogućava da odaberete pobjednika po meču i odatle generišete sljedeću rundu. Odluka se revidira i može se prepisati ponovnim odabirom."
        },
        {
          "title": "Šta se zaključava nakon 1. kola",
          "content": "Čim se 1. runda uparuje, format turnirskog stabla, broj partija po meču i način određivanja nosilaca su zaključani (HTTP 409); pravilo doigravanja i njegov tempo igre ostaju promjenjivi. Ručni uređivač nosilaca (povuci i ispusti) dostupan je samo za pojedinačne nokaute sa metodom 'ručne' i prije prve runde. Unutar turnira u više faza nokaut faza raspoređuje kvalifikante na osnovu prelaska, tako da se način određivanja nosilaca turnira ne primjenjuje tamo.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Prikazi i oznake kola",
          "content": "Na stranici za uparivanje možete se prebacivati između turnirskog stabla i liste po kolima; u dvostrukoj eliminaciji stablo pobjednika, stablo poraženih i veliko finale se prikazuju odvojeno. Javno turnirsko stablo nalazi se na /public/tournaments/<slug>/bracket. Izvedene su oznake kola: finale, polufinale, četvrtfinale, inače 'kolo 16/32/...', plus 'gubitnici K n', 'veliko finale', 'veliko finale (reset)' i 'meč za 3. mjesto'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lista, pregled & datoteka izvještaja",
      "icon": "🧾",
      "items": [
        {
          "title": "Odakle dolazi DWZ lista",
          "content": "DWZ lista se ne učitava, već se automatski sinhronizuje preko REST interfejsa portala za obračun njemačke federacije. Na /rating-lists se pojavljuje DWZ lista sa svojim periodom važenja, brojem igrača i datumom uvoza; dugmad za upload i ponovnu sinhronizaciju primenjuju se samo na FIDE liste.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Dnevna sinhronizacija",
          "content": "DWZ sinhronizacija radi svakodnevno u 03:00 i na početku servera ako je postojeća lista starija od sedam dana. Ako se podaci portala za obračun nisu promijenili od posljednjeg uvoza, uvoz se preskače — lista koja izgleda 'neažurirana' je obično tačna, a ne pokvarena. Prisilni ponovni uvoz dostupan je samo preko okidača posla administratora. Svako pokretanje proizvodi unos posla; DWZ i FIDE uvozi se međusobno zaključavaju tako da server nikada ne prenosi dva velika uvoza odjednom.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "DWZ pregled unutar turnira",
          "content": "Kolona 'DWZ preview' procjenjuje novi DWZ nakon svakog kola prema njemačkim pravilima o rejtingu (koeficijent razvoja sa ubrzanjem mladih ispod 20 i kočenjem ispod DWZ 1300 na negativnom rezultatu). Partije bez borbe i slobodna kola se zanemaruju. Igrači bez rejtinga dobijaju prvi DWZ tek nakon najmanje pet partija protiv protivnika s rejtingom. Osnova je zamrznuti rejting na početku turnira. Pregled je izričito nezvaničan — mjerodavan je obračun saveza.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ indeks je važan",
          "content": "DWZ se prikazuje kao 'ocena - indeks' (npr. 1900 - 65). Indeks ograničava koliko se rejting može pomaknuti i automatski dolazi sa DWZ liste. Za igrača koji je ušao rukom bez indeksa, pregled koristi ograničenje za etablirane igrače, a ne vrlo ograničeno početničko ograničenje. DWZ od 0 znači 'bez nacionalnog rejtinga' — članovi federacije bez DWZ-a se tako pojavljuju na listi."
        },
        {
          "title": "Izrada datoteke DWZ izvještaja",
          "content": "'Export DWZ' u pregledu turnira proizvodi XML datoteku za portal za obračun (šema DSB_DWZ_TournamentReport 2.5), za svaki tip turnira. Uključene su samo završene runde; kola doigravanja u nokautu (ubrzani, blic, armagedon) su isključena, dok su faze doigravanja uključene. Timski događaji se prikazuju tablu po tablu kao pojedinačne partije. Identifikator turnira ostaje stabilan tokom ponovljenih izvoza tako da se ispravke mogu uskladiti.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Šta izvoz zahteva",
          "content": "Ako nedostaju obavezni podaci, izvoz se prekida sa konkretnom listom nedostataka umjesto stvaranja neupotrebljive datoteke: mjesto, tempo igre, datum početka, važeći broj kola, najmanje dva učesnika, najmanje jedna partija koja ulazi u obračun, plus godina rođenja i jedinstveni početni rang za svakog igrača. U poruci su navedena imena dotičnih igrača — popunite podatke i ponovo izvezite.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Javna pretraga igrača saveza",
          "content": "Pretraživanje DWZ liste također radi bez prijavljivanja (samoregistracija, pretraga igrača): najmanje dva karaktera, ograničeno na 30 zahtjeva po IP-u u minuti. Igrač saveza ima jedan rekord po klubu — aktivni je mjerodavan i određuje klub koji se prikazuje."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Čarobnjak & Stručni način rada",
      "icon": "🧭",
      "items": [
        {
          "title": "Vođeni čarobnjak",
          "content": "Novi turniri se kreiraju na /tournaments/new u pet koraka: tip, osnove, format & rundi, bodovanje & rejtinga, pregled & kreiranje. Odabirom kartice 'Multi-stage' na koraku tipa dodaje se korak faza-cijevovoda. Korak pregleda pokazuje tačno šta će biti sačuvano.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Prijedlog broja kola",
          "content": "Unesite očekivani broj igrača i čarobnjak će predložiti broj rundi (npr. 5 rundi do 8 igrača, 7 do 32, 9 do 64). Brojka je savjetodavna i nije pohranjena. Za run-robin i nokaut turnire, broj rundi se ionako izvodi iz liste igrača."
        },
        {
          "title": "Stručni način rada",
          "content": "'Prebaci na stručni način' otvara /tournaments/new/expert sa istim obrascem kao i postavke turnira — svaka kartica na jednom ekranu, bez korak-po-korak vođenja. Sprema se na istom putu, tako da je rezultat identičan.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Prijenos partija uživo",
      "icon": "🎥",
      "items": [
        {
          "title": "Tri vrste izvora",
          "content": "Kartica 'Emitovanje' je mjesto gdje postavljate izvor uživo: 'PGN URL' (kontinuirano ažurirana PGN datoteka koju objavljuju DGT LiveChess, LiveChess Cloud ili Lichess prijenosi), 'PGN upload' (datoteka do 2 MB; ponovno postavljanje zamjenjuje prethodne igre) ili 'DGT Liveahe usmjerava vezu na server na LiveChe mreže, sa dugmetom 'testno povezivanje'). Interval anketiranja je podesiv.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relej za cloud instalacije",
          "content": "Ako OpenPairing radi u oblaku, ne može doći do mreže mjesta održavanja. U tom slučaju pokrenite uključenu relejnu skriptu (scripts/broadcast-relay.ts) na turnirskom laptopu sa LiveChess adresom, URL-om za unos i tokenom prikazanim kada je izvor kreiran; gura igre prema van.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Povezivanje partija s parovima",
          "content": "Igre se uparuju sa parovima ovim redoslijedom: ručno mapiranje, zatim broj table iz PGN-a (sa podesivim pomakom broja table) i konačno podudaranje imena. Ako ostane dvosmislena, igra je označena kao neusporediva i nikada nije pogodjena - sami je dodijelite u dijalogu.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Rezultati iz prijenosa",
          "content": "Opciono emitovanje može predložiti rezultate. Prijedlozi se nalaze u istom redu kao i prijave igrača i nikada se ne primjenjuju automatski – odobrenje ostaje kod vas.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Javna stranica partija",
          "content": "Gledaoci gledaju table na /public/tournaments/<slug>/games: dijagram, satovi, rezultat i preglednik igre za koračanje kroz poteze; igre uživo prvo sortiraju i stranica se sama osvježava. PGN runde ili cijelog turnira se može preuzeti. Chess960 igre su raščlanjene ispravno.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Slike, fotografije & Tekst turnira",
      "icon": "🖼️",
      "items": [
        {
          "title": "Baner & foto galerija",
          "content": "Kartica 'Mediji' je mjesto gdje postavljate baner za vrh stranice javnog turnira i do 20 galerijskih fotografija (5 MB svaka, JPEG/PNG/WebP; veličina im se mijenja na strani servera i pohranjuje se kao WebP). Promijenite ih povlačenjem; titlovi nisu obavezni.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Odobravanje fotografija igrača",
          "content": "Igrači mogu dati svoje fotografije putem portala. Pojavljuju se tek nakon vašeg odobrenja pod 'čeka se odobrenje'; samo odobrene slike galerije su uvijek javne. Naslovi su lišeni HTML serverske strane.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Opis turnira",
          "content": "Kartica 'Opis' sadrži uređivač bogatog teksta (naslovi, liste, citati, veze, tabele) za tekst turnira slobodnog oblika prikazan na javnoj stranici. Tekst se može održavati na njemačkom i engleskom jeziku."
        },
        {
          "title": "Uvoz postojeće objave",
          "content": "Umjesto ponovnog kucanja, otpremite postojeću najavu kao.docx,.odt,.pdf ili.rtf (maks. 10 MB). Tekst se konvertuje i može se uređivati ​​u editoru; slike se ne prenose. Provjerite prije čuvanja — uvoz zamjenjuje trenutni tekst.",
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
      "title": "Dnevnik aktivnosti & Sporovi rezultata",
      "icon": "📜",
      "items": [
        {
          "title": "Istorija turnira",
          "content": "Kartica 'Activity' bilježi svaku promjenu na turniru — od stvaranja parova preko korekcija rezultata do zatvaranja faze. Filtrirajte prema ozbiljnosti (informacije, obavijesti, kritični), akteru (sudija, sistem, igrač na portalu), entitetu i vremenskom rasponu; svaki unos se proširuje u poređenje prije/poslije. Vlasnik može izvesti dnevnik kao CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Javna istorija",
          "content": "Podskup događaja se također pojavljuje na /public/tournaments/<slug>/activity. Lična polja (e-mail, telefon, datum rođenja, adresa, članstvo i FIDE brojevi) su uklonjena, a interni događaji ostaju potpuno privatni.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Sporovi o rezultatima",
          "content": "Kada igrač ospori potvrđeni rezultat, stvara se spor. /tournaments/<id>/disputes navodi svaki slučaj sa rundom, igračima, traženim rezultatom, razlogom i statusom (na čekanju, riješeno, odbijeno). Stranica trenutno nije povezana sa trake kartica i otvara se preko njene adrese. Rješavanje spora može dovesti do ispravljenog rezultata - to se upisuje natrag u uparivanje, rezultat odbora i rezultat runde, i revidira se.",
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
      "title": "Sigurnosne kopije, vraćanje & uvoz",
      "icon": "💾",
      "items": [
        {
          "title": "Automatske tačke vraćanja",
          "content": "Prije rizičnih operacija sistem sam preuzima rezervnu kopiju. Okidač je naveden pored: generisanje uparivanja, regenerisano uparivanje, uparivanje uređeno, rezultat je poništen, brisanje runde, masovni uvoz igrača, konverzija tipa, pre vraćanja — plus 'ručno' za bodove koje sami kreirate.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Vraćanje i preuzimanje",
          "content": "U kartici 'Backups' svaka točka se može preuzeti, izbrisati ili vratiti. Vraćanje zamjenjuje sve trenutne podatke turnira sa podacima rezervne kopije — dijalog navodi da se ovo ne može poništiti, a tačka 'prije vraćanja' se automatski prva uzima."
        },
        {
          "title": "Kreiranje turnira iz datoteke sigurnosne kopije",
          "content": "Lista turnira nudi 'Uvezi sigurnosnu kopiju': JSON datoteka sigurnosne kopije postaje novi turnir — korisna za preuzimanje turnira iz druge instalacije ili ponovno čitljivost arhiviranog događaja.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Uvoz sa TRF URL-a",
          "content": "'Uvoz sa URL-a' dohvaća FIDE TRF fajl direktno sa javne adrese (npr. Lichess Swiss TRF izvoz ili link koji proizvodi SwissChess, JaVaFo ili bbpPairings) i kreira novi turnir sa igračima, rundama i rezultatima. Prihvataju se samo TRF fajlovi; interne adrese su blokirane, a veličina i trajanje su ograničeni.",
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
          "title": "Omogućavanje i odabir načina rada",
          "content": "Prekidač 'Chess960 (Fischer Random)' čini da svaka partija počinje iz neriješene pozicije; uparivanje, boje i rejting su nepromijenjeni. Način pozicije odlučuje koliko često se izvlači nova pozicija: jedna pozicija za cijeli turnir, jedna po rundi (uobičajeni izbor) ili jedna po partiji/tabli.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Brojevi pozicija",
          "content": "Pozicije su identifikovane njihovim Scharnagl brojem od 0 do 959; broj 518 je klasična početna pozicija. Za mod 'jedna pozicija za cijeli turnir' možete zakačiti fiksni broj; ostavljajući polje praznim izvlači nasumično kada se generira 1. krug."
        },
        {
          "title": "Promjena i ponovni žrijeb",
          "content": "'Promjena pozicije' vam omogućava da postavite drugi broj za rundu ili jednu partiju, unesete važeći Chess960 FEN, precrtate ili precrtate svaku partiju runde; FEN se može kopirati za table i ekrane. Sam prekidač Chess960 se zaključava kada se 1. runda upari — pozicije po rundi ostaju promjenjive.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Više alata za dan turnira",
      "icon": "🧰",
      "items": [
        {
          "title": "Čitanje turnira drugih sudija",
          "content": "Kao sudija možete čitati svaki turnir na platformi - pregled, igrače, timove, parove, stanje na tabeli, izvještaje i postavke kao površinu samo za pregled, plus TRF, DWZ i eksport podataka u Excelu. Područja s ličnim ili osjetljivim podacima ostaju skrivena: dnevnik aktivnosti, lista saradnika, sigurnosne kopije, registracije, prijave, mediji i sporovi. Ne možete ništa promijeniti — za to je potrebno vlasništvo ili saradnja.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Kontrolna tabla za potvrdu dolaska & QR",
          "content": "Kada je prijava omogućena, kontrolna tabla broji prijavljeni, na čekanju i ukupan broj igrača i prikazuje metodu po unosu. 'Skeniraj QR kod' provjerava igrače preko kamere (kodovi su potpisani i provjereni na strani servera). 'Označi odsutne kao neaktivne' označava svakog igrača koji se nije prijavio kao neaktivan odjednom, tako da nisu upareni.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Kontrolna lista prije uparivanja",
          "content": "Na stranici za uparivanje, 'Kontrolna lista' otvara pregled po igraču sa rezultatom, istorijom boja u svim rundama, prethodnim protivnicima uključujući njihove rezultate i statusom plutanja (pokrenuto gore ili dolje). Ovo je klasična provjera prije objavljivanja uparivanja.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatsko popunjavanje rasporeda",
          "content": "Na kartici 'Raspored', 'Automatsko popunjavanje' izvodi datum svakog kola iz datuma početka, vremena početka i intervala (dnevno, svaka 2 dana, sedmično ili besplatni broj sati). Pojedinačni datumi se mogu naknadno prepisati; \"Obriši\" sve resetuje."
        },
        {
          "title": "Premještanje igrača na srodni turnir",
          "content": "Ako se neko registrovao u pogrešnom dijelu, 'Move' ga prebacuje na drugi turnir istog događaja. To radi samo dok nijedan turnir nije započeo rundu; početni rang, dodjela tabli i zamrznuti startni rejting se ponovo izračunavaju u odredištu, a potez se revidira.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Provjere prije 1. kola & UX pomagači",
      "icon": "⚠️",
      "items": [
        {
          "title": "Upozorenje o sortiranju prije 1. kola",
          "content": "Pre nego što se 1. krug upari, sistem proverava da li su učesnici poređani po rejtingu (i, za timove, redosled na tabli je ispravan). Ako nije, upozorenje navodi igrače ili table na koje se to odnosi — a takođe se oglašava obavještenje (toast), tako da se znak ne gubi ako se dijalog propusti. Svejedno možete upariti ili prvo popraviti sortiranje.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Ugrađena pomoć u postavkama",
          "content": "Ekrani za konfiguraciju dodatnih kriterija, kategorije i nagrade sadrže kratka objašnjenja svakog termina. Rijetko korištene opcije više ne zahtijevaju vraćanje na priručnik.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Dodatni kriteriji s dvije decimale",
          "content": "Vrijednosti izjednačenja na tabeli prikazuju se dosljedno sa dvije decimale (npr. 12,50 umjesto 12,5). Ovo izbjegava zabunu s poenima i odgovara izlazu izvještaja u DSB stilu."
        },
        {
          "title": "Registracija samo po pozivu",
          "content": "U podešavanju turnira možete označiti događaj kao samo po pozivu. Sistem generiše tajni registracioni token; stranica za registraciju je dostupna samo putem URL-a tokena. Turnir ostaje javno vidljiv, ali je učešće kontrolirano.",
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
      "title": "Pregled admin panela",
      "icon": "🛡️",
      "items": [
        {
          "title": "Pristup preko /admin",
          "content": "Korisnici sa ulogom ADMIN ili SUPER_ADMIN dobijaju namenski odeljak pod /admin sa tri kartice: Poslovi, Sistem i Korisnici. Uloge ARBITER, IGRAČ i GLEDAČ ne mogu ući i preusmjeravaju se na /turnire (ili /me za IGRAČ).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Uloge & dozvole",
          "content": "Pet uloga, od najnižeg do najvišeg pristupa: VIEWER (rezervirano za buduću ulogu samo za čitanje koju će sudija dodijeliti; ne može se dodijeliti u ovom izdanju). IGRAČ (vlastiti podaci igrača + pristup za čitanje; može držati više povezanih redova igrača u ime djece ili polaznika). ARBITER (vlastiti turniri + prihvaćene saradnje). ADMIN (svi turniri/događaji/rejting liste, upravljanje korisnicima za uloge koje nisu na nivou administratora). SUPER_ADMIN (sve gore, plus promocija drugih u admin nivo, pristup /api/admin/system, i destruktivni poslovi poput backup-purge). Samo postojeći SUPER_ADMIN može dodijeliti ADMIN ili SUPER_ADMIN.",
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
      "title": "Impersonacija",
      "icon": "🎭",
      "items": [
        {
          "title": "Prijavite se kao drugi korisnik",
          "content": "Na kartici Korisnici, ADMIN se može lažno predstavljati kao drugi korisnik – korisno za podršku i reprodukciju prijavljenih problema. Originalni administrator ostaje povezan u pozadini.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Baner & Sigurnost",
          "content": "Dok je lažno predstavljanje aktivno, svaka stranica prikazuje baner s imenom lažnog korisnika i originalnim imenom administratora. Baner se nalazi u normalnom toku dokumenta (nije lepljiv), tako da se ne preklapa sa navigacionom trakom."
        },
        {
          "title": "Završetak impersonacije",
          "content": "POST /api/auth/end-impersonation završava sesiju i vraća originalni nalog. Anonimni pozivaoci dobijaju 401, autentifikovani pozivaoci bez aktivnog lažnog predstavljanja dobijaju 400 — čiste statusne kodove za praćenje.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Upravljanje korisnicima",
      "icon": "👤",
      "items": [
        {
          "title": "Lista & kreiranje korisnika",
          "content": "Kartica Korisnici navodi svaki nalog sa e-poštom, ulogom i datumom kreiranja. 'Create new' daje korisniku privremenu lozinku — ta lozinka se prikazuje jednom."
        },
        {
          "title": "Promijeni ulogu",
          "content": "Klik mijenja ulogu korisnika. Administrator bootstrap sistema je zaštićen od slučajnog degradiranja — ne može se degradirati na ARBITER ili PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Poništi lozinku",
          "content": "'Reset password' generiše novu privremenu lozinku za korisnika. Od korisnika se traži da ga promijeni prilikom sljedeće prijave."
        },
        {
          "title": "Izbriši korisnika",
          "content": "Brisanje korisnika kaskadno prolazi kroz njihove turnire prema šemi; to treba uraditi namerno."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Poslovi & Ručni okidači",
      "icon": "⚙️",
      "items": [
        {
          "title": "Pokretanje poslova",
          "content": "Sa kartice Poslovi možete ručno pokrenuti tri pozadinska zadatka: DWZ sinhronizaciju (ponovno uvezite rang listu), sigurnosnu kopiju DB (PostgreSQL dump) i čišćenje rezervne kopije (brisanje starih rezervnih kopija prema politici zadržavanja). Svaki početak bilježi JobRun red.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Izlaz uživo (SSE)",
          "content": "Dok posao pokreće svoje izlazne tokove u pretraživač preko Server-Sent Events. Vidite napredak, greške i konačni status bez ponovnog učitavanja."
        },
        {
          "title": "Istorija poslova",
          "content": "JobRuns se nastavlja sa vremenskim oznakama početka/završetka, trajanjem, statusom izlaza i izlaznim isječkom. Koristite historiju da provjerite, na primjer, da li je sinoćnji backup cron zaista uspio."
        },
        {
          "title": "Prisilna ponovna DWZ sinhronizacija",
          "content": "Ručni DWZ okidač zanemaruje heuristiku keširanja i u potpunosti ponovo uvozi DSB listu. Korisno kada zastarjeli podaci traju nakon promjene liste.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Status sistema",
      "icon": "📈",
      "items": [
        {
          "title": "Baza podataka & migracije",
          "content": "Kartica Sistem ispituje DB vezu i prikazuje najnoviju primijenjenu Prisma migraciju. Korisno za potvrdu da su svi pokrenuti podovi/kontejneri na istoj šemi."
        },
        {
          "title": "Cron Status",
          "content": "Za svaki ugrađeni cron (DWZ sinhronizacija, sigurnosna kopija, čišćenje rezervne kopije, dnevni sažetak) prikazuje se vremenska oznaka posljednjeg uspješnog pokretanja. Unos koji nedostaje znači da posao nije pokrenut ili je onemogućen."
        },
        {
          "title": "Varijable okruženja",
          "content": "Kritične env varijable (DATABASE_URL, NEXTAUTH_URL, SMTP_*, ADMIN_NOTIFICATION_EMAIL, itd.) su navedene sa svojim statusom prisutnosti — vrijednosti se NE prikazuju, samo 'set' / 'nedostaju'. Omogućuje vam da uočite nedostatke u konfiguraciji bez odavanja tajni.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informacije o izvršavanju",
          "content": "Prikazani su verzija čvora, vrijeme servera i ograničenje hrpe čvora (1536 MB) kontejnera. Ograničenje je namjerno: pojavljuje se situacije nedostatka memorije prije nego što kernel OOM-killer prekine proces."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Obavještenja o neuspjehu",
      "icon": "📧",
      "items": [
        {
          "title": "Primalac",
          "content": "Ko god je konfiguriran u ADMIN_NOTIFICATION_EMAIL prima e-poruke o kritičnim incidentima. Ako nije postavljeno, upozorenja se tiho ispuštaju — postavite."
        },
        {
          "title": "Šta pokreće upozorenje",
          "content": "Upozorenja se aktiviraju na: HTTP 5xx odgovore, nadgledane 4xx kodove (403/409/413), neuspjeli uvoz (liste rejtinga, TRF), neuspjele sigurnosne kopije, neuhvaćene izuzetke i OOM prekide.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplikacija",
          "content": "Identične greške se spajaju preko kliznog prozora (otisak prsta + kategorija) tako da 5xx oluja ne generiše stotine e-poruka. Dužina prozora se može konfigurirati putem ADMIN_NOTIFICATION_DEDUP_MINUTES."
        },
        {
          "title": "OOM nadzornik (sidecar)",
          "content": "Zaseban Docker kontejner prati zapisnike kontejnera aplikacije za obrasce OOM/prekidanja i šalje e-poštu administratoru čak i ako proces aplikacije više nije funkcionalan. Ostajete informisani o teškim padovima.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Dnevni sažetak",
          "content": "Opciono, cron šalje dnevni sažetak svakog upozorenja u posljednja 24 h — uključujući i one koje su potisnute deduplikacijom. Korisno za uočavanje stvari koje su proletjele ispod radara.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Direktoriji, rangiranje & Dnevnik revizije",
      "icon": "🗂️",
      "items": [
        {
          "title": "Ostale administratorske kartice",
          "content": "Pored poslova, sistema i korisnika tu su i kartica 'Klubovi' i — samo za SUPER_ADMIN — 'Dnevnik revizije'. Dnevnik revizije navodi korisničke događaje (kreirani, ažurirani, promijenjena uloga, izbrisani, lažni, resetiranje lozinke) i promjene sistemskih postavki s vremenskom oznakom, akterom i računom na koje se odnosi, 50 unosa po stranici.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Obnova klupskog imenika i rang liste",
          "content": "Javni imenik klubova i rang-liste igrača izvedeni su iz rejting lista i obnavljaju se nakon svakog uspješnog uvoza DWZ-a ili FIDE-a (vrste poslova 'obnova imenika klubova' i 'ponovna izgradnja rang-liste'). Neuspješna rekonstrukcija ostavlja sam uvoz važećim; rekonstrukcija se takođe može pokrenuti ručno, a sve što nedostaje biće uhvaćeno pri pokretanju servera.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Koordinate kluba",
          "content": "Kartica 'Klubovi' je mjesto gdje se održavaju koordinate za mapu kluba; skupni direktorij mjesta automatski popunjava nedostajuće lokacije. Klubovi koji se više ne pojavljuju ni na jednoj listi se nuliraju, a ne brišu, tako da se koordinate koje su jednom unele se čuvaju.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Uvoz liste rejtinga (idempotentan)",
      "icon": "🔁",
      "items": [
        {
          "title": "Nastavak nakon djelimičnog neuspjeha",
          "content": "Ako uvoz liste rejtinga zamre na pola puta (npr. kvar mreže), sljedeće pokretanje se nastavlja od mjesta gdje je stalo, a ne počinje ispočetka. Implementirano putem parcijalnih jedinstvenih indeksa (pkz za DWZ, fideId za FIDE) i skipDuplicates."
        },
        {
          "title": "Atomska zamjena",
          "content": "Ponovno otpremanje liste ne briše prvo staru tabelu – pretraga ostaje dostupna tokom uvoza. Tek na kraju sistem atomski prelazi na novu listu, tako da nema praznog prozora za pretragu.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Djelomični podaci skriveni",
          "content": "Uvoz koji još nije završen nije izložen u javnoj pretrazi. Igrači nikada ne vide 'napola učitanu' listu usred uvoza."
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
          "title": "Šta nudi MCP server",
          "content": "OpenPairing pokreće Model Context Protocol server na /api/mcp (Streamable HTTP), tako da AI asistenti kao što je Claude mogu direktno pregledati šahovske podatke. Za javne alate nije potreban račun: objavljeni turniri s tabelama poretka, parovima, ukrštenim tabelama, KO stablima, rasporedima i PGN zapisima partija, pretraga DWZ/FIDE igrača i historija rejtinga, klubovi, rang-liste i stara DWZ arhiva.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Konfiguracijska datoteka za HTTP klijente",
          "content": "Klijentima koji prihvataju udaljene MCP servere u mcpServers JSON konfiguraciji (na primjer Cursor) potreban je samo ovaj unos, bez računa. U Claude Desktop ili na claude.ai umjesto toga dodajte gornju adresu kao prilagođeni konektor (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (komandna linija)",
          "content": "Pokrenite ovu komandu u svom projektu da registrujete server u Claude Code; dodajte --scope user da bude dostupan u svim projektima. Unutar Claude Code, /mcp pokazuje da li veza radi.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klijenti samo sa stdio",
          "content": "Klijenti koji mogu pokretati samo lokalne programe (stdio), kao što je claude_desktop_config.json u Claude Desktop, povezuju se preko mosta mcp-remote. Za njega je potreban Node.js; npx ga preuzima pri prvom pokretanju.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Sudije i administratori: lični API token",
          "content": "S ličnim API tokenom, poslanim kao Authorization zaglavlje, sudije i administratori dobijaju kompletan katalog: postavljanje turnira, igrači, kola, rezultati, izvozi i administracija. Token može ono što vaša uloga dozvoljava, bilo samo čitanje ili čitanje i pisanje; nepovratne radnje kao što su brisanje ili resetovanje dodatno zahtijevaju zasebnu oznaku 'Allow destructive actions' (dozvoli destruktivne radnje). Dodajte ?profile=lean (90 alata), core (154, zadano) ili full (187) na URL da odaberete skup alata.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Kreirajte API token", "url": API_TOKENS_URL }
        },
        {
          "title": "Token u Claude Code i stdio klijentima",
          "content": "U Claude Code proslijedite token pomoću --header, kao što je prikazano. Za mcp-remote dodajte \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" u args i postavite OPENPAIRING_AUTH na \"Bearer opk_…\" pod env, čime token ostaje izvan lista procesa.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Izgled projekta & konvencije",
      "icon": "📁",
      "items": [
        {
          "title": "Direktoriji",
          "content": "src/app/ (Next.js App Router), src/lib/ (poslovna logika), src/components/ (UI), prisma/ (šema, migracije, seed), e2e/ (Playwright testovi + fixtures), bin/ (eksterno uparivanje binarnih datoteka). Alias ​​putanje '@/' ukazuje na 'src/'."
        },
        {
          "title": "Pročitajte CLAUDE.md & AGENTS.md",
          "content": "Oba fajla u repo root cover pravilima projekta. Oni označavaju da Next.js 16 ima kritične promjene - konsultujte node_modules/next/dist/docs/ prije pisanja novog koda okvira."
        },
        {
          "title": "Tech Stack",
          "content": "Next.js 16 (App Router, Komponente servera), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + vjerodajnice, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (eksterni)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM skripte",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (dev server na localhost:3000), npm run build (proizvodna verzija), npm run lint (ESLint), npm test (Vitest run-once), npm run test:watch (Vitest watch)."
        },
        {
          "title": "Dohvati vanjske binarne datoteke",
          "content": "npm run install-bbp preuzima binarni fajl bbpPairings u./bin/. npm run install-javafo dohvaća alternativni JaVaFo program. Bez njih, švicarska generacija uparivanja ne uspijeva."
        },
        {
          "title": "Početni podaci (seed)",
          "content": "npm run seed pokreće prisma/seed.ts i kreira oko 70 demo turnira svih sedam vrsta turnira (svaki status), uz jedan događaj i dvije rejting-liste. Svi imaju prefiks 'DEMO ' (slugovi 'demo-…'); redovi 'TEST ' starijeg seeda se uklanjaju. Offline verzija učitava iste podatke iz svoje prazne liste turnira ('Učitaj demo turnire') i ponovo uklanja upravo te podatke."
        },
        {
          "title": "End-to-End testovi",
          "content": "npm run test:e2e pokreće paket Playwright preko./e2e/run.sh. test:e2e:api pokreće samo API drajver, test:e2e:ui samo UI drajver. Oba koriste iste instrumente iz e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Baza podataka & Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Kreirajte migraciju",
          "content": "npx prisma migrate dev --name <name> generiše novu migraciju iz modificirane prisma/schema.prisma i primjenjuje je na dev DB."
        },
        {
          "title": "Regenerirajte klijenta",
          "content": "npx prisma generate osvježava generirani Prisma klijent. Putanja izlaza: src/generated/prisma — po konvenciji klijent živi tamo, a ne u node_modules."
        },
        {
          "title": "Modeli sheme",
          "content": "Osnovni modeli: korisnik, turnir, igrač, tim/član tima, runda, uparivanje, uparivanje tima/uparivanje po tablama. Konfiguracija: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops: JobRun, Tournament Collaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokalni Postgres",
          "content": "docker compose up -d pokreće PostgreSQL 16 kontejner plus pomoćne kopije i OOM-watcher. Caddy profil se aktivira samo u 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testovi",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest Setup",
          "content": "vitest.config.ts ima omogućene globalne vrednosti (nisu potrebni uvozi describe/it/expect) i poznaje pseudonim '@/'. Fajl za podešavanje: src/test/setup-intl.ts (i18n fixtures)."
        },
        {
          "title": "Pokrenite pojedinačni test",
          "content": "npx vitest pokrenite src/lib/category — cijeli direktorij. npx vitest run src/lib/tiebreak/koya.test.ts — jedan fajl. Testovi žive u folderima __tests__/ pored izvora."
        },
        {
          "title": "Stvarni TRF primjeri (fixtures)",
          "content": "e2e/fixtures/ sadrži 11 pravih SwissChess TRF turpija za dimni pojas. Kada mijenjate I/O format datoteke, uvijek testirajte u odnosu na datoteke stvarnih proizvođača, a ne samo na ručno izrađene uzorke.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh poznaje 'api' i 'ui' drajvere. Strateški obrazac omogućava da se isti testni slučaj izvodi kao HTTP zahtjev ili putem korisničkog sučelja - brza povratna informacija i realna regresija u jednom paketu."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Tačke proširenja",
      "icon": "🧩",
      "items": [
        {
          "title": "Dodavanje programa za uparivanje",
          "content": "Kreirajte novi program za uparivanje implementirajući Engine interfejs u src/lib/pairing/ i registrirajte ga u fabričkom engine.ts. Komunikacija je putem TRF-a (trf-writer.ts i output-parser.ts) — Round-Robin koristi Bergerove tabele i ne treba mu eksternu binarnu datoteku."
        },
        {
          "title": "Dodavanje dodatnog kriterija",
          "content": "Napišite čistu funkciju u src/lib/tiebreak/ sa potpisom (kontekst: TiebreakContext) => broj[] i registrirajte je u registry.ts. Za varijante tima preslikajte ga u team-registry.ts/team-calculator.ts. Testovi u kolociranim __testovima__/."
        },
        {
          "title": "Filteri kategorija",
          "content": "src/lib/category/ definira četiri tipa filtera: AGE (mladi), AGE_MIN (seniori), RATING i GRADE (raspon školskih razreda). Novi filteri prate isti obrazac: čista funkcija + Zod šema u src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacionalizacija",
      "icon": "🌍",
      "items": [
        {
          "title": "next-intl Setup",
          "content": "next-intl sa zadanim lokalizacijom na njemačkom, baziran na kolačićima, bez URL prefiksa. Prevodi uživo u messages/de.json i messages/en.json. Na strani servera putem getTranslations() sa next-intl/server."
        },
        {
          "title": "Stranica pomoći je odvojena",
          "content": "Ova stranica pomoći (src/app/help/content.ts) namjerno ima svoje literale (contentDe i contentEn), a ne u porukama/. To čini tekstove pomoći u aplikaciji i pregled pomoći odvojenim - test src/i18n/__tests__/tournament-help-keys.test.ts čuva granicu."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentacija & Auth",
      "icon": "🔬",
      "items": [
        {
          "title": "Kuke pri pokretanju servera",
          "content": "src/instrumentation.ts implementira Next.js' register() (env validation, admin bootstrap, DWZ + backup-purge crons, unhandledRejection/uncaughtException handlers) i onRequestError(), koji prosljeđuje greške rukovatelja rute administratoru obavijesti."
        },
        {
          "title": "Auth pomoćne funkcije",
          "content": "src/lib/auth-helpers.ts pruža requireAuth(), requireTournamentAccess() (vlasništvo + provjeru saradnika) i requireAdmin() (uloga ADMIN). API rute bi uvijek trebale biti zaštićene od strane jednog od ovih pomoćnika umjesto ad-hoc provjera."
        },
        {
          "title": "Admin obavještavanje",
          "content": "src/lib/notify/notify-admin.ts je centralna ulazna tačka za upozorenja. Nikada ne baca, uklanja duplikate pomoću otiska prsta+kategorije+prozora i povezuje se preko SMTP-a. Kategorije se održavaju u src/lib/notify/categories.ts (HTTP_5XX, BACKUP_FAILURE, IMPORT_FAILURE, UNCAUGHT_EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
