import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (fi); structure mirrors content.ts.
export const contentFi: HelpContent = {
  "pageTitle": "Ohje",
  "pageSubtitle": "Tervetuloa OpenPairing:een – shakkiturnausten hallintajärjestelmään. Täältä löydät yleiskuvan kaikista ominaisuuksista.",
  "tocTitle": "Sisällys",
  "playerSectionTitle": "Pelaajille, vanhemmille ja valmentajille",
  "arbiterSectionTitle": "Tuomareille ja turnauksenjohtajille",
  "adminSectionTitle": "Ylläpitäjille",
  "developerSectionTitle": "Kehittäjille",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Julkinen turnausnäkymä",
      "icon": "🌐",
      "items": [
        {
          "title": "Reaaliaikaiset sijoitukset",
          "content": "Jokaisella julkaistulla turnauksella on oma julkinen sivunsa. Voit tarkastella nykyisiä pisteitä ja tasapisteratkaisujen arvot milloin tahansa tarvitsematta kirjautua sisään."
        },
        {
          "title": "Parit",
          "content": "Paritukset sivu näyttää nykyisen ja menneisyyden kierroksia... kuka pelaa ketä, hallituksen numerot ja tulokset."
        },
        {
          "title": "Ristitaulukko",
          "content": "Ristitaulukko näyttää kaikki yksittäiset tulokset pelaajien välillä yhdellä silmäyksellä. Erityisen hyödyllinen kaikki kaikkia vastaan -turnauksiin."
        },
        {
          "title": "Pelaajaluettelo",
          "content": "Täydellinen luettelo kaikista rekisteröidyistä pelaajista, joiden vahvuusluvut (Elo, DWZ) ja seura."
        },
        {
          "title": "Tapahtumat ja sisarturnaukset",
          "content": "Useita turnauksia voidaan ryhmitellä yhteen tapahtumaan (esim. Open + U18 + Seniorit samana viikonloppuna tai Standard + Blitz samalla festivaalilla). Käy/julkinen/tapahtumat/[slug] jaetussa solmukohdassa, jossa on yleiskatsaus ja linkit kaikkiin alakursseihin. Kussakin turnaussivulla, pilleripalkki yläpuolella navigaation luettelot sisko turnauksia yhden napsautuksen kytkimet niiden välillä avaamatta solmukohta.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Ilmoitukset uusista kierroksista",
          "content": "Napauta julkisella turnaussivulla ”Ilmoita minulle”, salli ilmoitukset, hae nimesi (tai lähtönumerosi) ja tallenna — ilman tiliä ja ilman sähköpostia. Voit valita enintään 20 pelaajaa turnausta kohden (esim. vanhempana tai valmentajana), joukkueturnauksissa myös joukkueita, tai ”Koko turnaus”. Vahvistus tulee heti tallennuksen jälkeen; jos se ei tule, laitteesi estää ilmoitukset. Heti kun tuomari pariuttaa kierroksen, saat jokaisesta pelaajasta ilmoituksen, jossa on pöytä, väri ja vastustaja (tai ”vapaakierros”); joukkueista ottelu ja — kun kokoonpano on syötetty — pöytä ja väri. Jos tuomari muuttaa pareja, ”muuttui”-ilmoitus korvaa aiemman, mutta vain niiden pelaajien osalta, joita muutos koskee; jos kierros poistetaan, ilmoituksessa lukee ”peruttu”. Kaikki kaikkia vastaan -turnauksissa ensimmäinen kierros tulee heti ja jokainen seuraava, kun edellinen kierros on pelattu loppuun. Tuloksia ja sijoituksia ei lähetetä; yli 2 tuntia vanha ilmoitus hylätään.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Ilmoitukset: iPhone, lopettaminen, laitekohtaisuus",
          "content": "iPhonessa ja iPadissa (iOS 16.4 tai uudempi) ilmoitukset toimivat vain Koti-valikkoon lisätyillä sivustoilla: napauta Safarissa Jaa, valitse ”Lisää Koti-valikkoon”, avaa uusi kuvake ja napauta siellä ”Ilmoita minulle”. Lopettaaksesi avaa ”Ilmoita minulle” uudelleen ja poista nimiä tai valitse ”Lopeta kaikki ilmoitukset”; voit myös estää ilmoitukset selaimessa. Kaikki päättyy itsestään 14 päivää turnauksen jälkeen. Valintasi koskee vain laitetta, jolle tallensit sen — toisella puhelimella tee asetus siellä. Jos tuomari palauttaa turnauksen varmuuskopion, valinnat menetetään ja sinun on tallennettava ne uudelleen.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Kioskinäyttö pelisalissa",
      "icon": "📺",
      "items": [
        {
          "title": "Mikä kioski on?",
          "content": "Kioski on kromiton koko näytön näkymä tv:lle tai projektorille pelisalissa. Se automaattisesti pyörii läpi parit, sijoitukset, viimeisimmät tulokset, ristitaulukko, KO-kaavio ja joukkue sijoitukset Ei navigointipalkkia, ei tulostus banner. Avaa /public/kiosk/<slug > suoraan tai anna tuomarin käyttää asetussivua.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Tuloksen ilmoittaminen kioskilta",
          "content": "Kun sovitin mahdollistaa tulossyötön (ilmoita=1 kioskin URL-osoitteessa), voit napauttaa nimeäsi, nähdä pariutumisesi ja raportoida tuloksen (valkoinen / piirtää / musta). Esitys näkyy 'Pending' arbiter kojelauta ja on hyväksytty siellä.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Ulkoisten sivujen upottaminen",
          "content": "Kioski voi myös kiertää ulkoisia web-sivuja (sponsorisivustoja, aikatauluja, liittoja) turnauksen näkymien välillä iframen kautta. Jotkut sivustot estää iframe upottaminen... joka tulee näkyviin ajon aikana."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Verkkoilmoittautuminen",
      "icon": "📝",
      "items": [
        {
          "title": "Itse ilmoittautuminen",
          "content": "Jos turnauksen johtaja on ottanut käyttöön online-rekisteröinnin, voit ilmoittautua suoraan julkisen turnaussivun kautta. Anna nimesi, seurasi ja valinnaisesti FIDE-tunnuksesi tai kansallinen vahvuuslukutunnussi."
        },
        {
          "title": "DSB-pelaajahaku",
          "content": "Rekisteröitymisen aikana voit etsiä nimeäsi Saksan shakkiliiton tietokannasta. DWZ-vahvuusluku ja seuran tiedot täytetään automaattisesti.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Ilmoittautumisen tila",
          "content": "Riippuen asetukset, rekisteröinti tarkistetaan ja hyväksytään turnauksen johtaja, tai hyväksytään välittömästi."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Pelaajaportaali ja tili",
      "icon": "🔑",
      "items": [
        {
          "title": "Kirjautuminen taikalinkillä",
          "content": "Pelaajaportaalin kautta voit tarkastella henkilökohtaisia turnaustietojasi. Pääsy on kautta taikalinkki lähetetään sähköpostiisi...ei salasanaa tarvita."
        },
        {
          "title": "Henkilökohtainen yleiskatsaus",
          "content": "Portaalissa näet parit, tulokset ja nykyisen seisonnan. Pysy ajan tasalla koko turnauksen ajan."
        },
        {
          "title": "Pelaajatili (PLAYER)",
          "content": "Rekisteröityminen turnaukseen luo automaattisesti salasanattoman Player tilin sinulle. Kirjaudu sisään /login kanssa taikalinkki sähköpostiisi Ei salasanaa ja ei erillistä ilmoittautumisvaihetta.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — oma kojelautasi",
          "content": "Luettelen jokaisen turnauksen, johon olet ilmoittautunut. Vanhemmat ja kouluttajat, joilla on useita rekisteröityjä pelaajia, saavat usean pelaajan ulkoasun, joka näyttää yhden kortin pelaajaa kohti.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Useiden pelaajien ilmoittaminen",
          "content": "Vanhemmat ja kouluttajat voivat rekisteröidä useita pelaajia kerralla. Suhde (itse, lapsi, osasto) on vangittu \"itse,\" julkinen profiili on oma-rekrytoitu; lapsille, profiili-vaade säilyy lapsen tehdä myöhemmin.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Lapsen siirtäminen omalle tililleen",
          "content": "Kun lapsi on tarpeeksi vanha, split flow siirtää heidät pois vanhemman / kouluttajan tilille oma PLAYER tili. Kaikki pelaajan tiedot ja julkisen profiilin siirto; tarkastusloki kirjaa siirron.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Julkinen pelaajaprofiili",
      "icon": "🪪",
      "items": [
        {
          "title": "Profiilisivu /public/players/…",
          "content": "Jokaisella pelaajalla on julkinen profiili sivu, jossa on ura DWZ kaavio, eliniän tilastot (win-rate per vahvuuslukuluokka, väritasapaino, huippu vastustajat), ja täydellinen luettelo turnauksista he ovat pelanneet."
        },
        {
          "title": "Profiilin lunastaminen",
          "content": "Hakematon profiili on vain kevyt lukusivu, jossa on \"Claim\"-painike. Voit vaatia sähköpostilinkillä tai oikealla paikalla käyttäen tuomarin antamaa walk-in-koodia.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Merkit ja saavutukset",
          "content": "Profiilit keräävät per-turnaus merkit (esim. pöydän sankari, jättiläisen kaataja, Club derby) ja kumulatiiviset merkit kaikissa tapahtumissa."
        },
        {
          "title": "Palaavan pelaajan tunnistus",
          "content": "Jos rekisteröidyt järjestelmän jo tuntemalla sähköpostilla, se tunnistaa sinut palaavana pelaajana ja pinnaa olemassa olevat tietosi sekä \"vaadeprofiilin.\""
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Kohokohdat, muistutukset ja raportit",
      "icon": "✨",
      "items": [
        {
          "title": "Kohokohdat ja jakokortit",
          "content": "Kun merkittävät tulokset on vahvistettu, järjestelmä luo kohokohtia (giant-tappaja, win streak, Club derby, hallituksen sankari) ja jaettavissa OG-kortit 1200×630 (syöttö) ja 1080×1920 (tarina).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Sähköpostit kierroksen julkaisusta",
          "content": "Kun kierros on julkaistu, saat sähköpostin pöytänumerosi, väri, ja vastustajan tiedot toimitetaan postilaatikkoon."
        },
        {
          "title": "T-7 / T-1 -muistutukset",
          "content": "Cron lähettää muistutuksia viikko ja päivä ennen turnausta, jotta kukaan ei unohda ilmaantua.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Turnauksen loppuraportti",
          "content": "Tapahtuman päätyttyä saat henkilökohtaisen raportin tuloksistasi, DWZ:n esikatselusta, lopullisesta sijoituspaikasta ja jokaisesta ansaitsemastasi kohokohdasta."
        },
        {
          "title": "Vetäytyminen tai vapaakierroksen pyytäminen",
          "content": "Portaalista voit peruuttaa tai pyytää vapaakierrosta. Pyynnöt menevät suoraan turnauksen johtajalle.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Tuloksen kiistäminen",
          "content": "Jos vahvistettu tulos on väärä, voit kiistää sen portaalista. Sovittelija näkee riidan kojelaudalla ja päättää.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Tietosi ja oikeutesi (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Tietojen vienti",
          "content": "Portaalista voit ladata allekirjoitetun JSON-tiedoston, joka sisältää kaikki tallennetut tiedot.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Poisto 7 päivän harkinta-ajalla",
          "content": "Voit pyytää poistoa. Seitsemän päivän vapaa-ajan jälkeen tiedot ovat anonymisoituja ja niistä riippuvat tietueet (rekisteröinnit, tulokset) on kaskadoitu oikein.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Paikalle ilmoittautuminen",
      "icon": "✅",
      "items": [
        {
          "title": "Paikalle ilmoittautuminen QR-koodilla",
          "content": "Jos turnauksen johtaja on ottanut lähtöselvityksen käyttöön, voit ilmoittautua tapahtumapaikalle QR-koodin avulla. Järjestäjät tietävät, kuka on paikalla."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Tulosten ilmoittaminen",
      "icon": "📊",
      "items": [
        {
          "title": "Tulosten ilmoittaminen",
          "content": "Riippuen turnauksen asetukset, voit lähettää pelin tuloksen itse pelin jälkeen. On olemassa kolme tilaa:"
        },
        {
          "title": "Tila: tuomari hyväksyy",
          "content": "Toimitatte tuloksen ja tuomarin arvion ja vahvistatte sen. Siihen asti, kunnes se on vahvistettu, se säilytetään ehdotuksena.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Tila: molemmat vahvistavat",
          "content": "Molempien toimijoiden on vahvistettava tulos. Jos huomautukset eivät täsmää, tuomarin ratkaistavaksi syntyy riita.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Tila: Suora lähetys",
          "content": "Toimitettu tulos hyväksytään välittömästi.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Sijoitukset ja tasapisteratkaisut",
      "icon": "🏆",
      "items": [
        {
          "title": "Miten sijoitukset määräytyvät?",
          "content": "Pelaajat lajitellaan ensin pistein. Kun pelaajat ovat sidottu pisteitä, tasapisteratkaisujen arvot määrittää lopullisen ranking."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz pisteet on summa pisteitä kaikki vastustajat. Mitä vahvemmat vastustajat, sitä korkeampi Buchholz. Buchholz Cut 1 jättää pois heikoimman vastustajan pisteet.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Berger pisteet laskee täydet pisteet vastustajat voitat, ja puolet pistettä vastustajat pelasit tasan. Erityisen yleistä kaikki kaikkia vastaan -turnauksissa.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Muut tasapisteratkaisut",
          "content": "OpenPairing tukee yli 25 erilaista tasapisteratkaisua, mukaan lukien Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter, ja paljon muuta."
        },
        {
          "title": "DWZ-esikatselu (epävirallinen)",
          "content": "\"DWZ esikatselu\" sarake näyttää kunkin pelaajan arvioitu uusi Saksan DWZ-vahvuusluku jokaisen kierroksen jälkeen, perustuu valmiisiin peleihin. Sillä pannaan täytäntöön DSB Wertungsordnung (Anhang 1.2: kehityskerroin, nuorten kiihtyvyys alle 20 pelaajan ja jarrutus pelaajien alle DWZ 1300 tulokset negatiivisia). Väärennöksiä ja keijuja ei oteta mukaan. Virallisen DWZ:n asettaa ainoastaan DSB:n arviointi. Napsauta pelaajan nimeä sijoitukset nähdä kierros kierrokselta kaavio.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Nykyinen vs. lähtövahvuusluku",
          "content": "Pitkässä turnauksessa (esim. puolen vuoden kerhon mestaruuskisoissa) DWZ tai Elo voi vaihtaa kierrosten välillä. Stants sitten näyttää sekä vahvuusluku jäädytetty turnauksen alussa (käytetään kylvämiseen ja tietaukoja) ja nykyinen live-vahvuusluku, rinnakkain, kun ne eroavat. Paritukset ja FIDE-yhteensopivat tasapisteratkaisut käyttävät lähtövahvuuslukua; vain näyttö seuraa live-arvoa.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Ristitaulukon lukeminen",
      "icon": "📋",
      "items": [
        {
          "title": "Mitä ristitaulukko näyttää?",
          "content": "Ristitaulukko näyttää kaikki tulokset pelaajien välillä matriisi. Jokainen solu sisältää tuloksen vastustajaa vastaan (1 = voitto, 1⁄2 = arvo, 0 = tappio). Se on keskeinen yleiskatsaus erityisesti kaikki kaikkia vastaan -turnauksissa."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Monivaiheiset turnaukset",
      "icon": "🔗",
      "items": [
        {
          "title": "Karsinta ja finaali yhdessä turnauksessa",
          "content": "Jotkut turnaukset käydään useissa vaiheissa: ensin karsinta (sveitsiläinen tai kaikki kaikkia vastaan -ryhmät), sitten viimeinen vaihe pudotuspelinä tai sijoituskaaviona. Se on edelleen yksi turnaus, jolla on yksi julkinen osoite – sinun ei koskaan tarvitse vaihtaa kahden turnaussivun välillä.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Vaihevälilehdet",
          "content": "Sarjalista, jossa luetellaan kaikki vaiheet, on sijoituksen, parien ja ristitaulukon yläpuolella. Jokaisella vaiheella on oma pöytänsä; kierrosnumerot pyörivät jatkuvasti koko turnauksen ajan. Vaiheiden vaihtaminen säilyttää nykyisen näkymän ja luokkasuodattimen ja nollaa vain kierroksen valinnan. Pudotusvaiheessa ei ole ristikkopöytää – se näyttää sen sijaan hakasulkeen."
        },
        {
          "title": "Lopullinen sijoitus kaikissa vaiheissa",
          "content": "Kun viimeinen vaihe on suoritettu, \"Lopullinen sijoitus\" -välilehti tulee näkyviin. Se yhdistää jokaisen vaiheen yhdeksi päätöspöydäksi: se, joka sai enemmän sijoituksia, on kaikkien aiemmin eliminoitujen edellä, ja vaiheen sisällä siellä seisominen ratkaisee. Ennen sitä huomautus selittää, että lopullinen sijoitus ratkaistaan ​​vasta viimeisen vaiheen jälkeen.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Uusintaottelu ja sijoituskierros",
          "content": "Jos osallistujat ovat tasoissa pisteissä ja jokaisessa välierässä karsintakierroksella, tuomari voi lisätä pudotuspelin – oman lyhyen vaiheensa, joka ratkaisee vain kiistanalaiset paikat; se on merkitty pudotuspeliksi välilehtinauhaan. Sijoituskierroksella kukaan ei putoa: peli jatkuu tappion jälkeen, kunnes jokainen paikka on pelattu.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Rankinglistat ja pelaajatilastot",
      "icon": "🧮",
      "items": [
        {
          "title": "Rankinglistat DWZ:n ja Elon perusteella",
          "content": "/public/players/rankings tarjoaa tuoduista saksalaisista DWZ- ja FIDE-listoista koostuvia rankinglistoja, jotka voidaan suodattaa vahvuuslukutyypin, liiton, osavaltion, kaupungin, seuran, ikäryhmän ja sukupuolen mukaan. Valmiit aloitussivut ovat olemassa Saksalle, jokaiselle osavaltiolle, naisille, U8-U25-vuotiaille, eläkeläisille 50+/65+ ja Elon standardi/rapid/blitz. Ei-aktiiviset pelaajat piilotetaan oletuksena; ensimmäiset 10 000 paikkaa ovat tavoitettavissa (50 per sivu).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Lahjakkuuksien etsijä",
          "content": "Lahjakkuuksien etsijä luettelee nuoret pelaajat, joiden syntymävuoden prosenttipiste on suurin 1, 3, 6 tai 12 kuukauden ajalta – nousukäyrät erottuvat ennen absoluuttista arvosanaa. Pelaajat, joilla ei ole tarpeeksi vahvuuslukuhistoriaa, eivät yksinkertaisesti näy."
        },
        {
          "title": "Ikäkorjattu vahvuusluku (lahjakkuusindeksi)",
          "content": "Ikäkorjattu vahvuusluku on pelaajan vahvuusluku miinus kaikkien samana vuonna syntyneiden mediaanivahvuusluku: positiivinen tarkoittaa vahvempaa kuin tyypillinen tämän ikäinen pelaaja. Lista on lajiteltu ikäprosenttipisteiden mukaan, joten vahvat juniorit eivät hautaudu vahvempien aikuisten alle. Syntymävuodet, joissa on alle 30 arvioitua pelaajaa, jätetään pois.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Prosenttipistekartta",
          "content": "Prosenttipistekartta näyttää jokaiselle syntymävuodelle vahvuusluvun 5., 10., 25., 50., 75., 90. ja 95. prosenttipisteissä – \"kuinka hyvä on hyvä minun iässäni?\". Se kuvaa nykyisiä pelaajia, eikä se ole selkeästi ennuste siitä, kuinka vahvuusluku kehittyy iän myötä."
        },
        {
          "title": "Aliarvostetut pelaajat",
          "content": "Tämä luettelo vertaa turnaussuorituksia tällä alustalla julkaistuun DWZ:hen: suoritusluku (keskimääräinen vastustajavahvuusluku + 400 × (voitot − tappiot) / pelit) miinus DWZ, rullaavan 12 kuukauden ikkunassa, vain normaali ajanhallinta, vähintään 10 arvioitua peliä. Tappiot, jäähyväiset ja luokittelemattomat vastustajat eivät lasketa.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Virstanpylväiden ennätykset",
          "content": "Laudat \"nuorin saavuttaneet 1200 / 1400 / 1600 / 1800 / 2000 / 2200\" osoittavat, kuka ylitti vahvuuslukukynnyksen aikaisintaan. Sieppaus alkoi vasta heinäkuussa 2026, joten taulut täyttyvät ajan myötä. iät johdetaan syntymävuodesta (lähteissä ei ole syntymäaikaa), ja kaikki, jotka jo ylittävät kynnyksen kaappauksen alkaessa, piilotetaan oletuksena.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Mistä numerot tulevat",
          "content": "Jokainen luettelo johdetaan tuoduista DWZ- ja FIDE-vahvuuslukulistaista ja lasketaan uudelleen jokaisen luettelon tuonnin jälkeen – DWZ päivittäin aina, kun vahvuuslukuportaali toimittaa muuttuneita tietoja, FIDE kuukausittain. Tämä on epävirallinen esitys; Saksan shakkiliiton ja FIDEn julkaisut ovat edelleen arvovaltaisia. Prosenttipisteet, ikäkorjatut arvot ja virstanpylväiden vertailut vaativat vähintään 30 pelaajaa syntymävuonna, muuten kenttä jää tyhjäksi. Alue ja seura tulevat DWZ-seuratunnuksesta, joten vain FIDE-pelaajilla ei ole aluetta."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Seurat ja kokonaistilastot",
      "icon": "🏛️",
      "items": [
        {
          "title": "Seurahakemisto",
          "content": "/public/clubs antaa sinun etsiä klubeja nimen, postinumeron tai kaupungin mukaan ja lajitella jäsenmäärän, keskimääräisen DWZ:n, keskimääräisen elon tai nimen mukaan. Jokaisella seuran sivulla näkyy jäsenmäärä, DWZ/Elo-keskiarvot ja huippuvahvuusluvut, sijaintikartta ja jäsenluettelo."
        },
        {
          "title": "Nuorten kehitysindeksi",
          "content": "Nuorten kehitysindeksi luokittelee seurat junioreiden edistymisen eikä huipputason vahvuuden mukaan: U25-jäsenten mediaaniprosenttipisteen nousu yli 12 kuukauden aikana, U25-henkilömäärä, 10 %:n yläluokkaisten junioreiden määrä ja mediaani ikäkorjattu pistemäärä. Vain seurat, joissa on tarpeeksi aktiivisia U25-jäseniä, on listattu; luvut tulevat DWZ-luettelosta.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Tilastosivu",
          "content": "/public/stats tekee yhteenvedon kaikista tuoduista vahvuuslukulistaista: seurojen lukumäärä, DWZ- ja Elo-luokitellut pelaajat, kaksi vahvuuslukujakauman histogrammia ja huippuseurat keskimääräisen DWZ:n ja keskimääräisen Elon mukaan."
        },
        {
          "title": "Vienti ja tulostus",
          "content": "Jokainen näistä luetteloista voidaan viedä JSON-muodossa, ja sillä on oma tulostusnäkymänsä – kätevä seuraraportteja ja nuorisorahoitussovelluksia varten.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Lisää ominaisuuksia pelaajille",
      "icon": "✨",
      "items": [
        {
          "title": "Pudotusturnaukset",
          "content": "Pudotusturnausturnaukset näkyvät kiinnike puu. Jos häviät pelin ja olet ulkona (tai pudota häviäjä puolella kaksinkertainen poistaminen). Siemenet tyypillisesti luokitellaan. Jotkut tapahtumat sisältävät myös kolmannen paikan playoff.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM-turnaukset",
          "content": "WAM (WAM) jakaa pelaajat ryhmiin, jotka pelaavat keskenään round-robiinia. Jokaisella ryhmällä on oma tulostaulukkonsa. Jotkut WAM-tapahtumat seuraavat pudotusvaihetta ryhmävoittajien välillä.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Ilmoittautuminen vain kutsulla",
          "content": "Jotkut turnaukset on merkitty kutsu vain. Ilmoittautuminen toimii vain kutsulinkin kautta. Turnaus on edelleen julkisesti näkyvissä, mutta et voi rekisteröityä ilman kuponki.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Sovelluksen asennus ja offline-käyttö",
          "content": "OpenPairing on PWA: voit asentaa sen sovelluksena selaimestasi (icon työpöydän osoitepalkissa, \"Lisää kotinäyttöön\" mobiilissa). Julkiset turnauksen sivut.........panot, parit, ristikkopelit, pelaajalista... pysy luettavissa offlinessa, kun olet ladannut ne.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Taikalinkki vanhentunut",
          "content": "Pelaaja portaalin taika linkit on rajoitettu voimassaolo. Jos linkkisi ei enää toimi, pyydät vain uutta portaalista."
        },
        {
          "title": "Mobiili- ja tulostusystävällisyys",
          "content": "Julkiset turnaussivut ovat optimoituja älypuhelimille ja lähettää omistettu tulostus tyylisheet, joten sijoitukset ja parit tulevat ulos puhtaalta paperilta tapahtumapaikalla."
        },
        {
          "title": "Jaa tulostuksen sijaan",
          "content": "\"Tallenna-Paper\" vahvistaa ikkuna ilmestyy ennen jokaista tulostaa, päällystää live URL, kopion painiketta, ja QR-koodi: katsojat skannaa sen puhelimeensa ja nähdä sijoitukset, parit, ja ristikko suorana ei tarvitse paperia. Tulosta on vielä yhden klikkauksen päässä, jos todella tarvitset sitä. Jokaisessa painetussa sivulla on myös hienovarainen 'Elä:' banner URL-osoitteella.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Etusivu, haku ja suodattimet",
          "content": "Julkisessa laskeutumissivulla on live kohokohta, neljä stat laatat, bounced haku, ja suodattimet (formaatti, tila, lajitella) kanssa URL-synted tilassa. Sivupalkki kuljettaa toimintaa syöte, cross-turnaus leaderboards, ja iCal / RSS tilata widget.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Tallenna turnaukset",
          "content": "Napauta millä tahansa kortilla turnauksia nimettömänä evästeeseen (op2 saved, max 50 henkkaria). \"Pelastettu\" rivi tuo heidät takaisin."
        },
        {
          "title": "Tilanvaihto (Julkinen ↔ Muokkaa)",
          "content": "Kun olet kirjautunut sisään, Eye/Wrench-toggle on aina näkyvissä. Julkisilla turnaussivuilla näkyy myös 'Edit' pilleri omistajille ja ylläpitäjille.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Julkaisijan tiedot ja tietosuoja",
          "content": "Oikeudelliset ilmoitukset live /impressum ja /datenschutz (Saksan sääntely sivut). Molemmat ovat saavutettavissa ilman kirjautumista sisään."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Turnauksen luominen",
      "icon": "🏗️",
      "items": [
        {
          "title": "Turnausmuodot",
          "content": "OpenPairing tukee seitsemää muotoa: sveitsiläinen järjestelmä, kaikki kaikkia vastaan, sveitsiläinen järjestelmä joukkueille (Swiss Team), Kaikki kaikkia vastaan joukkueille (RR Team), WAM (Vienneksen tasoitustila), pudotusturnaus, ja pudotusturnaus joukkueille. Jokaisessa muodossa on omat pari- ja pisteytyssäännöt.",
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
          "title": "Peliajat",
          "content": "Valitse Standard, Rapid, ja Blitz. Aikarajoitus vaikuttaa siihen, mitä vahvuuslukulistoja ja Elo-laskelmia sovelletaan.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Perusasetukset",
          "content": "Aseta kierrosten määrä, paikka, päivämäärät, järjestäjä, päätuomari, ja turnauksen johtaja. Voit myös määrittää, onko turnaus FIDE-luokiteltu ja/tai kansallisesti luokiteltu."
        },
        {
          "title": "Julkinen URL-tunniste",
          "content": "Määrittele käyttäjäystävällinen URL-tunniste (esim. 'seuran mestaruus-2026') julkisen turnauksen URL."
        }
      ]
    },
    {
      "id": "events",
      "title": "Tapahtumat",
      "icon": "📅",
      "items": [
        {
          "title": "Mikä on tapahtuma?",
          "content": "Tapahtumaryhmät useita turnauksia yhden sateenvarjon alla (esim., Open + U18 + Seniorit samana viikonloppuna tai Standard + Blitz samalla festivaalilla). Suhde on opt-in",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Julkinen tapahtumasivu",
          "content": "Jokaisella tapahtumalla on oma julkinen sivunsa osoitteessa /public/tapahtumat/[slug], jossa on yleiskatsaus, avainpäivät ja luettelo kaikista alakursseista. Pelaajat ja katsojat laskeutuvat yhteen paikkaan ja hyppäävät sieltä oikealle alaturnaukseen."
        },
        {
          "title": "Murupolku ja sisarturnausten valintapalkki",
          "content": "Kun turnaus kuuluu tapahtumaan, leivänmuru, jossa tapahtuman nimi ja pilleribaari siskoturnaukset näkyvät yläpuolella välilehden navigointi... nopea vaihtaminen ali-turnausten välillä avaamatta solmukohtaa.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Omistajarajojen suojaus",
          "content": "Turnauksen luominen tai liittäminen tapahtumaan varmistaa, että omistat tapahtuman. Yksi ainoa testattu apuri (vahvistettavaEventAttacable) kattaa jokaisen polun POST/PUT on /api/turnaukset ja kohdennetun PUT /api/turnaukset/[id]/tapahtuma.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Pelaajien hallinta",
      "icon": "👥",
      "items": [
        {
          "title": "Pelaajien lisääminen",
          "content": "Lisää pelaajia yksilöllisesti nimi, vahvuusluku, seura, FIDE ID, ja muita kenttiä. Tai käyttää joukkotuontia lisätä monia pelaajia kerralla."
        },
        {
          "title": "Pelaajahaku",
          "content": "Etsi DSB-tietokannasta ja tuoduista vahvuuslukulistoista (FIDE tai kansalliset) lisätäksesi pelaajia, joilla on oikea DWZ/Elo-vahvuusluku. Oletuksena haku täsmää nimen alusta. Etuliite * etsiä mistä tahansa nimestä.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Lajittelu ja numerointi",
          "content": "Pelaajat voidaan lajitella uudelleen ja numeroida uudelleen eri kriteereillä (esim. vahvuusluvun, nimen tai sijoituksen perusteella). Näytön lajitustila on konfiguroitava: kansallinen vahvuusluku, kansainvälinen vahvuusluku, sekä, tai maksimi.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Joukkotuonti",
          "content": "Tuo soitinluetteloita CSV- tai tekstitiedostoista. Sarakekartoitus on joustava.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Vahvuuslukulistat",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE-listat",
          "content": "Tuo viralliset FIDE vahvuuslukulistat Standard, Rapid, ja Blitz. Luettelot tallennetaan järjestelmään ja käytetään pelaajien hakuun ja vahvuuslukujen määrittämiseen.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Kansalliset listat",
          "content": "Tuo kansalliset vahvuuslukulistat (esim. DWZ). Näitä käytetään myös pelaajien hakuun ja vahvuuslukujen määrittämiseen.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Vahvuuslukujen ylläpito turnauksen aikana",
      "icon": "🪜",
      "items": [
        {
          "title": "Lukittu lähtövahvuusluku (turnaus-DWZ)",
          "content": "Kun 1. kierros luodaan, järjestelmä kuvaa jokaisen pelaajan nykyiset DWZ ja Elo ratingNationalAtStart / ratingInternationalAtStart. Paritukset, FIDE-yhteensopivat tiekatkokset ja DSB-turnauksen arviointi lukivat vain tämän tilannekatsauksen jälkikäteen.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Vahvuuslukulistan päivitys kesken turnauksen",
          "content": "Puolen vuoden kerhon mestaruuskilpailut osuivat 409 lukkoon ensimmäisen erän alkaessa. Tämä lohko on poissa Voit päivittää DWZ / Elo listan puolivälissä turnaus. Vain live-vahvuusluvut muuttuvat; atStart pysyy koskemattomana, ja jokainen päivitys kirjataan Turnaukseen AuditEvent (RAting UPDATED VIA LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Pelaajan manuaalinen muokkaus",
          "content": "Suorat muokkaukset Edit Player -ikkunan kautta toimivat myös mid-tournament: kansalliset ja kansainväliset vahvuusluvut ovat muokattavissa, atStart säilytetään. Info banner sisällä ikkunan liput tämä nimenomaisesti. Jokainen manuaalinen muutos kirjataan RATING UPDATED MANually.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Kaksoissarakkeet ja lajitteluvaroitus",
          "content": "Pelaaja taulukko näyttää kaksi saraketta... Käynnistä ja nykyinen... delta-indikaattorilla. Nykyisen vahvuusluvun mukaan lajittelussa näkyy meripihkasirun varoitus siitä, että tällainen järjestys ei ole FIDE-vaatimusten mukainen. Osakkeissa nykyinen vahvuusluku näkyy jäädytetyn arvon vieressä heti kun ne poikkeavat toisistaan.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Lähtönumeroiden uudelleenmuodostus — vaaravyöhyke",
          "content": "Ennen kierrosta 1 /pelaajat/vaihde toimii kitkattomasti. Mid-turnaus toiminta vaatii nyt URL-tunnisteen vahvistus (kirjoita publicSlug) Aikatauluun sidottu formaatteja (kaikki kaikkia vastaan, RR Team, WAM, Pudotusturnaus, pudotusturnaus joukkueille) järjestelmä hylkää toiminnan suoraan 409... sisäänrakennettu vikaturva auttaja (lib / resort-policy) olettaa uusia turnaustyyppejä BLOCKED, joten unohdettu tapaus ei voi koskaan hiljaa korruptoida kaaviota.",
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
      "title": "Pariutusohjelmat",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Oletusparimoottori. Panee täytäntöön virallisen FIDE Dutch System -järjestelmän (FIDE:n käsikirja C.04). Toimii ulkoisena binäärinä ja sitä ohjataan TRF-tiedostojen kautta. Suositellaan kaikkiin FIDE-luokiteltu turnauksiin.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Vaihtoehtoinen parimoottori. Voidaan käyttää varalla, jos bbpPairings ei ole saatavilla.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Tasapisteratkaisut",
      "icon": "⚖️",
      "items": [
        {
          "title": "Asetukset",
          "content": "Under 'Tiebreaks' turnauksen asetukset, voit määritellä tasapisteratkaisut haluamassasi järjestyksessä. Tilaus määrittää prioriteetti, kun pelaajat ovat sidottu pistettä."
        },
        {
          "title": "Yksilöturnausten tasapisteratkaisut (25+)",
          "content": "Points, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progressive Score, FIDE Fine, Direct Deittailu, Match Points, Rating Summer of Oppositions, Rating Average of Oppositions, Performance, Playoff Points, Game Points + Personal, Most Games as Black, Greater Number of Victories, Koya System, Manually Input, Arranz System, Pelit laskeva, Rekursive Rating Performance, Keskiarvo Performance ilman 2, Sum Buchholz Muuttuja, Tulokset Sama Point Group."
        },
        {
          "title": "Joukkueiden tasapisteratkaisut",
          "content": "Joukkueturnauksiin: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Kierrosten hallinta",
      "icon": "🔄",
      "items": [
        {
          "title": "Kierrosten luonti ja parien muodostus",
          "content": "Luo uusia kierroksia ja anna pariutusohjelman luoda parit automaattisesti. Moottorissa otetaan huomioon pisteet, värien jako ja sääntövaatimukset."
        },
        {
          "title": "Tulosten syöttäminen",
          "content": "Anna tulokset suoraan parit sivulle: Valkoinen voittaa, Musta voittaa, Tasapeli, Forfeit (valkoinen tai musta), Hei (1, 1⁄2 tai 0 pistettä), Double Forfeit, tai ei pelata."
        },
        {
          "title": "Kierrosten päättäminen ja uudelleen avaaminen",
          "content": "Täydennä kierros avata seuraava kierros pariksi. Voit tarvittaessa avata täyden kierroksen tulosten korjaamiseksi."
        },
        {
          "title": "Parien muodostaminen uudelleen",
          "content": "Jos parisuhde on virheellinen, se voidaan täysin regeneroida. Varoitus: kaikki annetut tulokset menetetään."
        },
        {
          "title": "Jäljellä olevien pelaajien automaattinen pariutus",
          "content": "Sveitsiläinen järjestelmä: pariuta ensin muutama pöytä käsin editorissa (esim. kierroksella, joka luotiin toiminnolla 'Pair manually'), ja napsauta sitten 'Paritä loput automaattisesti'. Jokainen täysi pöytä säilyy ennallaan; moottori pariuttaa kaikki muut pelaajat tavallisin säännöin (kielletyt parit, seurasuoja, kiihdytys). Pyydetyt vapaakierrokset huomioidaan ja pariton pelaaja saa vapaakierroksen. Tallentamattomat muutokset tallennetaan ensin."
        },
        {
          "title": "Kierroskohtaiset poissulkemiset",
          "content": "Yksittäiset pelaajat voidaan jättää tiettyjen kierrosten ulkopuolelle (esim. poissaolon vuoksi). He saavat vapaakierroksen tai eivät yksinkertaisesti ole pari.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Kierrosten aikataulu",
          "content": "Aikataulu kunkin kierroksen päivämäärä ja kellonaika. Aikataulu näkyy julkisen turnauksen sivulla ja turnauksen yleiskatsauksessa.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Tulossyöttötilat",
      "icon": "📝",
      "items": [
        {
          "title": "Tuomari hyväksyy",
          "content": "Pelaajat toimittavat tuloksia, tuomari arvostelut ja vahvistaa ne. Turvallisin tila virallisille turnauksille.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Molemmat vahvistavat",
          "content": "Molempien toimijoiden on vahvistettava tulos. Jos vastine on ristiriitainen, syntyy riitaa tuomarin ratkaista."
        },
        {
          "title": "Suora lähetys",
          "content": "Toimitettu tulos hyväksytään välittömästi. Soveltuu rento turnauksiin tai seuran sisäisiin tapahtumiin."
        },
        {
          "title": "Ilmoitusten hallinta",
          "content": "Jäljennökset -kohdassa näet kaikki toimitetut tulokset, vahvistukset ja riidat. Riita voidaan ratkaista suoraan tuomari."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Joukkueturnaukset",
      "icon": "🏅",
      "items": [
        {
          "title": "Joukkueiden hallinta",
          "content": "Luo joukkueita ja määrää pelaajia. Pöytäjärjestys määrittää, mikä pelaaja pelaa millä aluksella.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Pöytäparit",
          "content": "Tiimiotteluissa jokaisen joukkueen sisällä on automaattisesti jaettu pöytä. Tulokset kirjataan sekä hallituksen että joukkueen tulos (pelipisteet ja ottelupisteet)."
        },
        {
          "title": "Joukkueiden pisteytys",
          "content": "Joukkueen sijoitukset voidaan lajitella ottelupistein (2/1/0 tai 3/1/0) ja pelipistein. Omistettuja joukkueen tietaukoja (Buchholz, Sonneborn-Berger, Direct Encounter) ovat saatavilla."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Luokat ja palkinnot",
      "icon": "🎖️",
      "items": [
        {
          "title": "Ikäluokat (Nuoret)",
          "content": "Luo ikäluokkia nuorten luokituksiin (esim. U8, U10, U12). Pelaajat nimetään automaattisesti syntymävuoden perusteella.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Ikäluokat (seniorit)",
          "content": "Vanhemmille luokille (esim. O50, O65) voit asettaa vähimmäisikäluokkia.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Vahvuuslukuluokat",
          "content": "Ryhmittele pelaajat vahvuuslukuvälien mukaan (esim. U1400, U1800) erillisiä luokkakohtaisia tulostaulukoita varten.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Koululuokkien luokat",
          "content": "Koulujen turnauksissa ryhmittele pelaajat koululuokan mukaan (esim. luokat 1–4 tai 5–7): luokkakategoria kattaa välin alimmasta ylimpään luokkaan (enintään 13). Pelaajat sijoitetaan heille syötetyn luokan mukaan (esim. 5, 5a, Kl. 5 tai väli kuten 3/4); pelaaja, jolla ei ole tunnistettavaa luokkaa, ei kuulu mihinkään luokkakategoriaan.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Palkintojen asetukset",
          "content": "Määritä palkinnot kokonaistuloslistan sijoituksille — summa ja miten samalla sijalla olevat jakavat sen; palkintoluettelo jakaa ne (pudotusturnaus kaavionsa mukaan, monivaiheinen turnaus lopputuloksensa mukaan). Luokkapalkinnot: kohdassa 'Luokkapalkinnot' jokainen luokka (Luokat-välilehti) saa 1., 2., … palkintonsa; se annetaan luokan parhaille pelaajille samassa sijoituslistassa, eikä sitä jaeta (tasapisteratkaisut määräävät järjestyksen). 'Ei tuplapalkintoja' (oletus): pelaaja saa vain yhden palkinnon, suuremman, samansuuruisista sijapalkinnon; toinen palkinto siirtyy seuraavalle pelaajalle. 'Pyöristys kokonaisiin yksiköihin' pyöristää jaetut palkinnot alaspäin ja antaa ylijäävät yksiköt yksi kullekin paremmin sijoittuneelle. Joukkueturnauksissa ei jaeta luokkapalkintoja."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Ilmoittautumisten hallinta",
      "icon": "📋",
      "items": [
        {
          "title": "Verkkoilmoittautumisten hallinta",
          "content": "\"Rekisteröinnit\" alla voit nähdä kaikki saapuvat online-rekisteröinnit. Voit hyväksyä tai hylätä ne erikseen tai joukolla.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Ilmoittautumisen avaaminen ja sulkeminen",
          "content": "Vuonna turnauksen asetukset, voit vaihtaa online-rekisteröinti on ja off. Kun käytössä, rekisteröintilinkki näkyy julkisen turnauksen sivulla."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Julkaisu",
      "icon": "🌐",
      "items": [
        {
          "title": "Turnauksen julkaiseminen",
          "content": "Käytä Publish toggle tehdä turnauksen julkisesti näkyvissä. Niin kauan kuin turnaus on julkaisematon, se on näkyvissä vain kirjautuneille käyttäjille pääsy."
        },
        {
          "title": "Julkinen URL-tunniste",
          "content": "Merkitse luettava etana puhtaalle URL-osoitteelle (esim. /public/tournaments/club-championship-2026). Ilman URL-tunnistetta käytetään sisäistä tunnistusta."
        },
        {
          "title": "Mikä tulee julkiseksi?",
          "content": "Standings, parit, ristitaulukko, pelaajalista, ja kierrosaikataulu. Valinnaisesti myös online-rekisteröinti ja pelaajaportaali."
        },
        {
          "title": "Push-ilmoitukset pelaajille",
          "content": "Pelaajat, vanhemmat ja valmentajat voivat julkisella turnaussivulla tilata ”Ilmoita minulle” -toiminnolla ilmoituksen, kun kierros on pariutettu. Sinun ei tarvitse tehdä mitään: erillistä julkaisuvaihetta ei ole, ilmoitukset lähtevät sekunteja kierroksen tallentamisen jälkeen. Parien esikatselu ei lähetä mitään; julkaisemattomat turnaukset ja testikopiot eivät koskaan lähetä mitään. Kun muutat pareja, vain ne pelaajat, joita muutos koskee, saavat ”muuttui”-ilmoituksen; kun poistat kierroksen, sen pelaajat saavat ilmoituksen ”peruttu”. Et näe, ketkä seuraavat — tilaukset ovat anonyymejä. Varmuuskopion palauttamisen jälkeen kaikkien on tilattava ilmoitukset uudelleen. Painike näkyy vain, jos sivuston ylläpitäjä on ottanut push-ilmoitukset käyttöön."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Raportit ja viennit",
      "icon": "🖨️",
      "items": [
        {
          "title": "Ristitaulukko",
          "content": "Luo tulostusvalmiita ristitaulukkos kaikki tulokset. Ihanteellinen lähettämistä tapahtumapaikalle ja seuran sivustoja."
        },
        {
          "title": "Tilastot",
          "content": "Turnaustilasto, jossa on yleiskatsaus tulosten jakautumiseen, vahvuusluvun kehitykseen ja muihin mittareihin."
        },
        {
          "title": "Mukautetut raporttiasettelut",
          "content": "Luo ja tallenna raportteja varten mukautettuja sarakkeita. Valitse mitkä sarakkeet (nimi, seura, vahvuusluku, pisteet, tasapisteratkaisut jne.) näkyvät siinä järjestyksessä.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel-vienti",
          "content": "Vie soitinluettelot, sijoitukset ja tulokset Excel-tiedostona."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Kioskin asetukset (hallin näyttö)",
      "icon": "📺",
      "items": [
        {
          "title": "Asetussivu",
          "content": "At /public/kiosk/<slug>/setup on julkinen lomake, joka rakentaa kioski URL: valintaruutuja näkökulmille (paristukset, sijoitukset, viimeisimmät tulokset, ristitaulu, KO-telineet, joukkueen sijoitukset), pyörittää päälle/pois, väli (5...600 s), mukautettu nimi ja ulkoiset URL-osoitteet upotettavaksi. 'Launch kiosk' avaa URL-osoitteen uudessa välilehdessä, että voit suorittaa koko näytön.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL-parametrit",
          "content": "Konfiguraatio on kokonaan kyselyparametreissa — tietokantariviä ei tarvita. Esimerkki: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Voit tallentaa yhden URL-osoitteen kutakin televisiota kohden (esim. Sali A: parit + tulostaulukko; Sali B: KO-kaavio + sponsorin iframe).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Pelaajan tulosten syöttö (submit=1)",
          "content": "Yksittäisiä turnauksia varten,...Esitys=1... mahdollistaa hakuikkunan. Pelaajat napauttaa nimensä, katso niiden parit, ja raportoi tulos. Esitys laskeutuu /turnauksissa/<id>/tuloksissa \"Kioski\"-merkillä odottaen hyväksyntääsi. Team turnaukset pysyvät luku-vain kioskilla.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Ulkoisten sivujen upottaminen",
          "content": "Voit kiertää mielivaltaisia sivuja turnausnäkymät (sponsori sivut, aikataulut, liitot). Ne on upotettu iframeihin. Jotkut sivustot estävät tämän kautta X-Frame-Options/CSP, joka pinnat näkyvästi ajon aikana."
        },
        {
          "title": "Päivitä",
          "content": "Kioskin mielipidekyselyt kertovat taustan joka sekunnin. Uudet parit ja tulokset näkyvät automaattisesti ilman manuaalista päivitystä."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ-, TRF- ja SWT-vienti",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ-vienti (Wertungsportal XML)",
          "content": "Vie turnaus DWZ-turnaustiedostona (skeema DSB_DWZ_TournamentReport 2.5) raportointia varten Saksan shakkiliiton (DSB) Wertungsportaliin. Tiedosto sisältää kaikki pelaajatiedot ja pelit virallisessa muodossa, ja se on käytettävissä kaikille turnaustyypeille.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF-vienti",
          "content": "Vie TRF-muodossa (Tournament Report File) FIDE-vahvuuslukulaskentaa varten. Vakiomuoto kansainvälisiä turnauksia.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT-vienti (SwissChess, kokeellinen)",
          "content": "Vie turnaus SwissChess .SWT -tiedostona jatkaaksesi sitä SwissChessissä tai lähettääksesi sen sieltä: henkilökohtaiset ja joukkueiden sveitsiläiset ja kaikki kaikkia vastaan -turnaukset; WAM ladataan ZIP-tiedostona, jossa on yksi .SWT-tiedosto ryhmää kohden, ja monivaiheinen turnaus tarjoaa yhden tiedoston jokaista sveitsiläistä tai kaikki kaikkia vastaan -vaihetta kohden. Pudotusturnauksia ei viedä. Vienti on kokeellinen: se on toistaiseksi tarkistettu vain tuomalla se takaisin, ei vielä itse SwissChessissä. Ennen latausta ikkuna näyttää, mitä lyhennettiin tai jätettiin pois — avaa tiedosto SwissChessissä ja tarkista listat, ristitaulukko ja tulokset ennen kuin luotat siihen.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Varmuuskopiot ja työkalut",
      "icon": "🛠️",
      "items": [
        {
          "title": "Turnauksen varmuuskopio",
          "content": "Luo täydellinen varmuuskopio turnauksesta tiedostona. Sisältää kaikki pelaajat, kierrokset, parit, ja tulokset."
        },
        {
          "title": "Monista turnaus",
          "content": "Luo kopio olemassa olevasta turnauksesta kaikkine asetuksineen ja pelaajineen, mutta ilman kierroksia. Ihanteellinen toistuviin turnauksiin. Testikopio voi ottaa mukaan myös kierrokset ja tulokset, jotta voit kokeilla jotain koskematta alkuperäiseen."
        },
        {
          "title": "Muunna turnausmuoto",
          "content": "Muunna turnaus toiseen saman perheen muotoon — henkilökohtainen tai joukkue (esim. Sveitsiläinen → kaikki kaikkia vastaan). Ennen 1. kierrosta muunnetaan koko turnaus. Pelattujen kierrosten jälkeen ne säilyvät ja seuraava kierros pariutetaan uudella järjestelmällä; pudotuspelit lisätään uutena vaiheena karsinnan jälkeen. Mahdottomat muunnokset (esim. pudotusturnauksesta tai WAM-muotoon) hylätään selityksen ja kiertotien kera."
        },
        {
          "title": "Turnauksen jakaminen",
          "content": "Jaa turnaus useisiin turnauksiin esim. luokkiin tai ryhmiin. Hyödyllinen turnauksiin, joissa on erilliset vahvuuslukuluokat.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM-turnaukset",
      "icon": "🎯",
      "items": [
        {
          "title": "Ryhmiin jako",
          "content": "WAM-tilassa kenttä jaetaan ensin ryhmiin. \"Asign Groups\" -ikkuna tarjoaa käärmeen, juoksevan ja satunnaisen jakelun. Ryhmäkoot ovat tasapainossa automaattisesti.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Kulku",
          "content": "WAM etenee vaiheittain: ryhmäjako → kaikki kaikkia vastaan -turnaukset ryhmissä (koko ohjelma kerralla) → valinnaisesti pudotuspelivaihe → lopputulokset. Pudotuspelit ovat oma vaiheensa omine parituksineen, tuloksineen ja taulukkovälilehtineen."
        },
        {
          "title": "Ryhmien sijoitukset",
          "content": "Jokaisella ryhmällä on oma seisontapöytä pisteineen ja tietaukoineen. Julkinen turnaus sivu tekee kaikki ryhmäpöydät rinnakkain, ja lopullinen sijoitus yhdistää ne konfiguroitu sääntöjä."
        },
        {
          "title": "Pudotusvaihe WAMissa",
          "content": "Kun ryhmäkierrokset on pelattu, muunna WAM pudotuspeliksi yleisnäkymässä; vielä pelaamattomat ryhmäkierrokset poistetaan vahvistuksesi jälkeen. Jokaisesta ryhmästä jatkaa sama määrä pelaajia (enintään niin monta kuin pienimmässä ryhmässä on aktiivisia pelaajia), ensin ryhmävoittajat, sijoitettuina ristiin ryhmien välillä: kahdella ryhmällä A1 kohtaa B2:n ja B1 kohtaa A2:n. Parillisella ryhmämäärällä saman ryhmän kaksi pelaajaa eivät koskaan kohtaa ensimmäisellä pudotuskierroksella, parittomalla se on mahdollista. Kaavio paritetaan kuten mikä tahansa pudotuspeli (yksin- tai kaksoispudotus); jatkosta jäävät pelaajat sijoittuvat lopputuloksissa ryhmäsijoituksensa mukaan."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Pudotusturnaukset",
      "icon": "🥇",
      "items": [
        {
          "title": "Sijoitus ja kaavion muodostus",
          "content": "Pudotusturnaus turnaus voit valita sijoitustapa (vahvuusluvun, satunnaisen, tai manuaalinen). Tukkupuu on peräisin sieltä... ei-teho-of-kahdella pellolla, vapaakierrokset sijoitetaan 1. kierroksella. Joukkueiden pudotusturnaus (KNOCKOUT TEAM) on myös tuettu.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Eteneminen",
          "content": "Jokaisen kierroksen jälkeen voittajat etenevät automaattisesti seuraavaan kierroksella. pudotusturnaus joukkueille, joukkueen tulos (lautasumma tai ottelupisteet, riippuen kokoonpanosta) ajaa etenemistä."
        },
        {
          "title": "Pronssiottelu",
          "content": "Kolmannen pisteen playoff välillä semifinal häviäjät voidaan ottaa käyttöön. Se on pariutettu rinnakkain lopullisen ja lasketaan lopulliseen ranking.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Yhteistyökumppanit ja käyttöoikeudet",
      "icon": "🤝",
      "items": [
        {
          "title": "Yhteistyökumppaneiden kutsuminen",
          "content": "Voit kutsua muita sovittelijoita yhteistyökumppaneiksi turnaukseen. Asennusnäyttö näyttää yhteistyökumppanilistan roolimerkkien kanssa. Etsintä tukee paginaatiota, joten kaikki tuomarit ovat löydettävissä jopa suuremmista liitoista.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Käyttöoikeus FULL",
          "content": "Full luvalla yhteistyökumppani voi tehdä kaiken mitä voit: vaihtaa turnauksen asetuksia, määrittää tiekatkoksia, kutsua lisää yhteistyökumppaneita.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Käyttöoikeus OPERATIONS",
          "content": "OPERAATIOT antavat yhteistyökumppanin ajaa live-turnauksen... luoda kierroksia, syöttää tuloksia, lisätä pelaajia, hallita rekisteröintejä, ajaa lähtöselvitystä ilman muutoksia turnauksen perusasetuksiin. Ihanteellinen assistentti tuomareille pelipäivänä.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Tuo ja päivitä SwissChess-tiedostosta",
      "icon": "🔄",
      "items": [
        {
          "title": "Mikä tiedosto?",
          "content": "Turnaustiedosto (.SWT) sellaisena kuin SwissChess sen tallentaa turnauksen kansioon — ei .SWK-, .TMP- tai .BAK-tiedostoa. Kierroksen varmuuskopio (.R01, .R02, …) kelpaa, kun se nimetään uudelleen .SWT-päätteiseksi. Henkilökohtaiset sveitsiläiset ja kaikki kaikkia vastaan -turnaukset, joukkueiden sveitsiläiset ja joukkueiden kaikki kaikkia vastaan -turnaukset; ei pudotuspelitiedostoja; enintään 2 MiB. SwissChess 8:n tiedostot tunnetaan; erilainen rakenne hylätään selityksen kera (mitä löytyi, missä — kierros, lauta, pelaaja —, mitä tiedostoa odotetaan ja mitä tehdä) eikä sitä koskaan tulkita väärin.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Päivitä turnaus sen tiedostosta",
          "content": "Jos pidät turnauksen SwissChessissä, lataa sen .SWT-tiedosto jokaisen arvonnan tai tulosten syötön jälkeen toiminnolla “Päivitä SWT:stä” (turnauksen yleisnäkymä tai arvontojen yläpuolella): turnauksesta tulee tiedoston peili. Ennen kuin mitään kirjoitetaan, valintaikkuna näyttää jokaisen muutoksen — tunnistetut, lisätyt, poistetut ja vetäytyneet pelaajat, muuttuneet kierrokset ja tulokset. Pelaajat yhdistetään yksitellen: FIDE ID, DSB:n henkilötunnus (PKZ), ZPS ja jäsennumero, nimi ja syntymäaika, yksilöllinen nimi — ei koskaan arvaten. Tunnistetut pelaajat säilyttävät profiililinkkinsä, sisäänkirjautumisensa ja ilmoittautumisensa; turnauksen asetukset (nimi, tasapisteratkaisut, näkyvyys, tapahtuma) säilyvät. Varmuuskopio “Ennen SWT-päivitystä” tallennetaan ensin, ja se palauttaa kaiken.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Kun päivitys hylkää tai kysyy",
          "content": "Hylätään (mikään ei muutu, viesti nimeää rivit): kaksi samannimistä pelaajaa ilman FIDE ID:tä, PKZ:ta tai syntymäaikaa, sama tunnus kahdesti, kaksi samannimistä joukkuetta, toista lajia oleva tiedosto (henkilökohtainen joukkueen sijaan, eri määrä lautoja), pudotus-, WAM- tai monivaiheturnaus. Kysytään (vahvista kerran): turnauksen ensimmäinen päivitys, jos sitä ei ole luotu tiedostosta, päättynyt turnaus, tiedosto, josta tunnistetaan vain vähän pelaajia, tänne syötettyä tilannetta vanhempi tiedosto sekä sellaisten pelaajien poistaminen, joilla on tili, ilmoittautuminen tai sisäänkirjautuminen. Vinkki: anna pelaajille SwissChessissä FIDE ID, PKZ tai syntymäaika — silloin jokainen lataus tunnistaa heidät varmasti.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Luo turnaus TRF:stä",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF -tuonti",
          "content": "TRF tuonti-ikkunan avulla voit luoda täydellisen turnauksen FIDE TRF (Tournament Report File)... sisältäen pelaajat, kierrokset, parit ja tulokset. Hyödyllistä jatkaa turnaus alkoi toisella työkalulla, tai tuoda arkisto turnauksen analyysi. SwissChess .SWT -tiedostot voi myös tuoda suoraan turnaussivun \"Tuo SWT\" -painikkeella: henkilökohtaiset ja joukkueiden sveitsiläiset ja kaikki kaikkia vastaan -turnaukset (WAM-ryhmän tiedosto tuodaan kaikki kaikkia vastaan -turnauksena), ei pudotusturnausten tiedostoja; tasapisteratkaisujen asetuksia ei oteta tiedostosta, ja joukkueiden pisteytys luetaan tiedostosta, jos se näkyy siinä, muuten käytetään ottelupisteitä 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Tila päätellään kierroksista",
          "content": "Tuodut turnaukset saavat nyt oikean aseman eikä aina \"SETUP\": kaikki kierrokset pelataan → TÄYDETTY, jotkut → IN PROGRESS, none → SETUP. Jos valmiilla turnauksella ei ole päättymispäivää, se on täytetty takaisin alusta alkaen... muuten TRF-tuodut lopulliset tapahtumat katoaisivat hiljaa julkiselta laskulta.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Saksan päivämäärän muoto (PP.MM.VVVV)",
          "content": "Maahantuoja tunnustaa nyt myös sveitsiläisen Chessin TRF-tiedostoissaan käyttämän saksankielisen katkomuodon PP.MM.VVVV.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Julkinen tuomariprofiili",
      "icon": "🪪",
      "items": [
        {
          "title": "Profiilisivu /public/arbiters/…",
          "content": "Valinnaisesti perustaa julkisen tuomari profiili: suodatettavissa, paginated luettelo turnauksista olet ohjannut, tilastot, brändäys, ja sosiaaliset linkit. Näkyvyys oletukset yksityiset... valitsit tarkoituksellisesti /tilin/profiilin.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "TRF-nimimuotojen lunastaminen",
          "content": "TRF-tuonti kerää päätuomarin nimiä ArbiterAliasin nimiin. Voit pyytää peitenimiä profiiliisi ja kaikki vastaavat turnaukset on yhdistetty henkilöllisyytesi.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Paikkasivut lunastamattomille nimille",
          "content": "Hakemattomat peitenimet saavat edelleen kevyen julkisen kantasivun, jossa on \"Claim-profiili\" CTA, joten järjestelmä pysyy selattavana jo ennen profiilien aktiivista käyttöönottoa."
        },
        {
          "title": "Profiilin asetukset (/account/profile)",
          "content": "/account/profile is where you manage näkyvyys, URL-tunniste, identiteetti, brändäys (logo, aksentin väri), sosiaaliset linkit, ja lista ArbiterAliases. URL-tunnisteet ovat ainutlaatuisia."
        },
        {
          "title": "Julkiset API:t ja syötteet",
          "content": "Jokainen tuomari paljastaa julkiset sovellusliittymät (turnaukset, tilastot) sekä iCal- ja RSS-syötteet, valmiina upotettavaksi seurasivustoille tai tilata kalenterit.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Vaaravyöhyke (nollaus ja poisto)",
      "icon": "💣",
      "items": [
        {
          "title": "Kuka voi tehdä mitä",
          "content": "Nollaa ja Poista istua alareunassa /edit sivun ja ovat näkyvissä vain OMISTAJAlle. Molemmat toiminnot vaativat luodin kirjoittamista tarkasti; palvelin tarkistaa luodin ennen mutataatiota.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Nollaus: pelitiedot pois",
          "content": "Nollaa kirjoittaa auto-backup ensin, sitten tapahtumakohtaisesti pudottaa kaikki kierrokset (cascading parit, hallituksen parit, poissulkemiset, tulos huomautuksia), kielletty paria, rekisteröinnit, check-ins, ja taika-link kuponkia. Pelaajat, joukkueet, jäsenet, ja jokainen config pöytä pidetään. Tilanne on setupissa.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Poista: Pyyhi kaikki",
          "content": "Poistaa turnauksen kokonaan. Ennen kuin voit vahvistaa sinun täytyy ladata JSON varmuuskopion TurnausBackup roikkuu turnauksen ja muuten cascade sen kanssa. Dialogissa on konkreettinen vaikutusten yhteenveto ('7 kierrosta, 224 peliä, 64 pelaajaa poistetaan).",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Varoitus: automaattinen varmuuskopiointi pois päältä",
          "content": "Jos automaattinen varmuuskopio ei ole käytössä, Reset-ikkuna kutsuu sen ulos nimenomaisesti. Voit silti jatkaa, mutta valinta on tietoinen."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Monivaiheiset turnaukset: vaiheketjun rakentaminen",
      "icon": "🔗",
      "items": [
        {
          "title": "Mikä on vaihe?",
          "content": "Turnaus voi koostua useista peräkkäisistä vaiheista – esimerkiksi Sveitsin karsintaottelusta, jota seuraa pudotuspelifinaali. Se pysyy yhtenä turnauksena yhdellä julkisella osoitteella; kierrokset, parit ja sijoitukset riippuvat omalta näyttämöllään. Klassisiin turnauksiin tämä ei vaikuta: sisäisesti niillä on tasan yksi vaihe. Enintään kahdeksan vaihetta on mahdollista.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Vaiheketjun luominen ohjatussa toiminnossa",
          "content": "Ohjatun toiminnon tyyppivaihe tarjoaa \"Monivaiheisen\" kortin. Sen jälkeen näkyviin tulee vaiheen rakentaja: yksi kortti per vaihe, jossa on nimi, järjestelmä, kierrosten määrä ja kokoontaitettava konfigurointilohko, joka voidaan järjestää uudelleen vetämällä ja pudottamalla. Jokaisessa kortissa paitsi viimeisessä on siirtymänauha; viimeinen on merkitty lopulliseksi sijoitukseksi.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Mallit",
          "content": "Kolme mallia täyttävät rakentajan yhdellä napsautuksella: 'Karsinta + finaali' (Sveitsi karsinnassa, sitten pudotuspeli), 'Ryhmät + pudotuspeli' (kaikki kaikkia vastaan -ryhmät, ryhmänjohtajat etenevät pudotuspeliin) ja 'Placement-turnaus' (Sveitsi, sitten lohko, joka pelaa jokaisen paikan). Kaikki on muokattavissa jälkikäteen.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Ehdotusavustaja",
          "content": "Syötä odotettu pelaajien tai joukkueiden määrä – valinnaisesti käytettävissä olevat kierrokset budjettina – ja avustaja ehdottaa vastaavia jakoja, esim. 'x sveitsiläisen järjestelmän kierrosta, sitten pudotusturnaus ykkösellä n'. \"Käytä\" muuttaa ehdotuksen vaiheiksi; \"Hylkää\" hylkää sen."
        },
        {
          "title": "Järjestelmät vaiheittain",
          "content": "Valittavissa vaiheittain: sveitsiläinen järjestelmä, kaikki kaikkia vastaan (valinnaisesti jaettuna 2–26 ryhmään, valinnaisesti kaksinkertaisena), pudotuspeli, sijoituskaavio sekä joukkueversiot: joukkueiden sveitsiläinen, joukkueiden kaikki kaikkia vastaan ja joukkueiden pudotuspeli. Säännöt: joukkue- ja yksilövaiheet eivät saa seurata suoraan toisiaan, sijoituskaavio ei voi olla ensimmäinen vaihe ja on toistaiseksi vain yksilöturnauksille. WAM:ia ei tarjota tässä: WAM-turnaus saa pudotuspelivaiheensa, kun muunnat sen pudotuspeliksi ryhmäkierrosten jälkeen (katso WAM-turnaukset).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Vaihekohtainen siirtymäsääntö",
          "content": "Jokainen vaihe viimeistä lukuun ottamatta tarvitsee siirtymäsäännön: kuinka moni jatkaa ('parhaat K', vähintään 2, tai 'parhaat K ryhmästä', vähintään 1 ryhmästä) ja miten heidät sijoitetaan seuraavaan vaiheeseen — 'säilytä sijoitus', 'risteytä ryhmät (käärme)', 'kiinteä sijoituskartta' tai 'käsin päätettäessä'. Ryhmiin jaetun vaiheen on käytettävä sääntöä 'parhaat K ryhmästä'. Pudotuspelivaihe ottaa minkä tahansa määrän jatkajia: kärkisijoitetut saavat vapaakierroksen seuraavaan kahden potenssiin asti. Vain asetuksella 'hylkää ja ilmoita' oleva sijoituskaavio vaatii kahden potenssin — paitsi tasapelisäännöllä 'kaikki tasapisteiset jatkavat'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Vaiheketju lukitaan, kun kierros 1 on olemassa",
          "content": "Vaiheita voidaan luoda, järjestää uudelleen ja poistaa turnauksen ollessa käynnissä eikä kierrosta ole luotu; sen jälkeen vaiheketju on lukittu. Vaiheen pariutusjärjestelmä on joka tapauksessa muuttumaton, eikä viimeistä jäljellä olevaa vaihetta voi poistaa. Rakentaja validoi jatkuvasti ja merkitsee ongelmat niitä aiheuttavalle kortille.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Monivaiheiset turnaukset: siirtymät ja lopullinen sijoitus",
      "icon": "🏁",
      "items": [
        {
          "title": "Vaiheiden etenemispalkki",
          "content": "Pariutussivulla näkyy stepperi jokaisella vaiheella, sen tila (odottaa, aktiivinen, suoritettu), pelattujen kierrosten määrä ja pudotuspelimerkki tarvittaessa. Kierroksia luodaan aina vain aktiivisessa vaiheessa; sukupolven säätimet ovat piilossa muiden vaiheiden välilehdillä."
        },
        {
          "title": "Jatkoon pääsijöiden vahvistaminen",
          "content": "Kun vaihe on pelattu, näkyviin tulee 'Sulje vaihe → tarkastelun eteneminen'. Valintaikkunassa näkyy taulukko karsintarajalla, karsineet ja eliminoidut osallistujat, ratkaisijat, jotka päättivät sekä seuraavan vaiheen sijoitus- tai ensimmäisen kierroksen haarukka. Vasta 'Vahvista eteneminen' jälkeen voidaan luoda seuraava kierros. Jos sijoitukset muuttuvat sillä välin, esikatselu latautuu uudelleen ja se on vahvistettava uudelleen.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Tasatilanteet karsintarajalla",
          "content": "Kolme määritettävissä olevaa käytäntöä: \"tasapisteratkaisu ratkaisee\" (oletus – jos jokainen tasapisteratkaisu on yhtä suuri, valitset karsinnat itse), \"pudotuspelit\" (lisätään pudotuspelivaihe) ja \"kaikki tasapeliin osallistujat etenevät\" (haarukka on pehmustettu byesillä seuraavaan potenssiin kaksi). Peruutetut osallistujat eivät koskaan etene; seuraavat aktiiviset osallistujat siirtyvät ylöspäin ja valintaikkuna sanoo niin.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Uusintaotteluvaiheet",
          "content": "Pudotuspeli tasan kahden osallistujan välillä luodaan pudotuspelivaiheena, ja siksi se putoaa määritettyyn pudotuspelien ratkaisuketjuun, jos se on tasapeli. kolme tai useampi osallistuja pelaa yhden kaikki kaikkia vastaan -sarjan. Jo selvitetyt karsinnat kirjoitetaan välittömästi seuraavaan vaiheeseen ja pudotuspelien voittajat liitetään myöhemmin. Jos useita ryhmiä on sidottu omalle rajalleen kerralla, vain manuaalinen valinta on mahdollista; joukkueen pudotuspeleissä toimii täsmälleen kaksi joukkuetta.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Manuaalinen valinta, uudelleen avaaminen, kirjausketju",
          "content": "Voit myös asettaa määritteet käsin valintaikkunassa; Lasketusta järjestyksestä poikkeava valinta vahvistetaan vielä kerran ja kirjataan omalla nimelläsi. \"Uudelleenavaa vaihe\" kumoaa sulkemisen – vahvistetut karsineet hylätään ja seuraava vaihe menettää listansa. Tämä toimii vain, kun seuraavassa vaiheessa (tai lisätyssä pudotuspelissä) ei ole vielä kierroksia. Molemmat toiminnot näkyvät toimintalokissa \"vaihe suljettu\" / \"vaihe uudelleen avattu\".",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Sijoituskierros",
          "content": "Sijoitussarja pelataan joka paikasta pelkän voittajan sijaan: häviäjät jatkavat pelaamista alemmista sijoituksista, kierrokset on merkitty \"sijoituskierroksella n\" ja yksittäiset ottelut ovat kuin \"ottelu paikasta 5\". Se vaatii kahden potenssikentän – rakennusohjelmassa voit valita väliltä 'pad with byes' ja 'reject and report'. Heippa yläsiemenille."
        },
        {
          "title": "Vaihenäkymät, lopullinen sijoitus ja viennit",
          "content": "Julkinen turnaussivu, parit ja ristitaulukko saavat kaikki vaiheen välilehtinauhan; pudotusvaihe näyttää kaavion ristitaulukon sijaan. Viimeisen vaiheen päätyttyä 'Lopullinen sijoitus' -välilehti sulautuu jokaiseen vaiheeseen: se, joka on saanut enemmän sijoituksia ennen kaikkia aiemmin eliminoituja. Excel-vienti kirjoittaa yhden arkin vaihetta kohti sekä yleisarkin (jossa on osittaisen sijoituksen banneri turnauksen ollessa vielä käynnissä). TRF16 voi kuljettaa vain yhden vaiheen tiedostoa kohden, joten turnauksen yleiskatsauksessa näkyy yksi TRF-painike jokaista vientivaihetta kohden (vain sveitsiläisen järjestelmän ja kaikki kaikkia vastaan -vaiheet – ei pudotuspeli-, sijoitus- tai pudotuspelivaiheita). DWZ-vienti sen sijaan kattaa koko turnauksen kaikissa vaiheissa.",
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
      "title": "Pudotusturnauksen muunnelmat: kaksoispudotus ja ratkaisupelit",
      "icon": "🌳",
      "items": [
        {
          "title": "Yksinkertainen pudotus ja kaksoispudotus",
          "content": "Valitse \"Knockout Settings\" -kohdasta hakasulkeiden muoto: yksi- tai kaksoispoisto. Tuplapudotuksessa häviäjä voittajien sarjasta putoaa häviäjien joukkoon ja jää ulos vasta toisen tappion jälkeen; voittajakierroksen häviäjät kohtaavat vastaavan häviäjien kierroksen voittajat, joten välitöntä uusintaottelua ei ole. Kaksoispudotus ei ole vielä käytettävissä joukkueen pudotuspeleissä – asetus voidaan tallentaa, mutta kierroksen 1 luominen hylätään.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Suurfinaalin tila",
          "content": "Vain kaksoispudotus: \"Yksittäisellä finaalilla (ei nollausta)\" suuren finaalin voittaja voittaa turnauksen, vaikka hän tulisi häviäjien sarjasta. \"Haarukalla nollaus (reilu kaksoisfinaali)\" on yksi nollauspeli, jos häviäjiä pelaava pelaaja voittaa ensimmäisen finaalin – silloin molemmilla on tasan yksi tappio. Tasattu finaali on aina päätettävä käsin.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Ratkaisutapa tasan päättyneille otteluille",
          "content": "Neljä tilaa: 'manuaalinen' (tuomari valitsee voittajan), 'vain armageddon', 'blitz playoff → armageddon' ja 'FIDE-ketju: rapid → blitz → armageddon'. Rapid- ja Blitz-vaiheet ovat kumpikin kaksi peliä, armageddon yksi. Harmageddon on epäsymmetrinen: Valkoisen täytyy voittaa, tasapeli lasketaan mustan voitoksi – minkä vuoksi ketju päättyy aina siihen. Peliajat pikashakille, blitz- ja armageddonille (valkoinen/musta) on määritetty rinnalle.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Miten ratkaisukierros etenee",
          "content": "Kun luot seuraavan kierroksen, järjestelmä luo erillisen ratkaisukierroksen vain vedetyille otteluille – joka sisältää vain vaikuttaneet parit ja merkitty vaiheeseen (pikashakin ratkaisupelit, blitz-pudotuspeli, armageddon). Pelaa tuo kierros ja luo sitten seuraava kierros uudelleen. Joukkueet pelaavat pikashakkia ja blitziä kaikki pöydät, kun taas armageddon on vain pöytä 1, ja tasapeli menee vierasjoukkueelle."
        },
        {
          "title": "Tasan päättyneiden otteluiden ratkaiseminen käsin",
          "content": "Manuaalisessa tilassa – tai kun ketju on loppunut – järjestelmä raportoi, että ainakin yksi ottelu päättyi tasapeliin. \"Ratkaise vedetyt pudotuspelit\" -valintaikkunassa voit valita voittajan ottelua kohden ja luoda siitä seuraavan kierroksen. Päätös on auditoitu ja se voidaan korvata valitsemalla uudelleen."
        },
        {
          "title": "Mikä lukkiutuu kierroksen 1 jälkeen",
          "content": "Heti kun kierros 1 on pariutettu, kaavion muoto, pelit ottelukohtaisesti ja sijoitustapa lukitaan (HTTP 409); ratkaisutapa ja sen aikasäätimet pysyvät muokattavissa. Vedä ja pudota manuaalinen sijoituseditori on käytettävissä vain yksittäisille pudotuksille sijoitustapallä \"manuaalinen\" ja ennen ensimmäistä kierrosta. Monivaiheisen vaiheketjun sisällä pudotusvaihe siementää karsintojaan siirtymävaiheesta, joten turnauksen sijoitustapa ei päde siellä.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Näkymät ja kierrosten nimet",
          "content": "Pariutussivulla voit vaihtaa hakasulkupuun ja kierrosluettelon välillä; kaksoispudotuksessa voittajien sarja, häviäjien sarja ja finaali esitetään erikseen. Julkinen kaavio sijaitsee osoitteessa /public/turnaukset/<slug>/bracket. Kierrosten otsikot ovat johdettuja: finaali, välierä, neljännesfinaali, muuten \"kierros 16/32/…\", plus \"häviäjät R n\", \"suuri finaali\", \"suurfinaali (nollaus)\" ja \"ottelu 3. paikasta\"."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lista, esikatselu ja raporttitiedosto",
      "icon": "🧾",
      "items": [
        {
          "title": "Mistä DWZ-lista tulee",
          "content": "DWZ-luetteloa ei ladata, vaan se synkronoidaan automaattisesti Saksan liiton vahvuuslukuportaalin REST-rajapinnan kautta. /rating-listoissa näkyy DWZ-lista voimassaoloajan, pelaajien lukumäärän ja tuontipäivämäärän kera; lataus- ja uudelleensynkronointipainikkeet koskevat vain FIDE-listoja.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Päivittäinen synkronointi",
          "content": "DWZ-synkronointi suoritetaan päivittäin klo 03:00 ja palvelimen käynnistyessä, jos olemassa oleva luettelo on vanhempi kuin seitsemän päivää. Jos vahvuuslukuportaalin tiedot eivät ole muuttuneet viimeisimmän tuonnin jälkeen, tuonti ohitetaan – \"ei päivitetty\" näyttävä lista on yleensä oikea eikä rikki. Pakotettu uudelleentuonti on käytettävissä vain järjestelmänvalvojan työn laukaisun kautta. Jokainen ajo tuottaa työmerkinnän; DWZ- ja FIDE-tuonnit lukitsevat toisensa, joten palvelin ei koskaan suorita kahta suurta tuontia kerralla.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "DWZ-esikatselu turnauksen sisällä",
          "content": "\"DWZ-esikatselu\" -sarake arvioi uuden DWZ:n jokaisen kierroksen jälkeen Saksan vahvuuslukusääntöjen mukaisesti (kehityskerroin, jossa nuorten kiihtyvyys on alle 20 ja jarrutus alle DWZ 1300 negatiivisella pistemäärällä). Luovutukset ja vapaakierrokset jätetään huomiotta. Luokittelemattomat pelaajat saavat ensimmäisen DWZ:n vasta vähintään viiden pelin jälkeen luokiteltuja vastustajia vastaan. Perusteena on turnauksen alkaessa jäädytetty vahvuusluku. Esikatselu on nimenomaisesti epävirallinen – liiton oma arvio on arvovaltainen.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ-indeksillä on väliä",
          "content": "DWZ näytetään \"vahvuusluku - indeksi\" (esim. 1900 - 65). Indeksi rajoittaa, kuinka pitkälle vahvuusluku voi liikkua, ja se tulee automaattisesti DWZ-luettelosta. Käsin syötetylle pelaajalle ilman indeksiä esikatselussa käytetään vakiintuneiden pelaajien ylärajaa erittäin tiukan aloittelijan ylärajan sijaan. DWZ 0 tarkoittaa \"ei kansallista vahvuuslukua\" – liiton jäsenet, joilla ei ole DWZ:tä, näkyvät luettelossa tällä tavalla."
        },
        {
          "title": "DWZ-raporttitiedoston tuottaminen",
          "content": "Turnauskatsauksen 'Export DWZ' tuottaa XML-tiedoston vahvuuslukuportaalille (skeema DSB_DWZ_TournamentReport 2.5) jokaiselle turnaustyypille. Vain suoritetut kierrokset sisältyvät; Pudotuspelien ratkaisukierrokset (rapid, blitz, armageddon) eivät sisälly, kun taas pudotuspelivaiheet sisältyvät. Joukkuetapahtumat raportoidaan laudalta yksittäispeleinä. Turnauksen tunniste pysyy vakaana toistuvien viennin aikana, jotta korjaukset voidaan täsmäyttää.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Mitä vienti vaatii",
          "content": "Jos pakolliset tiedot puuttuvat, vienti keskeytyy konkreettisella vikaluettelolla sen sijaan, että tuottaisi käyttökelvotonta tiedostoa: pelipaikka, aikaohjaus, aloituspäivämäärä, kelvollinen määrä kierroksia, vähintään kaksi osallistujaa, vähintään yksi arvosteltava peli sekä syntymävuosi ja yksilöllinen aloitusarvo jokaiselle pelaajalle. Viesti nimeää asianomaiset pelaajat – täytä tiedot ja vie uudelleen.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Julkinen liiton pelaajahaku",
          "content": "Haku DWZ-listasta toimii myös ilman sisäänkirjautumista (itserekisteröityminen, pelaajahaku): vähintään kaksi merkkiä, rajoitettu 30 pyyntöön IP:tä kohti minuutissa. Liittopelaajalla on yksi ennätys per seura – aktiivinen on arvovaltainen ja määrittää näytettävän seuran."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Ohjattu toiminto ja asiantuntijatila",
      "icon": "🧭",
      "items": [
        {
          "title": "Ohjattu toiminto",
          "content": "Uudet turnaukset luodaan osoitteessa /turnaukset/uusi viidessä vaiheessa: tyyppi, perusteet, muoto & kierrokset, pisteytys & vahvuusluku, tarkastelu & luo. 'Monivaiheinen'-kortin valitseminen tyyppivaiheessa lisää vaiheen vaiheketjun vaiheen. Tarkastusvaihe näyttää tarkalleen, mitä tallennetaan.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Kierrosmäärän ehdotus",
          "content": "Syötä odotettu pelaajien määrä ja ohjattu toiminto ehdottaa kierrosten määrää (esim. 5 kierrosta 8 pelaajaan asti, 7 32 pelaajaan asti, 9 64 pelaajaan asti). Kuva on ohjeellinen eikä sitä tallenneta. Kaikki kaikkia vastaan- ja pudotusturnauksissa kierrosten määrä johdetaan joka tapauksessa pelaajaluettelosta."
        },
        {
          "title": "Asiantuntijatila",
          "content": "'Vaihda asiantuntijatilaan' avaa /turnaukset/uusi/asiantuntija samalla lomakkeella kuin turnauksen asetukset – jokainen välilehti yhdellä näytöllä, ilman vaiheittaisia ohjeita. Se säästää samaa polkua pitkin, joten tulos on identtinen.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Live-pelilähetys",
      "icon": "🎥",
      "items": [
        {
          "title": "Kolme lähdetyyppiä",
          "content": "'Broadcast'-välilehdellä määrität suoran lähteen: 'PGN URL' (jatkuvasti päivittyvä PGN-tiedosto, jonka on julkaissut DGT LiveChess, LiveChess Cloud tai Lichess -lähetykset), 'PGN-lataus' (tiedosto enintään 2 Mt; uudelleenlataus korvaa aiemmat pelit) tai 'DGT LiveChess'in suora yhteys palvelimeen (Cuhes verkkoon). 'testaa yhteys' -painike). Pollausväli on konfiguroitavissa.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Välityspalvelu pilviasennuksiin",
          "content": "Jos OpenPairing toimii pilvessä, se ei voi tavoittaa paikkaverkkoa. Suorita siinä tapauksessa mukana toimitettu viestiskripti (scripts/broadcast-relay.ts) turnauksen kannettavassa tietokoneessa LiveChess-osoitteella, sisäänotto-URL-osoitteella ja tunnuksella, joka näytetään lähteen luomisen yhteydessä; se työntää pelejä ulospäin.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Pelien yhdistäminen pareihin",
          "content": "Pelit yhdistetään pariliitoksiin tässä järjestyksessä: manuaalinen kartoitus, sitten taulun numero PGN:stä (konfiguroitavalla laudan numeron poikkeuksella) ja lopuksi nimien täsmäytys. Jos se pysyy epäselvänä, peli merkitään vertaamattomaksi, eikä sitä koskaan arvaa – voit määrittää sen itse valintaikkunassa.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Tuloksia lähetyksestä",
          "content": "Vaihtoehtoisesti lähetys voi ehdottaa tuloksia. Ehdotukset laskeutuvat samaan jonoon pelaajien lähetysten kanssa, eikä niitä koskaan sovelleta automaattisesti – hyväksyntä jää sinulle.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Julkinen pelisivu",
          "content": "Katsojat katselevat tauluja osoitteessa /public/turnaukset/<slug>/games: kaavio, kellot, tulos ja pelin katseluohjelma siirtojen läpi astumiseen; live-pelit lajittuvat ensin ja sivu päivittyy. Kierroksen tai koko turnauksen PGN voidaan ladata. Chess960-pelit jäsennetään oikein.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Kuvat, valokuvat ja turnausteksti",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banneri ja kuvagalleria",
          "content": "Media-välilehdellä voit ladata julkisen turnaussivun yläreunaan bannerin ja enintään 20 galleriakuvaa (5 Mt kukin, JPEG/PNG/WebP; niiden kokoa muutetaan palvelinpuolella ja tallennetaan WebP-muodossa). Järjestä ne uudelleen vetämällä; kuvatekstit ovat valinnaisia.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Pelaajien kuvien hyväksyminen",
          "content": "Pelaajat voivat lähettää omia kuviaan portaalin kautta. Ne näkyvät vain hyväksynnän jälkeen kohdassa Odottaa hyväksyntää. vain hyväksytyt galleriakuvat ovat aina julkisia. Tekstitykset on poistettu HTML-palvelinpuolelta.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Turnauksen kuvaus",
          "content": "'Kuvaus'-välilehdellä on rich-text-editori (otsikot, luettelot, lainaukset, linkit, taulukot) julkisella sivulla näkyvää vapaamuotoista turnaustekstiä varten. Tekstiä voidaan ylläpitää sekä saksaksi että englanniksi."
        },
        {
          "title": "Olemassa olevan turnauskutsun tuominen",
          "content": "Uudelleen kirjoittamisen sijaan lataa olemassa oleva ilmoitus muodossa.docx,.odt,.pdf tai.rtf (enintään 10 Mt). Teksti muunnetaan ja pysyy muokattavissa editorissa; kuvia ei siirretä. Tarkista se ennen tallentamista – tuonti korvaa nykyisen tekstin.",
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
      "title": "Toimintaloki ja tuloskiistat",
      "icon": "📜",
      "items": [
        {
          "title": "Turnauksen historia",
          "content": "\"Activity\"-välilehti tallentaa kaikki turnauksen muutokset - parien luomisesta tulosten korjauksiin ja vaiheen sulkemiseen. Suodata vakavuuden (tiedot, huomautus, kriittinen), toimijan (tuomari, järjestelmä, portaalin pelaaja), kokonaisuuden ja aika-alueen mukaan; jokainen merkintä laajenee ennen/jälkeen -vertailuksi. Omistaja voi viedä lokin CSV-muodossa.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Julkinen historia",
          "content": "Osa tapahtumista näkyy myös osoitteessa /public/turnaukset/<slug>/activity. Henkilökohtaiset kentät (sähköposti, puhelin, syntymäaika, osoite, jäsenyys ja FIDE-numerot) poistetaan ja sisäiset tapahtumat pysyvät kokonaan yksityisinä.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Tuloskiistat",
          "content": "Kun pelaaja haastaa vahvistetun tuloksen, syntyy kiista. /turnaukset/<id>/disputes listaa kaikki tapaukset, joissa on kierros, pelaajat, vaadittu tulos, syy ja tila (odottaa, ratkaistu, hylätty). Sivua ei ole tällä hetkellä linkitetty välilehtipalkista ja se avataan osoitteen kautta. Kiistan ratkaiseminen voi sisältää korjatun tuloksen – se kirjoitetaan takaisin pariutukseen, taulun tulokseen ja kierroksen tulokseen ja auditoidaan.",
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
      "title": "Varmuuskopiot, palautus ja tuonti",
      "icon": "💾",
      "items": [
        {
          "title": "Automaattiset palautuspisteet",
          "content": "Ennen riskialtista toimintaa järjestelmä ottaa varmuuskopion itsestään. Triggeri on lueteltu seuraavien joukossa: parien luominen, parien muodostaminen uudelleen, parien muokkaus, tulos ohitettu, kierroksen poisto, pelaajien joukkotuonti, tyypin muunnos ennen palautusta – plus \"manuaalinen\" itse luomillesi pisteille.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Palauttaminen ja lataaminen",
          "content": "Varmuuskopiot-välilehdellä jokainen piste voidaan ladata, poistaa tai palauttaa. Palauttaminen korvaa kaikki nykyiset turnaustiedot varmuuskopion tiedoilla — valintaikkuna ilmoittaa, että tätä ei voi kumota, ja ensin otetaan automaattisesti \"ennen palautusta\" -piste."
        },
        {
          "title": "Turnauksen luominen varmuuskopiotiedostosta",
          "content": "Turnausluettelossa on 'Tuo varmuuskopio': JSON-varmuuskopiotiedostosta tulee uusi turnaus – hyödyllinen turnauksen haltuunotto toisesta asennuksesta tai arkistoidun tapahtuman tekeminen uudelleen luettavaksi.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Tuonti TRF-URL-osoitteesta",
          "content": "\"Import from URL\" hakee FIDE TRF -tiedoston suoraan julkisesta osoitteesta (esim. Lichess Swiss TRF -vienti tai SwissChessin, JaVaFon tai bbpPairingsin tuottama linkki) ja luo uuden turnauksen pelaajilla, kierroksilla ja tuloksilla. Vain TRF-tiedostot hyväksytään; sisäiset osoitteet on estetty ja koko ja kesto on rajoitettu.",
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
          "title": "Ota se käyttöön ja valitse tila",
          "content": "'Chess960 (Fischer Random)' -kytkin saa jokaisen pelin alkamaan arvotusta alkuasemasta; pariutus, värit ja vahvuusluvut eivät muutu. Paikkatila päättää, kuinka usein uusi sijoitus arvotaan: yksi paikka koko turnaukselle, yksi per kierros (tavallinen valinta) tai yksi per peli/pöytä.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Alkuasemien numerot",
          "content": "Asemat tunnistetaan niiden Scharnagl-numerolla 0 - 959; numero 518 on klassinen lähtökohta. 'Yksi paikka koko turnaukselle' -tilassa voit kiinnittää kiinteän numeron; jättäen kentän tyhjäksi arvotaan satunnaisesti, kun kierros 1 on luotu."
        },
        {
          "title": "Muuttaminen ja uudelleenarvonta",
          "content": "\"Vaihda sijaintia\" antaa sinun asettaa toisen numeron kierrokselle tai yhdelle pelille, syöttää kelvollisen Chess960 FEN:n, piirtää uudelleen tai piirtää uudelleen jokaisen kierroksen pelin; FEN voidaan kopioida tauluja ja näyttöjä varten. Chess960-kytkin itse lukittuu, kun kierros 1 on pariutettu - kierroskohtaiset asennot pysyvät vaihdettavissa.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Lisää työkaluja turnauspäivään",
      "icon": "🧰",
      "items": [
        {
          "title": "Muiden tuomareiden turnausten tarkastelu",
          "content": "Välimiehenä voit lukea kaikki turnaukset alustalla – yleiskatsaukset, pelaajat, joukkueet, parit, sijoitukset, raportit ja asetukset vain katselualueena sekä TRF-, DWZ- ja Excel-tietojen vienti. Henkilökohtaisia ​​tai arkaluonteisia tietoja sisältävät alueet pysyvät piilossa: toimintaloki, yhteistyökumppaneiden luettelo, varmuuskopiot, rekisteröinnit, sisäänkirjautumiset, media ja kiistat. Et voi muuttaa mitään – se vaatii omistajuutta tai yhteistyötä.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Paikalle ilmoittautumisen kojelauta ja QR",
          "content": "Kun sisäänkirjautuminen on käytössä, kojelauta laskee sisäänkirjautuneet, odottavat pelaajat ja pelaajat yhteensä ja näyttää menetelmän sisääntuloa kohden. \"Skannaa QR-koodi\" tarkistaa pelaajat sisään kameran kautta (koodit allekirjoitetaan ja vahvistetaan palvelinpuolella). \"Merkitse poissaolevat ei-aktiivisiksi\" merkitsee jokaisen pelaajan, joka ei ole kirjautunut sisään, inaktiiviseksi kerralla, joten heitä ei yhdistetä.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Pariutusta edeltävä tarkistuslista",
          "content": "Pariutussivulla \"Tarkistuslista\" avaa pelaajakohtaisen yleiskatsauksen, jossa on pisteet, kaikkien kierrosten värihistoria, aiemmat vastustajat, mukaan lukien heidän pisteet, ja kelluntatila (ylös tai alas). Tämä on klassinen tarkistus ennen parien julkaisemista.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Aikataulun automaattinen täyttö",
          "content": "Aikataulu-välilehden 'Automaattinen täyttö' johtaa jokaisen kierroksen päivämäärän alkamispäivämäärästä, aloitusajasta ja aikavälistä (päivittäin, joka toinen päivä, viikoittain tai vapaa tuntimäärä). Yksittäiset päivämäärät voidaan korvata jälkikäteen; 'Tyhjennä' nollaa kaiken."
        },
        {
          "title": "Pelaajien siirtäminen sisarusturnaukseen",
          "content": "Jos joku on rekisteröitynyt väärään osioon, 'Move' siirtää hänet saman tapahtuman toiseen turnaukseen. Tämä toimii vain, kun kumpikaan turnaus ei ole alkanut; lähtösijoitus, pöytäjako ja jäädytetty lähtöarvo lasketaan uudelleen kohteessa, ja siirto auditoidaan.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Tarkistukset ennen 1. kierrosta ja UX-apuvälineet",
      "icon": "⚠️",
      "items": [
        {
          "title": "Lajitteluvaroitus ennen 1. kierrosta",
          "content": "Ennen ensimmäisen kierroksen parittamista järjestelmä tarkistaa, onko osallistujat järjestetty vahvuuslukujen mukaan (ja joukkueiden osalta pöytäjärjestys on oikea). Jos ei, varoitus listaa pelaajia tai laudat ja kuultavissa paahtoleipä myös tulipalot, joten cue ei ole menetetty, jos ikkuna on jäänyt väliin. Voit pariuttaa tai korjata sen ensin.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Ohjeet asetusten yhteydessä",
          "content": "Tiemurtojen, kategorioiden ja palkintojen konfiguraatioruudut sisältävät lyhyitä selityksiä joka termistä. Harvoin käytetyt vaihtoehdot eivät enää vaadi takaisin käsikirjaan.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Tasapisteratkaisut kahdella desimaalilla",
          "content": "Seisovat tietaukoarvot esitetään kahden desimaalin tarkkuudella (esim. 12,50 eikä 12,5). Näin vältytään sekaannukselta pisteisiin ja vastaa DSB:n raportointimallia."
        },
        {
          "title": "Ilmoittautuminen vain kutsulla",
          "content": "Vuonna turnaus setup voit merkitä tapahtuman kutsu vain. Järjestelmä luo salaisen rekisteröintipoletin; rekisteröintisivu on tavoitettavissa vain polete URL. Turnaus pysyy näkyvänä, mutta osallistuminen on valvottua.",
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
      "title": "Hallintopaneelin yleiskatsaus",
      "icon": "🛡️",
      "items": [
        {
          "title": "Pääsy osoitteessa /admin",
          "content": "Käyttäjät, joilla on ADMIN- tai SUPER ADMIN-rooli, saavat oman osion /admin-osiossa kolmella välilehdessä: Työpaikat, järjestelmä ja käyttäjät. ARBITER, PLAYER, ja VIEWER rooleja ei voi tulla ja ohjataan / turnauksiin (tai /me pelaajan).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Roolit ja oikeudet",
          "content": "Viisi roolia, alin ja korkein pääsy: VIEWER (varattu tulevaa tuomarin myöntämää luku-yksinomaista roolia varten; ei voida antaa tässä julkaisussa). PLAYER (omat pelaajatiedot + luku; voi pitää useita toisiinsa liittyviä pelaaja rivit puolesta lasten tai harjoittelijoiden). ARBITER (omat turnaukset + hyväksytyt yhteistyöt). ADMIN (kaikki turnaukset/tapahtumat/rating-lists, käyttäjähallinta ei-admin-tier rooleja). SUPER ADMIN (kaikki edellä, plus edistää muita admin taso, pääsy /api/admin/system, ja tuhoisia työpaikkoja, kuten varmuuskopiointi-Purge). Vain nykyinen SUPER ADMIN voi myöntää ADMIN tai SUPER ADMIN.",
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
      "title": "Toisena käyttäjänä toimiminen",
      "icon": "🎭",
      "items": [
        {
          "title": "Kirjaudu sisään toisena käyttäjänä",
          "content": "Käyttäjät-välilehdestä ADMIN voi esittää toista käyttäjää. Alkuperäinen admin pysyy yhteydessä taustalla.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banneri ja turvallisuus",
          "content": "Vaikka imitaatio on aktiivinen, jokaisella sivulla on banneri, jossa on käyttäjän nimi ja alkuperäisen admin nimi. Banneri istuu normaalissa asiakirjan virtaus (ei tahmea), joten se ei ole päällekkäin navbar."
        },
        {
          "title": "Toisena käyttäjänä toimimisen lopettaminen",
          "content": "POST /api/auth/end-impersonation päättää istunnon ja palauttaa alkuperäisen tilin. Nimettömät soittajat saavat 401, aidot soittajat ilman aktiivista imitaatiota saavat 400... puhdas tila koodit seurantaa varten.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Käyttäjänhallinta",
      "icon": "👤",
      "items": [
        {
          "title": "Käyttäjien listaus ja luonti",
          "content": "Käyttäjät-välilehti listaa jokaisen tilin sähköpostilla, roolilla ja luomispäivällä. \"Luo uusia\" säännöksiä käyttäjä väliaikaisesti salasanalla... että salasana näytetään kerran."
        },
        {
          "title": "Muuta rooli",
          "content": "Napsautus muuttaa käyttäjän roolia. Bootstrap järjestelmä admin on suojattu vahingossa demotion... se ei voida alentaa ARBITER tai PLAyer.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Nollaa salasana",
          "content": "'Nollaa salasana' luo uuden väliaikaisen salasanan käyttäjälle. Käyttäjää kehotetaan muuttamaan sitä seuraavalla kirjautumisella."
        },
        {
          "title": "Poista käyttäjä",
          "content": "Poistamalla käyttäjä kascades läpi turnaukset per skeema; se pitäisi tehdä tarkoituksellisesti."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Taustatyöt ja manuaaliset käynnistykset",
      "icon": "⚙️",
      "items": [
        {
          "title": "Suorita työt",
          "content": "Jobs-välilehdestä voit manuaalisesti käynnistää kolme taustatyötä: DWZ synkronointi (uudelleentuo vahvuuslukulista), DB varmuuskopio (PostgreSQL dumping), ja varmuuskopio puhdistus (poistaa vanhoja varmuuskopioita / säilytyskäytäntö). Jokainen alku nauhoittaa JobRun-rivin.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Reaaliaikainen tuloste (SSE)",
          "content": "Samalla kun työ ajaa sen lähtövirrat selaimeen kautta Server-Sent Tapahtumat. Näet edistymistä, virheitä ja lopullista tilaa ilman lataamista."
        },
        {
          "title": "Työhistoria",
          "content": "JobRuns jatkuu aloitus/loppu aikaleimat, kesto, poistumistila, ja tuloste snippet. Käyttäkää historiaa tarkistaaksenne esimerkiksi viime yön varmuuskopio onnistui."
        },
        {
          "title": "DWZ-pakkosynkronointi",
          "content": "Manuaalinen DWZ-laukaisin ei välitä välimuistista ja tuo DSB-listan kokonaan uudelleen. Hyödyllistä, kun himmeä data viipyy luettelon muutoksen jälkeen.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Järjestelmän tila",
      "icon": "📈",
      "items": [
        {
          "title": "Tietokanta ja migraatiot",
          "content": "Järjestelmän välilehti luotaa DB-yhteyden ja näyttää viimeisimmän sovelletun Prisman siirtymän. Auttaa vahvistamaan, että kaikki juoksukapselit/kontit ovat samassa juonessa."
        },
        {
          "title": "Cron-tila",
          "content": "Jokaisen sisäänrakennetun cron (DWZ synkronointi, varmuuskopio, varmuuskopio puhdistus, päivittäinen yhteenveto) aikaleima viimeisen onnistuneen ajon näytetään. Puuttuva maahantulo tarkoittaa, että työ ei ollut käynnissä tai työkyvytön."
        },
        {
          "title": "Ympäristömuuttujat",
          "content": "Kriittiset env-muuttujat (DATABASE URL, NEXTAUTH URL, SMTP *, ADMIN NOTIFICATION EMAIL jne.) on lueteltu siten, että niiden läsnäolosta ei ole näyttöä. Antaa sinun havaita asetusaukkoja vuotamatta salaisuuksia.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Suoritusaikatiedot",
          "content": "Näytetään solmuversio, palvelimen aika ja säiliön solmukasan kansi (1536 MB). Korkki on tarkoituksellinen: se pinnaa muistitilanteita ennen ytimen OOM-tappaja lopettaa prosessin."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Virheilmoitukset",
      "icon": "📧",
      "items": [
        {
          "title": "Vastaanottaja",
          "content": "ADMIN NOTIFICATION EMAIL:in konfiguroitu henkilö vastaanottaa kriittisiä sähköpostiviestejä. Jos hälytys ei ole päällä, hälytykset pudotetaan hiljaa."
        },
        {
          "title": "Mikä aiheuttaa hälytyksen",
          "content": "Hälyttää tulen: HTTP 5xx vastaukset, seurataan 4xx koodit (403/409/413), epäonnistunut tuonti (vahvuuslukulistat, TRF), epäonnistui varmuuskopiot, ei havaittu poikkeuksia, ja OOM keskeyttää.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Kaksoiskappaleiden poisto",
          "content": "Identtiset virheet ovat sulautuneet liukuikkunan päälle (sormenjälki + luokka), joten 5xx myrsky ei tuota satoja sähköposteja. Ikkunan pituus on konfiguroitava ADMIN NOTIFICATION DEDUP MINUTES kautta."
        },
        {
          "title": "OOM-tarkkailija (Sidecar)",
          "content": "Erillinen Docker-kontti katselee sovelluskontin lokit OOM/Abort-malleja ja lähettää admin vaikka sovellusprosessi ei enää toimi. Pysytte ajan tasalla vaikeissa kolareissa.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Päivittäinen yhteenveto",
          "content": "Valinnaisesti cron lähettää päivittäin sulate jokaisen hälytyksen viimeisen 24 h... mukaan lukien ne tukahduttavat deduplikaatio. Hyödyllistä havaita asioita, jotka lensivät tutkan alle.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Hakemistot, rankinglistat ja tarkastusloki",
      "icon": "🗂️",
      "items": [
        {
          "title": "Muut järjestelmänvalvojan välilehdet",
          "content": "Töiden, järjestelmän ja käyttäjien lisäksi on \"Seurat\"-välilehti ja - vain SUPER_ADMIN - \"Tarkastusloki\". Tarkastuslokissa luetellaan käyttäjätapahtumat (luotu, päivitetty, rooli vaihdettu, poistettu, toisena esiintynyt, salasanan palautus) ja muutokset järjestelmäasetuksiin aikaleiman, toimijan ja vaikutuksen alaisen tilin kanssa, 50 merkintää sivulla.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Seurahakemiston ja rankinglistojen uudelleenrakentaminen",
          "content": "Julkinen seurahakemisto ja pelaajien sijoitukset johdetaan vahvuuslukulistaista, ja ne muodostetaan uudelleen jokaisen onnistuneen DWZ- tai FIDE-tuonnin jälkeen (työlajit \"seurahakemiston uusiminen\" ja \"rankingrebuild\"). Epäonnistunut uudelleenrakennus jättää itse tuonnin voimassa; Uudelleenrakennus voidaan käynnistää myös käsin, ja kaikki puuttuva saadaan kiinni palvelimen käynnistyksen yhteydessä.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Seurojen koordinaatit",
          "content": "'Seurat'-välilehti on paikka, jossa seurakartan koordinaatit ylläpidetään; niputettu paikkahakemisto täyttää puuttuvat paikat automaattisesti. Seurat, jotka eivät enää näy missään luettelossa, nollataan mieluummin kuin poistetaan, joten kerran syötetyt koordinaatit säilyvät.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Vahvuuslukulistan tuonti (idempotentti)",
      "icon": "🔁",
      "items": [
        {
          "title": "Jatkaminen osittaisen epäonnistumisen jälkeen",
          "content": "Jos vahvuuslukulistan tuonti loppuu osittain (esim. verkon hikka), seuraava ajo jatkuu siitä, mihin se jäi sen sijaan, että se alkaisi alusta. Toteutetaan osittaisten yksilöllisten indeksien avulla (pkz DWZ:lle, fideId FIDE:lle) ja skipDuplicates."
        },
        {
          "title": "Atominen vaihto",
          "content": "Listan uudelleen lataaminen ei ensin pyyhi vanhaa taulukkoa... Vain lopussa järjestelmä muuttuu atomimaisesti uuteen luetteloon, joten tyhjää hakuikkunaa ei ole.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Osittain piilotetut tiedot",
          "content": "Julkisessa haussa ei paljasteta vielä valmistunutta tuontia. Pelaajat eivät koskaan näe puoliladattua listaa keskellä tuontia."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Tekoälyavustajat (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Mitä MCP-palvelin tarjoaa",
          "content": "OpenPairing ylläpitää Model Context Protocol -palvelinta osoitteessa /api/mcp (Streamable HTTP), joten tekoälyavustajat, kuten Claude, voivat hakea shakkitietoja suoraan. Julkiset työkalut eivät vaadi tiliä: julkaistut turnaukset tilanteineen, pareineen, ristitaulukoineen, pudotuspelikaavioineen, aikatauluineen ja PGN-muotoisine peleineen, DWZ/FIDE-pelaajahaku ja vahvuuslukuhistoria, klubit, rankinglistat sekä vanha DWZ-arkisto.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Asetustiedosto HTTP-asiakasohjelmille",
          "content": "Asiakasohjelmat, jotka hyväksyvät MCP-etäpalvelimia JSON-muotoisessa mcpServers-määrityksessä (esimerkiksi Cursor), tarvitsevat vain tämän merkinnän, eikä tiliä tarvita. Claude Desktop -sovelluksessa tai claude.ai-palvelussa lisää sen sijaan yllä oleva osoite mukautetuksi liittimeksi (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (komentorivi)",
          "content": "Suorita tämä komento projektissasi rekisteröidäksesi palvelimen Claude Code -työkaluun; lisää --scope user, niin palvelin on käytettävissä kaikissa projekteissa. Claude Code -työkalussa /mcp näyttää, toimiiko yhteys.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Vain stdio-yhteyttä tukevat asiakasohjelmat",
          "content": "Asiakasohjelmat, jotka voivat käynnistää vain paikallisia ohjelmia (stdio), kuten claude_desktop_config.json Claude Desktop -sovelluksessa, muodostavat yhteyden mcp-remote-sillan kautta. Se vaatii Node.js-ympäristön; npx lataa sen ensimmäisellä käynnistyskerralla.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Tuomarit ja ylläpitäjät: henkilökohtainen API-tunniste",
          "content": "Henkilökohtaisella API-tunnisteella, joka lähetetään Authorization-otsakkeena, tuomarit ja ylläpitäjät saavat käyttöönsä koko valikoiman: turnauksen asetukset, pelaajat, kierrokset, tulokset, viennit ja hallinnan. Tunniste voi tehdä sen, minkä roolisi sallii, joko vain lukuoikeuksin tai luku- ja kirjoitusoikeuksin; peruuttamattomat toiminnot, kuten poistaminen tai nollaaminen, vaativat lisäksi erillisen asetuksen 'Allow destructive actions' (salli tuhoavat toiminnot). Valitse työkalusarja lisäämällä URL-osoitteeseen ?profile=lean (90 työkalua), core (154, oletus) tai full (187).",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Luo API-tunniste", "url": API_TOKENS_URL }
        },
        {
          "title": "Tunniste Claude Code -työkalussa ja stdio-asiakasohjelmissa",
          "content": "Claude Code -työkalussa välitä tunniste valitsimella --header esitetyllä tavalla. Lisää mcp-remote-sillan args-kohtaan \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" ja aseta env-kohdassa OPENPAIRING_AUTH arvoon \"Bearer opk_…\", jolloin tunniste ei näy prosessiluetteloissa.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Projektin rakenne ja käytännöt",
      "icon": "📁",
      "items": [
        {
          "title": "Kansiot",
          "content": "src/app/ (Next.js App Router), src/lib/ (liiketoiminnan logiikka), src/komponentit/ (UI), prisma/ (kaavio, siirtymät, siemenet), e2e/ (Playwright-testit + kalusteet), bin/ (ulkoinen paritus binäärit). Polku alias '@/' viittaa 'src/'."
        },
        {
          "title": "Lue CLAUDE.md ja AGENTS.md",
          "content": "Molemmat tiedostot repo-juuren projektin säännöt. He liputtavat, että Next.js 16 on rikkoa muutoksia..."
        },
        {
          "title": "Tekniikan pino",
          "content": "Seuraava.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + valtakirjat, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (ulkoinen)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM-komentosarjat",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (kehityspalvelin osoitteessa localhost:3000), npm run build (tuotantoversio), npm run lint (ESLint), npm test (Vitest kerran), npm run test:watch (Vitest seurantatilassa)."
        },
        {
          "title": "Nouda ulkoiset binäärit",
          "content": "npm run install-bbp lataa bbpPairings-ohjelman kansioon ./bin/. npm run install-javafo lataa vaihtoehtoisen JaVaFo-ohjelman. Ilman niitä sveitsiläisen järjestelmän parien muodostus epäonnistuu."
        },
        {
          "title": "Seed-data",
          "content": "npm run seed suorittaa tiedoston prisma/seed.ts ja luo noin 70 esittelyturnausta kaikista seitsemästä turnaustyypistä (kaikki tilat) sekä tapahtuman ja kaksi vahvuuslukulistaa. Kaikilla on etuliite 'DEMO ' (slugit 'demo-…'); vanhemman seedin 'TEST '-rivit siivotaan. Offline-versio lataa samat tiedot tyhjästä turnauslistastaan ('Lataa esittelyturnaukset') ja poistaa täsmälleen ne tiedot uudelleen."
        },
        {
          "title": "End-to-end-testit",
          "content": "npm run test:e2e käynnistää Playwright-testit skriptillä ./e2e/run.sh. test:e2e:api ajaa vain API-ajurin, test:e2e:ui vain käyttöliittymäajurin. Molemmat käyttävät samoja testiaineistoja kansiosta e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Tietokanta ja Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Migraation luominen",
          "content": "npx prisma migrate dev --name <name> tuottaa uuden siirtymän muutetusta prisma/schema. Prisma ja soveltaa sitä dev DB."
        },
        {
          "title": "Clientin uudelleengenerointi",
          "content": "npx prisma tuottaa virkistää syntynyt Prisma asiakas. Tuotospolku: src/generated/prisma"
        },
        {
          "title": "Skeeman mallit",
          "content": "Ydinmallit: Käyttäjä, Turnaus, Pelaaja, Team/TeamJäsen, Pyöreä, Paritus, TeamPairing / BoardPairing. Asetukset: TiebreakConfig, CategoryConfig, PalkintoConfig, ReportLayout. Admin/ops: JobRun, TurnausYhteistyö, Virheilmoitus, Varmuuskopiointi, MagicLinkToken, SalasanaNosta."
        },
        {
          "title": "Paikallinen Postgres",
          "content": "Docker säveltää -d aloittaa PostgreSQL 16 kontti sekä varmuuskopio ja OOM-vahti sivuvaunut. Caddy-profiili aktivoituu vain \"prodissa.\""
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testit",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest-asetukset",
          "content": "vitest.config.ts on ottanut käyttöön maailmanlaajuiset (ei kuvausta/se/odota tuontia) ja tuntee \"@/\" -nimen. Asetustiedosto: src/testi/setup-intl.ts (i18n kalusteet)."
        },
        {
          "title": "Suorita yksittäinen testi",
          "content": "npx vitest run src/lib/luokka. npx vitest run src/lib/tiebreak/koya.test.ts Testit elävät testeissä / kansioissa lähteen vieressä."
        },
        {
          "title": "Todelliset TRF-testiaineistot",
          "content": "e2e/liitokset/ sisältää 11 todellista SwissChess TRF -tiedostoa savuvaljaita varten. Kun muutetaan tiedostomuotoa I/O, testataan aina oikeita tuottajatiedostoja, ei vain käsin tehtyjä näytteitä.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "E2e/run.sh tuntee \"apin\" ja \"uin\" kuljettajat. Strategiamalli mahdollistaa saman testitapauksen ajamisen joko HTTP-pyynnön tai UI:n nopean palautteen ja realistisen regression yhdessä sviitissä."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Laajennuspisteet",
      "icon": "🧩",
      "items": [
        {
          "title": "Pariutusohjelman lisääminen",
          "content": "Luo uusi moottori, joka toteuttaa moottorin käyttöliittymän src/lib/parituksessa/ ja rekisteröi sen tehdasmoottoriin.ts. Viestintä on kautta TRF (trf-kirjoitin.ts ja output-parser.ts). Round-Robin käyttää Berger taulukoita eikä tarvitse ulkoista binääri."
        },
        {
          "title": "Tasapisteratkaisun lisääminen",
          "content": "Kirjoita puhdas funktio src/lib/tiebreak/ allekirjoituksella (konteksti: TiebreakContext) => numero[] ja rekisteröi se rekisteriin.ts. Team variantteja peilaa se joukkue-registry.ts / joukkue-calculator.ts. Testit sijainnilla testit /."
        },
        {
          "title": "Luokkasuodattimet",
          "content": "src/lib/category/ määrittelee neljä suodatintyyppiä: AGE (nuoret), AGE_MIN (seniorit), RATING ja GRADE (koululuokkien väli). Uudet suodattimet noudattavat samaa kaavaa: puhdas funktio + Zod-skeema hakemistossa src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Kansainvälistyminen",
      "icon": "🌍",
      "items": [
        {
          "title": "next-intl-asetukset",
          "content": "Seuraava-intl oletuksena locale saksa, eväste-pohjainen, ei URL etuliite. Käännökset elävät viestissä/de.json ja viestit/en.json. Server-side kautta getKäännykset() alkaen next-intl / server."
        },
        {
          "title": "Ohjesivu on erillinen",
          "content": "Tällä ohjesivulla (src/app/app/help/content.ts) on tarkoituksellisesti omat kirjaimet (sisältöDe ja sisältöEn), ei viestejä/. Tämä pitää in-app ohjetekstit ja ohjeen yleiskatsaus irrotettu... testi src/i18n/ tests /tournament-help-keys.test.ts suojaa rajaa."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentointi ja autentikointi",
      "icon": "🔬",
      "items": [
        {
          "title": "Palvelimen käynnistyskoukut",
          "content": "Src/instrumentation.ts toteuttaa Next.js' register() (env validointi, admin bootstrap, DWZ + varmuuskopio-purku crons, käsittelemätönReploration/uncoundoptions käsittelijät) ja onRequestError(), joka siirtää reitin käsittelijät virheet admin ilmoittaja."
        },
        {
          "title": "Auth-apufunktiot",
          "content": "Src/lib/auth-helpers.ts tarjoaa vaatimuksenAuth(), requireTournamentAccess() (omistus + yhteistyökumppani tarkistaa), ja vaatiaAdmin() (ADMIN rooli). API-reittejä olisi aina vartioitava yksi näistä auttajista eikä tapauskohtaisia tarkastuksia."
        },
        {
          "title": "Ylläpidon ilmoittaja",
          "content": "Src/lib/notify/nofify-admin.ts on kuulutusten keskitetty yhteyspiste. Se ei koskaan heittää, deduplicates sormenjälki+ luokka+ikkuna, ja on kytketty kautta SMTP. Luokat säilytetään src/lib/notify/categories.ts (HTP 5XX, BACKUP FAILURE, TUONTI FAILURE, UNCAGHT EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
