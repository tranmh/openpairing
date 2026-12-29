import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// ─── Romanian ─────────────────────────────────────────────

export const contentRo: HelpContent = {
  pageTitle: "Ajutor",
  pageSubtitle:
    "Bun venit la OpenPairing — sistemul de gestionare a turneelor de șah. Aici găsești o prezentare generală a tuturor funcțiilor.",
  tocTitle: "Cuprins",
  playerSectionTitle: "Pentru jucători, părinți și antrenori",
  arbiterSectionTitle: "Pentru arbitri și directori de turneu",
  adminSectionTitle: "Pentru administratori",
  developerSectionTitle: "Pentru dezvoltatori",
  playerSection: [
    {
      id: "public-tournament-view",
      title: "Pagina publică a turneului",
      icon: "🌐",
      items: [
        {
          title: "Clasament și ierarhie în timp real",
          content:
            "Fiecare turneu publicat are propria pagină publică. Poți consulta oricând clasamentul actual cu puncte și valori de departajare, fără a fi nevoie să te autentifici.",
        },
        {
          title: "Împerecheri",
          content:
            "Pagina de împerecheri arată rundele curente și cele anterioare — cine joacă împotriva cui, numerele meselor și rezultatele.",
        },
        {
          title: "Tabel încrucișat",
          content:
            "Tabelul încrucișat afișează dintr-o privire toate rezultatele individuale dintre jucători. Deosebit de util la turneele în sistem turul fiecare cu fiecare (round-robin).",
        },
        {
          title: "Lista jucătorilor",
          content:
            "O listă completă a tuturor jucătorilor înscriși, cu ratingurile lor (Elo, DWZ) și apartenența la club.",
        },
        {
          title: "Evenimente și turnee surori",
          content:
            "Mai multe turnee pot fi grupate sub un singur eveniment (de ex. Open + U18 + Seniori în același weekend, sau Standard + Blitz la același festival). Vizitează /public/events/[slug] pentru centrul comun, cu o prezentare generală și legături către fiecare sub-turneu. Pe fiecare pagină de turneu, o bară de pastile deasupra navigării listează turneele surori — un singur clic comută între ele fără a redeschide centrul.",
          badges: ["Events", "Hub", "Sibling switcher"],
        },
        {
          title: "Notificări pentru runde noi",
          content:
            "Pe pagina publică a turneului, atinge „Anunță-mă”, permite notificările, caută-ți numele (sau numărul de start) și salvează — fără cont, fără e-mail. Poți alege până la 20 de jucători per turneu (de ex. ca părinte sau antrenor), echipe în turneele pe echipe sau „Tot turneul”. Imediat după salvare sosește o confirmare; dacă nu sosește, dispozitivul tău blochează notificările. De îndată ce arbitrul împerechează o rundă, primești câte o notificare pentru fiecare jucător, cu masa, culoarea și adversarul (sau „liber”); pentru echipe, meciul și — după ce componența este introdusă — masa și culoarea. Dacă arbitrul modifică împerecherile, o notificare de „modificare” o înlocuiește pe cea anterioară, dar numai pentru jucătorii afectați; dacă runda este ștearsă, notificarea anunță că împerecherile au fost retrase. În turneele fiecare-cu-fiecare, prima rundă sosește imediat, iar fiecare rundă următoare după ce runda anterioară s-a încheiat. Rezultatele și clasamentele nu sunt trimise; o notificare mai veche de 2 ore este eliminată.",
          badges: ["Push", "No account"],
        },
        {
          title: "Notificări: iPhone, oprire, per dispozitiv",
          content:
            "Pe iPhone și iPad (iOS 16.4 sau ulterior), notificările funcționează doar pentru site-urile de pe ecranul principal: atinge Partajare în Safari, alege „Adaugă pe ecranul principal”, deschide noua pictogramă și atinge acolo „Anunță-mă”. Pentru a opri notificările, deschide din nou „Anunță-mă” și elimină nume sau alege „Oprește toate notificările”; poți bloca notificările și din browser. Totul se încheie de la sine la 14 zile după turneu. Selecția ta se aplică doar dispozitivului pe care ai salvat-o — pe un al doilea telefon, configureaz-o acolo. Dacă arbitrul restaurează o copie de rezervă a turneului, selecțiile se pierd și trebuie să le salvezi din nou.",
          badges: ["iPhone", "Per device"],
        },
      ],
    },
    {
      id: "kiosk-display",
      title: "Afișaj chioșc în sala de joc",
      icon: "📺",
      items: [
        {
          title: "Ce este chioșcul?",
          content:
            "Chioșcul este o vizualizare pe ecran complet, fără elemente de interfață, pentru televizoare sau proiectoare din sala de joc. Rotește automat între împerecheri, clasament, ultimele rezultate, tabel încrucișat, arborele KO și clasamentul pe echipe — fără bară de navigare, fără banner de imprimare. Deschide direct /public/kiosk/<slug> sau cere arbitrului să folosească pagina de configurare.",
          badges: ["Full-screen", "Auto-rotate"],
        },
        {
          title: "Transmite un rezultat de la chioșc",
          content:
            "Când arbitrul activează introducerea rezultatelor (submit=1 în adresa URL a chioșcului), poți atinge numele tău, vezi împerecherea ta și raportezi rezultatul (Alb / Remiză / Negru). Transmiterea apare ca „În așteptare” în tabloul de bord al arbitrului și este aprobată acolo.",
          badges: ["Tap-to-search", "Teams: no"],
        },
        {
          title: "Pagini externe",
          content:
            "Chioșcul poate roti, de asemenea, pagini web externe (site-uri ale sponsorilor, programe, federații) între vizualizările turneului, prin iframe. Unele site-uri blochează încorporarea în iframe — acest lucru devine vizibil în timpul rulării.",
        },
      ],
    },
    {
      id: "online-registration",
      title: "Înscriere online",
      icon: "📝",
      items: [
        {
          title: "Auto-înscriere",
          content:
            "Dacă directorul de turneu a activat înscrierea online, te poți înscrie direct prin pagina publică a turneului. Introdu numele, clubul și, opțional, ID-ul FIDE sau numărul național de rating.",
        },
        {
          title: "Căutare jucător DSB",
          content:
            "În timpul înscrierii, poți căuta numele tău în baza de date a Federației Germane de Șah. Ratingul tău DWZ și datele clubului sunt apoi completate automat.",
          badges: ["DSB"],
        },
        {
          title: "Starea înscrierii",
          content:
            "În funcție de setări, înscrierea ta va fi examinată și aprobată de directorul de turneu sau acceptată imediat.",
        },
      ],
    },
    {
      id: "player-portal",
      title: "Portalul jucătorului și contul",
      icon: "🔑",
      items: [
        {
          title: "Acces prin Magic Link",
          content:
            "Prin Portalul jucătorului, poți consulta datele tale personale din turneu. Accesul se face printr-un magic link trimis pe e-mail — fără parolă.",
        },
        {
          title: "Prezentare personală",
          content:
            "În portal poți vedea împerecherile, rezultatele și poziția ta actuală. Rămâi la curent pe tot parcursul turneului.",
        },
        {
          title: "Cont de jucător (PLAYER)",
          content:
            "Înscrierea la un turneu îți creează automat un cont de jucător (PLAYER) fără parolă. Autentifică-te la /login cu un magic link trimis pe e-mail — fără parolă și fără un pas separat de înregistrare.",
          badges: ["Passwordless"],
        },
        {
          title: "/me — Tabloul tău de bord",
          content:
            "/me listează fiecare turneu la care ești înscris, cu clasamentul în timp real și următoarea ta împerechere. Părinții și antrenorii cu mai mulți jucători înscriși primesc un aspect cu mai mulți jucători, care afișează câte un card pentru fiecare jucător.",
          badges: ["Single", "Multi"],
        },
        {
          title: "Înscrierea mai multor jucători",
          content:
            "Părinții și antrenorii pot înscrie mai mulți jucători într-un singur flux. Relația (eu însumi, copil, elev) este înregistrată — pentru „eu însumi”, profilul public este revendicat automat; pentru copii, revendicarea profilului este păstrată pentru ca cel mic să o facă mai târziu.",
          badges: ["Parents", "Trainers"],
        },
        {
          title: "Trecerea unui copil într-un cont propriu",
          content:
            "Odată ce un copil este suficient de mare, fluxul de separare îl mută din contul părintelui/antrenorului într-un cont de jucător (PLAYER) propriu. Toate înregistrările jucătorului și profilul public sunt transferate; un jurnal de audit înregistrează mutarea.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "player-profile",
      title: "Profil public al jucătorului",
      icon: "🪪",
      items: [
        {
          title: "Pagina de profil /public/players/…",
          content:
            "Fiecare jucător are o pagină publică de profil cu un grafic al evoluției DWZ de-a lungul carierei, statistici pe viață (procent de victorii pe interval de rating, echilibrul culorilor, principalii adversari) și lista completă a turneelor jucate.",
        },
        {
          title: "Revendicarea unui profil",
          content:
            "Un profil nerevendicat este o pagină simplă, doar pentru citire, cu un buton „Revendică”. Poți revendica printr-un link pe e-mail sau direct la fața locului folosind un cod de acces emis de arbitru.",
          badges: ["Email-Claim", "Walk-In"],
        },
        {
          title: "Insigne și realizări",
          content:
            "Profilurile colectează insigne pe fiecare turneu (de ex. erou al mesei, ucigaș de giganți, derby de club) și insigne cumulative din toate evenimentele.",
        },
        {
          title: "Recunoașterea jucătorului care revine",
          content:
            "Dacă te înscrii cu un e-mail pe care sistemul îl cunoaște deja, te recunoaște ca jucător care revine și îți afișează datele existente, plus o invitație de a-ți „revendica profilul”.",
        },
      ],
    },
    {
      id: "player-highlights",
      title: "Momente speciale, mementouri și rapoarte",
      icon: "✨",
      items: [
        {
          title: "Momente speciale și carduri de distribuire",
          content:
            "Odată ce rezultatele notabile sunt confirmate, sistemul creează momente speciale (ucigaș de giganți, serie de victorii, derby de club, erou al mesei) și carduri OG distribuibile în format 1200×630 (feed) și 1080×1920 (story).",
          badges: ["Giant-Slayer", "Streak", "Club-Derby", "Board-Hero"],
        },
        {
          title: "E-mailuri la publicarea rundei",
          content:
            "Când o rundă este publicată, primești un e-mail cu împerecherea ta — numărul mesei, culoarea și informații despre adversar, livrate direct în căsuța ta de e-mail.",
        },
        {
          title: "Mementouri T-7 / T-1",
          content:
            "Un cron trimite mementouri cu o săptămână și cu o zi înainte de turneu, astfel încât nimeni să nu uite să se prezinte.",
          badges: ["Cron"],
        },
        {
          title: "Raport de finalizare a turneului",
          content:
            "După încheierea evenimentului, primești un raport personal cu rezultatele tale, previziunea DWZ, clasamentul final și fiecare moment special obținut.",
        },
        {
          title: "Retragere sau cerere de bye",
          content:
            "Din portal te poți retrage sau poți solicita un bye. Cererile ajung direct la directorul de turneu.",
          badges: ["Withdrawal", "Bye Request"],
        },
        {
          title: "Contestarea rezultatului",
          content:
            "Dacă un rezultat confirmat este greșit, îl poți contesta din portal. Arbitrul vede contestația în tabloul său de bord și decide.",
          badges: ["Dispute"],
        },
      ],
    },
    {
      id: "player-data-rights",
      title: "Datele și drepturile tale (GDPR)",
      icon: "🔒",
      items: [
        {
          title: "Export de date",
          content:
            "Din portal poți descărca un fișier JSON semnat care conține toate datele tale stocate — portabilitatea datelor conform Art. 20 GDPR.",
          badges: ["Art. 20"],
        },
        {
          title: "Ștergere cu perioadă de grație de 7 zile",
          content:
            "Poți solicita ștergerea. După o perioadă de grație de 7 zile, datele sunt anonimizate, iar înregistrările dependente (înscrieri, rezultate) sunt propagate corect — rezultatele istorice ale turneelor rămân intacte statistic.",
          badges: ["Anonymisation"],
        },
      ],
    },
    {
      id: "check-in-en",
      title: "Check-in",
      icon: "✅",
      items: [
        {
          title: "Check-in prin cod QR",
          content:
            "Dacă directorul de turneu a activat check-in-ul, te poți înregistra la fața locului prin cod QR. Astfel, organizatorii știu cine este prezent.",
        },
      ],
    },
    {
      id: "result-submission",
      title: "Transmiterea rezultatelor",
      icon: "📊",
      items: [
        {
          title: "Transmiterea rezultatelor",
          content:
            "În funcție de setările turneului, îți poți transmite singur rezultatul partidei după joc. Există trei moduri:",
        },
        {
          title: "Mod: Aprobare de către arbitru",
          content:
            "Transmiți rezultatul, iar arbitrul îl verifică și îl confirmă. Până la confirmare, acesta rămâne salvat ca propunere.",
          badges: ["Arbiter Approve"],
        },
        {
          title: "Mod: Confirmare de ambii",
          content:
            "Ambii jucători trebuie să confirme rezultatul. Dacă transmiterile nu coincid, se creează o contestație pe care arbitrul o rezolvă.",
          badges: ["Both Confirm"],
        },
        {
          title: "Mod: Transmitere directă",
          content:
            "Rezultatul transmis este acceptat imediat — nu este necesară nicio confirmare suplimentară.",
          badges: ["Direct Submit"],
        },
      ],
    },
    {
      id: "standings-tiebreaks",
      title: "Clasament și departajări",
      icon: "🏆",
      items: [
        {
          title: "Cum funcționează clasamentele?",
          content:
            "Jucătorii sunt mai întâi ordonați după puncte. Când jucătorii sunt la egalitate de puncte, valorile de departajare determină clasamentul final.",
        },
        {
          title: "Buchholz",
          content:
            "Valoarea Buchholz este suma punctelor tuturor adversarilor tăi. Cu cât adversarii tăi sunt mai puternici, cu atât Buchholz-ul tău este mai mare. Buchholz Cut 1 elimină scorul celui mai slab adversar.",
          badges: ["Swiss"],
        },
        {
          title: "Sonneborn-Berger (SB)",
          content:
            "Valoarea Sonneborn-Berger numără punctele întregi ale adversarilor pe care i-ai învins și jumătate din punctele adversarilor cu care ai remizat. Deosebit de comună la turneele turul fiecare cu fiecare (round-robin).",
          badges: ["Round Robin"],
        },
        {
          title: "Alte departajări",
          content:
            "OpenPairing acceptă peste 25 de sisteme de departajare diferite, inclusiv Scor progresiv, Rating de performanță, FIDE Fine, sistemul Koya, Întâlnire directă și multe altele.",
        },
        {
          title: "Previziune DWZ (neoficială)",
          content:
            "Coloana „Previziune DWZ” arată noul rating DWZ german estimat al fiecărui jucător după fiecare rundă, pe baza partidelor finalizate. Implementează DSB Wertungsordnung (Anhang 1.2: coeficient de dezvoltare cu accelerare pentru tineret la jucătorii sub 20 de ani și frânare pentru jucătorii sub DWZ 1300 cu rezultate negative). Pierderile prin neprezentare (forfait) și bye-urile sunt excluse. DWZ-ul oficial este stabilit doar de evaluarea DSB — această previziune nu are caracter obligatoriu. Dă clic pe numele unui jucător din clasament pentru a vedea graficul rundă cu rundă.",
          badges: ["DSB", "Preview"],
        },
        {
          title: "Rating live vs. rating de start",
          content:
            "În turneele lungi (de ex. campionatele de club pe jumătate de an), DWZ-ul sau Elo-ul se poate schimba între runde. Clasamentul afișează atunci atât ratingul înghețat la începutul turneului (folosit pentru ordonare și departajări), cât și ratingul live curent, unul lângă altul, atunci când diferă. Împerecherile și departajările conforme FIDE continuă să folosească ratingul de start; doar afișarea urmează valoarea live.",
          badges: ["Start", "Live"],
        },
      ],
    },
    {
      id: "reading-crosstable",
      title: "Citirea tabelului încrucișat",
      icon: "📋",
      items: [
        {
          title: "Ce arată tabelul încrucișat?",
          content:
            "Tabelul încrucișat arată toate rezultatele dintre jucători într-o matrice. Fiecare celulă conține rezultatul împotriva adversarului respectiv (1 = victorie, ½ = remiză, 0 = înfrângere). Este prezentarea generală centrală, în special la turneele turul fiecare cu fiecare (round-robin).",
        },
      ],
    },
    {
      id: "multi-stage-tournaments",
      title: "Turnee în mai multe etape",
      icon: "🔗",
      items: [
        {
          title: "Calificare și finală într-un singur turneu",
          content:
            "Unele turnee se desfășoară în mai multe etape: mai întâi o calificare (grupe elvețiene sau round-robin), apoi o etapă finală sub formă de knock-out sau de plasament. Rămâne în continuare un singur turneu cu o singură adresă publică - nu trebuie niciodată să comutați între două pagini de turneu.",
          badges: ["1 tournament", "several stages"],
        },
        {
          title: "File de etapă",
          content:
            "O bandă cu tabele care listează fiecare etapă se află deasupra clasamentului, perechilor și tabelului încrucișat. Fiecare etapă are propria sa masă; numerele rundei rulează continuu pe tot parcursul turneului. Comutarea etapelor vă păstrează vizualizarea curentă și filtrul de categorii și reseta doar selecția rundei. O etapă cu eliminare directă nu are tabel încrucișat — arată în schimb tabloul.",
        },
        {
          title: "Clasament final pe toate etapele",
          content:
            "Odată ce ultima etapă este finalizată, apare fila „Clasament final”. Acesta îmbină fiecare etapă într-o singură masă de închidere: cine a mai obținut termină înaintea celor eliminați mai devreme, iar în cadrul unei etape, clasamentul de acolo decide. Înainte de aceasta, o notă explică că clasamentul final este stabilit doar după ultima etapă.",
          badges: ["Final ranking"],
        },
        {
          title: "Baraj și rundă de clasare",
          content:
            "Dacă participanții sunt egali la puncte și la fiecare departajare la tăierea de calificare, arbitrul poate introduce un baraj — o etapă scurtă proprie care decide doar locurile disputate; este marcat ca baraj în fila. Într-o rundă de plasare nimeni nu este eliminat: se joacă în continuare după o înfrângere până când fiecare loc a fost jucat.",
          badges: ["Playoff", "Placement round"],
        },
      ],
    },
    {
      id: "player-rankings",
      title: "Clasament & Statistici jucător",
      icon: "🧮",
      items: [
        {
          title: "Clasamente de la DWZ și Elo",
          content:
            "/public/players/rankings oferă liste de clasare construite din listele germane DWZ și FIDE importate, filtrabile după tip de rating, federație, stat, oraș, club, categorie de vârstă și sex. Există pagini de destinație gata făcute pentru Germania, fiecare stat federal, femei, U8 până la U25, seniori 50+/65+ și Elo standard/rapid/blitz. Jucătorii inactivi sunt ascunși în mod implicit; primele 10.000 de locuri sunt accesibile (50 pe pagină).",
          badges: ["DWZ", "Elo", "Filters"],
        },
        {
          title: "Căutător de talente",
          content:
            "Găsitorul de talente listează jucătorii tineri cu cel mai mare câștig în percentila anului lor de naștere pe 1, 3, 6 sau 12 luni – curbele în creștere ies în evidență înainte de ratingul absolut. Jucătorii care nu au suficient istoric de rating pur și simplu nu apar.",
        },
        {
          title: "Rating ajustat în funcție de vârstă (indice de talent)",
          content:
            "Ratingul ajustat în funcție de vârstă este ratingul unui jucător minus ratingul median al tuturor celor născuți în același an: pozitiv înseamnă mai puternic decât un jucător obișnuit de acea vârstă. Lista sortează după percentila de vârstă, astfel încât juniorii puternici nu sunt îngropați sub adulți mai puternici. Anii de naștere cu mai puțin de 30 de jucători evaluați sunt excluși.",
          badges: ["Cohort median"],
        },
        {
          title: "Harta percentilei",
          content:
            "Harta percentilei arată, pentru fiecare an de naștere, ratingul la a 5-a, a 10-a, a 25-a, a 50-a, a 75-a, a 90-a și a 95-a percentile — „cât de bine este la vârsta mea?”. Descrie jucătorii care există astăzi și nu este în mod explicit o prognoză a modului în care un rating se dezvoltă odată cu vârsta.",
        },
        {
          title: "Jucători subestimați",
          content:
            "Această listă compară performanța turneului pe această platformă cu DWZ publicată: performanța (ratingul mediu al adversarilor + 400 × (câștiguri − înfrângeri)/partide) minus DWZ, pe o fereastră de 12 luni, numai controlul standard al timpului, cel puțin 10 partide cu rating. Neprezentări, bye-uri și adversarii neevaluați nu sunt luate în considerare.",
          badges: ["Perf gap", "min. 10 games"],
        },
        {
          title: "Recorduri de etapă",
          content:
            "Panourile „cel mai tânăr pentru a ajunge la 1200 / 1400 / 1600 / 1800 / 2000 / 2200” arată cine a depășit cel mai devreme pragul de rating. Captura a început abia în iulie 2026, așa că plăcile se umplu în timp; vârstele sunt derivate din anul nașterii (sursele nu indică data nașterii), iar oricine deja peste pragul când a început captura este ascuns în mod implicit.",
          badges: ["since July 2026"],
        },
        {
          title: "De unde vin numerele",
          content:
            "Fiecare listă este derivată din listele de rating DWZ și FIDE importate și este recalculată după fiecare import de listă - DWZ zilnic ori de câte ori portalul de rating livrează date modificate, FIDE lunar. Aceasta este o prezentare neoficială; publicațiile Federației Germane de Șah și ale FIDE rămân de autoritate. Percentile, valorile ajustate în funcție de vârstă și comparațiile de reper au nevoie de cel puțin 30 de jucători într-un an de naștere, altfel câmpul rămâne gol. Regiunea și clubul provin din cheia de club DWZ, astfel încât jucătorii doar FIDE nu au nicio regiune.",
        },
      ],
    },
    {
      id: "clubs-and-overall-stats",
      title: "Cluburi & Statistici generale",
      icon: "🏛️",
      items: [
        {
          title: "Directorul clubului",
          content:
            "/public/clubs vă permite să căutați cluburi după nume, cod poștal sau oraș și să sortați după numărul de membri, DWZ medie, Elo mediu sau nume. Fiecare pagină de club arată numărul de membri, mediile DWZ/Elo și evaluările de top, o hartă a locației și lista de membri.",
        },
        {
          title: "Indicele de dezvoltare a tinerilor",
          content:
            "Indicele de dezvoltare a tinerilor clasifică cluburile în funcție de progresul juniorilor, mai degrabă decât de puterea topului consiliului de conducere: creșterea percentilă mediană a membrilor U25 pe parcursul a 12 luni, numărul de angajați U25, numărul de juniori de top 10 % și scorul median ajustat în funcție de vârstă. Sunt enumerate doar cluburile cu suficienți membri activi U25; cifrele provin din lista DWZ.",
          badges: ["U25", "DWZ"],
        },
        {
          title: "Pagina de statistici",
          content:
            "/public/stats rezumă fiecare listă de rating importată: numărul de cluburi, jucători cu rating DWZ și Elo, două histograme de distribuție a ratingului și cluburile de top după medie DWZ și Elo medie.",
        },
        {
          title: "Export și imprimare",
          content:
            "Fiecare dintre aceste liste poate fi exportată ca JSON și are propria sa vizualizare de tipărire - la îndemână pentru rapoartele cluburilor și aplicațiile de finanțare a tinerilor.",
          badges: ["JSON", "Print"],
        },
      ],
    },
    {
      id: "more-features",
      title: "Mai multe funcții pentru jucători",
      icon: "✨",
      items: [
        {
          title: "Turnee eliminatorii (knockout)",
          content:
            "Turneele eliminatorii sunt afișate ca un tablou. Pierzi o partidă și ești eliminat (sau cobori pe partea perdanților în dubla eliminare). Ordonarea se face de obicei după rating. Unele evenimente includ și o finală mică pentru locul 3.",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "Turnee WAM",
          content:
            "WAM (Modul de egalizare vienez) împarte jucătorii în grupe care joacă turul fiecare cu fiecare între ele. Fiecare grupă are propriul tabel de clasament. Unele evenimente WAM continuă cu o fază eliminatorie între câștigătorii grupelor.",
          badges: ["WAM"],
        },
        {
          title: "Înscriere doar pe bază de invitație",
          content:
            "Unele turnee sunt marcate ca fiind doar pe bază de invitație. Înscrierea funcționează atunci doar printr-un link de invitație pe care organizatorul ți-l trimite personal. Turneul este în continuare vizibil public, dar nu te poți înscrie fără token.",
          badges: ["Invite-Only"],
        },
        {
          title: "Instalează aplicația și acces offline",
          content:
            "OpenPairing este o aplicație PWA: o poți instala ca aplicație din browser (pictograma din bara de adrese pe desktop, „Adaugă pe ecranul principal” pe mobil). Paginile publice ale turneului — clasament, împerecheri, tabel încrucișat, lista jucătorilor — rămân citibile offline odată ce le-ai încărcat.",
          badges: ["PWA", "Offline"],
        },
        {
          title: "Magic link expirat",
          content:
            "Magic link-urile Portalului jucătorului au o valabilitate limitată. Dacă link-ul tău nu mai funcționează, solicită pur și simplu unul nou din portal — este trimis imediat prin e-mail.",
        },
        {
          title: "Optimizat pentru mobil și imprimare",
          content:
            "Paginile publice ale turneului sunt optimizate pentru smartphone-uri și includ o foaie de stil dedicată pentru imprimare, astfel încât clasamentul și împerecherile să iasă curat pe hârtie la fața locului.",
        },
        {
          title: "Distribuie în loc să imprimi",
          content:
            "Un dialog de confirmare „Economisește hârtie” apare înainte de fiecare imprimare, afișând adresa URL live, un buton de copiere și un cod QR: spectatorii îl scanează pe telefon și văd clasamentul, împerecherile și tabelul încrucișat în timp real — fără hârtie. Imprimarea este în continuare la un clic distanță dacă chiar ai nevoie de ea. Fiecare pagină imprimată poartă și un banner discret „Live: …” cu adresa URL.",
          badges: ["Save paper", "Confirm dialog"],
        },
        {
          title: "Pagina de start cu căutare și filtre",
          content:
            "Pagina publică de start prezintă un moment special live, patru plăci de statistici, căutare cu debounce și filtre (format, stare, sortare) cu stare sincronizată în URL. Bara laterală conține un flux de activitate, clasamente între turnee și un widget de abonare iCal/RSS.",
          badges: ["Search", "Filter", "iCal", "RSS"],
        },
        {
          title: "Salvează turnee",
          content:
            "Atinge ⭐ de pe orice card pentru a salva turnee anonim într-un cookie (op2_saved, maximum 50 de ID-uri). Un rând „Salvate” de pe pagina de start le aduce înapoi.",
        },
        {
          title: "Comutator de mod (Public ↔ Editare)",
          content:
            "Când ești autentificat, un comutator Ochi/Cheie este mereu vizibil — comută între vizualizarea publică și pagina de editare a turneului curent. Paginile publice ale turneului afișează, de asemenea, o pastilă „Editare” pentru proprietari și administratori.",
          badges: ["Eye", "Wrench"],
        },
        {
          title: "Notă de subsol legală și confidențialitate",
          content:
            "Notele legale se află la /impressum și /datenschutz (pagini de reglementare germane). Ambele sunt accesibile fără autentificare.",
        },
      ],
    },
  ],
  arbiterSection: [
    {
      id: "tournament-creation",
      title: "Crearea turneului",
      icon: "🏗️",
      items: [
        {
          title: "Formate de turneu",
          content:
            "OpenPairing acceptă șapte formate: sistem elvețian, turul fiecare cu fiecare (round-robin), sistem elvețian pentru echipe (Swiss Team), turul fiecare cu fiecare pentru echipe (RR Team), WAM (Modul de egalizare vienez), eliminatoriu (knockout) și eliminatoriu pe echipe (Knockout Team). Fiecare format are propriile reguli de împerechere și de punctare.",
          badges: ["Swiss", "Round Robin", "Swiss Team", "RR Team", "WAM", "Knockout", "Knockout Team"],
        },
        {
          title: "Cadențe de joc",
          content:
            "Alege între Standard, Rapid și Blitz. Cadența de joc influențează ce liste de rating și ce calcule Elo se aplică.",
          badges: ["Standard", "Rapid", "Blitz"],
        },
        {
          title: "Setări de bază",
          content:
            "Stabilește numărul de runde, locul de desfășurare, datele, organizatorul, arbitrul principal și directorul de turneu. Poți specifica, de asemenea, dacă turneul este cotat FIDE și/sau cotat național.",
        },
        {
          title: "Slug public",
          content:
            "Atribuie un slug ușor de utilizat (de ex. „campionat-club-2026”) pentru adresa URL publică a turneului.",
        },
      ],
    },
    {
      id: "events",
      title: "Evenimente",
      icon: "📅",
      items: [
        {
          title: "Ce este un eveniment?",
          content:
            "Un eveniment grupează mai multe turnee sub o singură umbrelă (de ex. Open + U18 + Seniori în același weekend, sau Standard + Blitz la același festival). Relația este opțională — turneele independente, fără eveniment, se comportă exact ca înainte.",
          badges: ["0..1:N", "Opt-in"],
        },
        {
          title: "Centru public al evenimentului",
          content:
            "Fiecare eveniment are propria pagină publică la /public/events/[slug] cu o prezentare generală, datele cheie și o listă a tuturor sub-turneelor. Jucătorii și spectatorii ajung într-un singur loc și sar de acolo în sub-turneul potrivit.",
        },
        {
          title: "Bară de navigare (breadcrumb) și pastile pentru turneele surori",
          content:
            "Când un turneu aparține unui eveniment, deasupra navigării pe file apare o bară de tip breadcrumb cu numele evenimentului și o bară de pastile cu turneele surori — comutare rapidă între sub-turnee fără a redeschide centrul.",
          badges: ["Breadcrumb", "Pill switcher"],
        },
        {
          title: "Protecție între proprietari",
          content:
            "Crearea sau atașarea unui turneu la un eveniment verifică dacă deții și evenimentul. Un singur helper testat (assertEventAttachable) acoperă fiecare cale — POST/PUT pe /api/tournaments și PUT-ul dedicat /api/tournaments/[id]/event — astfel încât un arbitru nu poate revendica evenimentul altui arbitru atașându-se la el.",
          badges: ["Owner check"],
        },
      ],
    },
    {
      id: "player-management",
      title: "Gestionarea jucătorilor",
      icon: "👥",
      items: [
        {
          title: "Adăugarea jucătorilor",
          content:
            "Adaugă jucători individual, cu nume, rating, club, ID FIDE și alte câmpuri. Sau folosește importul în masă pentru a adăuga mulți jucători dintr-o dată.",
        },
        {
          title: "Căutare jucător",
          content:
            "Caută în baza de date DSB și în listele de rating importate (FIDE sau naționale) pentru a adăuga jucători cu ratinguri DWZ/Elo corecte. În mod implicit, căutarea potrivește începutul numelui. Adaugă prefixul * pentru a căuta oriunde în nume.",
          badges: ["DSB", "FIDE"],
        },
        {
          title: "Sortare și numerotare",
          content:
            "Jucătorii pot fi re-sortați și renumerotați după diverse criterii (de ex. după rating, nume sau ordonare). Modul de sortare afișat este configurabil: rating național, rating internațional, ambele sau maximul.",
          badges: ["Resort", "Renumber"],
        },
        {
          title: "Import în masă",
          content:
            "Importă liste de jucători din fișiere CSV sau text. Maparea coloanelor este flexibilă.",
          badges: ["Bulk Import"],
        },
      ],
    },
    {
      id: "rating-lists",
      title: "Liste de rating",
      icon: "📊",
      items: [
        {
          title: "Liste FIDE",
          content:
            "Importă listele oficiale de rating FIDE pentru Standard, Rapid și Blitz. Listele sunt stocate în sistem și folosite pentru căutarea jucătorilor și atribuirea ratingului.",
          badges: ["FIDE Standard", "FIDE Rapid", "FIDE Blitz"],
        },
        {
          title: "Liste naționale",
          content:
            "Importă liste naționale de rating (de ex. DWZ). Acestea sunt folosite, de asemenea, pentru căutarea jucătorilor și atribuirea ratingului.",
          badges: ["National"],
        },
      ],
    },
    {
      id: "mid-tournament-ratings",
      title: "Întreținerea ratingului în timpul turneului",
      icon: "🪜",
      items: [
        {
          title: "Rating de start înghețat (DWZ-ul turneului)",
          content:
            "Când este generată runda 1, sistemul fotografiază DWZ-ul și Elo-ul curent al fiecărui jucător în ratingNationalAtStart / ratingInternationalAtStart. Împerecherile, departajările conforme FIDE și evaluarea DSB a turneului citesc ulterior doar acest instantaneu — prin urmare, o reîmprospătare ulterioară a listei de rating nu poate schimba retroactiv împerecherile sau clasamentele finalizate.",
          badges: ["atStart", "Frozen"],
        },
        {
          title: "Reîmprospătează lista de rating în timpul turneului",
          content:
            "Campionatele de club pe jumătate de an se loveau înainte de un blocaj 409 odată ce runda 1 începuse. Acel blocaj a dispărut — poți reîmprospăta lista DWZ / Elo în timpul turneului. Doar ratingurile live se schimbă; atStart rămâne neatins, iar fiecare actualizare este înregistrată ca TournamentAuditEvent (RATING_UPDATED_VIA_LIST).",
          badges: ["DWZ Sync", "Audit"],
        },
        {
          title: "Editare manuală a jucătorului",
          content:
            "Editările directe prin dialogul Editare jucător funcționează, de asemenea, în timpul turneului: ratingurile naționale și internaționale sunt editabile, atStart este păstrat. Un banner informativ din dialog semnalează acest lucru explicit. Fiecare modificare manuală este înregistrată ca RATING_UPDATED_MANUALLY.",
          badges: ["Audit"],
        },
        {
          title: "Coloane duble și avertisment de sortare (chip)",
          content:
            "Tabelul jucătorilor afișează două coloane — Start și Curent — cu un indicator de diferență (delta). Sortarea după ratingul curent afișează un chip de culoare chihlimbar care avertizează că această ordine de sortare nu este conformă FIDE. În clasament, ratingul curent apare în linie, lângă valoarea înghețată, de îndată ce acestea diferă.",
          badges: ["Dual display", "Warning chip"],
        },
        {
          title: "Regenerarea clasamentului de start — Zonă periculoasă",
          content:
            "Înainte de runda 1, /players/resort funcționează fără fricțiuni. În timpul turneului, acțiunea necesită acum o confirmare prin slug (scrie publicSlug) — un obstacol intenționat, deoarece reordonarea poate perturba indirect distribuția meselor și a culorilor din rundele deja jucate. Pentru formatele legate de program (turul fiecare cu fiecare, RR Team, WAM, Knockout, Knockout Team), sistemul respinge acțiunea direct cu 409 — un helper de siguranță integrat (lib/resort-policy) setează implicit noile tipuri de turneu la BLOCKED, astfel încât un caz uitat nu poate corupe pe tăcute un tablou.",
          badges: ["Slug confirm", "Fail-safe", "Audit"],
        },
      ],
    },
    {
      id: "pairing-engines",
      title: "Motoare de împerechere",
      icon: "🔀",
      items: [
        {
          title: "bbpPairings",
          content:
            "Motorul de împerechere implicit. Implementează sistemul olandez FIDE oficial (FIDE Handbook C.04). Rulează ca un binar extern și este controlat prin fișiere TRF. Recomandat pentru toate turneele cotate FIDE.",
          badges: ["FIDE Dutch", "Default"],
        },
        {
          title: "JaVaFo",
          content:
            "Motor de împerechere alternativ. Poate fi folosit ca rezervă dacă bbpPairings nu este disponibil.",
          badges: ["Alternative"],
        },
      ],
    },
    {
      id: "tiebreak-systems",
      title: "Sisteme de departajare",
      icon: "⚖️",
      items: [
        {
          title: "Configurare",
          content:
            "Sub „Departajări” în configurarea turneului, poți defini criteriile de departajare în ordinea preferată. Ordinea determină prioritatea când jucătorii sunt la egalitate de puncte.",
        },
        {
          title: "Departajări individuale (peste 25)",
          content:
            "Puncte, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Scor progresiv, FIDE Fine, Întâlnire directă, Puncte de meci, Suma ratingurilor adversarilor, Media ratingurilor adversarilor, Performanță, Puncte de baraj, Puncte de partidă + Calificare, Cele mai multe partide cu Negru, Numărul mai mare de victorii, Sistemul Koya, Introducere manuală, Sistemul Arranz, Partide descrescător, Performanță de rating recursivă, Performanță recursivă medie, Performanță de rating fără 2, Sumă Buchholz variabilă, Rezultate în aceeași grupă de puncte.",
        },
        {
          title: "Departajări pe echipe",
          content:
            "Pentru turneele pe echipe: Puncte de meci pe echipă, Puncte de partidă pe echipă, Buchholz pe echipă, Sonneborn-Berger pe echipă, Întâlnire directă pe echipă.",
          badges: ["Team"],
        },
      ],
    },
    {
      id: "round-management",
      title: "Gestionarea rundelor",
      icon: "🔄",
      items: [
        {
          title: "Crearea rundelor și generarea împerecherilor",
          content:
            "Creează runde noi și lasă motorul de împerechere să genereze automat împerecherile. Motorul ia în calcul punctele, alocarea culorilor și cerințele regulamentare.",
        },
        {
          title: "Introducerea rezultatelor",
          content:
            "Introdu rezultatele direct pe pagina de împerecheri: Alb câștigă, Negru câștigă, Remiză, Neprezentare (Alb sau Negru), Bye (1, ½ sau 0 puncte), Dublă neprezentare sau Nejucat.",
        },
        {
          title: "Finalizarea și redeschiderea rundelor",
          content:
            "Finalizează o rundă pentru a debloca împerecherea rundei următoare. Dacă este necesar, poți redeschide o rundă finalizată pentru a corecta rezultatele.",
        },
        {
          title: "Regenerarea împerecherilor",
          content:
            "Dacă o împerechere este incorectă, poate fi regenerată complet. Atenție: orice rezultate introduse se vor pierde.",
        },
        {
          title: "Împerecherea automată a jucătorilor rămași",
          content:
            "Sistem elvețian: împerechează mai întâi câteva mese manual în editor (de ex. într-o rundă creată cu 'Împerechere manuală'), apoi apasă 'Împerechează restul automat'. Fiecare masă completă rămâne neschimbată; motorul împerechează toți ceilalți jucători după regulile obișnuite (perechi interzise, protecția clubului, accelerare). Pauzele solicitate sunt respectate, iar un jucător impar primește pauza. Modificările nesalvate sunt salvate mai întâi.",
        },
        {
          title: "Excluderi pe rundă",
          content:
            "Jucătorii individuali pot fi excluși din anumite runde (de ex. din cauza absenței). Vor primi un bye sau pur și simplu nu vor fi împerecheați.",
          badges: ["Exclusions"],
        },
        {
          title: "Programarea rundelor",
          content:
            "Programează data și ora pentru fiecare rundă. Programul este afișat pe pagina publică a turneului și în prezentarea generală a turneului.",
          badges: ["Schedule"],
        },
      ],
    },
    {
      id: "result-entry-modes",
      title: "Moduri de introducere a rezultatelor",
      icon: "📝",
      items: [
        {
          title: "Aprobare de către arbitru",
          content:
            "Jucătorii transmit rezultatele, arbitrul le verifică și le confirmă. Cel mai sigur mod pentru turneele oficiale.",
          badges: ["Recommended"],
        },
        {
          title: "Confirmare de ambii",
          content:
            "Ambii jucători trebuie să confirme rezultatul. Dacă transmiterile sunt în conflict, se creează o contestație pe care arbitrul o rezolvă.",
        },
        {
          title: "Transmitere directă",
          content:
            "Rezultatul transmis este acceptat imediat. Potrivit pentru turnee informale sau evenimente interne de club.",
        },
        {
          title: "Gestionarea transmiterilor",
          content:
            "Sub „Transmiteri de rezultate”, poți vedea toate rezultatele transmise, confirmările și contestațiile. Contestațiile pot fi rezolvate direct de arbitru.",
        },
      ],
    },
    {
      id: "team-tournaments",
      title: "Turnee pe echipe",
      icon: "🏅",
      items: [
        {
          title: "Gestionarea echipelor",
          content:
            "Creează echipe și atribuie jucători. Ordinea meselor determină ce jucător joacă la ce masă.",
          badges: ["Swiss Team", "RR Team"],
        },
        {
          title: "Împerecheri pe mese",
          content:
            "În meciurile pe echipe, mesele din cadrul fiecărei împerecheri de echipă sunt atribuite automat. Rezultatele sunt înregistrate atât pe masă, cât și ca rezultat de echipă (puncte de partidă și puncte de meci).",
        },
        {
          title: "Punctarea pe echipe",
          content:
            "Clasamentul pe echipe poate fi ordonat după puncte de meci (2/1/0 sau 3/1/0) și puncte de partidă. Sunt disponibile departajări dedicate pe echipe (Buchholz, Sonneborn-Berger, Întâlnire directă).",
        },
      ],
    },
    {
      id: "categories-prizes",
      title: "Categorii și premii",
      icon: "🎖️",
      items: [
        {
          title: "Categorii de vârstă (tineret)",
          content:
            "Creează categorii de vârstă pentru clasamente de tineret (de ex. U8, U10, U12). Jucătorii sunt atribuiți automat în funcție de anul nașterii.",
          badges: ["AGE"],
        },
        {
          title: "Categorii de vârstă (seniori)",
          content:
            "Pentru clasamente de seniori (de ex. O50, O65), poți configura categorii cu vârstă minimă.",
          badges: ["AGE_MIN"],
        },
        {
          title: "Categorii de rating",
          content:
            "Grupează jucătorii pe intervale de rating (de ex. U1400, U1800) pentru clasamente separate pe categorii.",
          badges: ["RATING"],
        },
        {
          title: "Categorii pe clase școlare",
          content:
            "La turneele școlare, grupează jucătorii după clasa școlară (de ex. clasele 1–4 sau 5–7): o categorie pe clase acoperă un interval de la cea mai mică la cea mai mare clasă (până la 13). Jucătorii sunt repartizați după clasa introdusă pentru ei (de ex. 5, 5a, Kl. 5 sau un interval precum 3/4); un jucător fără o clasă recunoscută nu face parte din nicio categorie pe clase.",
          badges: ["GRADE"],
        },
        {
          title: "Configurarea premiilor",
          content:
            "Definește premii pe locuri ale clasamentului general — suma și modul în care locurile la egalitate o împart; lista de premii le acordă (un turneu eliminatoriu după tabloul său, un turneu cu mai multe etape după clasamentul final). Premii pe categorii: la „Premii pe categorii” fiecare categorie (fila Categorii) primește premiul 1, 2, …; acesta revine celor mai buni din categorie în același clasament și nu se împarte (decid departajările). „Premiile nu se cumulează” (implicit): un jucător primește un singur premiu, pe cel mai mare, la sume egale premiul pe loc; celălalt premiu trece la următorul jucător. „La unități întregi” rotunjește în jos premiile împărțite și dă unitățile rămase câte una jucătorilor mai bine clasați. Turneele pe echipe nu acordă premii pe categorii.",
        },
      ],
    },
    {
      id: "registration-management",
      title: "Gestionarea înscrierilor",
      icon: "📋",
      items: [
        {
          title: "Gestionarea înscrierilor online",
          content:
            "Sub „Înscrieri”, poți vedea toate înscrierile online primite. Le poți aproba sau respinge individual sau în masă.",
          badges: ["Approve", "Reject", "Bulk"],
        },
        {
          title: "Activarea/dezactivarea înscrierii",
          content:
            "În configurarea turneului, poți activa și dezactiva înscrierea online. Odată activată, linkul de înscriere apare pe pagina publică a turneului.",
        },
      ],
    },
    {
      id: "publishing",
      title: "Publicare",
      icon: "🌐",
      items: [
        {
          title: "Publicarea unui turneu",
          content:
            "Folosește comutatorul Publică pentru a face turneul vizibil public. Atâta timp cât un turneu este nepublicat, este vizibil doar utilizatorilor autentificați care au acces.",
        },
        {
          title: "Slug public",
          content:
            "Atribuie un slug ușor de citit pentru o adresă URL curată (de ex. /public/tournaments/campionat-club-2026). Fără slug, se folosește ID-ul intern.",
        },
        {
          title: "Ce devine public?",
          content:
            "Clasament, împerecheri, tabel încrucișat, lista jucătorilor și programul rundelor. Opțional, și înscrierea online și portalul jucătorului.",
        },
        {
          title: "Notificări push pentru jucători",
          content:
            "Jucătorii, părinții și antrenorii pot folosi „Anunță-mă” pe pagina publică a turneului pentru a fi anunțați când o rundă este împerecheată. Nu trebuie să faci nimic: nu există un pas de publicare, notificările pleacă la câteva secunde după salvarea rundei. Previzualizarea împerecherilor nu trimite nimic; turneele nepublicate și copiile de test nu trimit niciodată nimic. Când modifici împerecheri, doar jucătorii afectați primesc o notificare de „modificare”; când ștergi o rundă, jucătorii ei sunt anunțați că împerecherile au fost retrase. Nu vezi cine urmărește — abonările sunt anonime. După restaurarea unei copii de rezervă, toți trebuie să se aboneze din nou. Butonul apare doar dacă operatorul site-ului a configurat push.",
        },
      ],
    },
    {
      id: "reports-exports",
      title: "Rapoarte și exporturi",
      icon: "🖨️",
      items: [
        {
          title: "Tabel încrucișat",
          content:
            "Generează tabele încrucișate pregătite pentru imprimare, cu toate rezultatele. Ideale pentru afișare la fața locului și pentru site-urile cluburilor.",
        },
        {
          title: "Statistici",
          content:
            "Statistici de turneu cu o prezentare generală a distribuției rezultatelor, evoluției ratingului și a altor indicatori.",
        },
        {
          title: "Aspecte personalizate de raport",
          content:
            "Creează și salvează aspecte de coloane personalizate pentru rapoarte. Alege ce coloane (nume, club, rating, puncte, departajări etc.) apar și în ce ordine.",
          badges: ["Custom Layouts"],
        },
        {
          title: "Export Excel",
          content:
            "Exportă liste de jucători, clasamente și rezultate ca fișier Excel.",
        },
      ],
    },
    {
      id: "kiosk-setup",
      title: "Configurare chioșc (afișaj de sală)",
      icon: "📺",
      items: [
        {
          title: "Pagina de configurare",
          content:
            "La /public/kiosk/<slug>/setup există un formular public care construiește adresa URL a chioșcului: casete de bifare pentru vizualizări (împerecheri, clasament, ultimele rezultate, tabel încrucișat, arbore KO, clasament pe echipe), rotire pornit/oprit, interval (5–600 s), titlu personalizat și adrese URL externe de încorporat. „Lansează chioșcul” deschide adresa URL într-o filă nouă pe care o poți rula pe ecran complet.",
          badges: ["Setup", "Stateless"],
        },
        {
          title: "Parametri URL",
          content:
            "Configurarea se află în întregime în parametrii de interogare — nu este nevoie de un rând în baza de date. Exemplu: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Poți salva câte o adresă URL per televizor (de ex. Sala A: împerecheri + clasament; Sala B: arbore KO + iframe sponsor).",
          badges: ["Query params"],
        },
        {
          title: "Introducerea rezultatelor de către jucător (submit=1)",
          content:
            "Pentru turneele individuale, `submit=1` activează un dialog de tip atinge-pentru-căutare. Jucătorii își ating numele, văd împerecherea și raportează rezultatul. Transmiterea ajunge în /tournaments/<id>/results cu o insignă „Kiosk”, în așteptarea aprobării tale. Turneele pe echipe rămân doar pentru citire pe chioșc.",
          badges: ["Tap-to-submit", "Pending"],
        },
        {
          title: "Încorporarea paginilor externe",
          content:
            "Poți roti pagini web arbitrare între vizualizările turneului (pagini de sponsori, programe, federații). Acestea sunt încorporate ca iframe-uri — unele site-uri blochează acest lucru prin X-Frame-Options/CSP, ceea ce devine vizibil în timpul rulării.",
        },
        {
          title: "Reîmprospătare",
          content:
            "Chioșcul interoghează datele la fiecare `interval` secunde în fundal. Noile împerecheri și rezultate apar automat, fără o reîmprospătare manuală.",
        },
      ],
    },
    {
      id: "dwz-trf-export",
      title: "Export DWZ, TRF și SWT",
      icon: "📤",
      items: [
        {
          title: "Export DWZ (XML Wertungsportal)",
          content:
            "Exportă turneul ca fișier de turneu DWZ (schema DSB_DWZ_TournamentReport 2.5) pentru raportarea către Wertungsportal-ul Federației Germane de Șah (DSB). Fișierul conține toate datele jucătorilor și partidele în formatul oficial și este disponibil pentru toate tipurile de turnee.",
          badges: ["DSB", "Wertungsportal"],
        },
        {
          title: "Export TRF",
          content:
            "Exportă în format TRF (Tournament Report File) pentru calculul ratingului FIDE. Formatul standard pentru turneele internaționale.",
          badges: ["FIDE", "TRF"],
        },
        {
          title: "Export SWT (SwissChess, experimental)",
          content:
            "Exportă turneul ca fișier SwissChess .SWT pentru a-l continua în SwissChess sau pentru a-l trimite de acolo: turnee individuale și pe echipe în sistem elvețian și tur întreg; un WAM se descarcă ca ZIP cu câte un fișier .SWT pentru fiecare grupă, iar un pipeline de etape oferă câte un fișier pentru fiecare etapă în sistem elvețian sau tur întreg. Turneele cu eliminare directă nu sunt exportate. Exportul este experimental: până acum a fost verificat doar prin reimportare, nu încă în SwissChess însuși. Înainte de descărcare, un dialog arată ce a fost scurtat sau omis — deschide fișierul în SwissChess și verifică listele, tabelul încrucișat și rezultatele înainte de a te baza pe el.",
          badges: ["SwissChess", "SWT"],
        },
      ],
    },
    {
      id: "backup-utilities",
      title: "Backup și utilitare",
      icon: "🛠️",
      items: [
        {
          title: "Backup de turneu",
          content:
            "Creează un backup complet al turneului tău ca fișier. Conține toți jucătorii, rundele, împerecherile și rezultatele.",
        },
        {
          title: "Duplicarea turneului",
          content:
            "Creează o copie a unui turneu existent, cu toate setările și jucătorii, dar fără runde. Ideal pentru turnee recurente. O copie de test poate prelua și rundele și rezultatele, pentru a încerca ceva fără a atinge originalul.",
        },
        {
          title: "Conversia formatului de turneu",
          content:
            "Convertește un turneu într-un alt format din aceeași familie — individual sau pe echipe (de ex. sistem elvețian → fiecare-cu-fiecare). Înainte de runda 1 se convertește întregul turneu. După runde jucate, acestea se păstrează, iar runda următoare se împerechează după noul sistem; un sistem eliminatoriu se adaugă ca etapă nouă după o selecție. Conversiile imposibile (de ex. dintr-un turneu eliminatoriu sau în WAM) sunt refuzate cu o explicație și o alternativă.",
        },
        {
          title: "Divizarea turneului",
          content:
            "Divizează un turneu în mai multe turnee — de ex. pe categorii sau grupe. Util pentru turnee cu clase de rating separate.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "wam-tournaments",
      title: "Turnee WAM",
      icon: "🎯",
      items: [
        {
          title: "Atribuirea grupelor",
          content:
            "În modul WAM, mai întâi împarți participanții în grupe. Dialogul „Atribuie grupe” oferă distribuție în serpentină, secvențială și aleatorie. Mărimile grupelor sunt echilibrate automat.",
          badges: ["Serpentine", "Sequential", "Random"],
        },
        {
          title: "Desfășurare",
          content:
            "Un WAM se desfășoară în faze: împărțirea în grupe → turnee în grupe, în care fiecare jucător joacă cu toți ceilalți (tot programul deodată) → opțional o fază eliminatorie → clasamentul final. Faza eliminatorie este o etapă separată, cu propriile împerecheri, rezultate și fila de clasament.",
        },
        {
          title: "Clasamentul grupelor",
          content:
            "Fiecare grupă are propriul tabel de clasament cu puncte și departajări. Pagina publică a turneului afișează toate tabelele de grupe unul lângă altul, iar clasamentul final le îmbină conform regulilor configurate.",
        },
        {
          title: "Fază eliminatorie în WAM",
          content:
            "După ce rundele din grupe s-au jucat, transformați WAM-ul în turneu eliminatoriu din prezentarea generală; rundele din grupe încă nejucate se șterg după confirmarea dumneavoastră. Din fiecare grupă se califică același număr de jucători (cel mult câți jucători activi are cea mai mică grupă), mai întâi câștigătorii grupelor, repartizați în cruce între grupe: cu două grupe, A1 joacă cu B2 și B1 cu A2. Cu un număr par de grupe, doi jucători din aceeași grupă nu se întâlnesc niciodată în prima rundă eliminatorie; cu un număr impar se poate întâmpla. Tabloul se împerechează ca orice turneu eliminatoriu (eliminare simplă sau dublă); jucătorii necalificați sunt ordonați în clasamentul final după locul din grupă.",
        },
      ],
    },
    {
      id: "knockout-tournaments",
      title: "Turnee eliminatorii (knockout)",
      icon: "🥇",
      items: [
        {
          title: "Capi de serie și generarea tabloului",
          content:
            "Pentru un turneu eliminatoriu, alegi metoda de ordonare (după rating, aleatoriu sau manual). Tabloul este generat de acolo — pentru câmpuri care nu sunt putere a lui doi, bye-urile sunt plasate în runda 1. Este acceptat și Knockout Team (KNOCKOUT_TEAM).",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "Avansare",
          content:
            "După fiecare rundă, câștigătorii avansează automat în runda următoare a tabloului. Pentru Knockout Team, rezultatul echipei (suma meselor sau punctele de meci, în funcție de configurare) determină avansarea.",
        },
        {
          title: "Meci pentru locul trei",
          content:
            "Poate fi activat un baraj pentru locul trei între perdanții semifinalelor. Este împerecheat în paralel cu finala și luat în calcul în clasamentul final.",
          badges: ["Optional"],
        },
      ],
    },
    {
      id: "collaborator-permissions",
      title: "Colaboratori și permisiuni",
      icon: "🤝",
      items: [
        {
          title: "Invitarea colaboratorilor",
          content:
            "Poți invita alți arbitri ca colaboratori la turneul tău. Ecranul de configurare afișează o listă de colaboratori cu insigne de rol. Căutarea acceptă paginare, astfel încât toți arbitrii să poată fi găsiți chiar și în federațiile mai mari.",
          badges: ["Collaborators"],
        },
        {
          title: "Permisiunea FULL",
          content:
            "Cu permisiunea FULL, un colaborator poate face tot ce poți face și tu: schimbarea setărilor turneului, configurarea departajărilor, invitarea altor colaboratori.",
          badges: ["FULL"],
        },
        {
          title: "Permisiunea OPERATIONS",
          content:
            "OPERATIONS permite unui colaborator să conducă turneul live — generarea rundelor, introducerea rezultatelor, adăugarea de jucători, gestionarea înscrierilor, rularea check-in-ului — fără a schimba setările fundamentale ale turneului. Ideal pentru arbitri asistenți în ziua jocului.",
          badges: ["OPERATIONS"],
        },
      ],
    },
    {
      id: "swt-import-update",
      title: "Import și actualizare dintr-un fișier SwissChess",
      icon: "🔄",
      items: [
        {
          title: "Ce fișier?",
          content:
            "Fișierul turneului (.SWT) așa cum îl salvează SwissChess în folderul turneului — nu fișierul .SWK, .TMP sau .BAK. O copie de siguranță a rundei (.R01, .R02, …) funcționează dacă este redenumită în .SWT. Turnee elvețiene și tur întreg individuale, elvețiene și tur întreg pe echipe; fără fișiere cu eliminare directă; cel mult 2 MiB. Fișierele SwissChess 8 sunt cunoscute; un fișier cu altă structură este refuzat cu o explicație (ce s-a găsit, unde — rundă, tablă, jucător —, ce fișier este așteptat și ce de făcut), niciodată interpretat greșit.",
          badges: ["SwissChess", "SWT"],
        },
        {
          title: "Actualizarea unui turneu din fișierul său",
          content:
            "Dacă conduceți turneul în SwissChess, încărcați fișierul său .SWT după fiecare împerechere sau introducere de rezultate cu „Actualizare din SWT” (prezentarea turneului sau deasupra împerecherilor): turneul devine oglinda fișierului. Înainte de a se scrie ceva, dialogul arată fiecare modificare — jucători recunoscuți, adăugați, eliminați, retrași, runde și rezultate modificate. Jucătorii sunt asociați unul câte unul: ID FIDE, ID persoană DSB (PKZ), ZPS și număr de membru, nume cu dată de naștere, nume unic — niciodată ghicit. Jucătorii recunoscuți își păstrează legătura de profil, înregistrarea la sosire și înscrierea; setările turneului (nume, departajări, vizibilitate, eveniment) rămân. O copie de siguranță „Înainte de actualizarea SWT” este salvată mai întâi și readuce totul.",
          badges: ["SwissChess", "Mirror"],
        },
        {
          title: "Când actualizarea este refuzată sau cere confirmare",
          content:
            "Refuzat (nu se schimbă nimic, mesajul indică rândurile): doi jucători cu același nume și fără ID FIDE, PKZ sau dată de naștere, un ID de două ori, două echipe cu același nume, un fișier de alt fel (individual în loc de pe echipe, alt număr de table), un turneu cu eliminare directă, WAM sau cu mai multe etape. Cu confirmare (o singură dată): prima actualizare a unui turneu nepornit din fișier, un turneu încheiat, un fișier în care sunt recunoscuți puțini jucători, un fișier mai vechi decât ce este introdus aici și eliminarea jucătorilor cu un cont, o înscriere sau o înregistrare la sosire. Sfat: dați jucătorilor un ID FIDE, un PKZ sau o dată de naștere în SwissChess — atunci fiecare încărcare îi recunoaște cu siguranță.",
          badges: ["Explained"],
        },
      ],
    },
    {
      id: "trf-import-tournament",
      title: "Crearea turneului dintr-un TRF",
      icon: "📥",
      items: [
        {
          title: "Import FIDE TRF",
          content:
            "Dialogul de import TRF îți permite să creezi un turneu complet dintr-un TRF FIDE (Tournament Report File) — inclusiv jucători, runde, împerecheri și rezultate. Util pentru continuarea unui turneu început în alt instrument sau pentru importul unui turneu de arhivă în vederea analizei. Fișierele SwissChess .SWT pot fi importate și direct cu „Importa SWT” pe pagina turneelor: turnee individuale și pe echipe în sistem elvețian și tur întreg (un fișier de grupă WAM se importă ca turneu tur întreg), fără fișiere cu eliminare directă; setările de departajare nu sunt preluate din fișier, iar punctajul pe echipe este citit din fișier acolo unde acesta îl conține, altfel se presupun puncte de meci 2-1-0.",
          badges: ["FIDE", "TRF", "Import"],
        },
        {
          title: "Stare dedusă din runde",
          content:
            "Turneele importate primesc acum starea corectă, în loc de mereu „SETUP”: toate rundele jucate → COMPLETED, unele → IN_PROGRESS, niciuna → SETUP. Dacă un turneu finalizat nu are dată de încheiere, aceasta este completată retroactiv din data de început — altfel evenimentele finalizate importate din TRF ar dispărea în tăcere de pe pagina publică de start.",
          badges: ["Auto-status"],
        },
        {
          title: "Format german de dată (ZZ.LL.AAAA)",
          content:
            "Importatorul recunoaște acum și formatul german cu puncte „ZZ.LL.AAAA” folosit de Swiss-Chess în fișierele sale TRF — nu doar datele ISO.",
          badges: ["Swiss-Chess"],
        },
      ],
    },
    {
      id: "arbiter-profile",
      title: "Profil public al arbitrului",
      icon: "🪪",
      items: [
        {
          title: "Pagina de profil /public/arbiters/…",
          content:
            "Opțional, configurează un profil public de arbitru: listă filtrabilă și paginată a turneelor pe care le-ai condus, statistici, branding și legături sociale. Vizibilitatea este implicit privată — optezi pentru aceasta în mod deliberat din /account/profile.",
          badges: ["Opt-in"],
        },
        {
          title: "Revendicarea aliasurilor TRF",
          content:
            "Importurile TRF colectează numele arbitrilor principali ca intrări ArbiterAlias — fiecare variantă de scriere. Revendică aliasurile pe profilul tău și toate turneele corespunzătoare sunt agregate sub identitatea ta.",
          badges: ["Hybrid identity"],
        },
        {
          title: "Pagini-ciot pentru numele nerevendicate",
          content:
            "Aliasurile nerevendicate primesc totuși o pagină publică-ciot simplă, cu un îndemn la acțiune „Revendică profilul”, astfel încât sistemul să rămână navigabil chiar și înainte ca profilurile să fie configurate activ.",
        },
        {
          title: "Setări de profil (/account/profile)",
          content:
            "/account/profile este locul unde gestionezi vizibilitatea, slug-ul, identitatea, brandingul (logo, culoare de accent), legăturile sociale și lista aliasurilor tale ArbiterAlias. Slug-urile sunt unice — conflictele apar ca 409 „slugTaken”.",
        },
        {
          title: "API-uri publice și fluxuri",
          content:
            "Fiecare arbitru expune API-uri publice (turnee, statistici) plus fluxuri iCal și RSS, gata de încorporat pe site-urile cluburilor sau de abonat în calendare.",
          badges: ["iCal", "RSS"],
        },
      ],
    },
    {
      id: "danger-zone",
      title: "Zonă periculoasă (Resetare și Ștergere)",
      icon: "💣",
      items: [
        {
          title: "Cine ce poate face",
          content:
            "Resetare și Ștergere se află în partea de jos a paginii /edit și sunt vizibile doar pentru PROPRIETAR — colaboratorii cu FULL nu le pot declanșa. Ambele acțiuni necesită scrierea exactă a slug-ului; serverul reverifică slug-ul înainte de a opera modificarea.",
          badges: ["OWNER-only", "Slug-confirm"],
        },
        {
          title: "Resetare: ștergerea partidelor jucate",
          content:
            "Resetarea scrie mai întâi un backup automat, apoi elimină tranzacțional toate rundele (propagând împerecherile, împerecherile pe mese, excluderile, transmiterile de rezultate), perechile interzise, înscrierile, check-in-urile și tokenurile de magic link. Jucătorii, echipele, membrii și fiecare tabel de configurare sunt păstrate. Starea revine la SETUP.",
          badges: ["Reset", "Backup"],
        },
        {
          title: "Ștergere: Șterge totul",
          content:
            "Ștergerea elimină complet turneul. Înainte de a putea confirma, trebuie să descarci un backup JSON — TournamentBackup atârnă de turneu și altfel s-ar propaga odată cu el. Dialogul afișează un rezumat concret al impactului („7 runde, 224 de partide, 64 de jucători vor fi șterse”).",
          badges: ["Delete"],
        },
        {
          title: "Avertisment de backup automat dezactivat",
          content:
            "Dacă backupul automat este dezactivat, dialogul de Resetare semnalează acest lucru explicit — poți continua totuși, dar alegerea este una conștientă.",
        },
      ],
    },
    {
      id: "stage-pipeline",
      title: "Turnee în mai multe etape: construirea succesiunii de etape",
      icon: "🔗",
      items: [
        {
          title: "Ce este o etapă?",
          content:
            "Un turneu poate consta din mai multe etape consecutive - de exemplu, o calificare elvețiană urmată de o finală eliminatorie. Rămâne un turneu cu o singură adresă publică; rundele, perechile și clasamentele țin de etapa lor. Turneele clasice nu sunt afectate: pe plan intern au exact o etapă. Sunt posibile până la opt etape.",
          badges: ["1 tournament", "max. 8 stages"],
        },
        {
          title: "Crearea succesiunii de etape în asistent",
          content:
            "Pasul „Tip” al asistentului oferă un card „Multi-stage”. Apare apoi constructorul de etape: un card pe etapă cu nume, sistem, număr de runde și un bloc de configurare pliabil, reordonat prin glisare și plasare. Fiecare carte, cu excepția ultimei, poartă o bandă de tranziție; ultimul este marcat ca clasament final.",
          badges: ["Wizard", "Drag and drop"],
        },
        {
          title: "Șabloane",
          content:
            "Trei șabloane completează constructorul cu un singur clic: „Calificare + finală” (sistem elvețian drept calificare, apoi eliminare directă), „Grupe + eliminare directă” (grupe de turneu, liderii grupelor avansează într-o eliminare directă) și „Turneu de plasare” (sistem elvețian, apoi un tablou în care se joacă fiecare loc). Totul rămâne editabil după aceea.",
          badges: ["3 templates"],
        },
        {
          title: "Asistent de sugestii",
          content:
            "Introduceți numărul așteptat de jucători sau echipe - opțional rundele disponibile ca buget - iar asistentul propune împărțiri potrivite, de ex. „x runde elvețiene, apoi o eliminare directă cu primii n”. „Aplica” transformă sugestia în etape; „Renunțare” îl elimină.",
        },
        {
          title: "Sisteme pe etapă",
          content:
            "Disponibil pentru fiecare etapă: sistem elvețian, fiecare cu fiecare (opțional împărțit în 2–26 grupe, opțional tur-retur), eliminatoriu, tablou de clasament, plus variantele pe echipe: elvețian pe echipe, fiecare cu fiecare pe echipe și eliminatoriu pe echipe. Reguli: etapele pe echipe și cele individuale nu pot urma direct una după alta, un tablou de clasament nu poate fi prima etapă și deocamdată este doar individual. WAM nu este oferit aici: un turneu WAM primește etapa eliminatorie când îl transformați în eliminatoriu după rundele din grupe (vezi Turnee WAM).",
          badges: ["Individual", "Team"],
        },
        {
          title: "Regula de tranziție pe etapă",
          content:
            "Fiecare etapă, cu excepția ultimei, are nevoie de o regulă de trecere: câți se califică ('primii K', cel puțin 2, sau 'primii K pe grupă', cel puțin 1 pe grupă) și cum sunt repartizați în etapa următoare — 'păstrează locul', 'încrucișează grupele (șarpe)', 'hartă fixă de capi de serie' sau 'manual la închidere'. O etapă împărțită în grupe trebuie să folosească 'primii K pe grupă'. O etapă eliminatorie acceptă orice număr de calificați: primii capi de serie primesc runde libere până la următoarea putere a lui doi. Doar un tablou de clasament setat pe 'respinge și raportează' cere o putere a lui doi — cu excepția regulii de egalitate 'se califică toți cei la egalitate'.",
          badges: ["Top K", "Seeding"],
        },
        {
          title: "Succesiunea de etape se blochează odată ce există runda 1",
          content:
            "Etapele pot fi create, reordonate și șterse în timp ce turneul este configurat și nu a fost generată nicio rundă; după aceea succesiunea de etape este blocată. Sistemul de împerechere al unei etape este imuabil în orice caz, iar ultima etapă rămasă nu poate fi ștearsă. Constructorul validează continuu și semnalează problemele pe cardul care le provoacă.",
          badges: ["Setup lock"],
        },
      ],
    },
    {
      id: "stage-transitions",
      title: "Turnee în mai multe etape: tranziții și clasament final",
      icon: "🏁",
      items: [
        {
          title: "Navigare între etape",
          content:
            "Pagina de împerecheri arată un stepper cu fiecare etapă, starea acesteia (în așteptare, activă, finalizată), numărul de runde jucate și o insignă de baraj, acolo unde este cazul. Rundele sunt generate numai în stadiul activ; controalele de generare sunt ascunse în filele celorlalte etape.",
        },
        {
          title: "Confirmarea calificaților",
          content:
            "Odată ce o etapă a fost jucată, apare „Închidere etapă → revizuire avansare”. Dialogul arată tabelul cu limita de calificare, calificații și participanții eliminați, departajarea care a decis, plus clasamentul din etapa următoare sau tabloul primei runde. Numai după „Confirmare avansare” poate fi generată următoarea rundă. Dacă clasamentul se schimbă între timp, previzualizarea se reîncarcă și trebuie confirmată din nou.",
          badges: ["Preview", "Confirmation"],
        },
        {
          title: "Egalitate la limita de calificare",
          content:
            "Trei politici configurabile: „decide departajarea” (prestabilit – dacă fiecare egalitate este egală, alegeți singuri calificații), „baraj” (este introdusă o etapă de baraj) și „toți participanții la egalitate avansează” (tabloul este completat cu bye-uri până la următoarea putere de doi). Participanții retrași nu avansează niciodată; următorii participanți activi se deplasează în sus și dialogul spune așa.",
          badges: ["Tiebreak", "Playoff", "All advance"],
        },
        {
          title: "Etape de baraj",
          content:
            "Un baraj între exact doi participanți este generat ca o etapă eliminatorie și, prin urmare, intră în șirul de departajare configurat pentru eliminarea directă dacă este egal; trei sau mai mulți participanți joacă un singur turneu fiecare-cu-fiecare. Calificările care sunt deja stabilite sunt înscrise imediat în etapa următoare, iar câștigătorii barajului sunt atașați mai târziu. Dacă mai multe grupuri sunt legate la propria graniță simultan, este posibilă doar selecția manuală; barajele pe echipe funcționează cu exact două echipe.",
          badges: ["2 = knockout", "3+ = round-robin"],
        },
        {
          title: "Selectare manuală, redeschidere, jurnal de audit",
          content:
            "De asemenea, puteți stabili calificații manual în dialog; o selecție care se abate de la ordinea calculată este confirmată încă o dată și înregistrată cu numele dvs. „Etapa de redeschidere” anulează o închidere — calificările confirmate sunt eliminate, iar etapa următoare își pierde lista. Acest lucru funcționează doar în timp ce etapa următoare (sau un baraj inserat) nu are încă runde. Ambele acțiuni apar în jurnalul de activitate ca „etapă închisă” / „etapa redeschisă”.",
          badges: ["Audit", "Reopen"],
        },
        {
          title: "Rundă de clasare",
          content:
            "O categorie de plasare joacă fiecare loc în loc de doar câștigătorul: învinșii continuă să joace pentru locurile inferioare, rundele sunt etichetate „turda de plasare n” și meciurile individuale se citesc ca „meci pentru locul 5”. Are nevoie de un câmp de putere a două — în generator, alegeți între „pad with byes” și „respingeți și raportați”. La revedere mergeți la primele semințe.",
        },
        {
          title: "Vizualizări pe etape, clasament final și exporturi",
          content:
            "Pagina publică a turneului, perechile și tabelul încrucișat câștigă toate o bandă de tab-uri de etapă; o etapă cu eliminare directă arată tabloul în loc de un tabel încrucișat. După finalizarea ultimei etape, fila „Clasare finală” îmbină fiecare etapă: cine a obținut mai multe poziții înaintea tuturor celor eliminați mai devreme. Exportul Excel scrie o foaie pe etapă plus o foaie generală (cu un banner de clasament parțial în timp ce turneul încă se desfășoară). TRF16 poate transporta doar o etapă per fișier, astfel încât prezentarea generală a turneului arată un buton TRF pentru fiecare etapă exportabilă (doar etapele cu sistem elvețian și fiecare-cu-fiecare — fără etape cu eliminare directă, de clasare sau baraj). Exportul DWZ, prin contrast, acoperă întregul turneu în toate etapele.",
          badges: ["Excel", "TRF16", "DWZ"],
        },
      ],
    },
    {
      id: "knockout-variants",
      title: "Variante de eliminare directă: eliminare dublă și departajări",
      icon: "🌳",
      items: [
        {
          title: "Eliminare simplă și dublă",
          content:
            "Sub „Setări eliminare directă” alegeți formatul tabloului: eliminare simplă sau dublă. La eliminarea dublă, un învins din clasamentul câștigătorilor se încadrează în categoria învinșilor și este eliminat doar după o a doua înfrângere; perdanții unei runde de câștigători se întâlnesc cu câștigătorii rundei de învins care se potrivesc, astfel încât nu există revanșă imediată. Eliminarea dublă nu este încă disponibilă pentru eliminatorii de echipe — setarea poate fi salvată, dar generarea rundei 1 este apoi respinsă.",
          badges: ["Single", "Double", "Team: single only"],
        },
        {
          title: "Modul marii finale",
          content:
            "Doar eliminare dublă: cu „finală simplă (fără resetare)” câștigătorul marii finale câștigă turneul chiar și atunci când vine din categoria perdanților. Cu „resetarea tabloului (finală dublă echitabilă)” este programat un singur joc de resetare dacă jucătorul din grupul învins câștigă prima mare finală – atunci ambii au exact o înfrângere. O mare finală încheiată la egalitate trebuie întotdeauna decisă manual.",
          badges: ["Single final", "Bracket reset"],
        },
        {
          title: "Regula de departajare pentru meciurile egale",
          content:
            "Patru moduri: „manual” (arbitrul alege câștigătorul), „numai armageddon”, „baraj blitz → armageddon” și „lanțul FIDE: rapid → blitz → armageddon”. Etapele rapid și blitz au câte două partide, Armageddon este unul. Armaghedonul este asimetric: albul trebuie să câștige, o egalitate contează ca o victorie a negrilor - de aceea lanțul se termină întotdeauna acolo. Controalele de timp pentru rapid, blitz și armageddon (alb/negru) sunt configurate alături.",
          badges: ["MANUAL", "ARMAGEDDON", "BLITZ", "FIDE"],
        },
        {
          title: "Cum se desfășoară o rundă de departajare",
          content:
            "Când generați runda următoare, sistemul creează o rundă separată de departajare numai pentru meciurile încheiate la egalitate — conținând doar împerecherile afectate și etichetate cu etapa sa (baraj rapid, baraj blitz, armageddon). Joacă acea rundă, apoi generează din nou runda următoare. Pentru echipe, repetarea rapidă și blitz-ul pe toate tablele în timp ce Armageddonul este doar tabla 1, cu cotele de egalitate fiind îndreptate către echipa oaspete.",
        },
        {
          title: "Rezolvarea manuală a meciurilor egale",
          content:
            "În modul „manual” – sau odată ce lanțul este epuizat – sistemul raportează că cel puțin un meci s-a încheiat la egalitate. Fereastra de dialog „Rezolvă meciurile eliminatorii egale” vă permite să alegeți un câștigător per meci și să generați următoarea rundă de acolo. Decizia este auditată și poate fi suprascrisă selectând din nou.",
        },
        {
          title: "Ce se blochează după runda 1",
          content:
            "De îndată ce runda 1 este asociată, formatul tabloului, partidele pe meci și metoda de stabilire a capilor de serie sunt blocate (HTTP 409); politica de departajare și controalele sale de timp rămân editabile. Editorul manual al capilor de serie cu drag-and-drop este disponibil numai pentru eliminări directe individuale cu metoda „manuală” de stabilire a capilor de serie și înainte de prima rundă. În interiorul unui pipeline cu mai multe etape, o etapă eliminatorie preia capii de serie ai calificaților de la tranziție, astfel încât metoda de repartizare a turneului nu se aplică acolo.",
          badges: ["Lock", "409"],
        },
        {
          title: "Vizualizări și etichetele rundelor",
          content:
            "Pe pagina de împerecheri puteți comuta între tablou și lista rundelor; în dublă eliminare, grupa câștigătorilor, grupa învinșilor și marea finală sunt redate separat. Grupa publică locuiește la /public/tournaments/<slug>/bracket. Etichetele rundei sunt derivate: finală, semifinală, sferturi de finală, altfel „etapa de 16/32/…”, plus „losers R n”, „maria finală”, „maria finală (resetare)” și „meci pentru locul 3”.",
        },
      ],
    },
    {
      id: "dwz-reports",
      title: "DWZ: listă, previzualizare și fișier de raport",
      icon: "🧾",
      items: [
        {
          title: "De unde provine lista DWZ",
          content:
            "Lista DWZ nu este încărcată, ci sincronizată automat prin interfața REST a portalului de rating al federației germane. Pe /listele de rating apare lista DWZ cu perioada de valabilitate, numărul jucătorilor și data importului; butoanele de încărcare și re-sincronizare de acolo se aplică numai listelor FIDE.",
          badges: ["REST", "Sync-only"],
        },
        {
          title: "Sincronizare zilnică",
          content:
            "Sincronizarea DWZ rulează zilnic la ora 03:00 și la pornirea serverului dacă lista existentă este mai veche de șapte zile. Dacă datele portalului de rating nu s-au schimbat de la ultimul import, importul este omis - o listă care pare „neactualizată” este de obicei corectă, mai degrabă decât ruptă. O reimport forțat este disponibilă numai prin declanșatorul jobului de administrare. Fiecare rulare produce o intrare de job; Importurile DWZ și FIDE se blochează reciproc, astfel încât serverul nu efectuează niciodată două importuri mari simultan.",
          badges: ["Daily 03:00", "Skip-if-unchanged"],
        },
        {
          title: "Previzualizare DWZ în cadrul unui turneu",
          content:
            "Coloana „Previzualizare DWZ” estimează noul DWZ după fiecare rundă în conformitate cu reglementările germane de rating (coeficient de dezvoltare cu accelerație pentru tineri sub 20 și frânare sub DWZ 1300 la un scor negativ). Forfaits și bye sunt ignorate. Jucătorii fără rating primesc un prim DWZ numai după cel puțin cinci partide împotriva adversarilor cu rating. Baza este ratingul înghețat la începutul turneului. Previzualizarea este în mod explicit neoficială - evaluarea proprie a federației este autoritară.",
          badges: ["Unofficial", "First DWZ after 5 games"],
        },
        {
          title: "Indicele DWZ contează",
          content:
            "Un DWZ este afișat ca „evaluare - indice” (de exemplu, 1900 - 65). Indexul limitează cât de departe se poate mișca un rating și provine automat din lista DWZ. Pentru un jucător introdus manual fără index, previzualizarea folosește limita pentru jucătorii consacrați, mai degrabă decât limita foarte strânsă pentru începători. Un DWZ de 0 înseamnă „fără evaluare națională” – membrii federației fără un DWZ apar astfel în listă.",
        },
        {
          title: "Producerea fișierului de raport DWZ",
          content:
            "„Export DWZ” din prezentarea generală a turneului produce fișierul XML pentru portalul de rating (schema DSB_DWZ_TournamentReport 2.5), pentru fiecare tip de turneu. Sunt incluse doar rundele finalizate; rundele eliminatorii de departajare (rapid, blitz, armageddon) sunt excluse, în timp ce etapele de baraj sunt incluse. Evenimentele de echipă sunt raportate masă cu masă ca partide individuale. Identificatorul turneului rămâne stabil în timpul exporturilor repetate, astfel încât corecțiile pot fi egalate.",
          badges: ["Schema 2.5", "Rating portal"],
        },
        {
          title: "Ce necesită exportul",
          content:
            "Dacă lipsesc datele obligatorii, exportul se anulează cu o listă concretă de defecte în loc să producă un fișier inutilizabil: locul de desfășurare, controlul timpului, data de începere, un număr valabil de runde, cel puțin doi participanți, cel puțin un joc evaluabil, plus un an de naștere și un rang unic de start pentru fiecare jucător. Mesajul numește jucătorii în cauză — completați datele și exportați din nou.",
          badges: ["Pre-flight check"],
        },
        {
          title: "Căutare publică de jucători în federație",
          content:
            "Căutarea în lista DWZ funcționează și fără autentificare (auto-înregistrare, căutare jucător): cel puțin două caractere, limitat la 30 de solicitări pe IP pe minut. Un jucător de federație are un record per club - cel activ este autoritar și determină clubul afișat.",
        },
      ],
    },
    {
      id: "wizard-and-expert",
      title: "Asistent și modul expert",
      icon: "🧭",
      items: [
        {
          title: "Asistent ghidat",
          content:
            "Turneele noi sunt create la /tournaments/new în cinci pași: tip, elemente de bază, format & runde, scoring & rating, review & create. Alegerea cardului „Multi-stage” pe pasul de tip adaugă pasul etapă-pipeline. Pasul de revizuire arată exact ce va fi salvat.",
          badges: ["5 steps"],
        },
        {
          title: "Sugestie pentru numărul de runde",
          content:
            "Introduceți numărul așteptat de jucători și asistentul sugerează un număr de runde (de exemplu, 5 runde până la 8 jucători, 7 până la 32, 9 până la 64). Cifra este consultativă și nu este stocată. Pentru turneele fiecare-cu-fiecare și cu eliminare directă, numărul rundelor este oricum derivat din lista de jucători.",
        },
        {
          title: "Modul expert",
          content:
            "„Comutare la modul expert” deschide /turnee/nou/expert cu aceeași formă ca setările turneului — fiecare filă de pe un singur ecran, fără ghidare pas cu pas. Se salvează prin aceeași cale, deci rezultatul este identic.",
          badges: ["All tabs"],
        },
      ],
    },
    {
      id: "live-broadcast",
      title: "Transmisiune live a partidelor",
      icon: "🎥",
      items: [
        {
          title: "Trei tipuri de surse",
          content:
            "Fila „Difuzare” este locul în care configurați o sursă live: „URL PGN” (un fișier PGN actualizat continuu, așa cum este publicat de DGT LiveChess, LiveChess Cloud sau transmisiuni Lichess), „Încărcare PGN” (un fișier de până la 2 MB; reîncărcarea înlocuiește partidele anterioare) sau „DGT LiveChess” (o conexiune directă la un server de buton LiveChess, conexiune directă la o rețea de buton LiveChess). Intervalul de interogare este configurabil.",
          badges: ["PGN URL", "PGN upload", "DGT"],
        },
        {
          title: "Relay pentru instalări în cloud",
          content:
            "Dacă OpenPairing rulează în cloud, acesta nu poate ajunge la rețeaua locației. În acest caz, rulați scriptul de retransmisie (scripts/broadcast-relay.ts) pe laptopul turneului cu adresa LiveChess, URL-ul de preluare și simbolul afișat când a fost creată sursa; trimite partidele în exterior.",
          badges: ["Relay", "Token"],
        },
        {
          title: "Asocierea partidelor cu împerecherile",
          content:
            "Partidele sunt asociate cu împerecherile în această ordine: o mapare manuală, apoi numărul mesei din PGN (cu un decalaj configurabil al numărului mesei) și, în final, potrivirea numelui. Dacă rămâne ambiguu, partida este marcată ca neasociată și nu ghicit niciodată - îl atribui singur în caseta de dialog.",
          badges: ["Offset", "Manual"],
        },
        {
          title: "Rezultate din transmisiune",
          content:
            "Opțional, difuzarea poate sugera rezultate. Sugestiile ajung în aceeași coadă ca și trimiterile jucătorilor și nu sunt niciodată aplicate automat - aprobarea rămâne cu dvs.",
          badges: ["Opt-in"],
        },
        {
          title: "Pagina publică a partidelor",
          content:
            "Spectatorii urmăresc panourile de la /public/tournaments/<slug>/games: diagramă, ceasuri, rezultat și un vizualizator de joc pentru a parcurge mișcările; partidele live apar primele și pagina se reîmprospătează. PGN-ul unei runde sau al întregului turneu poate fi descărcat. Partidele Chess960 sunt analizate corect.",
          badges: ["PGN download"],
        },
      ],
    },
    {
      id: "media-and-description",
      title: "Imagini, fotografii și textul turneului",
      icon: "🖼️",
      items: [
        {
          title: "Banner și galerie foto",
          content:
            "Fila „Media” este locul în care încarci un banner pentru partea de sus a paginii turneului public și până la 20 de fotografii din galerie (5 MB fiecare, JPEG/PNG/WebP; sunt redimensionate pe partea de server și stocate ca WebP). Reordonați-le prin glisare; subtitrările sunt opționale.",
          badges: ["max. 20 photos", "5 MB"],
        },
        {
          title: "Aprobarea fotografiilor jucătorilor",
          content:
            "Jucătorii pot contribui cu propriile fotografii prin intermediul portalului. Acestea apar numai după aprobarea dvs. la „în așteptarea aprobării”; numai imaginile de galerie aprobate sunt publice. Subtitrările sunt eliminate de pe partea serverului HTML.",
          badges: ["Moderation"],
        },
        {
          title: "Descrierea turneului",
          content:
            "Fila „Descriere” conține un editor de text îmbogățit (titluri, liste, citate, linkuri, tabele) pentru textul turneului în formă liberă afișat pe pagina publică. Textul poate fi păstrat atât în ​​germană, cât și în engleză.",
        },
        {
          title: "Importarea unui anunț existent",
          content:
            "În loc să rescrieți, încărcați un anunț existent ca.docx,.odt,.pdf sau.rtf (max. 10 MB). Textul este convertit și rămâne editabil în editor; imaginile nu sunt reportate. Verificați-l înainte de a salva — importul înlocuiește textul curent.",
          badges: ["docx", "odt", "pdf", "rtf"],
        },
      ],
    },
    {
      id: "activity-and-disputes",
      title: "Jurnal de activitate și contestații de rezultat",
      icon: "📜",
      items: [
        {
          title: "Istoricul turneului",
          content:
            "Fila „Activitate” înregistrează fiecare modificare a turneului – de la generarea împerecherii până la corectarea rezultatelor până la închiderea unei etape. Filtrați după severitate (informații, anunț, critic), actor (arbitru, sistem, jucător din portal), entitate și interval de timp; fiecare intrare se extinde într-o comparație înainte/după. Proprietarul poate exporta jurnalul ca CSV.",
          badges: ["Filters", "Diff", "CSV"],
        },
        {
          title: "Istoricul public",
          content:
            "Un subset al evenimentelor apare și la /public/tournaments/<slug>/activity. Câmpurile personale (e-mail, telefon, data nașterii, adresă, numere de membru și FIDE) sunt eliminate, iar evenimentele interne rămân cu totul private.",
          badges: ["Redacted"],
        },
        {
          title: "Contestații de rezultat",
          content:
            "Când un jucător contestă un rezultat confirmat, se creează o dispută. /tournaments/<id>/disputes listează fiecare caz cu runda, jucătorii, rezultatul revendicat, motivul și statutul (în așteptare, rezolvat, respins). În prezent, pagina nu este conectată de la fila și este deschisă prin adresa sa. Rezolvarea unei dispute poate duce la un rezultat corectat - este scris înapoi în pereche, rezultatul tablei și scorul rundei și auditat.",
          badges: ["pending", "resolved", "rejected"],
        },
      ],
    },
    {
      id: "backups-and-restore",
      title: "Backupuri, restaurare și import",
      icon: "💾",
      items: [
        {
          title: "Puncte de restaurare automată",
          content:
            "Înainte de operațiuni riscante, sistemul își face singur o copie de rezervă. Declanșatorul este afișat alături de: generarea de asocieri, asocierea regenerată, asocierea editată, rezultatul anulat, ștergerea rundei, importarea în bloc a jucătorului, conversia tipului, înainte de restaurare - plus „manual” pentru punctele pe care le creați singur.",
          badges: ["Auto", "Manual"],
        },
        {
          title: "Restaurare și descărcare",
          content:
            "În fila „Backups” fiecare punct poate fi descărcat, șters sau restaurat. Restaurarea înlocuiește toate datele actuale ale turneului cu datele copiei de rezervă — caseta de dialog afirmă că aceasta nu poate fi anulată, iar primul punct „înainte de restaurare” este luat automat.",
        },
        {
          title: "Crearea unui turneu dintr-un fișier de rezervă",
          content:
            "Lista turneelor oferă „Import backup”: un fișier de rezervă JSON devine un nou turneu — util pentru preluarea unui turneu dintr-o altă instalare sau pentru a face din nou citibil un eveniment arhivat.",
          badges: ["JSON"],
        },
        {
          title: "Importul dintr-o adresă URL TRF",
          content:
            "„Import din URL” preia un fișier FIDE TRF direct de la o adresă publică (de exemplu, un export Lichess Swiss TRF sau un link produs de SwissChess, JaVaFo sau bbpPairings) și creează un nou turneu cu jucători, runde și rezultate. Sunt acceptate doar fișierele TRF; adresele interne sunt blocate, iar dimensiunea și durata sunt limitate.",
          badges: ["TRF", "URL"],
        },
      ],
    },
    {
      id: "chess960",
      title: "Chess960 (Fischer Random)",
      icon: "♟️",
      items: [
        {
          title: "Activarea acestuia și alegerea modului",
          content:
            "Comutatorul „Chess960 (Fischer Random)” face ca fiecare joc să înceapă dintr-o poziție egală; împerecherea, culorile și evaluarea sunt neschimbate. Modul de poziție decide cât de des este trasă la sorți o nouă poziție: o poziție pentru întregul turneu, una pe rundă (alegerea obișnuită) sau una pe joc/bord.",
          badges: ["Tournament", "Round", "Game"],
        },
        {
          title: "Numerele de poziție",
          content:
            "Pozițiile sunt identificate prin numărul lor Scharnagl de la 0 la 959; numărul 518 este poziția clasică de plecare. Pentru modul „o singură poziție pentru întregul turneu” puteți fixa un număr fix; lăsând câmpul gol, trage aleatoriu atunci când este generată runda 1.",
        },
        {
          title: "Schimbare și tragere la sorți nouă",
          content:
            "„Schimbați poziția” vă permite să setați un alt număr pentru o rundă sau un singur joc, să introduceți un Chess960 FEN valid, să trageți din nou la sorți poziția sau pe cea a fiecărei partide dintr-o rundă; FEN-ul poate fi copiat pentru plăci și afișaje. Comutatorul Chess960 în sine se blochează odată ce runda 1 este asociată - pozițiile pe rundă rămân modificabile.",
          badges: ["FEN", "Redraw"],
        },
      ],
    },
    {
      id: "arbiter-tools",
      title: "Mai multe instrumente pentru ziua turneului",
      icon: "🧰",
      items: [
        {
          title: "Consultarea turneelor altor arbitri",
          content:
            "În calitate de arbitru, puteți citi fiecare turneu de pe platformă - prezentare generală, jucători, echipe, perechi, clasamente, rapoarte și setări ca o suprafață de vizualizare, plus exporturile de date TRF, DWZ și Excel. Zonele cu date personale sau sensibile rămân ascunse: jurnalul de activitate, lista de colaboratori, backup-uri, înregistrări, check-in-uri, media și dispute. Nu puteți schimba nimic - care necesită proprietate sau o colaborare.",
          badges: ["Read-only"],
        },
        {
          title: "Panou de check-in și QR",
          content:
            "Când înregistrarea este activată, tabloul de bord numără jucătorii înregistrați, în așteptare și numărul total de jucători și arată metoda pentru fiecare intrare. „Scanează codul QR” verifică jucătorii prin intermediul camerei (codurile sunt semnate și verificate pe partea serverului). „Marcați absenții ca inactivi” semnalează fiecare jucător care nu s-a înregistrat ca inactiv dintr-o singură mișcare, astfel încât să nu fie perechi.",
          badges: ["QR", "Absentees"],
        },
        {
          title: "Listă de verificare înainte de împerechere",
          content:
            "Pe pagina de împerecheri, „Lista de verificare” deschide o prezentare generală pentru fiecare jucător, cu scorul, istoricul culorilor din toate rundele, adversarii anteriori, inclusiv scorurile lor și starea de float (plutând în sus sau în jos). Aceasta este verificarea clasică înainte ca o asociere să fie publicată.",
          badges: ["Colours", "Floats"],
        },
        {
          title: "Completarea automată a programului",
          content:
            "În fila „Programare”, „Completare automată” derivă data fiecărei runde din data de începere, ora de începere și interval (zilnic, la fiecare 2 zile, săptămânal sau un număr gratuit de ore). Datele individuale pot fi suprascrise ulterior; „Șterge” resetează totul.",
        },
        {
          title: "Mutarea jucătorilor într-un turneu soră",
          content:
            "Dacă cineva s-a înregistrat în secțiunea greșită, „Mutare” îl transferă într-un alt turneu al aceluiași eveniment. Asta funcționează doar în timp ce niciun turneu nu a început o rundă; rangul de pornire, alocarea bordului și ratingul de start înghețat sunt recalculate în destinație, iar mutarea este auditată.",
          badges: ["before round 1", "same event"],
        },
      ],
    },
    {
      id: "pre-round-one-and-ux",
      title: "Verificări pre-runda 1 și ajutoare UX",
      icon: "⚠️",
      items: [
        {
          title: "Avertisment de sortare înainte de runda 1",
          content:
            "Înainte ca runda 1 să fie împerecheată, sistemul verifică dacă participanții sunt sortați după rating (și, pentru echipe, dacă ordinea meselor este corectă). Dacă nu, un avertisment listează jucătorii sau mesele afectate — și se declanșează, de asemenea, un toast sonor, astfel încât indiciul să nu se piardă dacă dialogul este ratat. Poți împerechea oricum sau poți corecta mai întâi sortarea.",
          badges: ["Pre-R1", "Toast"],
        },
        {
          title: "Ajutor în linie în setări",
          content:
            "Ecranele de configurare pentru departajări, categorii și premii conțin scurte explicații în linie pentru fiecare termen. Opțiunile rar folosite nu mai necesită întoarcerea la manual.",
          badges: ["Tooltips"],
        },
        {
          title: "Departajări cu două zecimale",
          content:
            "Valorile de departajare din clasament sunt afișate consecvent cu două zecimale (de ex. 12,50 în loc de 12,5). Acest lucru evită confuzia cu punctele și se potrivește cu formatul de raport în stil DSB.",
        },
        {
          title: "Înscriere doar pe bază de invitație",
          content:
            "În configurarea turneului poți marca evenimentul ca fiind doar pe bază de invitație. Sistemul generează un token secret de înscriere; pagina de înscriere este accesibilă doar prin adresa URL cu token. Turneul rămâne vizibil public, dar participarea este controlată.",
          badges: ["Invite-Only"],
        },
      ],
    },
  ],
  adminSection: [
    {
      id: "admin-overview",
      title: "Prezentare generală a panoului de administrare",
      icon: "🛡️",
      items: [
        {
          title: "Acces prin /admin",
          content:
            "Utilizatorii cu rolul ADMIN sau SUPER_ADMIN primesc o secțiune dedicată sub /admin cu trei file: Joburi, Sistem și Utilizatori. Rolurile ARBITER, PLAYER și VIEWER nu pot intra și sunt redirecționate către /tournaments (sau /me pentru PLAYER).",
          badges: ["ADMIN", "SUPER_ADMIN"],
        },
        {
          title: "Roluri și permisiuni",
          content:
            "Cinci roluri, de la cel mai mic la cel mai mare nivel de acces: VIEWER (rezervat pentru un viitor rol de doar citire acordat de arbitru; nu poate fi atribuit în această versiune). PLAYER (datele proprii ale jucătorului + acces de citire; poate deține mai multe rânduri de jucător legate în numele copiilor sau elevilor). ARBITER (turneele proprii + colaborările acceptate). ADMIN (toate turneele/evenimentele/listele de rating, gestionarea utilizatorilor pentru rolurile care nu sunt de nivel admin). SUPER_ADMIN (tot ce este mai sus, plus promovarea altora în nivelul admin, accesul la /api/admin/system și joburile distructive precum backup-purge). Doar un SUPER_ADMIN existent poate acorda ADMIN sau SUPER_ADMIN.",
          badges: ["VIEWER", "PLAYER", "ARBITER", "ADMIN", "SUPER_ADMIN"],
        },
      ],
    },
    {
      id: "admin-impersonation",
      title: "Impersonare",
      icon: "🎭",
      items: [
        {
          title: "Autentificare ca alt utilizator",
          content:
            "Din fila Utilizatori, un ADMIN poate impersona alt utilizator — util pentru suport și reproducerea problemelor raportate. Adminul original rămâne legat în fundal.",
          badges: ["Support"],
        },
        {
          title: "Banner și siguranță",
          content:
            "Cât timp impersonarea este activă, fiecare pagină afișează un banner cu numele utilizatorului impersonat și numele adminului original. Bannerul stă în fluxul normal al documentului (nu este fixat), astfel încât să nu se suprapună cu bara de navigare.",
        },
        {
          title: "Încheierea impersonării",
          content:
            "POST /api/auth/end-impersonation încheie sesiunea și restaurează contul original. Apelanții anonimi primesc 401, apelanții autentificați fără o impersonare activă primesc 400 — coduri de stare curate pentru monitorizare.",
          badges: ["401 vs 400"],
        },
      ],
    },
    {
      id: "admin-users",
      title: "Gestionarea utilizatorilor",
      icon: "👤",
      items: [
        {
          title: "Listarea și crearea utilizatorilor",
          content:
            "Fila Utilizatori listează fiecare cont cu e-mail, rol și dată de creare. „Creează nou” aprovizionează un utilizator cu o parolă temporară — acea parolă este afișată o singură dată.",
        },
        {
          title: "Schimbarea rolului",
          content:
            "Un clic schimbă rolul unui utilizator. Adminul de sistem de bootstrap este protejat împotriva retrogradării accidentale — nu poate fi coborât la ARBITER sau PLAYER.",
          badges: ["Bootstrap protection"],
        },
        {
          title: "Resetarea parolei",
          content:
            "„Resetează parola” generează o nouă parolă temporară pentru utilizator. Utilizatorul este invitat să o schimbe la următoarea autentificare.",
        },
        {
          title: "Ștergerea utilizatorului",
          content:
            "Ștergerea unui utilizator se propagă prin turneele sale conform schemei; ar trebui făcută în mod deliberat.",
        },
      ],
    },
    {
      id: "admin-jobs",
      title: "Joburi și declanșatoare manuale",
      icon: "⚙️",
      items: [
        {
          title: "Rularea joburilor",
          content:
            "Din fila Joburi poți declanșa manual trei joburi de fundal: sincronizare DWZ (reimportarea listei de rating), backup DB (dump PostgreSQL) și curățarea backupurilor (ștergerea backupurilor vechi conform politicii de retenție). Fiecare pornire înregistrează un rând JobRun.",
          badges: ["DWZ", "DB Backup", "Purge"],
        },
        {
          title: "Ieșire live (SSE)",
          content:
            "Cât timp rulează un job, ieșirea sa este transmisă în flux către browser prin Server-Sent Events. Vezi progresul, erorile și starea finală fără reîncărcare.",
        },
        {
          title: "Istoricul joburilor",
          content:
            "JobRun-urile persistă cu marcaje de timp de început/sfârșit, durată, stare de ieșire și un fragment de ieșire. Folosește istoricul pentru a verifica, de ex., dacă cronul de backup de noaptea trecută a reușit cu adevărat.",
        },
        {
          title: "Resincronizare DWZ forțată",
          content:
            "Declanșatorul manual DWZ ignoră euristicile de caching și reimportă complet lista DSB. Util când datele învechite persistă după o schimbare a listei.",
          badges: ["Force resync"],
        },
      ],
    },
    {
      id: "admin-system",
      title: "Starea sistemului",
      icon: "📈",
      items: [
        {
          title: "Baza de date și migrările",
          content:
            "Fila Sistem testează conexiunea la baza de date și afișează cea mai recentă migrare Prisma aplicată. Util pentru a confirma că toate pod-urile/containerele care rulează sunt pe aceeași schemă.",
        },
        {
          title: "Starea cron",
          content:
            "Pentru fiecare cron încorporat (sincronizare DWZ, backup, curățare backup, rezumat zilnic) este afișat marcajul de timp al ultimei rulări reușite. O intrare lipsă înseamnă că jobul nu a rulat sau este dezactivat.",
        },
        {
          title: "Variabile de mediu",
          content:
            "Variabilele de mediu critice (DATABASE_URL, NEXTAUTH_URL, SMTP_*, ADMIN_NOTIFICATION_EMAIL etc.) sunt listate cu starea lor de prezență — valorile NU sunt afișate, ci doar „setat” / „lipsește”. Îți permite să identifici lacune de configurare fără a divulga secrete.",
          badges: ["Masked"],
        },
        {
          title: "Informații de execuție",
          content:
            "Sunt afișate versiunea Node, ora serverului și plafonul de heap Node al containerului (1536 MB). Plafonul este intenționat: scoate la suprafață situațiile de epuizare a memoriei înainte ca OOM-killer-ul kernelului să termine procesul.",
        },
      ],
    },
    {
      id: "admin-notifications",
      title: "Notificări de eșec",
      icon: "📧",
      items: [
        {
          title: "Destinatar",
          content:
            "Cel configurat în ADMIN_NOTIFICATION_EMAIL primește e-mailuri privind incidentele critice. Dacă nu este setat, alertele sunt eliminate în tăcere — setează-l.",
        },
        {
          title: "Ce declanșează o alertă",
          content:
            "Alertele se declanșează la: răspunsuri HTTP 5xx, coduri 4xx monitorizate (403/409/413), importuri eșuate (liste de rating, TRF), backupuri eșuate, excepții neprinse și abandonuri OOM.",
          badges: ["5xx", "Import", "Backup", "OOM"],
        },
        {
          title: "Deduplicare",
          content:
            "Erorile identice sunt grupate într-o fereastră glisantă (amprentă + categorie), astfel încât o furtună de 5xx să nu genereze sute de e-mailuri. Lungimea ferestrei este configurabilă prin ADMIN_NOTIFICATION_DEDUP_MINUTES.",
        },
        {
          title: "Supraveghetor OOM (Sidecar)",
          content:
            "Un container Docker separat urmărește jurnalele containerului aplicației pentru tipare OOM/abandon și trimite un e-mail adminului chiar dacă procesul aplicației nu mai este funcțional. Rămâi informat și în cazul prăbușirilor grave.",
          badges: ["Docker", "Sidecar"],
        },
        {
          title: "Rezumat zilnic",
          content:
            "Opțional, un cron trimite un rezumat zilnic al fiecărei alerte din ultimele 24 de ore — inclusiv cele suprimate prin deduplicare. Util pentru a identifica lucrurile care au trecut neobservate.",
          badges: ["Daily summary"],
        },
      ],
    },
    {
      id: "admin-directories",
      title: "Directoare, clasamente și jurnal de audit",
      icon: "🗂️",
      items: [
        {
          title: "Alte file de administrare",
          content:
            "Pe lângă Joburi, Sistem și Utilizatori, există fila „Cluburi” și — numai pentru SUPER_ADMIN — „Jurnal de audit”. Jurnalul de audit listează evenimentele utilizatorului (create, actualizate, schimbate de rol, șterse, uzurpare identitate, resetarea parolei) și modificări ale setărilor sistemului cu marcaj de timp, actor și cont afectat, 50 de intrări pe pagină.",
          badges: ["Clubs", "Audit log"],
        },
        {
          title: "Reconstruirea directorului clubului și a clasamentelor",
          content:
            "Directorul public al cluburilor și clasamentele jucătorilor sunt derivate din listele de rating și sunt reconstruite după fiecare import DWZ sau FIDE cu succes (tipuri de locuri de muncă „reconstruire director de club” și „reconstruire clasament”). O reconstrucție eșuată lasă importul în sine valid; reconstrucția poate fi declanșată și manual, iar orice lipsește este prins la pornirea serverului.",
          badges: ["After import", "Manual"],
        },
        {
          title: "Coordonatele clubului",
          content:
            "Fila „Cluburi” este locul în care sunt menținute coordonatele pentru harta clubului; un director de locații grupat completează automat locațiile lipsă. Cluburile care nu mai apar în nicio listă sunt puse la zero mai degrabă decât șterse, astfel încât coordonatele introduse o dată sunt păstrate.",
          badges: ["Map"],
        },
      ],
    },
    {
      id: "admin-rating-lists",
      title: "Import liste de rating (idempotent)",
      icon: "🔁",
      items: [
        {
          title: "Reluare în caz de eșec parțial",
          content:
            "Dacă un import de listă de rating moare la jumătate (de ex. o întrerupere de rețea), următoarea rulare se reia de unde a rămas, în loc să o ia de la capăt. Implementat prin indici unici parțiali (pkz pentru DWZ, fideId pentru FIDE) și skipDuplicates.",
        },
        {
          title: "Schimb atomic",
          content:
            "Reîncărcarea unei liste nu șterge mai întâi tabelul vechi — căutarea rămâne disponibilă pe tot parcursul importului. Doar la final sistemul comută atomic la noua listă, astfel încât să nu existe o fereastră de căutare goală.",
          badges: ["No-downtime"],
        },
        {
          title: "Date parțiale ascunse",
          content:
            "Un import care nu s-a finalizat încă nu este expus în căutarea publică. Jucătorii nu văd niciodată o listă „încărcată pe jumătate” în timpul importului.",
        },
      ],
    },
  ],
  developerSection: [
    {
      id: "mcp",
      title: "Asistenți AI (MCP)",
      icon: "🔌",
      items: [
        {
          title: "Ce oferă serverul MCP",
          content:
            "OpenPairing rulează un server Model Context Protocol la /api/mcp (Streamable HTTP), astfel încât asistenții AI precum Claude pot consulta direct datele de șah. Pentru instrumentele publice nu ai nevoie de cont: turnee publicate cu clasamente, împerecheri, tabele încrucișate, tablouri eliminatorii, programe și PGN-urile partidelor, căutare de jucători DWZ/FIDE și istoricul ratingului, cluburi, topuri și vechea arhivă DWZ.",
          badges: ["MCP", "Streamable HTTP"],
          code: MCP_SNIPPETS.endpoint,
        },
        {
          title: "Fișier de configurare pentru clienți HTTP",
          content:
            "Clienții care acceptă servere MCP la distanță într-o configurație JSON mcpServers (de exemplu Cursor) au nevoie doar de această intrare, fără cont. În Claude Desktop sau pe claude.ai, adaugă în schimb adresa de mai sus ca un conector personalizat (Settings → Connectors).",
          badges: ["JSON"],
          code: MCP_SNIPPETS.httpConfig,
        },
        {
          title: "Claude Code (linie de comandă)",
          content:
            "Rulează această comandă în proiectul tău pentru a înregistra serverul în Claude Code; adaugă --scope user ca să fie disponibil în toate proiectele. În Claude Code, /mcp arată dacă conexiunea funcționează.",
          badges: ["Claude Code"],
          code: MCP_SNIPPETS.claudeCode,
        },
        {
          title: "Clienți doar cu stdio",
          content:
            "Clienții care pot porni doar programe locale (stdio), cum ar fi claude_desktop_config.json în Claude Desktop, se conectează prin puntea mcp-remote. Aceasta necesită Node.js; npx o descarcă la prima pornire.",
          badges: ["stdio", "mcp-remote"],
          code: MCP_SNIPPETS.stdioConfig,
        },
        {
          title: "Arbitri și administratori: token API personal",
          content:
            "Cu un token API personal, trimis ca antet Authorization, arbitrii și administratorii primesc catalogul complet: configurarea turneului, jucători, runde, rezultate, exporturi și administrare. Tokenul poate face ce îți permite rolul, fie doar citire, fie citire și scriere; acțiunile ireversibile, precum ștergerea sau resetarea, necesită în plus opțiunea separată 'Allow destructive actions' (permite acțiuni distructive). Adaugă ?profile=lean (90 de instrumente), core (154, implicit) sau full (187) la URL pentru a alege setul de instrumente.",
          badges: ["Bearer"],
          code: MCP_SNIPPETS.httpConfigToken,
          href: { label: "Creează un token API", url: API_TOKENS_URL },
        },
        {
          title: "Tokenul în Claude Code și în clienții stdio",
          content:
            "În Claude Code, transmite tokenul cu --header, așa cum se arată. Pentru mcp-remote, adaugă \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" la args și setează OPENPAIRING_AUTH la \"Bearer opk_…\" sub env, ceea ce ține tokenul departe de listele de procese.",
          badges: ["Claude Code", "mcp-remote"],
          code: MCP_SNIPPETS.claudeCodeToken,
        },
      ],
    },
    {
      id: "dev-project-layout",
      title: "Structura proiectului și convenții",
      icon: "📁",
      items: [
        {
          title: "Directoare",
          content:
            "src/app/ (Next.js App Router), src/lib/ (logica de business), src/components/ (UI), prisma/ (schemă, migrări, seed), e2e/ (teste Playwright + fixtures), bin/ (binare externe de împerechere). Aliasul de cale „@/” indică spre „src/”.",
        },
        {
          title: "Citește CLAUDE.md și AGENTS.md",
          content:
            "Ambele fișiere din rădăcina depozitului acoperă regulile proiectului. Ele semnalează că Next.js 16 are modificări care rup compatibilitatea — consultă node_modules/next/dist/docs/ înainte de a scrie cod nou de framework.",
        },
        {
          title: "Stiva tehnologică",
          content:
            "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (extern).",
        },
      ],
    },
    {
      id: "dev-scripts",
      title: "Scripturi NPM",
      icon: "📦",
      items: [
        {
          title: "Dev, Build, Lint",
          content:
            "npm run dev (server de dezvoltare pe localhost:3000), npm run build (build de producție), npm run lint (ESLint), npm test (Vitest rulare unică), npm run test:watch (Vitest în mod watch).",
        },
        {
          title: "Descărcarea binarelor externe",
          content:
            "npm run install-bbp descarcă binarul bbpPairings în ./bin/. npm run install-javafo aduce motorul alternativ JaVaFo. Fără acestea, generarea împerecherilor elvețiene eșuează.",
        },
        {
          title: "Date de seed",
          content:
            "npm run seed rulează prisma/seed.ts și creează circa 70 de turnee demo din toate cele șapte tipuri de turneu (fiecare stare), plus un eveniment și două liste de rating. Toate au prefixul 'DEMO ' (slug-uri 'demo-…'); rândurile 'TEST ' ale unui seed mai vechi sunt curățate. Versiunea offline încarcă aceleași date din lista sa goală de turnee ('Încărcați turnee demo') și elimină apoi exact aceste date.",
        },
        {
          title: "Teste end-to-end",
          content:
            "npm run test:e2e lansează suita Playwright prin ./e2e/run.sh. test:e2e:api rulează doar driverul API, test:e2e:ui doar driverul UI. Ambele folosesc aceleași fixtures din e2e/fixtures/.",
        },
      ],
    },
    {
      id: "dev-prisma",
      title: "Baza de date și Prisma",
      icon: "🗄️",
      items: [
        {
          title: "Crearea unei migrări",
          content:
            "npx prisma migrate dev --name <name> generează o nouă migrare din prisma/schema.prisma modificat și o aplică la baza de date de dezvoltare.",
        },
        {
          title: "Regenerarea clientului",
          content:
            "npx prisma generate reîmprospătează clientul Prisma generat. Calea de ieșire: src/generated/prisma — prin convenție, clientul se află acolo, nu în node_modules.",
        },
        {
          title: "Modelele de schemă",
          content:
            "Modele de bază: User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Configurare: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken.",
        },
        {
          title: "Postgres local",
          content:
            "docker compose up -d pornește containerul PostgreSQL 16 plus sidecarele de backup și OOM-watcher. Profilul Caddy se activează doar în „prod”.",
        },
      ],
    },
    {
      id: "dev-tests",
      title: "Teste",
      icon: "🧪",
      items: [
        {
          title: "Configurarea Vitest",
          content:
            "vitest.config.ts are globals activate (nu sunt necesare importuri describe/it/expect) și cunoaște aliasul „@/”. Fișier de configurare: src/test/setup-intl.ts (fixtures i18n).",
        },
        {
          title: "Rularea unui singur test",
          content:
            "npx vitest run src/lib/category — întregul director. npx vitest run src/lib/tiebreak/koya.test.ts — un singur fișier. Testele se află în folderele __tests__/ alături de sursă.",
        },
        {
          title: "Fixtures TRF din lumea reală",
          content:
            "e2e/fixtures/ conține 11 fișiere TRF reale SwissChess pentru harnessul de smoke. Când modifici I/O de format de fișier, testează întotdeauna pe fișiere reale de la producători, nu doar pe mostre create manual.",
          badges: ["TRF", "Real-world"],
        },
        {
          title: "Playwright (E2E)",
          content:
            "e2e/run.sh cunoaște driverele „api” și „ui”. Tiparul de strategie permite aceluiași caz de test să ruleze fie ca o cerere HTTP, fie prin UI — feedback rapid și regresie realistă într-o singură suită.",
        },
      ],
    },
    {
      id: "dev-extending",
      title: "Puncte de extindere",
      icon: "🧩",
      items: [
        {
          title: "Adăugarea unui motor de împerechere",
          content:
            "Creează un nou motor care implementează interfața Engine în src/lib/pairing/ și înregistrează-l în factory-ul engine.ts. Comunicarea se face prin TRF (trf-writer.ts și output-parser.ts) — Round-Robin folosește în schimb tabele Berger și nu necesită un binar extern.",
        },
        {
          title: "Adăugarea unei departajări",
          content:
            "Scrie o funcție pură în src/lib/tiebreak/ cu semnătura (context: TiebreakContext) => number[] și înregistreaz-o în registry.ts. Pentru variantele pe echipe, oglindeșt-o în team-registry.ts/team-calculator.ts. Testele se află în __tests__/ colocate.",
        },
        {
          title: "Filtre de categorii",
          content:
            "src/lib/category/ definește cele patru tipuri de filtru: AGE (tineret), AGE_MIN (seniori), RATING și GRADE (interval de clase școlare). Filtrele noi urmează același tipar: funcție pură + schemă Zod în src/lib/validations/.",
        },
      ],
    },
    {
      id: "dev-i18n",
      title: "Internaționalizare",
      icon: "🌍",
      items: [
        {
          title: "Configurarea next-intl",
          content:
            "next-intl cu locale implicit germana, bazat pe cookie, fără prefix în URL. Traducerile se află în messages/de.json și messages/en.json. Pe server prin getTranslations() din next-intl/server.",
        },
        {
          title: "Pagina de ajutor este separată",
          content:
            "Această pagină de ajutor (src/app/help/content.ts) are intenționat propriile literale (contentDe și contentEn), nu în messages/. Acest lucru menține decuplate textele de ajutor din aplicație și prezentarea generală a ajutorului — testul src/i18n/__tests__/tournament-help-keys.test.ts protejează această graniță.",
        },
      ],
    },
    {
      id: "dev-instrumentation",
      title: "Instrumentare și autentificare",
      icon: "🔬",
      items: [
        {
          title: "Hook-uri de pornire a serverului",
          content:
            "src/instrumentation.ts implementează register() din Next.js (validarea mediului, bootstrap admin, cronurile DWZ + backup-purge, handlerele unhandledRejection/uncaughtException) și onRequestError(), care redirecționează erorile handlerelor de rută către notificatorul admin.",
        },
        {
          title: "Helpere de autentificare",
          content:
            "src/lib/auth-helpers.ts oferă requireAuth(), requireTournamentAccess() (verificare proprietar + colaborator) și requireAdmin() (rol ADMIN). Rutele API ar trebui să fie întotdeauna protejate de unul dintre aceste helpere, în loc de verificări ad-hoc.",
        },
        {
          title: "Notificator admin",
          content:
            "src/lib/notify/notify-admin.ts este punctul central de intrare pentru alerte. Nu aruncă niciodată excepții, deduplică după amprentă+categorie+fereastră și este conectat prin SMTP. Categoriile sunt întreținute în src/lib/notify/categories.ts (HTTP_5XX, BACKUP_FAILURE, IMPORT_FAILURE, UNCAUGHT_EXCEPTION, OOM).",
        },
      ],
    },
  ],
};
