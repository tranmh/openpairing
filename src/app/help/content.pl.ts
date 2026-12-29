import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (pl); structure mirrors content.ts.
export const contentPl: HelpContent = {
  "pageTitle": "Pomoc",
  "pageSubtitle": "Witamy w OpenPairing — systemie zarządzania turniejami szachowymi. Tutaj znajdziesz przegląd wszystkich funkcji.",
  "tocTitle": "Spis treści",
  "playerSectionTitle": "Dla zawodników, rodziców i trenerów",
  "arbiterSectionTitle": "Dla sędziów i organizatorów turniejów",
  "adminSectionTitle": "Dla administratorów",
  "developerSectionTitle": "Dla programistów",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Publiczny widok turnieju",
      "icon": "🌐",
      "items": [
        {
          "title": "Klasyfikacja na żywo i rankingi",
          "content": "Każdy opublikowany turniej ma własną stronę publiczną. W dowolnym momencie możesz bez logowania zobaczyć aktualną klasyfikację z punktami i punktacją pomocniczą."
        },
        {
          "title": "Kojarzenia",
          "content": "Strona kojarzeń pokazuje bieżące i minione rundy — kto z kim gra, numery szachownic i wyniki."
        },
        {
          "title": "Tabela krzyżowa",
          "content": "Tabela krzyżowa pokazuje w skrócie wszystkie indywidualne wyniki między zawodnikami. Szczególnie przydatna w turniejach kołowych."
        },
        {
          "title": "Lista zawodników",
          "content": "Pełna lista wszystkich zarejestrowanych zawodników z ich rankingami (Elo, DWZ) i przynależnością klubową."
        },
        {
          "title": "Wydarzenia i turnieje siostrzane",
          "content": "Wiele turniejów można zgrupować w jednym wydarzeniu (np. Open + U18 + Seniorzy w ten sam weekend albo Standard + Blitz na tym samym festiwalu). Pod adresem /public/events/[slug] znajduje się wspólna strona z przeglądem i linkami do każdego turnieju składowego. Na stronie każdego turnieju pasek nad nawigacją wyświetla turnieje siostrzane — jedno kliknięcie przełącza między nimi bez powrotu na stronę wydarzenia.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Powiadomienia o nowych rundach",
          "content": "Na publicznej stronie turnieju stuknij „Powiadamiaj mnie”, zezwól na powiadomienia, wyszukaj swoje nazwisko (lub numer startowy) i zapisz — bez konta, bez e-maila. Możesz wybrać do 20 zawodników na turniej (np. jako rodzic lub trener), w turniejach drużynowych także drużyny, albo „Cały turniej”. Zaraz po zapisaniu przychodzi potwierdzenie; jeśli nie przyjdzie, Twoje urządzenie blokuje powiadomienia. Gdy tylko sędzia skojarzy rundę, otrzymasz dla każdego zawodnika powiadomienie z numerem szachownicy, kolorem i przeciwnikiem (lub „pauza”); dla drużyn mecz, a — gdy tylko zostanie wprowadzony skład — także szachownicę i kolor. Jeśli sędzia zmieni kojarzenia, powiadomienie „zmiana” zastępuje wcześniejsze, ale tylko dla zawodników, których to dotyczy; jeśli runda zostanie usunięta, pojawi się „wycofane”. W turniejach kołowych pierwsza runda przychodzi od razu, każda kolejna, gdy poprzednia runda zostanie rozegrana. Wyniki i tabele nie są wysyłane; powiadomienie starsze niż 2 godziny jest odrzucane.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Powiadomienia: iPhone, wyłączanie, na urządzenie",
          "content": "Na iPhonie i iPadzie (iOS 16.4 lub nowszy) powiadomienia działają tylko dla stron dodanych do ekranu początkowego: stuknij w Safari Udostępnij, wybierz „Do ekranu początkowego”, otwórz nową ikonę i stuknij tam „Powiadamiaj mnie”. Aby wyłączyć, otwórz ponownie „Powiadamiaj mnie” i usuń nazwiska lub wybierz „Zatrzymaj wszystkie powiadomienia”; możesz też zablokować powiadomienia w przeglądarce. Wszystko kończy się samo 14 dni po zakończeniu turnieju. Twój wybór dotyczy tylko urządzenia, na którym go zapisano — na drugim telefonie skonfiguruj go tam. Jeśli sędzia przywróci kopię zapasową turnieju, wybory zostaną utracone i trzeba je zapisać ponownie.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Ekran kiosku w sali gry",
      "icon": "📺",
      "items": [
        {
          "title": "Czym jest kiosk?",
          "content": "Kiosk to pełnoekranowy widok bez elementów interfejsu dla telewizorów lub projektorów w sali gry. Automatycznie przełącza kojarzenia, klasyfikację, najnowsze wyniki, tabelę krzyżową, drabinkę KO i klasyfikację drużynową — bez paska nawigacji i bez banera druku. Otwórz bezpośrednio /public/kiosk/<slug> albo poproś sędziego o skorzystanie ze strony konfiguracji.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Wyślij wynik z kiosku",
          "content": "Gdy sędzia włączy wpisywanie wyników (submit=1 w adresie URL kiosku), możesz dotknąć swojego nazwiska, zobaczyć swoje kojarzenie i zgłosić wynik (białe / remis / czarne). Zgłoszenie pojawia się jako „Oczekuje” w panelu sędziego i tam jest zatwierdzane.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Strony zewnętrzne",
          "content": "Kiosku może również obracać zewnętrzne strony internetowe (strony sponsorskie, harmonogramy, federacje) między widokami turniejów za pośrednictwem iframe. Niektóre strony blokują osadzanie iframe - które stają się widoczne w czasie biegu."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Rejestracja online",
      "icon": "📝",
      "items": [
        {
          "title": "Samodzielna rejestracja",
          "content": "Jeśli dyrektor turnieju ma włączone rejestracji online, można zarejestrować się bezpośrednio za pośrednictwem strony turnieju publicznego. Wpisz swoje imię, klub i opcjonalnie swój identyfikator FIDE lub krajowy numer ratingu."
        },
        {
          "title": "Wyszukiwanie zawodników DSB",
          "content": "Podczas rejestracji możesz wyszukać swoje nazwisko w bazie Niemieckiego Związku Szachowego. Twój ranking DWZ i dane klubowe zostaną wtedy uzupełnione automatycznie.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Status rejestracji",
          "content": "W zależności od ustawień, Twoja rejestracja zostanie zweryfikowana i zatwierdzona przez dyrektora turnieju, lub zaakceptowana natychmiast."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portal zawodnika i konto",
      "icon": "🔑",
      "items": [
        {
          "title": "Dostęp przez magiczny link",
          "content": "Za pośrednictwem portalu Gracza możesz przeglądać swoje dane dotyczące turnieju. Dostęp jest poprzez magiczny link wysłany na e-mail - nie jest potrzebne hasło."
        },
        {
          "title": "Przegląd osobisty",
          "content": "W portalu widzisz swoje kojarzenia, wyniki i aktualne miejsce w klasyfikacji. Bądź na bieżąco przez cały turniej."
        },
        {
          "title": "Konto zawodnika (PLAYER)",
          "content": "Rejestracja na turniej automatycznie tworzy bezpasmowe konto PLAYER dla Ciebie. Zaloguj się przy / logowaniu z magicznym linkiem do e-maila - bez hasła i bez osobnego logowania.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Twój pulpit",
          "content": "/me pokazuje każdy turniej, na który jesteś zapisany, z klasyfikacją na żywo i następnym kojarzeniem. Rodzice i trenerzy z kilkoma zarejestrowanymi zawodnikami widzą układ z jedną kartą na zawodnika.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Zarejestruj wielu zawodników",
          "content": "Rodzice i trenerzy mogą zarejestrować wielu zawodników w jednym procesie. Zapisywana jest relacja (ja, dziecko, podopieczny) — dla „ja” profil publiczny jest przejmowany automatycznie; w przypadku dzieci przejęcie profilu pozostaje dla dziecka na później.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Przeniesienie dziecka na jego własne konto",
          "content": "Gdy dziecko jest wystarczająco duże, proces oddzielenia przenosi je z konta rodzica lub trenera na jego własne konto PLAYER. Przenoszone są wszystkie rekordy zawodnika i profil publiczny; przeniesienie jest zapisywane w dzienniku audytu.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Publiczny profil zawodnika",
      "icon": "🪪",
      "items": [
        {
          "title": "Strona profilu /public/players/…",
          "content": "Każdy zawodnik ma publiczną stronę profilu z wykresem kariery DWZ, statystykami z całej kariery (odsetek wygranych według przedziału rankingu, bilans kolorów, najczęstsi przeciwnicy) i pełną listą rozegranych turniejów."
        },
        {
          "title": "Przejęcie profilu",
          "content": "Nieprzejęty profil to prosta strona tylko do odczytu z przyciskiem „Przejmij”. Profil możesz przejąć przez link w e-mailu albo na miejscu, za pomocą kodu wydanego przez sędziego.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Odznaki i osiągnięcia",
          "content": "Profile zbierają odznaki za poszczególne turnieje (np. bohater szachownicy, pogromca gigantów, derby klubowe) oraz odznaki łączne ze wszystkich wydarzeń."
        },
        {
          "title": "Rozpoznawanie powracających zawodników",
          "content": "Jeśli rejestrujesz się adresem e-mail, który system już zna, rozpoznaje Cię jako powracającego zawodnika, pokazuje Twoje istniejące dane i proponuje przejęcie profilu."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Wyróżnienia, przypomnienia i raporty",
      "icon": "✨",
      "items": [
        {
          "title": "Wyróżnienia i karty do udostępniania",
          "content": "Po potwierdzeniu wyróżniających się wyników system tworzy wyróżnienia (pogromca gigantów, seria zwycięstw, derby klubowe, bohater szachownicy) oraz karty OG do udostępniania w formacie 1200×630 (post) i 1080×1920 (relacja).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-maile o opublikowaniu rundy",
          "content": "Gdy runda zostanie opublikowana, otrzymasz e-mail ze swoim kojarzeniem — numerem szachownicy, kolorem i informacjami o przeciwniku."
        },
        {
          "title": "Przypomnienia T-7 / T-1",
          "content": "Cron wysyła przypomnienia tydzień i dzień przed turniejem, więc nikt nie zapomina się pokazać.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Raport po zakończeniu turnieju",
          "content": "Po zakończeniu imprezy otrzymasz osobisty raport z wynikami, podgląd DWZ, ostateczne miejsce i każdą atrakcję, którą zdobyłeś."
        },
        {
          "title": "Wycofanie się lub prośba o pauzę",
          "content": "W portalu możesz wycofać się z turnieju lub poprosić o pauzę. Prośby trafiają bezpośrednio do organizatora turnieju.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Zakwestionowanie wyniku",
          "content": "Jeśli potwierdzony wynik jest błędny, możesz go zakwestionować w portalu. Sędzia widzi sprzeciw w swoim panelu i podejmuje decyzję.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Twoje dane i prawa (RODO)",
      "icon": "🔒",
      "items": [
        {
          "title": "Eksport danych",
          "content": "Z portalu można pobrać podpisany plik JSON zawierający wszystkie przechowywane dane - możliwość przenoszenia danych zgodnie z GDPR art. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Usunięcie po 7-dniowym okresie karencji",
          "content": "Możesz poprosić o usunięcie danych. Po 7-dniowym okresie karencji dane są anonimizowane, a zależne rekordy (zgłoszenia, wyniki) są poprawnie aktualizowane kaskadowo — historyczne wyniki turniejów pozostają statystycznie nienaruszone.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Potwierdzenie obecności",
      "icon": "✅",
      "items": [
        {
          "title": "Potwierdzenie obecności kodem QR",
          "content": "Jeśli organizator turnieju włączył potwierdzanie obecności, możesz potwierdzić obecność na miejscu za pomocą kodu QR. Dzięki temu organizatorzy wiedzą, kto jest obecny."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Zgłaszanie wyników",
      "icon": "📊",
      "items": [
        {
          "title": "Zgłaszanie wyników",
          "content": "W zależności od ustawień turnieju możesz sam zgłosić wynik swojej partii po jej zakończeniu. Dostępne są trzy tryby:"
        },
        {
          "title": "Tryb: zatwierdza sędzia",
          "content": "Zgłaszasz wynik, a sędzia go sprawdza i zatwierdza. Do czasu zatwierdzenia jest zapisany jako propozycja.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Tryb: potwierdzają obaj",
          "content": "Obaj zawodnicy muszą potwierdzić wynik. Jeśli zgłoszenia się różnią, powstaje sprzeciw do rozstrzygnięcia przez sędziego.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Tryb: wpis bezpośredni",
          "content": "Przedstawiony wynik jest natychmiast akceptowany - nie jest wymagane dodatkowe potwierdzenie.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Klasyfikacja i punktacja pomocnicza",
      "icon": "🏆",
      "items": [
        {
          "title": "Jak działa klasyfikacja?",
          "content": "Zawodnicy są najpierw sortowani według punktów. Przy równej liczbie punktów o kolejności decyduje punktacja pomocnicza."
        },
        {
          "title": "Buchholz",
          "content": "Wynik Buchholz jest suma punktów wszystkich przeciwników. Im silniejsi przeciwnicy, tym wyższy Buchholz. Buchholz Przewodniczący Wyciąć 1 spada najsłabszy wynik przeciwnika.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Punktacja Sonneborna-Bergera sumuje pełne punkty pokonanych przeciwników i połowę punktów przeciwników, z którymi padł remis. Szczególnie popularna w turniejach kołowych.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Pozostała punktacja pomocnicza",
          "content": "OpenPairing obsługuje ponad 25 systemów punktacji pomocniczej, m.in. Progressive Score, Performance Rating, FIDE Fine, system Koya, Direct Encounter i wiele innych."
        },
        {
          "title": "Podgląd DWZ (nieoficjalny)",
          "content": "Kolumna „Podgląd DWZ” pokazuje szacowany nowy ranking DWZ każdego zawodnika po każdej rundzie na podstawie rozegranych partii. Stosuje DSB Wertungsordnung (Anhang 1.2: współczynnik rozwoju z przyspieszeniem dla młodzieży poniżej 20 lat i hamowaniem dla zawodników poniżej DWZ 1300 z wynikiem ujemnym). Walkowery i pauzy są pomijane. Oficjalny DWZ ustala wyłącznie obliczenie DSB — ten podgląd jest niewiążący. Kliknij nazwisko zawodnika w klasyfikacji, aby zobaczyć wykres runda po rundzie.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Ranking bieżący a początkowy",
          "content": "W długich turniejach (np. półrocznych mistrzostwach klubu) DWZ lub Elo mogą się zmieniać między rundami. Klasyfikacja pokazuje wtedy obok siebie ranking zamrożony na starcie turnieju (używany do rozstawienia i punktacji pomocniczej) oraz bieżący ranking, jeśli się różnią. Kojarzenia i zgodna z FIDE punktacja pomocnicza nadal korzystają z rankingu startowego; tylko wyświetlanie podąża za bieżącą wartością.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Jak czytać tabelę krzyżową",
      "icon": "📋",
      "items": [
        {
          "title": "Co pokazuje tabela krzyżowa?",
          "content": "Tabela krzyżowa pokazuje wszystkie wyniki między zawodnikami w postaci macierzy. Każda komórka zawiera wynik przeciwko danemu przeciwnikowi (1 = wygrana, ½ = remis, 0 = przegrana). To główny przegląd, szczególnie w turniejach kołowych."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Turnieje wieloetapowe",
      "icon": "🔗",
      "items": [
        {
          "title": "Eliminacje i finał w jednym turnieju",
          "content": "Niektóre turnieje rozgrywane są w kilku etapach: najpierw eliminacje (system szwajcarski lub grupy grające systemem kołowym), potem etap finałowy w systemie pucharowym lub drabinka o miejsca. Nadal jest to jeden turniej z jednym adresem publicznym — nie trzeba przełączać się między dwiema stronami turniejów.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Zakładki etapów",
          "content": "Nad klasyfikacją, kojarzeniami i tabelą krzyżową znajduje się pasek zakładek z listą wszystkich etapów. Każdy etap ma własną tabelę; numery rund biegną kolejno przez cały turniej. Przełączenie etapu zachowuje bieżący widok i filtr kategorii, a resetuje tylko wybór rundy. Etap pucharowy nie ma tabeli krzyżowej — zamiast niej wyświetlana jest drabinka."
        },
        {
          "title": "Klasyfikacja końcowa na wszystkich etapach",
          "content": "Po zakończeniu ostatniego etapu pojawia się zakładka „Klasyfikacja końcowa”. Łączy ona wszystkie etapy w jedną tabelę: kto zaszedł dalej, jest sklasyfikowany przed wszystkimi wyeliminowanymi wcześniej, a w obrębie etapu decyduje miejsce w jego klasyfikacji. Wcześniej uwaga wyjaśnia, że klasyfikacja końcowa zostanie ustalona dopiero po ostatnim etapie.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Dogrywka i runda o miejsca",
          "content": "Jeśli na granicy awansu uczestnicy mają równą liczbę punktów i równą punktację pomocniczą, sędzia może wstawić dogrywkę — krótki, osobny etap, który rozstrzyga tylko o spornych miejscach; na pasku zakładek jest oznaczona jako dogrywka. W rundzie o miejsca nikt nie odpada: po porażce gra toczy się dalej, aż zostaną rozegrane wszystkie miejsca.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Rankingi i statystyki zawodników",
      "icon": "🧮",
      "items": [
        {
          "title": "Rankingi z DWZ i Elo",
          "content": "/public/players/rankings oferuje listy rankingowe zbudowane na podstawie importowanych niemieckich list DWZ i FIDE, które można filtrować według typu rankingu, federacji, stanu, miasta, klubu, przedziału wiekowego i płci. Istnieją gotowe strony docelowe dla Niemiec, każdego kraju związkowego, kobiet, U8 do U25, seniorów 50+/65+ i Elo standard/rapid/blitz. Nieaktywni gracze są domyślnie ukryci; osiągalne jest pierwsze 10 000 miejsc (50 na stronę).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Poszukiwacz talentów",
          "content": "Wyszukiwarka talentów pokazuje młodych zawodników z największym wzrostem percentyla w swoim roczniku w ciągu 1, 3, 6 lub 12 miesięcy — rosnące krzywe widać wcześniej niż sam ranking. Zawodnicy bez wystarczającej historii rankingowej po prostu się nie pojawiają."
        },
        {
          "title": "Ranking skorygowany o wiek (indeks talentów)",
          "content": "Ranking skorygowany o wiek to ranking zawodnika minus mediana rankingów wszystkich osób urodzonych w tym samym roku: wartość dodatnia oznacza zawodnika silniejszego niż typowy w tym wieku. Lista jest sortowana według percentyla wieku, więc silni juniorzy nie giną pod silniejszymi dorosłymi. Roczniki z mniej niż 30 zawodnikami z rankingiem są pomijane.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Mapa percentylowa",
          "content": "Mapa percentyli pokazuje dla każdego rocznika ranking na poziomie 5., 10., 25., 50., 75., 90. i 95. percentyla — „co w moim wieku znaczy dobry wynik?”. Opisuje zawodników, którzy grają dziś, i wyraźnie nie jest prognozą tego, jak ranking zmienia się z wiekiem."
        },
        {
          "title": "Niedoceniani zawodnicy",
          "content": "Ta lista porównuje wyniki turniejowe na tej platformie z opublikowanym DWZ: ranking turniejowy (średni ranking przeciwników + 400 × (wygrane − przegrane) / partie) minus DWZ, w kroczącym okresie 12 miesięcy, tylko standardowe tempo gry, co najmniej 10 partii rankingowych. Walkowery, pauzy i przeciwnicy bez rankingu nie są liczeni.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Rekordy kamieni milowych",
          "content": "Zestawienia „najmłodsi, którzy osiągnęli 1200 / 1400 / 1600 / 1800 / 2000 / 2200” pokazują, kto najwcześniej przekroczył dany próg rankingowy. Dane zbierane są dopiero od lipca 2026 r., więc zestawienia zapełniają się z czasem; wiek wyliczany jest z roku urodzenia (źródła nie podają daty urodzenia), a osoby, które były już powyżej progu w chwili rozpoczęcia zbierania danych, są domyślnie ukryte.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Skąd pochodzą liczby",
          "content": "Każda lista pochodzi z zaimportowanych list rankingowych DWZ i FIDE i jest przeliczana po każdym imporcie list — DWZ codziennie, gdy portal ratingowy dostarczy zmienione dane, FIDE co miesiąc. To nieoficjalna prezentacja; publikacje Niemieckiej Federacji Szachowej i FIDE pozostają wiarygodne. Percentyle, wartości dostosowane do wieku i porównania kamieni milowych wymagają co najmniej 30 graczy w roku urodzenia, w przeciwnym razie pole pozostanie puste. Region i klub pochodzą z klucza klubu DWZ, więc gracze korzystający wyłącznie z FIDE nie mają żadnego regionu."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Kluby i statystyki ogólne",
      "icon": "🏛️",
      "items": [
        {
          "title": "Katalog klubów",
          "content": "/public/clubs pozwala wyszukiwać kluby według nazwy, kodu pocztowego lub miasta i sortować według liczby członków, średniego DWZ, średniego Elo lub nazwy. Każda strona klubu pokazuje liczbę członków, średnie DWZ/Elo i najwyższe rankingi, mapę lokalizacji i listę członków."
        },
        {
          "title": "Wskaźnik rozwoju młodzieży",
          "content": "Indeks rozwoju młodzieży klasyfikuje kluby według postępów juniorów, a nie siły w czołówce: mediana procentowego przyrostu członków U25 w ciągu 12 miesięcy, liczba pracowników do lat 25, liczba 10% najlepszych juniorów oraz średni wynik skorygowany o wiek. Na liście znajdują się tylko kluby z wystarczającą liczbą aktywnych członków U25; dane pochodzą z zestawienia DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Strona ze statystykami",
          "content": "/public/stats podsumowuje każdą zaimportowaną listę rankingową: liczbę klubów, zawodników z rankingiem DWZ i Elo, dwa histogramy rozkładu rankingów oraz najlepsze kluby według średniego DWZ i średniego Elo."
        },
        {
          "title": "Eksport i druk",
          "content": "Każdą z tych list można wyeksportować w formacie JSON i ma ona własny widok do druku — przydatny w przypadku raportów klubowych i wniosków o finansowanie młodzieży.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Więcej funkcji dla zawodników",
      "icon": "✨",
      "items": [
        {
          "title": "Turnieje pucharowe",
          "content": "Turnieje pucharowe są wyświetlane jako drabinka. Przegrywasz partię i odpadasz (albo w podwójnej eliminacji trafiasz do drabinki przegranych). Rozstawienie odbywa się zwykle według rankingu. Niektóre turnieje mają też mecz o 3. miejsce.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Turnieje WAM",
          "content": "WAM (wiedeński system wyrównawczy) dzieli zawodników na grupy, które grają między sobą systemem kołowym. Każda grupa ma własną tabelę. W niektórych turniejach WAM następuje potem faza pucharowa między zwycięzcami grup.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Rejestracja tylko na zaproszenie",
          "content": "Niektóre turnieje są oznaczone jako dostępne tylko na zaproszenie. Rejestracja działa wtedy wyłącznie przez link z zaproszeniem, który organizator wysyła Ci osobiście. Turniej jest nadal widoczny publicznie, ale bez tokenu nie można się zarejestrować.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Instalacja aplikacji i dostęp offline",
          "content": "OpenPairing jest aplikacją PWA: możesz ją zainstalować z przeglądarki (ikona na pasku adresu na komputerze, „Dodaj do ekranu głównego” na telefonie). Publiczne strony turnieju — klasyfikacja, kojarzenia, tabela krzyżowa, lista zawodników — po wczytaniu pozostają dostępne offline.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Magiczny link wygasł",
          "content": "Gracz Portal magiczne linki mają ograniczoną ważność. Jeśli link nie działa, wystarczy poprosić o nowy z portalu - jest on wysyłany natychmiast przez e-mail."
        },
        {
          "title": "Wersja mobilna i do druku",
          "content": "Publiczne strony turnieju są zoptymalizowane pod smartfony i mają własny arkusz stylów do druku, więc klasyfikację i kojarzenia można na miejscu czysto wydrukować."
        },
        {
          "title": "Udostępniaj zamiast drukować",
          "content": "Przed każdym wydrukiem pojawia się okno „Oszczędzaj papier” z adresem URL na żywo, przyciskiem kopiowania i kodem QR: widzowie skanują go telefonem i widzą na żywo klasyfikację, kojarzenia i tabelę krzyżową — bez papieru. Jeśli naprawdę potrzebujesz wydruku, wystarczy jedno kliknięcie. Każda drukowana strona ma też dyskretny baner „Na żywo: …” z adresem URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Strona główna z wyszukiwaniem i filtrami",
          "content": "Publiczna strona główna zawiera wyróżnienie na żywo, cztery kafelki statystyk, wyszukiwanie z opóźnieniem oraz filtry (format, status, sortowanie) zapisywane w adresie URL. Na pasku bocznym znajdują się kanał aktywności, rankingi z wielu turniejów i widżet subskrypcji iCal/RSS.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Zapisz turnieje",
          "content": "Dotknij na dowolnej karcie, aby zapisać turnieje anonimowo do pliku cookie (op2 _ saved, max 50 ID). \"Ocalony\" rząd na lądowisku przynosi je z powrotem."
        },
        {
          "title": "Przełącznik trybu (publiczny ↔ edycja)",
          "content": "Kiedy jesteś zalogowany, zawsze widoczny jest przełącznik Eye / Klucz - przełącza się między widokiem publicznym a stroną edycji bieżącego turnieju. Publiczne strony turniejowe pokazują również 'Edytuj' pigułkę dla właścicieli i administratorów.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impressum i prywatność",
          "content": "Ogłoszenia prawne na żywo na / impressum i / datenschutz (niemieckie strony regulacyjne). Oba są dostępne bez logowania się."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Tworzenie turniejów",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formaty turniejów",
          "content": "OpenPairing obsługuje siedem formatów: system szwajcarski, turniej kołowy, drużynowy system szwajcarski (Swiss Team), drużynowy turniej kołowy (RR Team), WAM (wiedeński system wyrównawczy), system pucharowy i drużynowy system pucharowy. Każdy format ma własne zasady kojarzenia i punktacji.",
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
          "title": "Tempo gry",
          "content": "Wybierz standard, Rapid i Blitz. Kontrola czasu wpływa na to, które listy ratingowe i obliczenia Elo mają zastosowanie.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Ustawienia podstawowe",
          "content": "Ustaw liczbę rund, miejsce, daty, organizatora, sędziego głównego i dyrektora turnieju. Możesz też określić, czy turniej jest zgłoszony do rankingu FIDE i/lub krajowego."
        },
        {
          "title": "Slug publiczny",
          "content": "Nadaj przyjazny slug (np. 'club-championship-2026') dla publicznego adresu URL turnieju."
        }
      ]
    },
    {
      "id": "events",
      "title": "Wydarzenia",
      "icon": "📅",
      "items": [
        {
          "title": "Co to jest wydarzenie?",
          "content": "Wydarzenie grupuje kilka turniejów pod jednym szyldem (np. Open + U18 + Seniorzy w ten sam weekend albo Standard + Blitz na tym samym festiwalu). Powiązanie jest opcjonalne — samodzielne turnieje bez wydarzenia działają dokładnie tak jak wcześniej.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Publiczna strona wydarzenia",
          "content": "Każde wydarzenie ma własną stronę publiczną pod adresem /public/events/[slug] z przeglądem, najważniejszymi datami i listą wszystkich turniejów składowych. Zawodnicy i widzowie trafiają w jedno miejsce i stamtąd przechodzą do właściwego turnieju."
        },
        {
          "title": "Ścieżka nawigacji i pasek turniejów siostrzanych",
          "content": "Gdy turniej należy do wydarzenia, nad nawigacją kart pojawia się ścieżka nawigacji z nazwą wydarzenia i pasek z turniejami siostrzanymi — szybkie przełączanie między turniejami składowymi bez powrotu na stronę wydarzenia.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Ochrona przed cudzymi turniejami",
          "content": "Utworzenie turnieju w wydarzeniu lub dołączenie go do wydarzenia sprawdza, czy jesteś też właścicielem wydarzenia. Jedna przetestowana funkcja pomocnicza (assertEventAttachable) obejmuje każdą ścieżkę — POST/PUT na /api/tournaments oraz osobny PUT /api/tournaments/[id]/event — więc sędzia nie może przejąć wydarzenia innego sędziego, dołączając do niego turniej.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Zarządzanie zawodnikami",
      "icon": "👥",
      "items": [
        {
          "title": "Dodawanie zawodników",
          "content": "Dodawaj zawodników pojedynczo z nazwiskiem, rankingiem, klubem, FIDE ID i innymi polami. Możesz też użyć importu zbiorczego, aby dodać wielu zawodników naraz."
        },
        {
          "title": "Wyszukiwanie zawodników",
          "content": "Przeszukaj bazę danych DSB i importowane listy ratingowe (FIDE lub krajowe), aby dodać graczy z poprawnymi wynikami DWZ / Elo. Domyślnie, wyszukiwanie pasuje od początku nazwy. Prefix z * do wyszukiwania w dowolnym miejscu w nazwie.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sortowanie i numeracja",
          "content": "Zawodników można ponownie posortować i ponumerować według różnych kryteriów (np. rankingu, nazwiska lub rozstawienia). Sposób sortowania wyświetlania jest konfigurowalny: ranking krajowy, ranking międzynarodowy, oba lub wyższy z nich.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Import zbiorczy",
          "content": "Importuj listy graczy z plików CSV lub tekstowych. Mapowanie kolumn jest elastyczne.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Listy rankingowe",
      "icon": "📊",
      "items": [
        {
          "title": "Listy FIDE",
          "content": "Importuj oficjalne listy ratingowe FIDE dla Standard, Rapid i Blitz. Listy są przechowywane w systemie i wykorzystywane do wyszukiwania graczy i klasyfikacji.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Listy krajowe",
          "content": "Importuj krajowe listy rankingowe (np. DWZ). Służą one również do wyszukiwania zawodników i przypisywania rankingów.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Aktualizacja rankingów w trakcie turnieju",
      "icon": "🪜",
      "items": [
        {
          "title": "Zamrożony ranking początkowy (DWZ turnieju)",
          "content": "Przy generowaniu 1. rundy system zapisuje migawkę bieżącego DWZ i Elo każdego zawodnika w polach ratingNationalAtStart / ratingInternationalAtStart. Kojarzenia, zgodna z FIDE punktacja pomocnicza i obliczenie turnieju przez DSB korzystają potem wyłącznie z tej migawki — późniejsze odświeżenie listy rankingowej nie może więc wstecznie zmienić kojarzeń ani zakończonej klasyfikacji.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Odświeżanie listy rankingowej w trakcie turnieju",
          "content": "Half-year klubowe mistrzostwa kiedyś uderzył 409 zamek raz runda 1 rozpoczął. Ten blok zniknął - możesz odświeżyć listę DWZ / Elo w połowie turnieju. Tylko ratingi na żywo się zmieniają; atStart pozostaje nietknięty, a każda aktualizacja jest rejestrowana jako TournamentAuditEvent (RATING _ UPDATED _ VIA _ LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Ręczna edycja zawodnika",
          "content": "Bezpośrednia edycja w oknie „Edytuj zawodnika” działa również w trakcie turnieju: rankingi krajowy i międzynarodowy można edytować, a wartość atStart zostaje zachowana. Baner informacyjny w oknie wyraźnie to sygnalizuje. Każda ręczna zmiana jest zapisywana w dzienniku jako RATING_UPDATED_MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Dwie kolumny i ostrzeżenie o sortowaniu",
          "content": "Tabela zawodników pokazuje dwie kolumny — Start i Bieżący — ze wskaźnikiem różnicy. Sortowanie według bieżącego rankingu wyświetla bursztynowe ostrzeżenie, że taka kolejność nie jest zgodna z FIDE. W klasyfikacji bieżący ranking pojawia się obok zamrożonej wartości, gdy tylko się różnią.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Ponowne ustalenie numerów startowych — strefa zagrożenia",
          "content": "Przed 1. rundą /players/resort działa bez przeszkód. W trakcie turnieju czynność wymaga teraz potwierdzenia slugiem (wpisz publicSlug) — celowe utrudnienie, ponieważ ponowne rozstawienie może pośrednio zaburzyć rozkład szachownic i kolorów z już rozegranych rund. W formatach opartych na harmonogramie (turniej kołowy, RR Team, WAM, system pucharowy, drużynowy system pucharowy) system od razu odrzuca czynność kodem 409 — wbudowane zabezpieczenie (lib/resort-policy) domyślnie ustawia nowe typy turniejów na BLOCKED, więc pominięty przypadek nigdy nie uszkodzi po cichu drabinki.",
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
      "title": "Programy kojarzące",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Domyślny program kojarzący. Implementuje oficjalny holenderski system FIDE (FIDE Handbook C.04). Działa jako zewnętrzny plik binarny sterowany plikami TRF. Zalecany dla wszystkich turniejów rankingowych FIDE.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternatywny program kojarzący. Może służyć jako rozwiązanie zapasowe, gdy bbpPairings nie jest dostępny.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Systemy punktacji pomocniczej",
      "icon": "⚖️",
      "items": [
        {
          "title": "Konfiguracja",
          "content": "W zakładce „Punktacja pomocnicza” w konfiguracji turnieju możesz ustalić kryteria punktacji pomocniczej w preferowanej kolejności. Kolejność określa priorytet przy równej liczbie punktów."
        },
        {
          "title": "Indywidualna punktacja pomocnicza (25+)",
          "content": "Punkty, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progressive Score, FIDE Fine, Direct Encounter, punkty meczowe, suma rankingów przeciwników, średni ranking przeciwników, Performance, punkty dogrywki, małe punkty + kwalifikacja, najwięcej partii czarnymi, większa liczba wygranych, system Koya, wartość wpisana ręcznie, system Arranz, Games Descending, Recursive Rating Performance, Average Recursive Performance, Rating Performance Without 2, Sum Buchholz Variable, wyniki w tej samej grupie punktowej."
        },
        {
          "title": "Drużynowa punktacja pomocnicza",
          "content": "W turniejach drużynowych: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Zarządzanie rundami",
      "icon": "🔄",
      "items": [
        {
          "title": "Tworzenie rund i generowanie kojarzeń",
          "content": "Twórz nowe rundy i pozwól programowi kojarzącemu automatycznie wygenerować kojarzenia. Program uwzględnia punkty, przydział kolorów i wymagania przepisów."
        },
        {
          "title": "Wprowadzanie wyników",
          "content": "Wprowadzaj wyniki bezpośrednio na stronie kojarzeń: wygrana białych, wygrana czarnych, remis, walkower (białe lub czarne), pauza (1, ½ lub 0 punktów), obustronny walkower lub partia nierozegrana."
        },
        {
          "title": "Zamykanie i ponowne otwieranie rund",
          "content": "Ukończ rundę, aby odblokować następną rundę do łączenia. W razie potrzeby można ponownie otworzyć zakończoną rundę, aby poprawić wyniki."
        },
        {
          "title": "Ponowne generowanie kojarzeń",
          "content": "Jeśli łączenie jest nieprawidłowe, może być całkowicie zregenerowane. Ostrzeżenie: wszelkie wprowadzone wyniki zostaną utracone."
        },
        {
          "title": "Automatyczne kojarzenie pozostałych zawodników",
          "content": "System szwajcarski: najpierw skojarz ręcznie kilka szachownic w edytorze (np. w rundzie utworzonej przez 'Pair manually'), a następnie kliknij 'Kojarz resztę automatycznie'. Każda pełna szachownica pozostaje bez zmian; silnik kojarzy wszystkich pozostałych zawodników według zwykłych zasad (zakazane pary, ochrona klubowa, przyspieszenie). Wnioskowane pauzy są uwzględniane, a nieparzysty zawodnik otrzymuje pauzę. Niezapisane zmiany są najpierw zapisywane."
        },
        {
          "title": "Wyłączenia z rundy",
          "content": "Poszczególnych zawodników można wyłączyć z określonych rund (np. z powodu nieobecności). Otrzymają pauzę albo po prostu nie zostaną skojarzeni.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Harmonogram rund",
          "content": "Ustalić datę i godzinę każdej rundy. Harmonogram jest wyświetlany na stronie turnieju publicznego i w przeglądzie turnieju.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Tryby wprowadzania wyników",
      "icon": "📝",
      "items": [
        {
          "title": "Zatwierdza sędzia",
          "content": "Zawodnicy zgłaszają wyniki, a sędzia je sprawdza i zatwierdza. Najbezpieczniejszy tryb dla oficjalnych turniejów.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Potwierdzają obaj",
          "content": "Obaj zawodnicy muszą potwierdzić wynik. Jeśli zgłoszenia są sprzeczne, powstaje sprzeciw do rozstrzygnięcia przez sędziego."
        },
        {
          "title": "Wpis bezpośredni",
          "content": "Przedstawiony wynik zostaje niezwłocznie przyjęty. Nadaje się do przypadkowych turniejów lub imprez klubowych."
        },
        {
          "title": "Zarządzanie zgłoszeniami wyników",
          "content": "W sekcji „Zgłoszone wyniki” widać wszystkie zgłoszone wyniki, potwierdzenia i sprzeciwy. Sędzia może rozstrzygać sprzeciwy bezpośrednio."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Turnieje drużynowe",
      "icon": "🏅",
      "items": [
        {
          "title": "Zarządzanie drużynami",
          "content": "Twórz drużyny i przydzielaj do nich zawodników. Kolejność szachownic określa, który zawodnik gra na której szachownicy.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Kojarzenia na szachownicach",
          "content": "W meczach drużynowych szachownice w każdym meczu są przydzielane automatycznie. Wyniki są zapisywane zarówno dla każdej szachownicy, jak i jako wynik drużyny (małe punkty i punkty meczowe)."
        },
        {
          "title": "Punktacja drużynowa",
          "content": "Klasyfikację drużynową można sortować według punktów meczowych (2/1/0 lub 3/1/0) i małych punktów. Dostępna jest osobna drużynowa punktacja pomocnicza (Buchholz, Sonneborn-Berger, Direct Encounter)."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategorie i nagrody",
      "icon": "🎖️",
      "items": [
        {
          "title": "Kategorie wiekowe (Młodzież)",
          "content": "Tworzenie kategorii wiekowych dla młodzieży (np. U8, U10, U12). Gracze są automatycznie przydzielani na podstawie ich roku urodzenia.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Kategorie wiekowe (Seniorzy)",
          "content": "Dla ratingów seniorów (np. O50, O65), można ustawić minimalne kategorie wiekowe.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Kategorie rankingowe",
          "content": "Grupuj zawodników według przedziałów rankingu (np. U1400, U1800) w osobne klasyfikacje kategorii.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategorie według klasy szkolnej",
          "content": "W turniejach szkolnych grupuj zawodników według klasy (np. klasy 1–4 lub 5–7): kategoria klas obejmuje przedział od najniższej do najwyższej klasy (do 13). Zawodnicy są przydzielani według wpisanej dla nich klasy (np. 5, 5a, Kl. 5 lub przedział, taki jak 3/4); zawodnik bez rozpoznawalnej klasy nie należy do żadnej kategorii klas.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Konfiguracja nagród",
          "content": "Określ nagrody za poszczególne miejsca w klasyfikacji ogólnej — kwotę i sposób jej podziału między zawodników na tym samym miejscu; lista nagród je przyznaje (turniej pucharowy według drabinki, turniej wieloetapowy według klasyfikacji końcowej). Nagrody w kategoriach: w sekcji 'Nagrody w kategoriach' każda kategoria (zakładka Kategorie) otrzymuje swoją 1., 2., … nagrodę; przypada ona najlepszym zawodnikom kategorii w tej samej klasyfikacji i nie jest dzielona (decyduje punktacja pomocnicza). 'Bez dublowania nagród' (domyślnie): zawodnik otrzymuje tylko jedną nagrodę, wyższą, przy równych kwotach nagrodę za miejsce; druga nagroda przechodzi na kolejnego zawodnika. 'Zaokrąglanie do pełnych jednostek' zaokrągla dzielone nagrody w dół, a pozostałe jednostki daje po jednej wyżej sklasyfikowanym zawodnikom. Turnieje drużynowe nie przyznają nagród w kategoriach."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Zarządzanie rejestracją",
      "icon": "📋",
      "items": [
        {
          "title": "Zarządzanie zgłoszeniami online",
          "content": "Pod 'Registrations' można zobaczyć wszystkie przychodzące rejestracje online. Można je zatwierdzić lub odrzucić indywidualnie lub luzem.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Włączenie / wyłączenie rejestracji",
          "content": "W konfiguracji turnieju, można przełączać rejestrację online na i off. Po włączeniu, link rejestracyjny pojawia się na stronie turnieju publicznego."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Publikowanie",
      "icon": "🌐",
      "items": [
        {
          "title": "Publikowanie turnieju",
          "content": "Użyj Publish toggle, aby twój turniej publicznie widoczny. Tak długo jak turniej jest nieopublikowany, jest on widoczny tylko dla zalogowanych użytkowników z dostępem."
        },
        {
          "title": "Slug publiczny",
          "content": "Nadaj czytelny slug, aby uzyskać przejrzysty adres URL (np. /public/tournaments/club-championship-2026). Bez sluga używany jest wewnętrzny identyfikator."
        },
        {
          "title": "Co staje się publiczne?",
          "content": "Klasyfikacja, kojarzenia, tabela krzyżowa, lista zawodników i harmonogram rund. Opcjonalnie także rejestracja online i portal zawodnika."
        },
        {
          "title": "Powiadomienia push dla zawodników",
          "content": "Zawodnicy, rodzice i trenerzy mogą na publicznej stronie turnieju za pomocą „Powiadamiaj mnie” otrzymywać powiadomienie, gdy runda zostanie skojarzona. Nie musisz nic robić: nie ma kroku publikacji, powiadomienia wychodzą kilka sekund po zapisaniu rundy. Podgląd kojarzeń niczego nie wysyła; nieopublikowane turnieje i kopie testowe nigdy niczego nie wysyłają. Gdy zmienisz kojarzenia, tylko zawodnicy, których to dotyczy, otrzymają powiadomienie „zmiana”; gdy usuniesz rundę, jej zawodnicy otrzymają „wycofane”. Nie widzisz, kto obserwuje — zapisy są anonimowe. Po przywróceniu kopii zapasowej wszyscy muszą zapisać się ponownie. Przycisk pojawia się tylko wtedy, gdy operator witryny skonfigurował push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Raporty i eksport",
      "icon": "🖨️",
      "items": [
        {
          "title": "Tabela krzyżowa",
          "content": "Generuj gotowe do druku krzyżówki ze wszystkimi wynikami. Idealny do delegowania na miejscu i na stronach internetowych klubu."
        },
        {
          "title": "Statystyki",
          "content": "Statystyki turniejów z przeglądem dystrybucji wyników, rozwoju ratingu i innych wskaźników."
        },
        {
          "title": "Niestandardowe układy raportów",
          "content": "Twórz i zapisuj własne układy kolumn raportów. Wybierz, które kolumny (nazwisko, klub, ranking, punkty, punktacja pomocnicza itp.) i w jakiej kolejności mają się pojawić.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Eksport Excel",
          "content": "Eksportuj listy graczy, pozycje i wyniki jako plik Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Konfiguracja kiosku (ekran w sali)",
      "icon": "📺",
      "items": [
        {
          "title": "Strona konfiguracji",
          "content": "Pod adresem /public/kiosk/<slug>/setup znajduje się publiczny formularz, który tworzy adres URL kiosku: pola wyboru widoków (kojarzenia, klasyfikacja, najnowsze wyniki, tabela krzyżowa, drabinka KO, klasyfikacja drużynowa), rotacja wł./wył., interwał (5–600 s), własny tytuł i zewnętrzne adresy URL do osadzenia. „Uruchom kiosk” otwiera adres URL w nowej karcie, którą możesz wyświetlić na pełnym ekranie.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "Parametry URL",
          "content": "Cała konfiguracja jest zapisana w parametrach zapytania — nie jest potrzebny żaden wiersz w bazie. Przykład: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Możesz zapisać jeden adres URL na każdy telewizor (np. sala A: kojarzenia + klasyfikacja; sala B: drabinka KO + iframe sponsora).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Wpis wyniku przez zawodnika (submit=1)",
          "content": "W turniejach indywidualnych `submit=1` włącza okno wyszukiwania dotykiem. Zawodnicy dotykają swojego nazwiska, widzą swoje kojarzenie i zgłaszają wynik. Zgłoszenie trafia do /tournaments/<id>/results z oznaczeniem „Kiosk” i czeka na Twoje zatwierdzenie. W turniejach drużynowych kiosk działa tylko w trybie odczytu.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Osadzanie stron zewnętrznych",
          "content": "Między widokami turnieju mogą się wyświetlać dowolne strony internetowe (strony sponsorów, harmonogramy, federacje). Są osadzane jako iframe — niektóre strony blokują to przez X-Frame-Options/CSP, co będzie widoczne podczas wyświetlania."
        },
        {
          "title": "Odśwież",
          "content": "Kiosk co `interval` sekund pobiera w tle nowe dane. Nowe kojarzenia i wyniki pojawiają się automatycznie, bez ręcznego odświeżania."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "Eksport DWZ, TRF i SWT",
      "icon": "📤",
      "items": [
        {
          "title": "Eksport DWZ (Wertungsportal XML)",
          "content": "Eksportuj turniej jako plik turniejowy DWZ (schemat DSB_DWZ_TournamentReport 2.5) do zgłaszania do Wertungsportal Niemieckiej Federacji Szachowej (DSB). Plik zawiera wszystkie dane zawodników i partie w oficjalnym formacie i jest dostępny dla wszystkich typów turniejów.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Eksport TRF",
          "content": "Eksport w formacie TRF (plik sprawozdania z turnieju) do obliczania ratingu FIDE. Standardowy format dla międzynarodowych turniejów.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Eksport SWT (SwissChess, eksperymentalny)",
          "content": "Eksportuj turniej jako plik SwissChess .SWT, aby kontynuować go w programie SwissChess lub stamtąd go zgłosić: turnieje indywidualne i drużynowe w systemie szwajcarskim i kołowym; WAM pobiera się jako ZIP z jednym plikiem .SWT na grupę, a turniej wieloetapowy oferuje jeden plik na każdy etap szwajcarski lub kołowy. Turnieje pucharowe nie są eksportowane. Eksport jest eksperymentalny: dotąd sprawdzono go tylko przez ponowny import, jeszcze nie w samym programie SwissChess. Przed pobraniem okno dialogowe pokazuje, co zostało skrócone lub pominięte — otwórz plik w programie SwissChess i sprawdź listy, tabelę krzyżową i wyniki, zanim zaczniesz na nim polegać.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Kopia zapasowa i narzędzia",
      "icon": "🛠️",
      "items": [
        {
          "title": "Kopia zapasowa turnieju",
          "content": "Utwórz pełną kopię zapasową turnieju jako plik. Zawiera wszystkich zawodników, rundy, kojarzenia i wyniki."
        },
        {
          "title": "Duplikuj turniej",
          "content": "Utwórz kopię istniejącego turnieju ze wszystkimi ustawieniami i zawodnikami, ale bez rund. Idealne dla turniejów cyklicznych. Kopia testowa może przejąć także rundy i wyniki, aby coś wypróbować bez naruszania oryginału."
        },
        {
          "title": "Zmień format turnieju",
          "content": "Zmień turniej na inny format z tej samej rodziny — indywidualny lub drużynowy (np. system szwajcarski → turniej kołowy). Przed 1. rundą zmieniany jest cały turniej. Po rozegranych rundach zostają one zachowane, a kolejna runda jest kojarzona nowym systemem; system pucharowy dodaje się jako nowy etap po selekcji. Niemożliwe zmiany (np. z turnieju pucharowego lub na WAM) są odrzucane z wyjaśnieniem i obejściem."
        },
        {
          "title": "Podział turnieju",
          "content": "Podziel turniej na wiele turniejów - np. według kategorii lub grup. Przydatne do turniejów z osobnymi klasami ratingowymi.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "Turnieje WAM",
      "icon": "🎯",
      "items": [
        {
          "title": "Przydział do grup",
          "content": "W trybie WAM najpierw podzielimy pole na grupy. Okno dialogowe \"Przypisz grupy\" oferuje dystrybucję serpentynową, sekwencyjną i losową. Rozmiary grup są automatycznie zrównoważone.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Przebieg",
          "content": "WAM przebiega w fazach: podział na grupy → turnieje kołowe w grupach (cały terminarz naraz) → opcjonalnie faza pucharowa → klasyfikacja końcowa. Faza pucharowa to osobny etap z własnymi kojarzeniami, wynikami i zakładką tabeli."
        },
        {
          "title": "Klasyfikacja grup",
          "content": "Każda grupa ma własną tabelę z punktami i punktacją pomocniczą. Publiczna strona turnieju pokazuje wszystkie tabele grup obok siebie, a klasyfikacja końcowa łączy je według skonfigurowanych zasad."
        },
        {
          "title": "Faza pucharowa w WAM",
          "content": "Po rozegraniu rund grupowych zamień WAM na turniej pucharowy w przeglądzie; nierozegrane jeszcze rundy grupowe zostaną usunięte po twoim potwierdzeniu. Z każdej grupy awansuje tyle samo graczy (najwyżej tylu, ilu aktywnych graczy ma najmniejsza grupa), najpierw zwycięzcy grup, rozstawieni na krzyż między grupami: przy dwóch grupach A1 gra z B2, a B1 z A2. Przy parzystej liczbie grup dwóch graczy z tej samej grupy nigdy nie spotyka się w pierwszej rundzie pucharowej; przy nieparzystej może się to zdarzyć. Drabinka jest kojarzona jak każdy turniej pucharowy (pojedyncza lub podwójna eliminacja); gracze bez awansu są klasyfikowani w końcowej klasyfikacji według miejsca w grupie."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Turnieje pucharowe",
      "icon": "🥇",
      "items": [
        {
          "title": "Rozstawienie i tworzenie drabinki",
          "content": "W turnieju pucharowym wybierasz metodę rozstawienia (według rankingu, losowo lub ręcznie). Na tej podstawie generowana jest drabinka — jeśli liczba uczestników nie jest potęgą dwójki, pauzy są przydzielane w 1. rundzie. Obsługiwany jest również drużynowy system pucharowy (KNOCKOUT_TEAM).",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Awans",
          "content": "Po każdej rundzie zwycięzcy automatycznie przechodzą do następnej rundy drabinki. W drużynowym systemie pucharowym o awansie decyduje wynik drużyny (suma małych punktów lub punkty meczowe, zależnie od konfiguracji)."
        },
        {
          "title": "Mecz o 3. miejsce",
          "content": "Można włączyć mecz o 3. miejsce między przegranymi półfinałów. Jest kojarzony równolegle z finałem i uwzględniany w klasyfikacji końcowej.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Współpracownicy i uprawnienia",
      "icon": "🤝",
      "items": [
        {
          "title": "Zapraszanie współpracowników",
          "content": "Możesz zaprosić innych sędziów do współpracy przy swoim turnieju. Ekran konfiguracji pokazuje listę współpracowników z oznaczeniami ról. Wyszukiwarka obsługuje paginację, więc nawet w dużych federacjach można znaleźć każdego sędziego.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Uprawnienie FULL",
          "content": "Z uprawnieniem FULL współpracownik może zrobić wszystko to, co Ty: zmieniać ustawienia turnieju, konfigurować punktację pomocniczą, zapraszać kolejnych współpracowników.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Uprawnienie OPERATIONS",
          "content": "OPERATIONS pozwala współpracownikowi prowadzić turniej na żywo — generować rundy, wprowadzać wyniki, dodawać zawodników, zarządzać zgłoszeniami, prowadzić potwierdzanie obecności — bez zmiany podstawowych ustawień turnieju. Idealne dla sędziów asystentów w dniu gry.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Import i aktualizacja z pliku SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "Który plik?",
          "content": "Plik turnieju (.SWT), tak jak SwissChess zapisuje go w folderze turnieju – nie plik .SWK, .TMP ani .BAK. Kopia rundy (.R01, .R02, …) działa po zmianie nazwy na .SWT. Turnieje szwajcarskie i kołowe indywidualne oraz drużynowe; bez plików pucharowych; maksymalnie 2 MiB. Pliki SwissChess 8 są obsługiwane; plik o innym układzie jest odrzucany z wyjaśnieniem (co znaleziono, gdzie – runda, szachownica, zawodnik –, jaki plik jest oczekiwany i co zrobić), nigdy błędnie odczytywany.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Aktualizacja turnieju z jego pliku",
          "content": "Jeśli prowadzisz turniej w SwissChess, wgrywaj jego plik .SWT po każdym losowaniu lub wprowadzeniu wyników przez „Aktualizuj z SWT” (przegląd turnieju lub nad parowaniami): turniej staje się odzwierciedleniem pliku. Przed zapisem okno pokazuje każdą zmianę – rozpoznanych, dodanych, usuniętych i wycofanych zawodników, zmienione rundy i wyniki. Zawodnicy są dopasowywani jeden po drugim: FIDE ID, ID osoby DSB (PKZ), ZPS i numer członkowski, nazwisko z datą urodzenia, unikalne nazwisko – nigdy zgadywanie. Rozpoznani zawodnicy zachowują powiązanie z profilem, check-in i rejestrację; ustawienia turnieju (nazwa, punktacja pomocnicza, widoczność, wydarzenie) pozostają. Najpierw zapisywana jest kopia zapasowa „Przed aktualizacją z SWT”, która przywraca wszystko.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Kiedy aktualizacja odmawia lub pyta",
          "content": "Odmowa (nic się nie zmienia, komunikat wskazuje wiersze): dwóch zawodników o tym samym nazwisku bez FIDE ID, PKZ ani daty urodzenia, jedno ID dwa razy, dwie drużyny o tej samej nazwie, plik innego rodzaju (indywidualny zamiast drużynowego, inna liczba szachownic), turniej pucharowy, WAM lub wieloetapowy. Pytanie (potwierdzenie jednorazowe): pierwsza aktualizacja turnieju niestworzonego z pliku, turniej zakończony, plik, w którym rozpoznano niewielu zawodników, plik starszy niż dane wprowadzone tutaj oraz usunięcie zawodników z kontem, rejestracją lub check-inem. Wskazówka: nadaj zawodnikom w SwissChess FIDE ID, PKZ lub datę urodzenia – wtedy każde wgranie rozpozna ich bezbłędnie.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Utwórz turniej z TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Import FIDE TRF",
          "content": "Okno importu TRF pozwala utworzyć kompletny turniej z pliku FIDE TRF (Tournament Report File) — wraz z zawodnikami, rundami, kojarzeniami i wynikami. Przydatne do kontynuowania turnieju rozpoczętego w innym programie lub do importu archiwalnego turnieju do analizy. Pliki SwissChess .SWT można też importować bezpośrednio przyciskiem „Importuj SWT” na stronie turniejów: turnieje indywidualne i drużynowe w systemie szwajcarskim i kołowym (plik grupy WAM importuje się jako turniej kołowy), bez plików pucharowych; ustawienia punktacji pomocniczej nie są przejmowane z pliku, a punktacja drużynowa jest odczytywana z pliku, jeśli ją zawiera, w przeciwnym razie przyjmuje się punkty meczowe 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Status ustalany na podstawie rund",
          "content": "Importowane turnieje otrzymują teraz właściwy status zamiast zawsze „SETUP”: wszystkie rundy rozegrane → COMPLETED, część → IN_PROGRESS, żadna → SETUP. Jeśli zakończony turniej nie ma daty zakończenia, jest ona uzupełniana datą rozpoczęcia — w przeciwnym razie zakończone turnieje zaimportowane z TRF po cichu znikałyby z publicznej strony głównej.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Niemiecki format daty (DD.MM.RRRR)",
          "content": "Importer rozpoznaje teraz także niemiecki format z kropkami „DD.MM.RRRR” używany przez Swiss-Chess w plikach TRF — nie tylko daty ISO.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Publiczny profil sędziego",
      "icon": "🪪",
      "items": [
        {
          "title": "Strona profilu /public/arbiters/…",
          "content": "Opcjonalnie możesz utworzyć publiczny profil sędziego: filtrowaną, stronicowaną listę prowadzonych turniejów, statystyki, własną identyfikację wizualną i linki społecznościowe. Domyślnie profil jest prywatny — włączasz go świadomie w /account/profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Przejmowanie aliasów z TRF",
          "content": "Import TRF zbiera nazwiska sędziów głównych jako wpisy ArbiterAlias — każdy wariant pisowni. Przejmij aliasy w swoim profilu, a wszystkie pasujące turnieje zostaną przypisane do Twojej tożsamości.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Strony zastępcze dla nieprzejętych nazwisk",
          "content": "Nieodebrane aliasy nadal otrzymują lekką publiczną stronę z 'Profil claim' CTA, więc system pozostaje przeglądalny nawet przed aktywnym ustawieniem profili."
        },
        {
          "title": "Ustawienia profilu (/account/profile)",
          "content": "W /account/profile zarządzasz widocznością, slugiem, tożsamością, identyfikacją wizualną (logo, kolor akcentu), linkami społecznościowymi i listą swoich ArbiterAliases. Slugi są unikalne — konflikty zwracają 409 „slugTaken”."
        },
        {
          "title": "Publiczne API i kanały",
          "content": "Każdy sędzia udostępnia publiczne API (turnieje, statystyki) oraz kanały iCal i RSS, gotowe do osadzenia na stronach klubów lub subskrypcji w kalendarzach.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Strefa zagrożenia (reset i usuwanie)",
      "icon": "💣",
      "items": [
        {
          "title": "Kto może co zrobić",
          "content": "Reset i usuwanie znajdują się na dole strony /edit i są widoczne tylko dla właściciela (OWNER) — współpracownicy z uprawnieniem FULL nie mogą ich uruchomić. Obie czynności wymagają dokładnego wpisania sluga; serwer ponownie sprawdza slug przed wprowadzeniem zmian.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Reset: usunięcie rozgrywek",
          "content": "Reset najpierw tworzy automatyczną kopię zapasową, a następnie w jednej transakcji usuwa wszystkie rundy (kaskadowo kojarzenia, kojarzenia na szachownicach, wyłączenia, zgłoszenia wyników), zakazane pary, zgłoszenia, potwierdzenia obecności i tokeny magicznych linków. Zawodnicy, drużyny, członkowie i wszystkie tabele konfiguracji zostają zachowane. Status wraca do SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Usuń: Wyczyść wszystko",
          "content": "Usuwanie kasuje turniej całkowicie. Zanim potwierdzisz, musisz pobrać kopię zapasową JSON — TournamentBackup jest powiązany z turniejem i w przeciwnym razie zostałby usunięty razem z nim. Okno pokazuje konkretne podsumowanie skutków („zostanie usuniętych 7 rund, 224 partie, 64 zawodników”).",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Ostrzeżenie o wyłączonej automatycznej kopii zapasowej",
          "content": "Jeśli automatyczna kopia zapasowa jest wyłączona, okno resetu wyraźnie o tym informuje — nadal możesz kontynuować, ale jest to świadoma decyzja."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Turnieje wieloetapowe: budowanie sekwencji etapów",
      "icon": "🔗",
      "items": [
        {
          "title": "Czym jest etap?",
          "content": "Turniej może składać się z kilku kolejnych etapów — na przykład eliminacji systemem szwajcarskim i finału w systemie pucharowym. Pozostaje to jeden turniej z jednym adresem publicznym; rundy, kojarzenia i klasyfikacje należą do swojego etapu. Klasyczne turnieje się nie zmieniają: wewnętrznie mają dokładnie jeden etap. Możliwych jest maksymalnie osiem etapów.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Tworzenie sekwencji etapów w kreatorze",
          "content": "Krok typu kreatora oferuje kartę „Wielostopniową”. Następnie pojawia się kreator scen: jedna karta na etap z nazwą, systemem, liczbą rund i składanym blokiem konfiguracyjnym, którego kolejność można zmieniać metodą przeciągania i upuszczania. Każda karta z wyjątkiem ostatniej zawiera pasek przejściowy; ostatni jest oznaczony jako ranking końcowy.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Szablony",
          "content": "Trzy szablony wypełniają kreator jednym kliknięciem: „Eliminacje + finał” (system szwajcarski jako eliminacje, potem system pucharowy), „Grupy + puchar” (grupy systemem kołowym, liderzy grup awansują do fazy pucharowej) i „Turniej o miejsca” (system szwajcarski, potem drabinka, w której rozgrywane są wszystkie miejsca). Wszystko można później edytować.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Asystent sugestii",
          "content": "Wpisz oczekiwaną liczbę zawodników lub drużyn — opcjonalnie dostępną liczbę rund jako limit — a asystent zaproponuje pasujący podział, np. „x rund systemem szwajcarskim, potem system pucharowy dla najlepszych n”. „Zastosuj” zamienia propozycję na etapy; „Odrzuć” ją odrzuca."
        },
        {
          "title": "Systemy w poszczególnych etapach",
          "content": "Dostępne dla każdego etapu: system szwajcarski, system kołowy (opcjonalnie podzielony na 2–26 grup, opcjonalnie dwukołowy), system pucharowy, drabinka o miejsca oraz warianty drużynowe: szwajcarski drużynowy, kołowy drużynowy i pucharowy drużynowy. Zasady: etapy drużynowe i indywidualne nie mogą następować bezpośrednio po sobie, drabinka o miejsca nie może być pierwszym etapem i na razie jest tylko indywidualna. WAM nie jest tu dostępny: turniej WAM otrzymuje etap pucharowy, gdy po rundach grupowych zamienisz go na turniej pucharowy (zob. Turnieje WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Reguła przejścia dla etapu",
          "content": "Każdy etap oprócz ostatniego wymaga reguły przejścia: ilu awansuje ('najlepszych K', co najmniej 2, lub 'najlepszych K z grupy', co najmniej 1 z grupy) i jak są rozstawiani w następnym etapie — 'zachowaj miejsce', 'skrzyżuj grupy (wąż)', 'stała mapa rozstawienia' lub 'ręcznie przy zamknięciu'. Etap podzielony na grupy musi używać 'najlepszych K z grupy'. Etap pucharowy przyjmie dowolną liczbę awansujących: najwyżej rozstawieni dostają wolne losy do następnej potęgi dwójki. Potęgi dwójki wymaga tylko drabinka o miejsca ustawiona na 'odrzuć i zgłoś' — chyba że reguła remisu to 'awansują wszyscy z równym wynikiem'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Sekwencja etapów zostaje zablokowana po utworzeniu 1. rundy",
          "content": "Etapy można tworzyć, zmieniać ich kolejność i usuwać, dopóki turniej jest w konfiguracji i nie wygenerowano żadnej rundy; potem sekwencja etapów jest zablokowana. System kojarzenia etapu i tak nie może być zmieniony, a ostatniego pozostałego etapu nie można usunąć. Kreator na bieżąco sprawdza poprawność i zaznacza problemy na karcie, która je powoduje.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Turnieje wieloetapowe: przejścia i klasyfikacja końcowa",
      "icon": "🏁",
      "items": [
        {
          "title": "Pasek etapów",
          "content": "Strona kojarzeń pokazuje pasek ze wszystkimi etapami, ich statusem (oczekuje, aktywny, zakończony), liczbą rozegranych rund i, w razie potrzeby, oznaczeniem dogrywki. Rundy są generowane wyłącznie w aktywnym etapie; na kartach pozostałych etapów przyciski generowania są ukryte."
        },
        {
          "title": "Potwierdzanie zakwalifikowanych",
          "content": "Po rozegraniu etapu pojawia się „Zamknij etap → sprawdź awans”. Okno pokazuje tabelę z linią awansu, zakwalifikowanych i wyeliminowanych uczestników, rozstrzygające kryterium punktacji pomocniczej oraz rozstawienie następnego etapu lub drabinkę pierwszej rundy. Dopiero po „Potwierdź awans” można wygenerować następną rundę. Jeśli w międzyczasie klasyfikacja się zmieni, podgląd zostanie wczytany ponownie i trzeba go znów potwierdzić.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Remis na granicy awansu",
          "content": "Trzy konfigurowalne zasady: „decyduje punktacja pomocnicza” (domyślna — jeśli i ona jest równa, sam wybierasz zakwalifikowanych), „dogrywka” (wstawiany jest etap dogrywki) i „awansują wszyscy z równym wynikiem” (drabinka jest uzupełniana pauzami do następnej potęgi dwójki). Wycofani uczestnicy nigdy nie awansują; na ich miejsce przesuwają się kolejni aktywni uczestnicy, o czym informuje okno.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Etapy dogrywki",
          "content": "Dogrywka między dokładnie dwoma uczestnikami jest generowana jako etap pucharowy, więc przy remisie obowiązuje skonfigurowany łańcuch rozstrzygania remisów w systemie pucharowym; trzech lub więcej uczestników gra jednokrotnie systemem kołowym. Już rozstrzygnięci zakwalifikowani są od razu wpisywani do następnego etapu, a zwycięzcy dogrywki dołączają później. Jeśli kilka grup ma jednocześnie remis na swojej granicy awansu, możliwy jest tylko wybór ręczny; dogrywki drużynowe działają tylko dla dokładnie dwóch drużyn.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Wybór ręczny, ponowne otwarcie, ścieżka audytu",
          "content": "Zakwalifikowanych możesz też wybrać ręcznie w oknie; wybór odbiegający od wyliczonej kolejności trzeba potwierdzić jeszcze raz i jest zapisywany z Twoim nazwiskiem. „Otwórz etap ponownie” cofa zamknięcie — potwierdzeni zakwalifikowani są odrzucani, a następny etap traci listę uczestników. Działa to tylko wtedy, gdy następny etap (lub wstawiona dogrywka) nie ma jeszcze rund. Obie czynności pojawiają się w dzienniku aktywności jako „etap zamknięty” / „etap ponownie otwarty”.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Runda o miejsca",
          "content": "W drabince o miejsca rozgrywane są wszystkie miejsca, a nie tylko zwycięzca: przegrani grają dalej o niższe miejsca, rundy są oznaczone jako „runda o miejsca n”, a poszczególne mecze jako „mecz o 5. miejsce”. Liczba uczestników musi być potęgą dwójki — w kreatorze wybierasz między „uzupełnij pauzami” a „odrzuć i zgłoś”. Pauzy otrzymują najwyżej rozstawieni."
        },
        {
          "title": "Widoki etapów, klasyfikacja końcowa i eksport",
          "content": "Publiczna strona turnieju, kojarzenia i tabela krzyżowa otrzymują pasek zakładek etapów; etap pucharowy pokazuje drabinkę zamiast tabeli krzyżowej. Po zakończeniu ostatniego etapu zakładka „Klasyfikacja końcowa” łączy wszystkie etapy: kto zaszedł dalej, jest sklasyfikowany przed wszystkimi wyeliminowanymi wcześniej. Eksport do Excela zapisuje jeden arkusz na etap oraz arkusz zbiorczy (z banerem o tymczasowej klasyfikacji, dopóki turniej trwa). TRF16 może zawierać tylko jeden etap w pliku, dlatego przegląd turnieju pokazuje jeden przycisk TRF na każdy etap, który można wyeksportować (tylko etapy szwajcarskie i kołowe — bez etapów pucharowych, drabinek o miejsca i dogrywek). Eksport DWZ obejmuje natomiast cały turniej ze wszystkimi etapami.",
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
      "title": "Warianty systemu pucharowego: podwójna eliminacja i dogrywki",
      "icon": "🌳",
      "items": [
        {
          "title": "Eliminacja pojedyncza i podwójna",
          "content": "W „Ustawieniach systemu pucharowego” wybierasz format drabinki: pojedyncza lub podwójna eliminacja. W podwójnej eliminacji przegrany z drabinki zwycięzców trafia do drabinki przegranych i odpada dopiero po drugiej porażce; przegrani rundy zwycięzców spotykają się ze zwycięzcami odpowiedniej rundy przegranych, więc nie dochodzi do natychmiastowego rewanżu. Podwójna eliminacja nie jest jeszcze dostępna w drużynowym systemie pucharowym — ustawienie można zapisać, ale generowanie 1. rundy zostanie wtedy odrzucone.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Tryb wielkiego finału",
          "content": "Tylko podwójna eliminacja: w przypadku „pojedynczego finału (bez resetu)” zwycięzca wielkiego finału wygrywa turniej, nawet jeśli pochodzi z drabinki przegranych. W przypadku „resetu drabinki (uczciwy podwójny finał)” planowana jest pojedyncza gra z resetowaniem, jeśli gracz z drabinki przegranych wygra pierwszy wielki finał – wówczas obaj mają dokładnie jedną porażkę. Losowany wielki finał zawsze musi zostać rozstrzygnięty ręcznie.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Rozstrzyganie zremisowanych meczów",
          "content": "Cztery tryby: „ręcznie” (sędzia wybiera zwycięzcę), „tylko armagedon”, „dogrywka blitz → armagedon” oraz „łańcuch FIDE: szachy szybkie → blitz → armagedon”. Etapy w szachach szybkich i blitzu to po dwie partie, armagedon to jedna. Armagedon jest asymetryczny: białe muszą wygrać, remis liczy się jako wygrana czarnych — dlatego łańcuch zawsze się na nim kończy. Tempo gry dla szachów szybkich, blitza i armagedonu (białe/czarne) konfiguruje się obok.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Jak przebiega runda dogrywki",
          "content": "Gdy wygenerujesz następną rundę, system utworzy osobną rundę dogrywki tylko dla zremisowanych meczów — zawierającą wyłącznie dotyczące ich kojarzenia i oznaczoną etapem (dogrywka w szachach szybkich, dogrywka blitz, armagedon). Rozegraj tę rundę, a potem ponownie wygeneruj następną rundę. W turniejach drużynowych w szachach szybkich i blitzu powtarzane są wszystkie szachownice, a armagedon gra się tylko na 1. szachownicy, przy czym remis premiuje drużynę gości."
        },
        {
          "title": "Ręczne rozstrzyganie zremisowanych meczów",
          "content": "W trybie „ręcznym” – lub po wyczerpaniu łańcucha – system zgłasza, że przynajmniej jeden mecz zakończył się remisem. Okno dialogowe „Rozstrzygnij wylosowane mecze pucharowe” pozwala wybrać zwycięzcę każdego meczu i na tej podstawie wygenerować następną rundę. Decyzja jest kontrolowana i może zostać nadpisana poprzez ponowny wybór."
        },
        {
          "title": "Co zostaje zablokowane po 1. rundzie",
          "content": "Gdy tylko 1. runda zostanie skojarzona, format drabinki, liczba partii w meczu i metoda rozstawienia są blokowane (HTTP 409); zasada rozstrzygania remisów i jej tempo gry pozostają edytowalne. Edytor ręcznego rozstawienia metodą przeciągnij i upuść jest dostępny tylko w indywidualnym systemie pucharowym z metodą rozstawienia „ręcznie” i przed pierwszą rundą. W turnieju wieloetapowym etap pucharowy rozstawia zakwalifikowanych według reguły przejścia, więc metoda rozstawienia turnieju nie ma tam zastosowania.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Widoki i nazwy rund",
          "content": "Na stronie kojarzeń możesz przełączać się między drabinką a listą rund; w podwójnej eliminacji drabinka zwycięzców, drabinka przegranych i wielki finał są pokazywane osobno. Publiczna drabinka znajduje się pod adresem /public/tournaments/<slug>/bracket. Nazwy rund są wyliczane: finał, półfinał, ćwierćfinał, w pozostałych przypadkach „1/8 finału”, „1/16 finału” itd., a także „przegrani R n”, „wielki finał”, „wielki finał (rewanż)” i „mecz o 3. miejsce”."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lista, podgląd i plik raportu",
      "icon": "🧾",
      "items": [
        {
          "title": "Skąd pochodzi lista DWZ",
          "content": "Lista DWZ nie jest przesyłana, ale synchronizowana automatycznie poprzez interfejs REST portalu ratingowego niemieckiej federacji. Na /rating-lists pojawia się lista DWZ z okresem ważności, liczbą graczy i datą importu; znajdujące się tam przyciski przesyłania i ponownej synchronizacji dotyczą wyłącznie list FIDE.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Codzienna synchronizacja",
          "content": "Synchronizacja DWZ jest uruchamiana codziennie o 03:00 i przy uruchomieniu serwera, jeśli istniejąca lista jest starsza niż siedem dni. Jeśli dane portalu ratingowego nie uległy zmianie od ostatniego importu, import jest pomijany — lista, która wygląda na „niezaktualizowaną”, jest zwykle prawidłowa, a nie uszkodzona. Wymuszony ponowny import jest dostępny tylko za pośrednictwem wyzwalacza zadania administratora. Każde uruchomienie powoduje utworzenie wpisu zadania; Importy DWZ i FIDE blokują się wzajemnie, więc serwer nigdy nie wykonuje dwóch dużych importów na raz.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Podgląd DWZ wewnątrz turnieju",
          "content": "Kolumna „Podgląd DWZ” szacuje nowy DWZ po każdej rundzie według niemieckich przepisów rankingowych (współczynnik rozwoju z przyspieszeniem dla młodzieży poniżej 20 lat i hamowaniem poniżej DWZ 1300 przy ujemnym wyniku). Walkowery i pauzy są pomijane. Zawodnicy bez rankingu otrzymują pierwszy DWZ dopiero po co najmniej pięciu partiach z przeciwnikami z rankingiem. Podstawą jest ranking zamrożony na starcie turnieju. Podgląd jest wyraźnie nieoficjalny — wiążące jest obliczenie federacji.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "Indeks DWZ ma znaczenie",
          "content": "DWZ jest wyświetlany jako „ranking – indeks” (np. 1900 - 65). Indeks ogranicza, jak bardzo ranking może się zmienić, i jest pobierany automatycznie z listy DWZ. Dla zawodnika wpisanego ręcznie bez indeksu podgląd stosuje ograniczenie dla doświadczonych zawodników, a nie bardzo wąskie ograniczenie dla początkujących. DWZ równy 0 oznacza „brak rankingu krajowego” — tak na liście pojawiają się członkowie federacji bez DWZ."
        },
        {
          "title": "Tworzenie pliku raportu DWZ",
          "content": "„Eksportuj DWZ” w przeglądzie turnieju tworzy plik XML dla portalu rankingowego (schemat DSB_DWZ_TournamentReport 2.5) dla każdego typu turnieju. Uwzględniane są tylko zakończone rundy; rundy dogrywek w systemie pucharowym (szachy szybkie, blitz, armagedon) są pomijane, a etapy dogrywki są uwzględniane. Turnieje drużynowe są raportowane szachownica po szachownicy jako partie indywidualne. Identyfikator turnieju pozostaje stały przy kolejnych eksportach, aby można było dopasować poprawki.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Czego wymaga eksport",
          "content": "Jeśli brakuje obowiązkowych danych, eksport zostaje przerwany z konkretną listą braków zamiast tworzyć bezużyteczny plik: miejsce, tempo gry, data rozpoczęcia, prawidłowa liczba rund, co najmniej dwóch uczestników, co najmniej jedna partia rankingowa oraz rok urodzenia i unikalny numer startowy każdego zawodnika. Komunikat wymienia zawodników, których to dotyczy — uzupełnij dane i wyeksportuj ponownie.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Publiczne wyszukiwanie zawodników federacji",
          "content": "Przeszukiwanie listy DWZ działa również bez logowania (samodzielna rejestracja, wyszukiwanie graczy): co najmniej dwa znaki, ograniczone do 30 żądań na IP na minutę. Zawodnik federacji ma jeden rekord na klub – aktywny jest miarodajny i określa pokazany klub."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Kreator i tryb eksperta",
      "icon": "🧭",
      "items": [
        {
          "title": "Kreator z przewodnikiem",
          "content": "Nowe turnieje tworzy się pod adresem /tournaments/new w pięciu krokach: typ, podstawy, format i rundy, punktacja i ranking, przegląd i utworzenie. Wybranie karty „Wieloetapowy” w kroku typu dodaje krok sekwencji etapów. Krok przeglądu pokazuje dokładnie, co zostanie zapisane.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Sugerowana liczba rund",
          "content": "Wprowadź oczekiwaną liczbę graczy, a kreator zasugeruje liczbę rund (np. 5 rund do 8 graczy, 7 do 32, 9 do 64). Liczba ma charakter informacyjny i nie jest przechowywana. W przypadku turniejów systemem kołowym i pucharowym liczba rund i tak jest obliczana na podstawie listy graczy."
        },
        {
          "title": "Tryb eksperta",
          "content": "Opcja „Przełącz do trybu eksperckiego” otwiera plik /tournaments/nowy/ekspert w tej samej formie, co ustawienia turnieju — każda zakładka na jednym ekranie, bez wskazówek krok po kroku. Zapisuje tę samą ścieżkę, więc wynik jest identyczny.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Transmisja partii na żywo",
      "icon": "🎥",
      "items": [
        {
          "title": "Trzy rodzaje źródeł",
          "content": "W zakładce „Transmisja” możesz skonfigurować źródło na żywo: „PGN URL” (ciągle aktualizowany plik PGN publikowany przez DGT LiveChess, LiveChess Cloud lub transmisje Lichess), „PGN upload” (plik o rozmiarze do 2 MB; ponowne przesłanie zastępuje poprzednie partie) lub „DGT LiveChess” (bezpośrednie połączenie z serwerem LiveChess w sieci obiektu za pomocą przycisku „połączenie testowe”). Interwał odpytywania można konfigurować.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Przekaźnik do instalacji w chmurze",
          "content": "Jeśli OpenPairing działa w chmurze, nie ma dostępu do sieci w miejscu gry. W takim przypadku uruchom dołączony skrypt przekaźnika (scripts/broadcast-relay.ts) na laptopie turniejowym z adresem LiveChess, adresem URL odbioru i tokenem pokazanym przy tworzeniu źródła; skrypt wysyła partie na zewnątrz.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Dopasowywanie partii do kojarzeń",
          "content": "Partie są dopasowywane do kojarzeń w tej kolejności: ręczne przypisanie, potem numer szachownicy z PGN (z konfigurowalnym przesunięciem numeru szachownicy), a na końcu dopasowanie nazwisk. Jeśli dopasowanie pozostaje niejednoznaczne, partia jest oznaczana jako nieprzypisana i nigdy nie jest zgadywana — przypisujesz ją sam w oknie.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Wyniki transmisji",
          "content": "Opcjonalnie transmisja może sugerować wyniki. Sugestie lądują w tej samej kolejce, co zgłoszenia graczy i nigdy nie są stosowane automatycznie — zatwierdzenie pozostaje z Tobą.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Publiczna strona partii",
          "content": "Widzowie oglądają szachownice pod adresem /public/tournaments/<slug>/games: diagram, zegary, wynik i przeglądarkę partii do przechodzenia przez ruchy; partie na żywo są wyświetlane jako pierwsze, a strona sama się odświeża. Można pobrać PGN rundy lub całego turnieju. Partie Chess960 są poprawnie odczytywane.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Obrazy, zdjęcia i tekst turnieju",
      "icon": "🖼️",
      "items": [
        {
          "title": "Baner i galeria zdjęć",
          "content": "W zakładce „Media” możesz przesłać baner, który umieści się na górze publicznej strony turnieju oraz maksymalnie 20 zdjęć z galerii (5 MB każde, JPEG/PNG/WebP; rozmiar zmieniany jest po stronie serwera i przechowywany jako WebP). Zmień ich kolejność, przeciągając; napisy są opcjonalne.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Zatwierdzanie zdjęć zawodników",
          "content": "Gracze mogą dodawać własne zdjęcia za pośrednictwem portalu. Pojawiają się dopiero po zatwierdzeniu w sekcji „oczekujące na zatwierdzenie”; tylko zatwierdzone obrazy z galerii są kiedykolwiek publiczne. Podpisy są pozbawione kodu HTML po stronie serwera.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Opis turnieju",
          "content": "Zakładka „Opis” zawiera edytor tekstu sformatowanego (nagłówki, listy, cytaty, linki, tabele) umożliwiającego swobodne wyświetlanie tekstu turniejowego na stronie publicznej. Tekst może być sporządzony w języku niemieckim i angielskim."
        },
        {
          "title": "Importowanie istniejącego ogłoszenia",
          "content": "Zamiast przepisywać, prześlij istniejące ogłoszenie w formacie.docx,.odt,.pdf lub.rtf (maks. 10 MB). Tekst jest konwertowany i pozostaje edytowalny w edytorze; obrazy nie są przenoszone. Sprawdź to przed zapisaniem – import zastępuje bieżący tekst.",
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
      "title": "Dziennik aktywności i zakwestionowane wyniki",
      "icon": "📜",
      "items": [
        {
          "title": "Historia turnieju",
          "content": "Zakładka „Aktywność” rejestruje każdą zmianę w turnieju — od wygenerowania kojarzeń przez poprawki wyników aż po zamknięcie etapu. Filtruj według wagi (informacja, uwaga, krytyczne), wykonawcy (sędzia, system, zawodnik w portalu), obiektu i zakresu czasu; każdy wpis rozwija się w porównanie przed/po. Właściciel może wyeksportować dziennik jako plik CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Historia publiczna",
          "content": "Podzbiór wydarzeń pojawia się także w /public/tournaments/<slug>/activity. Pola osobiste (e-mail, telefon, data urodzenia, adres, członkostwo i numery FIDE) są usuwane, a wydarzenia wewnętrzne pozostają całkowicie prywatne.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Zakwestionowane wyniki",
          "content": "Gdy zawodnik zakwestionuje potwierdzony wynik, powstaje sprzeciw. /tournaments/<id>/disputes pokazuje wszystkie przypadki z rundą, zawodnikami, zgłoszonym wynikiem, uzasadnieniem i statusem (oczekuje, rozstrzygnięty, odrzucony). Strona nie jest obecnie dostępna z paska zakładek i otwiera się ją przez adres. Rozstrzygnięcie sprzeciwu może zawierać poprawiony wynik — jest on zapisywany w kojarzeniu, wyniku szachownicy i wyniku rundy oraz odnotowywany w dzienniku.",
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
      "title": "Kopie zapasowe, przywracanie i import",
      "icon": "💾",
      "items": [
        {
          "title": "Automatyczne punkty przywracania",
          "content": "Przed ryzykownymi operacjami system sam tworzy kopię zapasową. Przyczyna jest podana obok: wygenerowanie kojarzeń, ponowne wygenerowanie kojarzeń, edycja kojarzeń, nadpisanie wyniku, usunięcie rundy, zbiorczy import zawodników, zmiana typu, przed przywróceniem — oraz „ręczne” dla punktów tworzonych samodzielnie.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Przywracanie i pobieranie",
          "content": "W zakładce „Kopie zapasowe” każdy punkt można pobrać, usunąć lub przywrócić. Przywracanie powoduje zastąpienie wszystkich bieżących danych turniejowych danymi z kopii zapasowej — w oknie dialogowym pojawia się informacja, że ​​nie można tego cofnąć, a najpierw automatycznie brany jest punkt „przed przywróceniem”."
        },
        {
          "title": "Tworzenie turnieju z pliku kopii zapasowej",
          "content": "Na liście turniejów dostępna jest opcja „Importuj kopię zapasową”: plik kopii zapasowej JSON staje się nowym turniejem — przydatny do przejęcia turnieju z innej instalacji lub przywrócenia czytelności zarchiwizowanego wydarzenia.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Importowanie z adresu URL TRF",
          "content": "„Importuj z adresu URL” pobiera plik FIDE TRF bezpośrednio z publicznego adresu (np. eksport TRF turnieju szwajcarskiego z Lichess lub link wygenerowany przez SwissChess, JaVaFo lub bbpPairings) i tworzy nowy turniej z zawodnikami, rundami i wynikami. Akceptowane są wyłącznie pliki TRF; adresy wewnętrzne są blokowane, a rozmiar i czas pobierania są ograniczone.",
          "badges": [
            "TRF",
            "URL"
          ]
        }
      ]
    },
    {
      "id": "chess960",
      "title": "Chess960 (szachy losowe Fischera)",
      "icon": "♟️",
      "items": [
        {
          "title": "Włączenie i wybór trybu",
          "content": "Przełącznik „Chess960 (szachy losowe Fischera)” sprawia, że każda partia zaczyna się z wylosowanej pozycji; kojarzenie, kolory i ranking się nie zmieniają. Tryb pozycji decyduje, jak często losowana jest nowa pozycja: jedna na cały turniej, jedna na rundę (zwykły wybór) lub jedna na partię/szachownicę.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Numery pozycji",
          "content": "Pozycje są identyfikowane za pomocą numeru Scharnagla od 0 do 959; liczba 518 to klasyczna pozycja wyjściowa. Dla trybu „jedna pozycja na cały turniej” możesz przypiąć stałą liczbę; pozostawienie pustego pola losuje losowo po wygenerowaniu rundy 1."
        },
        {
          "title": "Zmiana i ponowne losowanie",
          "content": "„Zmień pozycję” pozwala ustawić inny numer dla rundy lub pojedynczej partii, wpisać prawidłowy FEN Chess960, wylosować pozycję ponownie lub ponownie wylosować pozycje wszystkich partii rundy; FEN można skopiować dla szachownic i wyświetlaczy. Sam przełącznik Chess960 blokuje się po skojarzeniu 1. rundy — pozycje poszczególnych rund można nadal zmieniać.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Więcej narzędzi na dzień turnieju",
      "icon": "🧰",
      "items": [
        {
          "title": "Podgląd turniejów innych sędziów",
          "content": "Jako sędzia możesz przeglądać każdy turniej na platformie — przegląd, zawodników, drużyny, kojarzenia, klasyfikację, raporty i ustawienia w trybie tylko do odczytu, a także eksporty danych TRF, DWZ i Excel. Obszary z danymi osobowymi lub wrażliwymi pozostają ukryte: dziennik aktywności, lista współpracowników, kopie zapasowe, zgłoszenia, potwierdzenia obecności, media i sprzeciwy. Nie możesz niczego zmienić — wymaga to bycia właścicielem lub współpracownikiem.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Panel potwierdzania obecności i QR",
          "content": "Gdy potwierdzanie obecności jest włączone, panel zlicza zawodników obecnych, oczekujących i wszystkich oraz pokazuje metodę przy każdym wpisie. „Skanuj kod QR” potwierdza obecność zawodników za pomocą kamery (kody są podpisane i weryfikowane po stronie serwera). „Oznacz nieobecnych jako nieaktywnych” jednym ruchem oznacza jako nieaktywnych wszystkich zawodników, którzy nie potwierdzili obecności, więc nie zostaną skojarzeni.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Lista kontrolna przed kojarzeniem",
          "content": "Na stronie kojarzeń „Lista kontrolna” otwiera przegląd każdego zawodnika z wynikiem, historią kolorów ze wszystkich rund, poprzednimi przeciwnikami wraz z ich wynikami oraz statusem przesunięcia (w górę lub w dół). To klasyczna kontrola przed opublikowaniem kojarzeń.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Automatyczne uzupełnianie harmonogramu",
          "content": "Na karcie „Harmonogram” funkcja „Autouzupełnianie” wylicza datę każdej rundy na podstawie daty rozpoczęcia, godziny rozpoczęcia i interwału (codziennie, co 2 dni, co tydzień lub dowolna liczba godzin). Poszczególne daty można później nadpisać; „Wyczyść” resetuje wszystko."
        },
        {
          "title": "Przenoszenie zawodników do turnieju siostrzanego",
          "content": "Jeśli ktoś zapisał się do niewłaściwej grupy, „Przenieś” przenosi go do innego turnieju tego samego wydarzenia. Działa to tylko wtedy, gdy żaden z turniejów nie rozpoczął jeszcze rundy; numer startowy, przydział szachownicy i zamrożony ranking startowy są ponownie wyliczane w turnieju docelowym, a przeniesienie jest odnotowywane w dzienniku.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Kontrole przed 1. rundą i pomoce w interfejsie",
      "icon": "⚠️",
      "items": [
        {
          "title": "Ostrzeżenie o sortowaniu przed 1. rundą",
          "content": "Zanim 1. runda zostanie skojarzona, system sprawdza, czy uczestnicy są posortowani według rankingu (a w drużynach — czy kolejność szachownic jest poprawna). Jeśli nie, ostrzeżenie wymienia zawodników lub szachownice, których to dotyczy — dodatkowo pojawia się powiadomienie z dźwiękiem, aby sygnał nie przepadł, jeśli okno zostanie przeoczone. Możesz mimo to kojarzyć albo najpierw poprawić sortowanie.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Pomoc kontekstowa w ustawieniach",
          "content": "Ekrany konfiguracji punktacji pomocniczej, kategorii i nagród zawierają krótkie objaśnienia każdego pojęcia. Rzadko używane opcje nie wymagają już zaglądania do instrukcji.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Punktacja pomocnicza z dwoma miejscami po przecinku",
          "content": "Wartości punktacji pomocniczej w klasyfikacji są zawsze wyświetlane z dwoma miejscami po przecinku (np. 12,50 zamiast 12,5). Pozwala to uniknąć pomyłki z punktami i odpowiada raportom w stylu DSB."
        },
        {
          "title": "Rejestracja tylko na zaproszenie",
          "content": "W konfiguracji turnieju możesz oznaczyć turniej jako dostępny tylko na zaproszenie. System generuje tajny token rejestracyjny; strona rejestracji jest dostępna tylko przez adres URL z tokenem. Turniej pozostaje widoczny publicznie, ale udział jest kontrolowany.",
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
      "title": "Przegląd panelu administracyjnego",
      "icon": "🛡️",
      "items": [
        {
          "title": "Dostęp przez /admin",
          "content": "Użytkownicy z funkcją ADMIN lub SUPER _ ADMIN otrzymują dedykowaną sekcję pod / admin z trzema zakładkami: Jobs, System i Użytkownicy. ARBITER, PLAYER i VIEWER nie mogą wejść i są przekierowywane do / turniejów (lub / mnie dla PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Role i uprawnienia",
          "content": "Pięć ról, od najniższego do najwyższego dostępu: VIEWER (zarezerwowana dla przyszłej roli tylko do odczytu nadawanej przez sędziego; w tej wersji nie można jej przypisać). PLAYER (własne dane zawodnika + dostęp do odczytu; może mieć wiele powiązanych rekordów zawodników w imieniu dzieci lub podopiecznych). ARBITER (własne turnieje + przyjęte współprace). ADMIN (wszystkie turnieje/wydarzenia/listy rankingowe, zarządzanie użytkownikami z rolami poniżej poziomu administratora). SUPER_ADMIN (wszystko powyżej oraz nadawanie innym ról administratora, dostęp do /api/admin/system i zadania destrukcyjne, takie jak backup-purge). Tylko istniejący SUPER_ADMIN może nadać rolę ADMIN lub SUPER_ADMIN.",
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
      "title": "Podszywanie się",
      "icon": "🎭",
      "items": [
        {
          "title": "Zaloguj się jako inny użytkownik",
          "content": "Na karcie Użytkownicy ADMIN może podszyć się pod innego użytkownika — przydatne przy wsparciu i odtwarzaniu zgłoszonych problemów. Pierwotny administrator pozostaje powiązany w tle.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Baner i bezpieczeństwo",
          "content": "Podczas gdy naśladowanie jest aktywne, każda strona pokazuje baner z podszytą nazwą użytkownika i oryginalną nazwą administratora. Baner znajduje się w normalnym przepływie dokumentów (nie lepki), więc nie pokrywa się z navbar."
        },
        {
          "title": "Zakończenie podszywania się",
          "content": "POST /api/auth/end-impersonation kończy sesję i przywraca pierwotne konto. Anonimowi wywołujący otrzymują 401, uwierzytelnieni bez aktywnego podszywania się — 400; czytelne kody statusu do monitorowania.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Zarządzanie użytkownikami",
      "icon": "👤",
      "items": [
        {
          "title": "Lista i tworzenie użytkowników",
          "content": "Karta Użytkowników zawiera listę wszystkich kont z e-mailem, rolą i datą utworzenia. \"Tworzenie nowych\" zawiera hasło tymczasowe użytkownika - to hasło jest wyświetlane raz."
        },
        {
          "title": "Zmiana roli",
          "content": "Kliknięcie zmienia rolę użytkownika. Administrator systemu bootstrap jest chroniony przed przypadkowym degradacją - nie można go przeklasyfikować do ARBITER lub PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Reset hasła",
          "content": "'Zresetuj hasło' generuje nowe tymczasowe hasło dla użytkownika. Użytkownik proszony jest o jego zmianę przy następnym logowaniu."
        },
        {
          "title": "Usuń użytkownika",
          "content": "Usuwanie kaskady użytkownika poprzez ich turnieje według schematu; powinno być zrobione celowo."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Zadania i ręczne uruchamianie",
      "icon": "⚙️",
      "items": [
        {
          "title": "Uruchom zadania",
          "content": "Z zakładki Jobs można ręcznie uruchamiać trzy zadania w tle: DWZ sync (reimport listy ratingowej), DB backup (PostgreSQL dump) i backup purge (delete old backup per retent policy). Każdy początek nagrywa wiersz JobRun.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Wyjście na żywo (SSE)",
          "content": "Podczas działania zadania jego wyjście jest przesyłane do przeglądarki przez Server-Sent Events. Widzisz postęp, błędy i końcowy status bez przeładowania strony."
        },
        {
          "title": "Historia zadań",
          "content": "JobRuns utrzymuje się z znacznikami czasu start / end, czas trwania, status wyjścia, i wynikowy. Użyj historii, aby zweryfikować, na przykład, ostatniej nocy kopii zapasowej cron rzeczywiście udało."
        },
        {
          "title": "Wymuszona resynchronizacja DWZ",
          "content": "Ręczny wyzwalacz DWZ ignoruje heurystykę i importuje całkowicie listę DSB. Przydatne, gdy nieaktualne dane pozostają po zmianie listy.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Status systemu",
      "icon": "📈",
      "items": [
        {
          "title": "Baza danych i migracje",
          "content": "Karta System sonduje połączenie DB i pokazuje ostatnią stosowaną migrację Prisma. Pomocna za potwierdzenie, że wszystkie komory / kontenery są na tym samym schemacie."
        },
        {
          "title": "Stan Crona",
          "content": "Dla każdego budynku - w cron (synchronizacja DWZ, kopia zapasowa, czyszczenie kopii zapasowych, codzienne podsumowanie) jest wyświetlany znacznik czasu ostatniego udanego uruchomienia. Brak wpisu oznacza, że zadanie nie jest uruchomione lub jest wyłączone."
        },
        {
          "title": "Zmienne środowiska",
          "content": "Krytyczne zmienne env (DATABASE _ URL, NEXTAUTH _ URL, SMTP _ *, ADMIN _ NOTIFICATION _ EMAIL itp.) są wymienione z ich statusem obecności - wartości NIE są pokazane, tylko 'set' / 'brakujące'. Pozwala dostrzec luki w konfiguracji bez przecieku tajemnic.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informacje o czasie działania",
          "content": "Pokazuje się wersję węzła, czas serwera i czapkę węzła kontenera (1536 MB). Czapka jest zamierzona: wynurza się poza sytuacje pamięci przed zakończeniem procesu przez jądro."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Powiadomienia o awarii",
      "icon": "📧",
      "items": [
        {
          "title": "Odbiorca",
          "content": "Ktokolwiek jest skonfigurowany w ADMIN _ NOTIFICATION _ EMAIL otrzymuje krytyczne wiadomości e-mail z incydentami. Jeśli się wyłączy, alarmy zostaną po cichu wycofane - ustaw je."
        },
        {
          "title": "Co wywołuje alert",
          "content": "Włącza alarm: odpowiedzi HTTP 5xx, monitorowane kody 4xx (403 / 409 / 413), nieudany import (listy ratingowe, TRF), nieudane kopie zapasowe, niezłowione wyjątki i aborcje OOOM.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplikacja",
          "content": "Identyczne błędy są połączone przez przesuwane okno (odcisk palca + kategorii), więc 5xx burza nie generuje setki e-maili. Długość okna jest konfigurowalna przez ADMIN _ Notification _ DEDUP _ MINUTES."
        },
        {
          "title": "Obserwator OOM (Sidecar)",
          "content": "Oddzielny pojemnik Docker ogląda dzienniki kontenera aplikacji dla wzorców OOM / przerwać i e-mail admin nawet jeśli proces aplikacji nie jest już funkcjonalny. Jesteś na bieżąco informowany podczas ciężkich wypadków.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Dzienne podsumowanie",
          "content": "Opcjonalnie cron wysyła dzienną strawę każdego ostrzeżenia z ostatnich 24 godzin - w tym tych tłumionych przez dedukcję. Przydatne do wykrywania rzeczy, które leciały pod radarem.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Katalogi, rankingi i dziennik audytu",
      "icon": "🗂️",
      "items": [
        {
          "title": "Dalsze zakładki administracyjne",
          "content": "Oprócz Zadań, Systemu i Użytkowników dostępna jest zakładka „Kluby” oraz — tylko dla SUPER_ADMINA — „Dziennik audytów”. Dziennik audytu zawiera listę zdarzeń użytkownika (utworzenie, aktualizacja, zmiana roli, usunięcie, podszywanie się, zresetowanie hasła) oraz zmiany w ustawieniach systemu ze znacznikiem czasu, aktorem i kontem, którego dotyczy problem, 50 wpisów na stronę.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Przebudowa katalogu klubów i rankingów",
          "content": "Publiczny katalog klubów i rankingi zawodników pochodzą z list rankingowych i są odbudowywane po każdym pomyślnym imporcie DWZ lub FIDE (rodzaje zawodów „przebudowa katalogu klubowego” i „przebudowa rankingu”). Nieudana przebudowa powoduje, że import jest ważny; przebudowę można również uruchomić ręcznie, a wszystko, czego brakuje, jest uzupełniane przy starcie serwera.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Współrzędne klubu",
          "content": "W zakładce „Kluby” przechowywane są współrzędne mapy klubów; dołączony katalog miejsc automatycznie uzupełnia brakujące lokalizacje. Kluby, które nie pojawiają się już na żadnej liście, są raczej zerowane niż usuwane, więc raz wprowadzone współrzędne zostają zachowane.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Import listy rankingowej (idempotentny)",
      "icon": "🔁",
      "items": [
        {
          "title": "Wznowienie w przypadku częściowej porażki",
          "content": "Jeśli import z listy ratingowej umrze częściowo (np. czkawka sieciowa), następny ciąg zostanie wznowiony, zamiast zaczynać od nowa. Wdrożenie za pomocą częściowych unikalnych indeksów (pkz dla DWZ, fideId dla FIDE) i skipDuplikatów."
        },
        {
          "title": "Atomowa zamiana",
          "content": "Ponowne wczytanie listy nie czyści najpierw starej tabeli — wyszukiwanie działa przez cały czas importu. Dopiero na końcu system atomowo przełącza się na nową listę, więc nie ma okresu z pustymi wynikami wyszukiwania.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Częściowe dane ukryte",
          "content": "Import, który nie został jeszcze zakończony, nie jest narażony w trakcie publicznych poszukiwań. Gracze nigdy nie widzą listy 'pół-załadowany' w połowie import."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Asystenci AI (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Co oferuje serwer MCP",
          "content": "OpenPairing udostępnia serwer Model Context Protocol pod adresem /api/mcp (Streamable HTTP), dzięki czemu asystenci AI, tacy jak Claude, mogą bezpośrednio sprawdzać dane szachowe. Do narzędzi publicznych nie potrzebujesz konta: opublikowane turnieje z tabelami wyników, kojarzeniami, tabelami krzyżowymi, drabinkami, harmonogramami i partiami w PGN, wyszukiwanie zawodników DWZ/FIDE i historia rankingu, kluby, rankingi oraz dawne archiwum DWZ.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Plik konfiguracyjny dla klientów HTTP",
          "content": "Klienci, którzy przyjmują zdalne serwery MCP w konfiguracji JSON mcpServers (na przykład Cursor), potrzebują tylko tego wpisu, bez konta. W Claude Desktop lub na claude.ai dodaj zamiast tego powyższy adres jako własny konektor (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (wiersz poleceń)",
          "content": "Uruchom to polecenie w swoim projekcie, aby zarejestrować serwer w Claude Code; dodaj --scope user, aby był dostępny we wszystkich projektach. W Claude Code polecenie /mcp pokazuje, czy połączenie działa.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klienci obsługujący tylko stdio",
          "content": "Klienci, którzy mogą uruchamiać tylko lokalne programy (stdio), jak claude_desktop_config.json w Claude Desktop, łączą się przez most mcp-remote. Wymaga on Node.js; npx pobiera go przy pierwszym uruchomieniu.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Sędziowie i administratorzy: osobisty token API",
          "content": "Z osobistym tokenem API, wysyłanym jako nagłówek Authorization, sędziowie i administratorzy otrzymują pełny katalog: konfigurację turnieju, zawodników, rundy, wyniki, eksporty i administrację. Token może to, na co pozwala Twoja rola, czyli tylko odczyt albo odczyt i zapis; nieodwracalne operacje, takie jak usuwanie czy resetowanie, wymagają dodatkowo osobnej flagi 'Allow destructive actions' (zezwól na działania destrukcyjne). Dodaj do adresu URL ?profile=lean (90 narzędzi), core (154, domyślnie) lub full (187), aby wybrać zestaw narzędzi.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Utwórz token API", "url": API_TOKENS_URL }
        },
        {
          "title": "Token w Claude Code i klientach stdio",
          "content": "W Claude Code przekaż token za pomocą --header, jak pokazano. W przypadku mcp-remote dopisz \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" do args i ustaw OPENPAIRING_AUTH na \"Bearer opk_…\" w env, dzięki czemu token nie pojawia się na listach procesów.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Struktura projektu i konwencje",
      "icon": "📁",
      "items": [
        {
          "title": "Katalogi",
          "content": "src/app/ (Next.js App Router), src/lib/ (logika biznesowa), src/components/ (UI), prisma/ (schemat, migracje, dane startowe), e2e/ (testy Playwright + dane testowe), bin/ (zewnętrzne programy kojarzące). Alias ścieżki '@/' wskazuje na 'src/'."
        },
        {
          "title": "Przeczytaj CLAUDE.md i AGENTS.md",
          "content": "Oba pliki na zasadach projektu repo root cover. Znaczą one, że Next.js 16 ma przełomowe zmiany - konsultuj się z node _ modules / next / dist / docs / przed napisaniem nowego kodu ramowego."
        },
        {
          "title": "Stos technologiczny",
          "content": "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn / ui (Base UI), Vitest, bbpPairings v6 (external)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "Skrypty NPM",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (serwer deweloperski na localhost:3000), npm run build (build produkcyjny), npm run lint (ESLint), npm test (jednorazowe uruchomienie Vitest), npm run test:watch (Vitest w trybie obserwacji)."
        },
        {
          "title": "Pobierz zewnętrzne binaria",
          "content": "npm run install-bbp pobiera plik binarny bbpPairings do ./bin/. npm run install-javafo pobiera alternatywny program JaVaFo. Bez nich generowanie kojarzeń w systemie szwajcarskim się nie powiedzie."
        },
        {
          "title": "Dane startowe (seed)",
          "content": "npm run seed uruchamia prisma/seed.ts i tworzy około 70 turniejów demonstracyjnych wszystkich siedmiu rodzajów turniejów (każdy status), a także wydarzenie i dwie listy rankingowe. Wszystkie mają prefiks 'DEMO ' (slugi 'demo-…'); wiersze 'TEST ' ze starszego seeda są usuwane. Wersja offline wczytuje te same dane ze swojej pustej listy turniejów ('Wczytaj turnieje demonstracyjne') i usuwa potem dokładnie te dane."
        },
        {
          "title": "Testy end-to-end",
          "content": "npm run test:e2e uruchamia zestaw testów Playwright przez ./e2e/run.sh. test:e2e:api uruchamia tylko sterownik API, test:e2e:ui tylko sterownik UI. Oba korzystają z tych samych danych testowych z e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Baza danych i Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Utwórz migrację",
          "content": "npx prisma migrate dev -- name < name > generuje nową migrację ze zmodyfikowanej prisma / schema. prisma i stosuje go do dev DB."
        },
        {
          "title": "Ponowne generowanie klienta",
          "content": "npx prisma generuje odświeża generowanego klienta Prisma. Ścieżka wyjściowa: src / generowane / prisma - zgodnie z konwencją klient mieszka tam, nie w modułach node _."
        },
        {
          "title": "Modele schematu",
          "content": "Główne modele: User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Konfiguracja: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Administracja/operacje: JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokalny Postgres",
          "content": "docker compose up -d uruchamia kontener PostgreSQL 16 oraz kontenery pomocnicze (sidecary) do kopii zapasowych i OOM-watchera. Profil Caddy aktywuje się tylko w 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testy",
      "icon": "🧪",
      "items": [
        {
          "title": "Ustawienia Vitest",
          "content": "vitest.config.ts ma włączone globule (nie trzeba opisać / to / oczekiwać importu) i zna aliasa \"@ /\". Plik konfiguracji: src / test / setup- intl.ts (oprawy i18n)."
        },
        {
          "title": "Uruchom pojedynczy test",
          "content": "npx vitest run src/lib/category — cały katalog. npx vitest run src/lib/tiebreak/koya.test.ts — jeden plik. Testy znajdują się w folderach __tests__/ obok kodu źródłowego."
        },
        {
          "title": "Rzeczywiste pliki testowe TRF",
          "content": "e2e / osprzęt / posiada 11 prawdziwych plików SwissChess TRF do uprzęży dymnej. Przy zmianie formatu plików I / O, zawsze testować przed prawdziwymi plikami producenta, nie tylko ręcznie wykonane próbki.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e / run.sh zna sterowniki 'api' i 'ui'. Schemat strategiczny pozwala na wykonanie tego samego przypadku testowego jak żądanie HTTP lub za pośrednictwem interfejsu użytkownika - szybkie sprzężenie zwrotne i regresja realistyczna w jednym apartamencie."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Punkty rozszerzenia",
      "icon": "🧩",
      "items": [
        {
          "title": "Dodawanie programu kojarzącego",
          "content": "Utwórz nowy program kojarzący implementujący interfejs Engine w src/lib/pairing/ i zarejestruj go w fabryce engine.ts. Komunikacja odbywa się przez TRF (trf-writer.ts i output-parser.ts) — turniej kołowy używa zamiast tego tabel Bergera i nie potrzebuje zewnętrznego pliku binarnego."
        },
        {
          "title": "Dodawanie punktacji pomocniczej",
          "content": "Napisz czystą funkcję w src/lib/tiebreak/ z sygnaturą (context: TiebreakContext) => number[] i zarejestruj ją w registry.ts. Dla wariantów drużynowych odwzoruj ją w team-registry.ts/team-calculator.ts. Testy w sąsiednim katalogu __tests__/."
        },
        {
          "title": "Filtry kategorii",
          "content": "src/lib/category/ definiuje cztery typy filtrów: AGE (młodzież), AGE_MIN (seniorzy), RATING i GRADE (przedział klas szkolnych). Nowe filtry stosują ten sam wzorzec: czysta funkcja + schemat Zod w src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacjonalizacja",
      "icon": "🌍",
      "items": [
        {
          "title": "Konfiguracja next-intl",
          "content": "next- intl z domyślnym locale niemiecki, cookie-based, bez prefiksu URL. Tłumaczenia na żywo w wiadomości / de.json i wiadomości / en.json. Server- side via getTranslations () from next- intl / server."
        },
        {
          "title": "Strona pomocy jest oddzielna",
          "content": "Ta strona Pomoc (src / app / help / content.ts) celowo ma własne literale (contentDe i contentEn), nie w komunikatach /. To utrzymuje in- app teksty pomocy i przegląd pomocy oddzielone - test src / i18n / _ _ tests _ _ / efficult- help- keys.test.ts chroni granicę."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentacja i uwierzytelnianie",
      "icon": "🔬",
      "items": [
        {
          "title": "Hooki startowe serwera",
          "content": "src / instrumentation.ts implementuje rejestr Next.js () (walidacja env, admin bootstrap, DWZ + coup- purge crons, unhandledDescription / uncaughtException handlers) i onRequestestError (), które przenoszą błędy route- handler do zgłaszającego."
        },
        {
          "title": "Auth Helpers",
          "content": "src / lib / auth- helpers.ts zapewnia requireAuth (), requireTournamentAccess () (własność + kontrola współpracowników) oraz requireAdmin () (rola ADMIN). Trasy API powinny być zawsze strzeżone przez jednego z tych pomocników, a nie przez kontrole adhoc."
        },
        {
          "title": "Admin Notifier",
          "content": "src / lib / notice / notifi- admin.ts jest centralnym punktem wprowadzania wpisów. Nigdy nie rzuca, deduplikuje przez odcisk palca + kategoria + okno, i jest podłączony przez SMTP. Kategorie są utrzymywane w src / lib / notice / invisories.ts (HTTP _ 5XX, BACKUP _ FAILURE, IMPORT _ FAILURE, UNCAUHT _ EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
