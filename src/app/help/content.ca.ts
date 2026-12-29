import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (ca); structure mirrors content.ts.
export const contentCa: HelpContent = {
  "pageTitle": "Ajuda",
  "pageSubtitle": "Benvinguts a OpenPairing, el sistema de gestió de tornejos d'escacs. Aquí trobareu un resum de totes les funcionalitats.",
  "tocTitle": "Continguts",
  "playerSectionTitle": "Per a jugadors, pares i entrenadors",
  "arbiterSectionTitle": "Per a àrbitres i directors de torneig",
  "adminSectionTitle": "Per administradors",
  "developerSectionTitle": "Pels desenvolupadors",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Vista d' urnament pública",
      "icon": "🌐",
      "items": [
        {
          "title": "Classificació i rànquings en directe",
          "content": "Cada torneig publicat té la seva pròpia pàgina pública. Podeu consultar en qualsevol moment la classificació actual amb els punts i els desempats sense necessitat d'iniciar la sessió."
        },
        {
          "title": "Aparellaments",
          "content": "La pàgina d'aparellaments mostra les rondes actuals i anteriors: qui juga contra qui, els números de tauler i els resultats."
        },
        {
          "title": "Crosstable",
          "content": "La taula creuada mostra d'un cop d'ull tots els resultats individuals entre els jugadors. Especialment útil en les lligues (tots contra tots)."
        },
        {
          "title": "Llista de jugadors",
          "content": "Una llista completa de tots els jugadors registrats amb les seves puntuacions (E, DWZ) i afiliació del club."
        },
        {
          "title": "Esdeveniments i tornejos germans",
          "content": "Es poden agrupar tornejos múltiples sota un esdeveniment (p. ex., Open + U18 + Snials al mateix cap de setmana, o estàndard + Blitz al mateix festival). Visiteu /public/vents / [slug] per al centre compartit amb una visió general i enllaços a cada subturnament. A cada pàgina del torneig, una barra de pastilles per sobre de la navegació llista les tornejos de la germana un clic canvia entre ells sense reobrir la nau.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Notificacions de rondes noves",
          "content": "A la pàgina pública del torneig, toqueu «Avisa'm», permeteu les notificacions, cerqueu el vostre nom (o el número inicial) i deseu — sense compte ni correu electrònic. Podeu triar fins a 20 jugadors per torneig (p. ex. com a pare, mare o entrenador), equips en els tornejos per equips, o «Torneig sencer». Just després de desar arriba una confirmació; si no arriba, el vostre dispositiu bloqueja les notificacions. Tan bon punt l'àrbitre aparella una ronda, rebeu una notificació per jugador amb el tauler, el color i l'adversari (o «descans»); per als equips, el matx i — un cop introduïda l'alineació — el tauler i el color. Si l'àrbitre canvia els aparellaments, una notificació de «canvi» substitueix l'anterior, però només per als jugadors afectats; si s'elimina la ronda, la notificació diu «retirats». En els tornejos de lliga, la primera ronda arriba de seguida, i cada ronda següent quan s'ha acabat de jugar l'anterior. No s'envien ni resultats ni classificacions; una notificació de més de 2 hores es descarta.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Notificacions: iPhone, aturar-les, per dispositiu",
          "content": "A l'iPhone i l'iPad (iOS 16.4 o posterior), les notificacions només funcionen per a llocs de la pantalla d'inici: al Safari toqueu Comparteix, trieu «Afegeix a la pantalla d'inici», obriu la icona nova i toqueu-hi «Avisa'm». Per aturar-les, torneu a obrir «Avisa'm» i traieu noms o trieu «Atura totes les notificacions»; també podeu bloquejar les notificacions al navegador. Tot s'acaba sol 14 dies després del torneig. La selecció només s'aplica al dispositiu on la vau desar — en un segon telèfon, configureu-la allà. Si l'àrbitre restaura una còpia de seguretat del torneig, les seleccions es perden i les heu de tornar a desar.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Mostra el Kiosk al saló de joc",
      "icon": "📺",
      "items": [
        {
          "title": "Quin és el local?",
          "content": "El quiosc és una vista a pantalla completa, sense elements de navegació, per a televisors o projectors de la sala de joc. Passa automàticament per aparellaments, classificació, darrers resultats, taula creuada, quadre d'eliminatòria i classificació per equips, sense barra de navegació ni bàner d'impressió. Obriu directament /public/kiosk/<slug> o deixeu que l'àrbitre utilitzi la pàgina de configuració.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Envia un resultat del local",
          "content": "Quan l'àrbitre activa l'entrada de resultats (submit=1 a l'URL del quiosc), podeu tocar el vostre nom, veure el vostre aparellament i indicar el resultat (Blanques / Taules / Negres). L'enviament apareix com a 'Pendent' al tauler de l'àrbitre i s'hi aprova.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Pàgines externes",
          "content": "El local també pot girar pàgines web externes (ponsor, horaris, fencacions) entre les vistes de torneig mitjançant iframe. Alguns blocs de pàgines i encastat show que esdevé visible en temps d' execució."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Registre en línia",
      "icon": "📝",
      "items": [
        {
          "title": "Auto- reforçació",
          "content": "Si el director del torneig ha habilitat la registre en línia, podeu signar directament a través de la pàgina de torneig públic. Introduïu el vostre nom, club, i opcionalment la vostra identificació FIDE o la puntuació nacional."
        },
        {
          "title": "Cerca del jugador DSB",
          "content": "Durant el registre, pots cercar el teu nom a la base de dades de la Federació d'escacs alemanya. Les vostres dades de puntuació DWZ i club s'omplen automàticament.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Estat de registre",
          "content": "Depenent de la configuració, el registre serà revisat i aprovat pel director del torneig, o acceptat immediatament."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portal del jugador i compte",
      "icon": "🔑",
      "items": [
        {
          "title": "Accés d' enllaç màgic",
          "content": "A través del Portal del jugador, podeu veure les vostres dades personals en un torneig. L' accés és a través d' un enllaç màgic enviat al vostre correu- e no cal contrasenya."
        },
        {
          "title": "Resum personal",
          "content": "Al portal podeu veure els vostres aparellaments, resultats i la posició actual. Estigueu al dia durant tot el torneig."
        },
        {
          "title": "Compte del jugador (PENER)",
          "content": "Registrar- lo per un torneig automàticament crea un compte sense voler contrasenya per a vós. Signa en / login amb un enllaç màgic al vostre correu no password i no hi ha pas de signes separats.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/ me Menur El vostre tauler",
          "content": "/ mi llista tots els torneigs per als que esteu registrats, amb drets vius i la següent parella. Els pares i els trens amb múltiples jugadors registrats reben una disposició multi-player que mostra una carta per jugador.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registra múltiples jugadors",
          "content": "Els pares i els trens poden registrar múltiples jugadors amb un únic flux. La relació (el mateix, nen, pupil·la) és capturat el DOCTYPE per a si mateix, el perfil públic és auto-claimed, per als nens, el perfil de perfil és preservat per al noi a fer més tard.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Graduar un fill al seu compte",
          "content": "Quan un infant ja és prou gran, el flux de separació el treu del compte del pare/entrenador i el passa al seu propi compte PLAYER. Es transfereixen tots els registres de jugador i el perfil públic; un registre d'auditoria deixa constància del trasllat.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Perfil públic del jugador",
      "icon": "🪪",
      "items": [
        {
          "title": "Pàgina de perfil /public/players /...",
          "content": "Cada jugador té una pàgina de perfil públic amb un diagrama de carreres DWZ, estadístiques de vida (reducció per grup de puntuació, balanç de color, adversaris superiors), i la llista completa de tornejos que han jugat."
        },
        {
          "title": "Recepció d' un perfil",
          "content": "Un perfil no reclamat és una pàgina senzilla de només lectura amb un botó 'Reclama'. El podeu reclamar mitjançant un enllaç per correu electrònic o directament a la sala de joc amb un codi presencial que us dona l'àrbitre.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Insígnies i assoliments",
          "content": "Els perfils recullen insígnies per torneig (p. ex. heroi del tauler, mata-gegants, derbi de club) i insígnies acumulades de tots els esdeveniments."
        },
        {
          "title": "Reconeixement de retorn del jugador",
          "content": "Si us inscriviu amb un correu electrònic que el sistema ja coneix, us reconeix com a jugador habitual, us mostra les dades existents i us proposa 'reclamar el perfil'."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Destacats, recordatoris i informes",
      "icon": "✨",
      "items": [
        {
          "title": "Destacats i targetes per compartir",
          "content": "Un cop confirmats resultats destacats, el sistema crea moments destacats (mata-gegants, ratxa de victòries, derbi de club, heroi del tauler) i targetes OG per compartir en 1200×630 (feed) i 1080×1920 (story).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Correu electrònics creuats",
          "content": "Quan es publica una ronda, obtens un correu electrònic amb el teu número de taula d'EK, color i informació d' oponent a la vostra safata d'entrada."
        },
        {
          "title": "Recordatoris T- 7 / T-1",
          "content": "Un cron envia recordatoris una setmana i un dia abans del torneig per tal que ningú s'oblidi d'aparèixer.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Informe de compleció del Tornament",
          "content": "Després que l'esdeveniment acabi, rebeu un informe personal amb els vostres resultats, vista prèvia DWZ, emplaçament final, i cada detall que heu guanyat."
        },
        {
          "title": "Retirar-se o demanar un descans",
          "content": "Des del portal podeu retirar-vos o demanar un descans. Les sol·licituds arriben directament al director del torneig.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Disputa del resultat",
          "content": "Si un resultat confirmat és incorrecte, el podeu impugnar des del portal. L'àrbitre veu la reclamació al seu tauler i decideix.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Les vostres dades i drets (RGPD)",
      "icon": "🔒",
      "items": [
        {
          "title": "Exportació de dades",
          "content": "Des del portal podeu descarregar un fitxer signat JSON que conté totes les vostres dades desades Portabilitat de dades en el PIB R. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Espai de sortida amb 7 dies Grace",
          "content": "Pots demanar supressió. Després d'un període de gràcia de 7 dies les dades són anonymats i dependents dels registres (reforçacions, resultats) s'estan en cascada correctament, els resultats del torneig històrics són estadístics.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Comprova... Entrada",
      "icon": "✅",
      "items": [
        {
          "title": "Comprovació del codi QR",
          "content": "Si el director de torneig ha activat la comprovació, podeu comprovar- ho a la pantalla mitjançant el codi QR. Això permet que els organitzadors sàpiguen qui està present."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Submissió del resultat",
      "icon": "📊",
      "items": [
        {
          "title": "Resultats de l' enviament",
          "content": "Depenent de la configuració del torneig, podeu enviar el resultat del joc vós mateix després de la partida. Hi ha tres modes:"
        },
        {
          "title": "Mode: Aprovació Arbiter",
          "content": "Envies els resultats i les crítiques i les confirma. Fins a confirmar, encara es desa com a proposta.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Mode: ambdós Confirmats",
          "content": "Tots dos jugadors han de confirmar el resultat. Si els enviaments no coincideixen, es crea una reclamació perquè la resolgui l'àrbitre.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Mode: Enviació directa",
          "content": "El resultat enviat s' accepta immediatament a l' UID no es requereix cap confirmació addicional.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Classificació i desempats",
      "icon": "🏆",
      "items": [
        {
          "title": "Com funcionen els rangs?",
          "content": "Els jugadors s'ordenen primer per punts. Quan hi ha empat a punts, els desempats determinen la classificació final."
        },
        {
          "title": "Buchholz",
          "content": "La puntuació Buchholz és la suma dels punts de tots els vostres rivals. Com més forts siguin els rivals, més alt és el vostre Buchholz. El Buchholz Cut 1 descarta la puntuació del rival més feble.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Soneborn- Berger (SB)",
          "content": "La puntuació Sonneborn-Berger suma tots els punts dels rivals que heu guanyat i la meitat dels punts dels rivals amb qui heu fet taules. Especialment habitual en les lligues (tots contra tots).",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Altres desempats",
          "content": "OpenPairing admet més de 25 sistemes de desempat diferents, com ara la puntuació progressiva, la performance, el FIDE Fine, el sistema Koya, l'enfrontament directe i molts més."
        },
        {
          "title": "Vista prèvia DWZ (un oficial)",
          "content": "La columna 'Previsió DWZ' mostra la nova DWZ estimada de cada jugador després de cada ronda, a partir de les partides acabades. Aplica la Wertungsordnung de la DSB (Anhang 1.2: coeficient de desenvolupament amb acceleració juvenil per a menors de 20 anys i fre per a jugadors per sota de DWZ 1300 amb resultats negatius). S'exclouen les incompareixences i els descansos. La DWZ oficial només la fixa l'avaluació de la DSB; aquesta previsió no és vinculant. Feu clic al nom d'un jugador a la classificació per veure el gràfic ronda a ronda.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Vi en directe contra de la puntuació inicial",
          "content": "En tornejos llargs (p. ex. campionats de club de mig any) la DWZ o l'Elo poden canviar entre rondes. Aleshores la classificació mostra, l'una al costat de l'altra quan difereixen, la puntuació congelada a l'inici del torneig (utilitzada per a l'ordre inicial i els desempats) i la puntuació actual. Els aparellaments i els desempats conformes a la FIDE continuen utilitzant la puntuació inicial; només la visualització segueix el valor actual.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "S' està llegint la taula ràpida",
      "icon": "📋",
      "items": [
        {
          "title": "Què mostra la vista interior?",
          "content": "La taula creuada mostra tots els resultats entre els jugadors en una matriu. Cada cel·la conté el resultat contra el rival corresponent (1 = victòria, ½ = taules, 0 = derrota). És la visió general central, sobretot en les lligues (tots contra tots)."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Tornejos de diverses etapes",
      "icon": "🔗",
      "items": [
        {
          "title": "Classificació i final en un torneig",
          "content": "Alguns tornejos es desenvolupen en diverses etapes: primer una eliminatòria (grups suïssos o d'anada i tornada), després una fase final com a eliminatòria o grup de classificació. Encara segueix sent un únic torneig amb una única adreça pública: mai no haureu de canviar entre dues pàgines del torneig.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Pestanyes d'etapa",
          "content": "Una pestanya que enumera cada etapa es troba per sobre de la classificació, els aparellaments i la taula creuada. Cada etapa té la seva pròpia taula; els números de ronda corren contínuament durant tot el torneig. El canvi de fase manté la vista actual i el filtre de categoria i només restableix la selecció rodona. Una fase eliminatòria no té una taula creuada; en canvi, mostra el suport."
        },
        {
          "title": "Classificació final a totes les etapes",
          "content": "Un cop finalitzada l'última etapa, apareix la pestanya 'Classificació final'. Combina totes les etapes en una taula final: qui ha arribat més lluny acaba per davant de tots els eliminats abans, i dins d'una etapa decideix la classificació d'aquella etapa. Abans d'això, una nota explica que la classificació final només queda fixada després de l'última etapa.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Playoff i ronda de classificació",
          "content": "Si els participants estan igualats en punts i en cada desempat en el tall de classificació, l'àrbitre pot inserir un playoff, una etapa curta pròpia que decideix només els seients disputats; està marcat com a eliminatòria a la pestanya. En una ronda de classificació ningú queda eliminat: el joc continua després d'una derrota fins que s'han jugat totes les places.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Rànquings & Estadístiques del jugador",
      "icon": "🧮",
      "items": [
        {
          "title": "Rànquings de DWZ i Elo",
          "content": "/public/players/rankings ofereix llistes de classificació creades a partir de les llistes alemanyes importades DWZ i FIDE, filtrables per tipus de classificació, federació, estat, ciutat, club, franja d'edat i sexe. Existeixen pàgines de destinació preparades per a Alemanya, cada estat federal, dones, U8 a U25, gent gran 50+/65+ i Elo standard/rapid/blitz. Els jugadors inactius estan ocults per defecte; es poden arribar a les primeres 10.000 places (50 per pàgina).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Cercador de talent",
          "content": "El cercador de talents mostra els jugadors joves amb el major guany en el percentil del seu any de naixement durant 1, 3, 6 o 12 mesos: les corbes ascendents destaquen abans que la puntuació absoluta. Els jugadors sense prou historial de puntuació simplement no hi apareixen."
        },
        {
          "title": "Puntuació ajustada per edat (índex de talent)",
          "content": "La puntuació ajustada per edat és la puntuació d'un jugador menys la puntuació mediana de tots els nascuts el mateix any: un valor positiu vol dir més fort que un jugador típic d'aquesta edat. La llista s'ordena per percentil d'edat, de manera que els joves forts no queden enterrats sota adults més forts. S'ometen els anys de naixement amb menys de 30 jugadors amb puntuació.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Mapa percentil",
          "content": "El mapa de percentils mostra, per a cada any de naixement, la puntuació als percentils 5, 10, 25, 50, 75, 90 i 95: 'què és ser bo a la meva edat?'. Descriu els jugadors que existeixen avui i explícitament no és una previsió de com evoluciona una puntuació amb l'edat."
        },
        {
          "title": "Jugadors infravalorats",
          "content": "Aquesta llista compara la performance en tornejos d'aquesta plataforma amb la DWZ publicada: performance (puntuació mitjana dels rivals + 400 × (victòries − derrotes) / partides) menys DWZ, en un període mòbil de 12 mesos, només ritme estàndard, almenys 10 partides valorables. Les incompareixences, els descansos i els rivals sense puntuació no compten.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Rècords de fites",
          "content": "Les llistes 'els més joves a assolir 1200 / 1400 / 1600 / 1800 / 2000 / 2200' mostren qui va superar abans un llindar de puntuació. El registre només va començar el juliol de 2026, de manera que les llistes s'omplen amb el temps; les edats es calculen a partir de l'any de naixement (les fonts no inclouen la data de naixement) i qui ja era per sobre del llindar quan va començar el registre s'amaga per defecte.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "D'on provenen els números",
          "content": "Cada llista es deriva de les llistes de puntuació DWZ i FIDE importades i es recalcula després de cada importació: la DWZ cada dia que el portal de puntuació lliura dades noves, la FIDE cada mes. És una presentació no oficial; les publicacions de la Federació Alemanya d'Escacs i de la FIDE són les vàlides. Els percentils, els valors ajustats per edat i les comparacions de fites necessiten almenys 30 jugadors en un any de naixement; si no, el camp queda buit. La regió i el club provenen de la clau de club DWZ, de manera que els jugadors només FIDE no tenen regió."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Clubs & Estadístiques generals",
      "icon": "🏛️",
      "items": [
        {
          "title": "Directori del club",
          "content": "/public/clubs us permet cercar clubs per nom, codi postal o ciutat i ordenar-los per nombre de membres, DWZ mitjà, Elo mitjà o nom. Cada pàgina del club mostra el nombre de membres, les mitjanes DWZ/Elo i les millors puntuacions, un mapa d'ubicació i la llista de membres."
        },
        {
          "title": "Índex de desenvolupament juvenil",
          "content": "L'índex de desenvolupament juvenil classifica els clubs pel progrés dels joves i no per la força dels primers taulers: guany mitjà de percentil dels membres sub-25 en 12 mesos, nombre de membres sub-25, nombre de joves del 10 % superior i la puntuació mediana ajustada per edat. Només hi surten els clubs amb prou membres sub-25 actius; les xifres provenen de la llista DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Pàgina d'estadístiques",
          "content": "/public/stats resumeix totes les llistes de puntuació importades: nombre de clubs, jugadors amb DWZ i amb Elo, dos histogrames de distribució de puntuacions i els millors clubs per DWZ mitjana i per Elo mitjà."
        },
        {
          "title": "Exporta la impressió &",
          "content": "Cadascuna d'aquestes llistes es pot exportar com a JSON i té la seva pròpia vista d'impressió, útil per als informes de clubs i les aplicacions de finançament juvenil.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Més característiques per als jugadors",
      "icon": "✨",
      "items": [
        {
          "title": "Tornejos d'eliminatòria",
          "content": "Els tornejos d'eliminatòria es mostren com un quadre en arbre. Qui perd un matx queda eliminat (o passa al quadre de perdedors en la doble eliminació). Els caps de sèrie se solen fixar per puntuació. Alguns esdeveniments també inclouen un matx pel tercer lloc.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM Toingaments",
          "content": "WAM ( Mode diferenciant) divideix jugadors en grups que juguen al voltant d' ells mateixos. Cada grup té la seva pròpia taula. Alguns esdeveniments de WAM segueixen amb una fase d'estoc entre els guanyadors del grup.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Invita només registre",
          "content": "Alguns tornejos estan marcats com a només invitació. El registre només funciona mitjançant una invitació que l'organitzador us envia personalment. El torneig encara és visible públic, però no es pot registrar sense el testimoni.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Instal·leu l'aplicació i accés sense connexió",
          "content": "OpenPairing és una PWA: la podeu instal·lar com a aplicació des del navegador (icona a la barra d'adreces a l'ordinador, 'Afegeix a la pantalla d'inici' al mòbil). Les pàgines públiques dels tornejos (classificació, aparellaments, taula creuada, llista de jugadors) es poden llegir sense connexió un cop carregades.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Enllaç màgic vençut",
          "content": "Els enllaços de màgia del jugador tenen una validesa limitada. Si el vostre enllaç ja no funciona, simplement demaneu- ne una de nova del portal Eddy, s' envia immediatament per correu electrònic."
        },
        {
          "title": "Adaptat a mòbil i a impressió",
          "content": "Les pàgines públiques dels tornejos estan optimitzades per a mòbils i inclouen un full d'estil d'impressió propi, de manera que la classificació i els aparellaments s'imprimeixen nets a la sala de joc."
        },
        {
          "title": "Comparteix en lloc d' impressió",
          "content": "Abans de cada impressió apareix un diàleg 'Estalvia paper' amb l'URL en directe, un botó per copiar-lo i un codi QR: els espectadors l'escanegen amb el mòbil i veuen en directe la classificació, els aparellaments i la taula creuada, sense paper. Si de debò cal imprimir, només és un clic més. Cada pàgina impresa porta també un discret bàner 'En directe: …' amb l'URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Pàgina d'inici amb cerca i filtres",
          "content": "La pàgina d'aterratge pública inclou un ressaltat en directe, quatre peces estadístiques, recerca i filtres (formats, estat, classe) amb estat URL- sincronitzat. La barra lateral porta un canal d'activitat, enviaments de creuament, i un estri iCal/RSEL subscriptiu.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Desa els Tornaments",
          "content": "Tapeu la carta Tuvyn sobre qualsevol carta per a estalviar tornejos anònimament en una galeta (op2 slave, màx 50 IDs). Una fila de tancament els porta de tornada."
        },
        {
          "title": "Commuta el mode (Pablic eka Edita)",
          "content": "Quan esteu signats, un commutador Ey/Wrech sempre és visible, això canvia entre la vista pública i la pàgina d' edició del torneig actual. Les pàgines de torneig públiques també mostren una \"Edita\" per a propietaris i administradors.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Avís legal i privadesa",
          "content": "Legal afirma viure a /impresum i / datanschutz (Les pàgines reguladores del Pacífic). Tots dos són accessibles sense connectar-se."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Creació d' urnament",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formats de Tornament",
          "content": "OpenPairing admet set formats: sistema suís, lliga (tots contra tots), sistema suís per equips (Swiss Team), lliga per equips (RR Team), WAM (mode d'igualació vienès), eliminatòria i eliminatòria per equips. Cada format té les seves pròpies regles d'aparellament i de puntuació.",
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
          "title": "Controls de temps",
          "content": "Tria entre estàndard, Rapid i Blitz. El control del temps afecta les llistes de puntuació i els càlculs Elo apliquen.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Paràmetres bàsics",
          "content": "Definiu el nombre de rondes, el lloc, les dates, l'organitzador, l'àrbitre principal i el director del torneig. També podeu indicar si el torneig és valorable per a la FIDE i/o per a la puntuació nacional."
        },
        {
          "title": "Put públic",
          "content": "Assigna una trampa d' usuari amigable (p. ex., 'lub-chion- 2026') per a l' URL públic del torneig."
        }
      ]
    },
    {
      "id": "events",
      "title": "Esdeveniments",
      "icon": "📅",
      "items": [
        {
          "title": "Què és un esdeveniment?",
          "content": "Un esdeveniment agrupa diversos tornejos sota un paraigües (p. ex., Open + U18 + Snibles en el mateix cap de setmana, o estàndard + Blitz al mateix festival). La relació és opt-en els tornejos autònoms de l'Involute sense que un esdeveniment es comporti exactament com abans.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Esdeveniment públic Hub",
          "content": "Cada esdeveniment té la seva pròpia pàgina pública a /public/vents /[slug] amb una vista general, dates clau i una llista de tots els subturnament. Jugadors i espectadors terres en un sol lloc i salta des d'allà fins al sub-atonament dret."
        },
        {
          "title": "Ruta de navegació i barra de tornejos germans",
          "content": "Quan un torneig pertany a un esdeveniment, una quantitat de pa amb el nom de l' esdeveniment i una barra de pastilles amb els tornejos de la germana apareix sobre la pestanya Navegació Tuntin ràpidament entre subturnaraments sense reobrir el centre.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Vigilant Creu- Owner",
          "content": "Crear un torneig dins d'un esdeveniment o vincular-l'hi comprova que també sou el propietari de l'esdeveniment. Un únic helper provat (assertEventAttachable) cobreix totes les rutes (POST/PUT a /api/tournaments i el PUT específic /api/tournaments/[id]/event), de manera que un àrbitre no pot apropiar-se de l'esdeveniment d'un altre àrbitre vinculant-hi un torneig.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Gestió del jugador",
      "icon": "👥",
      "items": [
        {
          "title": "Afegint jugadors",
          "content": "Afegeix jugadors individualment amb nom, puntuació, club, ID FIDE i altres camps. O utilitzar la importació a gran volum per afegir molts jugadors alhora."
        },
        {
          "title": "Cerca del jugador",
          "content": "Cerca a la base de dades DSB i llista de puntuacions importades (FIDE o nacional) per afegir jugadors amb puntuacions correctes DWZ/Elo. Per omissió, la cerca coincideix des de l' inici del nom. Prefix amb * per cercar en qualsevol lloc del nom.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Ordenació i numeració",
          "content": "Els jugadors es poden tornar a ordenar i renumerar segons diversos criteris (p. ex. per puntuació, nom o caps de sèrie). El mode d'ordenació de la visualització és configurable: puntuació nacional, internacional, ambdues o la màxima.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Importació de massa",
          "content": "Importa llistes de reproducció des de fitxers CSV o text. El mapatge de columna és flexible.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Llistes de puntuació",
      "icon": "📊",
      "items": [
        {
          "title": "Llistes FIDE",
          "content": "Importa llistes de puntuacions oficials per a estàndards, Rapid i Blitz. Les llistes es desen en el sistema i s' usen per a cercar i assignació de reproducció.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Llistes Nacionals",
          "content": "Importa llistes de puntuacions nacionals (p. ex., DWZ). També s' usen per a cercar i assignació del jugador.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Puntuació Manteniment durant el Toünament",
      "icon": "🪜",
      "items": [
        {
          "title": "Puntuació congelada d' inici (Turnament- DWZ)",
          "content": "Quan es genera la ronda 1, el sistema desa una instantània de la DWZ i l'Elo actuals de cada jugador a ratingNationalAtStart / ratingInternationalAtStart. Els aparellaments, els desempats conformes a la FIDE i l'avaluació DSB del torneig només llegeixen aquesta instantània a partir d'aleshores, de manera que una actualització posterior de la llista de puntuacions no pot canviar retroactivament els aparellaments ni les classificacions acabades.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Refresca la llista de puntuació Mida de l' acció",
          "content": "Els campionats de club de mig any topaven abans amb un bloqueig 409 un cop començada la ronda 1. Aquest bloqueig ja no existeix: podeu actualitzar la llista DWZ / Elo a mig torneig. Només canvien les puntuacions actuals; atStart no es toca i cada actualització queda registrada com a TournamentAuditEvent (RATING_UPDATED_VIA_LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Edició manual del jugador",
          "content": "Editar el diàleg Edita el jugador també funciona a meitat de l' urnament: els valors nacionals i internacionals són editables, a l'Start també es preserva. Un indicador d' informació dins del diàleg de selecció això explícitament. Cada canvi manual s'aborda com a RAT UPDATED HomeS, finalment.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Columnes dobles i avís d'ordenació",
          "content": "La taula de jugadors mostra dues columnes Inici i actual Saratoga amb un indicador delta. Ordenació amb la puntuació actual mostra un xip d' ambre que aquest ordre no compleix FIDE. En els peus, la puntuació actual apareix en línia al costat del valor congelat tan aviat com es separa.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Regenera l' inici d' una zona Perill del Ranlah",
          "content": "Abans de la ronda 1, /players/resort funciona sense restriccions. A mig torneig l'acció requereix ara una confirmació amb l'slug (escriure el publicSlug), un fre intencionat, perquè reordenar els caps de sèrie pot alterar indirectament la distribució de taulers i colors de les rondes ja jugades. Per als formats lligats al calendari (lliga, lliga per equips, WAM, eliminatòria, eliminatòria per equips) el sistema rebutja directament l'acció amb un 409: un helper de seguretat integrat (lib/resort-policy) posa BLOCKED per defecte als tipus de torneig nous, de manera que un cas oblidat mai no pot corrompre silenciosament un quadre.",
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
      "title": "Motors de parella",
      "icon": "🔀",
      "items": [
        {
          "title": "bbParings",
          "content": "El motor d'aparellament per defecte. Implementa el sistema holandès oficial de la FIDE (Manual FIDE C.04). S'executa com a binari extern i es controla mitjançant fitxers TRF. Recomanat per a tots els tornejos valorables FIDE.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Motor alternatiu. Es pot usar com a alternativa si bbpPairings no està disponible.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Sistemas de connexió",
      "icon": "⚖️",
      "items": [
        {
          "title": "Configuració",
          "content": "A 'Desempats', a la configuració del torneig, podeu definir els criteris de desempat en l'ordre que preferiu. L'ordre determina la prioritat quan els jugadors estan empatats a punts."
        },
        {
          "title": "Lligat individualbreaks (25+)",
          "content": "Punts, Buchholz, Buchholz Cut 1, Sonneborn-Berger, puntuació progressiva, FIDE Fine, enfrontament directe, punts de matx, suma de puntuacions dels rivals, mitjana de puntuacions dels rivals, performance, punts de play-off, punts de partida + classificació, més partides amb negres, més victòries, sistema Koya, entrada manual, sistema Arranz, partides en ordre descendent, performance recursiva, performance recursiva mitjana, performance sense els 2, suma Buchholz variable, resultats dins del mateix grup de punts."
        },
        {
          "title": "Equip Lligabreaks",
          "content": "Per als tornejos de l'equip: Equip Concorda Punts, Equip Buchholz, Equip Sonne-Berger, Equip Direct En counter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Gestió de rondes",
      "icon": "🔄",
      "items": [
        {
          "title": "Crear rondes i generar aparellaments",
          "content": "Creeu rondes noves i deixeu que el motor d'aparellament generi els aparellaments automàticament. El motor té en compte els punts, l'assignació de colors i els requisits de les regles."
        },
        {
          "title": "Introduir resultats",
          "content": "Introduïu els resultats directament a la pàgina d'aparellaments: guanyen les blanques, guanyen les negres, taules, incompareixença (blanques o negres), descans (1, ½ o 0 punts), doble incompareixença o no jugada."
        },
        {
          "title": "Completar i reobrir rondes",
          "content": "Tanqueu una ronda per desbloquejar l'aparellament de la següent. Si cal, podeu reobrir una ronda acabada per corregir resultats."
        },
        {
          "title": "Regenerar els aparellaments",
          "content": "Si un aparellament és incorrecte, es pot regenerar completament. Atenció: es perdran els resultats introduïts."
        },
        {
          "title": "Aparellar automàticament els jugadors restants",
          "content": "Sistema suís: aparelleu primer alguns taulers a mà a l'editor d'aparellaments (p. ex. en una ronda creada amb 'Aparella manualment') i després feu clic a 'Aparella la resta automàticament'. Cada tauler complet es manté tal com està; el motor aparella tots els altres jugadors amb les regles habituals (parelles prohibides, protecció de club, acceleració). Es respecten els descansos sol·licitats, i el jugador que sobra rep el descans assignat per l'aparellament. Els canvis no desats es desen primer."
        },
        {
          "title": "Exclusions de ronda",
          "content": "Es poden excloure jugadors concrets de rondes determinades (p. ex. per absència). Rebran un descans o simplement no s'aparellaran.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Planificació Round",
          "content": "Programa la data i hora per a cada ronda. La planificació es mostra en la pàgina de torneig públic i en la vista general del torneig.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Modes d' entrada resultant",
      "icon": "📝",
      "items": [
        {
          "title": "Aprovació d' Arbiter",
          "content": "Els jugadors envien resultats, les crítiques i les confirma. El mode més segur per als tornejos oficials.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Les dues Confirma",
          "content": "Tots dos jugadors han de confirmar el resultat. Si els enviaments no coincideixen, es crea una reclamació perquè la resolgui l'àrbitre."
        },
        {
          "title": "Enviament directe",
          "content": "El resultat enviat s' accepta immediatament. Es poden substituir per tornejos casuals o esdeveniments interiors del club."
        },
        {
          "title": "Gestionar submissió",
          "content": "A 'Enviaments de resultats' podeu veure tots els resultats enviats, les confirmacions i les reclamacions. L'àrbitre pot resoldre directament les reclamacions."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Equip Toingaments",
      "icon": "🏅",
      "items": [
        {
          "title": "Gestió d' equips",
          "content": "Creeu equips i assigneu actors. L' ordre del tauler determina quin jugador juga en el tauler.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Aparellaments de tauler",
          "content": "En els matxs per equips, els taulers de cada aparellament d'equips s'assignen automàticament. Els resultats es registren per tauler i com a resultat de l'equip (punts de partida i punts de matx)."
        },
        {
          "title": "Puntuació de l' equip",
          "content": "La classificació per equips es pot ordenar per punts de matx (2/1/0 o 3/1/0) i per punts de partida. Hi ha desempats específics per equips (Buchholz, Sonneborn-Berger, enfrontament directe)."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Categories i premis",
      "icon": "🎖️",
      "items": [
        {
          "title": "Categories de l' any:",
          "content": "Creeu categories d'edat per a puntuacions juvenils (p. ex., U8, U10, U12). Els jugadors s'han assignat automàticament basat en el seu any de naixement.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Categories d' anyeres (en general)",
          "content": "Per a puntuacions altes (p. ex., O50, O65), podeu establir categories mínimes.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Categories de puntuació",
          "content": "Agrupa els jugadors per intervals de puntuació (p. ex., U1400, U1800) per a classificacions separades per categoria.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Categories per curs escolar",
          "content": "En tornejos escolars, agrupa els jugadors per curs escolar (p. ex., cursos 1–4 o 5–7): una categoria de curs cobreix un interval des del curs més baix fins al més alt (fins a 13). Els jugadors s'assignen segons el curs introduït per a ells (p. ex., 5, 5a, Kl. 5 o un interval com 3/4); un jugador sense un curs reconeixible no és a cap categoria de curs.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Configuració dels premis",
          "content": "Defineix premis per posició de la classificació general — l'import i com el reparteixen els empatats; la llista de premis els atorga (un torneig d'eliminació directa segons el seu quadre, un torneig de diverses fases segons la classificació final). Premis per categoria: a «Premis per categoria» cada categoria (pestanya Categories) rep el seu 1r, 2n, … premi; va als millors de la categoria a la mateixa classificació i no es reparteix (decideixen els desempats). «Premis no acumulables» (per defecte): un jugador rep un sol premi, el més alt, el premi per lloc a import igual; l'altre premi passa al jugador següent. «A unitats senceres» arrodoneix a la baixa els premis repartits i dona les unitats sobrants una a una als jugadors més ben classificats. Els tornejos per equips no atorguen premis per categoria."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Gestió de registre",
      "icon": "📋",
      "items": [
        {
          "title": "Gestionar els registres en línia",
          "content": "Sota les 'Reforçacions', podeu veure tots els registres en línia entrant. Pots aprovar-los o rebutjar-los individualment o en massa.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "S' està habilitant el registre",
          "content": "En la configuració del torneig, podeu activar i desactivar el registre en línia. Una vegada habilitat, l'enllaç del registre apareix en la pàgina de torneig públic."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Publicació",
      "icon": "🌐",
      "items": [
        {
          "title": "Publicant un Tornament",
          "content": "Useu l' opció Publica per fer visible el vostre torneig públicament. Mentre un torneig es desbloquegi, només és visible accedir als usuaris amb accés."
        },
        {
          "title": "Put públic",
          "content": "Assigna una bala llegible per a un URL net (p. ex., / públic/ tournaments/club- championing- 2026). Sense una bala, s'utilitza la identificació interna."
        },
        {
          "title": "Què es fa públic?",
          "content": "Classificació, aparellaments, taula creuada, llista de jugadors i calendari de rondes. Opcionalment també la inscripció en línia i el portal del jugador."
        },
        {
          "title": "Notificacions push per als jugadors",
          "content": "Els jugadors, pares i entrenadors poden fer servir «Avisa'm» a la pàgina pública del torneig per rebre un avís quan s'aparelli una ronda. No heu de fer res: no hi ha cap pas de publicació, les notificacions surten pocs segons després de desar la ronda. La previsualització dels aparellaments no envia res; els tornejos no publicats i les còpies de prova no envien mai res. Quan canvieu aparellaments, només els jugadors afectats reben una notificació de «canvi»; quan elimineu una ronda, els seus jugadors reben «retirats». No veieu qui segueix — les subscripcions són anònimes. Després de restaurar una còpia de seguretat, tothom s'ha de tornar a subscriure. El botó només apareix si l'operador del lloc ha configurat les notificacions push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Informes i exportacions",
      "icon": "🖨️",
      "items": [
        {
          "title": "Crosstable",
          "content": "Genera vistes creuades en la impressió amb tots els resultats. Idecial per publicar a les pàgines web del club."
        },
        {
          "title": "Estadístiques",
          "content": "Estadístiques de Torenament amb una visió general de la distribució dels resultats, el desenvolupament de la puntuació i altres mètriques."
        },
        {
          "title": "Formats d' informe personalitzats",
          "content": "Creeu i deseu disposicions de columnes personalitzades per als informes. Trieu quines columnes (nom, club, puntuació, punts, desempats, etc.) apareixen i en quin ordre.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Exportació a Excel",
          "content": "Exporta llistes de jugadors, de peus i resultats com a un fitxer Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Configuració del Kiosk (tal mostra)",
      "icon": "📺",
      "items": [
        {
          "title": "Configura la pàgina",
          "content": "A /public/kiosk/<slug>/setup hi ha un formulari públic que construeix l'URL del quiosc: caselles per a les vistes (aparellaments, classificació, darrers resultats, taula creuada, quadre d'eliminatòria, classificació per equips), rotació activada/desactivada, interval (5–600 s), títol personalitzat i URL externs per incrustar. 'Obre el quiosc' obre l'URL en una pestanya nova que podeu posar a pantalla completa.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "Paràmetres d' URL",
          "content": "La configuració resideix íntegrament als paràmetres de consulta — no cal cap fila a la base de dades. Exemple: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Podeu desar un URL per televisor (p. ex. Sala A: aparellaments + classificació; Sala B: quadre KO + iframe del patrocinador).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Entrada de resultats del jugador (submit=1)",
          "content": "En els tornejos individuals, `submit=1` activa un diàleg de cerca tàctil. Els jugadors toquen el seu nom, veuen el seu aparellament i indiquen el resultat. L'enviament arriba a /tournaments/<id>/results amb una insígnia 'Quiosc' i queda pendent de la vostra aprovació. Els tornejos per equips són de només lectura al quiosc.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Encastat pàgines externes",
          "content": "Podeu girar pàgines web arbitràries entre les vistes de torneig (spont pàgines, horaris, federacions). Estan incrustats com a ifrans frans (Mihers) alguns llocs en un bloc a través de X-Frame-Ops/CSP, que superfícies visiblement en temps d'execució."
        },
        {
          "title": "Refresca",
          "content": "El quiosc consulta les dades cada `interval` segons en segon pla. Els aparellaments i resultats nous apareixen automàticament sense haver d'actualitzar manualment."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "Exportació DWZ, TRF i SWT",
      "icon": "📤",
      "items": [
        {
          "title": "Exportació DWZ (XML Wertungsportal)",
          "content": "Exporta el torneig com a fitxer de torneig DWZ (esquema DSB_DWZ_TournamentReport 2.5) per informar al Wertungsportal de la Federació Alemanya d'Escacs (DSB). El fitxer conté totes les dades dels jugadors i les partides en el format oficial i està disponible per a tots els tipus de tornejos.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Exportació TRF",
          "content": "Exporta en format TRF (Fitxer d' informe de l' operació) per al càlcul de la puntuació FIDE. El format estàndard per als tornejos internacionals.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Exportació SWT (SwissChess, experimental)",
          "content": "Exporta el torneig com a fitxer SwissChess .SWT per continuar-lo a SwissChess o presentar-lo des d'allà: tornejos individuals i per equips de sistema suís i de lliga; un WAM es baixa com a ZIP amb un fitxer .SWT per grup, i un torneig amb diverses fases ofereix un fitxer per cada fase de sistema suís o de lliga. Els tornejos d'eliminatòria no s'exporten. L'exportació és experimental: fins ara només s'ha comprovat tornant-la a importar, encara no al mateix SwissChess. Abans de la baixada, un diàleg mostra què s'ha escurçat o omès; obre el fitxer amb SwissChess i comprova les llistes, la taula creuada i els resultats abans de confiar-hi.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Còpia de seguretat i utilitats",
      "icon": "🛠️",
      "items": [
        {
          "title": "Còpia de seguretat del Tornament",
          "content": "Creeu una còpia de seguretat completa del torneig en un fitxer. Conté tots els jugadors, rondes, aparellaments i resultats."
        },
        {
          "title": "Duplica el torneig",
          "content": "Crea una còpia d'un torneig existent amb tots els paràmetres i jugadors, però sense rondes. Ideal per a tornejos recurrents. Una còpia de prova també pot incloure les rondes i els resultats, per provar alguna cosa sense tocar l'original."
        },
        {
          "title": "Converteix el format del torneig",
          "content": "Converteix un torneig en un altre format de la seva família, individual o per equips (p. ex. suís → lliga). Abans de la ronda 1 es converteix tot el torneig. Si ja s'han jugat rondes, aquestes es conserven i la ronda següent s'aparella amb el nou sistema; una eliminatòria s'afegeix com a etapa nova després d'un límit de classificació. Les conversions no possibles (p. ex. des d'una eliminatòria o cap a WAM) es rebutgen amb una explicació i una alternativa."
        },
        {
          "title": "Divideix el Tornament",
          "content": "Divideix un torneig en múltiples tornejos p. ex., per categories o grups. És útil per als tornejos amb classes de puntuació separades.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM Toingaments",
      "icon": "🎯",
      "items": [
        {
          "title": "Assignació de grup",
          "content": "En el mode WAM primer divideixes el camp en grups. El diàleg 'Assign grups' ofereix serpine, seqüencial i distribució aleatòria. Les mides de grup s'agrupen automàticament.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Desenvolupament",
          "content": "Un WAM es juga per fases: assignació de grups → lligues dins dels grups (tot el calendari alhora) → opcionalment una fase d'eliminatòries → classificació final. Les eliminatòries són una fase pròpia, amb els seus aparellaments, resultats i pestanya de classificació."
        },
        {
          "title": "Resultats dels grups",
          "content": "Cada grup té la seva pròpia classificació amb punts i desempats. La pàgina pública del torneig mostra totes les taules de grup una al costat de l'altra, i la classificació final les combina segons les regles configurades."
        },
        {
          "title": "Focout fase en WAM",
          "content": "Quan s'hagin jugat les rondes de grup, convertiu el WAM en eliminatòria des de la visió general; les rondes de grup encara no jugades s'esborren després de confirmar-ho. De cada grup passa el mateix nombre de jugadors (com a màxim els jugadors actius del grup més petit), primer els guanyadors de grup i creuats entre grups: amb dos grups, A1 juga contra B2 i B1 contra A2. Amb un nombre parell de grups, dos jugadors del mateix grup mai no es troben a la primera ronda eliminatòria; amb un nombre senar, sí que pot passar. El quadre s'aparella com qualsevol eliminatòria (eliminació simple o doble); els jugadors que no passen es classifiquen a la classificació final segons la seva posició al grup."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Tornejos d'eliminatòria",
      "icon": "🥇",
      "items": [
        {
          "title": "Caps de sèrie i generació del quadre",
          "content": "En un torneig d'eliminatòria trieu el mètode de caps de sèrie (per puntuació, aleatori o manual). A partir d'aquí es genera el quadre; si el nombre de participants no és una potència de dos, els descansos es col·loquen a la ronda 1. També s'admet l'eliminatòria per equips (KNOCKOUT_TEAM).",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Avançament",
          "content": "Després de cada ronda, els guanyadors passen automàticament a la ronda següent del quadre. En l'eliminatòria per equips, el resultat de l'equip (suma de taulers o punts de matx, segons la configuració) determina qui passa."
        },
        {
          "title": "Matx pel tercer lloc",
          "content": "Un joc de tercer lloc entre els semifinals es poden habilitar. S'aplica a paral·lel amb el final i compta en la classificació final.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Col·laboradors i permisos",
      "icon": "🤝",
      "items": [
        {
          "title": "Col· laboració",
          "content": "Podeu convidar altres àrbitres com a col·laboradors del vostre torneig. La pantalla de configuració mostra la llista de col·laboradors amb insígnies de rol. La cerca està paginada, de manera que es pot trobar qualsevol àrbitre fins i tot en federacions grans.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Autorització FULL",
          "content": "Amb el permís FULL un col·laborador pot fer tot el que puguis: canviar les preferències del torneig, configurar les capes, invitar a més col·laboradors.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Permís OPERACIÓ",
          "content": "OPERATIONS permet a un col·laborador portar el torneig en directe (generar rondes, introduir resultats, afegir jugadors, gestionar inscripcions, fer el registre d'arribada) sense canviar la configuració bàsica del torneig. Ideal per als àrbitres adjunts el dia de joc.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Importa i actualitza des d’un fitxer SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "Quin fitxer?",
          "content": "El fitxer del torneig (.SWT) tal com el desa SwissChess a la carpeta del torneig, no el fitxer .SWK, .TMP o .BAK. Una còpia de ronda (.R01, .R02, …) funciona si es reanomena a .SWT. Tornejos suïssos i de lliga individuals, suïssos i de lliga per equips; sense fitxers d’eliminatòria; com a màxim 2 MiB. Es coneixen els fitxers de SwissChess 8; un fitxer amb un altre format es rebutja amb una explicació (què s’ha trobat, on — ronda, taulell, jugador —, quin fitxer s’espera i què cal fer), mai no s’interpreta malament.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Actualitzar un torneig des del seu fitxer",
          "content": "Si dirigiu el torneig a SwissChess, pugeu el seu fitxer .SWT després de cada aparellament o introducció de resultats amb “Actualitza des de SWT” (resum del torneig o a sobre dels aparellaments): el torneig esdevé el mirall del fitxer. Abans que s’escrigui res, el diàleg mostra cada canvi — jugadors reconeguts, afegits, eliminats, retirats, rondes i resultats canviats. Els jugadors s’associen un per un: ID FIDE, ID de persona DSB (PKZ), ZPS i número de soci, nom amb data de naixement, nom únic — mai endevinant. Els jugadors reconeguts conserven el vincle de perfil, el check-in i la inscripció; la configuració del torneig (nom, desempats, visibilitat, esdeveniment) es conserva. Primer es desa una còpia de seguretat “Abans de l’actualització SWT” que ho recupera tot.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Quan l’actualització es rebutja o demana confirmació",
          "content": "Rebutjat (no canvia res, el missatge indica les files): dos jugadors amb el mateix nom i sense ID FIDE, PKZ ni data de naixement, un mateix ID dues vegades, dos equips amb el mateix nom, un fitxer d’un altre tipus (individual en lloc d’equips, un altre nombre de taulells), un torneig d’eliminatòria, WAM o de diverses fases. Amb confirmació (una sola vegada): la primera actualització d’un torneig no creat des del fitxer, un torneig acabat, un fitxer en què es reconeixen pocs jugadors, un fitxer més antic que el que s’ha introduït aquí i l’eliminació de jugadors amb un compte, una inscripció o un check-in. Consell: doneu als jugadors un ID FIDE, un PKZ o una data de naixement a SwissChess — així cada pujada els reconeix amb seguretat.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Creeu Tornament des del TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Importació FIDE TRF",
          "content": "El diàleg d'importació TRF us permet crear un torneig complet a partir d'un fitxer TRF de la FIDE (Tournament Report File), amb jugadors, rondes, aparellaments i resultats. És útil per continuar un torneig començat amb una altra eina o per importar un torneig d'arxiu per analitzar-lo. Els fitxers SwissChess .SWT també es poden importar directament amb \"Importar SWT\" a la pàgina de tornejos: tornejos individuals i per equips de sistema suís i de lliga (un fitxer de grup WAM s'importa com a lliga), sense fitxers d'eliminatòria; la configuració de desempats no es pren del fitxer, i la puntuació per equips es llegeix del fitxer quan hi consta i, si no, s'apliquen punts de matx 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Estat referenciat des de les columnes",
          "content": "Els tornejos importats ara reben l' estat correcte en lloc de \"SETUP\": totes les rondes escoltades Manveen COMPleted, alguns Manveen en PRORES, cap SETUP. Si un torneig acabat no té data final, es completa des de la data d' inici de la data d' inici, en cas contrari, TRF- import- import va acabar els esdeveniments en silenci desapareixerà del aterratge públic.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Format de data alemanya (DD.MM. YYYY)",
          "content": "L' importador ara també reconeix el format dDL.MM.YYYY' usat pels suïssos en els seus fitxers TRF no només les dates ISO.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Perfil públic d'àrbitre",
      "icon": "🪪",
      "items": [
        {
          "title": "Pàgina de perfil /public/arbiters /...",
          "content": "Opcionalment podeu crear un perfil públic d'àrbitre: llista filtrable i paginada dels tornejos que heu dirigit, estadístiques, imatge pròpia i enllaços a xarxes socials. La visibilitat és privada per defecte; l'activeu expressament des de /account/profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Recepció TRF Àlies",
          "content": "TRIAF importa col·lecciona noms principals com a entrades d'Arbiteralias Regina cada variant casing. Diu que els àlies del teu perfil i que tots els tornejos coincidents són agregats sota la teva identitat.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Pàgines Stub pels noms sense dics",
          "content": "Els àlies no confirmats encara tenen una pàgina pública lleuger amb una 'Claim perfilA, per tant el sistema es manté navegant fins i tot abans de que els perfils siguin posats activament."
        },
        {
          "title": "Arranjament del perfil (/ profile/ profile)",
          "content": "/ compte/ profilea és a on representes la visibilitat, la visibilitat, la identitat, la marca, el color de l' accent), els enllaços socials i la llista de les teves ArbiterAlies. Les marques són una superfície única de conflictes de gràcia com a línia de 409."
        },
        {
          "title": "API públiques i canals de dades",
          "content": "Cada àrbitre exposa API públiques (tornejos, estadístiques) i canals iCal i RSS, a punt per incrustar en webs de clubs o subscriure-s'hi des de calendaris.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Zona perillosa (restablir i esborrar)",
      "icon": "💣",
      "items": [
        {
          "title": "Qui pot fer el què",
          "content": "Reiniciar i esborrar seu a la part inferior de la pàgina / edició i són visibles només per als col·laboradors de la pàgina web LULL no els pot disparar. Les dues accions requereixen escriure exactament la bala; el servidor torna a comprovar la bala abans de silenciar.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Reinicia: deixa la reproducció",
          "content": "El restabliment fa primer una còpia de seguretat automàtica i després elimina, en una transacció, totes les rondes (amb els aparellaments, aparellaments de tauler, exclusions i enviaments de resultats en cascada), les parelles prohibides, les inscripcions, els registres d'arribada i els testimonis d'enllaç màgic. Es conserven jugadors, equips, membres i totes les taules de configuració. L'estat torna a SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Esborra: esborra- ho tot",
          "content": "L'eliminació esborra completament el torneig. Abans de poder confirmar-ho heu de baixar una còpia de seguretat JSON: TournamentBackup depèn del torneig i, si no, s'esborraria en cascada amb ell. El diàleg mostra un resum concret de l'impacte ('s'eliminaran 7 rondes, 224 partides, 64 jugadors').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Avís de sortida automàtica",
          "content": "Si està deshabilitada l' auto- còpia de seguretat, el diàleg Reinicia el crida explícitament a que es pugui procedir, però l' elecció és conscient."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Tornejos de diverses etapes: Construcció de la canalització",
      "icon": "🔗",
      "items": [
        {
          "title": "Què és una etapa?",
          "content": "Un torneig pot constar de diverses etapes consecutives, per exemple una classificatòria de sistema suís seguida d'una final d'eliminatòria. Continua sent un sol torneig amb una sola adreça pública; les rondes, els aparellaments i les classificacions pertanyen a la seva etapa. Els tornejos clàssics no es veuen afectats: internament tenen exactament una etapa. Es poden tenir fins a vuit etapes.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Creació de la canalització a l'assistent",
          "content": "El pas de tipus de l'assistent ofereix una targeta 'Multietapa'. Aleshores apareix el creador d'etapes: una targeta per etapa amb nom, sistema, nombre de rondes i un bloc de configuració plegable, que es poden reordenar arrossegant. Totes les targetes excepte l'última porten una franja de transició; l'última porta la insígnia de classificació final.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Plantilles",
          "content": "Tres plantilles omplen el creador amb un sol clic: 'Classificatòria + final' (sistema suís com a classificatòria i després una eliminatòria), 'Grups + eliminatòria' (lligues en grups; els primers de cada grup passen a una eliminatòria) i 'Torneig de classificació' (sistema suís i després un quadre que decideix totes les posicions). Tot es manté editable després.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Auxiliar de suggeriments",
          "content": "Introduïu el nombre previst de jugadors o equips (opcionalment, les rondes disponibles com a límit) i l'assistent proposa divisions adequades, p. ex. 'x rondes de sistema suís, després una eliminatòria amb els n primers'. 'Aplica' converteix el suggeriment en etapes; 'Amaga' el descarta."
        },
        {
          "title": "Sistemes per etapa",
          "content": "Disponibles per fase: sistema suís, lliga (opcionalment dividida en 2 a 26 grups, opcionalment a doble volta), eliminatòria, quadre de classificació, i les variants per equips: suís per equips, lliga per equips i eliminatòria per equips. Regles: les fases per equips i individuals no poden anar una darrere l'altra directament, un quadre de classificació no pot ser la primera fase i ara com ara només és individual. El WAM no s'ofereix aquí: un torneig WAM obté la seva fase eliminatòria convertint-lo en eliminatòria un cop jugades les rondes de grup (vegeu Tornejos WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Regla de transició per etapa",
          "content": "Totes les fases excepte l'última necessiten una regla de transició: quants passen ('top K', com a mínim 2, o 'top K per grup', com a mínim 1 per grup) i com se situen a la fase següent — 'mantenir la posició', 'creuar grups (serp)', 'mapa de caps de sèrie fix' o 'manual en tancar'. Una fase dividida en grups ha d'usar 'top K per grup'. Una fase eliminatòria accepta qualsevol nombre de classificats: els primers caps de sèrie reben exempcions fins a la potència de dos següent. Només un quadre de classificació configurat com a 'rebutjar i informar' necessita una potència de dos — excepte amb la regla d'empat 'passen tots els empatats'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "La seqüència d'etapes es bloqueja quan existeix la ronda 1",
          "content": "Les etapes es poden crear, reordenar i suprimir mentre el torneig està configurat i no s'ha generat cap ronda; després d'això, la canonada està bloquejada. El sistema d'aparellament d'una etapa és immutable en qualsevol cas i l'última etapa restant no es pot suprimir. El constructor valida contínuament i marca els problemes a la targeta que els provoca.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Tornejos de diverses etapes: Transicions & Classificació final",
      "icon": "🏁",
      "items": [
        {
          "title": "Indicador d'etapes",
          "content": "La pàgina d'aparellaments mostra un stepper amb cada etapa, el seu estat (pendent, actiu, completat), el nombre de rondes jugades i una insígnia de playoffs si escau. Les rondes només es generen en l'etapa activa; els controls de generació estan ocults a les pestanyes de les altres etapes."
        },
        {
          "title": "Confirmar els classificats",
          "content": "Un cop jugada una etapa, apareix 'Tanca l'etapa → revisa els classificats'. El diàleg mostra la taula amb el límit de classificació, els classificats i els eliminats, el desempat que ha decidit i els caps de sèrie de l'etapa següent o el quadre de la primera ronda. Només després de 'Confirma els classificats' es pot generar la ronda següent. Si la classificació canvia mentrestant, la previsualització es torna a carregar i s'ha de confirmar de nou.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Empats al límit de classificació",
          "content": "Tres regles configurables: 'decideix el desempat' (per defecte; si tots els desempats també són iguals, trieu vosaltres els classificats), 'play-off' (s'insereix una etapa de play-off) i 'passen tots els participants empatats' (el quadre es completa amb descansos fins a la potència de dos següent). Els participants retirats mai no passen; pugen els següents participants actius i el diàleg ho indica.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Etapes de playoffs",
          "content": "Un play-off entre exactament dos participants es genera com a etapa d'eliminatòria i, per tant, si acaba en taules entra a la cadena de desempat d'eliminatòria configurada; tres o més participants juguen una sola lliga. Els classificats que ja estan decidits s'inscriuen immediatament a l'etapa següent i els guanyadors del play-off s'hi afegeixen després. Si diversos grups estan empatats alhora al seu propi límit, només és possible la selecció manual; els play-offs per equips funcionen amb exactament dos equips.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Selecció manual, reobertura, pista d'auditoria",
          "content": "També podeu establir els qualificadors a mà al diàleg; una selecció que es desviï de l'ordre calculat es confirma una vegada més i es registra amb el vostre nom. \"Reobert stage\" desfà un tancament: els classificats confirmats són descartats i la següent etapa perd la seva llista. Això només funciona mentre la següent etapa (o un playoff inserit) encara no té rondes. Ambdues accions apareixen al registre d'activitats com a \"etapa tancada\" / \"etapa reoberta\".",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Ronda de col·locació",
          "content": "Un quadre de classificació decideix totes les posicions i no només el guanyador: els perdedors continuen jugant per les posicions inferiors, les rondes s'anomenen 'ronda de classificació n' i els matxs individuals 'matx pel lloc 5'. Necessita un nombre de participants que sigui potència de dos; al creador trieu entre 'completa amb descansos' i 'rebutja i informa'. Els descansos van als primers caps de sèrie."
        },
        {
          "title": "Vistes d'etapa, classificació final i exportacions",
          "content": "La pàgina pública del torneig, els aparellaments i la taula creuada guanyen una pestanya d'etapa; una fase eliminatòria mostra el suport en lloc d'una taula creuada. Quan s'ha completat l'última etapa, la pestanya \"Rànquing final\" fusiona totes les etapes: qui hagi aconseguit més classificacions per davant de tots els eliminats abans. L'exportació d'Excel escriu un full per etapa més un full general (amb un bàner de classificació parcial mentre el torneig encara està en marxa). El TRF16 només pot portar una etapa per fitxer, de manera que la visió general del torneig mostra un botó de TRF per etapa exportable (només les etapes suïsses i de ronda, sense eliminatòries, col·locacions o eliminatòries). L'exportació DWZ, en canvi, cobreix tot el torneig en totes les etapes.",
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
      "title": "Variants eliminatòries: Doble eliminació & Desempat",
      "icon": "🌳",
      "items": [
        {
          "title": "Eliminació simple i doble",
          "content": "A 'Configuració de l'eliminatòria' trieu el format del quadre: eliminació simple o doble. En la doble eliminació, qui perd al quadre de guanyadors passa al quadre de perdedors i només queda eliminat després d'una segona derrota; els perdedors d'una ronda de guanyadors s'enfronten als guanyadors de la ronda de perdedors corresponent, de manera que no hi ha cap revenja immediata. La doble eliminació encara no està disponible per a eliminatòries per equips: la configuració es pot desar, però la generació de la ronda 1 es rebutja.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Modalitat de gran final",
          "content": "Només en doble eliminació: amb 'final única (sense repetició)', el guanyador de la gran final guanya el torneig encara que vingui del quadre de perdedors. Amb 'final repetida (doble final justa)' es programa una única partida de repetició si el jugador del quadre de perdedors guanya la primera gran final; aleshores tots dos tenen exactament una derrota. Una gran final en taules s'ha de decidir sempre manualment.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Política de desempat per a partits empatats",
          "content": "Quatre modes: 'manual' (l'àrbitre tria el guanyador), 'només Armageddon', 'desempat blitz → Armageddon' i la 'cadena FIDE: ràpid → blitz → Armageddon'. Les fases de ràpid i blitz són de dues partides cadascuna; l'Armageddon és d'una. L'Armageddon és asimètric: les blanques han de guanyar i unes taules compten com a victòria de les negres; per això la cadena sempre s'acaba aquí. Els ritmes de joc de ràpid, blitz i Armageddon (blanques/negres) es configuren al costat.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Com passa una ronda de desempat",
          "content": "Quan genereu la següent ronda, el sistema crea una ronda de desempat separada només per als partits empatats, que conté només els aparellaments afectats i s'etiqueta amb la seva etapa (playoff ràpid, eliminatòria blitz, armagedon). Juga aquesta ronda i torna a generar la següent. Per als equips, la repetició ràpida i blitz de tots els taulers mentre Armageddon és només el tauler 1, amb les probabilitats d'empat per a l'equip visitant."
        },
        {
          "title": "Resolució manual de partits empatats",
          "content": "En mode 'manual' (o quan s'esgota la cadena) el sistema indica que almenys un matx ha acabat en empat. El diàleg 'Resol els matxs empatats' us permet triar un guanyador per matx i generar a partir d'aquí la ronda següent. La decisió queda auditada i es pot sobreescriure tornant a triar."
        },
        {
          "title": "Què es bloqueja després de la ronda 1",
          "content": "Tan bon punt s'aparella la ronda 1, el format del quadre, les partides per matx i el mètode de caps de sèrie queden bloquejats (HTTP 409); la regla de desempat i els seus ritmes de joc continuen sent editables. L'editor manual de caps de sèrie (arrossegar i deixar anar) només està disponible per a eliminatòries individuals amb el mètode 'manual' i abans de la primera ronda. Dins d'una seqüència d'etapes, una etapa d'eliminatòria rep els caps de sèrie dels seus classificats de la transició, de manera que el mètode de caps de sèrie del torneig no s'hi aplica.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Vistes i etiquetes rodones",
          "content": "A la pàgina d'aparellaments podeu canviar entre l'arbre del quadre i la llista de rondes; en la doble eliminació, el quadre de guanyadors, el de perdedors i la gran final es mostren per separat. El quadre públic és a /public/tournaments/<slug>/bracket. Els noms de ronda es deriven automàticament: final, semifinal, quarts de final, si no 'ronda de 16/32/…', a més de 'perdedors R n', 'gran final', 'gran final (repetició)' i 'matx pel 3r lloc'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: llista, previsualització del fitxer d'informe &",
      "icon": "🧾",
      "items": [
        {
          "title": "D'on prové la llista DWZ",
          "content": "La llista DWZ no es penja, sinó que es sincronitza automàticament mitjançant la interfície REST del portal de classificació de la federació alemanya. A les /rating-lists apareix la llista DWZ amb el seu període de validesa, el nombre de jugadors i la data d'importació; els botons de pujada i de tornada a sincronitzar només s'apliquen a les llistes FIDE.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Sincronització diària",
          "content": "La sincronització DWZ s'executa cada dia a les 03:00 i a l'inici del servidor si la llista existent té més de set dies. Si les dades del portal de classificació no han canviat des de l'última importació, la importació s'omet: una llista que sembla \"no actualitzada\" sol ser correcta en lloc de trencar-se. Una reimportació forçada només està disponible mitjançant l'activador del treball d'administració. Cada execució produeix una entrada de treball; Les importacions DWZ i FIDE es bloquegen mútuament, de manera que el servidor mai no duu a terme dues importacions grans alhora.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Vista prèvia de DWZ dins d'un torneig",
          "content": "La columna 'Previsió DWZ' estima la nova DWZ després de cada ronda segons el reglament de puntuació alemany (coeficient de desenvolupament amb acceleració juvenil per sota de 20 anys i fre per sota de DWZ 1300 amb un resultat negatiu). S'ignoren les incompareixences i els descansos. Els jugadors sense puntuació només obtenen una primera DWZ després d'almenys cinc partides contra rivals amb puntuació. La base és la puntuació congelada a l'inici del torneig. La previsió és explícitament no oficial: l'avaluació de la federació és la vàlida.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "L'índex DWZ és important",
          "content": "Una DWZ es mostra com a 'puntuació - índex' (p. ex. 1900 - 65). L'índex limita quant pot variar una puntuació i prové automàticament de la llista DWZ. Per a un jugador introduït a mà sense índex, la previsió fa servir el límit dels jugadors consolidats en lloc del límit molt estret dels principiants. Una DWZ de 0 vol dir 'sense puntuació nacional': els federats sense DWZ apareixen així a la llista."
        },
        {
          "title": "Elaboració del fitxer d'informe DWZ",
          "content": "'Exporta DWZ', a la visió general del torneig, genera el fitxer XML per al portal de puntuació (esquema DSB_DWZ_TournamentReport 2.5) per a tots els tipus de torneig. Només s'hi inclouen les rondes acabades; s'exclouen les rondes de desempat d'eliminatòria (ràpid, blitz, Armageddon), mentre que les etapes de play-off sí que s'hi inclouen. Els esdeveniments per equips es comuniquen tauler per tauler com a partides individuals. L'identificador del torneig es manté estable entre exportacions repetides perquè les correccions es puguin fer correspondre.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "El que requereix l'exportació",
          "content": "Si falten dades obligatòries, l'exportació s'avorta amb una llista concreta de defectes en comptes de produir un fitxer inutilitzable: lloc, control horari, data d'inici, un nombre vàlid de rondes, almenys dos participants, almenys un joc de classificació, més un any de naixement i un rang de sortida únic per a cada jugador. El missatge indica els noms dels jugadors en qüestió: ompliu les dades i torneu a exportar.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Cerca de jugadors federats públics",
          "content": "La cerca a la llista DWZ també funciona sense iniciar sessió (autoregistre, cerca de jugadors): almenys dos caràcters, limitat a 30 sol·licituds per IP per minut. Un jugador federat té un registre per club; l'actiu és autoritzat i determina el club que es mostra."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Assistent & Mode expert",
      "icon": "🧭",
      "items": [
        {
          "title": "Assistent guiat",
          "content": "Els nous tornejos es creen a /tournaments/new en cinc passos: tipus, conceptes bàsics, format de rondes &, puntuació &, revisió & crear. Si escolliu la targeta \"Multi-etapa\" al pas de tipus, s'afegeix el pas del canal d'etapa. El pas de revisió mostra exactament què es desarà.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Suggeriment de rondes",
          "content": "Introduïu el nombre previst de jugadors i l'assistent suggereix un recompte de rondes (per exemple, 5 rondes fins a 8 jugadors, 7 fins a 32, 9 fins a 64). La xifra és d'assessorament i no s'emmagatzema. Per als tornejos de rondes i eliminatòries, el recompte de rondes es deriva de la llista de jugadors."
        },
        {
          "title": "Mode expert",
          "content": "\"Canvia al mode expert\" obre /torneigs/nou/expert amb el mateix formulari que la configuració del torneig: cada pestanya d'una pantalla, sense orientació pas a pas. Desa pel mateix camí, de manera que el resultat és idèntic.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Transmissió del joc en directe",
      "icon": "🎥",
      "items": [
        {
          "title": "Tres tipus de fonts",
          "content": "A la pestanya 'Retransmissió' configureu una font en directe: 'URL PGN' (un fitxer PGN actualitzat contínuament, tal com el publiquen DGT LiveChess, LiveChess Cloud o les retransmissions de Lichess), 'Pujada PGN' (un fitxer de fins a 2 MB; tornar-lo a pujar substitueix les partides anteriors) o 'DGT LiveChess' (connexió directa amb el servidor LiveChess de la xarxa de la sala, amb un botó 'prova la connexió'). L'interval de consulta és configurable.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relé per a instal·lacions al núvol",
          "content": "Si OpenPairing s'executa al núvol, no pot accedir a la xarxa de la sala. En aquest cas, executeu l'script de relleu inclòs (scripts/broadcast-relay.ts) a l'ordinador del torneig amb l'adreça de LiveChess, l'URL d'ingesta i el testimoni que es mostra en crear la font; l'script envia les partides cap a fora.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Assignar partides als aparellaments",
          "content": "Les partides s'assignen als aparellaments en aquest ordre: una assignació manual, després el número de tauler del PGN (amb un desplaçament configurable) i finalment la coincidència de noms. Si continua sent ambigu, la partida es marca com a no assignada i mai no s'endevina: l'assigneu vosaltres al diàleg.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Resultats de l'emissió",
          "content": "Opcionalment, l'emissió pot suggerir resultats. Els suggeriments arriben a la mateixa cua que els enviaments dels jugadors i mai s'apliquen automàticament; l'aprovació et queda.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Pàgina pública de partides",
          "content": "Els espectadors segueixen els taulers a /public/tournaments/<slug>/games: diagrama, rellotges, resultat i un visor per recórrer les jugades; les partides en directe surten primer i la pàgina s'actualitza sola. Es pot baixar el PGN d'una ronda o de tot el torneig. Les partides de Chess960 s'interpreten correctament.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Imatges, Fotos & Torneig Text",
      "icon": "🖼️",
      "items": [
        {
          "title": "Galeria de fotos del bàner &",
          "content": "La pestanya \"Mitjans\" és on pengeu un bàner per a la part superior de la pàgina pública del torneig i fins a 20 fotos de la galeria (5 MB cadascuna, JPEG/PNG/WebP; es redimensionen al costat del servidor i s'emmagatzemen com a WebP). Reordena'ls arrossegant; els subtítols són opcionals.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Aprovació de les fotos dels jugadors",
          "content": "Els jugadors poden aportar les seves pròpies fotos a través del portal. Només apareixen després de la vostra aprovació a \"En espera d'aprovació\"; només les imatges de la galeria aprovades són públiques. Els subtítols es despullen del costat del servidor HTML.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Descripció del torneig",
          "content": "La pestanya \"Descripció\" conté un editor de text enriquit (títols, llistes, cites, enllaços, taules) per al text del torneig de forma lliure que es mostra a la pàgina pública. El text es pot mantenir tant en alemany com en anglès."
        },
        {
          "title": "Importació d'un anunci existent",
          "content": "En lloc de tornar a escriure, pengeu un anunci existent com a.docx,.odt,.pdf o.rtf (màx. 10 MB). El text es converteix i es manté editable a l'editor; les imatges no es transmeten. Comproveu-ho abans de desar: la importació substitueix el text actual.",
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
      "title": "Registre d'activitats & Conflictes de resultats",
      "icon": "📜",
      "items": [
        {
          "title": "Història del torneig",
          "content": "La pestanya \"Activitat\" registra tots els canvis al torneig, des de la generació d'aparellaments fins a les correccions de resultats fins al tancament d'una etapa. Filtreu per gravetat (informació, avís, crític), actor (àrbitre, sistema, jugador del portal), entitat i interval de temps; cada entrada s'expandeix en una comparació abans/després. El propietari pot exportar el registre com a CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Història pública",
          "content": "Un subconjunt dels esdeveniments també apareix a /public/tournaments/<slug>/activity. Els camps personals (correu electrònic, telèfon, data de naixement, adreça, membres i números FIDE) s'eliminen i els esdeveniments interns es mantenen completament privats.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Conflictes de resultats",
          "content": "Quan un jugador desafia un resultat confirmat, es crea una disputa. /tournaments/<id>/disputes enumera tots els casos amb ronda, jugadors, resultat reclamat, motiu i estat (pendent, resolt, rebutjat). Actualment, la pàgina no està enllaçada des de la pestanya i s'obre mitjançant la seva adreça. La resolució d'una disputa pot comportar un resultat corregit: es torna a escriure a l'aparellament, al resultat del tauler i a la puntuació de la ronda, i s'auditoria.",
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
      "title": "Còpies de seguretat, restauració & Importació",
      "icon": "💾",
      "items": [
        {
          "title": "Punts de restauració automàtica",
          "content": "Abans d'operacions arriscades, el sistema fa una còpia de seguretat per si mateix. L'activador es mostra al costat de: generació d'aparellament, aparellament regenerat, aparellament editat, anul·lació de resultats, supressió de rondes, importació massiva de jugadors, conversió de tipus, abans de la restauració, a més de \"manual\" per als punts que creeu vosaltres mateixos.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Restauració i descàrrega",
          "content": "A la pestanya \"Còpies de seguretat\" es pot descarregar, esborrar o restaurar cada punt. La restauració substitueix totes les dades actuals del torneig per les dades de la còpia de seguretat; el diàleg indica que això no es pot desfer i primer es pren automàticament un punt \"abans de restaurar\"."
        },
        {
          "title": "Creació d'un torneig a partir d'un fitxer de còpia de seguretat",
          "content": "La llista de tornejos ofereix \"Importa una còpia de seguretat\": un fitxer de còpia de seguretat JSON es converteix en un torneig nou, útil per fer-se càrrec d'un torneig des d'una altra instal·lació o tornar a llegir un esdeveniment arxivat.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Importació des d'una URL TRF",
          "content": "\"Importa des de l'URL\" obté un fitxer FIDE TRF directament des d'una adreça pública (per exemple, una exportació de Lichess Swiss TRF o un enllaç produït per SwissChess, JaVaFo o bbpPairings) i crea un nou torneig amb jugadors, rondes i resultats. Només s'accepten fitxers TRF; les adreces internes estan bloquejades i la mida i la durada estan limitades.",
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
          "title": "Habilitant-lo i escollint el mode",
          "content": "L'interruptor 'Chess960 (Fischer Random)' fa que cada partida comenci des d'una posició sortejada; l'aparellament, els colors i la puntuació no canvien. El mode de posició decideix cada quan se sorteja una posició nova: una per a tot el torneig, una per ronda (l'opció habitual) o una per partida/tauler.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Números de posició",
          "content": "Les posicions s'identifiquen pel número de Scharnagl del 0 al 959; el número 518 és la posició inicial clàssica. Per al mode 'una posició per a tot el torneig' podeu fixar un número; si deixeu el camp buit, se sorteja aleatòriament quan es genera la ronda 1."
        },
        {
          "title": "Canviar i tornar a sortejar",
          "content": "'Canvia la posició' us permet fixar un altre número per a una ronda o una sola partida, introduir un FEN de Chess960 vàlid, tornar a sortejar o tornar a sortejar totes les partides d'una ronda; el FEN es pot copiar per a taulers i pantalles. L'interruptor Chess960 es bloqueja un cop aparellada la ronda 1; les posicions per ronda continuen sent modificables.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Més eines per al Dia del Torneig",
      "icon": "🧰",
      "items": [
        {
          "title": "Lectura de tornejos d'altres àrbitres",
          "content": "Com a àrbitre, podeu llegir tots els tornejos a la plataforma: visió general, jugadors, equips, aparellaments, classificacions, informes i la configuració com a superfície només de visualització, a més de les exportacions de dades TRF, DWZ i Excel. Les àrees amb dades personals o sensibles romanen amagades: registre d'activitats, llista de col·laboradors, còpies de seguretat, registres, registres, mitjans i disputes. No pots canviar res, això requereix la propietat o la col·laboració.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Tauler de registre d'entrada & QR",
          "content": "Quan el registre d'arribada està activat, el tauler compta els jugadors registrats, pendents i totals i mostra el mètode de cada registre. 'Escaneja el codi QR' registra els jugadors amb la càmera (els codis estan signats i es verifiquen al servidor). 'Marca els absents com a inactius' marca d'un sol cop com a inactius tots els jugadors que no han registrat l'arribada, de manera que no s'aparellen.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Llista de comprovació prèvia a l'aparellament",
          "content": "A la pàgina d'aparellaments, \"Llista de comprovació\" obre una visió general per jugador amb la puntuació, l'historial de colors de totes les rondes, els oponents anteriors, incloses les seves puntuacions, i l'estat de flotació (flotant amunt o avall). Aquesta és la comprovació clàssica abans de publicar un aparellament.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Emplenament automàtic de la programació",
          "content": "A la pestanya \"Programació\", \"Emplenament automàtic\" deriva la data de cada ronda de la data d'inici, l'hora d'inici i l'interval (diàriament, cada 2 dies, setmanalment o un nombre d'hores gratuïtes). Les dates individuals es poden sobreescriure després; \"Esborra\" restableix tot."
        },
        {
          "title": "Trasllat de jugadors a un torneig de germans",
          "content": "Si algú s'ha inscrit a la secció equivocada, 'Mou' el trasllada a un altre torneig del mateix esdeveniment. Això només funciona mentre cap dels dos tornejos no ha començat cap ronda; el número inicial, l'assignació de tauler i la puntuació inicial congelada es recalculen al torneig de destinació, i el trasllat queda auditat.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Comprovacions prèvies a la ronda 1 i ajudes d'UX",
      "icon": "⚠️",
      "items": [
        {
          "title": "Avís d' ordenació abans de la ronda 1",
          "content": "Abans d'aparellar la ronda 1, el sistema comprova si els participants estan ordenats per puntuació (i, en equips, si l'ordre de taulers és correcte). Si no ho estan, un avís llista els jugadors o taulers afectats i també sona una notificació, perquè l'avís no es perdi si no es veu el diàleg. Podeu aparellar igualment o corregir primer l'ordre.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Ajuda en línia a l' arranjament",
          "content": "Les pantalles de configuració per a les cordacions, categories i premis porten breus explicacions en línia de cada terme. Les opcions no usades ja no requereixen tornar a girar al manual.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Lligatbreaks amb dos decimals",
          "content": "Els valors de la corba d'break es mostren consistentment amb dos llocs decimals (p. ex., 1250 en comptes de 12. 5). Això evita la confusió amb punts i coincideix amb la sortida de l' informe d' estil DSB."
        },
        {
          "title": "Invita només registre",
          "content": "En un torneig podeu marcar l' esdeveniment com a només invitació. El sistema genera un testimoni de registre secreta; la pàgina de registre només es pot accedir a través de l' URL del testimoni. El torneig és visible públicament però la participació està controlada.",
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
      "title": "Resum del plafó d' administració",
      "icon": "🛡️",
      "items": [
        {
          "title": "Accés via / admin",
          "content": "Els usuaris amb el rol ADMIN o SUPER_ADMIN tenen una secció dedicada a /admin amb tres pestanyes: Treballs, Sistema i Usuaris. Els rols ARBITER, PLAYER i VIEWER no hi poden accedir i són redirigits a /tournaments (o a /me en el cas de PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Rols i permisos",
          "content": "Cinc rols, de menys a més accés: VIEWER (reservat per a un futur rol de només lectura atorgat per l'àrbitre; no es pot assignar en aquesta versió). PLAYER (dades pròpies de jugador + accés de lectura; pot tenir diverses fitxes de jugador vinculades en nom d'infants o alumnes). ARBITER (tornejos propis + col·laboracions acceptades). ADMIN (tots els tornejos/esdeveniments/llistes de puntuació, gestió d'usuaris dels rols que no són d'administració). SUPER_ADMIN (tot l'anterior, a més de promoure altres usuaris al nivell d'administració, accés a /api/admin/system i tasques destructives com backup-purge). Només un SUPER_ADMIN existent pot atorgar ADMIN o SUPER_ADMIN.",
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
      "title": "Impersonació",
      "icon": "🎭",
      "items": [
        {
          "title": "Signa com a un altre usuari",
          "content": "Des de la pestanya Usuaris, un aDADMIN pot imperpar un altre usuari que és útil per a donar suport i reproscuir problemes. L'administrador original es manté enllaçat al fons.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Bàner i seguretat",
          "content": "Mentre la impersonació està activa, cada pàgina mostra un cartell amb el nom de l' usuari i el nom de l' administrador original. L' estendard seu en el flux de documents normal (no enganxós), per tant, no s' sobreposen amb la barra de navegació."
        },
        {
          "title": "Impersonació final",
          "content": "POST / appi/auth/ end- init- i acaba la sessió i restaura el compte original. Els cridadors anònims reben 401, cancel·lats sense una imperació activa reben 400 codis d'estat nets per controlar.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Gestió d' usuari",
      "icon": "👤",
      "items": [
        {
          "title": "Llistar i crear usuaris",
          "content": "La pestanya Usuaris llista tots els comptes amb correu electrònic, rol i data de creació. \"Crea les disposicions noves\" un usuari amb una contrasenya temporal que es mostra una vegada."
        },
        {
          "title": "Canvia el rol",
          "content": "Un clic canvia el paper d' un usuari. L'administrador del sistema de les botes es protegeix contra la demotion accidental no es pot degradar a l'ARBIRBIRER o TOCERER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Reinicia la contrasenya",
          "content": "\" Inicialitza la contrasenya\" genera una nova contrasenya temporal per a l' usuari. Se us demanarà que l' usuari el canviï en la propera sessió."
        },
        {
          "title": "Elimina usuari",
          "content": "Esborrar un usuari en cascada a través dels seus tornejos per l' esquema; s' hauria de fer deliberadament."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Treballs i activadors manuals",
      "icon": "⚙️",
      "items": [
        {
          "title": "Executa treballs",
          "content": "Des de la pestanya Jobs podeu llançar manualment tres tasques en segon pla: sincronització DWZ (torna a importar la llista de puntuació), còpia de la BD (bolcat de PostgreSQL) i purga de còpies (elimina les còpies de seguretat antigues segons la política de retenció). Cada execució registra una fila JobRun.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Sortida en directe (SSE)",
          "content": "Mentre una tasca executa els fluxos de sortida al navegador mitjançant esdeveniments de servidor. Veieu el progrés, errors i estat final sense tornar a carregar."
        },
        {
          "title": "Historial de treballs",
          "content": "Execució de treball persisteix amb marques d' inici/ final, durada, estat de sortida i un retall de sortida. Usa la història per verificar, p. ex., l' cron de còpia de seguretat d'ahir a la nit va funcionar."
        },
        {
          "title": "DWZ Força Resync",
          "content": "El disparador manual del DWZ ignora la cau dels heurística i reimporta completament la llista DSB. És útil quan les dades dures es troben després d' un canvi de llista.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Estat del sistema",
      "icon": "📈",
      "items": [
        {
          "title": "Base de dades i migracions",
          "content": "La pestanya del sistema Comprova la connexió amb la BD i mostra l' última migració de Prisma aplicada. Ajudant per confirmar que tots els càpsules en execució/containants estan en el mateix esquema."
        },
        {
          "title": "Estat del cron",
          "content": "Per a cada cron (sincron, còpia de seguretat, purgació de seguretat, resum diari) es mostra la marca horària de l' última execució d' èxit. Una entrada desapareguda vol dir que el treball no s' ha executat o està deshabilitat."
        },
        {
          "title": "Variables d' entorn",
          "content": "Variables crítiques env (ATA URL, NAUTT URL, SMTP *, ADADIN NOIFICACIÓ EMAIL, etc.) es llisten amb els valors de presència no es mostren, només es mostra 'set' /'. Us permet veure buits de configuració sense filtrar secrets.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informació de l' execució",
          "content": "Versió del node, temps del servidor, i la massa de node del contenidor (1536 MB) es mostren. La gorra és la intenció: superfícies fora de situacions d'odi abans que el nucli OOM acabi el procés."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Notificacions de l' error",
      "icon": "📧",
      "items": [
        {
          "title": "Destinatari",
          "content": "Qui sigui que estigui configurat a l'ADA NOENIFICACIÓ EMAIL rep correus electrònics crítics. Si es desinstal·la, els alertaments es retiren en silenci."
        },
        {
          "title": "Què activa una Alerta",
          "content": "Alerta: HTTP 5xxx ha fallat les respostes, codis controlats 4x (403/409/ 43), ha fallat la importació de llistes (reducció, TRF), còpies de seguretat fallides, excepcions senseació, i OOM avortar.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplication",
          "content": "Hi ha errors idèntics en una finestra lliscant (impressió + categoria) de manera que una tempesta 5x no genera centenars de correus electrònics. La longitud de finestra és configurable a través de l'ADA NOENIFICACIÓ FUP MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "Un recipient separat observa els registres del contenidor d'app per a patrons OOM/abort i correus electrònics a l'administrador encara que el procés d'aplicació ja no sigui funcional. Queda't informat de les fallades.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Resum del dia",
          "content": "Opcionalment un cron envia una digestió diària de cada alerta des de l'últim 24 h sincron, incloent els esborrats de la deducció. És útil per veure coses que van volar sota el radar.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Directoris, rànquings & Registre d'auditoria",
      "icon": "🗂️",
      "items": [
        {
          "title": "Més pestanyes d'administració",
          "content": "A més de Treballs, Sistema i Usuaris, hi ha la pestanya \"Clubs\" i, només per a SUPER_ADMIN, \"Registre d'auditoria\". El registre d'auditoria enumera els esdeveniments d'usuari (creats, actualitzats, canviats de rol, suprimits, suplantats, restabliment de la contrasenya) i els canvis a la configuració del sistema amb marca de temps, actor i compte afectat, 50 entrades per pàgina.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Reconstruint el directori i els rànquings del club",
          "content": "El directori públic del club i la classificació dels jugadors es deriven de les llistes de classificació i es reconstrueixen després de cada importació exitosa de DWZ o FIDE (tipus de treball \"reconstrucció del directori del club\" i \"reconstrucció de la classificació\"). Una reconstrucció fallida deixa la pròpia importació vàlida; la reconstrucció també es pot activar a mà, i tot el que falti queda atrapat a l'inici del servidor.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Coordenades del club",
          "content": "La pestanya 'Clubs' és on es mantenen les coordenades del mapa del club; un directori de llocs agrupat omple les ubicacions que falten automàticament. Els clubs que ja no apareixen a cap llista es posen a zero en lloc de suprimir-se, de manera que es conserven les coordenades introduïdes una vegada.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Importació de la llista de puntuació (Idpotent)",
      "icon": "🔁",
      "items": [
        {
          "title": "Continua en un error parcial",
          "content": "Si una importació a la llista de puntuacions mor a través de (p. ex. amb singlot de xarxa), la següent execució reprèn des d' on ha sortit en comptes de començar. Implementat via índexs únics parcials (pkz per a DWZ, fideIID per FIDE) i ometDuplics."
        },
        {
          "title": "Intercanvi atòmic",
          "content": "La càrrega d' una llista no elimina primer la cerca antiga de la taula kUser es manté disponible durant la importació. Només al final l' intercanvi atòmic del sistema a la nova llista, de manera que no hi ha cap finestra de cerca buida.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Ocultació parcial de dades",
          "content": "Una importació que encara no ha acabat no està exposada a la cerca pública. Els jugadors mai veuen una llista de \" mig carregat\" a mig importa."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Assistents d'IA (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Què ofereix el servidor MCP",
          "content": "OpenPairing executa un servidor Model Context Protocol a /api/mcp (Streamable HTTP), de manera que assistents d'IA com Claude poden consultar directament les dades d'escacs. Per a les eines públiques no cal cap compte: tornejos publicats amb classificacions, aparellaments, taules creuades, quadres d'eliminatòries, calendaris i PGN de les partides, cerca de jugadors DWZ/FIDE i historial de puntuació, clubs, rànquings i l'antic arxiu DWZ.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Fitxer de configuració per a clients HTTP",
          "content": "Els clients que accepten servidors MCP remots en una configuració JSON mcpServers (per exemple Cursor) només necessiten aquesta entrada, sense compte. A Claude Desktop o a claude.ai, afegiu en canvi l'adreça anterior com a connector personalitzat (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (línia d'ordres)",
          "content": "Executeu aquesta ordre al vostre projecte per registrar el servidor a Claude Code; afegiu --scope user perquè estigui disponible a tots els projectes. Dins de Claude Code, /mcp mostra si la connexió funciona.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Clients només amb stdio",
          "content": "Els clients que només poden iniciar programes locals (stdio), com claude_desktop_config.json a Claude Desktop, es connecten a través del pont mcp-remote. Aquest pont necessita Node.js; npx el descarrega en el primer inici.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Àrbitres i administradors: token d'API personal",
          "content": "Amb un token d'API personal, enviat com a capçalera Authorization, els àrbitres i administradors obtenen el catàleg complet: configuració del torneig, jugadors, rondes, resultats, exportacions i administració. El token pot fer el que permet el vostre rol, només lectura o lectura i escriptura; les accions irreversibles com ara esborrar o restablir requereixen a més l'opció independent 'Allow destructive actions' (permetre accions destructives). Afegiu ?profile=lean (90 eines), core (154, per defecte) o full (187) a l'URL per triar el conjunt d'eines.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Crea un token d'API", "url": API_TOKENS_URL }
        },
        {
          "title": "Token a Claude Code i als clients stdio",
          "content": "A Claude Code, passeu el token amb --header tal com es mostra. Per a mcp-remote, afegiu \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" a args i definiu OPENPAIRING_AUTH com a \"Bearer opk_…\" a la secció env, cosa que manté el token fora de les llistes de processos.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Estructura del projecte i convencions",
      "icon": "📁",
      "items": [
        {
          "title": "Directoris",
          "content": "src/app/ (Next.js App Router), src/lib/ (lògica de negoci), src/components/ (UI), prisma/ (esquema, migracions, seed), e2e/ (proves Playwright + fixtures), bin/ (binaris externs d'aparellament). L'àlies de camí '@/' apunta a 'src/'."
        },
        {
          "title": "Llegiu CLAUDE.md i AGENTS.md",
          "content": "Tots dos fitxers a les regles de cobertura arrel del projecte. Bandera que Next.js 16 ha trencat canvis consult node docs/ next/dost/ docs / abans d' escriure codi de marc nou."
        },
        {
          "title": "La pila Tech",
          "content": "Següent. js 16 (App Router, Components del servidor), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcriptjs), Zod v4, React Garok, Tilwind v4, shadcn/ui (Base), Vitest, bbing v6 (external)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "Scripts NPM",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, construcció, Lint",
          "content": "npm run dev (servidor de desenvolupament a localhost:3000), npm run build (compilació de producció), npm run lint (ESLint), npm test (Vitest una sola vegada), npm run test:watch (Vitest en mode d'observació)."
        },
        {
          "title": "Obtén Safates externes",
          "content": "npm run install-bbp descarrega el binari de bbpPairings a ./bin/. npm run install-javafo obté el motor alternatiu JaVaFo. Sense aquests binaris, la generació d'aparellaments del sistema suís falla."
        },
        {
          "title": "Dades vistes",
          "content": "npm run seed executa prisma/seed.ts i crea uns 70 tornejos de demostració dels set tipus de torneig (tots els estats), a més d’un esdeveniment i dues llistes d’Elo. Tots porten el prefix 'DEMO ' (slugs 'demo-…'); les files 'TEST ' d’un seed anterior es netegen. La versió fora de línia carrega les mateixes dades des de la seva llista de tornejos buida ('Carrega tornejos de demostració') i torna a eliminar exactament aquestes dades."
        },
        {
          "title": "Proves final a final",
          "content": "npm run test:e2e llança la bateria de proves de Playwright mitjançant ./e2e/run.sh. test:e2e:api només executa el controlador de l'API, test:e2e:ui només el de la interfície. Tots dos fan servir les mateixes dades de prova d'e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Base de dades i Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Crea una migració",
          "content": "npxmama Migrant dev -- name < name> genera una nova migració de la prisma modificada. La prisma i l'aplica a la dev DB."
        },
        {
          "title": "Regenera el client",
          "content": "npx prisma genera un client de Prisma generat. Ruta de sortida: src/ Lessonismea/prismea, per convenció, el client viu allà, no al node mòdul."
        },
        {
          "title": "Models d' esquema",
          "content": "Models principals: User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Configuració: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Administració/operacions: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Postgres locals",
          "content": "Ajuntant-se -d inicia el recipient PostgreSQL 16 més la còpia de seguretat i els ulls secundaris. El perfil de cau només activa en \"prod.\""
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Proves",
      "icon": "🧪",
      "items": [
        {
          "title": "Configuració de Vitest",
          "content": "Vitest. config.t té els globals habilitat (sense descriure/it/eES Importacions necessàries) i conèixer l' àlies '@/'. Configura fitxer: src/test/ setup-intl. ts (i18n fixtures)."
        },
        {
          "title": "Executa una única prova",
          "content": "npx vitest executa src/lib/ category KDEDIRS el directori sencer. npx vitest executa src/lib/ Tiebreak/koya.test.ts Manveen un fitxer. Les proves viuen en tests / carpetes al costat de la font."
        },
        {
          "title": "TRF real del Món Arreglatures",
          "content": "e2e/fixtures / conté 11 STes TROF fitxers per a l'arnador de fum. Quan es canvia el format I/O, sempre es prova contra els fitxers de productor real, no només les mostres a mà.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/un.sh coneix els controladors \"api \" i \"ui.\" El patró d' estratègia permet executar el mateix cas de prova com a una petició HTTP o a través de la informació ràpida de la IU i la regressió realista en un paquet."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Punts d' extensió",
      "icon": "🧩",
      "items": [
        {
          "title": "Afegir un motor de parella",
          "content": "Crea un nou motor que implementa la interfície motor en src/lib/ desaparellat/ i la registra en el motor de fàbrica. t La comunicació és a través de TRF (trf- write.ts i analitzadors de sortida. ts) Round-Rbin utilitza taules Berger i no necessita cap binari extern."
        },
        {
          "title": "Afegir un desempat",
          "content": "Escriviu una funció pura a src/lib/tiebreak/ amb la signatura (context: TiebreakContext) => number[] i registreu-la a registry.ts. Per a les variants per equips, repliqueu-la a team-registry.ts/team-calculator.ts. Les proves van al directori __tests__/ adjacent."
        },
        {
          "title": "Filtres de categoria",
          "content": "src/lib/category/ defineix els quatre tipus de filtre: AGE (joves), AGE_MIN (veterans), RATING i GRADE (interval de cursos escolars). Els filtres nous segueixen el mateix patró: funció pura + esquema Zod a src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacionalització",
      "icon": "🌍",
      "items": [
        {
          "title": "Configuració del següentintl",
          "content": "El següent amb l' alemany local per omissió, basat en galetes, sense prefix URL. Les traduccions viuen en missatges/de.json i missatges/ en.json. Al costat del servidor, mitjançant les subtraducciós() del següent servidor."
        },
        {
          "title": "La pàgina d' ajuda és separada",
          "content": "Aquesta pàgina d' ajuda (src/app/help/contents) té intencionadament els seus propis literals (contentDe i contentEn), no en missatges /. Això manté texts d' ajuda i l' ajuda resumada de la prova src/i18n/ tests / toning- shortcuts.tests manté el límit."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentació i autenticació",
      "icon": "🔬",
      "items": [
        {
          "title": "Startup Hooks del servidor",
          "content": "src/instrrument.t implementa el següent.js registre d'() (env validació, botes d' administrador, DWZ + Rettercrons de còpia de seguretat, sense gestionar els gestors d' excepcionació/ sense gestionar) i en RequesteError(), els errors de ruta cap endavant dels administradors."
        },
        {
          "title": "Ajudadors d' autorització",
          "content": "src/lib/auth- helpers.t proveeix d'Auth(), requereixTorenament Accesses() (la propietat + col·laboradora), i requereix la transferència d'Admin() (dipós). Les rutes de l' API sempre haurien d'estar protegides per un d'aquests ajudants en comptes de comprovacions ad-hoc."
        },
        {
          "title": "Notificador d' administració",
          "content": "src/lib/notify/ notify- admin.ts és el punt d' entrada central per a les alertacions. Mai llança, depilat per empremta digital+ session, i està connectat via SMTP. Les categories es mantenen en src/lib/notify/categories.t (HTTP 5X, backUP FILURE, IMPUT EXTEXTIÓ, OOM)."
        }
      ]
    }
  ]
};
