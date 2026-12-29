import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (it); structure mirrors content.ts.
export const contentIt: HelpContent = {
  "pageTitle": "Aiuto",
  "pageSubtitle": "Benvenuti a OpenPairing — il sistema di gestione dei tornei scacchi. Qui troverete una panoramica di tutte le caratteristiche.",
  "tocTitle": "Contenuto",
  "playerSectionTitle": "Per giocatori, genitori e allenatori",
  "arbiterSectionTitle": "Per arbitri e direttori di torneo",
  "adminSectionTitle": "Per amministratori",
  "developerSectionTitle": "Per sviluppatori",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Pagina pubblica del torneo",
      "icon": "🌐",
      "items": [
        {
          "title": "Classifica e graduatorie in tempo reale",
          "content": "Ogni torneo pubblicato ha una sua pagina pubblica. È possibile visualizzare la classifica attuale con punti e punteggi di spareggio in qualsiasi momento senza bisogno di accedere."
        },
        {
          "title": "Abbinamenti",
          "content": "La pagina di abbinamenti mostra i turni attuali e passati — che gioca chi, i numeri di scacchiera e i risultati."
        },
        {
          "title": "Tabella incrociata",
          "content": "La tabella incrociata visualizza tutti i risultati individuali tra i giocatori a colpo d'occhio. Particolarmente utile per tornei all'italiana."
        },
        {
          "title": "Elenco dei giocatori",
          "content": "Una lista completa di tutti i giocatori registrati con i loro rating (Elo, DWZ) e affiliazione club."
        },
        {
          "title": "Eventi e tornei collegati",
          "content": "I tornei multipli possono essere raggruppati sotto un evento (ad esempio, Open + U18 + Senior nello stesso fine settimana, o Standard + Blitz allo stesso festival). Visita /public/events/[slug] per l'hub condiviso con una panoramica e collegamenti in ogni sotto-tournament. In ogni pagina del torneo, una barra delle pillole sopra la navigazione elenca i tornei sorella — un clic passa tra di loro senza riaprire il hub.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Notifiche per i nuovi turni",
          "content": "Nella pagina pubblica del torneo tocca «Avvisami», consenti le notifiche, cerca il tuo nome (o il numero di partenza) e salva — senza account, senza email. Puoi scegliere fino a 20 giocatori per torneo (ad es. come genitore o allenatore), le squadre nei tornei a squadre oppure «Intero torneo». Subito dopo il salvataggio arriva una conferma; se non arriva, il tuo dispositivo blocca le notifiche. Non appena l'arbitro abbina un turno, ricevi una notifica per ogni giocatore con scacchiera, colore e avversario (oppure «turno di riposo»); per le squadre l'incontro e — una volta inserita la formazione — scacchiera e colore. Se l'arbitro modifica gli abbinamenti, una notifica «modificato» sostituisce quella precedente, ma solo per i giocatori interessati; se il turno viene cancellato, la notifica dice «ritirati». Nei tornei all'italiana il primo turno arriva subito, ogni turno successivo quando il turno precedente è stato completato. Risultati e classifiche non vengono inviati; una notifica più vecchia di 2 ore viene scartata.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Notifiche: iPhone, interruzione, per dispositivo",
          "content": "Su iPhone e iPad (iOS 16.4 o successivi) le notifiche funzionano solo per i siti nella schermata Home: in Safari tocca Condividi, scegli «Aggiungi alla schermata Home», apri la nuova icona e tocca lì «Avvisami». Per interromperle, apri di nuovo «Avvisami» e rimuovi i nomi oppure scegli «Interrompi tutte le notifiche»; puoi anche bloccare le notifiche nel browser. Tutto termina da solo 14 giorni dopo la fine del torneo. La selezione vale solo per il dispositivo su cui l'hai salvata — su un secondo telefono configurala lì. Se l'arbitro ripristina un backup del torneo, le selezioni vanno perse e devi salvarle di nuovo.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Display kiosk nella sala di gioco",
      "icon": "📺",
      "items": [
        {
          "title": "Che cos'è il kiosk?",
          "content": "Il kiosk è una vista a schermo intero senza cromo per TV o proiettori nella sala di gioco. Si auto-rota attraverso abbinamenti, classifica, ultimi risultati, tabella incrociata, tabellone KO e classifica a squadre — nessuna barra di navigazione, nessun banner di stampa. Aprire /public/kiosk/<slug> direttamente, oppure utilizzare la pagina di configurazione.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Inviare un risultato dal kiosk",
          "content": "Quando l'arbitro consente l'ingresso dei risultati (submit=1 nell'URL del kiosk), è possibile toccare il nome, vedere l'abbinamento e segnalare il risultato (White / Draw / Black). La presentazione si presenta come 'Pending' nel pannello dell'arbitro e viene approvato lì.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Pagine esterne",
          "content": "Il kiosk può anche ruotare pagine web esterne (sponsor siti, orari, federazioni) tra le viste del torneo tramite iframe. Alcuni siti bloccano iframe embedding — che diventa visibile a runtime."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Registrazione online",
      "icon": "📝",
      "items": [
        {
          "title": "Auto-registrazione",
          "content": "Se il direttore del torneo ha abilitato la registrazione online, è possibile iscriversi direttamente attraverso la pagina del torneo pubblico. Inserisci il tuo nome, club, e in alternativa il tuo ID FIDE o il codice rating nazionale."
        },
        {
          "title": "Ricerca giocatori DSB",
          "content": "Durante la registrazione, puoi cercare il tuo nome nel database della Federazione Tedesca. Il tuo DWZ e i dati del club vengono quindi compilati automaticamente.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Stato di registrazione",
          "content": "A seconda delle impostazioni, la registrazione sarà controllata e approvata dal direttore del torneo, o accettata immediatamente."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portale giocatori e account",
      "icon": "🔑",
      "items": [
        {
          "title": "Accesso con magic link",
          "content": "Attraverso il Portale Player, è possibile visualizzare i dati personali del torneo. L'accesso è tramite un link magico inviato alla tua email — nessuna password necessaria."
        },
        {
          "title": "Panoramica personale",
          "content": "Nel portale, è possibile vedere i vostri abbinamenti, risultati e classifica attuale. Resta aggiornato in tutto il torneo."
        },
        {
          "title": "Account giocatore (PLAYER)",
          "content": "Registrarsi per un torneo crea automaticamente un account PLAYER senza password per te. Accedi a /login con un link magico alla tua e-mail: nessuna password e nessun passaggio di iscrizione separato.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — La tua dashboard",
          "content": "/me elenca ogni torneo per cui sei registrato, con classifica in tempo reale e il tuo prossimo abbinamento. Genitori e formatori con più giocatori registrati ottengono un layout multi-player che mostra una carta per giocatore.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registrare più giocatori",
          "content": "I genitori e i formatori possono registrare più giocatori in un unico flusso. Il rapporto (io, bambino, reparto) è catturato — per 'io', il profilo pubblico è auto-clamato; per i bambini, la proclamazione del profilo è preservata per il bambino a fare più tardi.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Trasferire un figlio su un account proprio",
          "content": "Una volta che un bambino è abbastanza vecchio, il flusso diviso li sposta dal conto genitore/trainer nel proprio account PLAYER. Tutti i record del giocatore e il trasferimento del profilo pubblico; un registro di audit registra la mossa.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Profilo del giocatore pubblico",
      "icon": "🪪",
      "items": [
        {
          "title": "Pagina del profilo /public/players/…",
          "content": "Ogni giocatore ha una pagina di profilo pubblico con un grafico DWZ di carriera, statistiche di vita (win-rate per gruppo di rating, bilancia dei colori, avversari top), e l'elenco completo dei tornei che hanno giocato."
        },
        {
          "title": "Rivendicare un profilo",
          "content": "Un profilo non reclamato è una pagina di sola lettura leggera con un pulsante 'Claim'. È possibile richiedere tramite e-mail link o direttamente presso la sede utilizzando un codice di accesso emesso dall'arbitro.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Badge e traguardi",
          "content": "I profili raccolgono distintivi per-tournament (ad esempio eroe della scacchiera, slayer gigante, club derby) e distintivi cumulativi in tutti gli eventi."
        },
        {
          "title": "Riconoscimento dei giocatori che ritornano",
          "content": "Se si registra con un'e-mail il sistema già sa, si riconosce come un giocatore di ritorno e superfici i dati esistenti più un prompt 'claim profile'."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Momenti salienti, promemoria e report",
      "icon": "✨",
      "items": [
        {
          "title": "Momenti salienti e card da condividere",
          "content": "Una volta confermati i risultati, il sistema crea punti salienti (giant-slayer, striscia di vincita, derby club, eroe della scacchiera) e carte OG condivisibili in 1200×630 (feed) e 1080×1920 (storia).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Email alla pubblicazione del turno",
          "content": "Quando un turno è pubblicato, si ottiene una e-mail con l'abbinamento — il numero di scacchiera, il colore e le informazioni avversarie consegnate alla vostra casella di posta."
        },
        {
          "title": "Promemoria T-7 / T-1",
          "content": "Un cron invia promemoria una settimana e un giorno prima del torneo in modo che nessuno dimentica di presentarsi.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Rapporto di completamento del torneo",
          "content": "Dopo la fine dell'evento riceverai un rapporto personale con i tuoi risultati, l'anteprima DWZ, il posizionamento finale e ogni evidenziazione che hai guadagnato."
        },
        {
          "title": "Ritirarsi o richiedere un turno di riposo",
          "content": "Dal portale è possibile ritirare o richiedere un turno di riposo. Le richieste vanno direttamente al direttore del torneo.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Contestazione del risultato",
          "content": "Se un risultato confermato è sbagliato, è possibile contestarlo dal portale. L'arbitro vede la controversia sul loro cruscotto e decide.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "I tuoi dati e diritti (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Esportazione di dati",
          "content": "Dal portale è possibile scaricare un file JSON firmato contenente tutti i dati memorizzati — portabilità dei dati ai sensi del GDPR Art. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Cancellazione con 7 giorni di ripensamento",
          "content": "Puoi richiedere la cancellazione. Dopo un periodo di grazia di 7 giorni i dati sono anonimi e dipendenti record (registrazioni, risultati) sono cascaded correttamente — i risultati storici del torneo rimangono statisticamente intatti.",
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
          "title": "Check-in con codice QR",
          "content": "Se il direttore del torneo ha abilitato il check-in, è possibile effettuare il check-in presso la sede tramite il codice QR. Questo fa sapere agli organizzatori chi è presente."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Segnalazione del risultato",
      "icon": "📊",
      "items": [
        {
          "title": "Presentazione dei risultati",
          "content": "A seconda delle impostazioni del torneo, è possibile inviare il risultato della partita da soli dopo la partita. Ci sono tre modalità:"
        },
        {
          "title": "Modalità: approvazione dell'arbitro",
          "content": "Si invia il risultato e l'arbitro recensioni e lo conferma. Fino a conferma, rimane salvata come proposta.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Modalità: conferma di entrambi",
          "content": "Entrambi i giocatori devono confermare il risultato. Se le conclusioni non corrispondono, una controversia viene creata per l'arbitro di risolvere.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Modalità: invio diretto",
          "content": "Il risultato presentato è immediatamente accettato — nessuna conferma aggiuntiva richiesta.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Classifica e spareggi",
      "icon": "🏆",
      "items": [
        {
          "title": "Come funziona la classifica?",
          "content": "I giocatori sono in primo luogo ordinati per punti. Quando i giocatori sono legati ai punti, i punteggi di spareggio determinano la classifica finale."
        },
        {
          "title": "Buchholz",
          "content": "Il punteggio Buchholz è la somma di punti di tutti i tuoi avversari. Più forte i tuoi avversari, più alto è il tuo Buchholz. Buchholz Tagliare 1 scende il punteggio dell'avversario più debole.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Il punteggio Sonneborn-Berger conta i punti pieni di avversari che hai battuto, e metà dei punti di avversari con cui hai pattato. Particolarmente comune nei tornei all'italiana.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Altri spareggi",
          "content": "OpenPairing supporta oltre 25 diversi sistemi di spareggio, tra cui Progressive Score, Performance Rating, FIDE Fine, Koya System, Direct Encounter e molti altri."
        },
        {
          "title": "Anteprima DWZ (non ufficiale)",
          "content": "La colonna 'DWZ preview' mostra il nuovo rating tedesco DWZ stimato di ogni giocatore dopo ogni turno, basato sulle partite completate. Realizza il DSB Wertungsordnung (Anhang 1.2: coefficiente di sviluppo con accelerazione giovanile per under 20 giocatori e frenata per i giocatori sotto DWZ 1300 con risultati negativi). Forfet e byes sono esclusi. Il DWZ ufficiale è impostato solo dalla valutazione DSB — questa anteprima non è vincolante. Fare clic sul nome di un giocatore in classifica per vedere il grafico completo.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Rating attuale vs. rating iniziale",
          "content": "Nei tornei lunghi (ad esempio, i campionati di club di metà anno) DWZ o Elo possono cambiare tra i turni. Le classifiche poi mostrano sia il rating congelato all'inizio del torneo (utilizzato per gli abbinamenti e gli spareggi) che la rating attuale, fianco a fianco, quando si divergono. Gli abbinamenti e gli spareggi conformi al FIDE continuano a utilizzare la rating iniziale; solo il display segue il valore in tempo reale.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Leggere la tabella incrociata",
      "icon": "📋",
      "items": [
        {
          "title": "Che cosa mostra la tabella incrociata?",
          "content": "La tabella incrociata mostra tutti i risultati tra i giocatori in una matrice. Ogni cella contiene il risultato contro il rispettivo avversario (1 = vittoria, 1⁄2 = sorteggio, 0 = perdita). È la panoramica centrale soprattutto nei tornei all'italiana."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Tornei a più fasi",
      "icon": "🔗",
      "items": [
        {
          "title": "Qualificazione e finale in un torneo",
          "content": "Alcuni tornei si svolgono in più fasi: prima una fase di qualificazione (turni svizzeri o gironi all'italiana), poi una fase finale ad eliminazione diretta o un girone di piazzamento. Rimane comunque un singolo torneo con un unico indirizzo pubblico: non dovrai mai passare da una pagina all'altra del torneo.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Schede delle fasi",
          "content": "Una scheda che elenca ogni fase si trova sopra la classifica, gli abbinamenti e la tabella incrociata. Ogni fase ha la propria classifica; i numeri dei turni vengono eseguiti continuamente durante l'intero torneo. Il passaggio da una fase all'altra mantiene la visualizzazione corrente e il filtro della categoria e reimposta solo la selezione del turno. Una fase a eliminazione diretta non ha una tabella incrociata: mostra invece il tabellone."
        },
        {
          "title": "Classifica finale di tutte le fasi",
          "content": "Una volta completata l'ultima fase, viene visualizzata la scheda \"Classifica finale\". Unisce ogni tappa in un'unica classifica finale: chi è arrivato più lontano finisce davanti a tutti quelli eliminati in precedenza, e all'interno di una tappa decide la classifica. Prima di ciò, una nota spiega che la classifica finale verrà definita solo dopo l'ultima tappa.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Spareggio e turno di piazzamento",
          "content": "Se i partecipanti sono a pari punti e ad ogni spareggio al taglio di qualificazione, l'arbitro può inserire uno spareggio - una breve fase tutta sua che decide solo i posti contesi; è contrassegnato come spareggio nella tabstrip. In un girone di piazzamento nessuno viene eliminato: si continua a giocare dopo una sconfitta finché non sono stati giocati tutti i posti.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Classifiche & Statistiche dei giocatori",
      "icon": "🧮",
      "items": [
        {
          "title": "Classifiche da DWZ ed Elo",
          "content": "/public/players/rankings offre classifiche costruite a partire dagli elenchi tedeschi DWZ e FIDE importati, filtrabili per tipo di rating, federazione, stato, città, club, fascia di età e sesso. Esistono pagine di destinazione già pronte per la Germania, ogni stato federale, donne, da U8 a U25, anziani 50+/65+ ed Elo standard/rapido/blitz. I giocatori inattivi sono nascosti per impostazione predefinita; sono raggiungibili i primi 10.000 posti (50 per pagina).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Cercatore di talenti",
          "content": "Il talent finder elenca i giovani giocatori con il maggiore guadagno nel loro percentile dell'anno di nascita su 1, 3, 6 o 12 mesi: le curve in aumento risaltano prima del rating assoluto. I giocatori senza una cronologia dei rating sufficiente semplicemente non vengono visualizzati."
        },
        {
          "title": "Rating corretto per età (indice dei talenti)",
          "content": "Il rating corretto per età è il rating di un giocatore meno il rating medio di tutti i nati nello stesso anno: positivo significa più forte di un tipico giocatore di quell'età. L'elenco è ordinato in base al percentile di età, in modo che i giovani più forti non siano sepolti sotto gli adulti più forti. Gli anni di nascita con meno di 30 giocatori valutati vengono esclusi.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Mappa percentile",
          "content": "La mappa percentile mostra, per ogni anno di nascita, il rating al 5°, 10°, 25°, 50°, 75°, 90° e 95° percentile: \"quanto è bravo alla mia età?\". Descrive i giocatori che esistono oggi e non è esplicitamente una previsione di come si sviluppa un rating con l'età."
        },
        {
          "title": "Giocatori sottovalutati",
          "content": "Questo elenco confronta le prestazioni dei tornei su questa piattaforma con il DWZ pubblicato: performance (rating medio degli avversari + 400 × (vittorie - sconfitte) / partite) meno DWZ, su una finestra continua di 12 mesi, solo controllo temporale standard, almeno 10 partite valutate. I forfait, i bye e gli avversari senza punteggio non contano.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Traguardi da record",
          "content": "Le schede \"più giovani a raggiungere 1200 / 1400 / 1600 / 1800 / 2000 / 2200\" mostrano chi ha superato per primo una soglia di rating. La cattura è iniziata solo nel luglio 2026, quindi le schede si riempiono nel tempo; le età derivano dall'anno di nascita (le fonti non riportano la data di nascita) e chiunque sia già al di sopra della soglia al momento dell'inizio della cattura viene nascosto per impostazione predefinita.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Da dove vengono i numeri",
          "content": "Ogni elenco deriva dagli elenchi di rating DWZ e FIDE importati e viene ricalcolato dopo ogni importazione di elenchi: DWZ ogni giorno quando il portale di valutazione fornisce dati modificati, FIDE mensile. Questa è una presentazione non ufficiale; fanno fede le pubblicazioni della Federazione Scacchistica Tedesca e della FIDE. Percentili, valori adeguati all'età e confronti tra traguardi richiedono almeno 30 giocatori in un anno di nascita, altrimenti il ​​campo rimane vuoto. La regione e il club provengono dalla chiave del club DWZ, quindi i giocatori solo FIDE non portano alcuna regione."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Club & Statistiche generali",
      "icon": "🏛️",
      "items": [
        {
          "title": "Elenco dei club",
          "content": "/public/clubs ti consente di cercare i club per nome, codice postale o città e ordinarli per numero di membri, DWZ medio, Elo medio o nome. La pagina di ogni club mostra il numero dei membri, le medie DWZ/Elo e i rating migliori, una mappa della posizione e l'elenco dei membri."
        },
        {
          "title": "Indice di sviluppo giovanile",
          "content": "L’indice di sviluppo giovanile classifica i club in base ai progressi dei giovani piuttosto che alla forza dei dirigenti: aumento percentuale medio dei soci U25 in 12 mesi, numero di iscritti U25, numero dei migliori 10% junior e punteggio medio aggiustato per età. Sono elencati solo i club con un numero sufficiente di membri U25 attivi; i dati provengono dall'elenco DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Pagina delle statistiche",
          "content": "/public/stats riassume ogni lista rating importato: numero di club, giocatori con classificazione DWZ ed Elo, due istogrammi di distribuzione dei rating e i migliori club per DWZ medio ed Elo medio."
        },
        {
          "title": "Esporta e stampa",
          "content": "Ognuno di questi elenchi può essere esportato come JSON e dispone di una propria visualizzazione di stampa, utile per i rapporti dei club e le richieste di finanziamento per i giovani.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Altre funzioni per i giocatori",
      "icon": "✨",
      "items": [
        {
          "title": "Tornei a eliminazione diretta",
          "content": "I tornei a eliminazione diretta vengono visualizzati come tabellone. Perdi una partita e sei fuori (o cadere nel lato perdente in doppia eliminazione). La ricerca è tipicamente per rating. Alcuni eventi includono anche un finale per il 3º posto.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Tornei WAM",
          "content": "WAM (Viennese Equalizing Mode) divide i giocatori in gruppi che giocano un girone all'italiana tra di loro. Ogni gruppo ha il proprio classifica. Alcuni eventi del WAM seguono una fase a eliminazione diretta tra i vincitori del gruppo.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Iscrizione solo su invito",
          "content": "Alcuni tornei sono contrassegnati come solo invito. La registrazione funziona solo tramite un link di invito che l'organizzatore vi invia personalmente. Il torneo è ancora pubblicamente visibile, ma non è possibile registrarsi senza il gettone.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Installare l'app e accesso offline",
          "content": "OpenPairing è un PWA: è possibile installarlo come app dal browser (icona nella barra degli indirizzi sul desktop, 'Add to Home Screen' sul cellulare). Pagine di tornei pubblici — classifica, abbinamenti, tabella incrociata, lista del giocatore — rimanere leggibile offline una volta che li hai caricati.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Magic link scaduto",
          "content": "I link magici del Player Portal hanno una validità limitata. Se il tuo link non funziona più, basta chiedere un nuovo dal portale — viene inviato immediatamente via e-mail."
        },
        {
          "title": "Mobile e adatto alla stampa",
          "content": "Le pagine dei tornei pubblici sono ottimizzate per smartphone e spediscono un foglio di stampa dedicato, quindi le classifiche e gli abbinamenti escono in modo pulito su carta presso la sede."
        },
        {
          "title": "Condividere invece di stampare",
          "content": "Viene visualizzata una finestra di dialogo di conferma 'Save-Paper' prima di ogni stampa, navigando l'URL dal vivo, un pulsante di copia e un codice QR: gli spettatori lo scansionano sul loro telefono e vedono classifica, abbinamenti e tabella incrociata dal vivo — nessuna carta necessaria. La stampa è ancora un clic via se ne hai davvero bisogno. Ogni pagina stampata porta anche un banner 'Live:...' con l'URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Pagina iniziale con ricerca e filtri",
          "content": "La pagina di atterraggio pubblica presenta un highlight dal vivo, quattro caselle di stat, ricerca debounced, e filtri (format, stato, tipo) con stato sincronizzato URL. La barra laterale trasporta un feed di attività, cross-tournament classifiche, e un widget di abbonamento iCal/RSS.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Salvare i tornei",
          "content": "Toccare il ⭐ su qualsiasi carta per salvare i tornei in modo anonimo in un cookie (op2 saved, max 50 ID). Una riga \"Saved\" sulla pagina di atterraggio li riporta indietro."
        },
        {
          "title": "Cambio modalità (pubblica ↔ modifica)",
          "content": "Quando si è firmati, è sempre visibile un'opzione Eye/Wrench, che passa tra la vista pubblica e la pagina di modifica del torneo corrente. Le pagine dei tornei pubblici mostrano anche una pillola 'Edit' per i proprietari e gli amministratori.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Note legali e privacy",
          "content": "Le comunicazioni legali vivono in /impressum e /datenschutz (pagine regolamentari tedesche). Entrambi sono raggiungibili senza registrazione."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Creazione di tornei",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formati del torneo",
          "content": "OpenPairing supporta sette formati: Sistema svizzero, girone all'italiana, Sistema svizzero a squadre (Swiss Team), Girone all'italiana a squadre (RR Team), WAM (Viennese Equalizing Mode), Knockout e Knockout Team. Ogni formato ha le proprie regole di abbinamento e punteggio.",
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
          "title": "Cadenze di gioco",
          "content": "Scegli tra Standard, Rapid e Blitz. Il controllo del tempo influisce sulle liste rating e sui calcoli Elo.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Impostazioni di base",
          "content": "Impostare il numero di turni, sede, date, organizzatore, capo arbitro e direttore del torneo. È inoltre possibile specificare se il torneo è FIDE-rated e/o a livello nazionale."
        },
        {
          "title": "Slug pubblico",
          "content": "Assegnare un slug facile da usare (ad esempio, 'club-championship-2026') per l'URL del torneo pubblico."
        }
      ]
    },
    {
      "id": "events",
      "title": "Eventi",
      "icon": "📅",
      "items": [
        {
          "title": "Cos'è un evento?",
          "content": "Un evento raggruppa più tornei sotto un ombrello (ad esempio, Open + U18 + Senior nello stesso fine settimana, o Standard + Blitz allo stesso festival). Il rapporto è opt-in — tornei standalone senza un evento si comportano esattamente come prima.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Centro eventi pubblico",
          "content": "Ogni evento ha una propria pagina pubblica a /public/events/[slug] con una panoramica, date chiave e una lista di tutti i sotto-tournaments. I giocatori e gli spettatori sbarcano in un posto e saltano da lì nel sub-tournament destro."
        },
        {
          "title": "Breadcrumb e barra dei tornei collegati",
          "content": "Quando un torneo appartiene ad un evento, un pangrattato con il nome dell'evento e una barra delle pillole con i tornei consorella appare sopra la navigazione della scheda — passaggio rapido tra i sotto-tornamenti senza riaprire il hub.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Controllo tra proprietari diversi",
          "content": "Creare o collegare un torneo a un evento verifica che si possiede anche l'evento. Un singolo aiutante testato (assertEventAttachable) copre ogni percorso — POST/PUT su /api/tournaments e il concentrato PUT /api/tournaments/[id]/event — quindi un arbitro non può rivendicare un altro evento arbitro collegandolo ad esso.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Gestione dei giocatori",
      "icon": "👥",
      "items": [
        {
          "title": "Aggiungere i giocatori",
          "content": "Aggiungi i giocatori individualmente con nome, rating, club, FIDE ID e altri campi. O utilizzare l'importazione di massa per aggiungere molti giocatori contemporaneamente."
        },
        {
          "title": "Ricerca dei giocatori",
          "content": "Cerca il database DSB e le liste di rating importate (FIDE o nazionale) per aggiungere i giocatori con le rating DWZ/Elo corrette. Per impostazione predefinita, la ricerca corrisponde all'inizio del nome. Prefisso con * per cercare ovunque all'interno del nome.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Ordinamento e numerazione",
          "content": "I giocatori possono essere riassortiti e rinumerati da vari criteri (ad esempio, per rating, nome o numero di partenza). La modalità di visualizzazione è configurabile: rating nazionale, rating internazionale, sia, che massima.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Importazione in blocco",
          "content": "Importa elenchi dei giocatori da CSV o file di testo. La mappatura delle colonne è flessibile.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Liste rating",
      "icon": "📊",
      "items": [
        {
          "title": "Liste FIDE",
          "content": "Importa liste ufficiali di rating FIDE per Standard, Rapid e Blitz. Le liste sono memorizzate nel sistema e utilizzate per la ricerca del giocatore e l'assegnazione del rating.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Liste nazionali",
          "content": "Importa liste di rating nazionali (ad esempio, DWZ). Questi sono utilizzati anche per la ricerca del giocatore e l'assegnazione del rating.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Gestione dei rating durante il torneo",
      "icon": "🪜",
      "items": [
        {
          "title": "Rating iniziale congelato (DWZ di torneo)",
          "content": "Quando il turno 1 viene generato, il sistema istantanee l'attuale DWZ ed Elo di ogni giocatore in valutazione NationalAtStart / ratingInternationalAtStart. Abbinamenti, spareggi conformi FIDE, e la valutazione del torneo DSB leggere solo questa snapshot in seguito — un aggiornamento lista rating successivo non può quindi cambiare retroattivamente le coppie o le classifiche finite.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Aggiornare la lista rating a torneo in corso",
          "content": "I campionati del club di mezzo anno hanno usato per colpire una serratura 409 una volta che il primo turno era iniziato. Quel blocco è andato — è possibile aggiornare la lista DWZ / Elo mid-tournament. Cambiano solo i rating attuali; atStart rimane intatto e ogni aggiornamento viene registrato come TorneoAuditEvent (RATING UPDATED VIA LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Modifica manuale del giocatore",
          "content": "Le modifiche dirette tramite la finestra di dialogo Modifica giocatore funzionano anche mid-tournament: le rating nazionali e internazionali sono modificabili, atStart è conservato. Un banner informativo all'interno della finestra di dialogo contrassegna esplicitamente questo. Ogni cambiamento manuale è registrato come RATING UPDATED MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Doppia colonna e avviso di ordinamento",
          "content": "La tabella del giocatore mostra due colonne — Avvio e Corrente — con un indicatore delta. La selezione per rating attuale mostra un ambra chip avviso che questo ordine di tipo non è conforme a FIDE. Nella classifica, il rating corrente appare in linea accanto al valore congelato non appena si divergono.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Rigenerare il numero di partenza — zona di pericolo",
          "content": "Prima del turno 1 /players/resort funziona senza attrito. A medio-tournament l'azione richiede ora una conferma slug (tipo il pubblicoSlug) — un urto di velocità intenzionale, perché la re-seeding può indirettamente alterare la distribuzione per scacchiera e la distribuzione del colore dai turni già giocati. Per i formati in programma (girone all'italiana, RR Team, WAM, Knockout, Knockout Team) il sistema rifiuta l'azione in uscita con 409 - un helper integrato (lib/resort-policy) predefinisce i nuovi tipi di torneo a BLOCKED, quindi un caso dimenticato non può mai corrompere silenziosamente un tabellone.",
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
      "title": "Motori di abbinamento",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Il motore di abbinamento predefinito. Implementazione del sistema olandese FIDE ufficiale (FIDE Handbook C.04). Esegue come binario esterno ed è controllato tramite file TRF. Consigliato per tutti i tornei FIDE.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Motore di abbinamento alternativo. Può essere usato come fallback se bbpPairings non è disponibile.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Sistemi di spareggio",
      "icon": "⚖️",
      "items": [
        {
          "title": "Configurazione",
          "content": "Sotto 'Spareggi' nella configurazione del torneo, è possibile definire i criteri di spareggio nel vostro ordine preferito. L'ordine determina la priorità quando i giocatori sono legati su punti."
        },
        {
          "title": "Spareggi individuali (25+)",
          "content": "Punti, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progressive Score, FIDE Fine, Direct Encounter, Punti di corrispondenza, Rating Sum of Opponents, Rating Media degli oppositori, Performance, Punti di gioco + Qualificazioni, La maggior parte delle partite con il nero, Maggiore numero di vittorie, Koya System, Controllo manuale, Sistema di Arranz, Partite"
        },
        {
          "title": "Spareggi a squadre",
          "content": "Per i tornei di squadra: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Gestione dei turni",
      "icon": "🔄",
      "items": [
        {
          "title": "Creare turni e generare abbinamenti",
          "content": "Crea nuovi turni e lascia che il motore di abbinamento generi automaticamente gli abbinamenti. Il motore considera i punti, l'allocazione del colore e i requisiti di regola."
        },
        {
          "title": "Immissione dei risultati",
          "content": "Inserisci i risultati direttamente sulla pagina di abbinamenti: vincite bianche, vincite nere, Patta, Forfeit (bianco o nero), Bye (1, ½ o 0 punti), Double Forfeit, o Non Giocato."
        },
        {
          "title": "Chiudere e riaprire i turni",
          "content": "Completa un turno per sbloccare il prossimo turno per l'abbinamento. Se necessario, è possibile riaprire un turno completato per correggere i risultati."
        },
        {
          "title": "Rigenerare gli abbinamenti",
          "content": "Se un abbinamento è errato, può essere completamente rigenerato. Attenzione: tutti i risultati inseriti saranno persi."
        },
        {
          "title": "Abbinare automaticamente i giocatori rimanenti",
          "content": "Sistema svizzero: abbina prima alcune scacchiere a mano nell'editor (ad es. in un turno creato con 'Pair manually'), poi fai clic su 'Abbina il resto automaticamente'. Ogni scacchiera completa resta invariata; il motore abbina tutti gli altri giocatori con le regole consuete (coppie vietate, protezione del club, accelerazione). I bye richiesti vengono rispettati e un giocatore dispari riceve il bye. Le modifiche non salvate vengono salvate prima."
        },
        {
          "title": "Esclusioni dal turno",
          "content": "I singoli giocatori possono essere esclusi da specifici turni (ad esempio, a causa dell'assenza). Riceveranno un bye o semplicemente non saranno abbinati.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Calendario dei turni",
          "content": "Pianifica la data e l'ora per ogni turno. Il calendario viene visualizzato nella pagina del torneo pubblico e nella panoramica del torneo.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Modalità di inserimento dei risultati",
      "icon": "📝",
      "items": [
        {
          "title": "Approvazione dell'arbitro",
          "content": "I giocatori inviano i risultati, l'arbitro valuta e li conferma. La modalità più sicura per i tornei ufficiali.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Conferma di entrambi",
          "content": "Entrambi i giocatori devono confermare il risultato. Se le conclusioni di conflitto, una controversia viene creata per l'arbitro di risolvere."
        },
        {
          "title": "Invio diretto",
          "content": "Il risultato presentato è immediatamente accettato. Adatto per tornei casual o eventi club-interni."
        },
        {
          "title": "Gestione delle segnalazioni",
          "content": "In 'Risultato Presentazioni', puoi vedere tutti i risultati presentati, le conferme e le controversie. Le controversie possono essere risolte direttamente dall'arbitro."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Tornei di squadra",
      "icon": "🏅",
      "items": [
        {
          "title": "Gestione delle squadre",
          "content": "Crea squadre e assegna giocatori. L'ordine di scacchiera determina quale giocatore gioca su quale scacchiera.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Abbinamenti per scacchiera",
          "content": "Nelle partite di squadra, le schede all'interno di ogni coppia di squadra vengono automaticamente assegnate. I risultati sono registrati sia per scacchiera che come risultato di squadra (punti individuali e punti squadra)."
        },
        {
          "title": "Punteggio a squadre",
          "content": "Le classifiche di squadra possono essere ordinate per punti di partita (2/1/0 o 3/1/0) e punti individuali. Sono disponibili spareggi a squadre dedicati (Buchholz, Sonneborn-Berger, Direct Encounter)."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Categorie e premi",
      "icon": "🎖️",
      "items": [
        {
          "title": "Categorie di età (giovanili)",
          "content": "Creare categorie di età per i giovani (ad esempio, U8, U10, U12). I giocatori vengono assegnati automaticamente in base al loro anno di nascita.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Categorie di età (senior)",
          "content": "Per le valutazioni senior (ad esempio, O50, O65), è possibile impostare categorie di età minima.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Categorie di rating",
          "content": "Raggruppa i giocatori per fasce Elo (ad es. U1400, U1800) per classifiche di categoria separate.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Categorie per classe scolastica",
          "content": "Nei tornei scolastici, raggruppa i giocatori per classe scolastica (ad es. classi 1–4 o 5–7): una categoria di classe copre un intervallo dalla classe più bassa alla più alta (fino a 13). I giocatori vengono assegnati in base alla classe inserita per loro (ad es. 5, 5a, Kl. 5 o un intervallo come 3/4); un giocatore senza una classe riconoscibile non appartiene ad alcuna categoria di classe.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Configurazione dei premi",
          "content": "Definisci i premi per posizione della classifica generale — l'importo e come lo dividono i giocatori a pari merito; la lista premi li assegna (un torneo a eliminazione diretta secondo il suo tabellone, un torneo a più fasi secondo la classifica finale). Premi di categoria: in «Premi di categoria» ogni categoria (scheda Categorie) riceve il suo 1°, 2°, … premio; va ai migliori della categoria nella stessa classifica e non viene diviso (decidono gli spareggi). «Premi non cumulabili» (predefinito): un giocatore riceve un solo premio, il più alto, a parità d'importo il premio assoluto; l'altro premio passa al giocatore successivo. «A unità intere» arrotonda per difetto i premi divisi e dà le unità avanzate una ciascuna ai giocatori meglio classificati. I tornei a squadre non assegnano premi di categoria."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Gestione delle iscrizioni",
      "icon": "📋",
      "items": [
        {
          "title": "Gestione delle iscrizioni online",
          "content": "Sotto 'Registrations', è possibile vedere tutte le registrazioni online in arrivo. È possibile approvarli o rifiutarli singolarmente o in massa.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Attivare/disattivare le iscrizioni",
          "content": "Nella configurazione del torneo, è possibile attivare e disattivare la registrazione online. Una volta abilitato, il link di registrazione appare nella pagina del torneo pubblico."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Pubblicazione",
      "icon": "🌐",
      "items": [
        {
          "title": "Pubblicare un torneo",
          "content": "Utilizzare il gioco Editor per rendere il vostro torneo pubblicamente visibile. Finché un torneo non è pubblicato, è visibile solo agli utenti registrati con accesso."
        },
        {
          "title": "Slug pubblico",
          "content": "Assegnare un slug leggibile per un URL pulito (ad esempio, /public/tournaments/club-championship-2026). Senza slitta, l'ID interno viene utilizzato."
        },
        {
          "title": "Cosa diventa pubblico?",
          "content": "Classifica, abbinamenti, tabella incrociata, lista dei giocatori, e calendario dei turni. Opzionalmente anche la registrazione online e il portale del giocatore."
        },
        {
          "title": "Notifiche push per i giocatori",
          "content": "Giocatori, genitori e allenatori possono usare «Avvisami» nella pagina pubblica del torneo per ricevere una notifica quando un turno viene abbinato. Non devi fare nulla: non c'è un passaggio di pubblicazione, le notifiche partono pochi secondi dopo il salvataggio del turno. L'anteprima degli abbinamenti non invia nulla; i tornei non pubblicati e le copie di prova non inviano mai nulla. Quando modifichi gli abbinamenti, solo i giocatori interessati ricevono una notifica «modificato»; quando cancelli un turno, i suoi giocatori ricevono «ritirati». Non vedi chi segue — le iscrizioni sono anonime. Dopo il ripristino di un backup, tutti devono iscriversi di nuovo. Il pulsante compare solo se il gestore del sito ha configurato le notifiche push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Report ed esportazioni",
      "icon": "🖨️",
      "items": [
        {
          "title": "Tabella incrociata",
          "content": "Generare tabelle incrociate stampate con tutti i risultati. Ideale per postare presso la sede e per i siti web del club."
        },
        {
          "title": "Statistiche",
          "content": "Statistiche del torneo con una panoramica della distribuzione dei risultati, sviluppo della valutazione e altre metriche."
        },
        {
          "title": "Layout di report personalizzati",
          "content": "Creare e salvare i layout delle colonne personalizzati per i report. Scegliere quali colonne (nome, club, valutazione, punti, spareggi, ecc.) appaiono in quale ordine.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Esportazione di Excel",
          "content": "Esportare elenchi dei giocatori, classifiche e risultati come file Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Configurazione del kiosk (display in sala)",
      "icon": "📺",
      "items": [
        {
          "title": "Pagina di configurazione",
          "content": "A /public/kiosk/±slug>/setup c'è una forma pubblica che costruisce l'URL del kiosk: caselle di controllo per la vista (pairings, standings, ultimi risultati, tabella incrociata, tabellone KO, classifica a squadre), ruotare on/off, intervallo (5–600 s), titolo personalizzato e URL esterni da incorporare. 'Launch kiosk' apre l'URL in una nuova scheda che è possibile eseguire lo schermo intero.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "Parametri dell'URL",
          "content": "La configurazione risiede interamente nei parametri della query — non serve alcuna riga nel DB. Esempio: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Puoi salvare un URL per ogni TV (ad es. Sala A: abbinamenti + classifica; Sala B: tabellone KO + iframe dello sponsor).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Inserimento del risultato da parte del giocatore (submit=1)",
          "content": "Per i singoli tornei, `submit=1` consente una finestra di dialogo tap-to-search. I giocatori toccano il loro nome, vedono il loro abbinamento e segnalano il risultato. La sottomissione atterra in /tournaments/ <id>/risultati con un badge 'Kiosk', in attesa della vostra approvazione. I tornei di squadra rimangono in sola lettura sul kiosk.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Integrazione di pagine esterne",
          "content": "È possibile ruotare pagine web arbitrarie tra le viste del torneo (pagine, orari, federazioni). Essi sono incorporati come iframes — alcuni siti bloccano questo via X-Frame-Options/CSP, che superfici visibilmente a runtime."
        },
        {
          "title": "Aggiornamento",
          "content": "Il kiosk sonda i dati ogni `interval` secondi in background. Nuovi abbinamenti e risultati appaiono automaticamente senza un aggiornamento manuale."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "Esportazione DWZ, TRF e SWT",
      "icon": "📤",
      "items": [
        {
          "title": "Esportazione DWZ (XML Wertungsportal)",
          "content": "Esporta il torneo come file di torneo DWZ (schema DSB_DWZ_TournamentReport 2.5) per la segnalazione al Wertungsportal della Federazione scacchistica tedesca (DSB). Il file contiene tutti i dati dei giocatori e le partite nel formato ufficiale ed è disponibile per tutti i tipi di torneo.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Esportazione TRF",
          "content": "Esporta in formato TRF (Tournament Report File) per il calcolo della valutazione FIDE. Il formato standard per i tornei internazionali.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Esportazione SWT (SwissChess, sperimentale)",
          "content": "Esporta il torneo come file SwissChess .SWT per proseguirlo in SwissChess o inviarlo da lì: tornei individuali e a squadre a sistema svizzero e all'italiana; un WAM viene scaricato come ZIP con un file .SWT per ogni girone, e un torneo a più fasi offre un file per ogni fase a sistema svizzero o all'italiana. I tornei a eliminazione diretta non vengono esportati. L'esportazione è sperimentale: finora è stata verificata solo reimportandola, non ancora in SwissChess stesso. Prima del download una finestra di dialogo mostra cosa è stato accorciato o omesso — apri il file in SwissChess e controlla elenchi, tabella incrociata e risultati prima di farci affidamento.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Backup e utilità",
      "icon": "🛠️",
      "items": [
        {
          "title": "Backup del torneo",
          "content": "Crea un backup completo del tuo torneo come file. Contiene tutti i giocatori, turni, abbinamenti e risultati."
        },
        {
          "title": "Duplica torneo",
          "content": "Crea una copia di un torneo esistente con tutte le impostazioni e i giocatori, ma senza turni. Ideale per tornei ricorrenti. Una copia di prova può anche riprendere i turni e i risultati, per provare qualcosa senza toccare l'originale."
        },
        {
          "title": "Converti il formato del torneo",
          "content": "Converti un torneo in un altro formato della stessa famiglia — individuale o a squadre (ad es. Swiss → girone all'italiana). Prima del turno 1 viene convertito l'intero torneo. Dopo turni giocati, questi restano e il turno successivo viene abbinato con il nuovo sistema; un'eliminazione diretta viene aggiunta come nuova fase dopo una selezione. Le conversioni non possibili (ad es. da un'eliminazione diretta o verso WAM) vengono rifiutate con una spiegazione e una soluzione alternativa."
        },
        {
          "title": "Dividere il torneo",
          "content": "Spaccare un torneo in più tornei — ad esempio, per categorie o gruppi. Utile per tornei con classi di valutazione separate.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "Tornei WAM",
      "icon": "🎯",
      "items": [
        {
          "title": "Assegnazione ai gruppi",
          "content": "In modalità WAM si divide per la prima volta il campo in gruppi. La finestra di dialogo 'Assign Groups' offre distribuzione serpentina, sequenziale e casuale. Le dimensioni del gruppo sono bilanciate automaticamente.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Svolgimento",
          "content": "Un WAM si svolge in fasi: assegnazione dei gironi → girone all'italiana in ogni girone (tutto il calendario in una volta) → facoltativamente una fase a eliminazione diretta → classifica finale. L'eliminazione diretta è una fase a sé, con propri abbinamenti, risultati e scheda di classifica."
        },
        {
          "title": "Classifiche dei gruppi",
          "content": "Ogni gruppo ha un proprio classifica con punti e spareggi. La pagina del torneo pubblico rende tutte le tabelle di gruppo fianco a fianco, e la classifica finale li fonde con le regole configurate."
        },
        {
          "title": "Fase a eliminazione diretta nel WAM",
          "content": "Giocati i turni dei gironi, convertite il WAM in eliminazione diretta dalla panoramica; i turni dei gironi non ancora giocati vengono eliminati dopo la vostra conferma. Da ogni girone passa lo stesso numero di giocatori (al massimo quanti giocatori attivi ha il girone più piccolo), prima i vincitori dei gironi, collocati incrociando i gironi: con due gironi A1 incontra B2 e B1 incontra A2. Con un numero pari di gironi due giocatori dello stesso girone non si incontrano mai al primo turno a eliminazione diretta; con un numero dispari può succedere. Il tabellone si abbina come ogni eliminazione diretta (singola o doppia); i giocatori non qualificati sono classificati nella classifica finale secondo il loro piazzamento nel girone."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Tornei a eliminazione diretta",
      "icon": "🥇",
      "items": [
        {
          "title": "Teste di serie e generazione del tabellone",
          "content": "Per un torneo a eliminazione diretta scegli il metodo di assegnazione delle teste di serie (per rating, casuale o manuale). Il tabellone è generato da lì — per i campi non-power-of-two, i byes sono posizionati nel giro 1. Knockout Team (KNOCKOUT TEAM) è anche supportato.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Avanzamento",
          "content": "Dopo ogni turno i vincitori avanzano automaticamente nel turno successivo. Per Knockout Team, il risultato del team (costi di bordo o punti di corrispondenza, a seconda della configurazione) aumenta l'avanzamento."
        },
        {
          "title": "Finale per il 3º posto",
          "content": "È possibile attivare un terzo posto tra i perdenti di semifinale. È abbinato in parallelo con la finale e contato nella classifica finale.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Collaboratori e permessi",
      "icon": "🤝",
      "items": [
        {
          "title": "Invita i collaboratori",
          "content": "Puoi invitare altri arbiteri come collaboratori del tuo torneo. La schermata di configurazione mostra una lista di collaboratori con distintivi di ruolo. La ricerca supporta l'impaginazione in modo che tutti gli arbiteri siano reperibili anche nelle federazioni più grandi.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Permesso FULL",
          "content": "Con il permesso FULL un collaboratore può fare tutto il possibile: cambiare le impostazioni del torneo, configurare spareggi, invitare ulteriori collaboratori.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Permesso OPERATIONS",
          "content": "OPERATIONS permette a un collaboratore di eseguire il torneo live — generare turni, inserire risultati, aggiungere giocatori, gestire le registrazioni, eseguire il check-in — senza cambiare le impostazioni fondamentali del torneo. Ideale per assistenti arbiters durante il giorno di gioco.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Importa e aggiorna da un file SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "Quale file?",
          "content": "Il file del torneo (.SWT) come lo salva SwissChess nella cartella del torneo, non il file .SWK, .TMP o .BAK. Un backup di turno (.R01, .R02, …) funziona se rinominato in .SWT. Tornei svizzeri e all’italiana individuali, svizzeri e all’italiana a squadre; nessun file a eliminazione diretta; al massimo 2 MiB. I file di SwissChess 8 sono supportati; un file con un altro formato viene rifiutato con una spiegazione (cosa è stato trovato, dove — turno, scacchiera, giocatore —, quale file è atteso e cosa fare), mai interpretato male.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Aggiornare un torneo dal suo file",
          "content": "Se gestite il torneo in SwissChess, caricate il suo file .SWT dopo ogni abbinamento o inserimento di risultati con “Aggiorna da SWT” (panoramica del torneo, oppure sopra gli abbinamenti): il torneo diventa lo specchio del file. Prima che venga scritto qualcosa, la finestra mostra ogni modifica — giocatori riconosciuti, aggiunti, rimossi, ritirati, turni e risultati modificati. I giocatori vengono abbinati uno per uno: ID FIDE, ID persona DSB (PKZ), ZPS e numero di tessera, nome con data di nascita, nome univoco — mai tirando a indovinare. I giocatori riconosciuti mantengono il collegamento al profilo, il check-in e l’iscrizione; le impostazioni del torneo (nome, spareggi, visibilità, evento) restano. Un backup “Prima dell’aggiornamento SWT” viene salvato per primo e ripristina tutto.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Quando l’aggiornamento viene rifiutato o chiede conferma",
          "content": "Rifiutato (non cambia nulla, il messaggio indica le righe): due giocatori con lo stesso nome e senza ID FIDE, PKZ o data di nascita, uno stesso ID due volte, due squadre con lo stesso nome, un file di altro tipo (individuale invece che a squadre, altro numero di scacchiere), un torneo a eliminazione diretta, WAM o a più fasi. Con richiesta di conferma (una sola volta): il primo aggiornamento di un torneo non creato dal file, un torneo concluso, un file in cui pochi giocatori vengono riconosciuti, un file più vecchio di quanto inserito qui e la rimozione di giocatori con un account, un’iscrizione o un check-in. Suggerimento: assegnate ai giocatori un ID FIDE, un PKZ o una data di nascita in SwissChess: così ogni caricamento li riconosce con certezza.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Creare un torneo da TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Importazione FIDE TRF",
          "content": "La finestra di dialogo di importazione TRF consente di creare un torneo completo da un FIDE TRF (Tournament Report File) — compresi giocatori, turni, abbinamenti e risultati. Utile per continuare un torneo iniziato in un altro strumento, o importare un torneo di archivio per l'analisi. I file SwissChess .SWT si possono importare anche direttamente con \"Importa SWT\" nella pagina dei tornei: tornei individuali e a squadre a sistema svizzero e all'italiana (un file di girone WAM viene importato come girone all'italiana), niente file a eliminazione diretta; le impostazioni degli spareggi non vengono prese dal file, e il punteggio a squadre viene letto dal file quando lo riporta, altrimenti si assumono punti squadra 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Stato dedotto dai turni",
          "content": "I tornei importati ora ottengono lo status giusto invece di sempre 'SETUP': tutti i turni giocati → COMPLETED, alcuni → IN PROGRESS, nessuno → SETUP. Se un torneo finito non ha data di fine, è riempito di nuovo dalla data di inizio — altrimenti eventi finiti importati da TRF sarebbero silenziosamente scomparsi dall'atterraggio pubblico.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Formato della data tedesca (DD.MM.YYYY)",
          "content": "L'importatore ora riconosce anche il formato punteggiato tedesco 'DD.MM.YYYYY' utilizzato da Swiss-Chess nei suoi file TRF — non solo le date ISO.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Profilo pubblico dell'arbitro",
      "icon": "🪪",
      "items": [
        {
          "title": "Pagina del profilo /public/arbiters/…",
          "content": "Impostare facoltativamente un profilo di arbiter pubblico: lista filtrabile e impaginata di tornei che hai diretto, statistiche, branding e social link. Di default di visibilità a privato — si opta volutamente da /account/profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Rivendicare alias TRF",
          "content": "Le importazioni di TRF raccolgono i nomi dei principali destinatari come voci di ArbiterAlias — ogni variante dell'involucro. Pretendiamo alias sul tuo profilo e tutti i tornei corrispondenti sono aggregati sotto la tua identità.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Pagine segnaposto per nomi non rivendicati",
          "content": "Alias non reclamati ancora ottenere una pagina di stub pubblico leggero con un CTA 'Claim profile', quindi il sistema rimane navigabile anche prima che i profili siano attivamente impostati."
        },
        {
          "title": "Impostazioni del profilo (/account/profile)",
          "content": "/account/profile è dove si gestisce la visibilità, slug, identità, branding (logo, colore accento), social link, e la lista dei tuoi ArbiterAliases. I liquami sono unici — superficie dei conflitti come 409 'slugTaken'."
        },
        {
          "title": "API e feed pubblici",
          "content": "Ogni arbitro espone le API pubbliche (tornamenti, statistiche) più iCal e feed RSS, pronti per essere incorporati sui siti del club o iscriversi nei calendari.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Zona di pericolo (reset ed eliminazione)",
      "icon": "💣",
      "items": [
        {
          "title": "Chi può fare cosa",
          "content": "Reset and Delete siedono in fondo alla pagina /edit e sono visibili solo all'OWNER — i collaboratori con FULL non possono attivarli. Entrambe le azioni richiedono di digitare esattamente la slitta; il server ricontrolla la slitta prima di mutare.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Reset: azzerare il gioco",
          "content": "Reset scrive un auto-backup prima, poi cade transizionalmente tutti i turni (coscading pairings, board pairings, esclusioni, risultati), coppie proibite, registrazioni, check-in e magic-link tokens. I giocatori, le squadre, i membri e ogni tabella di configurazione sono tenuti. Lo stato rientra nel SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Elimina: cancellare tutto",
          "content": "Elimina rimuove completamente il torneo. Prima di poter confermare è necessario scaricare un backup JSON — TorneoBackup si blocca fuori del torneo e altrimenti sarebbe cascata con esso. La finestra di dialogo mostra un riassunto di impatto concreto ('7 turni, 224 partite, 64 giocatori verranno eliminati').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Avviso di backup automatico disattivato",
          "content": "Se il backup automatico è disattivato, la finestra di dialogo Reset lo chiama esplicitamente — è ancora possibile procedere, ma la scelta è consapevole."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Tornei a più fasi: costruire la sequenza di fasi",
      "icon": "🔗",
      "items": [
        {
          "title": "Che cos'è una fase?",
          "content": "Un torneo può essere composto da più fasi consecutive, ad esempio una qualificazione svizzera seguita da una finale a eliminazione diretta. Rimane un torneo con un discorso pubblico; gironi, abbinamenti e classifiche pendono dal proprio palco. I tornei classici non sono interessati: internamente hanno esattamente una fase. Sono possibili fino a otto fasi.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Creare la sequenza di fasi nella procedura guidata",
          "content": "Il passaggio di tipo della procedura guidata offre una scheda \"A più fasi\". Viene quindi visualizzato il generatore di livelli: una carta per livello con nome, sistema, numero di turni e un blocco di configurazione comprimibile, riordinabile tramite trascinamento. Ogni carta tranne l'ultima porta una striscia di transizione; l'ultimo viene targato come classifica finale.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Modelli",
          "content": "Tre modelli riempiono il builder in un clic: \"Qualificazioni + finale\" (Svizzera come qualificazione, poi eliminazione diretta), \"Gruppi + eliminazione diretta\" (gruppi all'italiana, i leader dei gironi avanzano a eliminazione diretta) e \"Torneo di piazzamento\" (Svizzera, quindi un girone che gioca ogni posto). Tutto rimane modificabile in seguito.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Assistente ai suggerimenti",
          "content": "Inserisci il numero previsto di giocatori o squadre (facoltativamente i turni disponibili come budget) e l'assistente propone le suddivisioni corrispondenti, ad es. 'x turni di Svizzera, poi un ko con la top n'. \"Applica\" trasforma il suggerimento in fasi; \"Ignora\" lo elimina."
        },
        {
          "title": "Sistemi per fase",
          "content": "Disponibili per fase: sistema svizzero, girone all'italiana (facoltativamente diviso in 2–26 gironi, facoltativamente andata e ritorno), eliminazione diretta, tabellone di piazzamento, oltre alle varianti a squadre: svizzero a squadre, girone a squadre ed eliminazione diretta a squadre. Regole: fasi a squadre e individuali non possono susseguirsi direttamente, un tabellone di piazzamento non può essere la prima fase ed è per ora solo individuale. Il WAM non è offerto qui: un torneo WAM ottiene la sua fase a eliminazione diretta convertendolo in eliminazione diretta dopo i turni dei gironi (vedi Tornei WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Regola di transizione per fase",
          "content": "Ogni fase tranne l'ultima richiede una regola di passaggio: quanti passano ('primi K', almeno 2, o 'primi K per girone', almeno 1 per girone) e come vengono collocati nella fase successiva — 'mantieni la posizione', 'incrocia i gironi (serpentina)', 'mappa di testa di serie fissa' o 'manuale alla chiusura'. Una fase divisa in gironi deve usare 'primi K per girone'. Una fase a eliminazione diretta accetta qualsiasi numero di qualificati: le prime teste di serie ricevono un turno di riposo fino alla potenza di due successiva. Solo un tabellone di piazzamento impostato su 'rifiuta e segnala' richiede una potenza di due — salvo con la regola di parità 'passano tutti i pari merito'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "La sequenza di fasi si blocca quando esiste il turno 1",
          "content": "Le fasi possono essere create, riordinate ed eliminate mentre il torneo è in fase di impostazione e non è stato generato alcun turni; dopodiché la sequenza di fasi viene bloccato. Il sistema di abbinamento di una fase è in ogni caso immutabile e l'ultima fase rimanente non può essere eliminata. Il costruttore effettua una validazione continua e segnala i problemi sulla scheda che li causano.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Tornei a più fasi: transizioni e classifica finale",
      "icon": "🏁",
      "items": [
        {
          "title": "Navigazione tra le fasi",
          "content": "La pagina degli abbinamenti mostra uno stepper con ogni fase, il suo stato (in sospeso, attivo, completato), il numero di turni giocati e un badge spareggio ove applicabile. I turni vengono generati sempre e solo nella fase attiva; i controlli di generazione sono nascosti nelle schede delle altre fasi."
        },
        {
          "title": "Conferma dei qualificati",
          "content": "Una volta completata una fase, viene visualizzato \"Chiudi fase → Rivedi avanzamento\". La finestra di dialogo mostra la tabella con la linea di taglio, le qualificazioni e i partecipanti eliminati, il tie-break che ha deciso, più il seeding della fase successiva o il girone del primo turno. Solo dopo \"Conferma avanzamento\" è possibile generare il turno successivo. Se nel frattempo la classifica cambia, l'anteprima si ricarica e deve essere confermata nuovamente.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Parità al limite di qualificazione",
          "content": "Tre politiche configurabili: \"decide lo spareggio\" (impostazione predefinita: se anche ogni spareggio è uguale, scegli tu stesso le qualificazioni), \"spareggio\" (viene inserita una fase di spareggio) e \"tutti i partecipanti in parità avanzano\" (il tabellone è completato con bye fino alla successiva potenza di due). I concorrenti ritirati non avanzano mai; i successivi partecipanti attivi si spostano verso l'alto e la finestra di dialogo lo dice.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Fasi di spareggio",
          "content": "Uno spareggio tra esattamente due partecipanti viene generato come una fase a eliminazione diretta e quindi rientra nella catena di tie-break a eliminazione diretta configurata se viene pareggiato; tre o più partecipanti giocano un singolo girone all'italiana. Le qualificazioni già definite vengono scritte immediatamente nella fase successiva e i vincitori dei spareggio vengono aggiunti successivamente. Se più gruppi sono collegati contemporaneamente al proprio confine, è possibile solo la selezione manuale; I spareggio a squadre funzionano esattamente con due squadre.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Selezione manuale, riapertura, registro delle modifiche",
          "content": "Puoi anche impostare manualmente i qualificatori nella finestra di dialogo; una selezione che si discosta dall'ordine calcolato viene confermata ancora una volta e registrata con il tuo nome. La \"fase di riapertura\" annulla una chiusura: le qualificazioni confermate vengono scartate e la fase successiva perde il proprio elenco. Funziona solo mentre la fase successiva (o uno spareggio inserito) non ha ancora turni. Entrambe le azioni vengono visualizzate nel registro delle attività come \"fase chiusa\"/\"fase riaperta\".",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Turno di piazzamento",
          "content": "Un girone di piazzamento gioca ogni posto invece che solo il vincitore: i perdenti continuano a giocare per i posti più bassi, i turni sono etichettati come \"turno di piazzamento n\" e le singole partite si leggono come \"partita per il posto 5\". Ha bisogno di un campo potenza di due: nel builder puoi scegliere tra \"pad with byes\" e \"reject and report\". I bye vanno alle prime teste di serie."
        },
        {
          "title": "Viste delle fasi, classifica finale ed esportazioni",
          "content": "La pagina del torneo pubblico, gli abbinamenti e il tavolo incrociato ottengono tutti una scheda della fase; una fase a eliminazione diretta mostra il tabellone invece della tabella a croce. Una volta completata l'ultima fase, la scheda \"Classifica finale\" unisce tutte le fasi: chi ha ottenuto ulteriori posizioni si classifica davanti a tutti quelli eliminati in precedenza. L'esportazione Excel scrive un foglio per fase più un foglio complessivo (con un banner di classifica parziale mentre il torneo è ancora in corso). TRF16 può contenere solo una fase per file, quindi la panoramica del torneo mostra un pulsante TRF per fase esportabile (solo fasi con sistema svizzero e girone all'italiana, nessuna fase a eliminazione diretta, piazzamento o spareggio). L'esportazione DWZ, invece, copre l'intero torneo in tutte le fasi.",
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
      "title": "Varianti a eliminazione diretta: doppia eliminazione e spareggi",
      "icon": "🌳",
      "items": [
        {
          "title": "Eliminazione singola e doppia",
          "content": "In \"Impostazioni Knockout\" scegli il formato del girone: eliminazione singola o doppia. Nella doppia eliminazione un perdente dal girone dei vincitori cade nel girone dei perdenti e viene eliminato solo dopo una seconda sconfitta; i perdenti del tabellone dei vincitori incontrano i vincitori del tabellone dei perdenti corrispondente, quindi non c'è una rivincita immediata. La doppia eliminazione non è ancora disponibile per le squadre a eliminazione diretta: l'impostazione può essere salvata, ma la generazione del turno 1 viene quindi rifiutata.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Modalità della finalissima",
          "content": "Solo doppia eliminazione: con la 'finale singola (nessun reset)' il vincitore della gran finale vince il torneo anche se proviene dal girone dei perdenti. Con il \"reset del girone (doppia finale equa)\" viene programmata una partita di reset singolo se il giocatore del girone dei perdenti vince la prima finale - quindi entrambi hanno esattamente una sconfitta. Una finale sorteggiata deve sempre essere decisa manualmente.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Regole di spareggio per gli incontri patti",
          "content": "Quattro modalità: \"manuale\" (l'arbitro sceglie il vincitore), \"solo armageddon\", \"spareggio blitz → armageddon\" e \"catena FIDE: rapido → blitz → armageddon\". Le fasi Rapid e Blitz sono due partite ciascuna, Armageddon è una. Armageddon è asimmetrico: il Bianco deve vincere, un pareggio conta come una vittoria del Nero, motivo per cui la catena termina sempre lì. Accanto sono configurati i controlli temporali per Rapid, Blitz e Armageddon (Bianco/Nero).",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Come si svolge un turno di spareggio",
          "content": "Quando generi il turno successivo, il sistema crea un turno di tie-break separato solo per le partite pareggiate, contenente solo gli abbinamenti interessati ed etichettato con la sua fase (spareggio rapido, spareggio blitz, armageddon). Gioca quel turno, quindi genera nuovamente il turno successivo. Per le squadre, rigioca rapidamente e in modo blitz tutti i tabelloni mentre Armageddon è solo il tabellone 1, con le probabilità di pareggio che vanno alla squadra in trasferta."
        },
        {
          "title": "Risolvere a mano gli incontri patti",
          "content": "In modalità 'manuale' - ovvero una volta esaurita la catena - il sistema segnala che almeno una partita è finita in parità. La finestra di dialogo \"Risolvi partite a eliminazione diretta pareggiate\" ti consente di scegliere un vincitore per partita e generare il turno successivo da lì. La decisione viene controllata e può essere sovrascritta selezionando nuovamente."
        },
        {
          "title": "Cosa si blocca dopo il turno 1",
          "content": "Non appena viene abbinato il primo turno, il formato del girone, le partite per incontro e il metodo di seeding vengono bloccati (HTTP 409); la politica del tie-break e i suoi controlli temporali rimangono modificabili. L'editor del seeding manuale con trascinamento è disponibile solo per i singoli knockout con metodo di seeding \"manuale\" e prima del primo turno. All'interno di una sequenza a più fasi, una fase a eliminazione diretta riceve le teste di serie dei qualificati dalla transizione, quindi il metodo di assegnazione delle teste di serie del torneo non si applica lì.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Viste ed etichette dei turni",
          "content": "Nella pagina degli abbinamenti puoi passare dal tabellone all'elenco dei turni; nella doppia eliminazione il girone dei vincitori, il girone dei perdenti e la finale vengono rappresentati separatamente. Il tabellone pubblico si trova in /public/tournaments/<slug>/bracket. Vengono derivate le etichette dei turni: finale, semifinale, quarti di finale, altrimenti \"ottavi di 16/32/...\", più \"perdenti R n\", \"gran finale\", \"gran finale (reset)\" e \"partita per il 3° posto\"."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lista, anteprima e file di report",
      "icon": "🧾",
      "items": [
        {
          "title": "Da dove proviene l'elenco DWZ",
          "content": "L'elenco DWZ non viene caricato ma sincronizzato automaticamente tramite l'interfaccia REST del portale di valutazione della federazione tedesca. Su /rating-lists appare l'elenco DWZ con il suo periodo di validità, numero di giocatori e data di importazione; i pulsanti di caricamento e risincronizzazione si applicano solo agli elenchi FIDE.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Sincronizzazione giornaliera",
          "content": "La sincronizzazione DWZ viene eseguita ogni giorno alle 03:00 e all'avvio del server se l'elenco esistente è più vecchio di sette giorni. Se i dati del portale di valutazione non sono cambiati dall'ultima importazione, l'importazione viene saltata: un elenco che sembra \"non aggiornato\" è solitamente corretto e non interrotto. Una reimportazione forzata è disponibile solo tramite l'attivatore del processo di amministrazione. Ogni esecuzione produce una voce di lavoro; Le importazioni DWZ e FIDE si bloccano a vicenda in modo che il server non effettui mai due importazioni di grandi dimensioni contemporaneamente.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Anteprima DWZ all'interno di un torneo",
          "content": "La colonna 'Anteprima DWZ' stima il nuovo DWZ dopo ogni turno seguendo le normative tedesche sul rating (coefficiente di sviluppo con accelerazione giovanile inferiore a 20 e frenata inferiore a DWZ 1300 con punteggio negativo). Rinunce e bye vengono ignorati. I giocatori senza punteggio ottengono un primo DWZ solo dopo almeno cinque partite contro avversari con punteggio. La base è il punteggio congelato all'inizio del torneo. L'anteprima è esplicitamente non ufficiale: la valutazione della federazione è autorevole.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "L'indice DWZ è importante",
          "content": "Un DWZ viene visualizzato come \"rating - indice\" (ad es. 1900 - 65). L'indice limita l'entità dello spostamento di una valutazione e proviene automaticamente dall'elenco DWZ. Per un giocatore iscritto manualmente senza indice, l'anteprima utilizza il limite massimo per i giocatori affermati anziché il limite molto ristretto per principianti. Un DWZ pari a 0 significa \"nessuna classificazione nazionale\": i membri della federazione senza DWZ appaiono in questo modo nell'elenco."
        },
        {
          "title": "Produzione del file di report DWZ",
          "content": "'Esporta DWZ' nella panoramica del torneo produce il file XML per il portale di valutazione (schema DSB_DWZ_TournamentReport 2.5), per ogni tipo di torneo. Sono inclusi solo i turni completati; Sono esclusi i turni di tie-break a eliminazione diretta (rapido, blitz, armageddon), mentre sono incluse le fasi di spareggio. Gli eventi di squadra vengono riportati tabellone per tabellone come partite individuali. L'identificatore del torneo rimane stabile attraverso esportazioni ripetute in modo che le correzioni possano essere abbinate.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Cosa richiede l'esportazione",
          "content": "Se mancano i dati obbligatori, l'esportazione si interrompe con un elenco concreto di difetti invece di produrre un file inutilizzabile: sede, controllo orario, data di inizio, un numero valido di turni, almeno due partecipanti, almeno un gioco classificabile, più un anno di nascita e un grado di partenza unico per ogni giocatore. Il messaggio nomina i giocatori interessati: inserisci i dati ed esporta nuovamente.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Ricerca giocatori della federazione pubblica",
          "content": "La ricerca nella lista DWZ funziona anche senza login (autoregistrazione, ricerca giocatori): almeno due caratteri, limitata a 30 richieste per IP al minuto. Un giocatore della federazione ha un record per club: quello attivo è autorevole e determina il club mostrato."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Procedura guidata & Modalità esperto",
      "icon": "🧭",
      "items": [
        {
          "title": "Procedura guidata",
          "content": "I nuovi tornei vengono creati in /tournaments/new in cinque passaggi: tipo, nozioni di base, formato turni &, punteggio &, revisione & creazione. Selezionando la scheda \"Multi-fase\" nel passaggio del tipo si aggiunge il passaggio della sequenza di fasi. La fase di revisione mostra esattamente cosa verrà salvato.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Suggerimento del numero di turni",
          "content": "Inserisci il numero previsto di giocatori e la procedura guidata suggerisce il conteggio dei turni (ad esempio 5 turni fino a 8 giocatori, 7 fino a 32, 9 fino a 64). Il dato è consultivo e non viene memorizzato. Per i tornei all'italiana e ad eliminazione diretta il conteggio dei turni viene comunque derivato dalla lista dei giocatori."
        },
        {
          "title": "Modalità esperto",
          "content": "'Passa alla modalità esperto' apre /tournaments/new/expert con lo stesso modulo delle impostazioni del torneo — tutte le schede in un'unica schermata, senza guida passo dopo passo. Il salvataggio segue lo stesso percorso, quindi il risultato è identico.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Trasmissione della partita in diretta",
      "icon": "🎥",
      "items": [
        {
          "title": "Tre tipi di fonti",
          "content": "La scheda \"Trasmissione\" consente di impostare una sorgente live: \"URL PGN\" (un file PGN continuamente aggiornato pubblicato da DGT LiveChess, LiveChess Cloud o trasmissioni Lichess), \"Caricamento PGN\" (un file fino a 2 MB; il ricaricamento sostituisce i giochi precedenti) o \"DGT LiveChess\" (una connessione diretta al server LiveChess sulla rete della sede, con un pulsante \"Connessione di prova\"). L'intervallo di polling è configurabile.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relay per installazioni cloud",
          "content": "Se OpenPairing viene eseguito nel cloud, non può raggiungere la rete della sede. In tal caso, esegui lo script di inoltro in bundle (scripts/broadcast-relay.ts) sul laptop del torneo con l'indirizzo di LiveChess, l'URL di ingest e il token mostrato quando è stata creata la fonte; spinge i giochi verso l'esterno.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Associare le partite agli abbinamenti",
          "content": "I giochi vengono abbinati agli abbinamenti in questo ordine: una mappatura manuale, quindi il numero del tabellone dal PGN (con un offset del numero del tabellone configurabile) e infine la corrispondenza del nome. Se rimane ambiguo, il gioco viene contrassegnato come senza corrispondenza e mai indovinato: puoi assegnarlo tu stesso nella finestra di dialogo.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Risultati della trasmissione",
          "content": "Facoltativamente la trasmissione può suggerire risultati. I suggerimenti finiscono nella stessa coda degli invii dei giocatori e non vengono mai applicati automaticamente: l'approvazione rimane con te.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Pagina pubblica delle partite",
          "content": "Gli spettatori guardano i tabelloni su /public/tournaments/<slug>/games: diagramma, orologi, risultati e un visualizzatore di gioco per seguire le mosse; i giochi dal vivo vengono ordinati per primi e la pagina si aggiorna automaticamente. È possibile scaricare il PGN di un girone o dell'intero torneo. Le partite di Chess960 vengono analizzate correttamente.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Immagini, foto e testo del torneo",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner e galleria fotografica",
          "content": "La scheda \"Media\" è dove carichi un banner per la parte superiore della pagina pubblica del torneo e fino a 20 foto della galleria (5 MB ciascuna, JPEG/PNG/WebP; vengono ridimensionate lato server e archiviate come WebP). Riordinali trascinandoli; le didascalie sono facoltative.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Approvazione delle foto dei giocatori",
          "content": "I giocatori possono contribuire con le proprie foto attraverso il portale. Appaiono solo dopo la tua approvazione nella sezione \"in attesa di approvazione\"; solo le immagini della galleria approvate sono pubbliche. I sottotitoli vengono rimossi dal lato server HTML.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Descrizione del torneo",
          "content": "La scheda \"Descrizione\" contiene un editor di testo ricco (titoli, elenchi, citazioni, collegamenti, tabelle) per il testo del torneo in formato libero mostrato sulla pagina pubblica. Il testo può essere mantenuto sia in tedesco che in inglese."
        },
        {
          "title": "Importare un annuncio esistente",
          "content": "Invece di riscrivere, carica un annuncio esistente in formato.docx,.odt,.pdf o.rtf (max. 10 MB). Il testo viene convertito e rimane modificabile nell'editor; le immagini non vengono trasferite. Controllalo prima di salvare: l'importazione sostituisce il testo corrente.",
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
      "title": "Registro attività e contestazioni dei risultati",
      "icon": "📜",
      "items": [
        {
          "title": "Cronologia del torneo",
          "content": "La scheda \"Attività\" registra ogni modifica apportata al torneo, dalla generazione degli abbinamenti alle correzioni dei risultati fino alla chiusura di una fase. Filtra per gravità (informazioni, avviso, critica), attore (arbitro, sistema, giocatore nel portale), entità e intervallo di tempo; ogni voce si espande in un confronto prima/dopo. Il proprietario può esportare il registro come CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Cronologia pubblica",
          "content": "Un sottoinsieme degli eventi appare anche in /public/tournaments/<slug>/activity. I campi personali (e-mail, telefono, data di nascita, indirizzo, iscrizione e numeri FIDE) vengono eliminati e gli eventi interni rimangono del tutto privati.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Contestazioni dei risultati",
          "content": "Quando un giocatore contesta un risultato confermato, viene creata una controversia. /tournaments/<id>/disputes elenca ogni caso con turno, giocatori, risultato dichiarato, motivo e stato (in sospeso, risolto, rifiutato). La pagina attualmente non è collegata dalla tabstrip e viene aperta tramite il suo indirizzo. La risoluzione di una controversia può portare a un risultato corretto: viene riscritto nell'abbinamento, nel risultato del tabellone e nel punteggio del turno e verificato.",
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
      "title": "Backup, ripristino e importazione",
      "icon": "💾",
      "items": [
        {
          "title": "Punti di ripristino automatici",
          "content": "Prima di operazioni rischiose il sistema esegue un backup da solo. L'attivatore è elencato accanto: generazione dell'abbinamento, abbinamento rigenerato, abbinamento modificato, risultato sovrascritto, eliminazione del turno, importazione di giocatori in blocco, conversione del tipo, prima del ripristino - più \"manuale\" per i punti creati tu stesso.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Ripristino e download",
          "content": "Nella scheda \"Backup\" ogni punto può essere scaricato, eliminato o ripristinato. Il ripristino sostituisce tutti i dati del torneo corrente con i dati del backup: la finestra di dialogo indica che l'operazione non può essere annullata e viene creato automaticamente un punto \"prima del ripristino\"."
        },
        {
          "title": "Creazione di un torneo da un file di backup",
          "content": "L'elenco dei tornei offre \"Importa backup\": un file di backup JSON diventa un nuovo torneo, utile per riprendere un torneo da un'altra installazione o rendere nuovamente leggibile un evento archiviato.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Importazione da un URL TRF",
          "content": "\"Importa da URL\" recupera un file FIDE TRF direttamente da un indirizzo pubblico (ad esempio un'esportazione Lichess Swiss TRF o un collegamento prodotto da SwissChess, JaVaFo o bbpPairings) e crea un nuovo torneo con giocatori, turni e risultati. Sono accettati solo file TRF; gli indirizzi interni sono bloccati e le dimensioni e la durata sono limitate.",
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
          "title": "Attivarlo e scegliere la modalità",
          "content": "L'interruttore 'Chess960 (Fischer Random)' fa iniziare ogni partita da una posizione di parità; abbinamento, colori e classificazione rimangono invariati. La modalità posizione decide la frequenza con cui viene estratta una nuova posizione: una posizione per l'intero torneo, una per turno (la scelta abituale) o una per partita/tabellone.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Numeri di posizione",
          "content": "Le posizioni sono identificate dal loro numero Scharnagl da 0 a 959; il numero 518 è la classica posizione di partenza. Per la modalità 'una posizione per l'intero torneo' puoi appuntare un numero fisso; lasciando il campo vuoto, l'estrazione avviene in modo casuale quando viene generato il turno 1."
        },
        {
          "title": "Cambiare e sorteggiare di nuovo",
          "content": "'Cambia posizione' ti consente di impostare un altro numero per un turno o una singola partita, inserire un FEN Chess960 valido, sorteggiare di nuovo ogni partita di un turno; la FEN può essere copiata per schede e display. L'interruttore stesso di Chess960 si blocca una volta abbinato il turno 1: le posizioni per turno rimangono modificabili.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Altri strumenti per il giorno del torneo",
      "icon": "🧰",
      "items": [
        {
          "title": "Consultare i tornei di altri arbitri",
          "content": "In qualità di arbitro puoi leggere ogni torneo sulla piattaforma: panoramica, giocatori, squadre, abbinamenti, classifiche, report e impostazioni come superficie di sola visualizzazione, oltre alle esportazioni di dati TRF, DWZ ed Excel. Le aree con dati personali o sensibili rimangono nascoste: registro attività, elenco collaboratori, backup, registrazioni, check-in, media e controversie. Non puoi cambiare nulla, ciò richiede proprietà o collaborazione.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Pannello di check-in e QR",
          "content": "Quando il check-in è abilitato, la dashboard conta i giocatori registrati, in sospeso e totali e mostra il metodo per voce. \"Scansiona codice QR\" controlla i giocatori attraverso la fotocamera (i codici sono firmati e verificati lato server). 'Segna gli assenti come inattivi' contrassegna tutti i giocatori che non hanno effettuato il check-in come inattivi in ​​una volta sola, quindi non vengono abbinati.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Checklist prima degli abbinamenti",
          "content": "Nella pagina degli abbinamenti, la \"Lista di controllo\" apre una panoramica per giocatore con punteggio, cronologia dei colori in tutti i turni, avversari precedenti inclusi i loro punteggi e stato di galleggiamento (fluttuante su o giù). Questo è il classico controllo prima che un abbinamento venga pubblicato.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Compilazione automatica del programma",
          "content": "Nella scheda \"Pianificazione\", \"Compilazione automatica\" ricava ogni data dei turni dalla data di inizio, dall'ora di inizio e dall'intervallo (giornaliero, ogni 2 giorni, settimanale o un numero di ore gratuite). Le singole date possono essere sovrascritte successivamente; 'Cancella' ripristina tutto."
        },
        {
          "title": "Spostare i giocatori in un torneo collegato",
          "content": "Se qualcuno si è registrato nella sezione sbagliata, 'Sposta' lo trasferisce ad un altro torneo dello stesso evento. Funziona solo quando nessuno dei due tornei ha iniziato un turno; il grado di partenza, l'assegnazione della scacchiera e il punteggio di partenza congelata vengono ricalcolati nella destinazione e lo spostamento viene controllato.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Controlli prima del turno 1 e aiuti UX",
      "icon": "⚠️",
      "items": [
        {
          "title": "Avviso di ordinamento prima del turno 1",
          "content": "Prima dell'abbinamento del 1º turno, il sistema controlla se i partecipanti sono ordinati in base alla valutazione (e, per le squadre, l'ordine del consiglio è corretto). In caso contrario, un avviso elenca i giocatori interessati o tavole — e un brindisi udibile anche incendi, quindi il segnale non è perso se la finestra di dialogo è mancata. Si può abbinare comunque o risolvere il tipo prima.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Aiuto contestuale nelle impostazioni",
          "content": "Gli schermi di configurazione per spareggi, categorie e premi portano brevi spiegazioni in linea di ogni termine. Le opzioni Raramente utilizzate non richiedono più di tornare indietro al manuale.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Spareggi con due decimali",
          "content": "I valori di spareggio sono resi coerentemente con due punti decimali (ad esempio, 12,50 invece di 12,5). Questo evita confusione con i punti e corrisponde all'output del report in stile DSB."
        },
        {
          "title": "Iscrizione solo su invito",
          "content": "Nella configurazione del torneo è possibile contrassegnare l'evento come solo invito. Il sistema genera un token di registrazione segreto; la pagina di registrazione è raggiungibile solo tramite l'URL di token. Il torneo rimane pubblicamente visibile ma la partecipazione è controllata.",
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
      "title": "Panoramica del pannello di amministrazione",
      "icon": "🛡️",
      "items": [
        {
          "title": "Accesso via /admin",
          "content": "Gli utenti con il ruolo ADMIN o SUPER ADMIN ottengono una sezione dedicata sotto /admin con tre schede: Lavoro, Sistema e Utenti. I ruoli ARBITER, PLAYER e VIEWER non possono entrare e vengono reindirizzati a /tournaments (o /me per PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Ruoli e permessi",
          "content": "Cinque ruoli, il più basso al più alto accesso: VIEWER (riservato per un futuro ruolo di sola lettura arbitro-granted; non può essere assegnato in questa versione). PLAYER (dati del giocatore + accesso di lettura; può contenere più righe di giocatore collegate per conto di bambini o tirocinanti). ARBITER (campioni propri + collaborazioni accettate). ADMIN (tutti i tornei/events/rating-list, gestione utente per ruoli non-admin-tier). SUPER ADMIN (tutto sopra, oltre a promuovere altri nel livello di amministrazione, l'accesso a /api/admin/system, e lavori distruttivi come il backup-purge). Solo una SUPER ADMIN esistente può concedere ADMIN o SUPER ADMIN.",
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
      "title": "Impersonazione",
      "icon": "🎭",
      "items": [
        {
          "title": "Accedere come un altro utente",
          "content": "Dalla scheda Utenti, un ADMIN può impersonare un altro utente — utile per il supporto e la riproduzione di problemi segnalati. L'amministratore originale rimane collegato in background.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner e sicurezza",
          "content": "Mentre l'impersonazione è attiva, ogni pagina mostra un banner con il nome dell'utente impersonato e il nome dell'amministratore originale. Il banner si trova nel normale flusso di documenti (non appiccicoso), quindi non si sovrappone con il navbar."
        },
        {
          "title": "Terminare l'impersonificazione",
          "content": "POST /api/auth/end-impersonation termina la sessione e ripristina il conto originale. Chiamanti anonimi ottenere 401, autenticato chiamanti senza una impersonazione attiva ottenere 400 — codici di stato puliti per il monitoraggio.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Gestione utente",
      "icon": "👤",
      "items": [
        {
          "title": "Elenco e creazione utenti",
          "content": "La scheda Utenti elenca ogni account con e-mail, ruolo e data di creazione. \"Crea nuove\" disposizioni un utente con una password temporanea - che la password viene mostrata una volta."
        },
        {
          "title": "Cambia il ruolo",
          "content": "Un clic cambia il ruolo di un utente. Il sistema di boottrap admin è protetto contro la demozione accidentale — non può essere degradato a ARBITER o PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Reimposta la password",
          "content": "'Reset password' genera una nuova password temporanea per l'utente. L'utente è invitato a modificarlo nel prossimo login."
        },
        {
          "title": "Cancella utente",
          "content": "Cancellare una cascata di utenti attraverso i loro tornei per lo schema; dovrebbe essere fatto deliberatamente."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Job e avvii manuali",
      "icon": "⚙️",
      "items": [
        {
          "title": "Eseguire job",
          "content": "Dalla scheda Jobs è possibile attivare manualmente tre lavori di sfondo: DWZ sincronizzazione (re-import the rating list), DB backup (PostgreSQL dump), e backup purge (eliminare vecchi backup per politica di ritenzione). Ogni inizio registra una riga di JobRun.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Output in tempo reale (SSE)",
          "content": "Mentre un lavoro esegue i flussi di output al browser tramite Server-Sent Events. Vedete progressi, errori e stato finale senza ricaricare."
        },
        {
          "title": "Cronologia dei job",
          "content": "JobRuns persiste con timestamp di inizio / fine, durata, stato di uscita e un snippet di uscita. Utilizzare la storia per verificare, ad esempio, il cron di backup di ieri notte realmente è riuscito."
        },
        {
          "title": "Risincronizzazione forzata DWZ",
          "content": "Il grilletto manuale DWZ ignora la caching euristica e riporta completamente la lista DSB. Utile quando i dati stanti vengono utilizzati dopo una modifica dell'elenco.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Stato di sistema",
      "icon": "📈",
      "items": [
        {
          "title": "Database e migrazioni",
          "content": "La scheda System sonda la connessione DB e mostra l'ultima migrazione Prisma applicata. Aiutato a confermare che tutti i pod/contentori in esecuzione sono sullo stesso schema."
        },
        {
          "title": "Stato Cron",
          "content": "Per ogni cron incorporato (DWZ sincronizzazione, backup, purge di backup, riepilogo giornaliero) viene mostrato il timestamp dell'ultima esecuzione di successo. Una voce mancante significa che il lavoro non è stato eseguito o è disabilitato."
        },
        {
          "title": "Variabili dell'ambiente",
          "content": "Le variabili inv critiche (DATABASE URL, NEXTAUTH URL, SMTP *, ADMIN NOTIFICATION EMAIL, ecc.) sono elencate con il loro stato di presenza — i valori NON sono mostrati, solo \"set\" / \"missing\". Consente di individuare lacune di configurazione senza divulgare segreti.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informazioni sul runtime",
          "content": "La versione del nodo, il tempo del server e il tappo del nodo del contenitore (1536 MB) sono mostrati. Il tappo è intenzionale: si estendono situazioni fuori memoria prima che il kernel OOM-killer termina il processo."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Notifiche di errore",
      "icon": "📧",
      "items": [
        {
          "title": "Destinatario",
          "content": "Chiunque sia configurato in ADMIN NOTIFICATION EMAIL riceve messaggi di posta elettronica critici. Se unset, gli avvisi sono silenziosamente caduti — impostalo."
        },
        {
          "title": "Cosa fa scattare un avviso",
          "content": "Avvisi fuoco su: risposte HTTP 5xx, monitorati 4xx codici (403/409/413), importazioni fallite ( liste di raccolta, TRF), backup falliti, eccezioni non prese e aborti OOM.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplicazione",
          "content": "Gli errori identici sono a carbone su una finestra scorrevole (impronta digitale + categoria) quindi una tempesta 5xx non genera centinaia di email. La lunghezza della finestra è configurabile tramite ADMIN NOTIFICATION DEDUP MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "Un contenitore Docker separato guarda i registri del contenitore dell'app per i modelli OOM/aborto ed e-mail l'amministratore anche se il processo dell'applicazione non è più funzionale. Rimanga informato su incidenti duri.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Riepilogo giornaliero",
          "content": "Facoltativamente un cron invia una digestione quotidiana di ogni avviso dalle ultime 24 ore — compresi quelli soppressi dalla deduplica. Utile per individuare cose che volavano sotto il radar.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Directory, classifiche e registro di audit",
      "icon": "🗂️",
      "items": [
        {
          "title": "Ulteriori schede di amministrazione",
          "content": "Oltre a Lavori, Sistema e Utenti c'è la scheda \"Club\" e, solo per SUPER_ADMIN, \"Registro di controllo\". Il registro di controllo elenca gli eventi dell'utente (creato, aggiornato, modificato del ruolo, eliminato, impersonato, reimpostazione della password) e le modifiche alle impostazioni di sistema con timestamp, attore e account interessato, 50 voci per pagina.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Ricostruire l'elenco dei club e le classifiche",
          "content": "La directory pubblica dei club e le classifiche dei giocatori derivano dalle liste di rating e vengono ricostruite dopo ogni importazione DWZ o FIDE riuscita (tipi di lavoro 'ricostruzione della directory dei club' e 'ricostruzione della classifica'). Una ricostruzione non riuscita lascia valida l'importazione stessa; la ricostruzione può anche essere avviata manualmente e tutto ciò che manca viene recuperato all'avvio del server.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Coordinate del club",
          "content": "La scheda \"Club\" è dove vengono mantenute le coordinate per la mappa del club; una directory di luoghi raggruppata riempie automaticamente le posizioni mancanti. I club che non compaiono più in nessun elenco vengono azzerati anziché eliminati, quindi le coordinate inserite una volta vengono preservate.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Importazione delle liste rating (idempotente)",
      "icon": "🔁",
      "items": [
        {
          "title": "Ripresa dopo un errore parziale",
          "content": "Se un'importazione di liste rating muore a valle (ad esempio il singhiozzo di rete), la prossima corsa riprende da dove è partito piuttosto che ricominciare. Implementato tramite indici unici parziali (pkz per DWZ, fideId per FIDE) e skipDuplicates."
        },
        {
          "title": "Swap atomico",
          "content": "Ricaricare un elenco non cancella prima la vecchia tabella — i soggiorni di ricerca disponibili durante l'importazione. Solo alla fine il sistema si scambia atomicamente alla nuova lista, quindi non c'è finestra di ricerca vuota.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Dati parziali nascosti",
          "content": "Un'importazione che non ha ancora completato non è esposta nella ricerca pubblica. I giocatori non vedono mai una lista di mezza carica."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Assistenti IA (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Cosa offre il server MCP",
          "content": "OpenPairing gestisce un server Model Context Protocol su /api/mcp (Streamable HTTP), così gli assistenti IA come Claude possono consultare direttamente i dati scacchistici. Per gli strumenti pubblici non serve alcun account: tornei pubblicati con classifiche, abbinamenti, tabelle incrociate, tabelloni a eliminazione diretta, calendari e partite in PGN, ricerca giocatori DWZ/FIDE e storico del rating, club, graduatorie e il vecchio archivio DWZ.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "File di configurazione per client HTTP",
          "content": "I client che accettano server MCP remoti in una configurazione JSON mcpServers (ad esempio Cursor) hanno bisogno solo di questa voce, senza account. In Claude Desktop o su claude.ai, aggiungi invece l'indirizzo qui sopra come connettore personalizzato (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (riga di comando)",
          "content": "Esegui questo comando nel tuo progetto per registrare il server in Claude Code; aggiungi --scope user per renderlo disponibile in tutti i progetti. All'interno di Claude Code, /mcp mostra se la connessione funziona.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Client solo stdio",
          "content": "I client che possono avviare solo programmi locali (stdio), come claude_desktop_config.json in Claude Desktop, si collegano tramite il bridge mcp-remote. Richiede Node.js; npx lo scarica al primo avvio.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Arbitri e amministratori: token API personale",
          "content": "Con un token API personale, inviato come header Authorization, arbitri e amministratori ottengono il catalogo completo: configurazione del torneo, giocatori, turni, risultati, esportazioni e amministrazione. Il token può fare ciò che il tuo ruolo consente, in sola lettura o in lettura e scrittura; le azioni irreversibili come l'eliminazione o l'azzeramento richiedono anche l'opzione separata 'Allow destructive actions' (consenti azioni distruttive). Aggiungi ?profile=lean (90 strumenti), core (154, predefinito) o full (187) all'URL per scegliere il set di strumenti.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Crea un token API", "url": API_TOKENS_URL }
        },
        {
          "title": "Token in Claude Code e nei client stdio",
          "content": "In Claude Code, passa il token con --header come mostrato. Per mcp-remote, aggiungi \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" ad args e imposta OPENPAIRING_AUTH su \"Bearer opk_…\" in env, così il token non compare negli elenchi dei processi.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Struttura del progetto e convenzioni",
      "icon": "📁",
      "items": [
        {
          "title": "Cartelle",
          "content": "src/app/ (Next.js App Router), src/lib/ (business logic), src/components/ (UI), prisma/ (schema, migrazione, seme), e2e/ (Playwright testing + fixture), bin/ (external pairing binaries). Percorso alias '@/' punti a 'src/'."
        },
        {
          "title": "Leggere CLAUDE.md e AGENTS.md",
          "content": "Entrambi i file alle regole del progetto di copertura root repo. Essi segnalano che Next.js 16 ha infrangere modifiche — consultare node modules/next/dist/docs/ prima di scrivere nuovo codice quadro."
        },
        {
          "title": "Tech Stack",
          "content": "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (esterno)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "Script NPM",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (dev server su localhost:3000), npm run build (produzione), npm run lint (ESLint), npm test (Vitest run-once), npm run test:watch (Vitest watch)."
        },
        {
          "title": "Scaricare i binari esterni",
          "content": "npm run install-bbp scarica il binario bbpPairings in./bin/. npm run install-javafo fetches l'alternativa JaVaFo motore. Senza questi, la generazione dell'accoppiamento svizzero fallisce."
        },
        {
          "title": "Dati di esempio (seed)",
          "content": "npm run seed esegue prisma/seed.ts e crea circa 70 tornei demo di tutti e sette i tipi di torneo (ogni stato), più un evento e due liste di rating. Tutti hanno il prefisso 'DEMO ' (slug 'demo-…'); le righe 'TEST ' di un seed precedente vengono ripulite. La versione offline carica gli stessi dati dalla sua lista tornei vuota ('Carica i tornei demo') e rimuove di nuovo esattamente quei dati."
        },
        {
          "title": "Test end-to-end",
          "content": "npm run test:e2e avvia la suite Playwright tramite ./e2e/run.sh. test:e2e:api esegue solo il driver API, test:e2e:ui solo il driver UI. Entrambi utilizzano le stesse fixture di e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Database e Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Creare una migrazione",
          "content": "npx prisma migrate dev --name <name> genera una nuova migrazione dal prisma/schema modificato. prisma e lo applica al dev DB."
        },
        {
          "title": "Rigenerare il client",
          "content": "npx prisma genera rinfreschi il client Prisma generato. Percorso di uscita: src/generated/prisma — per convenzione il cliente vive lì, non in node modules."
        },
        {
          "title": "Modelli di schema",
          "content": "Modelli core: Utente, Torneo, Giocatore, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Config: TiebreakConfig, CategoriaConfig, PrizeConfig, ReportLayout. Admin/ops: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Postgres locale",
          "content": "docker comporre -d inizia il contenitore PostgreSQL 16 più il backup e OOM-watcher sidecars. Il profilo Caddy si attiva solo in 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Test",
      "icon": "🧪",
      "items": [
        {
          "title": "Impostazione Vitest",
          "content": "vitest.config.ts ha abilitato i globali (non descrivono/non prevedono le importazioni necessarie) e conosce l'alias '@/'. File di configurazione: src/test/setup-intl.ts (i18n fixtures)."
        },
        {
          "title": "Eseguire un singolo test",
          "content": "npx vitest run src/lib/category — l'intera directory. npx vitest run src/lib/tiebreak/koya.test.ts — un file. I test vivono nelle cartelle tests / accanto alla sorgente."
        },
        {
          "title": "Fixture TRF reali",
          "content": "e2e/fixtures/ contiene 11 file reali SwissChess TRF per l'imbracatura del fumo. Quando si cambia I/O formato file, testa sempre contro i file di produttore reali, non solo i campioni fatti a mano.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh conosce i driver 'api' e 'ui'. Il modello di strategia consente lo stesso caso di test eseguito sia come richiesta HTTP o tramite l'interfaccia utente — feedback veloce e regressione realistica in una suite."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Punti di estensione",
      "icon": "🧩",
      "items": [
        {
          "title": "Aggiungere un motore di abbinamento",
          "content": "Creare un nuovo motore che implementa l'interfaccia motore in src/lib/pairing/ e registrarlo in fabbrica engine.ts. La comunicazione è tramite TRF (trf-writer.ts e output-parser.ts) — Round-Robin utilizza invece le tabelle Berger e non ha bisogno di binari esterni."
        },
        {
          "title": "Aggiungere uno spareggio",
          "content": "Scrivere una funzione pura in src/lib/tiebreak/ con firma (contesto: TiebreakContext) = > numero[] e registrarlo in Registry.ts. Per le varianti di squadra lo specchio in team-registry.ts/team-calculator.ts. Test nel colocated tests /."
        },
        {
          "title": "Filtri di categoria",
          "content": "src/lib/category/ definisce i quattro tipi di filtro: AGE (giovanili), AGE_MIN (senior), RATING e GRADE (intervallo di classi scolastiche). I nuovi filtri seguono lo stesso schema: funzione pura + schema Zod in src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internazionalizzazione",
      "icon": "🌍",
      "items": [
        {
          "title": "Configurazione di next-intl",
          "content": "next-intl con default locale tedesco, basato sui cookie, nessun prefisso URL. Traduzioni vivono in messaggi/de.json e messaggi/en.json. lato server tramite getTranslations() dal prossimo-intl/server."
        },
        {
          "title": "La pagina di aiuto è separata",
          "content": "Questa pagina Aiuto (src/app/help/content.ts) ha intenzionalmente i propri letterali (contentDe e contentEn), non nei messaggi/. Questo mantiene in-app i testi di aiuto e la panoramica di aiuto decoupled — il test src/i18n/ tests /tournament-help-keys.test.ts sorveglia il confine."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Strumentazione e autenticazione",
      "icon": "🔬",
      "items": [
        {
          "title": "Hook di avvio del server",
          "content": "src/instrumentation.ts implementa il registro di Next.js() (valida inv, Boottrap di amministratore, DWZ + crons di backup-purge, unhandledRejection/uncaughtException handlers) e suRequestError(), che inoltra errori di route-handler al notifier di amministratore."
        },
        {
          "title": "Helper di autenticazione",
          "content": "src/lib/auth-helpers.ts fornisce richiestaAuth(), richiedonoTournamentAccess() (proprietario + controllo collaboratore), e richiedonoAdmin() (ruolo ADMIN). Le rotte API dovrebbero essere sempre sorvegliate da uno di questi helper piuttosto che da controlli ad-hoc."
        },
        {
          "title": "Admin Notifier",
          "content": "src/lib/notify/notify-admin.ts è il punto di ingresso centrale per gli avvisi. Non getta mai, deduplica da impronta digitale+categoria+finestra, ed è collegato tramite SMTP. Le categorie sono mantenute in src/lib/notify/categories.ts (HTTP 5XX, BACKUP FAILURE, IMPORT FAILURE, UNCAUGHT EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
