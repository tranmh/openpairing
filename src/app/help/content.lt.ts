import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (lt); structure mirrors content.ts.
export const contentLt: HelpContent = {
  "pageTitle": "Pagalba",
  "pageSubtitle": "Sveiki atvykę į OpenPairing — šachmatų turnyrų valdymo sistemą. Čia rasite visų funkcijų apžvalgą.",
  "tocTitle": "Turinys",
  "playerSectionTitle": "Žaidėjams, tėvams ir treneriams",
  "arbiterSectionTitle": "Teisėjams ir turnyrų direktoriams",
  "adminSectionTitle": "Administratoriams",
  "developerSectionTitle": "Programuotojams",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Viešas turnyro rodinys",
      "icon": "🌐",
      "items": [
        {
          "title": "Tiesioginė turnyrinė lentelė ir reitingai",
          "content": "Kiekvienas paskelbtas turnyras turi savo viešą puslapį. Jūs galite peržiūrėti dabartinius taškus su taškų ir tiebreak balai bet kuriuo metu nereikia prisijungti."
        },
        {
          "title": "Poros",
          "content": "Lentelės puslapis rodo dabartinius ir ankstesnius raundus - kas vaidina, kas, lentos numeriai, ir rezultatai."
        },
        {
          "title": "Kryžminė lentelė",
          "content": "Kryžminis rodo visus individualius rezultatus tarp žaidėjų iš pirmo žvilgsnio. Ypač naudinga žiedinio robino turnyrams."
        },
        {
          "title": "Žaidėjų sąrašas",
          "content": "Pilnas visų registruotų žaidėjų, turinčių savo reitingus (Elo, DWZ) ir klubo ryšius, sąrašas."
        },
        {
          "title": "Renginiai ir susiję turnyrai",
          "content": "Keli turnyrai gali būti sugrupuoti į vieną renginį (pvz., Open + U18 + senjorai tą patį savaitgalį arba klasikiniai + žaibo šachmatai tame pačiame festivalyje). Adresu /public/events/[slug] rasite bendrą renginio puslapį su apžvalga ir nuorodomis į kiekvieną turnyrą. Kiekvieno turnyro puslapyje virš navigacijos esanti juosta rodo susijusius turnyrus — vienu paspaudimu galima persijungti tarp jų negrįžtant į renginio puslapį.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Pranešimai apie naujus turus",
          "content": "Viešame turnyro puslapyje palieskite „Pranešti man“, leiskite pranešimus, susiraskite savo vardą (ar starto numerį) ir įrašykite — be paskyros, be el. pašto. Galite pasirinkti iki 20 žaidėjų viename turnyre (pvz., kaip tėvai ar treneris), komandinėse varžybose ir komandas, arba „Visas turnyras“. Iškart po įrašymo atkeliauja patvirtinimas; jei jis neatkeliauja, jūsų įrenginys blokuoja pranešimus. Kai tik teisėjas suporuoja turą, kiekvienam žaidėjui gaunate pranešimą su lenta, spalva ir varžovu (arba „laisvas turas“); komandoms – rungtynes ir, kai tik įvedama sudėtis, lentą ir spalvą. Jei teisėjas pakeičia poras, pranešimas „pakeista“ pakeičia ankstesnį, bet tik paveiktiems žaidėjams; jei turas ištrinamas, rodoma „atšauktos“. Ratų turnyruose pirmasis turas atkeliauja iškart, o kiekvienas paskesnis – kai baigiamas ankstesnis turas. Rezultatai ir turnyrinė lentelė nesiunčiami; senesnis nei 2 valandų pranešimas atmetamas.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Pranešimai: iPhone, sustabdymas, kiekvienam įrenginiui",
          "content": "iPhone ir iPad įrenginiuose (iOS 16.4 ar naujesnė) pranešimai veikia tik pradžios ekrane esančioms svetainėms: Safari naršyklėje palieskite „Share“, pasirinkite „Add to Home Screen“ (Pridėti prie pradžios ekrano), atidarykite naują piktogramą ir ten palieskite „Pranešti man“. Norėdami sustabdyti, vėl atidarykite „Pranešti man“ ir pašalinkite vardus arba pasirinkite „Sustabdyti visus pranešimus“; pranešimus taip pat galite užblokuoti naršyklėje. Viskas baigiasi savaime praėjus 14 dienų po turnyro. Jūsų pasirinkimas galioja tik tam įrenginiui, kuriame jį įrašėte — antrame telefone nustatykite ten. Jei teisėjas atkuria turnyro atsarginę kopiją, pasirinkimai prarandami ir juos reikia įrašyti iš naujo.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Kiosko ekranas žaidimų salėje",
      "icon": "📺",
      "items": [
        {
          "title": "Kas yra kioskas?",
          "content": "Kioskas — tai viso ekrano rodinys be naršyklės elementų televizoriams ar projektoriams žaidimų salėje. Jis automatiškai kaitalioja poras, turnyrinę lentelę, naujausius rezultatus, kryžminę lentelę, atkrintamųjų lentelę ir komandų turnyrinę lentelę — be navigacijos juostos ir spausdinimo reklamjuostės. Atidarykite /public/kiosk/<slug> tiesiogiai arba paprašykite teisėjo pasinaudoti nustatymų puslapiu.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Rezultato pateikimas kioske",
          "content": "Kai arbitras įjungia rezultatų įrašą (pateikti = 1 kiosko URL), galite bakstelėkite savo vardą, matyti savo sąsają ir pranešti rezultatą (White / Draw / Black). Pateikimas pasirodo kaip \"laukiama\" arbitro prietaisų skydelyje ir yra patvirtintas ten.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Išoriniai puslapiai",
          "content": "Kioskas taip pat gali pasukti išorinius tinklalapius (rėmėjų svetaines, tvarkaraščius, federacijas) tarp turnyro peržiūrų per iframe. Kai kurios svetainės blokuoja iframe įterpimą - kad tampa matomas bėgimo metu."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Registracija internetu",
      "icon": "📝",
      "items": [
        {
          "title": "Savarankiška registracija",
          "content": "Jei turnyro direktorius suteikė galimybę užsiregistruoti internete, galite užsiregistruoti tiesiogiai viešame turnyro puslapyje. Įveskite savo vardą, klubą ir pasirinktinai FIDE ID arba nacionalinį reitingo numerį."
        },
        {
          "title": "DSB žaidėjų paieška",
          "content": "Registracijos metu galite ieškoti savo vardo Vokietijos šachmatų federacijos duomenų bazėje. Jūsų DWZ reitingas ir klubo duomenys yra automatiškai užpildyti.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Registracijos statusas",
          "content": "Priklausomai nuo nustatymų, jūsų registraciją peržiūrės ir patvirtins turnyro direktorius arba ji bus priimta nedelsiant."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Žaidėjo portalas ir paskyra",
      "icon": "🔑",
      "items": [
        {
          "title": "Prieiga magiška nuoroda",
          "content": "Per žaidėjų portalą galite peržiūrėti savo asmeninius turnyro duomenis. Prieiga yra per magišką nuorodą išsiųstas į jūsų el. laišką - nėra slaptažodžio reikia."
        },
        {
          "title": "Asmeninė apžvalga",
          "content": "Portale matote savo poras, rezultatus ir dabartinę vietą turnyrinėje lentelėje. Būkite informuoti viso turnyro metu."
        },
        {
          "title": "Žaidėjo paskyra (PLAYER)",
          "content": "Registruojant turnyro automatiškai sukuria bevertį PLAYER sąskaitą jums. Prisijungti / prisijungti su magija nuoroda į savo el. laišką - be slaptažodžio ir be atskiro ženklinimo žingsnis.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — jūsų skydelis",
          "content": "Išvardijau visus turnyrus, kuriuos užsiregistravote, su gyvais varžybomis ir tavo sekančia porine. Tėvai ir instruktoriai su keliais registruotais žaidėjais gauna daugelio žaidėjų išdėstymą, kuris rodo vieną kortą kiekvienam žaidėjui.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registruoti kelis žaidėjus",
          "content": "Tėvai ir instruktoriai gali užregistruoti kelis žaidėjus viename sraute. Santykiai (savarankiškai, vaikas, palatoje) yra užfiksuotas - už \"save\", visuomenės profilis yra automatiškai teigė; vaikams, profile-pareikšti yra išsaugotas vaikas padaryti vėliau.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Vaiko perkėlimas į jo paties paskyrą",
          "content": "Kai vaikas pakankamai suauga, atskyrimo procesas perkelia jį iš tėvų ar trenerio paskyros į jo paties PLAYER paskyrą. Perkeliami visi žaidėjo įrašai ir viešas profilis; perkėlimas įrašomas į audito žurnalą.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Viešas žaidėjo profilis",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilio puslapis /public/players/…",
          "content": "Kiekvienas žaidėjas turi viešo profilio puslapį su karjeros DWZ diagrama, gyvenimo statistika (Win- rate pagal reitingą juosta, spalvų balansas, aukščiausios oponentų), ir visą sąrašą turnyrų jie grojo."
        },
        {
          "title": "Profilio perėmimas",
          "content": "Nenurodytas profilis yra lengvas tik skaitymui su \"Claim\" mygtuku. Jūs galite reikalauti elektroniniu paštu nuorodą arba teisę į vietą naudojant walk-in kodą išleido arbitras.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Ženkleliai ir pasiekimai",
          "content": "Profiliai renka turnyro ženkliukus (pvz., stalo herojus, milžiniškas žudikas, klubo debis) ir sukauptus ženklelius visuose renginiuose."
        },
        {
          "title": "Sugrįžtančių žaidėjų atpažinimas",
          "content": "Jei registruojatės el. paštu, kurį sistema jau žino, ji atpažįsta jus kaip sugrįžtantį žaidėją, parodo jūsų esamus duomenis ir pasiūlo perimti profilį."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Akimirkos, priminimai ir ataskaitos",
      "icon": "✨",
      "items": [
        {
          "title": "Akimirkos ir kortelės dalijimuisi",
          "content": "Patvirtinus įsimintinus rezultatus, sistema sukuria akimirkas (milžinų nugalėtojas, pergalių serija, klubo derbis, lentos herojus) ir dalijimuisi skirtas OG korteles 1200×630 (įrašui) ir 1080×1920 (istorijai) formatu.",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Laiškai apie paskelbtą turą",
          "content": "Kai turas yra paskelbtas, gausite el. laišką su savo sujungti - lentos numeris, spalva, ir priešininkas informacija pristatytas į savo pašto dėžutę."
        },
        {
          "title": "T-7 / T-1 priminimai",
          "content": "Cronas siunčia priminimus vieną savaitę ir vieną dieną prieš turnyrą, kad niekas neužmirštų pasirodyti.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Turnyro užbaigimo ataskaita",
          "content": "Po renginio pabaigos gausite asmeninę ataskaitą su savo rezultatais, DWZ peržiūra, galutiniu išdėstymu ir kiekvienu Jūsų uždirbtu akcentu."
        },
        {
          "title": "Pasitraukimas arba laisvo turo prašymas",
          "content": "Iš portalo galite atsiimti arba paprašyti atsisveikinti. Prašymai eiti tiesiai į turnyro direktorius.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Rezultato ginčijimas",
          "content": "Jei patvirtintas rezultatas yra neteisingas, galite ginčyti jį iš portalo. Arbitras mato ginčą savo prietaisų skydelyje ir nusprendžia.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Jūsų duomenys ir teisės (BDAR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Duomenų eksportas",
          "content": "Iš portalo galite atsisiųsti pasirašytą JSON failą, kuriame saugomi visi jūsų duomenys - duomenų perkeliamumas pagal GDPR 20 str..",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Ištrynimas po 7 dienų atidėjimo",
          "content": "Galite paprašyti ištrinti. Po 7 dienų malonės laikotarpio duomenys yra anoniminami, o priklausomi įrašai (registracijos, rezultatai) yra kaskadinami teisingai - istorinio turnyro rezultatai išlieka statistiškai nepakitę.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Atvykimo patvirtinimas",
      "icon": "✅",
      "items": [
        {
          "title": "Atvykimo patvirtinimas QR kodu",
          "content": "Jei turnyro direktorius įjungia registruotis, galite užsiregistruoti vietoje per QR kodą. Tai leidžia organizatoriams žinoti, kas dalyvauja."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Rezultato pateikimas",
      "icon": "📊",
      "items": [
        {
          "title": "Pateikiami rezultatai",
          "content": "Priklausomai nuo turnyro nustatymų, žaidimo rezultatą galite pateikti patys po žaidimo. Yra trys režimai:"
        },
        {
          "title": "Režimas: tvirtina teisėjas",
          "content": "Jūs pateikiate rezultatą ir arbitras atsiliepimus ir patvirtina jį. Kol nepatvirtinta, jis išsaugotas kaip pasiūlymas.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Režimas: patvirtina abu",
          "content": "Abu žaidėjai turi patvirtinti rezultatą. Jei ginčai nesutampa, arbitras sprendžia ginčą.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Režimas: tiesiogiai pateikti",
          "content": "Pateiktas rezultatas nedelsiant priimamas - papildomo patvirtinimo nereikia.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Turnyrinė lentelė ir papildomi rodikliai",
      "icon": "🏆",
      "items": [
        {
          "title": "Kaip reitingai veikia?",
          "content": "Žaidėjai pirmiausia rūšiuojami pagal taškus. Kai žaidėjai yra susieti taškų, tiebreak balai nustatyti galutinį reitingą."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz rezultatas yra taškų visų jūsų priešininkai suma. Kuo stipresnis jūsų priešininkai, tuo didesnis savo Buchholz. Buchholz Iškirpti 1 lašai silpniausio priešininko rezultatas.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn- Berger (SB)",
          "content": "Sonneborn- Berger balas skaičiuoja visus taškus priešininkus, jūs mušti, ir pusė oponentų taškų jūs nupiešė su. Ypač dažnai robinų turnyruose.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Kiti papildomi rodikliai",
          "content": "OpenBairing2 palaiko daugiau nei 25 skirtingų tiebreak sistemų, įskaitant Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter, ir daug daugiau."
        },
        {
          "title": "DWZ peržiūra (neoficiali)",
          "content": "Stulpelis „DWZ peržiūra“ rodo kiekvieno žaidėjo apskaičiuotą naują Vokietijos DWZ reitingą po kiekvieno turo pagal sužaistas partijas. Taikoma DSB Wertungsordnung (Anhang 1.2: raidos koeficientas su pagreitinimu jaunesniems nei 20 metų žaidėjams ir stabdymu žaidėjams, kurių DWZ mažesnis nei 1300, esant neigiamam rezultatui). Pergalės be kovos ir laisvi turai neįskaičiuojami. Oficialų DWZ nustato tik DSB skaičiavimas — ši peržiūra neprivaloma. Spustelėkite žaidėjo vardą turnyrinėje lentelėje, kad pamatytumėte diagramą turas po turo.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Dabartinis ir pradinis reitingas",
          "content": "Ilguose turnyruose (pvz, pusės metų klubo čempionatai) DWZ arba Elo gali keistis tarp raundų. Tada stendai rodo tiek turnyro pradžioje įšaldytą reitingą (naudojamas sėjos ir tiebreak) ir dabartinę tiesioginę reitingą, šalia, kai jie skiriasi. Brėžiniai ir FIDE- atitinkanti tiebreak išlaikyti naudojant pradžios reitingą; tik ekranas atitinka tiesioginę vertę.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Kaip skaityti kryžminę lentelę",
      "icon": "📋",
      "items": [
        {
          "title": "Ką rodo kryžminė lentelė?",
          "content": "Crosstable rodo visus rezultatus tarp žaidėjų matricos. Kiekviename langelyje yra rezultatas prieš atitinkamą priešininką (1 = laimėti, ½ = atkreipti, 0 = nuostolis). Tai yra centrinė apžvalga, ypač ruden-robin turnyrai."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Daugiapakopiai turnyrai",
      "icon": "🔗",
      "items": [
        {
          "title": "Atranka ir finalas viename turnyre",
          "content": "Kai kurie turnyrai vyksta keliais etapais: pirmiausia atranka (Šveicarijos sistema arba ratų turnyro grupės), tada finalinis etapas kaip atkrintamosios varžybos arba vietų lentelė. Tai vis tiek lieka vienas turnyras su vienu viešu adresu — niekada nereikia perjunginėti tarp dviejų turnyro puslapių.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Etapų skirtukai",
          "content": "Virš turnyrinės lentelės, porų ir kryžminės lentelės yra skirtukų juosta su visais etapais. Kiekvienas etapas turi savo lentelę; turų numeriai eina iš eilės per visą turnyrą. Perjungus etapą išlieka dabartinis rodinys ir kategorijos filtras, iš naujo nustatomas tik turo pasirinkimas. Atkrintamųjų etape nėra kryžminės lentelės — vietoj jos rodoma atkrintamųjų lentelė."
        },
        {
          "title": "Galutinis reitingas visuose etapuose",
          "content": "Užbaigus paskutinį etapą, atsiranda skirtukas „Galutinė įskaita“. Jis sujungia visus etapus į vieną baigiamąją lentelę: kas pasiekė toliau, užima aukštesnę vietą už visus anksčiau iškritusius, o etapo viduje lemia vieta to etapo lentelėje. Iki tol pastaba paaiškina, kad galutinė įskaita nustatoma tik po paskutinio etapo.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Papildomos varžybos ir vietų turas",
          "content": "Jei dalyviai yra vienodi pagal taškus ir kiekvienos laimėtos pertrauką kvalifikacijos atkarpoje, arbitras gali įtraukti atkrintamąsias varžybas – trumpą savo etapą, kuris nusprendžia tik dėl ginčijamų vietų; skirtukų juostoje jis pažymėtas kaip atkrintamosios varžybos. Dėjimų ture niekas nepašalinamas: žaidimas tęsiamas po pralaimėjimo, kol bus iškovota kiekviena vieta.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Reitingai & Žaidėjų statistika",
      "icon": "🧮",
      "items": [
        {
          "title": "DWZ ir Elo reitingai",
          "content": "/public/players/rankings siūlo reitingų sąrašus, sudarytus iš importuotų Vokietijos DWZ ir FIDE sąrašų, filtruojamus pagal reitingo tipą, federaciją, valstiją, miestą, klubą, amžiaus grupę ir lytį. Yra paruošti nukreipimo puslapiai, skirti Vokietijai, kiekvienai federalinei žemei, moterims, U8–U25, senjorams 50+/65+ ir Elo standartiniam/rapid/blitz. Neaktyvūs žaidėjai pagal numatytuosius nustatymus yra paslėpti; pasiekiamos pirmosios 10 000 vietų (50 puslapyje).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Talentų ieškotojas",
          "content": "Talentų ieškiklis išvardija jaunus žaidėjus, kurių gimimo metų procentilis yra didžiausias per 1, 3, 6 arba 12 mėnesių – kylančios kreivės išsiskiria pirmiau nei absoliutus reitingas. Žaidėjai, neturintys pakankamai reitingų istorijos, tiesiog nepasirodo."
        },
        {
          "title": "Reitingas pagal amžių (talentų indeksas)",
          "content": "Pagal amžių pakoreguotas reitingas yra žaidėjo reitingas, atėmus visų tais pačiais metais gimusių žmonių reitingo medianą: teigiamas reiškia stipresnis už tipišką tokio amžiaus žaidėją. Sąrašas surūšiuotas pagal amžiaus procentilį, todėl stiprūs jaunuoliai nėra palaidoti po stipresniais suaugusiais. Gimimo metai, kai žaidėjų yra mažiau nei 30, neįtraukiami.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Procentilio žemėlapis",
          "content": "Procentilių žemėlapyje kiekvieniems gimimo metams rodomas įvertinimas 5, 10, 25, 50, 75, 90 ir 95 procentiliuose – „kaip gerai mano amžiuje?“. Jame aprašomi šiandien egzistuojantys žaidėjai ir aiškiai nėra prognozė, kaip reitingas vystysis su amžiumi."
        },
        {
          "title": "Nepakankamai įvertinti žaidėjai",
          "content": "Šiame sąraše lyginami turnyrų rezultatai šioje platformoje su paskelbtu DWZ: rezultatyvumo reitingas (vidutinis varžovų reitingas + 400 × (laimėjimai − pralaimėjimai) / žaidimai) atėmus DWZ, per slenkantį 12 mėnesių langą, tik standartinė laiko kontrolė, mažiausiai 10 įvertintų žaidimų. Pralaimėjimai, pasisveikimai ir neįvertinti priešininkai neįskaičiuojami.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Svarbiausi rekordai",
          "content": "Lentelės „jauniausios, pasiekusios 1200 / 1400 / 1600 / 1800 / 2000 / 2200“ rodo, kas anksčiausiai peržengė reitingo slenkstį. Fiksuoti pradėta tik 2026 m. liepos mėn., todėl laikui bėgant lentos pildosi; amžius yra išvedamas iš gimimo metų (šaltiniuose nėra gimimo datos), o visi, kurie jau viršija slenkstį, kai prasidėjo fiksavimas, yra paslėpti pagal numatytuosius nustatymus.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Iš kur atsiranda skaičiai",
          "content": "Kiekvienas sąrašas yra išvestas iš importuotų DWZ ir FIDE reitingų sąrašų ir perskaičiuojamas po kiekvieno sąrašo importavimo – DWZ kasdien, kai tik reitingų portalas pateikia pasikeitusius duomenis, FIDE kas mėnesį. Tai neoficialus pristatymas; autoritetingi išlieka Vokietijos šachmatų federacijos ir FIDE leidiniai. Procentilių, pagal amžių pakoreguotų verčių ir etapų palyginimui reikia bent 30 žaidėjų per gimimo metus, kitaip laukas liks tuščias. Regionas ir klubas kilę iš DWZ klubo rakto, todėl tik FIDE žaidėjai neturi regiono."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Klubai ir bendroji statistika",
      "icon": "🏛️",
      "items": [
        {
          "title": "Klubų katalogas",
          "content": "/public/clubs leidžia ieškoti klubų pagal pavadinimą, pašto kodą arba miestą ir rūšiuoti pagal narių skaičių, vidutinį DWZ, vidutinį Elo ar pavadinimą. Kiekviename klubo puslapyje rodomas narių skaičius, DWZ/Elo vidurkiai ir geriausi įvertinimai, vietos žemėlapis ir narių sąrašas."
        },
        {
          "title": "Jaunimo raidos indeksas",
          "content": "Jaunimo raidos indeksas reitinguoja klubus pagal jaunimo pažangą, o ne aukščiausią lygį: U25 narių procentilio padidėjimo mediana per 12 mėnesių, U25 narių skaičius, 10 % geriausių jaunių skaičius ir pagal amžių pakoreguoto balo mediana. Išvardijami tik klubai, turintys pakankamai aktyvių U25 narių; skaičiai yra iš DWZ sąrašo.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Statistikos puslapis",
          "content": "/public/stats apibendrina kiekvieną importuotą reitingų sąrašą: klubų skaičių, DWZ ir Elo reitingus turinčius žaidėjus, dvi reitingų pasiskirstymo histogramas ir geriausius klubus pagal vidutinį DWZ ir vidutinį Elo."
        },
        {
          "title": "Eksportas ir spausdinimas",
          "content": "Kiekvienas iš šių sąrašų gali būti eksportuojamas kaip JSON ir turi savo spausdinimo rodinį – patogus klubų ataskaitoms ir jaunimo finansavimo paraiškoms.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Daugiau ypatybių žaidėjams",
      "icon": "✨",
      "items": [
        {
          "title": "Atkrintamųjų varžybų turnyrai",
          "content": "Atkrintamųjų varžybų turnyrai rodomi kaip atkrintamųjų lentelė. Pralaimėjote partiją — iškrentate (arba, dvigubos eliminacijos atveju, patenkate į pralaimėjusiųjų lentelę). Dalyviai paprastai išdėstomi pagal reitingą. Kai kuriuose turnyruose žaidžiamas ir mačas dėl 3 vietos.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM turnyrai",
          "content": "WAM (Vienos išlyginamasis režimas) suskirsto žaidėjus į grupes, kuriose žaidžiama ratų sistema. Kiekviena grupė turi savo turnyrinę lentelę. Kai kuriuose WAM turnyruose po to vyksta atkrintamosios varžybos tarp grupių nugalėtojų.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Registracija tik su kvietimu",
          "content": "Kai kurie turnyrai pažymėti kaip tik invazija. Registracija tada dirba tik per kvietimą nuorodą organizatorius siunčia jums asmeniškai. Turnyras vis dar yra viešai matomas, bet be žetono negalima užsiregistruoti.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Programėlės diegimas ir darbas neprisijungus",
          "content": "OpenPairing yra PWA: galite įdiegti ją kaip programėlę iš naršyklės (piktograma adreso juostoje kompiuteryje, „Pridėti prie pradžios ekrano“ telefone). Vieši turnyro puslapiai — turnyrinė lentelė, poros, kryžminė lentelė, žaidėjų sąrašas — juos įkėlus lieka prieinami ir neprisijungus.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Magiškos nuorodos galiojimas baigėsi",
          "content": "Player Portal magija nuorodos turi ribotą galiojimo. Jei jūsų nuoroda nebeveikia, tiesiog paprašykite naują iš portalo - ji nedelsiant siunčiama elektroniniu paštu."
        },
        {
          "title": "Pritaikyta mobiliesiems ir spausdinimui",
          "content": "Vieši turnyro puslapiai pritaikyti išmaniesiems telefonams ir turi atskirą spausdinimo stilių, todėl turnyrinė lentelė ir poros vietoje tvarkingai atspausdinamos ant popieriaus."
        },
        {
          "title": "Dalintis vietoje spausdinimo",
          "content": "Prieš kiekvieną spausdinimą atsiranda dialogas „Taupykite popierių“ su tiesioginiu URL, kopijavimo mygtuku ir QR kodu: žiūrovai nuskenuoja jį telefonu ir tiesiogiai mato turnyrinę lentelę, poras ir kryžminę lentelę — popieriaus nereikia. Jei tikrai reikia, spausdinti galima vienu paspaudimu. Kiekviename atspausdintame puslapyje taip pat yra diskreti juosta „Tiesiogiai: …“ su URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Pradinis puslapis su paieška ir filtrais",
          "content": "Viešas nusileidimo puslapyje yra gyvas paryškinimas, keturi butų plytelės, atmesta paieška, ir filtrai (formatas, statusas, rūšiuoti) su URL- sinchronizuotas valstybės. Sidebaras atlieka veiklos srautas, kryžminio turnyro lyderių, ir iCal / RSS prenumeruoti valdikliui.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Išsaugoti turnyrus",
          "content": "Norėdami anonimiškai įrašyti turnyrus į slapuką (op2 _ walked, max 50 ID), bakstelėkite kortelę. \"Išsaugota\" eilutė ant nusileidimo puslapio juos grąžina."
        },
        {
          "title": "Režimo perjungimas (viešas ↔ redagavimas)",
          "content": "Kai esate prisijungę, Eye / Wrench jungiklis yra visada matomas - jis persijungia tarp viešo vaizdo ir redaguoti dabartinio turnyro puslapį. Viešojo turnyro puslapiai taip pat rodo \"Redaguoti\" tabletes savininkams ir administratoriams.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impresumas ir privatumas",
          "content": "Teisiniai pranešimai tiesiogiai / avansinė suma ir / datenschutz (Vokietijos reguliavimo puslapiai). Abu yra pasiekiami be registracijos."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Turnyro sukūrimas",
      "icon": "🏗️",
      "items": [
        {
          "title": "Turnyro formatai",
          "content": "OpenBairing2 palaiko septynis formatus: Swiss System, Round Robin, Swiss System for Team (Swiss Team), Round Robin for Team (RR Team), WAM (Viennese Equalizing Mode), Knockout ir Knockout Team. Kiekvienas formatas turi savo porinius ir taškų taisykles.",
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
          "title": "Laiko kontrolė",
          "content": "Pasirinkite tarp Standard, Rapid, ir Blitz. Laiko kontrolė turi įtakos reitingų sąrašams ir Elo apskaičiavimams.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Pagrindiniai nustatymai",
          "content": "Nustatyti raundų skaičių, vieta, datos, organizatorius, vyriausiasis arbitras, ir turnyro direktorius. Taip pat galite nurodyti, ar turnyras yra įvertintas FIDE ir (arba) nacionaliniu lygmeniu."
        },
        {
          "title": "Viešas URL trumpinys",
          "content": "Priskirkite vartotojui draugišką šliužą (pvz., \"club-championship-2026\") viešo turnyro URL."
        }
      ]
    },
    {
      "id": "events",
      "title": "Renginiai",
      "icon": "📅",
      "items": [
        {
          "title": "Kas yra renginys?",
          "content": "Renginių grupės kelis turnyrus pagal vieną skėtį (pvz, Open + U18 + Seniors tuo pačiu savaitgalį, arba Standard + Blitz tame pačiame festivalyje). Santykiai yra opt- in - autonominiai turnyrai be įvykio elgtis tiksliai kaip anksčiau.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Viešųjų renginių centras",
          "content": "Kiekvienas renginys turi savo viešą puslapį / viešus / renginius / [šliužas] su apžvalga, pagrindines datas, ir visų subturnyrų sąrašą. Žaidėjai ir žiūrovai nusileidžia vienoje vietoje ir šoka iš ten į tinkamą subturnyrą."
        },
        {
          "title": "Naršymo kelias ir susijusių turnyrų juosta",
          "content": "Kai turnyras priklauso renginiui, duonos trupinys su renginio pavadinimu ir tabletes baras su sesuo turnyrai atrodo virš skirtukų navigacija - greitai pereiti tarp sub- turnyrai be iš naujo stebulės.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Kryžminio savininko apsauga",
          "content": "Sukūrus arba prijungus turnyrą prie renginio, patikrinama, ar jums priklauso ir renginys. Vienas išbandytas pagalbininkas (assertEventAttacable) apima kiekvieną kelią - POST / PUT on / api / turnyrai ir sutelktas PUT / api / turnyrai / [id] / renginys - todėl arbitras negali reikalauti kitą arbiter 's renginį prisijungti prie jo.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Žaidėjų valdymas",
      "icon": "👥",
      "items": [
        {
          "title": "Žaidėjų pridėjimas",
          "content": "Pridėti žaidėjai individualiai su pavadinimu, reitingas, klubas, FIDE ID, ir kitų laukų. Arba naudoti urmu importo pridėti daug žaidėjų vienu metu."
        },
        {
          "title": "Žaidėjų paieška",
          "content": "Ieškokite DSB duomenų bazėje ir importuotuose reitingų sąrašuose (FIDE arba nacionaliniuose), kad įtrauktumėte žaidėjus su teisingais DWZ / Elo reitingais. Pagal numatytuosius nustatymus paieškos rungtynės nuo vardo pradžios. Priešdėlis su * ieškoti bet kurioje pavadinimo vietoje.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Rūšiavimas ir numeracija",
          "content": "Žaidėjai gali būti perrūšiuojami ir pernumeruojami pagal įvairius kriterijus (pvz., pagal reitingą, pavadinimą arba pasėjimą). Ekrano rikiavimo režimas yra konfigūruojamas: nacionalinis, tarptautinis, tiek arba maksimalus.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Masinis importas",
          "content": "Importuoti grotuvų sąrašus iš CSV arba tekstinių failų. Stulpelių kartografavimas yra lankstus.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Reitingų sąrašai",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE sąrašai",
          "content": "Importuoti oficialų FIDE standartų, Rapid ir Blitz sąrašus. Sąrašai saugomi sistemoje ir naudojami žaidėjų paieškos ir reitingų priskyrimo tikslais.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Nacionaliniai sąrašai",
          "content": "Importuoti nacionalinius reitingų sąrašus (pvz., DWZ). Jie taip pat naudojami žaidėjų paieškos ir reitingų priskyrimo.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Reitingų palaikymas turnyro metu",
      "icon": "🪜",
      "items": [
        {
          "title": "Užfiksuotas pradinis reitingas (turnyro DWZ)",
          "content": "Kai generuojamas 1 turas, sistema fotografuoja kiekvieno žaidėjo dabartinį DWZ ir Elo į ratingNationalAtStart / ratingInternationalAtStart. Brėžiniai, FIDE- atitinkanti tiebreak, ir GST turnyro vertinimas vėliau perskaitė tik šią nuotrauką - vėlesnis sąrašas atnaujinimas negali atgaline data pakeisti porūšių ar užbaigtų varžybų.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Reitingų sąrašo atnaujinimas turnyro metu",
          "content": "Prasidėjus pusantrų metų klubo čempionatui, pirmą kartą prasidėjo 409 spynos varžybos. Šis blokas dingo - galite atnaujinti DWZ / Elo sąrašą viduryje-turnyras. Tik gyvų reitingų kaita; atStart lieka nepaliestas, ir kiekvienas atnaujinimas yra registruojamas kaip TournamenAuditEvent (RATING _ UPDITED _ VIA _ LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Rankinis žaidėjo redagavimas",
          "content": "Tiesioginis redagavimas per Edit Player dialogą taip pat veikia viduryje-turnyras: nacionaliniai ir tarptautiniai reitingai yra redaguojamas, atStart yra išsaugotas. Name Kiekvienas rankinis pakeitimas yra registruojamas kaip RATING _ UPDINT _ MANUALY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Du stulpeliai ir įspėjimas dėl rikiavimo",
          "content": "Žaidėjo lentelėje parodyti du stulpeliai - Pradžia ir Dabartinis - su delta indikatorius. Rikiavimas pagal dabartinį įvertinimą rodo gintarinį lustą įspėjimą, kad tokia tvarka neatitinka FIDE reikalavimų. Apžvalgose dabartinis reitingas yra šalia įšaldytos vertės, kai tik jie skiriasi.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Starto numerių pergeneravimas — pavojaus zona",
          "content": "Prieš turas 1 / žaidėjai / kurortas veikia be galo. Tarpinis turnyras veiksmas dabar reikalauja šliužo patvirtinimo (įveskite publicSlug) - tyčinis greičio guzas, nes pakartotinis sėjimas gali netiesiogiai sutrikdyti lentos ir spalvų pasiskirstymą iš raundų jau grojo. Formoms (Round Robin, RR Team, WAM, Knockout, Knockout Team) sistema atmeta veiksmą visiškai su 409 - built-in fail- saugus pagalbininkas (lib / resort-policy) nutylėti naujų turnyrų tipų BLOCked, todėl pamirštas atvejis niekada tyliai korumpuoti laikiklį.",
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
      "title": "Porų sudarymo programos",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Numatytasis jungiamasis variklis. Įgyvendina oficialią FIDE Olandijos sistemą (FIDE vadovas C.04). Vyksta kaip išorinis dvejetainis ir yra valdomas per TRF failus. Rekomenduojama visiems FIDE- įvertintiems turnyrams.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternatyvus jungiamasis variklis. Galima naudoti kaip atsarginį variantą, jei nėra bbpPairings.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Papildomų rodiklių sistemos",
      "icon": "⚖️",
      "items": [
        {
          "title": "Konfigūracija",
          "content": "Dalyje \"Tiebreak\" turnyro nustatymuose galite nustatyti tiebreak kriterijus jūsų pageidaujama tvarka. Užsakymas nustato prioritetą, kai žaidėjai yra susieti taškų."
        },
        {
          "title": "Individualūs papildomi rodikliai (25+)",
          "content": "Taškai, Buchholz, Buchholz Cut 1, Sonneborn- Berger, Progressive Score, FIDE Fine, Direct Encounter, Match Points, Rating Susumation of Opponents, Rating Medium of Opponents, Performance, Playoff Points, Game Points + Lenktynes + Lenktynių, Dauguma Žaidimai kaip Juodas, Didesnis skaičius Pergalės, Koya sistema, Rankinis Įvestis, Arranz sistema, Žaidimai mažėjanti, Rekursyvus Performance, Įvertinimas Performance Be 2, Suma Buchholz Kintamasis, rezultatai tame taške grupė."
        },
        {
          "title": "Komandiniai papildomi rodikliai",
          "content": "Komandinių turnyrų: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn- Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Turų valdymas",
      "icon": "🔄",
      "items": [
        {
          "title": "Turų kūrimas ir porų generavimas",
          "content": "Sukurti naujus raundus ir leisti sujungti variklį generuoti painings automatiškai. Variklis atsižvelgia į taškus, spalvų paskirstymą ir taisyklių reikalavimus."
        },
        {
          "title": "Rezultatų įvedimas",
          "content": "Įveskite rezultatus tiesiai ant painings puslapyje: Balta laimi, Juoda laimi, Draw, Forfeit (Balta arba juoda), Iki (1, ½, arba 0 taškų), Dvigubas Forfeit, arba Ne Played."
        },
        {
          "title": "Turų užbaigimas ir atidarymas iš naujo",
          "content": "Užbaigti turas atrakinti kitą turą sujungti. Jei reikia, galite iš naujo atidaryti užbaigtą turą ir pataisyti rezultatus."
        },
        {
          "title": "Porų pergeneravimas",
          "content": "Jei pora yra neteisingas, ji gali būti visiškai regeneruotas. Įspėjimas: bet kokie įvesti rezultatai bus prarasti."
        },
        {
          "title": "Automatinis likusių žaidėjų poravimas",
          "content": "Šveicariška sistema: pirmiausia rankiniu būdu suporuokite kelias lentas redaktoriuje (pvz., rate, sukurtame su 'Pair manually'), tada spustelėkite 'Suporuoti likusius automatiškai'. Kiekviena pilna lenta išlieka nepakeista; programa suporuoja visus kitus žaidėjus įprastomis taisyklėmis (draudžiamos poros, klubo apsauga, pagreitinimas). Prašyti laisvi ratai paisomi, o nelyginis žaidėjas gauna laisvą ratą. Neišsaugoti pakeitimai pirmiausia išsaugomi."
        },
        {
          "title": "Išimtys iš turo",
          "content": "Atskiri žaidėjai gali būti pašalinti iš konkrečių raundų (pvz., dėl to, kad jų nėra). Jie gaus atsisveikinimą arba tiesiog nebus suporuoti.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Turų tvarkaraštis",
          "content": "Tvarkaraštis kiekvieno turo data ir laikas. Tvarkaraštis pateikiamas viešo turnyro puslapyje ir turnyro apžvalgoje.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Rezultato įvedimo būdai",
      "icon": "📝",
      "items": [
        {
          "title": "Tvirtina teisėjas",
          "content": "Žaidėjai pateikia rezultatus, arbiter atsiliepimus ir patvirtina juos. Saugiausias režimas oficialiems turnyrams.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Patvirtina abu",
          "content": "Abu žaidėjai turi patvirtinti rezultatą. Jei pareiškimai prieštarauja, kyla ginčas arbitro išspręsti."
        },
        {
          "title": "Tiesioginis pateikimas",
          "content": "Pateiktas rezultatas nedelsiant priimamas. Tinka atsitiktiniams turnyrams ar klubams."
        },
        {
          "title": "Pateikimų valdymas",
          "content": "Dalyje \"Rezultatų pateikimas\" galite matyti visus pateiktus rezultatus, patvirtinimus ir ginčus. Ginčus gali tiesiogiai išspręsti arbitras."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Komandiniai turnyrai",
      "icon": "🏅",
      "items": [
        {
          "title": "Komandos valdymas",
          "content": "Sukurti komandas ir priskirti žaidėjams. Lentos tvarka nustato, kuris žaidėjas vaidina, kuris lenta.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Poros lentose",
          "content": "Komandų mačuose lentos kiekvienoje komandų poroje paskirstomos automatiškai. Rezultatai įrašomi tiek kiekvienai lentai, tiek kaip komandos rezultatas (lentų taškai ir mačo taškai)."
        },
        {
          "title": "Komandų taškų skaičiavimas",
          "content": "Komandos markets galima rūšiuoti pagal rungtynių taškus (2 / 1 / 0 arba 3 / 1 / 0) ir žaidimo taškus. Paskirta komanda tiebreak (Buchholz, Sonneborn- Berger, Direct Encounter) yra."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategorijos ir prizai",
      "icon": "🎖️",
      "items": [
        {
          "title": "Amžiaus kategorijos (jaunimas)",
          "content": "Sukurti amžiaus kategorijas jaunimo reitingams (pvz., U8, U10, U12). Žaidėjai automatiškai skiriami pagal gimimo metus.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Amžiaus kategorijos (senjorai)",
          "content": "Aukštesniųjų reitingų (pvz., O50, O65) atveju galite nustatyti minimalaus amžiaus kategorijas.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Reitingo kategorijos",
          "content": "Grupuokite žaidėjus pagal reitingo intervalus (pvz., U1400, U1800) atskiroms kategorijų lentelėms.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Mokyklinių klasių kategorijos",
          "content": "Mokyklų turnyruose grupuokite žaidėjus pagal klasę (pvz., 1–4 arba 5–7 klasės): klasių kategorija apima intervalą nuo žemiausios iki aukščiausios klasės (iki 13). Žaidėjai priskiriami pagal jiems įvestą klasę (pvz., 5, 5a, Kl. 5 arba intervalas, pvz., 3/4); žaidėjas be atpažįstamos klasės nepatenka į jokią klasių kategoriją.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Prizų nustatymai",
          "content": "Nustatykite prizus kiekvienai bendros įskaitos vietai — sumą ir kaip ją pasidalija tą pačią vietą užėmusieji; prizų sąrašas juos paskiria (atkrintamųjų turnyras pagal savo lentelę, kelių etapų turnyras pagal galutinę įskaitą). Kategorijų prizai: skiltyje 'Kategorijų prizai' kiekviena kategorija (skirtukas Kategorijos) gauna savo 1-ą, 2-ą, … prizą; jis atitenka geriausiems kategorijos žaidėjams toje pačioje įskaitoje ir nėra dalijamas (lemia papildomi rodikliai). 'Be dvigubų prizų' (numatytoji): žaidėjas gauna tik vieną prizą, didesnį, esant vienodoms sumoms – vietos prizą; kitas prizas atitenka po jo einančiam žaidėjui. 'Apvalinimas iki sveikų vienetų' apvalina dalijamus prizus žemyn, o likusius vienetus po vieną skiria aukštesnes vietas užėmusiems žaidėjams. Komandiniuose turnyruose kategorijų prizai neskiriami."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Registravimo valdymas",
      "icon": "📋",
      "items": [
        {
          "title": "Internetinių registracijų valdymas",
          "content": "Dalyje \"Registracija\" galite matyti visas internetines registracijas. Jūs galite patvirtinti arba atmesti juos atskirai arba urmu.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Registracijos įjungimas ir išjungimas",
          "content": "Turnyro nustatymuose galite įjungti ir išjungti registraciją internete. Kai įjungta, registracijos nuoroda pasirodo viešo turnyro puslapyje."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Skelbimas",
      "icon": "🌐",
      "items": [
        {
          "title": "Turnyro skelbimas",
          "content": "Naudokite reklaminį perjungiklį, kad turnyras būtų viešai matomas. Tol, kol turnyras yra nepaskelbtas, jis yra tik matomas prisijungti vartotojams su prieiga."
        },
        {
          "title": "Viešas URL trumpinys",
          "content": "Priskirkite permatomą šliužą švariam URL (pvz, / public / turnyrai / club-championship-2026). Be šliužo, naudojamas vidinis ID."
        },
        {
          "title": "Kas tampa viešu?",
          "content": "Turnyrinė lentelė, poros, kryžminė lentelė, žaidėjų sąrašas ir turų tvarkaraštis. Pasirinktinai taip pat registracija internetu ir žaidėjo portalas."
        },
        {
          "title": "Push pranešimai žaidėjams",
          "content": "Žaidėjai, tėvai ir treneriai viešame turnyro puslapyje per „Pranešti man“ gali gauti pranešimą, kai turas suporuojamas. Jums nieko daryti nereikia: atskiro skelbimo žingsnio nėra, pranešimai išsiunčiami praėjus kelioms sekundėms po turo įrašymo. Porų peržiūra nieko nesiunčia; nepaskelbti turnyrai ir bandomosios kopijos niekada nieko nesiunčia. Kai pakeičiate poras, tik paveikti žaidėjai gauna pranešimą „pakeista“; kai ištrinate turą, jo žaidėjai gauna „atšauktos“. Jūs nematote, kas stebi — prenumeratos anoniminės. Atkūrus atsarginę kopiją, visi turi užsiprenumeruoti iš naujo. Mygtukas rodomas tik tada, kai svetainės operatorius yra nustatęs push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Ataskaitos ir eksportas",
      "icon": "🖨️",
      "items": [
        {
          "title": "Kryžminė lentelė",
          "content": "Generuoti spausdinimui paruoštas crosstables su visais rezultatais. Idealiai tinka komandiruoti į vietą ir klubo svetainių."
        },
        {
          "title": "Statistika",
          "content": "Turnyrų statistika su rezultatų pasiskirstymo, reitingų ir kitų metrikos apžvalga."
        },
        {
          "title": "Pasirinktinis ataskaitos išdėstymas",
          "content": "Sukurti ir išsaugoti pasirinktinius stulpelio maketus ataskaitoms. Pasirinkite, kurie stulpeliai (pavadinimas, klubas, reitingas, taškai, tiebreak ir tt) rodomi pagal kurią tvarką.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel eksportavimas",
          "content": "Eksportuoti grotuvų sąrašus, nustatymus ir rezultatus kaip Excel failą."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Kiosko nustatymas (salės ekranas)",
      "icon": "📺",
      "items": [
        {
          "title": "Nustatymų puslapis",
          "content": "Tuo / public / kiosk / < slug > / setup yra vieša forma, kuri kuria kiosk URL: žymimuosius langelius peržiūroms (porūšiai, stovai, naujausi rezultatai, krosbulas, KO laikiklis, komandų stovai), pasukti į / išjungti, intervalas (5- 600 s), užsakymą pavadinimas, ir išoriniai URL įdėti. \"Paleisti kioskas\" atveria URL naujoje kortelėje, kad jūs galite paleisti viso ekrano.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL parametrai",
          "content": "Konfigūracija gyvena visiškai užklausų params - nėra DB eilutę reikia. Pavyzdys: / public / kiosk / < slug >? views = porings, markets, least & rowing = 1 & interval = 30 & subject = 1. Galite išsaugoti vieną URL per TV (pvz salė A: porūšiai + stovai; salė B: KO laikiklis + rėmėjas iframe).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Žaidėjo rezultato įvedimas (submit=1)",
          "content": "Atskirų turnyrų atveju \"submit = 1\" galima naudoti paieškos dialogą. Žaidėjai bakstelėkite savo vardą, pamatysite savo susibūrimą ir praneškite rezultatus. Pateikimas nusileidžia / turnyrai / < id > / rezultatai su \"Kioskas\" ženklelis, laukia jūsų patvirtinimo. Team turnyrai lieka read- tik kioskas.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Išorinių puslapių įdėjimas",
          "content": "Galite keisti pasirinktinius tinklalapius tarp turnyro peržiūrų (rėmėjų puslapius, tvarkaraščius, federacijas). Jie yra įterptas kaip iframe - kai kurios svetainės blokuoti tai per X- Frame- Options / CSP, kuris paviršiai matomai bėgimo metu."
        },
        {
          "title": "Atnaujinti",
          "content": "Kiosko apklausos duomenys fone kas 'intervalą' sekundės. Naujos lėkštės ir rezultatai pasirodo automatiškai be rankinio atnaujinimo."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ, TRF ir SWT eksportas",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ eksportas (Wertungsportal XML)",
          "content": "Eksportuokite turnyrą kaip DWZ turnyro failą (schema DSB_DWZ_TournamentReport 2.5), skirtą pateikti Vokietijos šachmatų federacijos (DSB) Wertungsportal. Faile yra visi žaidėjų duomenys ir partijos oficialiu formatu, ir jis prieinamas visiems turnyrų tipams.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF eksportas",
          "content": "Eksportuoti TRF formatu (Turnyro ataskaitos byla) FIDE reitingui apskaičiuoti. Standartinis formatas tarptautiniams turnyrams.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT eksportas (SwissChess, eksperimentinis)",
          "content": "Eksportuokite turnyrą kaip SwissChess .SWT failą, kad galėtumėte jį tęsti SwissChess programoje arba iš ten pateikti: individualūs ir komandiniai šveicariškosios ir ratų sistemos turnyrai; WAM atsisiunčiamas kaip ZIP su vienu .SWT failu kiekvienai grupei, o kelių etapų turnyras siūlo po vieną failą kiekvienam šveicariškosios ar ratų sistemos etapui. Atkrintamųjų varžybų turnyrai neeksportuojami. Eksportas yra eksperimentinis: kol kas jis patikrintas tik vėl importuojant, dar ne pačioje SwissChess programoje. Prieš atsisiunčiant dialogas parodo, kas buvo sutrumpinta ar praleista — prieš pasikliaudami failu, atidarykite jį SwissChess programoje ir patikrinkite sąrašus, kryžminę lentelę ir rezultatus.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Atsarginės kopijos ir įrankiai",
      "icon": "🛠️",
      "items": [
        {
          "title": "Turnyro atsarginė kopija",
          "content": "Sukurti pilną atsarginę kopiją savo turnyre kaip failą. Sudėtyje yra visų žaidėjų, raundai, baidarės, ir rezultatai."
        },
        {
          "title": "Dubliuoti turnyrą",
          "content": "Sukurkite esamo turnyro kopiją su visais nustatymais ir žaidėjais, bet be ratų. Idealiai tinka pasikartojantiems turnyrams. Bandomoji kopija gali perimti ir ratus bei rezultatus, kad galėtumėte ką nors išbandyti neliesdami originalo."
        },
        {
          "title": "Konvertuoti turnyro formatą",
          "content": "Konvertuokite turnyrą į kitą tos pačios šeimos formatą — asmeninį arba komandinį (pvz., šveicariška → Round Robin). Iki 1-ojo rato konvertuojamas visas turnyras. Po sužaistų ratų jie išsaugomi, o kitas ratas poruojamas nauja sistema; atkrintamosios varžybos pridedamos kaip naujas etapas po atrankos. Neįmanomi konvertavimai (pvz., iš atkrintamųjų turnyro ar į WAM) atmetami su paaiškinimu ir išeitimi."
        },
        {
          "title": "Skaidyti turnyrą",
          "content": "Padalinti turnyrą į kelis turnyrus, pvz., pagal kategorijas ar grupes. Naudinga turnyrams su atskiromis reitingų klasėmis.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM turnyrai",
      "icon": "🎯",
      "items": [
        {
          "title": "Paskirstymas į grupes",
          "content": "WAM režimu jūs pirmą kartą suskirstyti lauką į grupes. Dialogas \"Assign Groups\" siūlo serpentiną, nuoseklųjį ir atsitiktinį platinimą. Grupės dydžiai yra subalansuoti automatiškai.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Eiga",
          "content": "WAM vyksta etapais: grupių paskirstymas → ratų turnyrai grupėse (visas tvarkaraštis iš karto) → pasirinktinai atkrintamųjų etapas → galutinė įskaita. Atkrintamosios yra atskiras etapas su savo poromis, rezultatais ir lentelės skirtuku."
        },
        {
          "title": "Grupių lentelės",
          "content": "Kiekviena grupė turi savo stovų lentelę su taškais ir tiebreak. Viešojo turnyro puslapyje visi grupės stalai pateikiami vienas šalia kito, o galutinis reitingas sujungia juos pagal nustatytas taisykles."
        },
        {
          "title": "Atkrintamųjų etapas WAM turnyre",
          "content": "Sužaidus grupių turus, apžvalgoje paverskite WAM atkrintamosiomis varžybomis; dar nesužaisti grupių turai ištrinami jums patvirtinus. Iš kiekvienos grupės patenka tiek pat žaidėjų (ne daugiau, nei mažiausioje grupėje yra aktyvių žaidėjų), pirmiausia grupių nugalėtojai, išdėstyti kryžmai tarp grupių: esant dviem grupėms A1 žaidžia su B2, o B1 su A2. Kai grupių skaičius lyginis, du tos pačios grupės žaidėjai pirmajame atkrintamųjų ture niekada nesusitinka; kai nelyginis – gali susitikti. Lentelė sudaroma kaip bet kurių atkrintamųjų varžybų (viengubos ar dvigubos eliminacijos); nepatekę žaidėjai galutinėje įskaitoje rikiuojami pagal vietą grupėje."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Atkrintamųjų varžybų turnyrai",
      "icon": "🥇",
      "items": [
        {
          "title": "Išdėstymas ir atkrintamųjų lentelės sudarymas",
          "content": "Nokautų turnyro atveju pasirinkite sėjimo metodą (pagal įvertinimą, atsitiktinę atranką arba vadovą). Konvejeris medis yra generuojamas iš ten - non- power-of-du laukai, Boyes yra dedamas į turą 1. Nokautas komanda (KNOCDOUT _ TEAM) taip pat palaiko.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Patekimas į kitą etapą",
          "content": "Po kiekvieno turo nugalėtojai automatiškai į kitą laikiklio turas. Knockout komanda, komandos rezultatas (lenta suma arba rungtynės taškų, priklausomai nuo konfigūracijos) vairuoti pažangą."
        },
        {
          "title": "Mačas dėl 3 vietos",
          "content": "Gali būti įjungtas trečios vietos varžybos tarp pusiau galutinių pralaimėtojų. Jis suporuotas kartu su galutiniu ir įtrauktas į galutinį eiliškumą.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Bendradarbiai ir leidimai",
      "icon": "🤝",
      "items": [
        {
          "title": "Bendradarbių kvietimas",
          "content": "Savo turnyre galite kviesti kitus arbitrus kaip bendradarbius. Setup ekranas rodo bendradarbio sąrašą su vaidmenų ženklais. Paieška palaiko pagonizaciją, todėl visi arbitrai yra pasiekiami net didesnėse federacijose.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Leidimas FULL",
          "content": "Su FULL leidimu bendradarbiautojas gali padaryti viską, ką gali: pakeisti turnyro nustatymus, sukonfigūruoti varžybas, kviesti kitus bendradarbius.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Leidimas OPERATIONS",
          "content": "OPERACIJOS leidžia bendradarbiui vykdyti tiesioginį turnyrą - generuoti turus, įvesti rezultatus, įtraukti žaidėjus, valdyti registraciją, paleisti registruotis - nekeičiant turnyro pamatinių nustatymų. Idealiai tinka asistentams žaidimo dieną.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Importas ir atnaujinimas iš SwissChess failo",
      "icon": "🔄",
      "items": [
        {
          "title": "Kuris failas?",
          "content": "Turnyro failas (.SWT), kokį SwissChess išsaugo turnyro aplanke – ne .SWK, .TMP ar .BAK failas. Raundo atsarginė kopija (.R01, .R02, …) tinka pervadinta į .SWT. Individualūs ir komandiniai šveicariškosios bei ratų sistemos turnyrai; jokių atkrintamųjų varžybų failų; ne daugiau kaip 2 MiB. SwissChess 8 failai palaikomi; kito išdėstymo failas atmetamas su paaiškinimu (kas rasta, kur – raundas, lenta, žaidėjas –, koks failas tikimasi ir ką daryti), niekada neskaitomas neteisingai.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Turnyro atnaujinimas iš jo failo",
          "content": "Jei turnyrą vedate SwissChess, po kiekvieno poravimo ar rezultatų įvedimo įkelkite jo .SWT failą per „Atnaujinti iš SWT“ (turnyro apžvalga arba virš poravimų): turnyras tampa failo atspindžiu. Prieš įrašant dialogas parodo kiekvieną pakeitimą – atpažintus, pridėtus, pašalintus, pasitraukusius žaidėjus, pakeistus raundus ir rezultatus. Žaidėjai suderinami po vieną: FIDE ID, DSB asmens ID (PKZ), ZPS ir nario numeris, vardas su gimimo data, unikalus vardas – niekada nespėliojama. Atpažinti žaidėjai išsaugo profilio nuorodą, check-in ir registraciją; turnyro nustatymai (pavadinimas, papildomi rodikliai, matomumas, renginys) lieka. Pirmiausia išsaugoma atsarginė kopija „Prieš SWT atnaujinimą“, kuri viską grąžina.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Kada atnaujinimas atmeta arba klausia",
          "content": "Atmetama (niekas nepasikeičia, pranešime nurodytos eilutės): du vienodais vardais žaidėjai be FIDE ID, PKZ ar gimimo datos, vienas ID du kartus, dvi komandos tuo pačiu pavadinimu, kito tipo failas (individualus vietoj komandinio, kitas lentų skaičius), atkrintamųjų varžybų, WAM ar kelių etapų turnyras. Klausiama (patvirtinama vieną kartą): pirmasis ne iš failo sukurto turnyro atnaujinimas, baigtas turnyras, failas, kuriame atpažinta mažai žaidėjų, failas, senesnis nei čia įvesti duomenys, ir žaidėjų su paskyra, registracija ar check-in pašalinimas. Patarimas: suteikite žaidėjams SwissChess FIDE ID, PKZ arba gimimo datą – tada kiekvienas įkėlimas juos atpažins užtikrintai.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Sukurti turnyrą iš TRF",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF importavimas",
          "content": "TRF importo dialogas leidžia jums sukurti pilną turnyrą iš FIDE TRF (Turnyro ataskaitos byla) - įskaitant žaidėjus, raundus, porinius turnyrus ir rezultatus. Naudinga tęsti turnyrą, pradėtą kitoje priemonėje, arba importuoti archyvų turnyrą analizei. SwissChess .SWT failus taip pat galima importuoti tiesiogiai mygtuku „Importuoti SWT“ turnyrų puslapyje: individualūs ir komandiniai šveicariškosios ir ratų sistemos turnyrai (WAM grupės failas importuojamas kaip ratų turnyras), be atkrintamųjų varžybų failų; papildomų rodiklių nustatymai iš failo neperimami, o komandų taškų skaičiavimas nuskaitomas iš failo, jei jame nurodytas, kitaip taikomi 2-1-0 mačo taškai.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Būsena nustatoma pagal turus",
          "content": "Importuoti turnyrai dabar gauti tinkamą statusą, o ne visada \"SETUP\": visi raundai grojo → UŽPILDYTA, kai → IN _ PROGRESS, none → SETUP. Jei baigtame turnyre nėra pabaigos datos, jis užpildomas iš naujo nuo pradžios datos - kitaip TRF importuoti baigti renginiai būtų tyliai dingę iš viešo nusileidimo.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Vokietijos datos formatas (DD.MM.YYYY)",
          "content": "Importuotojas dabar taip pat pripažįsta Vokietijos taškiniu formatu \"DD.MM.YYYY\", kurį \"Swiss-Chess\" naudoja savo TRF rinkmenose - ne tik ISO datos.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Viešas teisėjo profilis",
      "icon": "🪪",
      "items": [
        {
          "title": "Profilio puslapis /public/arbiters/…",
          "content": "Pasirinktinai sukurti viešą arbitro profilį: Filtruojamas, sunumeruotas turnyrų, kuriuos jūs nukreipėte, sąrašas, statistika, prekės ženklas, ir socialinės nuorodos. Matomumas nutylėjimą į privatų - jūs sąmoningai iš / sąskaitą / profilis.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "TRF slapyvardžių perėmimas",
          "content": "TRF importo rinkti chief- arbiter pavadinimus kaip ArbiterAlias įrašų - kiekvienas korpuso variantas. Claim slapyvardžiai jūsų profilyje ir visi tinkami turnyrai yra sujungti pagal jūsų tapatybę.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Laikini puslapiai neperimtiems vardams",
          "content": "Nepatvirtinti slapyvardžiai vis dar gauna lengvą viešą Stub puslapį su \"Claim profile\" CTA, todėl sistema išlieka naršoma dar prieš aktyviai kuriant profilius."
        },
        {
          "title": "Profilio nustatymai (/account/profile)",
          "content": "/ account / profile yra ten, kur jums valdyti matomumą, šliužas, tapatybė, prekės ženklas (logotipas, akcentas spalva), socialinės nuorodos, ir savo ArbiterAliases sąrašą. Slugs yra unikalus - konfliktai paviršiaus kaip 409 \"slugTaken\"."
        },
        {
          "title": "Viešos API ir kanalai",
          "content": "Kiekvienas arbitras pateikia viešas API (turnyrai, statistika) plius iCal ir RSS, pasirengę įdėti į klubo svetaines arba užsiprenumeruoti kalendorių.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Pavojaus zona (atstatymas ir ištrynimas)",
      "icon": "💣",
      "items": [
        {
          "title": "Kas ką gali daryti",
          "content": "Atstatyti ir ištrinti sėdėti puslapio apačioje ir yra matomi tik OWNER - bendradarbiai su FULL negali jų sukelti. Abu veiksmai reikalauja įvesti šliužo tiksliai; serveris pakartotinai tikrina šliužo prieš mutacijos.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Atstatymas: žaidimo duomenų pašalinimas",
          "content": "Iš naujo rašo auto- atsarginės kopijos pirmą kartą, tada transakcialiai lašai visus raundus (kaskados painings, lentos painings, išimtys, rezultatų pateikimas), uždraustos poros, registracijos, čekių, ir magija-link žetonai. Žaidėjai, komandos, nariai, ir kiekvienas konfigūracijos lentelė yra saugomi. Būsena grįžta į SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Ištrinti: viską ištrinti",
          "content": "Pašalinti visiškai pašalina turnyrą. Prieš galite patvirtinti, kad turite atsisiųsti JSON atsarginę kopiją - TournamentBackup pakabina nuo turnyro ir kitaip kascade su juo. Dialoge pateikiama konkreti poveikio santrauka (\"7 raundai, 224 žaidimai, 64 žaidėjai bus ištrinti\").",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Įspėjimas apie išjungtą automatinę atsarginę kopiją",
          "content": "Jei atsarginė kopija yra išjungta, dialogas atstato ją aiškiai - vis tiek galite tęsti, bet pasirinkimas yra sąmoningas."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Kelių etapų turnyrai: etapų sekos kūrimas",
      "icon": "🔗",
      "items": [
        {
          "title": "Kas yra etapas?",
          "content": "Turnyras gali būti sudarytas iš kelių iš eilės einančių etapų – pavyzdžiui, Šveicarijos atrankos turnyras, po kurio seka finalas. Tai lieka vienas turnyras su vienu viešu adresu; turai, poros ir turnyrinės lentelės kabo savo scenoje. Klasikiniai turnyrai neturi įtakos: viduje jie turi tiksliai vieną etapą. Galimi iki aštuonių etapų.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Etapų sekos kūrimas vedlyje",
          "content": "Vedlio tipo žingsnis siūlo „daugiapakopę“ kortelę. Tada pasirodo scenos kūrėjas: viena kortelė kiekviename etape su pavadinimu, sistema, raundų skaičiumi ir sulankstomu konfigūracijos bloku, kurį galima pertvarkyti vilkdami ir numesdami. Kiekviena kortelė, išskyrus paskutinę, turi pereinamąją juostelę; paskutinis pažymėtas kaip galutinis reitingas.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Šablonai",
          "content": "Trys šablonai užpildo kūrėją vienu paspaudimu: „Kvalifikacinis turnyras + finalas“ (Šveicarijos atranka, tada nokautas), „Grupės + nokautas“ (raundų grupės, grupių lyderiai patenka į nokautą) ir „Paskirties turnyras“ (Šveicarijos, tada kiekvienoje vietoje žaidžiamas skliaustelis). Po to viskas lieka redaguojama.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Pasiūlymų padėjėjas",
          "content": "Įveskite numatomą žaidėjų ar komandų skaičių – pasirinktinai galimus turus kaip biudžetą – ir asistentas pasiūlys atitinkamus padalijimus, pvz. „x Šveicarijos raundai, tada nokautas su viršutine n“. „Taikyti“ paverčia pasiūlymą etapais; „Atmesti“ jį atmeta."
        },
        {
          "title": "Sistemos kiekvienam etapui",
          "content": "Kiekvienam etapui: šveicariška sistema, ratų sistema (pasirinktinai padalyta į 2–26 grupes, pasirinktinai dviejų ratų), atkrintamosios, vietų nustatymo lentelė, taip pat komandinės versijos: komandinė šveicariška, komandinė ratų ir komandinės atkrintamosios. Taisyklės: komandiniai ir individualūs etapai negali eiti tiesiogiai vienas po kito, vietų nustatymo lentelė negali būti pirmas etapas ir kol kas yra tik individualiems turnyrams. WAM čia nesiūloma: WAM turnyras gauna atkrintamųjų etapą, kai po grupių turų paverčiate jį atkrintamosiomis (žr. WAM turnyrai).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Perėjimo taisyklė kiekvienam etapui",
          "content": "Kiekvienam etapui, išskyrus paskutinį, reikia perėjimo taisyklės: kiek patenka ('geriausi K', ne mažiau kaip 2, arba 'geriausi K iš grupės', ne mažiau kaip 1 iš grupės) ir kaip jie išdėstomi kitame etape — 'išlaikyti vietą', 'sukryžiuoti grupes (gyvatėlė)', 'fiksuotas išdėstymo žemėlapis' arba 'rankiniu būdu uždarant'. Į grupes padalytas etapas turi naudoti 'geriausi K iš grupės'. Atkrintamųjų etapas priima bet kokį patekusiųjų skaičių: aukščiausiai išdėstyti gauna laisvą ratą iki artimiausio dvejeto laipsnio. Dvejeto laipsnio reikia tik vietų nustatymo lentelei su nustatymu 'atmesti ir pranešti' — nebent lygybės taisyklė yra 'patenka visi surinkę tiek pat'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Etapų seka užrakinama, kai sukuriamas 1 turas",
          "content": "Etapai gali būti sukurti, pertvarkyti ir ištrinti, kol vyksta turnyras ir nesugeneruotas joks turas; po to vamzdynas užrakinamas. Etapo susiejimo sistema bet kuriuo atveju yra nekintanti, o paskutinės likusios pakopos ištrinti negalima. Kūrėjas nuolat tikrina ir pažymi problemas jas sukeliančioje kortelėje.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Kelių etapų turnyrai: perėjimai ir galutinė įskaita",
      "icon": "🏁",
      "items": [
        {
          "title": "Etapų juosta",
          "content": "Porų puslapyje rodomas žingsnis su kiekvienu etapu, jo būsena (laukiama, aktyvi, baigta), sužaistų turų skaičius ir atkrintamųjų varžybų ženklelis, jei taikoma. Raundai visada generuojami tik aktyvioje stadijoje; generavimo valdikliai yra paslėpti kitų etapų skirtukuose."
        },
        {
          "title": "Patekusiųjų patvirtinimas",
          "content": "Kai etapas žaidžiamas, pasirodo „Uždaryti etapą → peržiūros pažanga“. Dialogo lange rodoma lentelė su nukirpta linija, kvalifikaciniais dalyviais ir pašalintais dalyviais, rezultatu, kuris nulėmė, ir kito etapo sėjimo arba pirmojo etapo skliaustus. Tik po 'Patvirtinti pažangą' galima sugeneruoti kitą turą. Jei turnyrinė lentelė tuo tarpu pasikeičia, peržiūra įkeliama iš naujo ir turi būti patvirtinta dar kartą.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Lygūs rezultatai ties atrankos riba",
          "content": "Trys konfigūruojamos taisyklės: „tiebreak nusprendžia“ (numatytasis – jei visi tiebreak’ai taip pat yra vienodi, jūs patys pasirenkate atrankos varžybas), „atkrintamosios“ (įterpiamas atkrintamųjų etapas) ir „visi lygiosiomis dalyviai žengia į priekį“ (skiltis papildyta bytes iki kito laipsnio dviejų). Pasitraukę dalyviai niekada nepasiekia; kiti aktyvūs dalyviai juda aukštyn ir dialogo lange taip sakoma.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Papildomų varžybų etapai",
          "content": "Atkrintamosios varžybos tarp lygiai dviejų dalyvių yra generuojamos kaip nokautas, todėl patenka į sukonfigūruotą nokautų laimėtojų grandinę, jei ji ištrūksta; trys ar daugiau dalyvių žaidžia vieną ratą. Jau pasibaigusios atrankos varžybos iškart įrašomos į kitą etapą, o atkrintamųjų varžybų nugalėtojai pridedami vėliau. Jei kelios grupės vienu metu susietos prie savo ribos, galimas tik rankinis pasirinkimas; komandinėse atkrintamosiose dirba lygiai dvi komandos.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Rankinis pasirinkimas, atidarymas, audito seka",
          "content": "Kvalifikatorius taip pat galite nustatyti ranka dialogo lange; pasirinkimas, nukrypstantis nuo apskaičiuotos eilės, dar kartą patvirtinamas ir įrašomas Jūsų vardu. „Atnaujinti etapą“ anuliuojamas uždarymas – patvirtinti atrankos dalyviai atmetami, o kitas etapas praranda savo sąrašą. Tai veikia tik tada, kai kitame etape (arba įterptose atkrintamosiose varžybose) dar nėra turų. Abu veiksmai veiklos žurnale rodomi kaip „etadas uždarytas“ / „etadas iš naujo atidarytas“.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Vietų turas",
          "content": "Vietų gretose žaidžiama kiekviena vieta, o ne tik nugalėtojas: pralaimėtojai ir toliau žaidžia dėl žemesnių vietų, raundai žymimi „n dėjimo vieta“, o atskiros rungtynės skaitomos kaip „rungtynės dėl 5 vietos“. Jam reikalingas dviejų galių laukas – kūrimo programoje galite pasirinkti tarp „pad with byes“ arba „atmesti ir pranešti“. Byes eiti į viršutines sėklas."
        },
        {
          "title": "Etapų rodiniai, galutinė įskaita ir eksportas",
          "content": "Viešas turnyro puslapis, poros ir kryžminis stalas gauna scenos skirtuko juostą; išmušimo stadijoje vietoj kryžminio stalo rodomas laikiklis. Pasibaigus paskutiniam etapui, skirtukas „Galutinis reitingas“ sujungiamas kiekviename etape: tas, kuris užėmė toliau, lenkia visus anksčiau pašalintus. „Excel“ eksportavimas kiekviename etape įrašo vieną lapą ir bendrą lapą (su dalinės padėties reklamjuoste, kol turnyras vis dar vyksta). TRF16 gali turėti tik vieną etapą viename faile, todėl turnyro apžvalgoje rodomas vienas TRF mygtukas kiekviename eksportuojamam etapui (tik Šveicarijos ir apvalaus turnyro etapai – jokių nokautų, pozicijų ar atkrintamųjų etapų). DWZ eksportas, priešingai, apima visą turnyrą visuose etapuose.",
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
      "title": "Atkrintamųjų varžybų variantai: dviguba eliminacija ir lygiųjų išsprendimas",
      "icon": "🌳",
      "items": [
        {
          "title": "Vienguba ir dviguba eliminacija",
          "content": "Skiltyje „Knockout Settings“ pasirenkate skliaustų formatą: vienkartinis arba dvigubas pašalinimas. Dvigubo eliminavimo metu pralaimėtojas iš nugalėtojų grupės patenka į pralaimėtojų grupę ir išeina tik po antrojo pralaimėjimo; Nugalėtojų turo pralaimėtojai susitinka su pralaimėjusių rungtynių turo nugalėtojais, todėl iš karto neįvyksta atsakymas. Dvigubas pašalinimas dar negalimas komandiniams nokautams – nustatymą galima išsaugoti, bet tada generuoti 1 raundo atmetimą.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Didžiojo finalo režimas",
          "content": "Tik dvigubas eliminavimas: su „vienu finalu (be atstatymo)“ didžiojo finalo nugalėtojas laimi turnyrą net ir tada, kai patenka iš pralaimėjusių grupės. Naudojant „breketų atstatymą (sąžiningą dvigubą finalą)“ suplanuojamas vieno atstatymo žaidimas, jei pralaimėjusių žaidėjų grupė laimi pirmąjį didįjį finalą – tada abu turi lygiai po vieną pralaimėjimą. Ištrauktas didysis finalas visada turi būti sprendžiamas rankiniu būdu.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Lygiųjų rungtynių taisyklė",
          "content": "Keturi režimai: 'rankinis' (arbitras išrenka nugalėtoją), 'tik armagedonas', 'blitz playoff → armageddon' ir 'FIDE grandinė: rapid → blitz → armageddon'as. „Rapid“ ir „Blitz“ etapai yra po du žaidimus, armagedonas – vienas. Armagedonas yra asimetriškas: baltasis turi laimėti, lygiosios laikomos juodaodžiu laimėjimu, todėl grandinė visada ten baigiasi. Kartu sukonfigūruoti greito, blitz ir armageddon (balta/juoda) laiko valdikliai.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Kaip vyksta pratęsimo turas",
          "content": "Kai sugeneruosite kitą etapą, sistema sukuria atskirą tiebreak raundą tik ištrauktoms rungtynėms – apima tik paveiktas poras ir pažymėtą etapu (greitas atkrintamosios varžybos, žaibiškos atkrintamosios varžybos, armagedonas). Žaiskite tą raundą, tada vėl generuokite kitą raundą. Komandoms greitai ir žaibiškai pakartokite visas lentas, o armagedonas yra tik 1 lenta, o lygiosios atiteks svečių komandai."
        },
        {
          "title": "Lygiosiomis pasibaigusių mačų sprendimas rankiniu būdu",
          "content": "„Rankiniu“ režimu arba kai grandinė išsenka, sistema praneša, kad bent vienos rungtynės baigėsi lygiosiomis. Dialogo lange „Išspręsti ištrauktas atmušimo rungtynes“ galite pasirinkti kiekvienos rungtynės nugalėtoją ir sugeneruoti kitą raundą. Sprendimas yra patikrintas ir jį galima perrašyti pasirinkus dar kartą."
        },
        {
          "title": "Kas užsiblokuoja po 1 turo",
          "content": "Kai tik 1 turas yra suporuotas, užrakinamas skliaustų formatas, žaidimai per rungtynes ir sėjimo metodas (HTTP 409); „tiebreak“ politiką ir jos laiko valdiklius galima redaguoti. Nuvilkimo rankinis sėjos redaktorius galimas tik atskiriems nokautams, naudojant sėjimo metodą „rankinis“ ir prieš pirmąjį raundo etapą. Kelių etapų dujotiekio viduje atkrintamosios pakopos atkeliauja į atrankos dalyvius nuo perėjimo, todėl turnyro sėjimo metodas ten netaikomas.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Rodiniai ir turų pavadinimai",
          "content": "Porų puslapyje galite perjungti skliaustų medį ir apvalų sąrašą; dvigubo eliminavimo atveju nugalėtojų grupė, pralaimėjusiųjų grupė ir didysis finalas pateikiami atskirai. Viešasis skliaustas yra /public/tournaments/<slug>/bracket. Raundų etiketės yra išvestos: finalas, pusfinalis, ketvirtfinalis, kitaip „16/32/… turas“, plius „pralaimėtojai R n“, „didysis finalas“, „didysis finalas (reset)“ ir „rungtynės dėl 3 vietos“."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: sąrašas, peržiūra ir ataskaitos failas",
      "icon": "🧾",
      "items": [
        {
          "title": "Iš kur kilęs DWZ sąrašas",
          "content": "DWZ sąrašas neįkeliamas, o sinchronizuojamas automatiškai per Vokietijos federacijos reitingų portalo REST sąsają. /rating-listuose pasirodo DWZ sąrašas su galiojimo laiku, žaidėjų skaičiumi ir importo data; ten esantys įkėlimo ir pakartotinio sinchronizavimo mygtukai taikomi tik FIDE sąrašams.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Kasdienė sinchronizacija",
          "content": "DWZ sinchronizavimas vykdomas kasdien 03:00 ir serverio paleidimo metu, jei esamas sąrašas yra senesnis nei septynios dienos. Jei reitingų portalo duomenys nepasikeitė nuo paskutinio importo, importas praleidžiamas – sąrašas, kuris atrodo „neatnaujintas“, dažniausiai yra teisingas, o ne sugadintas. Priverstinis pakartotinis importavimas galimas tik naudojant administratoriaus darbo aktyviklį. Kiekvienas paleidimas sukuria darbo įrašą; DWZ ir FIDE importas blokuoja vienas kitą, todėl serveris niekada nevykdo dviejų didelių importų vienu metu.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "DWZ peržiūra turnyro viduje",
          "content": "Stulpelyje „DWZ peržiūra“ įvertinamas naujasis DWZ po kiekvieno turo pagal Vokietijos reitingų taisykles (vystymo koeficientas, kai jaunystės pagreitis mažesnis nei 20 ir stabdymas mažesnis nei DWZ 1300, esant neigiamam balui). Atsiskaitymai ir atsisveikinimai yra ignoruojami. Neįvertinti žaidėjai pirmą DWZ gauna tik po mažiausiai penkių žaidimų prieš reitinguotus priešininkus. Pagrindas yra turnyro pradžioje įšaldytas reitingas. Peržiūra yra aiškiai neoficiali – pačios federacijos vertinimas yra autoritetingas.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ indeksas yra svarbus",
          "content": "DWZ rodomas kaip „reitingas – indeksas“ (pvz., 1900–65). Indeksas nustato, kiek toli reitingas gali judėti, ir automatiškai gaunamas iš DWZ sąrašo. Žaidėjui, įvestam ranka be indekso, peržiūroje naudojama nusistovėjusių žaidėjų riba, o ne labai griežta pradedančiųjų riba. DWZ 0 reiškia „nėra nacionalinio reitingo“ – federacijos nariai be DWZ sąraše rodomi taip."
        },
        {
          "title": "DWZ ataskaitos failo sudarymas",
          "content": "Turnyro apžvalgoje esantis 'Export DWZ' sukuria XML failą reitingų portalui (schema DSB_DWZ_TournamentReport 2.5) kiekvienam turnyro tipui. Įtraukiami tik užbaigti raundai; Neįtraukiami atkrintamųjų varžybų raundai (raidas, žaibas, armagedonas), o atkrintamosios – įtrauktos. Komandos įvykiai pateikiami pagal lentą kaip individualūs žaidimai. Turnyro identifikatorius išlieka stabilus pakartotinai eksportuojant, todėl pataisymai gali būti suderinti.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Ko reikia eksportui",
          "content": "Jei trūksta privalomų duomenų, eksportas nutraukiamas pateikiant konkretų defektų sąrašą, o ne sukuriant netinkamą naudoti failą: vieta, laiko kontrolė, pradžios data, tinkamas raundų skaičius, mažiausiai du dalyviai, bent vienas vertinamas žaidimas, taip pat gimimo metai ir unikalus kiekvieno žaidėjo startinis reitingas. Pranešime nurodomi atitinkami žaidėjai – užpildykite duomenis ir eksportuokite dar kartą.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Viešosios federacijos žaidėjų paieška",
          "content": "Paieška DWZ sąraše veikia ir neprisijungus (savarankiška registracija, žaidėjų paieška): mažiausiai du simboliai, ribojama iki 30 užklausų per IP per minutę. Viename klube federacijos žaidėjas turi po vieną rekordą – aktyvusis yra autoritetingas ir nustato rodomą klubą."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Vedlys & eksperto režimas",
      "icon": "🧭",
      "items": [
        {
          "title": "Vadovaujamas vedlys",
          "content": "Nauji turnyrai kuriami adresu /turnyrai/naujas penkiais etapais: tipas, pagrindai, formatas & turai, & įvertinimas, apžvalga & kūrimas. Tipo žingsnyje pasirinkus kortelę „Daugiapakopė“, pridedamas etapo dujotiekio veiksmas. Peržiūros veiksmas tiksliai parodo, kas bus išsaugota.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Siūlomas turų skaičius",
          "content": "Įveskite numatomą žaidėjų skaičių ir vedlys pasiūlys raundų skaičių (pvz., 5 raundai iki 8 žaidėjų, 7 iki 32, 9 iki 64). Figūra yra patariamoji ir nesaugoma. Apvalaus ir nokauto turnyrų raundu skaičius vis tiek skaičiuojamas iš žaidėjų sąrašo."
        },
        {
          "title": "Eksperto režimas",
          "content": "„Perjungti į eksperto režimą“ atidaroma /turnyrai/naujas/ekspertas ta pačia forma kaip ir turnyro nustatymai – kiekvienas skirtukas viename ekrane, be nuoseklių nurodymų. Išsaugoma per tą patį kelią, todėl rezultatas yra identiškas.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Tiesioginė partijų transliacija",
      "icon": "🎥",
      "items": [
        {
          "title": "Trys šaltinių tipai",
          "content": "Skirtuke „Broadcast“ galite nustatyti tiesioginį šaltinį: „PGN URL“ (nuolat atnaujinamas PGN failas, paskelbtas DGT LiveChess, LiveChess Cloud ar Lichess transliacijų), „PGN įkėlimas“ (failas iki 2 MB; pakartotinis įkėlimas pakeičia ankstesnius žaidimus) arba „DGT LiveChess tiesioginis ryšys su venų serveriu“ (auhes tinkle). mygtukas „bandyti ryšį“). Apklausos intervalą galima konfigūruoti.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relė debesų diegimui",
          "content": "Jei OpenPairing veikia debesyje, ji negali pasiekti vietos tinklo. Tokiu atveju paleiskite susietą perdavimo scenarijų (scripts/broadcast-relay.ts) turnyro nešiojamajame kompiuteryje su LiveChess adresu, įvedimo URL ir prieigos raktu, rodomu sukūrus šaltinį; tai stumia žaidimus į išorę.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Partijų susiejimas su poromis",
          "content": "Žaidimai suderinami su poromis tokia tvarka: rankinis susiejimas, tada lentos numeris iš PGN (su konfigūruojamu lentos numerio poslinkiu) ir galiausiai pavadinimo suderinimas. Jei jis lieka dviprasmiškas, žaidimas pažymėtas kaip nesuderinamas ir niekada neatspėjamas – jūs patys jį priskiriate dialogo lange.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Rezultatai iš transliacijos",
          "content": "Pasirinktinai transliacija gali pasiūlyti rezultatus. Pasiūlymai patenka į tą pačią eilę, kaip ir žaidėjų pasiūlymai, ir niekada nėra taikomi automatiškai – patvirtinimas lieka su jumis.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Viešas partijų puslapis",
          "content": "Žiūrovai stebi lentas /public/turnyrai/<slug>/games: diagrama, laikrodžiai, rezultatas ir žaidimo peržiūros programa, skirta ėjimams atlikti; gyvi žaidimai pirmiausia rūšiuojami ir puslapis atsinaujina. Galima atsisiųsti turo arba viso turnyro PGN. Chess960 žaidimai išanalizuoti teisingai.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Vaizdai, nuotraukos & turnyro tekstas",
      "icon": "🖼️",
      "items": [
        {
          "title": "Reklaminė juosta ir nuotraukų galerija",
          "content": "Skirtuke „Media“ įkeliate reklamjuostę viešo turnyro puslapio viršuje ir iki 20 galerijos nuotraukų (kiekviena 5 MB, JPEG/PNG/WebP; jų dydis keičiamas serverio pusėje ir saugomas kaip WebP). Pertvarkykite juos vilkdami; antraštės yra neprivalomos.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Žaidėjų nuotraukų patvirtinimas",
          "content": "Žaidėjai gali pateikti savo nuotraukas per portalą. Jie rodomi tik po jūsų patvirtinimo skiltyje „laukiama patvirtinimo“; tik patvirtinti galerijos vaizdai yra vieši. Antraštės pašalinamos iš HTML serverio pusės.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Turnyro aprašymas",
          "content": "Skirtuke „Aprašymas“ yra raiškiojo teksto rengyklė (antraštės, sąrašai, citatos, nuorodos, lentelės), skirta laisvos formos turnyro tekstui, rodomam viešame puslapyje. Tekstas gali būti palaikomas tiek vokiečių, tiek anglų kalbomis."
        },
        {
          "title": "Importuojamas esamas skelbimas",
          "content": "Užuot įvedę iš naujo, įkelkite esamą skelbimą kaip.docx,.odt,.pdf arba.rtf (maks. 10 MB). Tekstas konvertuojamas ir lieka redaguojamas redaktoriuje; vaizdai neperkeliami. Patikrinkite jį prieš išsaugodami – importas pakeičia dabartinį tekstą.",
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
      "title": "Veiklos žurnalas & Rezultatų ginčai",
      "icon": "📜",
      "items": [
        {
          "title": "Turnyro istorija",
          "content": "Skirtuke „Veikla“ įrašomi visi turnyro pakeitimai – nuo porų generavimo iki rezultatų pataisymo iki etapo uždarymo. Filtruoti pagal sunkumą (informaciją, įspėjimą, kritinį), veikėją (arbitrą, sistemą, žaidėją portale), subjektą ir laiko intervalą; kiekvienas įrašas išplečiamas į palyginimą prieš / po. Savininkas gali eksportuoti žurnalą kaip CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Viešoji istorija",
          "content": "Įvykių poaibis taip pat rodomas adresu /public/turnyrai/<slug>/activity. Asmeniniai laukai (el. pašto adresas, telefonas, gimimo data, adresas, narystė ir FIDE numeriai) panaikinami, o vidiniai įvykiai iš viso lieka privatūs.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Ginčai dėl rezultatų",
          "content": "Kai žaidėjas užginčija patvirtintą rezultatą, sukuriamas ginčas. /turnyrai/<id>/disputes išvardija kiekvieną atvejį su raundu, žaidėjais, pareikštu rezultatu, priežastimi ir būsena (laukiama, išspręsta, atmesta). Puslapis šiuo metu nesusietas iš skirtukų juostos ir atidaromas naudojant jo adresą. Ginčo sprendimas gali duoti pataisytą rezultatą – jis įrašomas atgal į poravimą, lentos rezultatą ir raundo balą bei patikrinamas.",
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
      "title": "Atsarginės kopijos, atkurti & importą",
      "icon": "💾",
      "items": [
        {
          "title": "Automatiniai atkūrimo taškai",
          "content": "Prieš atliekant rizikingas operacijas, sistema pati pasidaro atsarginę kopiją. Trigeris pateikiamas šalia: susiejimo generavimas, susiejimas iš naujo, susiejimas redaguotas, rezultato nepaisymas, apvalus trynimas, masinis grotuvo importavimas, tipo konvertavimas, prieš atkūrimą – plius „rankinis“ taškams, kuriuos sukuriate patys.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Atkūrimas ir atsisiuntimas",
          "content": "Skirtuke „Atsarginės kopijos“ kiekvieną tašką galima atsisiųsti, ištrinti arba atkurti. Atkūrimas pakeičia visus esamus turnyro duomenis atsarginės kopijos duomenimis – dialogo lange nurodoma, kad to negalima anuliuoti, o pirmiausia automatiškai paimamas taškas „prieš atkūrimą“."
        },
        {
          "title": "Turnyro kūrimas iš atsarginės kopijos failo",
          "content": "Turnyrų sąraše siūloma „Importuoti atsarginę kopiją“: JSON atsarginės kopijos failas tampa nauju turnyru – naudingas perimant turnyrą iš kitos sistemos arba norint, kad archyvuotas įvykis vėl būtų skaitomas.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Importuojama iš TRF URL",
          "content": "„Importuoti iš URL“ paima FIDE TRF failą tiesiai iš viešojo adreso (pvz., Lichess Swiss TRF eksporto arba SwissChess, JaVaFo arba bbpPairings sukurtos nuorodos) ir sukuria naują turnyrą su žaidėjais, turais ir rezultatais. Priimami tik TRF failai; vidiniai adresai blokuojami, o dydis ir trukmė yra ribojami.",
          "badges": [
            "TRF",
            "URL"
          ]
        }
      ]
    },
    {
      "id": "chess960",
      "title": "Chess960 (Fišerio atsitiktiniai šachmatai)",
      "icon": "♟️",
      "items": [
        {
          "title": "Įjunkite jį ir pasirinkite režimą",
          "content": "„Chess960 (Fischer Random)“ jungiklis leidžia kiekvienam žaidimui pradėti nuo trauktos padėties; poravimas, spalvos ir įvertinimas nesikeičia. Pozicijos režimas nusprendžia, kaip dažnai ištraukiama nauja pozicija: viena pozicija visam turnyrui, viena kiekvienam raundui (įprastas pasirinkimas) arba viena žaidime/lentoje.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Pozicijos numeriai",
          "content": "Pozicijos identifikuojamos pagal jų Scharnagl numerį nuo 0 iki 959; numeris 518 yra klasikinė pradinė padėtis. Režimui „viena pozicija visam turnyrui“ galite prisegti fiksuotą skaičių; palikus lauką tuščią, sugeneruojamas 1 ratas atsitiktinai."
        },
        {
          "title": "Keitimas ir perbraižymas",
          "content": "„Keisti poziciją“ leidžia nustatyti kitą raundo arba vieno žaidimo numerį, įvesti galiojantį Chess960 FEN, perbraižyti arba perbraižyti kiekvieną raundo partiją; FEN galima nukopijuoti lentoms ir ekranams. Pats Chess960 jungiklis užsifiksuoja, kai suporuojamas 1 raundas – kiekvieno raundo padėtis gali būti keičiama.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Daugiau įrankių turnyro dienai",
      "icon": "🧰",
      "items": [
        {
          "title": "Kitų teisėjų turnyrų peržiūra",
          "content": "Kaip arbitras galite skaityti kiekvieną platformoje esantį turnyrą – apžvalgą, žaidėjus, komandas, poras, turnyrines lenteles, ataskaitas ir nustatymus kaip tik peržiūros paviršių, taip pat TRF, DWZ ir Excel duomenų eksportavimą. Sritys su asmeniniais arba neskelbtinais duomenimis lieka paslėptos: veiklos žurnalas, bendradarbių sąrašas, atsarginės kopijos, registracija, registracija, žiniasklaida ir ginčai. Nieko pakeisti negalite – tam reikia nuosavybės ar bendradarbiavimo.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Atvykimo patvirtinimo skydelis ir QR",
          "content": "Kai registracija įjungta, prietaisų skydelyje skaičiuojami užsiregistravę, laukiantys žaidėjai ir bendras žaidėjų skaičius bei rodomas kiekvieno įrašo metodas. „Nuskaityti QR kodą“ tikrina žaidėjus per kamerą (kodai pasirašomi ir patvirtinami serverio pusėje). „Pažymėti neatvykusius neaktyvius“ pažymi kiekvieną žaidėją, kuris neužsiregistravo, kaip neaktyvų iš karto, todėl jie nėra suporuoti.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Kontrolinis sąrašas prieš porų sudarymą",
          "content": "Porų puslapyje „Kontrolinis sąrašas“ atveria kiekvieno žaidėjo apžvalgą su taškų rezultatu, visų raundų spalvų istorija, ankstesniais oponentais, įskaitant jų rezultatus, ir plaukimo būseną (plaukioja aukštyn arba žemyn). Tai klasikinis patikrinimas prieš paskelbiant susiejimą.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatinis tvarkaraščio pildymas",
          "content": "Skirtuke „Tvarkaraštis“ „Automatinis pildymas“ išveda kiekvieną apvalią datą nuo pradžios datos, pradžios laiko ir intervalo (kasdien, kas 2 dienas, kas savaitę arba nemokamą valandų skaičių). Atskiros datos vėliau gali būti perrašytos; „Išvalyti“ viską nustato iš naujo."
        },
        {
          "title": "Žaidėjų perkėlimas į susijusį turnyrą",
          "content": "Jei kas nors užsiregistravo netinkamoje skiltyje, „Perkelti“ perkelia jį į kitą to paties renginio turnyrą. Tai veikia tik tada, kai nė vienas turnyras nepradėjo rato; startinis reitingas, lentos priskyrimas ir fiksuotas starto reitingas perskaičiuojami paskirties vietoje, o judėjimas yra audituojamas.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Patikros prieš 1 turą ir naudotojo sąsajos pagalba",
      "icon": "⚠️",
      "items": [
        {
          "title": "Rikiuoti įspėjimą prieš pirmąjį raundą",
          "content": "Prieš sudarant 1 turo poras sistema patikrina, ar dalyviai surikiuoti pagal reitingą (o komandų atveju — ar teisinga lentų tvarka). Jei ne, įspėjimas išvardija susijusius žaidėjus arba lentas — be to, pasigirsta garsinis pranešimas, kad signalas nepasimestų, jei dialogas liktų nepastebėtas. Galite vis tiek sudaryti poras arba pirmiausia ištaisyti rikiavimą.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Inline Pagalba nustatymuose",
          "content": "Konfigūracijos ekranai tiebreak, kategorijos, ir prizai atlikti trumpas inline paaiškinimas apie kiekvieną terminą. Panaudotos parinktys nebereikalingos, kai reikia grįžti prie vadovo.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Papildomi rodikliai su dviem skaitmenimis po kablelio",
          "content": "Išlaikymo vertės pateikiamos nuosekliai su šimtųjų tikslumu (pvz., 12.50 vietoj 12.5). Tai padeda išvengti painiavos su punktais ir atitikmenimis DSB- stiliaus ataskaitos produkcija."
        },
        {
          "title": "Registracija tik su kvietimu",
          "content": "Turnyro setup galite pažymėti renginį tik kaip invite- only. Sistema sukuria slaptą registracijos žymą; registracijos puslapį galima pasiekti tik per simbolinį URL. Turnyras lieka viešai matomas, bet dalyvavimas yra kontroliuojamas.",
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
      "title": "Admin pulto apžvalga",
      "icon": "🛡️",
      "items": [
        {
          "title": "Prieiga per / admin",
          "content": "Vartotojai su ADMIN arba SUPER _ ADMIN vaidmenį gauti tam skirtą skyrių pagal / admin su trimis skirtukų: Darbas, Sistema, ir Vartotojai. ARBITER, PLAYER, ir VIEWER vaidmenys negali įeiti ir yra nukreipti į / turnyrai (arba / aš PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Vaidmenys ir leidimai",
          "content": "Penki vaidmenys, žemiausias iki aukščiausio: VIEWER (rezervuota būsimam vienašališkam vaidmeniui; negali būti paskirtas šiame leidime). PLAYER (nuosavi žaidėjo duomenys + skaityti prieigą; gali turėti keletą susijusių žaidėjo eilutes vaikų ar stažuotojų vardu). ARBITER (nuosavi turnyrai + pripažintas bendradarbiavimas). ADMIN (visi turnyrai / renginiai / reitingai, vartotojų valdymas ne-adminedier vaidmenis). SUPER _ ADMIN (viskas aukščiau, plius skatinti kitus į admin pakopos, prieiga / api / admin / sistema, ir destruktyvus darbas, pavyzdžiui, backup-purge). Tik esamas SUPER _ ADMIN gali suteikti ADMIN arba SUPER _ ADMIN.",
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
      "title": "Apsimetimas kitu naudotoju",
      "icon": "🎭",
      "items": [
        {
          "title": "Prisijungti kaip kitam naudotojui",
          "content": "Nuo Naudotojų skirtukas, ADMIN gali įasmeninti kitą vartotoją - naudinga paramos ir atkurti pranešta klausimus. Originalus admin lieka susiję fone.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner & Sauga",
          "content": "Nors impersonation yra aktyvus, kiekvienas puslapis rodo vėliavą su įasmeninta vartotojo vardą ir originalaus admin vardą. Baneris sėdi normaliame dokumentų sraute (ne lipnus), todėl jis nepersidengia su navbaru."
        },
        {
          "title": "Apsimetimo užbaigimas",
          "content": "POST / api / auth / end- impersonation baigia sesiją ir atkuria originalią sąskaitą. Anoniminiai skambinantieji gauti 401, autentifikuoti skambinantieji be aktyvaus impersonation gauti 400 - švarios būsenos kodai stebėjimo.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Naudotojo valdymas",
      "icon": "👤",
      "items": [
        {
          "title": "Naudotojų sąrašas ir kūrimas",
          "content": "Naudotojai skirtukas išvardija kiekvieną sąskaitą su elektroniniu paštu, vaidmuo, ir sukūrimo data. \"Sukurti naujas\" nuostatas vartotojas su laikinu slaptažodžiu - kad slaptažodis rodomas vieną kartą."
        },
        {
          "title": "Keisti vaidmenį",
          "content": "Spustelėkite keičia vartotojo vaidmenį. Butstrap sistema admin yra apsaugotas nuo atsitiktinio demotion - ji negali būti žemesni nei ARBITER ar PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Atstatyti slaptažodį",
          "content": "\"Atkurti slaptažodį\" sukuria naują laikiną slaptažodį vartotojui. Vartotojas raginamas pakeisti kitą prisijungimo."
        },
        {
          "title": "Ištrinti naudotoją",
          "content": "Ištrinti vartotojo kaskados per savo turnyrus per schemą; tai turėtų būti daroma sąmoningai."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Užduotys ir rankinis paleidimas",
      "icon": "⚙️",
      "items": [
        {
          "title": "Vykdyti užduotis",
          "content": "Iš \"Jobs\" skirtuko galite rankiniu būdu įjungti tris foninius darbus: DWZ sync (reimportuokite reitingų sąrašą), DB atsarginę kopiją (PostgreSQL dump) ir atsarginę kopiją išvalykite (ištrinkite senas atsargines kopijas už saugojimo politiką). Kiekvienas startas įrašinėja JobRun eilutę.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Tiesioginė išvestis (SSE)",
          "content": "Nors darbas veikia savo produkcijos srautus į naršyklę per Server- Sent Renginiai. Jūs matote pažangą, klaidas, ir galutinę būklę be perkrovimo."
        },
        {
          "title": "Užduočių istorija",
          "content": "JobRens išlieka su pradžios / pabaigos laiko žymės, trukmė, išėjimo būsena, ir išėjimo iškarpa. Naudokite istoriją patikrinti, pvz, vakar naktį atsarginė Crons iš tikrųjų pavyko."
        },
        {
          "title": "Priverstinis DWZ sinchronizavimas",
          "content": "Rankinis DWZ gaidukas ignoruoja sterilizaciją ir visiškai importuoja DSB sąrašą. Naudinga, kai stale duomenų laikikliai po sąrašo pakeitimo.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Sistemos būsena",
      "icon": "📈",
      "items": [
        {
          "title": "Duomenų bazės & migracijos",
          "content": "Sistemos skirtukas zondo DB ryšį ir rodo naujausią taikomą Prisma migraciją. Padėti patvirtinti, kad visi bėgantys ankštys / konteineriai yra ant tos pačios schemos."
        },
        {
          "title": "Cron būsena",
          "content": "Už kiekvieną built- in Cron- (DWZ sinc, atsarginės kopijos, atsarginės išvalymas, dienos santrauka) rodo paskutinio sėkmingo paleisti laiko žyma. Trūkstamas įrašas reiškia, kad darbas nebuvo paleistas arba yra išjungtas."
        },
        {
          "title": "Aplinkos kintamieji",
          "content": "Kritiniai env kintamieji (DATABASE _ URL, NEXTAUTH _ URL, SMTP _ *, ADMIN _ NOTIFICATION _ EMAIL ir kt.) yra išvardyti su jų buvimo statusu - reikšmės NĖRA rodomos, tik \"set\" / \"nėra\". Leidžia jums pastebėti konfigūracijos spragas be nutekėjimo paslaptis.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Vykdymo informacija",
          "content": "Parodytas mazgo versija, serverio laikas ir konteinerio mazgo galvutės dangtelis (1536 MB). Dangtelis yra tyčinis: prieš branduolio OOM- žudikas užbaigia procesą, jis pavirsta už atminties ribų."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Pranešimai apie gedimus",
      "icon": "📧",
      "items": [
        {
          "title": "Gavėjas",
          "content": "Kas yra sukonfigūruotas ADMIN _ NOTIFIKATION _ EMAIL gauna kritinių incidentų laiškus. Jei neveikia, perspėjimai tyliai numetami - nustatykite."
        },
        {
          "title": "Kas sukelia perspėjimą",
          "content": "Perspėja: HTTP 5xx atsakymai, stebimi 4xx kodai (403 / 409 / 413), nepavyko importas (reitingų sąrašai, TRF), nepavyko atsargines kopijas, nepagautas išimtis ir OOM nutraukia.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Pasikartojimų šalinimas",
          "content": "Identiškos klaidos yra apkaltos slankiuoju langu (pirštų atspaudai + kategorija), todėl 5xx audra nesukuria šimtų laiškų. Lango ilgį galima konfigūruoti per ADMIN _ Notification _ DEDEP _ MINUTES."
        },
        {
          "title": "OOM stebėtojas (Sidecar)",
          "content": "Atskiras Docker konteineris stebi app konteinerio žurnalus OOM / abort modelius ir laiškus admin net jei app procesas nebeveikia. Tu lieki informuotas per sunkias avarijas.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Dienos santrauka",
          "content": "Pasirinktinai Cronas siunčia kasdien virškinimą kiekvieno perspėjimo iš paskutinių 24 h - įskaitant tuos, kurie slopinami dedubliavimosi. Naudinga filmuoti dalykus, kurie skrido po radaru.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Katalogai, reitingai & audito žurnalas",
      "icon": "🗂️",
      "items": [
        {
          "title": "Kiti administratoriaus skirtukai",
          "content": "Be darbų, sistemos ir vartotojų, yra skirtukas „Klubai“ ir – tik SUPER_ADMIN – „Audito žurnalas“. Audito žurnale pateikiami naudotojo įvykių (sukurtų, atnaujintų, pakeistų vaidmenų, ištrintų, apsimestinių, slaptažodžio nustatymo iš naujo) sąrašas ir sistemos nustatymų pakeitimai su laiko žyma, veikėju ir paveikta paskyra, 50 įrašų puslapyje.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Klubo katalogo ir reitingų atkūrimas",
          "content": "Viešasis klubų katalogas ir žaidėjų reitingai yra gaunami iš reitingų sąrašų ir yra atkuriami po kiekvieno sėkmingo DWZ arba FIDE importo (užduočių rūšys „klubų katalogo atkūrimas“ ir „reitingo atkūrimas“). Nepavykus atstatyti, pats importas galioja; perkūrimas taip pat gali būti paleistas ranka, o ko trūksta, tai sugaunama paleidžiant serverį.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Klubo koordinatės",
          "content": "Skirtuke „Klubai“ tvarkomos klubų žemėlapio koordinatės; susietas vietų katalogas automatiškai užpildo trūkstamas vietas. Klubai, kurių nebėra jokiame sąraše, yra nulinami, o ne ištrinami, todėl vieną kartą įvestos koordinatės išsaugomos.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Reitingų sąrašo importas (idempotentinis)",
      "icon": "🔁",
      "items": [
        {
          "title": "Tęsti iš dalies nepavyko",
          "content": "Jei Reitingų sąrašo importo miršta partway per (pvz tinklo žagsulys), kitas paleisti vėl iš kur jis paliko, o ne pradėti per. Įgyvendinta per dalinius unikalius indeksus (pkz DWZ, fideId FIDE) ir skipDuplaces."
        },
        {
          "title": "Atominis pakeitimas",
          "content": "Iš naujo įkeliant sąrašą, senasis stalas nėra ištrinamas - paieška lieka prieinama visą importo laiką. Tik pabaigoje sistema atomiškai keičia naują sąrašą, todėl nėra ištuštinimo lango.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Paslėpti daliniai duomenys",
          "content": "Kol kas dar nebaigtas importas nėra viešai atskleistas. Žaidėjai niekada nemato \"įkelto\" sąrašo vidurio importo."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "DI asistentai (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Ką siūlo MCP serveris",
          "content": "OpenPairing veikia Model Context Protocol serveris adresu /api/mcp (Streamable HTTP), todėl DI asistentai, pavyzdžiui, Claude, gali tiesiogiai ieškoti šachmatų duomenų. Viešiems įrankiams paskyros nereikia: paskelbti turnyrai su turnyrinėmis lentelėmis, poromis, kryžminėmis lentelėmis, atkrintamųjų tinkleliais, tvarkaraščiais ir partijomis PGN formatu, DWZ/FIDE žaidėjų paieška ir reitingų istorija, klubai, reitingų sąrašai ir senasis DWZ archyvas.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Konfigūracijos failas HTTP klientams",
          "content": "Klientams, kurie priima nuotolinius MCP serverius mcpServers JSON konfigūracijoje (pavyzdžiui, Cursor), pakanka šio įrašo, paskyros nereikia. Programoje Claude Desktop arba svetainėje claude.ai vietoj to pridėkite aukščiau nurodytą adresą kaip pasirinktinę jungtį (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (komandų eilutė)",
          "content": "Paleiskite šią komandą savo projekte, kad užregistruotumėte serverį Claude Code; pridėkite --scope user, kad jis būtų pasiekiamas visuose projektuose. Claude Code viduje komanda /mcp parodo, ar ryšys veikia.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klientai tik su stdio",
          "content": "Klientai, kurie gali paleisti tik vietines programas (stdio), pavyzdžiui, claude_desktop_config.json programoje Claude Desktop, jungiasi per tiltą mcp-remote. Jam reikia Node.js; npx jį atsisiunčia pirmojo paleidimo metu.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Teisėjai ir administratoriai: asmeninis API raktas",
          "content": "Su asmeniniu API raktu, siunčiamu kaip Authorization antraštė, teisėjai ir administratoriai gauna visą katalogą: turnyro nustatymus, žaidėjus, turus, rezultatus, eksportą ir administravimą. Raktas gali atlikti tai, ką leidžia jūsų vaidmuo, tik skaitymo arba skaitymo ir rašymo režimu; negrįžtamiems veiksmams, tokiems kaip trynimas ar nustatymas iš naujo, papildomai reikia atskiros žymos 'Allow destructive actions' (leisti destruktyvius veiksmus). Pridėkite prie URL ?profile=lean (90 įrankiai), core (154, numatytasis) arba full (187), kad pasirinktumėte įrankių rinkinį.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Sukurti API raktą", "url": API_TOKENS_URL }
        },
        {
          "title": "Raktas Claude Code ir stdio klientuose",
          "content": "Claude Code perduokite raktą su --header, kaip parodyta. Naudodami mcp-remote, į args pridėkite \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" ir skiltyje env nustatykite OPENPAIRING_AUTH reikšmę \"Bearer opk_…\", todėl raktas nerodomas procesų sąrašuose.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Projekto struktūra ir konvencijos",
      "icon": "📁",
      "items": [
        {
          "title": "Aplankai",
          "content": "src / app / (Next.js App Router), src / lib / (verslo logika), src / components / (UI), prisma / (schema, migracija, sėkla), e2e / (Playwright testai + arrangementai), bin / (išorinė pora binaries). Kelias alias \"@ /\" nurodo \"src /\"."
        },
        {
          "title": "Perskaitykite CLAUDE.md ir AGENTS.md",
          "content": "Abi bylos ne atpirkimo šaknis padengti projekto taisykles. Jie pažymi, kad Next.js 16 turi lūžio pakeitimus - konsultuotis mazgas _ moduliai / šalia / dist / docs / prieš rašant naują pagrindų kodą."
        },
        {
          "title": "Technical Stack",
          "content": "Next.js 16 (App Router, Serverio Komponentai), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Kreditai, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shelcn / ui (Base UI), Vitest, bbpPairings v6 (išorinis)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM scenarijai",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (kūrimo serveris adresu localhost:3000), npm run build (produkcinė versija), npm run lint (ESLint), npm test (vienkartinis Vitest paleidimas), npm run test:watch (Vitest stebėjimo režimu)."
        },
        {
          "title": "Išorinių vykdomųjų failų atsisiuntimas",
          "content": "npm run install-bbp atsisiunčia bbpPairings vykdomąjį failą į ./bin/. npm run install-javafo atsisiunčia alternatyvią JaVaFo programą. Be jų Šveicarijos sistemos porų sudarymas nepavyksta."
        },
        {
          "title": "Pradiniai duomenys (seed)",
          "content": "npm run seed paleidžia prisma/seed.ts ir sukuria apie 70 demonstracinių visų septynių tipų turnyrų (visos būsenos), taip pat renginį ir du reitingų sąrašus. Visi turi priešdėlį 'DEMO ' (slug'ai 'demo-…'); senesnio seed'o 'TEST ' eilutės išvalomos. Neprisijungus veikianti versija įkelia tuos pačius duomenis iš savo tuščio turnyrų sąrašo („Įkelti demonstracinius turnyrus“) ir vėl pašalina būtent tuos duomenis."
        },
        {
          "title": "End-to-end testai",
          "content": "npm run test:e2e paleidžia Playwright testų rinkinį per ./e2e/run.sh. test:e2e:api paleidžia tik API tvarkyklę, test:e2e:ui – tik UI tvarkyklę. Abu naudoja tuos pačius testinius duomenis iš e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Duomenų bazė & Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Sukurti migraciją",
          "content": "npx prisma migruoti dev - vardas < vardas > sukuria naują migraciją iš modifikuotos prisma / schema. prisma ir taikyti jį dev DB."
        },
        {
          "title": "Atnaujinti klientą",
          "content": "npx prisma generuoti atgaivina sukurtas Prisma klientas. Išvesties kelias: src / generated / prisma - pagal konvenciją klientas gyvena ten, ne mazgas _ moduliai."
        },
        {
          "title": "Schema modeliai",
          "content": "Pagrindiniai modeliai: Vartotojas, Turnyras, Žaidėjas, Komanda / TeamMember, Apvalus, Derinimas, TeamPining / BoardPining. Konfigūracija: TiebrakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin / ops: JobRun, TournamentCollaborator, ErroNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Vietinis Postgres",
          "content": "doker komponuoti -d pradeda PostgreSQL 16 konteineris plius atsarginės ir OOM- watcher šoninės. Caddy profilis aktyvuojamas tik \"prod\"."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testai",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest sąranka",
          "content": "vitest.config.ts globalai įjungti (nėra aprašymo / jis / tikėtis importo reikia) ir žino \"@ /\" slapyvardį. Setup failas: src / test / setup-intl.ts (i18n archives)."
        },
        {
          "title": "Atlikti vieną testą",
          "content": "npx vitest run src / lib / category - visas katalogas. npx vitest run src / lib / tiebreak / koya.test.ts - vienas failas. Testai gyvena _ _ testai _ _ / aplankai šalia šaltinio."
        },
        {
          "title": "Tikri TRF testiniai failai",
          "content": "e2e / armatūra / turi 11 tikrų \"SwissChess TRF\" bylų dūmų pakuotei. Keičiant I / O formato failus, visada bandomi tikri gamintojo failai, ne tik rankų darbo pavyzdžiai.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e / run.sh žino \"api\" ir \"ui\" vairuotojus. Strategijos modelis leidžia tą patį bandomąjį atvejį paleisti kaip HTTP užklausą arba per UI - greitas atsiliepimas ir realus regresija viename rinkinyje."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Išplėtimo taškai",
      "icon": "🧩",
      "items": [
        {
          "title": "Porų sudarymo programos pridėjimas",
          "content": "Sukurti naują variklį, įgyvendinantį variklio sąsają src / lib / paining / ir užregistruoti jį gamykloje engine.ts. Bendravimas vyksta per TRF (trf- wers.ts ir output- parser.ts) - Round- Robin naudoja Berger stalus ir nereikia jokių išorinių dvejetainių."
        },
        {
          "title": "Papildomo rodiklio pridėjimas",
          "content": "Rašyti gryną funkciją src / lib / tiebreak / su parašu (kontekstas: TiebreakContext) = > skaičius [] ir užregistruoti ją registruoti.ts. Komandinis variantas atspindi jį komandos-registry.ts / komandos-skaičiuoklė. Bandymai koliuoti _ _ testai _ _ /."
        },
        {
          "title": "Kategorijos filtrai",
          "content": "src/lib/category/ apibrėžia keturis filtrų tipus: AGE (jaunimas), AGE_MIN (senjorai), RATING ir GRADE (mokyklinių klasių intervalas). Nauji filtrai laikosi to paties modelio: gryna funkcija + Zod schema src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacionalizavimas",
      "icon": "🌍",
      "items": [
        {
          "title": "next- intl sąranka",
          "content": "next- intl su numatytąja locale vokiečių, virėjas pagrindu, nėra URL priešdėlis. Vertimai gyvai žinutės / de.json ir messages / en.json. Serverio pusė per getTranslations () iš next- intl / serverio."
        },
        {
          "title": "Žinynas yra atskiras",
          "content": "Šis pagalbos puslapis (src / app / help / content.ts) sąmoningai turi savo literatūrą (contentDe ir contentEn), ne žinutėse /. Tai išlaiko programėlę pagalbos tekstai ir pagalbos apžvalga atsieta - testas src / i18n / _ _ tests _ _ / turnyras-help-keys.test.ts saugo ribą."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentation & Auth",
      "icon": "🔬",
      "items": [
        {
          "title": "Serverio paleidimo kabliukai (hooks)",
          "content": "src / instrumentation.ts įgyvendina Next.js 'register () (env validation, admin bootstrap, DWZ + backup-valge crons, unhandledRejection / ApunktExceptException managers) ir onRequestError (), kuri perkelia route-handler klaidas admin pranešėjui."
        },
        {
          "title": "Auth Helpers",
          "content": "src / lib / auth- helpers.ts teikia reikmenis Auth (), reikmenis TournamentAccess () (nuosavybės ir bendradarbio patikrinimas), ir reikmenis Admin () (ADMIN vaidmuo). API maršrutus visada turėtų saugoti vienas iš šių pagalbininkų, o ne specialūs patikrinimai."
        },
        {
          "title": "Admin notifier",
          "content": "Src / lib / notification / release-admin.ts yra pagrindinis perspėjimų atvykimo punktas. Jis niekada meta, dubliuoja pirštų atspaudų + kategorija + langas, ir yra laidinis per SMTP. Kategorijos yra išlaikomos src / lib / notification / commandities.ts (HTTP _ 5XX, BACcup _ FAIURE, IMPORT _ FAIURE, UNCAUGHT _ EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
