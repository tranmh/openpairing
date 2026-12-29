import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (hr); structure mirrors content.ts.
export const contentHr: HelpContent = {
  "pageTitle": "Pomoć",
  "pageSubtitle": "Dobrodošli u OpenPairing — sustav za upravljanje šahovskim turnirima. Ovdje ćete pronaći pregled svih značajki.",
  "tocTitle": "Sadržaj",
  "playerSectionTitle": "Za igrače, roditelje & trenere",
  "arbiterSectionTitle": "Za suce & voditelje turnira",
  "adminSectionTitle": "Za administratore",
  "developerSectionTitle": "Za programere",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Prikaz javnog turnira",
      "icon": "🌐",
      "items": [
        {
          "title": "Poredak uživo & rang-liste",
          "content": "Svaki objavljeni turnir ima svoju javnu stranicu. Trenutačni poredak s bodovima i vrijednostima dodatnih kriterija možete vidjeti u bilo kojem trenutku bez potrebe za prijavom."
        },
        {
          "title": "Parovi",
          "content": "Stranica s parovima prikazuje trenutna i prošla kola — tko protiv koga igra, brojeve ploča i rezultate."
        },
        {
          "title": "Križna tablica",
          "content": "Križna tablica prikazuje sve pojedinačne rezultate između igrača na prvi pogled. Posebno korisno za kružne turnire."
        },
        {
          "title": "Popis igrača",
          "content": "Kompletan popis svih registriranih igrača s njihovim rejtinzima (Elo, DWZ) i klupskom pripadnošću."
        },
        {
          "title": "Događaji & Sestrinski turniri",
          "content": "Više turnira može se grupirati pod jedan događaj (npr. Open + U18 + Seniori istog vikenda ili Standard + Blitz na istom festivalu). Posjetite /public/events/[slug] za zajedničko središte s pregledom i poveznicama na svaki podturnir. Na svakoj turnirskoj stranici, pill traka iznad navigacije navodi sestrinske turnire — jednim klikom prelazite između njih bez ponovnog otvaranja središta.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Obavijesti o novim kolima",
          "content": "Na javnoj stranici turnira dodirnite „Obavijesti me“, dopustite obavijesti, potražite svoje ime (ili startni broj) i spremite — bez korisničkog računa, bez e-pošte. Možete odabrati do 20 igrača po turniru (npr. kao roditelj ili trener), na ekipnim turnirima i ekipe, ili „Cijeli turnir“. Odmah nakon spremanja stiže potvrda; ako ne stigne, vaš uređaj blokira obavijesti. Čim sudac upari kolo, za svakog igrača dobivate obavijest s pločom, bojom i protivnikom (ili „slobodan“); za ekipe susret i — kada je postava unesena — ploču i boju. Ako sudac izmijeni parove, obavijest „izmjena“ zamjenjuje raniju, ali samo za igrače na koje se izmjena odnosi; ako se kolo izbriše, piše „povučeni“. Na kružnim turnirima prvo kolo stiže odmah, a svako sljedeće kada je prethodno kolo odigrano do kraja. Rezultati i poredak ne šalju se; obavijest starija od 2 sata odbacuje se.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Obavijesti: iPhone, zaustavljanje, po uređaju",
          "content": "Na iPhoneu i iPadu (iOS 16.4 ili noviji) obavijesti rade samo za stranice na početnom zaslonu: u Safariju dodirnite Dijeli, odaberite „Dodaj na početni zaslon“, otvorite novu ikonu i ondje dodirnite „Obavijesti me“. Za zaustavljanje ponovno otvorite „Obavijesti me“ i uklonite imena ili odaberite „Zaustavi sve obavijesti“; obavijesti možete blokirati i u pregledniku. Sve prestaje samo od sebe 14 dana nakon završetka turnira. Vaš odabir vrijedi samo za uređaj na kojem ste ga spremili — na drugom telefonu postavite ga ondje. Ako sudac vrati sigurnosnu kopiju turnira, odabiri se gube i morate ih ponovno spremiti.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Kiosk zaslon u dvorani za igru",
      "icon": "📺",
      "items": [
        {
          "title": "Što je kiosk?",
          "content": "Kiosk je prikaz preko cijelog zaslona bez kroma za TV ili projektore u dvorani za igru. Automatski rotira kroz parove, poredak, najnovije rezultate, kros tablicu, broj nokauta i timski poredak — nema navigacijske trake, nema natpisa za ispis. Izravno otvorite /public/kiosk/<slug> ili neka sudac upotrijebi stranicu za postavljanje.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Pošaljite rezultat s kioska",
          "content": "Kada sudac omogući unos rezultata (submit=1 u URL-u kioska), možete dodirnuti svoje ime, vidjeti svoje uparivanje i prijaviti rezultat (Bijelo / Neriješeno / Crno). Podnesak se prikazuje kao 'Na čekanju' na nadzornoj ploči suca i tamo se odobrava.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Vanjske stranice",
          "content": "Kiosk također može rotirati vanjske web stranice (sponzorske stranice, rasporedi, federacije) između prikaza turnira putem iframea. Neka mjesta blokiraju ugrađivanje iframea — to postaje vidljivo tijekom izvođenja."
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
          "content": "Ako je direktor turnira omogućio online registraciju, možete se prijaviti izravno putem javne stranice turnira. Unesite svoje ime, klub i po izboru svoj FIDE ID ili nacionalni rejting broj."
        },
        {
          "title": "Pretraživanje DSB igrača",
          "content": "Tijekom registracije možete tražiti svoje ime u bazi podataka njemačkog šahovskog saveza. Vaš DWZ rejting i podaci o klubu tada se automatski popunjavaju.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Status registracije",
          "content": "Ovisno o postavkama, vašu će registraciju pregledati i odobriti direktor turnira ili će je odmah prihvatiti."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portal igrača & račun",
      "icon": "🔑",
      "items": [
        {
          "title": "Magic Link Access",
          "content": "Putem Portala za igrače možete vidjeti svoje osobne podatke o turniru. Pristup je putem čarobne veze poslane na vašu e-poštu — nije potrebna lozinka."
        },
        {
          "title": "Osobni pregled",
          "content": "Na portalu možete vidjeti svoje parove, rezultate i trenutni poredak. Budite u tijeku tijekom turnira."
        },
        {
          "title": "Račun igrača (PLAYER)",
          "content": "Registracijom za turnir automatski se za vas stvara PLAYER račun bez lozinke. Prijavite se na /login čarobnom vezom na svoju e-poštu — bez lozinke i zasebnog koraka prijave.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Vaša nadzorna ploča",
          "content": "/me navodi svaki turnir za koji ste registrirani, s poretkom uživo i vašim sljedećim parom. Roditelji i treneri s više registriranih igrača dobivaju raspored za više igrača koji prikazuje jednu kartu po igraču.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registrirajte više igrača",
          "content": "Roditelji i treneri mogu registrirati više igrača u jednom tijeku. Odnos (ja, dijete, štićenik) je uhvaćen — za 'sebe', javni profil se automatski polaže pravom; za djecu, polaganje prava na profil je sačuvano kako bi dijete to učinilo kasnije.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Prebacite dijete na vlastiti račun",
          "content": "Jednom kada dijete dovoljno odraste, podijeljeni tok ga premješta s računa roditelja/trenera na vlastiti račun IGRAČA. Svi zapisi igrača i prijenos javnog profila; zapisnik revizije bilježi potez.",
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
          "content": "Svaki igrač ima javnu profilnu stranicu s karijerom DWZ grafikona, životnom statistikom (stopa pobjeda po rasponu rejtinga, ravnoteža boja, najbolji protivnici) i punim popisom turnira koje je igrao."
        },
        {
          "title": "Zatražite profil",
          "content": "Nepotvrđeni profil je lagana stranica samo za čitanje s gumbom \"Zatraži\". Možete podnijeti zahtjev putem veze putem e-pošte ili izravno na mjestu događaja koristeći kod za ulaz koji izdaje sudac.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Značke & Postignuća",
          "content": "Profili prikupljaju značke po turnirima (npr. heroj na ploči, divovski ubojica, klupski derbi) i kumulativne značke na svim događajima."
        },
        {
          "title": "Prepoznavanje igrača koji se vraćaju",
          "content": "Ako se registrirate s e-poštom koju sustav već poznaje, prepoznaje vas kao igrača koji se vraća i prikazuje vaše postojeće podatke plus upit za 'profil zahtjeva'."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Istaknuto, podsjetnici & izvješća",
      "icon": "✨",
      "items": [
        {
          "title": "Istaknute stavke & Podijelite kartice",
          "content": "Nakon što se potvrde zapaženi rezultati, sustav stvara istaknute događaje (ubojica divova, niz pobjeda, klupski derbi, heroj na ploči) i dijeljene OG kartice u 1200×630 (feed) i 1080×1920 (priča).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-poruke o objavljenom kolu",
          "content": "Kada je runda objavljena, dobivate e-poruku s vašim uparivanjem — brojem ploče, bojom i informacijama o protivniku u vašu pristiglu poštu."
        },
        {
          "title": "T-7 / T-1 podsjetnici",
          "content": "Cron šalje podsjetnike tjedan i jedan dan prije turnira kako se nitko ne bi zaboravio pojaviti.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Izvješće o završetku turnira",
          "content": "Nakon što događaj završi, dobit ćete osobno izvješće sa svojim rezultatima, DWZ pregledom, konačnim plasmanom i svim istaknutim rezultatima koje ste zaradili."
        },
        {
          "title": "Povucite se ili zatražite slobodno kolo",
          "content": "S portala se možete povući ili zatražiti oproštaj. Zahtjevi idu izravno direktoru turnira.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Spor oko rezultata",
          "content": "Ako je potvrđeni rezultat pogrešan, možete ga osporiti na portalu. Sudac vidi spor na svojoj nadzornoj ploči i odlučuje.",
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
          "content": "S portala možete preuzeti potpisanu JSON datoteku koja sadrži sve vaše pohranjene podatke — prenosivost podataka prema GDPR čl. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Brisanje uz odgodu od 7 dana",
          "content": "Možete zatražiti brisanje. Nakon 7-dnevnog razdoblja odgode podaci se anonimiziraju, a ovisni zapisi (registracije, rezultati) ispravno se kaskadiraju — povijesni rezultati turnira ostaju statistički netaknuti.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Prijava",
      "icon": "✅",
      "items": [
        {
          "title": "Potvrda dolaska QR kodom",
          "content": "Ako je direktor turnira omogućio prijavu, možete se prijaviti na mjestu događaja putem QR koda. Time organizatori znaju tko je prisutan."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Slanje rezultata",
      "icon": "📊",
      "items": [
        {
          "title": "Slanje rezultata",
          "content": "Ovisno o postavkama turnira, nakon igre možete sami prijaviti rezultat igre. Postoje tri načina:"
        },
        {
          "title": "Način rada: Odobrenje suca",
          "content": "Vi dostavite rezultat, a sudac ga pregleda i potvrdi. Dok se ne potvrdi, ostaje spremljen kao prijedlog.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Način: Oba Potvrda",
          "content": "Oba igrača moraju potvrditi rezultat. Ako se podnesci ne podudaraju, stvara se spor koji sudac mora riješiti.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Način rada: Izravno podnošenje",
          "content": "Poslani rezultat odmah se prihvaća — nije potrebna dodatna potvrda.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Poredak & dodatni kriteriji",
      "icon": "🏆",
      "items": [
        {
          "title": "Kako funkcionira rangiranje?",
          "content": "Igrači se prvo razvrstavaju po bodovima. Kada su igrači izjednačeni po bodovima, dodatni kriteriji određuju konačni poredak."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz rezultat je zbroj bodova svih vaših protivnika. Što su jači vaši protivnici, to je viši vaš Buchholz. Buchholz Cut 1 smanjuje najslabiji rezultat protivnika.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Bergerov rezultat računa pune bodove protivnika koje ste pobijedili i polovicu bodova protivnika s kojima ste remizirali. Osobito uobičajeno na kružnim turnirima.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Ostali dodatni kriteriji",
          "content": "OpenPairing podržava više od 25 različitih sustava tie-breaka, uključujući Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter i mnoge druge."
        },
        {
          "title": "DWZ pregled (neslužbeno)",
          "content": "Stupac 'DWZ pregled' prikazuje procijenjeni novi njemački DWZ rejting svakog igrača nakon svake runde, na temelju završenih partija. Implementira DSB Wertungsordnung (Anhang 1.2: koeficijent razvoja s ubrzanjem mladih za igrače ispod 20 godina i kočenjem za igrače ispod DWZ 1300 s negativnim rezultatima). Partije bez borbe i slobodna kola nisu uključeni. Službeni DWZ utvrđuje samo obračun DSB-a — ovaj pregled nije obvezujući. Pritisnite ime igrača na poretku da biste vidjeli kolo po kolo.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Trenutni u odnosu na početni rejting",
          "content": "Na dugim turnirima (npr. polugodišnja klupska prvenstva) DWZ ili Elo se mogu mijenjati između rundi. Poredak zatim pokazuje i rejting zamrznut na početku turnira (koristi se za uparivanje i dodatne kriterije) i trenutni rejting uživo, jednu pored druge, kada se razlikuju. Parovi i dodatni kriteriji koji su usklađeni s FIDE nastavljaju koristiti startni rejting; samo prikaz prati živu vrijednost.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Čitanje križne tablice",
      "icon": "📋",
      "items": [
        {
          "title": "Što pokazuje križna tablica?",
          "content": "Križna tablica prikazuje sve rezultate između igrača u matrici. Svaka ćelija sadrži rezultat protiv odgovarajućeg protivnika (1 = pobjeda, ½ = neriješeno, 0 = poraz). To je središnji pregled, posebno na kružnim turnirima."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Turniri u više faza",
      "icon": "🔗",
      "items": [
        {
          "title": "Kvalifikacije i finale u jednom turniru",
          "content": "Neki se turniri odvijaju u nekoliko faza: prvo kvalifikacije (švicarske ili kružne skupine), zatim finalna faza kao knockout ili plasman. I dalje ostaje jedan turnir s jednom javnom adresom — nikada se ne morate prebacivati između dvije stranice turnira.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Kartice faza",
          "content": "Traka s karticama s popisom svake faze nalazi se iznad poretka, parova i tablice. Svaka faza ima svoju tablicu; brojevi kola teku kontinuirano tijekom cijelog turnira. Prebacivanje faza zadržava vaš trenutni prikaz i filtar kategorije i poništava samo krug odabira. Nokaut faza nema križnu tablicu — umjesto toga prikazuje turnirsko stablo."
        },
        {
          "title": "Konačni poredak u svim fazama",
          "content": "Nakon što je posljednja faza završena, pojavljuje se kartica 'Konačni poredak'. Spaja svaku fazu u jednu završnu tablicu: tko god je dobio dalje završava ispred svih koji su ranije eliminirani, a unutar faze odlučuje položaj. Prije toga, napomena objašnjava da se konačni poredak obračunava tek nakon posljednje etape.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Razigravanje i plasman",
          "content": "Ako su sudionici jednaki u bodovima i u svakom dodatnom kriteriju u kvalifikacijskom dijelu, sudac može umetnuti doigravanje — zasebnu kratku fazu koja odlučuje samo o spornim mjestima; označeno je kao doigravanje na traci s karticama. U stablu za plasman nitko nije eliminiran: igra se nastavlja nakon poraza dok se ne razigraju sva mjesta.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Poredak & Statistika igrača",
      "icon": "🧮",
      "items": [
        {
          "title": "Rang-liste iz DWZ-a i Ela",
          "content": "/public/players/rankings nudi rang liste sastavljene od uvezenih njemačkih DWZ i FIDE lista, koje je moguće filtrirati prema vrsti rejtinga, federaciji, državi, gradu, klubu, dobnoj skupini i spolu. Gotove odredišne stranice postoje za Njemačku, svaku saveznu državu, žene, U8 do U25, seniore 50+/65+ i Elo standard/rapid/blitz. Neaktivni igrači su prema zadanim postavkama skriveni; prvih 10.000 mjesta je dostupno (50 po stranici).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Pronalazač talenata",
          "content": "Pronalazač talenata navodi mlade igrače s najvećim porastom u postotku godine rođenja tijekom 1, 3, 6 ili 12 mjeseci — rastuće krivulje ističu se prije apsolutnog rejtinga. Igrači bez dovoljno povijesti rejtinga jednostavno se ne pojavljuju."
        },
        {
          "title": "Rejting prilagođen dobi (indeks talenta)",
          "content": "Rejting prilagođen dobi je rejting igrača minus srednji rejting svih rođenih iste godine: pozitivno znači jači od tipičnog igrača te dobi. Popis je sortiran prema dobnom percentilu tako da jaki juniori nisu pokopani ispod jačih odraslih. Godine rođenja s manje od 30 igrača s rejtingom su izostavljene.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Percentilna karta",
          "content": "Karta percentila pokazuje, za svaku godinu rođenja, rejting na 5., 10., 25., 50., 75., 90. i 95. percentilu — 'koliko dobro je dobro u mojim godinama?'. Opisuje igrače koji danas postoje i izričito nije prognoza o tome kako se rejting razvija s godinama."
        },
        {
          "title": "Podcijenjeni igrači",
          "content": "Ovaj popis uspoređuje izvedbu turnira na ovoj platformi s objavljenim DWZ-om: rejting izvedbe (prosječni rejting protivnika + 400 × (pobjede − porazi) / partije) minus DWZ, tijekom pokretnog prozora od 12 mjeseci, samo standardni tempo igre, najmanje 10 partija za rejting. Partije bez borbe, slobodna kola i protivnici bez rejtinga se ne računaju.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Prekretnice",
          "content": "Ploče 'najmlađe koje su dosegle 1200 / 1400 / 1600 / 1800 / 2000 / 2200' pokazuju tko je prije prešao prag rejtinga. Hvatanje je počelo tek u srpnju 2026., pa se ploče s vremenom popunjavaju; dob se izvodi iz godine rođenja (izvori ne sadrže datum rođenja), a svatko tko je već iznad praga kada je snimanje počelo skriveno je prema zadanim postavkama.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Odakle dolaze brojevi",
          "content": "Svaka lista izvedena je iz uvezenih DWZ i FIDE rejting lista i ponovno se izračunava nakon svakog uvoza liste — DWZ svakodnevno kad god rejting portal isporuči promijenjene podatke, FIDE mjesečno. Ovo je neslužbena prezentacija; publikacije Njemačkog šahovskog saveza i FIDE ostaju mjerodavne. Percentili, vrijednosti prilagođene dobi i usporedbe prekretnica trebaju najmanje 30 igrača u godini rođenja, inače polje ostaje prazno. Regija i klub dolaze iz ključa kluba DWZ, tako da igrači koji igraju samo FIDE nemaju regiju."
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
          "content": "/public/clubs vam omogućuje pretraživanje klubova prema nazivu, poštanskom broju ili gradu i sortiranje prema broju članova, prosječnom DWZ-u, prosječnom Elo-u ili imenu. Svaka stranica kluba prikazuje broj članova, DWZ/Elo prosjeke i najbolje rejtinge, kartu lokacije i popis članova."
        },
        {
          "title": "Indeks razvoja mladih",
          "content": "Indeks razvoja mladih rangira klubove prema napretku juniora, a ne prema snazi top-boarda: medijan percentila povećanja članova U25 tijekom 12 mjeseci, broj članova U25, broj najboljih 10 % juniora i medijan rezultata prilagođenog dobi. Navedeni su samo klubovi s dovoljno aktivnih U25 članova; brojke dolaze s popisa DWZ-a.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Stranica sa statistikom",
          "content": "/public/stats sažima svaku uvezenu listu rejtinga: broj klubova, igrače s DWZ i Elo rejtingom, dva histograma distribucije rejtinga i najbolje klubove prema prosječnom DWZ i prosječnom Elou."
        },
        {
          "title": "Izvoz & ispis",
          "content": "Svaki od ovih popisa može se izvesti kao JSON i ima svoj vlastiti prikaz za ispis — zgodan za klupska izvješća i aplikacije za financiranje mladih.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Više značajki za igrače",
      "icon": "✨",
      "items": [
        {
          "title": "Nokaut turniri",
          "content": "Nokaut turniri prikazani su kao turnirsko stablo. Izgubite partiju i ispali ste (ili ispadate na stranu gubitnika u dvostrukoj eliminaciji). Nositelji se obično određuju prema rejtingu. Neki događaji također uključuju doigravanje za treće mjesto.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM turniri",
          "content": "WAM (Bečki način izjednačavanja) dijeli igrače u grupe koje međusobno igraju kružno. Svaka skupina ima svoju tablicu poretka. Neki WAM događaji slijede s nokaut fazom između pobjednika skupine.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Registracija samo uz pozivnicu",
          "content": "Neki su turniri označeni kao turniri samo s pozivnicom. Registracija tada funkcionira samo putem poveznice s pozivnicom koju vam organizator osobno šalje. Turnir je i dalje javno vidljiv, ali ne možete se registrirati bez tokena.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Instalirajte aplikaciju & izvanmrežni pristup",
          "content": "OpenPairing je PWA: možete ga instalirati kao aplikaciju iz svog preglednika (ikona u adresnoj traci na radnoj površini, 'Dodaj na početni zaslon' na mobilnom telefonu). Stranice javnih turnira — poredak, parovi, križna tablica, popis igrača — ostaju čitljive izvan mreže nakon što ih učitate.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Čarobna poveznica je istekla",
          "content": "Čarobne veze Portala za igrače imaju ograničenu valjanost. Ako vaša poveznica više ne radi, samo zatražite novu od portala — ona se odmah šalje e-poštom."
        },
        {
          "title": "Mobilni & Pogodan za ispis",
          "content": "Stranice javnih turnira optimizirane su za pametne telefone i isporučuju posebnu tablicu stilova, tako da poredak i parovi izlaze čisto na papiru na mjestu događaja."
        },
        {
          "title": "Podijelite umjesto ispisa",
          "content": "Dijalog za potvrdu 'Save-Paper' pojavljuje se prije svakog ispisa, prikazuje URL uživo, gumb za kopiranje i QR kod: gledatelji ga skeniraju na svom telefonu i vide poredak, parove i tablicu uživo — papir nije potreban. Ispis je i dalje udaljen jednim klikom ako ga stvarno trebate. Svaka ispisana stranica također nosi diskretni natpis 'Uživo: …' s URL-om.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Početna stranica s pretragom & filtrima",
          "content": "Javna odredišna stranica ima isticanje uživo, četiri pločice statistike, otklonjeno pretraživanje i filtre (format, status, sortiranje) sa stanjem sinkroniziranim URL-om. Bočna traka sadrži sažetak aktivnosti, međuturnirske ploče s rezultatima i iCal/RSS widget za pretplatu.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Spremi turnire",
          "content": "Dodirnite ⭐ na bilo kojoj kartici da biste anonimno spremili turnire u kolačić (op2_saved, maksimalno 50 ID-ova). Redak \"Spremljeno\" na odredišnoj stranici vraća ih natrag."
        },
        {
          "title": "Promjena načina rada (Javno ↔ Uredi)",
          "content": "Kad ste prijavljeni, prekidač oko/francuski ključ uvijek je vidljiv — prebacuje se između javnog prikaza i stranice za uređivanje trenutnog turnira. Stranice javnih turnira također prikazuju 'Edit' pilulu za vlasnike i administratore.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impresum & privatnost",
          "content": "Pravne obavijesti žive na /impressum i /datenschutz (njemačke regulatorne stranice). Oba su dostupna bez prijave."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Stvaranje turnira",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formati turnira",
          "content": "OpenPairing podržava sedam formata: švicarski sustav, kružni sustav, švicarski sustav za timove (švicarski tim), kružni sustav za timove (RR tim), WAM (bečki način izjednačenja), nokaut i nokaut tim. Svaki format ima svoja pravila uparivanja i bodovanja.",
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
          "content": "Odaberite između Standard, Rapid i Blitz. Tempo igre utječe na to koje se liste rejtinga i Elo izračuni primjenjuju.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Osnovne postavke",
          "content": "Postavite broj rundi, mjesto, datume, organizatora, glavnog suca i direktora turnira. Također možete odrediti je li turnir rangiran s FIDE i/ili nacionalnim rejtingom."
        },
        {
          "title": "Javni kratki naziv (slug)",
          "content": "Dodijelite korisnički prikladni znak (npr. 'club-championship-2026') za URL javnog turnira."
        }
      ]
    },
    {
      "id": "events",
      "title": "Događaji",
      "icon": "📅",
      "items": [
        {
          "title": "Što je događaj?",
          "content": "Događaj grupira više turnira pod jednim kišobranom (npr. Open + U18 + Seniori istog vikenda ili Standard + Blitz na istom festivalu). Odnos je opt-in — samostalni turniri bez događaja ponašaju se točno kao prije.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Središte javnih događanja",
          "content": "Svaki događaj ima vlastitu javnu stranicu na /public/events/[slug] s pregledom, ključnim datumima i popisom svih podturnira. Igrači i gledatelji slijeću na jedno mjesto i odatle skaču u pravi podturnir."
        },
        {
          "title": "Breadcrumb & Sister-Pill Bar",
          "content": "Kada turnir pripada nekom događaju, iznad navigacije karticama pojavljuje se put kroz koji se nalazi naziv događaja i traka sa sestrinskim turnirima — brzo prebacivanje između podturnira bez ponovnog otvaranja središta.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Cross-Owner Guard",
          "content": "Stvaranjem ili prilaganjem turnira događaju potvrđujete da ste i vlasnik događaja. Jedan testirani pomoćnik (assertEventAttachable) pokriva svaki put — POST/PUT na /api/tournaments i fokusirani PUT /api/tournaments/[id]/event — tako da sudac ne može zatražiti događaj drugog suca tako da ga priloži.",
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
          "content": "Dodajte igrače pojedinačno s imenom, rejtingom, klubom, FIDE ID-om i drugim poljima. Ili upotrijebite skupni uvoz za dodavanje više igrača odjednom."
        },
        {
          "title": "Pretraga igrača",
          "content": "Pretražite DSB bazu podataka i uvezene liste rejtinga (FIDE ili nacionalne) kako biste dodali igrače s ispravnim DWZ/Elo rejtinzima. Prema zadanim postavkama, pretraživanje odgovara od početka imena. Prefiks * za pretraživanje bilo gdje unutar naziva.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sortiranje & Numeriranje",
          "content": "Igrači se mogu ponovno sortirati i numerirati prema različitim kriterijima (npr. prema rejtingu, imenu ili postavljanju). Način razvrstavanja prikaza može se konfigurirati: nacionalni rejting, međunarodni rejting, oboje ili maksimum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Skupni uvoz",
          "content": "Uvezite popise igrača iz CSV ili tekstualnih datoteka. Mapiranje stupaca je fleksibilno.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Rejting-liste",
      "icon": "📊",
      "items": [
        {
          "title": "Liste FIDE",
          "content": "Uvezite službene FIDE rang liste za Standard, Rapid i Blitz. Liste se pohranjuju u sustav i koriste za pretragu igrača i dodjelu rejtinga.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Nacionalne liste",
          "content": "Uvoz nacionalnih rang lista (npr. DWZ). Oni se također koriste za traženje igrača i dodjelu rejtinga.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Održavanje rejtinga tijekom turnira",
      "icon": "🪜",
      "items": [
        {
          "title": "Zamrznuti startni rejting (turnirski DWZ)",
          "content": "Kada se generira 1. runda, sustav snima trenutni DWZ i Elo svakog igrača u ratingNationalAtStart / ratingInternationalAtStart. Parovi, dodatni kriteriji usklađeni s FIDE-om i evaluacija turnira DSB-a čitaju samo ovu snimku nakon toga — kasnije osvježavanje liste rejtinga stoga ne može retroaktivno promijeniti parove ili konačni poredak.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Osvježite rejting-listu tijekom turnira",
          "content": "Polugodišnja klupska prvenstva znala su pogađati 409 lock nakon početka 1. runde. Taj blok je nestao — možete osvježiti DWZ / Elo listu usred turnira. Mijenja se samo rejting uživo; atStart ostaje netaknut, a svako ažuriranje se bilježi kao TournamentAuditEvent (RATING_UPDATED_VIA_LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Ručno uređivanje igrača",
          "content": "Izravno uređivanje putem dijaloškog okvira za uređivanje igrača također funkcionira usred turnira: moguće je uređivati nacionalni i međunarodni rejting, atStart je sačuvan. Info banner unutar dijaloškog okvira to eksplicitno označava. Svaka ručna promjena bilježi se kao RATING_UPDATED_MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dual Columns & Sort Warning Chip",
          "content": "Tablica igrača prikazuje dva stupca — Start i Current — s delta indikatorom. Razvrstavanje prema trenutnom rejtingu prikazuje jantarno upozorenje da ovaj redoslijed sortiranja nije u skladu s FIDE. U poretku se trenutni rejting pojavljuje u nizu pored zamrznute vrijednosti čim se razlikuju.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Ponovno generiranje startnog poretka — opasna zona",
          "content": "Prije 1. kola /players/resort radi bez problema. Usred turnira radnja sada zahtijeva potvrdu kratkog naziva (upišite publicSlug) — namjerna kočnica jer ponovno postavljanje može neizravno poremetiti ploču i distribuciju boja iz već odigranih rundi. Za formate vezane za raspored (Round Robin, RR Team, WAM, Knockout, Knockout Team) sustav odmah odbija akciju s 409 — ugrađeni pomoćnik za sigurnost (lib/resort-policy) postavlja nove vrste turnira na BLOKIRANJE, tako da zaboravljeni slučaj nikada ne može tiho pokvariti turnirsko stablo.",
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
          "content": "Zadani mehanizam za uparivanje. Provodi službeni FIDE nizozemski sustav (FIDE priručnik C.04). Radi kao vanjska binarna datoteka i kontrolira se putem TRF datoteka. Preporučeno za sve FIDE turnire.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternativni program za uparivanje. Može se koristiti kao zamjena ako bbpPairings nije dostupan.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Sustavi dodatnih kriterija",
      "icon": "⚖️",
      "items": [
        {
          "title": "Konfiguracija",
          "content": "Pod 'Dodatni kriteriji' u postavkama turnira, možete definirati dodatne kriterije željenim redoslijedom. Redoslijed određuje prioritet kada su igrači izjednačeni u bodovima."
        },
        {
          "title": "Pojedinačni dodatni kriteriji (25+)",
          "content": "Bodovi, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progresivni rezultat, FIDE Fine, Izravan susret, Bodovi za meč, Zbroj rejtinga protivnika, Prosjek rejtinga protivnika, Izvedba, Bodovi u doigravanju, Bodovi iz partija + kvalifikacije, Najviše partija crnima, Veći broj pobjeda, Koya sustav, Ručni unos, Arranz sustav, Partije silazno, Rekurzivni rejting izvedbe, Prosječna rekurzivna izvedba, Rejting izvedbe bez 2, Zbroj varijabilnog Buchholza, Rezultati u istoj bodovnoj skupini."
        },
        {
          "title": "Dodatni kriteriji za momčadi",
          "content": "Za ekipne turnire: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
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
          "title": "Stvaranje kola & generiranje parova",
          "content": "Stvorite nove runde i pustite da mehanizam za uparivanje automatski generira uparivanja. Program uzima u obzir bodove, dodjelu boja i zahtjeve pravila."
        },
        {
          "title": "Unos rezultata",
          "content": "Unesite rezultate izravno na stranicu za parove: bijeli pobjeđuje, crni pobjeđuje, neriješeno, predaja (bijeli ili crni), slobodno kolo (1, ½ ili 0 bodova), dvostruka pobjeda ili neigranje."
        },
        {
          "title": "Završavanje & ponovno otvaranje kola",
          "content": "Završite rundu za otključavanje sljedeće runde za uparivanje. Ako je potrebno, možete ponovno otvoriti dovršeni krug kako biste ispravili rezultate."
        },
        {
          "title": "Regeneriranje parova",
          "content": "Ako je uparivanje neispravno, može se potpuno regenerirati. Upozorenje: svi uneseni rezultati bit će izgubljeni."
        },
        {
          "title": "Automatsko uparivanje preostalih igrača",
          "content": "Švicarski sustav: najprije ručno uparite nekoliko ploča u uređivaču (npr. u kolu stvorenom pomoću 'Pair manually'), a zatim kliknite 'Upari ostatak automatski'. Svaka potpuna ploča ostaje nepromijenjena; program uparuje sve ostale igrače prema uobičajenim pravilima (zabranjeni parovi, zaštita kluba, ubrzanje). Zatraženi slobodni krugovi se poštuju, a neparni igrač dobiva slobodan krug. Nespremljene promjene najprije se spremaju."
        },
        {
          "title": "Isključenja po kolu",
          "content": "Pojedinačni igrači mogu biti isključeni iz određenih rundi (npr. zbog odsutnosti). Oni će dobiti slobodno kolo ili jednostavno neće biti upareni.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Raspored kola",
          "content": "Zakažite datum i vrijeme za svaki krug. Raspored je prikazan na stranici javnog turnira i u pregledu turnira.",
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
          "title": "Sudac odobri",
          "content": "Igrači dostavljaju rezultate, a sudac ih pregledava i potvrđuje. Najsigurniji način rada za službene turnire.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Potvrđuju oba",
          "content": "Oba igrača moraju potvrditi rezultat. Ako su podnesci u sukobu, stvara se spor koji će sudac riješiti."
        },
        {
          "title": "Izravno slanje",
          "content": "Dostavljeni rezultat se odmah prihvaća. Prikladno za ležerne turnire ili unutarklupske događaje."
        },
        {
          "title": "Upravljanje podnescima",
          "content": "Pod 'Dostavljanje rezultata' možete vidjeti sve poslane rezultate, potvrde i osporavanja. Sporove može rješavati izravno sudac."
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
          "content": "Stvorite timove i dodijelite igrače. Redoslijed ploče određuje koji igrač igra na kojoj ploči.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Uparivanje ploča",
          "content": "U mečevima momčadi, ploče unutar svakog tima se automatski dodjeljuju. Rezultati se bilježe i po ploči i kao timski rezultat (bodovi za igru i bodovi za meč)."
        },
        {
          "title": "Timsko bodovanje",
          "content": "Momčadski poredak može se sortirati prema meč bodovima (2/1/0 ili 3/1/0) i igraćim bodovima. Dostupni su namjenski timski dodatni kriteriji (Buchholz, Sonneborn-Berger, izravni susret)."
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
          "content": "Napravite dobne kategorije za mlade igrače (npr. U8, U10, U12). Igrači se automatski dodjeljuju na temelju godine rođenja.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Dobne kategorije (seniori)",
          "content": "Za starije ovlasti (npr. O50, O65) možete postaviti minimalne dobne kategorije.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Kategorije po rejtingu",
          "content": "Grupirajte igrače prema rasponima rejtinga (npr. U1400, U1800) za zasebne poretke kategorija.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategorije po školskom razredu",
          "content": "Na školskim turnirima grupirajte igrače prema razredu (npr. razredi 1–4 ili 5–7): kategorija razreda obuhvaća raspon od najnižeg do najvišeg razreda (do 13). Igrači se raspoređuju prema razredu unesenom za njih (npr. 5, 5a, Kl. 5 ili raspon poput 3/4); igrač bez prepoznatljivog razreda nije ni u jednoj kategoriji razreda.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Konfiguracija nagrada",
          "content": "Definirajte nagrade po mjestu ukupnog poretka — iznos i kako ga dijele igrači na istom mjestu; popis nagrada ih dodjeljuje (nokaut turnir prema svom ždrijebu, turnir s više faza prema konačnom poretku). Nagrade za kategorije: pod 'Nagrade za kategorije' svaka kategorija (kartica Kategorije) dobiva svoju 1., 2., … nagradu; ona ide najboljim igračima kategorije u istom poretku i ne dijeli se (odlučuju dodatni kriteriji). 'Bez dvostrukih nagrada' (zadano): igrač dobiva samo jednu nagradu, veću, pri jednakim iznosima nagradu za mjesto; druga nagrada prelazi na sljedećeg igrača. 'Zaokruživanje na cijele jedinice' zaokružuje podijeljene nagrade naniže i preostale jedinice daje po jednu bolje plasiranim igračima. Momčadski turniri ne dodjeljuju nagrade za kategorije."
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
          "content": "Pod 'Registracije' možete vidjeti sve dolazne online registracije. Možete ih odobriti ili odbiti pojedinačno ili skupno.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Omogućivanje/onemogućavanje registracije",
          "content": "U postavkama turnira možete uključiti i isključiti online registraciju. Nakon što je omogućena, poveznica za registraciju pojavljuje se na stranici javnog turnira."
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
          "content": "Upotrijebite prekidač Objavi da svoj turnir učinite javno vidljivim. Sve dok turnir nije objavljen, vidljiv je samo prijavljenim korisnicima s pristupom."
        },
        {
          "title": "Javni kratki naziv (slug)",
          "content": "Dodijelite čitljiv znak čistom URL-u (npr. /public/tournaments/club-championship-2026). Bez oznake koristi se interni ID."
        },
        {
          "title": "Što postaje javno?",
          "content": "Poredak, parovi, tablica, popis igrača i raspored kola. Po želji i online registracija i portal za igrače."
        },
        {
          "title": "Push obavijesti za igrače",
          "content": "Igrači, roditelji i treneri mogu putem „Obavijesti me“ na javnoj stranici turnira primati obavijest kada je kolo upareno. Ne morate ništa učiniti: nema koraka objave, obavijesti odlaze nekoliko sekundi nakon spremanja kola. Pregled parova ne šalje ništa; neobjavljeni turniri i testne kopije nikada ništa ne šalju. Kada izmijenite parove, samo igrači na koje se to odnosi dobivaju obavijest „izmjena“; kada izbrišete kolo, njegovi igrači dobivaju „povučeni“. Ne vidite tko prati — prijave su anonimne. Nakon vraćanja sigurnosne kopije svi se moraju ponovno prijaviti. Gumb se prikazuje samo ako je operater stranice postavio push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Izvješća & Izvozi",
      "icon": "🖨️",
      "items": [
        {
          "title": "Križna tablica",
          "content": "Generirajte unakrsne tablice spremne za ispis sa svim rezultatima. Idealno za postavljanje na mjestu događaja i za klupske web stranice."
        },
        {
          "title": "Statistika",
          "content": "Statistika turnira s pregledom distribucije rezultata, razvoja rejtinga i drugih metrika."
        },
        {
          "title": "Prilagođeni izgledi izvješća",
          "content": "Stvorite i spremite prilagođene izglede stupaca za izvješća. Odaberite koji će se stupci (ime, klub, rejting, bodovi, dodatni kriteriji itd.) pojaviti kojim redoslijedom.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel izvoz",
          "content": "Izvezite popise igrača, poredak i rezultate kao Excel datoteku."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Postavljanje kioska (zaslon u dvorani)",
      "icon": "📺",
      "items": [
        {
          "title": "Stranica za postavljanje",
          "content": "Na /public/kiosk/<slug>/setup postoji javni obrazac koji gradi URL kioska: potvrdni okviri za preglede (parovi, poredak, najnoviji rezultati, unakrsna tablica, KO grupa, timski poredak), uključivanje/isključivanje rotiranja, interval (5–600 s), prilagođeni naslov i vanjske URL-ove za ugradnju. 'Pokreni kiosk' otvara URL u novoj kartici koju možete pokrenuti preko cijelog zaslona.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL parametri",
          "content": "Konfiguracija se u potpunosti nalazi u parametrima upita — nije potreban red DB-a. Primjer: /public/kiosk/<slug>?views=pairings,standings,latest & rotate=1 & interval=30 & submit=1. Možete spremiti jedan URL po TV-u (npr. Dvorana A: parovi + poredak; Dvorana B: KO bracket + iframe sponzora).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Unos rezultata igrača (submit=1)",
          "content": "Za pojedinačne turnire, `submit=1` omogućuje dijaloški okvir dodirom za pretraživanje. Igrači dodirnu svoje ime, vide svoje parove i prijave rezultat. Predaja se nalazi u /tournaments/<id>/results sa značkom 'Kiosk', čekajući vaše odobrenje. Timski turniri ostaju samo za čitanje na kiosku.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Ugradnja vanjskih stranica",
          "content": "Možete rotirati proizvoljne web stranice između prikaza turnira (stranice sponzora, rasporedi, federacije). Ugrađeni su kao iframeovi — neke web stranice to blokiraju putem X-Frame-Options/CSP, koji se vidljivo pojavljuje tijekom izvođenja."
        },
        {
          "title": "Osvježi",
          "content": "Kiosk ispituje podatke svakih `intervala` sekundi u pozadini. Nova uparivanja i rezultati pojavljuju se automatski bez ručnog osvježavanja."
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
          "content": "Izvezite turnir kao DWZ turnirsku datoteku (shema DSB_DWZ_TournamentReport 2.5) za prijavu na Wertungsportal Njemačke šahovske federacije (DSB). Datoteka sadrži sve podatke o igračima i partije u službenom formatu i dostupna je za sve vrste turnira.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF izvoz",
          "content": "Izvoz u TRF formatu (Datoteka izvješća o turniru) za izračun FIDE rejtinga. Standardni format za međunarodne turnire.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT izvoz (SwissChess, eksperimentalno)",
          "content": "Izvezite turnir kao SwissChess .SWT datoteku kako biste ga nastavili u SwissChessu ili odande predali: pojedinačni i momčadski turniri po švicarskom i kružnom sustavu; WAM se preuzima kao ZIP s jednom .SWT datotekom po skupini, a višefazni turnir nudi jednu datoteku po švicarskoj ili kružnoj fazi. Nokaut turniri se ne izvoze. Izvoz je eksperimentalan: dosad je provjeren samo ponovnim uvozom, još ne u samom SwissChessu. Prije preuzimanja dijalog pokazuje što je skraćeno ili izostavljeno — otvorite datoteku u SwissChessu i provjerite popise, križnu tablicu i rezultate prije nego što se na nju oslonite.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Sigurnosne kopije & alati",
      "icon": "🛠️",
      "items": [
        {
          "title": "Sigurnosna kopija turnira",
          "content": "Napravite potpunu sigurnosnu kopiju svog turnira kao datoteku. Sadrži sve igrače, runde, parove i rezultate."
        },
        {
          "title": "Dupliciraj turnir",
          "content": "Napravite kopiju postojećeg turnira sa svim postavkama i igračima, ali bez rundi. Idealno za turnire koji se ponavljaju. Testna kopija može preuzeti i runde i rezultate, kako biste nešto isprobali bez diranja izvornika."
        },
        {
          "title": "Pretvori format turnira",
          "content": "Pretvorite turnir u drugi format iste obitelji — pojedinačni ili ekipni (npr. Švicarski → Round Robin). Prije 1. runde pretvara se cijeli turnir. Nakon odigranih rundi one se zadržavaju, a sljedeća se runda uparuje po novom sustavu; nokaut se dodaje kao nova faza nakon selekcije. Nemoguće pretvorbe (npr. iz nokaut turnira ili u WAM) odbijaju se uz objašnjenje i zaobilazno rješenje."
        },
        {
          "title": "Podjela turnira",
          "content": "Podijelite turnir u više turnira — npr. po kategorijama ili grupama. Korisno za turnire s odvojenim rejting klasama.",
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
          "title": "Raspored po skupinama",
          "content": "U WAM modu prvo polje podijelite u grupe. Dijaloški okvir 'Dodjela grupa' nudi serpentinsku, sekvencijalnu i nasumičnu distribuciju. Veličine grupa automatski se uravnotežuju.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Tijek",
          "content": "WAM se odvija u fazama: raspodjela u skupine → turniri svatko sa svakim unutar skupina (cijeli raspored odjednom) → po želji faza na ispadanje → konačni poredak. Ispadanje je zasebna faza s vlastitim parovima, rezultatima i karticom ljestvice."
        },
        {
          "title": "Poredak po skupinama",
          "content": "Svaka skupina ima svoju tablicu poretka s bodovima i dodatnim kriterijima. Stranica javnog turnira prikazuje sve grupne tablice jednu pored druge, a konačni poredak ih spaja prema konfiguriranim pravilima."
        },
        {
          "title": "Nokaut faza u WAM-u",
          "content": "Kad se odigraju kola u skupinama, pretvorite WAM u nokaut turnir na pregledu; neodigrana kola u skupinama brišu se nakon vaše potvrde. Iz svake skupine prolazi isti broj igrača (najviše onoliko koliko najmanja skupina ima aktivnih igrača), najprije pobjednici skupina, raspoređeni unakrsno po skupinama: s dvije skupine A1 igra protiv B2, a B1 protiv A2. S parnim brojem skupina dva igrača iz iste skupine nikad se ne susreću u prvom nokaut kolu, s neparnim se to može dogoditi. Ždrijeb se slaže kao za svaki nokaut (jednostruka ili dvostruka eliminacija); ostali igrači rangiraju se u konačnom poretku prema mjestu u skupini."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Nokaut turniri",
      "icon": "🥇",
      "items": [
        {
          "title": "Nositelji & generiranje turnirskog stabla",
          "content": "Za knockout turnir odabirete metodu postavljanja (po rejtingu, nasumično ili ručno). Turnirsko stablo se generira odatle — za polja koja nisu power-of-dva, isključenja se stavljaju u 1. rundu. Nokaut tim (KNOCKOUT_TEAM) je također podržan.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Napredovanje",
          "content": "Nakon svakog kruga pobjednici automatski napreduju u sljedeći niz krugova. Za Knockout Team, timski rezultat (zbroj ploča ili meč bodova, ovisno o konfiguraciji) pokreće napredovanje."
        },
        {
          "title": "Meč za treće mjesto",
          "content": "Može se omogućiti doigravanje za treće mjesto između gubitnika u polufinalu. Paruje se paralelno s finalom i uračunava se u konačni poredak.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Suradnici & Dozvole",
      "icon": "🤝",
      "items": [
        {
          "title": "Pozivanje suradnika",
          "content": "Možete pozvati druge suce kao suradnike na svom turniru. Zaslon za postavljanje prikazuje popis suradnika sa značkama uloga. Pretraživanje podržava paginaciju tako da su svi suci dostupni čak i u većim savezima.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Dozvola PUNA",
          "content": "S POTPUNIM dopuštenjem suradnik može učiniti sve što vi možete: promijeniti postavke turnira, konfigurirati dodatne kriterije, pozvati daljnje suradnike.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Dozvola OPERACIJE",
          "content": "OPERATIONS omogućuje suradniku vođenje turnira uživo — generiranje rundi, unos rezultata, dodavanje igrača, upravljanje registracijama, pokretanje prijave — bez mijenjanja temeljnih postavki turnira. Idealno za pomoćne suce na dan turnira.",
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
          "content": "Datoteka turnira (.SWT) kako je SwissChess sprema u mapu turnira — ne datoteka .SWK, .TMP ili .BAK. Sigurnosna kopija kola (.R01, .R02, …) radi ako se preimenuje u .SWT. Pojedinačni turniri po švicarskom i kružnom sustavu, momčadski turniri po švicarskom i kružnom sustavu; nema nokaut datoteka; najviše 2 MiB. Datoteke SwissChessa 8 su poznate; datoteka drugačijeg rasporeda se odbija uz objašnjenje (šta je pronađeno, gdje — kolo, ploča, igrač —, koja se datoteka očekuje i što učiniti), nikad se ne čita pogrešno.",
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
          "content": "Odbijeno (ništa se ne mijenja, poruka navodi redove): dva igrača istog imena bez FIDE ID-a, PKZ-a ili datuma rođenja, isti ID dvaput, dvije momčadi istog naziva, datoteka druge vrste (pojedinačna umjesto momčadske, drugi broj ploča), nokaut, WAM ili turnir s više faza. Pita se (potvrda jednom): prvo ažuriranje turnira koji nije stvoren iz datoteke, završen turnir, datoteka u kojoj je prepoznato malo igrača, datoteka starija od onoga što je ovdje uneseno te uklanjanje igrača s računom, registracijom ili potvrdom dolaska. Savjet: dajte igračima FIDE ID, PKZ ili datum rođenja u SwissChessu — tada ih svako učitavanje sigurno prepoznaje.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Napravite turnir iz TRF-a",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF uvoz",
          "content": "Dijalog za uvoz TRF-a omogućuje vam stvaranje kompletnog turnira iz FIDE TRF-a (Datoteka izvješća o turniru) — uključujući igrače, runde, parove i rezultate. Korisno za nastavak turnira započetog u drugom alatu ili za uvoz arhivskog turnira za analizu. SwissChess .SWT datoteke mogu se uvesti i izravno putem 'Uvezi SWT' na stranici turnira: pojedinačni i momčadski turniri po švicarskom i kružnom sustavu (datoteka WAM skupine uvozi se kao kružni turnir), bez nokaut datoteka; postavke dodatnih kriterija ne preuzimaju se iz datoteke, a bodovanje momčadi čita se iz datoteke kada ga ona prikazuje, inače se pretpostavljaju meč-bodovi 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Status izveden iz kola",
          "content": "Uvezeni turniri sada dobivaju ispravan status umjesto uvijek 'SETUP': sve runde odigrane → DOVRŠENE, neke → IN_PROGRESS, ništa → SETUP. Ako završeni turnir nema datum završetka, popunjava se od datuma početka — inače bi završeni događaji uvezeni TRF-om tiho nestali s javnog mjesta.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Njemački format datuma (DD.MM.GGGG)",
          "content": "Uvoznik sada također prepoznaje njemački isprekidani format 'DD.MM.GGGG' koji koristi Swiss-Chess u svojim TRF datotekama — ne samo ISO datume.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Javni profil suca",
      "icon": "🪪",
      "items": [
        {
          "title": "Stranica profila /public/arbiters/…",
          "content": "Opcionalno postavite javni profil suca: filtrirani, paginirani popis turnira koje ste vodili, statistika, brendiranje i društvene veze. Vidljivost je prema zadanim postavkama privatna — namjerno se uključujete iz /account/profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Preuzmite TRF pseudonime",
          "content": "TRF uvozi prikupljaju imena glavnih sudaca kao unose ArbiterAlias — svaka varijanta velikih i malih slova. Zatražite pseudonime na svom profilu i svi odgovarajući turniri se prikupljaju pod vašim identitetom.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Privremene stranice za nepreuzeta imena",
          "content": "Pseudonimi koji nisu zatraženi i dalje dobivaju laganu javnu stranicu s CTA-om 'Potraži profil', tako da sustav ostaje pregledan čak i prije nego što su profili aktivno postavljeni."
        },
        {
          "title": "Postavke profila (/account/profile)",
          "content": "/account/profile je mjesto gdje upravljate vidljivošću, pseudonimom, identitetom, robnom markom (logotip, boja akcenta), društvenim vezama i popisom svojih ArbiterAliasa. Kratki nazivi su jedinstveni — sukobi se pojavljuju kao 409 'slugTaken'."
        },
        {
          "title": "Javni API-ji & Feedovi",
          "content": "Svaki sudac izlaže javne API-je (turniri, statistike) plus iCal i RSS feedove, spremne za ugradnju na klupske stranice ili pretplatu na kalendare.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Opasna zona (Reset & Brisanje)",
      "icon": "💣",
      "items": [
        {
          "title": "Tko smije što",
          "content": "Reset i Delete nalaze se na dnu /edit stranice i vidljivi su samo VLASNIKU — suradnici s FULL ih ne mogu pokrenuti. Obje radnje zahtijevaju točno upisivanje kratkog naziva; poslužitelj ponovno provjerava kratki naziv prije mutacije.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Poništavanje: brisanje odigranog",
          "content": "Reset prvo piše automatsku sigurnosnu kopiju, a zatim transakcijski ispušta sve runde (kaskadno uparivanje, uparivanje ploča, isključenja, slanje rezultata), zabranjene parove, registracije, prijave i tokene magične veze. Igrači, timovi, članovi i svaka konfiguracijska tablica se čuvaju. Status se vraća na SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Brisanje: Obrišite sve",
          "content": "Brisanje u potpunosti uklanja turnir. Prije nego što možete potvrditi, morate preuzeti JSON sigurnosnu kopiju — TournamentBackup ostaje izvan turnira i inače bi se kaskadno povezao s njim. Dijaloški okvir prikazuje konkretan sažetak utjecaja ('7 rundi, 224 igre, 64 igrača bit će izbrisano').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Upozorenje: automatsko sigurnosno kopiranje isključeno",
          "content": "Ako je automatsko sigurnosno kopiranje onemogućeno, dijaloški okvir Reset to izričito poziva — i dalje možete nastaviti, ali izbor je svjestan."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Turniri u više faza: izrada faza",
      "icon": "🔗",
      "items": [
        {
          "title": "Što je faza?",
          "content": "Turnir se može sastojati od nekoliko uzastopnih faza — na primjer švicarske kvalifikacije nakon kojih slijedi nokaut finale. Ostaje jedan turnir s jednim javnim obraćanjem; runde, uparivanja i poredak vise izvan svoje faze. To ne utječe na klasične turnire: interno imaju točno jednu fazu. Moguće je do osam faza.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Izrada faza u čarobnjaku",
          "content": "Korak tipa čarobnjaka nudi karticu 'Multi-stage'. Tada se pojavljuje graditelj faze: jedna kartica po fazi s imenom, sustavom, brojem rundi i sklopivim konfiguracijskim blokom, koji se može preuređivati povlačenjem i ispuštanjem. Svaka karta osim posljednje nosi prijelaznu traku; posljednji je označen kao konačni poredak.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Predlošci",
          "content": "Tri predloška popunjavaju alat za izradu jednim klikom: 'Kvalifikacije + finale' (Švicarska kao kvalifikacija, zatim nokaut), 'Grupe + nokaut' (skupine koje se igraju u krugu, vodeći u skupinama napreduju u nokaut) i 'Turnir za plasman' (Švicarska, zatim skupina koja igra za svako mjesto). Nakon toga sve ostaje za uređivanje.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Pomoćnik za prijedloge",
          "content": "Unesite očekivani broj igrača ili timova — po izboru dostupne runde kao proračun — i pomoćnik će predložiti odgovarajuće podjele, npr. 'x švicarskih rundi, zatim nokaut s gornjim n'. 'Primijeni' pretvara prijedlog u faze; 'Odbaci' ga odbacuje."
        },
        {
          "title": "Sustavi po fazi",
          "content": "Za svaku fazu: švicarski sustav, svatko sa svakim (po izboru podijeljen u 2 do 26 skupina, po izboru dvokružno), nokaut, ždrijeb za plasman te ekipne varijante: ekipni švicarski, ekipni svatko sa svakim i ekipni nokaut. Pravila: ekipne i pojedinačne faze ne smiju izravno slijediti jedna drugu, ždrijeb za plasman ne može biti prva faza i zasad je samo za pojedinačne turnire. WAM se ovdje ne nudi: WAM turnir dobiva nokaut fazu tako da ga nakon kola u skupinama pretvorite u nokaut turnir (vidi WAM turniri).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Pravilo prijelaza po fazi",
          "content": "Svaka faza osim posljednje treba pravilo prijelaza: koliko ih prolazi ('najboljih K', najmanje 2, ili 'najboljih K po skupini', najmanje 1 po skupini) i kako se raspoređuju u sljedećoj fazi — 'zadrži plasman', 'ukrsti skupine (zmija)', 'fiksna karta nositelja' ili 'ručno pri zatvaranju'. Faza podijeljena u skupine mora koristiti 'najboljih K po skupini'. Nokaut faza prima bilo koji broj prolaznika: najbolji nositelji dobivaju slobodna kola do sljedeće potencije broja dva. Samo ždrijeb za plasman postavljen na 'odbij i prijavi' traži potenciju broja dva — osim kod pravila za izjednačenje 'prolaze svi izjednačeni'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Faze su zaključane čim postoji 1. kolo",
          "content": "Faze se mogu stvarati, mijenjati redoslijed i brisati dok je turnir u fazi postavljanja i nije generirana runda; nakon toga se raspored faza zaključava. Sustav uparivanja faze u svakom je slučaju nepromjenjiv, a posljednja preostala faza ne može se izbrisati. Graditelj kontinuirano provjerava i označava probleme na kartici koja ih uzrokuje.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Turniri u više faza: Prijelazi & Konačni poredak",
      "icon": "🏁",
      "items": [
        {
          "title": "Prikaz koraka faza",
          "content": "Stranica s parovima prikazuje stepera sa svakom fazom, njegov status (na čekanju, aktivno, završeno), broj odigranih rundi i značku doigravanja gdje je primjenjivo. Runde se generiraju samo u aktivnoj fazi; kontrole generiranja skrivene su na karticama drugih faza."
        },
        {
          "title": "Potvrđivanje kvalifikacija",
          "content": "Nakon što se faza odigra, pojavljuje se 'Zatvori fazu → pregled napredovanja'. Dijaloški okvir prikazuje tablicu s graničnom linijom, kvalifikacijama i eliminiranim sudionicima, dodatnim kriterijem koji je odlučio, plus nositeljima u sljedećoj fazi ili grupi prvog kola. Tek nakon 'Potvrdi napredovanje' može se generirati sljedeći krug. Ako se poredak promijeni u međuvremenu, pregled se ponovno učitava i treba ga ponovo potvrditi.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Izjednačenja na granici prolaska",
          "content": "Tri konfigurabilna pravila: 'odlučuje dodatni kriterij' (zadano — ako je i svaki dodatni kriterij jednak, sami birate kvalifikacije), 'doigravanje' (umetnuta je faza doigravanja) i 'svi izjednačeni sudionici napreduju' (turnirsko stablo dopunjuje se slobodnim kolima do sljedeće snage broja dva). Povučeni sudionici nikada ne napreduju; sljedeći aktivni sudionici pomiču se prema gore i dijaloški okvir to kaže.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Faze doigravanja",
          "content": "Doigravanje između točno dva sudionika generira se kao nokaut faza i stoga pada u konfigurirani lanac doigravanja nokauta ako je neriješeno; tri ili više sudionika igraju jednu rundu. Kvalifikacije koje su već riješene odmah se upisuju u sljedeću fazu, a pobjednici doigravanja dodaju se kasnije. Ako je nekoliko skupina istodobno vezano na vlastitoj granici, moguć je samo ručni odabir; ekipno doigravanje radi s točno dva tima.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Ručni odabir, ponovno otvaranje, revizijski trag",
          "content": "Također možete postaviti kvalifikatore ručno u dijalogu; odabir koji odstupa od izračunatog redoslijeda još jednom se potvrđuje i bilježi s vašim imenom. 'Ponovno otvaranje faze' poništava zatvaranje — potvrđeni kvalifikaciji se odbacuju i sljedeća faza gubi svoj popis. To funkcionira samo dok sljedeća faza (ili umetnuto doigravanje) još nema krugova. Obje radnje pojavljuju se u zapisniku aktivnosti kao 'faza zatvorena' / 'faza ponovno otvorena'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Kolo za plasman",
          "content": "Stablo za plasman igra se za svako mjesto umjesto samo za pobjednika: gubitnici nastavljaju igrati za niža mjesta, runde su označene kao \"runda za plasman n\", a pojedinačni mečevi čitaju se kao \"meč za 5. mjesto\". Potrebno mu je polje snage dvojke — u alatu za izgradnju birate između 'dopuni slobodnim kolima' i 'odbaci i prijavi'. Slobodna kola dobivaju prvi nositelji."
        },
        {
          "title": "Prikazi faza, konačni poredak & izvoz",
          "content": "Stranica javnog turnira, uparivanja i križna tablica dobivaju traku s karticama faze; nokaut faza prikazuje turnirsko stablo umjesto križne tablice. Nakon što završi posljednja faza, kartica 'Konačni poredak' spaja sve faze: onaj tko ima daljnje rangove ispred svih koji su ranije eliminirani. Izvoz programa Excel piše jedan list po fazi plus ukupni list (s bannerom djelomičnog poretka dok turnir još traje). TRF16 može sadržavati samo jednu fazu po datoteci, tako da pregled turnira prikazuje jedan TRF gumb po stadiju koji se može izvoziti (samo stadij u Švicarskoj i kružni turnir — bez faza nokauta, plasmana ili doigravanja). Nasuprot tome, DWZ izvoz pokriva cijeli turnir u svim fazama.",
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
      "title": "Varijante nokauta: dvostruka eliminacija & doigravanje",
      "icon": "🌳",
      "items": [
        {
          "title": "Jednostruka i dvostruka eliminacija",
          "content": "Pod 'Postavke nokauta' odabirete format niza: jednostruka ili dvostruka eliminacija. U dvostrukoj eliminaciji gubitnik iz skupine pobjednika pada u skupinu gubitnika i ispada tek nakon drugog poraza; gubitnici runde pobjednika sastaju se s pobjednicima iste runde gubitnika tako da nema trenutnog revanša. Dvostruka eliminacija još nije dostupna za momčadske nokaute — postavka se može spremiti, ali se generiranje 1. runde tada odbija.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Način velikog finala",
          "content": "Samo dvostruka eliminacija: uz 'jedno finale (bez resetiranja)' pobjednik velikog finala osvaja turnir čak i kada dolazi iz grupe gubitnika. S 'bracket reset (fair duplo finale)' jedna igra resetiranja je zakazana ako igrač gubitničke grupe pobijedi u prvom velikom finalu — tada obojica imaju točno jedan poraz. Izvučeno veliko finale uvijek se mora odlučiti ručno.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Način doigravanja za neriješene mečeve",
          "content": "Četiri načina: 'ručno' (sudac bira pobjednika), 'samo armageddon', 'blitz doigravanje → armageddon' i 'FIDE lanac: brzo → blitz → armageddon'. Rapid i blitz faze su po dvije igre, a Armageddon je jedna. Armagedon je asimetričan: bijeli mora pobijediti, remi se računa kao pobjeda crnog — zbog čega lanac uvijek završava tamo. Tempo igre za rapid, blitz i armageddon (bijeli/crni) konfigurirane su zajedno.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Kako teče kolo doigravanja",
          "content": "Kada generirate sljedeću rundu, sustav stvara zasebno kolo doigravanja samo za neriješene mečeve — koje sadrži samo te parove i označeno je vrstom (doigravanje u ubrzanom, doigravanje u blicu, armagedon). Odigrajte tu rundu, a zatim ponovno generirajte sljedeću rundu. Za timove, brzo i brzo ponavljanje svih ploča dok je Armageddon samo ploča 1, s neriješenim izgledima za gostujuću momčad."
        },
        {
          "title": "Ručno rješavanje neriješenih mečeva",
          "content": "U 'ručnom' načinu rada — ili kada se lanac iscrpi — sustav javlja da je barem jedan meč završio neriješeno. Dijaloški okvir 'Riješi neriješene nokaut mečeve' omogućuje vam odabir pobjednika po meču i generiranje sljedeće runde iz njega. Odluka se revidira i može se prebrisati ponovnim odabirom."
        },
        {
          "title": "Što se zaključava nakon 1. kola",
          "content": "Čim se uparuje 1. runda, zaključavaju se format niza, broj partija po meču i način postavljanja (HTTP 409); način doigravanja i njegov tempo igre mogu se uređivati. Uređivač ručnog postavljanja povuci i ispuštaj dostupan je samo za pojedinačne nokaute s metodom postavljanja 'ručno' i prije prve runde. Unutar višefaznog niza, nokaut faza postavlja svoje kvalifikante iz tranzicije, tako da se metoda postavljanja turnira tamo ne primjenjuje.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Prikazi i oznake kola",
          "content": "Na stranici za uparivanje možete se prebacivati između turnirskog stabla i popisa kola; u dvostrukoj eliminaciji skupina pobjednika, skupina gubitnika i veliko finale prikazuju se odvojeno. Javna skupina nalazi se na /public/tournaments/<slug>/bracket. Izvedene su oznake kola: finale, polufinale, četvrtfinale, inače 'runda od 16/32/…', plus 'gubitnici R n', 'veliko finale', 'veliko finale (reset)' i 'meč za 3. mjesto'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lista, pregled & datoteka izvješća",
      "icon": "🧾",
      "items": [
        {
          "title": "Odakle dolazi DWZ lista",
          "content": "DWZ lista se ne učitava, već se automatski sinkronizira putem REST sučelja rejting portala njemačkog saveza. Na /rating-listama pojavljuje se DWZ lista sa svojim razdobljem valjanosti, brojem igrača i datumom uvoza; tamošnji gumbi za učitavanje i ponovnu sinkronizaciju odnose se samo na FIDE liste.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Dnevna sinkronizacija",
          "content": "DWZ sinkronizacija se pokreće svakodnevno u 03:00 i pri pokretanju poslužitelja ako je postojeći popis stariji od sedam dana. Ako se podaci rejting portala nisu promijenili od posljednjeg uvoza, uvoz se preskače — popis koji izgleda 'nije ažuriran' obično je ispravan, a ne pokvaren. Prisilni ponovni uvoz dostupan je samo putem okidača administratorskog posla. Svako pokretanje proizvodi unos posla; DWZ i FIDE uvozi međusobno se zaključavaju tako da poslužitelj nikada ne prenosi dva velika uvoza odjednom.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "DWZ pregled unutar turnira",
          "content": "Stupac 'DWZ pregled' procjenjuje novi DWZ nakon svake runde u skladu s njemačkim pravilima obračuna (koeficijent razvoja s mladim ubrzanjem ispod 20 i kočenjem ispod DWZ 1300 na negativnom rezultatu). Partije bez borbe i slobodna kola se zanemaruju. Igrači bez rejtinga dobivaju prvi DWZ tek nakon najmanje pet partija protiv protivnika s rejtingom. Osnova je rejting zamrznut na početku turnira. Pregled je izričito neslužbeni — mjerodavan je obračun saveza.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ indeks je važan",
          "content": "DWZ se prikazuje kao 'rejting - indeks' (npr. 1900 - 65). Indeks ograničava koliko se rejting može pomaknuti i automatski dolazi s DWZ liste. Za ručno unesenog igrača bez indeksa, pregled koristi ograničenje za etablirane igrače, a ne vrlo usko ograničenje za početnike. DWZ od 0 znači 'bez nacionalnog rejtinga' — članovi federacije bez DWZ-a se tako pojavljuju na popisu."
        },
        {
          "title": "Izrada datoteke DWZ izvješća",
          "content": "'Izvezi DWZ' na pregledu turnira stvara XML datoteku za portal za obračun (shema DSB_DWZ_TournamentReport 2.5), za svaku vrstu turnira. Uključene su samo završene runde; kola doigravanja nokauta (rapid, blitz, armageddon) su isključene, dok su faze doigravanja uključene. Timski događaji bilježe se od ploče do ploče kao pojedinačne igre. Identifikator turnira ostaje stabilan tijekom ponovljenih izvoza tako da se ispravci mogu uskladiti.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Što je potrebno za izvoz",
          "content": "Ako nedostaju obavezni podaci, izvoz se prekida s konkretnim popisom nedostataka umjesto da se proizvede neupotrebljiva datoteka: mjesto, tempo igre, datum početka, valjan broj rundi, najmanje dva sudionika, najmanje jedna partija koja ulazi u obračun, plus godina rođenja i jedinstveni početni rang za svakog igrača. Poruka imenuje dotične igrače — ispunite podatke i ponovno izvezite.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Pretraga igrača javne federacije",
          "content": "Pretraživanje DWZ liste također radi bez prijave (samoregistracija, pretraživanje igrača): najmanje dva znaka, ograničeno na 30 zahtjeva po IP-u u minuti. Igrač saveza ima jedan zapis po klubu — aktivni je mjerodavan i određuje prikazani klub."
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
          "content": "Novi turniri kreiraju se na /tournaments/new u pet koraka: tip, osnove, format & rundi, bodovanje & rejting, pregled & kreiranje. Odabirom kartice \"Višefazni\" na koraku tipa dodaje se korak s fazama. Korak pregleda pokazuje točno što će biti spremljeno.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Prijedlog broja kola",
          "content": "Unesite očekivani broj igrača i čarobnjak će predložiti brojanje rundi (npr. 5 rundi do 8 igrača, 7 do 32, 9 do 64). Brojka je savjetodavna i ne pohranjuje se. Za kružne turnire i knockout turnire broj rundi ionako se izvodi iz popisa igrača."
        },
        {
          "title": "Stručni način rada",
          "content": "'Prebaci na stručni način rada' otvara /tournaments/new/expert s istim oblikom kao i postavke turnira — svaka kartica na jednom zaslonu, bez navođenja korak po korak. Sprema istim putem, pa je rezultat identičan.",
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
          "content": "Kartica 'Emitiranje' mjesto je gdje postavljate izvor uživo: 'PGN URL' (stalno ažurirana PGN datoteka koju objavljuje DGT LiveChess, LiveChess Cloud ili Lichess prijenosi), 'PGN upload' (datoteka do 2 MB; ponovno učitavanje zamjenjuje prethodne igre) ili 'DGT LiveChess' (izravna veza s LiveChess poslužiteljem na mreži mjesta, s 'testom' gumb za povezivanje). Interval prozivanja je konfigurabilan.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relej za cloud instalacije",
          "content": "Ako OpenPairing radi u oblaku, ne može doći do mreže mjesta. U tom slučaju pokrenite skriptu prijenosa u paketu (scripts/broadcast-relay.ts) na turnirskom prijenosnom računalu s LiveChess adresom, URL-om za unos i tokenom prikazanim kada je izvor kreiran; gura igre prema van.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Pridruživanje partija parovima",
          "content": "Igre se spajaju s parovima ovim redoslijedom: ručno mapiranje, zatim broj ploče iz PGN-a (s podesivim pomakom broja ploče) i na kraju podudaranje naziva. Ako ostane dvosmislena, igra se označava kao neusklađena i nikad nije pogodena — sami je dodjeljujete u dijaloškom okviru.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Rezultati iz prijenosa",
          "content": "Opcionalno emitiranje može predložiti rezultate. Prijedlozi slijeću u isti red kao i podnesci igrača i nikada se ne primjenjuju automatski — odobrenje ostaje s vama.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Javna stranica partija",
          "content": "Gledatelji gledaju ploče na /public/tournaments/<slug>/games: dijagram, satove, rezultate i preglednik igre za prolaz kroz poteze; igre uživo prvo se sortiraju i stranica se sama osvježava. PGN runde ili cijelog turnira može se preuzeti. Partije Chess960 ispravno su analizirane.",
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
          "title": "Banner & galerija fotografija",
          "content": "Kartica 'Mediji' je mjesto na koje učitavate banner za vrh stranice javnog turnira i do 20 galerijskih fotografija (svaka 5 MB, JPEG/PNG/WebP; mijenja se veličina na strani poslužitelja i pohranjuju se kao WebP). Promijenite njihov redoslijed povlačenjem; naslovi nisu obavezni.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Odobravanje fotografija igrača",
          "content": "Igrači mogu dati svoje fotografije putem portala. Pojavljuju se tek nakon vašeg odobrenja pod 'čekaju odobrenje'; samo odobrene galerijske slike su uvijek javne. Opisi su lišeni HTML-a na strani poslužitelja.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Opis turnira",
          "content": "Kartica 'Opis' sadrži uređivač obogaćenog teksta (naslovi, popisi, citati, poveznice, tablice) za turnirski tekst u slobodnom obliku prikazan na javnoj stranici. Tekst se može održavati na njemačkom i engleskom jeziku."
        },
        {
          "title": "Uvoz postojeće najave",
          "content": "Umjesto ponovnog upisivanja, prenesite postojeću najavu kao.docx,.odt,.pdf ili.rtf (maks. 10 MB). Tekst se pretvara i ostaje u uređivaču; slike se ne prenose. Provjerite prije spremanja — uvoz zamjenjuje trenutni tekst.",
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
          "title": "Povijest turnira",
          "content": "Kartica 'Aktivnost' bilježi svaku promjenu na turniru — od stvaranja parova preko ispravaka rezultata do zatvaranja faze. Filtrirajte po ozbiljnosti (info, obavijest, kritično), akteru (sudac, sustav, igrač na portalu), entitetu i vremenskom rasponu; svaki se unos proširuje u usporedbu prije/poslije. Vlasnik može izvesti zapisnik kao CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Javna povijest",
          "content": "Podskup događaja također se pojavljuje na /public/tournaments/<slug>/activity. Osobna polja (e-mail, telefon, datum rođenja, adresa, članski i FIDE brojevi) su uklonjena, a interni događaji u potpunosti ostaju privatni.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Sporovi oko rezultata",
          "content": "Kada igrač ospori potvrđeni rezultat, stvara se spor. /tournaments/<id>/disputes navodi svaki slučaj s krugom, igračima, prijavljenim rezultatom, razlogom i statusom (na čekanju, riješeno, odbijeno). Stranica trenutno nije povezana s trake kartica i otvara se preko svoje adrese. Rješavanje spora može dovesti do ispravljenog rezultata — on se upisuje natrag u uparivanje, rezultat na ploči i rezultat runde, te se revidira.",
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
          "title": "Automatske točke vraćanja",
          "content": "Prije rizičnih operacija sustav sam pravi sigurnosnu kopiju. Okidač je naveden pored: generiranje uparivanja, ponovno generirano uparivanje, uređeno uparivanje, nadjačavanje rezultata, brisanje kruga, skupni uvoz igrača, konverzija tipa, prije vraćanja — plus 'ručno' za bodove koje sami stvorite.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Obnavljanje i preuzimanje",
          "content": "U kartici 'Sigurnosne kopije' svaka se točka može preuzeti, izbrisati ili vratiti. Vraćanje zamjenjuje sve trenutne podatke turnira podacima iz sigurnosne kopije — dijaloški okvir navodi da se to ne može poništiti, a prvo se automatski preuzima točka 'prije vraćanja'."
        },
        {
          "title": "Stvaranje turnira iz datoteke sigurnosne kopije",
          "content": "Popis turnira nudi 'Uvoz sigurnosne kopije': datoteka JSON sigurnosne kopije postaje novi turnir — korisno za preuzimanje turnira iz druge instalacije ili ponovno omogućavanje čitanja arhiviranog događaja.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Uvoz s TRF URL-a",
          "content": "'Uvoz s URL-a' dohvaća FIDE TRF datoteku izravno s javne adrese (npr. Lichess Swiss TRF izvoz ili poveznicu koju su proizveli SwissChess, JaVaFo ili bbpPairings) i stvara novi turnir s igračima, rundama i rezultatima. Prihvaćaju se samo TRF datoteke; interne adrese su blokirane, a veličina i trajanje ograničeni.",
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
          "title": "Uključivanje i odabir načina rada",
          "content": "Prekidač 'Chess960 (Fischer Random)' čini da svaka partija počinje s neriješene pozicije; uparivanje, boje i rejting su nepromijenjeni. Način rada na poziciji odlučuje koliko često se nova pozicija izvlači: jedna pozicija za cijeli turnir, jedna po rundi (uobičajeni izbor) ili jedna po igri/ploči.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Brojevi pozicija",
          "content": "Položaji su identificirani njihovim Scharnaglovim brojevima od 0 do 959; broj 518 je klasična početna pozicija. Za način 'jedna pozicija za cijeli turnir' možete prikvačiti fiksni broj; ostavljajući polje praznim izvlači nasumično kada se generira 1. krug."
        },
        {
          "title": "Mijenjanje i ponovno izvlačenje",
          "content": "'Promijeni poziciju' omogućuje vam da postavite drugi broj za rundu ili jednu partiju, unesete valjani Chess960 FEN, ponovno izvlačenje ili ponovno izvlačenje svake partije runde; FEN se može kopirati za ploče i zaslone. Sam prekidač Chess960 zaključava se nakon što se 1. runda upari — pozicije po rundi ostaju promjenjive.",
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
          "title": "Čitanje turnira ostalih sudaca",
          "content": "Kao sudac možete čitati svaki turnir na platformi — pregled, igrače, timove, parove, poredak, izvješća i postavke kao površinu samo za pregled, plus TRF, DWZ i izvoz podataka u Excel. Područja s osobnim ili osjetljivim podacima ostaju skrivena: dnevnik aktivnosti, popis suradnika, sigurnosne kopije, registracije, prijave, mediji i sporovi. Ne možete ništa promijeniti - to zahtijeva vlasništvo ili suradnju.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Potvrda dolaska & QR",
          "content": "Kada je prijava omogućena, nadzorna ploča broji prijavljene, na čekanju i ukupan broj igrača te prikazuje metodu po unosu. 'Skeniraj QR kod' provjerava igrače putem kamere (kodovi su potpisani i potvrđeni na strani poslužitelja). 'Označi odsutne kao neaktivne' označava svakog igrača koji se nije prijavio kao neaktivnog odjednom, tako da nisu upareni.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Kontrolni popis prije uparivanja",
          "content": "Na stranici uparivanja, 'Kontrolni popis' otvara pregled po igraču s rezultatom, poviješću boja u svim rundama, prethodnim protivnicima uključujući njihove rezultate i statusom float (plutajući gore ili dolje). Ovo je klasična provjera prije objave uparivanja.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatsko popunjavanje rasporeda",
          "content": "U kartici 'Raspored', 'Automatsko popunjavanje' izvodi datum svakog kola iz datuma početka, vremena početka i intervala (dnevno, svaka 2 dana, tjedno ili slobodni broj sati). Pojedinačni datumi mogu se naknadno prebrisati; 'Očisti' poništava sve."
        },
        {
          "title": "Premještanje igrača u sestrinski turnir",
          "content": "Ako se netko registrirao u pogrešnom odjeljku, 'Premjesti' ga prebacuje na drugi turnir istog događaja. To funkcionira samo dok niti jedan turnir nije započeo rundu; početni poredak, dodjela ploče i zamrznuti startni rejting ponovno se izračunavaju u odredištu, a potez se revidira.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Provjere prije 1. kola & UX pomagala",
      "icon": "⚠️",
      "items": [
        {
          "title": "Upozorenje o sortiranju prije 1. kola",
          "content": "Prije uparivanja 1. runde, sustav provjerava jesu li sudionici razvrstani po rejtingu (i, za timove, redoslijed na ploči je točan). Ako nije, upozorenje navodi pogođene igrače ili ploče — a aktivira se i zvučni tost, tako da se znak ne gubi ako se dijaloški okvir propusti. Svejedno možete upariti ili prvo popraviti sortiranje.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Inline pomoć u postavkama",
          "content": "Konfiguracijski zasloni za dodatne kriterije, kategorije i nagrade sadrže kratka objašnjenja svakog pojma. Rijetko korištene opcije više ne zahtijevaju vraćanje na priručnik.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Dodatni kriteriji s dvije decimale",
          "content": "Vrijednosti dodatnih kriterija u poretku prikazuju se dosljedno s dva decimalna mjesta (npr. 12,50 umjesto 12,5). Time se izbjegava zabuna s točkama i usklađuje izlaz izvješća u stilu DSB-a."
        },
        {
          "title": "Registracija samo uz pozivnicu",
          "content": "U postavkama turnira možete označiti događaj kao samo za pozivnicu. Sustav generira tajni registracijski token; stranica za registraciju dostupna je samo putem URL-a tokena. Turnir ostaje javno vidljiv, ali je sudjelovanje kontrolirano.",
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
      "title": "Pregled administrativne ploče",
      "icon": "🛡️",
      "items": [
        {
          "title": "Pristup putem /admin",
          "content": "Korisnici s ulogom ADMIN ili SUPER_ADMIN dobivaju namjenski odjeljak pod /admin s tri kartice: Poslovi, Sustav i Korisnici. Uloge SUDAC, IGRAČ i GLEDATELJ ne mogu ući i preusmjeravaju se na /tournaments (ili /me za PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Uloge & dopuštenja",
          "content": "Pet uloga, od najnižeg do najvišeg pristupa: VIEWER (rezervirano za buduću ulogu samo za čitanje koju dodjeljuje sudac; ne može se dodijeliti u ovom izdanju). IGRAČ (vlastiti podaci igrača + pristup čitanju; može držati više povezanih redova igrača u ime djece ili polaznika). SUDAC (vlastiti turniri + prihvaćene suradnje). ADMIN (svi turniri/događaji/liste rejtinga, upravljanje korisnicima za uloge koje nisu administratorske razine). SUPER_ADMIN (sve iznad, plus promicanje drugih u administratorsku razinu, pristup /api/admin/system i destruktivni poslovi kao što je backup-purge). Samo postojeći SUPER_ADMIN može dodijeliti ADMIN ili SUPER_ADMIN.",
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
      "title": "Lažno predstavljanje",
      "icon": "🎭",
      "items": [
        {
          "title": "Prijavite se kao drugi korisnik",
          "content": "Na kartici Korisnici ADMIN može oponašati drugog korisnika — korisno za podršku i reproduciranje prijavljenih problema. Izvorni administrator ostaje povezan u pozadini.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner & Sigurnost",
          "content": "Dok je oponašanje aktivno, svaka stranica prikazuje banner s imenom oponašanog korisnika i izvornim imenom administratora. Banner se nalazi u normalnom tijeku dokumenta (nije ljepljiv), tako da se ne preklapa s navigacijskom trakom."
        },
        {
          "title": "Završetak prijave kao drugi korisnik",
          "content": "POST /api/auth/end-impersonation završava sesiju i vraća izvorni račun. Anonimni pozivatelji dobivaju 401, autentificirani pozivatelji bez aktivnog lažnog predstavljanja dobivaju 400 — čisti statusni kodovi za praćenje.",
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
          "title": "Popis & stvaranje korisnika",
          "content": "Kartica Korisnici navodi svaki račun s e-poštom, ulogom i datumom stvaranja. 'Stvori novu' odredbu korisniku s privremenom lozinkom — ta se lozinka prikazuje jednom."
        },
        {
          "title": "Promjena uloge",
          "content": "Klik mijenja ulogu korisnika. Administrator sustava za pokretanje zaštićen je od slučajnog degradiranja — ne može se degradirati na SUDA ili IGRAČA.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Ponovno postavljanje lozinke",
          "content": "'Poništi lozinku' generira novu privremenu lozinku za korisnika. Od korisnika se traži da ga promijeni prilikom sljedeće prijave."
        },
        {
          "title": "Izbriši korisnika",
          "content": "Kaskadno brisanje korisnika kroz njegove turnire prema shemi; to treba učiniti namjerno."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Poslovi & Ručni okidači",
      "icon": "⚙️",
      "items": [
        {
          "title": "Run Jobs",
          "content": "Na kartici Poslovi možete ručno pokrenuti tri pozadinska zadatka: DWZ sinkronizaciju (ponovni uvoz liste rejtinga), sigurnosnu kopiju baze podataka (PostgreSQL dump) i čišćenje sigurnosne kopije (brisanje starih sigurnosnih kopija po politici zadržavanja). Svaki početak bilježi JobRun red.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Izlaz uživo (SSE)",
          "content": "Dok posao izvodi svoje izlazne tokove u preglednik putem događaja poslanih s poslužitelja. Vidite napredak, pogreške i konačni status bez ponovnog učitavanja."
        },
        {
          "title": "Povijest poslova",
          "content": "JobRuns traju s vremenskim oznakama početka/završetka, trajanjem, izlaznim statusom i izlaznim isječkom. Upotrijebite povijest da provjerite, npr. je li sinoćnji backup cron doista uspio."
        },
        {
          "title": "DWZ prisilna ponovna sinkronizacija",
          "content": "Ručni DWZ okidač zanemaruje heuristiku predmemoriranja i potpuno ponovno uvozi DSB popis. Korisno kada zastarjeli podaci ostaju nakon promjene popisa.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Status sustava",
      "icon": "📈",
      "items": [
        {
          "title": "Baza podataka & migracije",
          "content": "Kartica Sustav ispituje DB vezu i prikazuje posljednju primijenjenu Prisma migraciju. Korisno za potvrdu da su svi pokrenuti podovi/spremnici na istoj shemi."
        },
        {
          "title": "Cron status",
          "content": "Za svaki ugrađeni cron (DWZ sinkronizacija, sigurnosna kopija, čišćenje sigurnosne kopije, dnevni sažetak) prikazuje se vremenska oznaka posljednjeg uspješnog pokretanja. Unos koji nedostaje znači da se posao nije pokrenuo ili je onemogućen."
        },
        {
          "title": "Varijable okoline",
          "content": "Kritične env varijable (DATABASE_URL, NEXTAUTH_URL, SMTP_*, ADMIN_NOTIFICATION_EMAIL, itd.) navedene su sa svojim statusom prisutnosti — vrijednosti NISU prikazane, samo 'postavljeno' / 'nedostaje'. Omogućuje vam da uočite praznine u konfiguraciji bez otkrivanja tajni.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informacije o vremenu izvođenja",
          "content": "Prikazuju se verzija čvora, vrijeme poslužitelja i ograničenje gomile čvora spremnika (1536 MB). Ograničenje je namjerno: prikazuje situacije nedostatka memorije prije nego što kernel OOM-killer prekine proces."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Obavijesti o neuspjehu",
      "icon": "📧",
      "items": [
        {
          "title": "Primatelj",
          "content": "Tko god je konfiguriran u ADMIN_NOTIFICATION_EMAIL, prima e-poštu o kritičnim incidentima. Ako nije postavljeno, upozorenja se tiho ispuštaju — postavite ga."
        },
        {
          "title": "Što pokreće upozorenje",
          "content": "Upozorenja se aktiviraju na: HTTP 5xx odgovore, nadzirane 4xx kodove (403/409/413), neuspjele uvoze (liste rejtinga, TRF), neuspjele sigurnosne kopije, neuhvaćene iznimke i OOM prekide.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplikacija",
          "content": "Identične pogreške spajaju se preko kliznog prozora (otisak prsta + kategorija) tako da oluja 5xx ne generira stotine e-poruka. Duljina prozora može se konfigurirati putem ADMIN_NOTIFICATION_DEDUP_MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "Zasebni Docker spremnik prati zapise spremnika aplikacije za uzorke OOM/prekida i šalje e-poruku administratoru čak i ako proces aplikacije više ne radi. Ostanite informirani o teškim sudarima.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Dnevni sažetak",
          "content": "Opcionalno, cron šalje dnevni sažetak svakog upozorenja u posljednja 24 sata — uključujući one potisnute deduplikacijom. Korisno za uočavanje stvari koje su proletjele ispod radara.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Imenici, rang-liste & dnevnik revizije",
      "icon": "🗂️",
      "items": [
        {
          "title": "Daljnje kartice administratora",
          "content": "Osim poslova, sustava i korisnika postoji kartica 'Klubovi' i — samo za SUPER_ADMIN — 'Dnevnik revizije'. Dnevnik revizije navodi korisničke događaje (stvoreni, ažurirani, promijenjene uloge, izbrisani, oponašani, poništavanje lozinke) i promjene postavki sustava s vremenskom oznakom, akterom i pogođenim računom, 50 unosa po stranici.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Obnova klupskog imenika i ljestvice",
          "content": "Javni klupski imenik i ljestvica igrača izvedeni su iz rejting lista i ponovno se izgrađuju nakon svakog uspješnog DWZ ili FIDE uvoza (vrste poslova 'obnova klupskog imenika' i 'ponovna izgradnja poretka'). Neuspješna ponovna izgradnja ostavlja sam uvoz valjanim; ponovna izgradnja se također može pokrenuti ručno, a sve što nedostaje nadoknađuje se pri pokretanju poslužitelja.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Koordinate kluba",
          "content": "Kartica 'Klubovi' mjesto je gdje se održavaju koordinate za kartu kluba; skupni imenik mjesta automatski popunjava lokacije koje nedostaju. Klubovi koji se više ne pojavljuju ni na jednom popisu nuliraju se umjesto da se brišu, tako da se koordinate koje su jednom unesene ostaju sačuvane.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Uvoz rejting-liste (idempotentan)",
      "icon": "🔁",
      "items": [
        {
          "title": "Nastavi nakon djelomičnog neuspjeha",
          "content": "Ako se uvoz liste rejtinga prekine na pola puta (npr. štucanje mreže), sljedeće pokretanje nastavlja se od mjesta gdje je stalo, umjesto da se počne ispočetka. Implementirano putem djelomičnih jedinstvenih indeksa (pkz za DWZ, fideId za FIDE) i skipDuplicates."
        },
        {
          "title": "Atomska zamjena",
          "content": "Ponovno učitavanje popisa ne briše prvo staru tablicu — pretraživanje ostaje dostupno tijekom uvoza. Tek na kraju sustav se automatski prebacuje na novi popis, tako da nema praznog prozora za pretraživanje.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Djelomični podaci skriveni",
          "content": "Uvoz koji još nije dovršen nije izložen javnoj pretrazi. Igrači nikada ne vide 'napola učitanu' listu tijekom uvoza."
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
          "title": "Što nudi MCP poslužitelj",
          "content": "OpenPairing pokreće Model Context Protocol poslužitelj na /api/mcp (Streamable HTTP), tako da AI asistenti kao što je Claude mogu izravno pregledavati šahovske podatke. Za javne alate nije potreban račun: objavljeni turniri s poretkom, sparivanjima, križnim tablicama, KO kosturima, rasporedima i PGN zapisima partija, pretraživanje DWZ/FIDE igrača i povijest rejtinga, klubovi, rang-liste i stari DWZ arhiv.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Konfiguracijska datoteka za HTTP klijente",
          "content": "Klijentima koji prihvaćaju udaljene MCP poslužitelje u mcpServers JSON konfiguraciji (na primjer Cursor) potreban je samo ovaj unos, bez računa. U Claude Desktop ili na claude.ai umjesto toga dodajte gornju adresu kao prilagođeni konektor (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (naredbeni redak)",
          "content": "Pokrenite ovu naredbu u svom projektu kako biste registrirali poslužitelj u Claude Code; dodajte --scope user da bude dostupan u svim projektima. Unutar Claude Code, /mcp pokazuje radi li veza.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klijenti samo sa stdio",
          "content": "Klijenti koji mogu pokretati samo lokalne programe (stdio), poput claude_desktop_config.json u Claude Desktop, povezuju se preko mosta mcp-remote. Za njega je potreban Node.js; npx ga preuzima pri prvom pokretanju.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Suci i administratori: osobni API token",
          "content": "S osobnim API tokenom, poslanim kao Authorization zaglavlje, suci i administratori dobivaju cijeli katalog: postavljanje turnira, igrači, kola, rezultati, izvozi i administracija. Token može ono što vaša uloga dopušta, samo čitanje ili čitanje i pisanje; nepovratne radnje poput brisanja ili resetiranja dodatno zahtijevaju zasebnu oznaku 'Allow destructive actions' (dopusti destruktivne radnje). Dodajte ?profile=lean (90 alata), core (154, zadano) ili full (187) u URL kako biste odabrali skup alata.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Izradite API token", "url": API_TOKENS_URL }
        },
        {
          "title": "Token u Claude Code i stdio klijentima",
          "content": "U Claude Code proslijedite token pomoću --header, kako je prikazano. Za mcp-remote dodajte \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" u args i postavite OPENPAIRING_AUTH na \"Bearer opk_…\" pod env, čime token ostaje izvan popisa procesa.",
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
          "title": "Imenici",
          "content": "src/app/ (Next.js App Router), src/lib/ (poslovna logika), src/components/ (UI), prisma/ (shema, migracije, seed), e2e/ (Playwright testovi + fixtures), bin/ (eksterne binarne datoteke za uparivanje). Pseudonim puta '@/' pokazuje na 'src/'."
        },
        {
          "title": "Pročitajte CLAUDE.md & AGENTS.md",
          "content": "Obje datoteke u korijenskom spremištu pokrivaju pravila projekta. Oni označavaju da Next.js 16 ima prijelomne promjene — konzultirajte node_modules/next/dist/docs/ prije pisanja novog okvirnog koda."
        },
        {
          "title": "Tech Stack",
          "content": "Next.js 16 (App Router, Komponente poslužitelja), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + vjerodajnice, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (eksterni)."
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
          "content": "npm run dev (dev poslužitelj na localhost:3000), npm run build (produkcijska verzija), npm run lint (ESLint), npm test (Vitest run-once), npm run test:watch (Vitest watch)."
        },
        {
          "title": "Dohvaćanje vanjskih binarnih datoteka",
          "content": "npm run install-bbp preuzima binarnu datoteku bbpPairings u./bin/. npm run install-javafo dohvaća alternativni JaVaFo program. Bez toga, švicarska generacija parova ne uspijeva."
        },
        {
          "title": "Početni podaci (seed)",
          "content": "npm run seed pokreće prisma/seed.ts i stvara oko 70 demo turnira svih sedam vrsta turnira (svaki status), uz jedan događaj i dvije rejting-liste. Svi imaju prefiks 'DEMO ' (slugovi 'demo-…'); retci 'TEST ' starijeg seeda se pospremaju. Offline verzija učitava iste podatke iz svog praznog popisa turnira ('Učitaj demo turnire') i ponovno uklanja upravo te podatke."
        },
        {
          "title": "End-to-end testovi",
          "content": "npm run test:e2e pokreće paket Playwright putem./e2e/run.sh. test:e2e:api pokreće samo API drajver, test:e2e:ui samo UI drajver. Obje koriste iste rasporede iz e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Baza podataka & Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Napravite migraciju",
          "content": "npx prisma migrate dev --name <name> generira novu migraciju iz modificirane prisma/schema.prisma i primjenjuje je na dev DB."
        },
        {
          "title": "Regenerirajte klijenta",
          "content": "npx prisma generate osvježava generirani Prisma klijent. Izlazni put: src/generated/prisma — po konvenciji klijent živi tamo, a ne u node_modules."
        },
        {
          "title": "Modeli shema",
          "content": "Osnovni modeli: korisnik, turnir, igrač, tim/član tima, krug, uparivanje, uparivanje tima/uparivanje ploče. Konfiguracija: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Administrator/ops: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokalni Postgres",
          "content": "docker compose up -d pokreće PostgreSQL 16 kontejner plus backup i OOM-watcher sidecars. Caddy profil se aktivira samo u 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testovi",
      "icon": "🧪",
      "items": [
        {
          "title": "Postavljanje Vitesta",
          "content": "vitest.config.ts ima omogućene globale (nisu potrebni uvozi describe/it/expect) i poznaje alias '@/'. Datoteka za postavljanje: src/test/setup-intl.ts (i18n fixtures)."
        },
        {
          "title": "Pokrenite jedan test",
          "content": "npx vitest run src/lib/category — cijeli direktorij. npx vitest run src/lib/tiebreak/koya.test.ts — jedna datoteka. Testovi se nalaze uživo u mapama __tests__/ pored izvora."
        },
        {
          "title": "Stvarne TRF datoteke za testove",
          "content": "e2e/fixtures/ sadrži 11 pravih SwissChess TRF datoteka za smoke harness. Kada mijenjate I/O formata datoteke, uvijek testirajte stvarne datoteke proizvođača, a ne samo ručno izrađene uzorke.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh poznaje 'api' i 'ui' upravljačke programe. Strateški obrazac omogućuje izvođenje istog testa kao HTTP zahtjev ili putem korisničkog sučelja — brze povratne informacije i realna regresija u jednom paketu."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Točke proširenja",
      "icon": "🧩",
      "items": [
        {
          "title": "Dodavanje programa za uparivanje",
          "content": "Stvorite novi program za uparivanje koji implementira sučelje u src/lib/pairing/ i registrirajte ga u tvorničkom engine.ts. Komunikacija je putem TRF-a (trf-writer.ts i output-parser.ts) — Round-Robin umjesto toga koristi Bergerove tablice i ne trebaju vanjske binarne datoteke."
        },
        {
          "title": "Dodavanje dodatnog kriterija",
          "content": "Napišite čistu funkciju u src/lib/tiebreak/ s potpisom (kontekst: TiebreakContext) => broj[] i registrirajte je u registry.ts. Za timske varijante to zrcalite u team-registry.ts/team-calculator.ts. Testovi u kolociranim __testovima__/."
        },
        {
          "title": "Filtri kategorija",
          "content": "src/lib/category/ definira četiri vrste filtera: AGE (mladi), AGE_MIN (seniori), RATING i GRADE (raspon školskih razreda). Novi filtri slijede isti obrazac: čista funkcija + Zod shema u src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacionalizacija",
      "icon": "🌍",
      "items": [
        {
          "title": "next-intl Postavljanje",
          "content": "next-intl sa zadanim jezikom njemačkog, na temelju kolačića, bez URL prefiksa. Prijevodi žive u porukama/de.json i porukama/en.json. Na strani poslužitelja putem getTranslations() iz next-intl/server."
        },
        {
          "title": "Stranica pomoći je odvojena",
          "content": "Ova stranica pomoći (src/app/help/content.ts) namjerno ima vlastite literale (contentDe i contentEn), a ne u porukama/. To ostavlja tekstove pomoći unutar aplikacije i pregled pomoći odvojenim — test src/i18n/__tests__/tournament-help-keys.test.ts čuva granicu."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentacija & Auth",
      "icon": "🔬",
      "items": [
        {
          "title": "Hookovi pri pokretanju poslužitelja",
          "content": "src/instrumentation.ts implementira Next.js' register() (env validacija, admin bootstrap, DWZ + backup-purge crons, unhandledRejection/uncaughtException handlers) i onRequestError(), koji prosljeđuje pogreške ruta-handlera administratorskom obavijestitelju."
        },
        {
          "title": "Auth Helpers",
          "content": "src/lib/auth-helpers.ts pruža requireAuth(), requireTournamentAccess() (vlasništvo + provjera suradnika) i requireAdmin() (ADMIN uloga). API rute bi uvijek trebao čuvati jedan od ovih pomagača, a ne ad-hoc provjere."
        },
        {
          "title": "Obavještavanje administratora",
          "content": "src/lib/notify/notify-admin.ts središnja je ulazna točka za upozorenja. Nikada ne baca, uklanja duplikate prema otisku prsta+kategoriji+prozoru i povezan je putem SMTP-a. Kategorije se održavaju u src/lib/notify/categories.ts (HTTP_5XX, BACKUP_FAILURE, IMPORT_FAILURE, UNCAUGHT_EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
