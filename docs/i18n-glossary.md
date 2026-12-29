# Chess terminology glossary for translations

Which word each locale uses for the chess / tournament / UI terms that machine translation tends to get in the wrong sense ("round" as the shape, "board" as a committee, "draw" as drawing a picture, "bye" as goodbye, "save" as rescue …). `messages/de.json` and `messages/en.json` are the hand-authored sources; the other 29 bundles (and the help files `src/app/help/content.<locale>.ts`) follow this table.

**When translating or reviewing a string:** find its domain terms here and use the locale's term, in the same sense, consistently across the bundle and the help file. German disambiguates English: *Remis* (result ½–½) vs *Auslosung* (drawing lots), *Brett* (board number), *spielfrei/Freilos* (bye), *Feinwertung* (tiebreak score), *Klassenstufe* (school grade).

Cells marked ⚠ are uncertain: the federation's own term could not be confirmed and the common chess-press term was used. A native chess player of that language should confirm them; change them here and in the bundle together.

Pinned keys: `src/i18n/__tests__/glossary-senses.test.ts` checks for every locale that 15 single-term labels (`common.round`, `common.board`, `common.white`, `common.black`, `player.draw`, `pairing.pairings`, `standings.standings`, `common.club`, `common.rating`, `tabs.tiebreaks`, `tournamentType.ROUND_ROBIN`, `tournamentType.KNOCKOUT`, `pairing.teamEditor.bye`, `auth.roleArbiter`, `reports.crosstable`) equal this glossary's term and are not a known wrong-sense word. Change the glossary, the bundle and the test together.

## Terms

| id | en | de | sense (what it must mean, what it must not) |
|---|---|---|---|
| `tournament` | Tournament | Turnier | a chess competition |
| `event` | Event | Veranstaltung | umbrella of several tournaments (festival); not 'incident' |
| `round` | Round | Runde | one round of a tournament; NEVER the shape 'round/circular' |
| `board` | Board | Brett | board number / table of a game; not 'committee board' or 'plank' |
| `game` | Game | Partie | one chess game; not 'play/toy/video game' |
| `match` | Match | Begegnung / Wettkampf | team match or KO mini-match between two sides; not 'fit/matchstick' |
| `team_match` | Team match | Mannschaftskampf | a match between two teams |
| `pairing` | Pairing | Paarung | who plays whom; NEVER 'mating/coupling of animals' |
| `pairings` | Pairings | Paarungen | list of pairings of a round |
| `bye` | Bye | Spielfrei / Freilos | round without opponent (point awarded); NEVER 'goodbye' |
| `draw_result` | Draw | Remis | game result ½–½; NEVER 'drawing a picture' or 'lottery' |
| `draw_lots` | Draw lots / random draw | Auslosung | random assignment by lot; NOT the ½–½ result |
| `win` | Win | Sieg | won game |
| `loss` | Loss | Niederlage | lost game |
| `forfeit` | Forfeit | kampflos | game won/lost without play; not 'confiscation/penalty fee' |
| `white` | White | Weiß | the white pieces |
| `black` | Black | Schwarz | the black pieces |
| `colour` | Colour | Farbe | piece colour (White/Black) assigned to a player |
| `result` | Result | Ergebnis | game/match result |
| `points` | Points | Punkte | score points |
| `match_points` | Match points | Mannschaftspunkte | team-match points (2/1/0) |
| `board_points` | Board points | Brettpunkte | sum of game points in team events |
| `standings` | Standings | Rangliste / Tabelle | ranking table of a tournament |
| `rank` | Rank | Rang / Platz | place in the standings |
| `tiebreak` | Tiebreak(s) | Feinwertung | secondary score separating equal points; not tennis 'tie-break' |
| `tiebreak_playoff` | Tiebreak playoff | Stechkampf | extra games to decide a tied KO match |
| `armageddon` | Armageddon | Armageddon | sudden-death game |
| `crosstable` | Crosstable | Kreuztabelle | all-vs-all result grid; not 'cross-shaped table' |
| `starting_rank` | Starting rank | Startrangnummer / Startnummer | initial ranking number |
| `seed` | Seed / seeding | Setzliste / gesetzt | pre-tournament ranking; NEVER 'plant seed/sowing' |
| `player` | Player | Spieler | chess player |
| `participant` | Participant | Teilnehmer |  |
| `arbiter` | Arbiter | Schiedsrichter | chess arbiter; not 'referee of football' if the language distinguishes, not 'judge in court' |
| `chief_arbiter` | Chief arbiter | Hauptschiedsrichter |  |
| `organizer` | Organizer | Veranstalter |  |
| `withdraw` | Withdraw (a player) | zurückziehen / abmelden | player leaves the tournament; not 'withdraw money' |
| `withdrawn` | Withdrawn | Zurückgezogen | status of a player who left |
| `swiss` | Swiss system | Schweizer System | pairing system; not 'Swiss (nationality)' alone |
| `round_robin` | Round robin | Rundenturnier | all-play-all tournament; NEVER 'circular robin/bird' |
| `knockout` | Knockout | K.-o.-System | elimination tournament; not 'boxing KO' |
| `bracket` | Bracket | Turnierbaum / KO-Baum | knockout tree; NEVER 'parenthesis' or 'mounting bracket' |
| `double_elim` | Double elimination | Doppel-K.-o. | losers' bracket format |
| `grand_final` | Grand final | Großes Finale |  |
| `third_place` | 3rd place match | Spiel um Platz 3 |  |
| `rating` | Rating | Wertung / Wertungszahl | Elo/DWZ number; NEVER 'review/score of a product' or 'assessment' |
| `rating_list` | Rating list | Wertungsliste | federation list of ratings |
| `performance` | Performance rating | Leistungszahl / Turnierleistung | rating performance (Rp) |
| `title` | Title (GM, IM, …) | Titel | chess title |
| `federation` | Federation | Verband / Föderation | national chess federation |
| `club` | Club | Verein | chess club; not 'nightclub' or 'golf club' |
| `team` | Team | Mannschaft |  |
| `captain` | Team captain | Mannschaftsführer |  |
| `lineup` | Lineup / board order | Aufstellung / Brettreihenfolge |  |
| `grade` | Grade level | Klassenstufe | school year (class 1–13); NEVER 'mark/score' or 'degree' |
| `category` | Category | Kategorie | age/rating group of players |
| `age_group` | Age group | Altersgruppe / Altersklasse |  |
| `group` | Group | Gruppe |  |
| `subgroup` | Subgroup | Untergruppe |  |
| `stage` | Stage | Stufe / Phase | phase of a multi-stage tournament; not 'theatre stage' |
| `time_control` | Time control | Bedenkzeit | thinking time; not 'time tracking' |
| `rapid` | Rapid | Schnellschach |  |
| `blitz` | Blitz | Blitz |  |
| `float` | Float (up/down) | Floater (Gleiter in de.json — see notes) | Swiss pairing up/down-float |
| `acceleration` | Acceleration | Beschleunigung | accelerated pairings (Baku) |
| `registration` | Registration | Anmeldung |  |
| `late_entry` | Late entry | Nachmeldung | player entering after the start |
| `check_in` | Check-in | Check-in | player confirms presence before a round |
| `kiosk` | Kiosk | Kiosk | full-screen display in the playing hall; not 'newsstand/shop' |
| `absent` | Absent | abwesend |  |
| `submission` | Result submission | Ergebnis-Eingabe / -Meldung | result reported by a player |
| `dispute` | Dispute (a result) | anfechten | challenge a reported result |
| `prize` | Prize | Preis | award; not 'price/cost' |
| `save` | Save | Speichern | store data; NEVER 'rescue' or 'download' |
| `select_all` | Select all | Alle auswählen | NEVER 'sell all' |
| `convert` | Convert (tournament type) | Umwandeln | change type; NEVER 'recalculate/currency conversion' |
| `delete` | Delete | Löschen | not 'exclude' |
| `cancel` | Cancel | Abbrechen |  |
| `actions` | Actions | Aktionen | UI actions; NEVER 'measures/shares (stock)' |
| `copy` | Copy / Duplicate | Kopieren / Duplizieren | verb on buttons |
| `preview` | Preview | Vorschau |  |
| `reopen` | Reopen | Wieder öffnen |  |
| `in_progress` | In progress | Laufend | round/tournament status |
| `completed` | Completed / Finished | Abgeschlossen / Beendet | round/tournament status |
| `draft` | Draft | Entwurf | status; NEVER 'draught/draft beer' or 'conscription' |

## Slavic (Cyrillic): ru, uk, bg, mk, sr

| id | en | ru | uk | bg | mk | sr |
|---|---|---|---|---|---|---|
| `tournament` | Tournament | Турнир | Турнір | Турнир | Турнир | Турнир |
| `event` | Event | Мероприятие | Захід | Събитие | Настан | Догађај |
| `round` | Round | Тур | Тур | Кръг | Коло | Коло |
| `board` | Board | Доска | Дошка | Дъска | Табла | Табла |
| `game` | Game | Партия | Партія | Партия | Партија | Партија |
| `match` | Match | Матч | Матч | Среща / мач | Меч | Меч |
| `team_match` | Team match | Командный матч | Командний матч | Отборна среща | Екипен меч | Екипни меч |
| `pairing` | Pairing | Пара | Пара | Сдвояване | Спарување | Пар |
| `pairings` | Pairings | Жеребьёвка | Жеребкування | Двойки | Парови | Парови |
| `bye` | Bye | Пропуск тура | Пропуск туру | Почивка | Слободен | Слободан |
| `draw_result` | Draw | Ничья | Нічия | Реми | Реми | Реми |
| `draw_lots` | Draw lots / random draw | Жеребьёвка | Жеребкування | Жребий | Ждрепка | Жреб |
| `win` | Win | Победа | Перемога | Победа | Победа | Победа |
| `loss` | Loss | Поражение | Поразка | Загуба | Пораз | Пораз |
| `forfeit` | Forfeit | Поражение без игры | Технічна поразка | Служебно (без игра) | Без борба | Без борбе |
| `white` | White | Белые | Білі | Бели | Бели | Бели |
| `black` | Black | Чёрные | Чорні | Черни | Црни | Црни |
| `colour` | Colour | Цвет | Колір | Цвят | Боја | Боја |
| `result` | Result | Результат | Результат | Резултат | Резултат | Резултат |
| `points` | Points | Очки | Очки | Точки | Поени | Поени |
| `match_points` | Match points | Командные очки | Командні очки | Отборни точки | Поени од мечеви | Меч-поени |
| `board_points` | Board points | ⚠ Очки на досках | ⚠ Очки на дошках | Точки от партии | Поени од партии | Поени из партија |
| `standings` | Standings | Турнирная таблица | Турнірна таблиця | Класиране | Пласман | Табела |
| `rank` | Rank | Место | Місце | Място | Ранг | Место |
| `tiebreak` | Tiebreak(s) | Дополнительные показатели | Додаткові показники | ⚠ Допълнителни показатели | ⚠ Дополнителни критериуми | Додатни критеријуми |
| `tiebreak_playoff` | Tiebreak playoff | Тай-брейк | Тай-брейк | Тайбрек | Тајбрек | Доигравање |
| `armageddon` | Armageddon | Армагеддон | Армагедон | Армагедон | Армагедон | Армагедон |
| `crosstable` | Crosstable | ⚠ Кросс-таблица | ⚠ Крос-таблиця | Кръстосана таблица | Вкрстена табела | Укрштена табела |
| `starting_rank` | Starting rank | Стартовый номер | Стартовий номер | Стартов номер | Почетен број | Почетни ранг |
| `seed` | Seed / seeding | Посев | Посів | ⚠ Поставяне | ⚠ Носител | Носилац |
| `player` | Player | Игрок | Гравець | Играч | Играч | Играч |
| `participant` | Participant | Участник | Учасник | Участник | Учесник | Учесник |
| `arbiter` | Arbiter | Арбитр | Арбітр | Арбитър | Арбитер | Судија |
| `chief_arbiter` | Chief arbiter | Главный арбитр | Головний арбітр | Главен арбитър | Главен арбитер | Главни судија |
| `organizer` | Organizer | Организатор | Організатор | Организатор | Организатор | Организатор |
| `withdraw` | Withdraw (a player) | Снять с турнира | Зняти з турніру | Оттегляне | Повлекување | Повуци се |
| `withdrawn` | Withdrawn | Снят | Знято | Оттеглен | Повлечен | Повучен |
| `swiss` | Swiss system | Швейцарская система | Швейцарська система | Швейцарска система | Швајцарски систем | Швајцарски систем |
| `round_robin` | Round robin | Круговая система | Колова система | Кръгова система | ⚠ Кружен систем | Кружни систем |
| `knockout` | Knockout | ⚠ Нокаут | ⚠ Нокаут | Нокаут | Нокаут | Нокаут |
| `bracket` | Bracket | Сетка | Сітка | Схема | Шема | Турнирско стабло |
| `double_elim` | Double elimination | Двойное выбывание | Подвійне вибування | Двойно елиминиране | Двојна елиминација | Двострука елиминација |
| `grand_final` | Grand final | ⚠ Большой финал | ⚠ Гранд-фінал | Голям финал | Големо финале | Велико финале |
| `third_place` | 3rd place match | Матч за 3-е место | Матч за 3-тє місце | Мач за трето място | Меч за трето место | Меч за 3. место |
| `rating` | Rating | Рейтинг | Рейтинг | Рейтинг | Рејтинг | ⚠ Рејтинг |
| `rating_list` | Rating list | Рейтинг-лист | Рейтинг-лист | Рейтингов списък | Рејтинг-листа | Рејтинг листа |
| `performance` | Performance rating | ⚠ Турнирный перформанс | ⚠ Турнірний перфоманс | ⚠ Рейтингово представяне | Рејтинг-перформанс | Рејтинг перформанса |
| `title` | Title (GM, IM, …) | Звание | Звання | ⚠ Звание | Титула | Титула |
| `federation` | Federation | Федерация | Федерація | Федерация | Федерација | ⚠ Федерација |
| `club` | Club | Клуб | Клуб | Клуб | Клуб | Клуб |
| `team` | Team | Команда | Команда | Отбор | ⚠ Екипа | ⚠ Тим |
| `captain` | Team captain | Капитан команды | Капітан | Капитан | Капитен | Капитен екипе |
| `lineup` | Lineup / board order | Состав | Склад | Състав | Состав | ⚠ Распоред табли |
| `grade` | Grade level | Класс | Клас | Клас | ⚠ Одделение | Разред |
| `category` | Category | Категория | Категорія | Категория | Категорија | Категорија |
| `age_group` | Age group | Возрастная группа | Вікова група | Възрастова група | Возрасна група | Старосна група |
| `group` | Group | Группа | Група | Група | Група | Група |
| `subgroup` | Subgroup | Подгруппа | Підгрупа | Подгрупа | Подгрупа | Подгрупа |
| `stage` | Stage | Этап | Етап | Етап | Фаза | Фаза |
| `time_control` | Time control | Контроль времени | Контроль часу | Контрола на времето | Контрола на времето | Темпо игре |
| `rapid` | Rapid | Рапид | Рапід | ⚠ Ускорен шах | ⚠ Рапид | Убрзани |
| `blitz` | Blitz | Блиц | Бліц | Блиц | Блиц | Блиц |
| `float` | Float (up/down) | ⚠ Флоат | ⚠ Флоат | ⚠ Флоут | ⚠ Флоут | ⚠ Флоат |
| `acceleration` | Acceleration | Ускорение | Прискорення | Ускорение | Забрзување | Убрзање |
| `registration` | Registration | Регистрация | Реєстрація | Регистрация | Пријавување | Регистрација |
| `late_entry` | Late entry | ⚠ Поздняя заявка | ⚠ Пізня заявка | ⚠ Късно включване | ⚠ Доцно пријавување | Накнадна пријава |
| `check_in` | Check-in | Отметка о прибытии | Відмітка про прибуття | ⚠ Чек-ин | ⚠ Пријавување на лице место | Потврда доласка |
| `kiosk` | Kiosk | Киоск | Кіоск | Киоск | Киоск | Киоск |
| `absent` | Absent | Отсутствует | Відсутній | Отсъстващ | Отсутен | Одсутан |
| `submission` | Result submission | ⚠ Присланный результат | ⚠ Поданий результат | Подаден резултат | Поднесен резултат | Пријава резултата |
| `dispute` | Dispute (a result) | Оспаривание | Оскарження | Оспорване | Оспорување | Спор |
| `prize` | Prize | Приз | Приз | Награда | Награда | Награда |
| `save` | Save | Сохранить | Зберегти | Запис | Зачувај | Сачувај |
| `select_all` | Select all | Выбрать все | Вибрати все | Избери всички | Избери ги сите | Изабери све |
| `convert` | Convert (tournament type) | Преобразовать | Змінити тип | Конвертиране | Конвертирај | Претвори |
| `delete` | Delete | Удалить | Видалити | Изтриване | Избриши | Избриши |
| `cancel` | Cancel | Отмена | Скасувати | Отмяна | Откажи | Откажи |
| `actions` | Actions | Действия | Дії | Действия | Дејства | Акције |
| `copy` | Copy / Duplicate | Копировать | Копіювати | Копиране | Копирај | Дуплирај |
| `preview` | Preview | Предпросмотр | Попередній перегляд | Преглед | Преглед | Преглед |
| `reopen` | Reopen | Открыть снова | Відкрити знову | Повторно отваряне | Повторно отвори | Поново отвори |
| `in_progress` | In progress | Идёт | Триває | В ход | Во тек | У току |
| `completed` | Completed / Finished | Завершён | Завершено | Завършен | Завршено | Завршено |
| `draft` | Draft | Черновик | Чернетка | Чернова | Нацрт | Нацрт |

## Slavic (Latin): hr, bs, cs, sk, pl

| id | en | hr | bs | cs | sk | pl |
|---|---|---|---|---|---|---|
| `tournament` | Tournament | Turnir | Turnir | Turnaj | Turnaj | Turniej |
| `event` | Event | Događaj | Događaj | ⚠ Událost | Podujatie | Wydarzenie |
| `round` | Round | Kolo | Kolo | Kolo | Kolo | Runda |
| `board` | Board | Ploča | Tabla | Šachovnice | Šachovnica | Szachownica |
| `game` | Game | Partija | Partija | Partie | Partia | Partia |
| `match` | Match | Meč | Meč | Zápas | Zápas | Mecz |
| `team_match` | Team match | Ekipni meč | Ekipni meč | Utkání družstev | Zápas družstiev | Mecz drużynowy |
| `pairing` | Pairing | Par | Par | Párování | Párovanie | Kojarzenie |
| `pairings` | Pairings | Parovi | Parovi | Párování | Párovanie | Kojarzenia |
| `bye` | Bye | Slobodan | Slobodan | Volno | Voľno | Pauza |
| `draw_result` | Draw | Remi | Remi | Remíza | Remíza | Remis |
| `draw_lots` | Draw lots / random draw | Ždrijeb | Žrijeb | Losování | Žrebovanie | Losowanie |
| `win` | Win | Pobjeda | Pobjeda | Výhra | Výhra | Wygrana |
| `loss` | Loss | Poraz | Poraz | Prohra | Prehra | Przegrana |
| `forfeit` | Forfeit | Bez borbe | Bez borbe | Kontumace | Kontumácia | Walkower |
| `white` | White | Bijeli | Bijeli | Bílý | Biely | Białe |
| `black` | Black | Crni | Crni | Černý | Čierny | Czarne |
| `colour` | Colour | Boja | Boja | Barva | Farba | Kolor |
| `result` | Result | Rezultat | Rezultat | Výsledek | Výsledok | Wynik |
| `points` | Points | Bodovi | Poeni | Body | Body | Punkty |
| `match_points` | Match points | Meč-bodovi | Meč-bodovi | Zápasové body | Zápasové body | Punkty meczowe |
| `board_points` | Board points | Bodovi iz partija | Poeni iz partija | Partiové body | Partiové body | Małe punkty |
| `standings` | Standings | Poredak | Tabela | Pořadí | Poradie | Klasyfikacja |
| `rank` | Rank | Mjesto | Mjesto | Pořadí | Poradie | Miejsce |
| `tiebreak` | Tiebreak(s) | Dodatni kriteriji | Dodatni kriteriji | Pomocné hodnocení | Pomocné hodnotenie | Punktacja pomocnicza |
| `tiebreak_playoff` | Tiebreak playoff | ⚠ Doigravanje | Doigravanje | Rozstřel | Rozstrel | Dogrywka |
| `armageddon` | Armageddon | Armagedon | Armagedon | Armageddon | Armageddon | Armagedon |
| `crosstable` | Crosstable | Križna tablica | Ukrštena tabela | Křížová tabulka | Krížová tabuľka | Tabela krzyżowa |
| `starting_rank` | Starting rank | Početni rang | Početni rang | Startovní pořadí | Štartové poradie | Numer startowy |
| `seed` | Seed / seeding | Nositelj | Nosilac | Nasazení | Nasadenie | Rozstawienie |
| `player` | Player | Igrač | Igrač | Hráč | Hráč | Zawodnik |
| `participant` | Participant | Sudionik | Učesnik | Účastník | Účastník | Uczestnik |
| `arbiter` | Arbiter | Sudac | Sudija | Rozhodčí | Rozhodca | Sędzia |
| `chief_arbiter` | Chief arbiter | Glavni sudac | Glavni sudija | Hlavní rozhodčí | Hlavný rozhodca | Sędzia główny |
| `organizer` | Organizer | Organizator | Organizator | Pořadatel | Organizátor | Organizator |
| `withdraw` | Withdraw (a player) | Povući se | Povuci se | Odhlásit | Odhlásiť | Wycofaj |
| `withdrawn` | Withdrawn | Povučen | Povučen | Odhlášen | Odhlásený | Wycofany |
| `swiss` | Swiss system | Švicarski sustav | Švicarski sistem | Švýcarský systém | Švajčiarsky systém | System szwajcarski |
| `round_robin` | Round robin | Kružni sustav | Kružni sistem | Každý s každým | Každý s každým | Turniej kołowy |
| `knockout` | Knockout | Nokaut | Nokaut | Vyřazovací systém | Vyraďovací systém | System pucharowy |
| `bracket` | Bracket | Turnirsko stablo | Turnirsko stablo | Pavouk | Pavúk | Drabinka |
| `double_elim` | Double elimination | Dvostruka eliminacija | ⚠ Dupla eliminacija | Dvojitá eliminace | Dvojitá eliminácia | Podwójna eliminacja |
| `grand_final` | Grand final | Veliko finale | Veliko finale | Velké finále | Veľké finále | Wielki finał |
| `third_place` | 3rd place match | Meč za 3. mjesto | Meč za 3. mjesto | Zápas o 3. místo | Zápas o 3. miesto | Mecz o 3. miejsce |
| `rating` | Rating | Rejting | Rejting | Rating | Rating | Ranking |
| `rating_list` | Rating list | Rejting-lista | Rejting lista | Ratingová listina | Ratingová listina | Lista rankingowa |
| `performance` | Performance rating | Rejting performansa | ⚠ Rejting performansi | Turnajový výkon | Turnajový výkon | ⚠ Ranking turniejowy |
| `title` | Title (GM, IM, …) | Titula | Titula | Titul | Titul | Tytuł |
| `federation` | Federation | ⚠ Federacija | Federacija | Federace | Federácia | Federacja |
| `club` | Club | Klub | Klub | Klub | Klub | Klub |
| `team` | Team | ⚠ Tim | ⚠ Tim | ⚠ Družstvo | ⚠ Družstvo | Drużyna |
| `captain` | Team captain | Kapetan momčadi | Kapiten ekipe | Kapitán družstva | Kapitán družstva | Kapitan |
| `lineup` | Lineup / board order | ⚠ Poredak ploča | ⚠ Raspored tabli | Sestava | ⚠ Súpiska | Skład |
| `grade` | Grade level | Razred | Razred | Ročník | Ročník | Klasa |
| `category` | Category | Kategorija | Kategorija | Kategorie | Kategória | Kategoria |
| `age_group` | Age group | Dobna skupina | Starosna grupa | Věková kategorie | Veková skupina | Grupa wiekowa |
| `group` | Group | Grupa | Grupa | Skupina | Skupina | Grupa |
| `subgroup` | Subgroup | Podskupina | Podgrupa | Podskupina | Podskupina | Podgrupa |
| `stage` | Stage | Faza | Faza | Fáze | Fáza | Etap |
| `time_control` | Time control | Tempo igre | Tempo igre | Tempo hry | Tempo hry | Tempo gry |
| `rapid` | Rapid | Ubrzani | Ubrzani | Rapid | Rapid | Szachy szybkie |
| `blitz` | Blitz | Blic | Blic | Blitz | Blitz | Blitz |
| `float` | Float (up/down) | ⚠ Float | ⚠ Float | ⚠ Float | ⚠ Float | ⚠ Przesunięcie |
| `acceleration` | Acceleration | Ubrzanje | Ubrzanje | Zrychlení | Zrýchlenie | Przyspieszenie |
| `registration` | Registration | Registracija | Registracija | Registrace | Registrácia | Rejestracja |
| `late_entry` | Late entry | Naknadna prijava | Naknadna prijava | ⚠ Pozdní přihláška | ⚠ Dodatočná prihláška | Późne zgłoszenie |
| `check_in` | Check-in | Potvrda dolaska | Potvrda dolaska | Prezence | Prezentácia | Potwierdzenie obecności |
| `kiosk` | Kiosk | Kiosk | Kiosk | Kiosk | Kiosk | Kiosk |
| `absent` | Absent | Odsutan | Odsutan | Nepřítomný | Neprítomný | Nieobecny |
| `submission` | Result submission | Prijava rezultata | Prijava rezultata | Nahlášený výsledek | Nahlásený výsledok | ⚠ Zgłoszenie wyniku |
| `dispute` | Dispute (a result) | Spor | Spor | Rozporovat | Rozporovať | ⚠ Sprzeciw |
| `prize` | Prize | Nagrada | Nagrada | Cena | Cena | Nagroda |
| `save` | Save | Spremi | Sačuvaj | Uložit | Uložiť | Zapisz |
| `select_all` | Select all | Odaberi sve | Odaberi sve | Vybrat vše | Vybrať všetko | Zaznacz wszystko |
| `convert` | Convert (tournament type) | Pretvori | Pretvori | Převést | Previesť | Przekształć |
| `delete` | Delete | Izbriši | Izbriši | Smazat | Odstrániť | Usuń |
| `cancel` | Cancel | Odustani | Otkaži | Zrušit | Zrušiť | Anuluj |
| `actions` | Actions | Radnje | Akcije | Akce | Akcie | ⚠ Działania |
| `copy` | Copy / Duplicate | Dupliciraj | Dupliciraj | Kopírovat | Kopírovať | Kopiuj |
| `preview` | Preview | Pregled | Pregled | Náhled | Náhľad | Podgląd |
| `reopen` | Reopen | Ponovno otvori | Ponovo otvori | Znovu otevřít | Znovu otvoriť | Otwórz ponownie |
| `in_progress` | In progress | U tijeku | U toku | Probíhá | Prebieha | W toku |
| `completed` | Completed / Finished | Završeno | Završeno | Dokončeno | Dokončené | Zakończony |
| `draft` | Draft | Nacrt | Nacrt | Koncept | Koncept | Szkic |

## Romance and Greek: fr, it, pt, ca, ro, el

| id | en | fr | it | pt | ca | ro | el |
|---|---|---|---|---|---|---|---|
| `tournament` | Tournament | Tournoi | Torneo | Torneio | Torneig | Turneu | Τουρνουά |
| `event` | Event | Événement | Evento | Evento | Esdeveniment | Eveniment | Διοργάνωση |
| `round` | Round | Ronde | Turno | Rodada | Ronda | Rundă | Γύρος |
| `board` | Board | Échiquier | Scacchiera | Tabuleiro | Tauler | ⚠ Masă | Σκακιέρα |
| `game` | Game | Partie | Partita | Partida | Partida | Partidă | Παρτίδα |
| `match` | Match | Match | Incontro | ⚠ Confronto | Matx | Meci | Αγώνας / Συνάντηση |
| `team_match` | Team match | Rencontre (par équipes) | Incontro a squadre | Confronto por equipes | Matx per equips | Meci pe echipe | Ομαδική συνάντηση |
| `pairing` | Pairing | Appariement | Abbinamento | Emparelhamento | Aparellament | Împerechere | Ζευγάρωμα |
| `pairings` | Pairings | Appariements | Abbinamenti | Emparelhamentos | Aparellaments | Împerecheri | Ζευγαρώματα |
| `bye` | Bye | ⚠ Exempt | Turno di riposo | ⚠ Folga | ⚠ Descans | Liber | ⚠ Ρεπό |
| `draw_result` | Draw | Nulle | Patta | Empate | Taules | Remiză | Ισοπαλία |
| `draw_lots` | Draw lots / random draw | Tirage au sort | Sorteggio | Sorteio | Sorteig | Tragere la sorți | Κλήρωση |
| `win` | Win | Victoire | Vittoria | Vitória | Victòria | Victorie | Νίκη |
| `loss` | Loss | Défaite | Sconfitta | Derrota | Derrota | Înfrângere | Ήττα |
| `forfeit` | Forfeit | Forfait | forfait | ⚠ W.O. (sem jogo) | Incompareixença | Neprezentare | Άνευ αγώνα |
| `white` | White | Blancs | Bianco | Brancas | Blanques | Alb | Λευκά |
| `black` | Black | Noirs | Nero | Pretas | Negres | Negru | Μαύρα |
| `colour` | Colour | Couleur | Colore | Cor | Color | Culoare | Χρώμα |
| `result` | Result | Résultat | Risultato | Resultado | Resultat | Rezultat | Αποτέλεσμα |
| `points` | Points | Points | Punti | Pontos | Punts | Puncte | Πόντοι |
| `match_points` | Match points | Points de match | Punti squadra | Pontos de match | Punts de matx | Puncte de meci | Πόντοι συνάντησης |
| `board_points` | Board points | Points de partie | Punti individuali | Pontos de tabuleiro | Punts de tauler | Puncte individuale | Πόντοι σκακιέρας |
| `standings` | Standings | Classement | Classifica | Classificação | Classificació | Clasament | Κατάταξη |
| `rank` | Rank | Rang | Posizione | Posição | Posició | Loc | Θέση |
| `tiebreak` | Tiebreak(s) | Départages | Spareggi | Desempates | Desempats | Departajări | Κριτήρια ισοβαθμίας |
| `tiebreak_playoff` | Tiebreak playoff | ⚠ Match de départage | Spareggio | ⚠ Partidas de desempate | ⚠ Desempat del matx | Baraj | ⚠ Τάι-μπρέικ (μπαράζ) |
| `armageddon` | Armageddon | Armageddon | Armageddon | Armagedom | Armageddon | Armageddon | Armageddon |
| `crosstable` | Crosstable | Tableau croisé | Tabella incrociata | Tabela cruzada | Taula creuada | Tabel încrucișat | Σταυρωτός πίνακας |
| `starting_rank` | Starting rank | Numéro de départ | ⚠ Numero di partenza | Número inicial | Número inicial | Număr de start | Αριθμός εκκίνησης |
| `seed` | Seed / seeding | Tête de série | Testa di serie | Cabeça de chave / ordenação inicial | Cap de sèrie | Cap de serie | ⚠ Σπορά |
| `player` | Player | Joueur | Giocatore | Jogador | Jugador | Jucător | Παίκτης |
| `participant` | Participant | Participant | Partecipante | Participante | Participant | Participant | Συμμετέχων |
| `arbiter` | Arbiter | Arbitre | Arbitro | Árbitro | Àrbitre | Arbitru | Διαιτητής |
| `chief_arbiter` | Chief arbiter | Arbitre principal | Arbitro principale | Árbitro principal | Àrbitre principal | Arbitru principal | Επικεφαλής διαιτητής |
| `organizer` | Organizer | Organisateur | Organizzatore | Organizador | Organitzador | Organizator | Οργανωτής |
| `withdraw` | Withdraw (a player) | Retirer | Ritirare | Retirar | Retirar | Retragere | Απόσυρση |
| `withdrawn` | Withdrawn | Retiré | Ritirato | Retirado | Retirat | Retras | Αποσύρθηκε |
| `swiss` | Swiss system | Système suisse | Sistema svizzero | Sistema suíço | Sistema suís | Sistem elvețian | Ελβετικό σύστημα |
| `round_robin` | Round robin | Toutes rondes | Girone all'italiana | Todos contra todos | ⚠ Lliga | Turneu fiecare-cu-fiecare | ⚠ Κυκλικό σύστημα |
| `knockout` | Knockout | Élimination directe | Eliminazione diretta | Eliminatório | Eliminatòria | Eliminare directă | Νοκ-άουτ |
| `bracket` | Bracket | Tableau | Tabellone | Chave | Quadre | Tablou | Δέντρο νοκ-άουτ |
| `double_elim` | Double elimination | Double élimination | Doppia eliminazione | Dupla eliminação | Doble eliminació | Eliminare dublă | Διπλός αποκλεισμός |
| `grand_final` | Grand final | Grande finale | Gran finale | Grande final | Gran final | Marea finală | Μεγάλος τελικός |
| `third_place` | 3rd place match | Match pour la 3e place | Finale per il 3º posto | Disputa do 3º lugar | Matx pel tercer lloc | Meci pentru locul trei | Αγώνας για την 3η θέση |
| `rating` | Rating | ⚠ Classement | Rating | ⚠ Rating | ⚠ Puntuació | Rating | ⚠ Αξιολόγηση |
| `rating_list` | Rating list | Liste de classement | Lista rating | Lista de rating | Llista de puntuació | Listă de rating | Λίστα αξιολόγησης |
| `performance` | Performance rating | Performance | Performance | Performance | Performance | Performanță | Επίδοση |
| `title` | Title (GM, IM, …) | Titre | Titolo | Título | Títol | Titlu | Τίτλος |
| `federation` | Federation | Fédération | Federazione | Federação | Federació | Federație | Ομοσπονδία |
| `club` | Club | Club | ⚠ Club | Clube | Club | Club | Σύλλογος |
| `team` | Team | Équipe | Squadra | Equipe | Equip | Echipă | Ομάδα |
| `captain` | Team captain | Capitaine | Capitano | Capitão da equipe | Capità | Căpitan | Αρχηγός ομάδας |
| `lineup` | Lineup / board order | Ordre des échiquiers | Formazione | Ordem dos tabuleiros | Ordre de taulers | Formație | Σειρά σκακιερών |
| `grade` | Grade level | ⚠ Classe | Classe scolastica | ⚠ Série escolar | ⚠ Curs | Clasă (școlară) | Τάξη |
| `category` | Category | Catégorie | Categoria | Categoria | Categoria | Categorie | Κατηγορία |
| `age_group` | Age group | Tranche d'âge | Fascia d'età | Faixa etária | Franja d'edat | Grupă de vârstă | Ηλικιακή κατηγορία |
| `group` | Group | Groupe | Gruppo | Grupo | Grup | Grupă | Όμιλος |
| `subgroup` | Subgroup | Sous-groupe | Sottogruppo | Subgrupo | Subgrup | Subgrupă | Υποομάδα |
| `stage` | Stage | Étape | Fase | Fase | Etapa | Etapă | ⚠ Στάδιο / Φάση |
| `time_control` | Time control | Cadence | Cadenza | Ritmo de jogo | Ritme de joc | ⚠ Cadență de joc | Χρόνος σκέψης |
| `rapid` | Rapid | Rapide | Rapid | Rápido | Ràpid | Rapid | Rapid |
| `blitz` | Blitz | Blitz | Blitz | Blitz | Blitz | Blitz | Blitz |
| `float` | Float (up/down) | ⚠ Flottant | ⚠ Float | ⚠ Flutuação | Flotant | ⚠ Float | ⚠ Float |
| `acceleration` | Acceleration | Accélération | Accelerazione | Aceleração | Acceleració | Accelerare | Επιτάχυνση |
| `registration` | Registration | Inscription | Iscrizione | Inscrição | Inscripció | Înscriere | Εγγραφή |
| `late_entry` | Late entry | Inscription tardive | Iscrizione tardiva | Inscrição tardia | Inscripció tardana | Înscriere târzie | Εκπρόθεσμη συμμετοχή |
| `check_in` | Check-in | Pointage | Check-in | Check-in | ⚠ Registre d'arribada | Check-in | Check-in |
| `kiosk` | Kiosk | Kiosque | kiosk | Quiosque | Quiosc | Chioșc | ⚠ Κιόσκ |
| `absent` | Absent | Absent | Assente | Ausente | Absent | Absent | Απών |
| `submission` | Result submission | Saisie de résultat | Segnalazione del risultato | Envio de resultado | Enviament de resultat | Transmiterea rezultatului | Υποβολή αποτελέσματος |
| `dispute` | Dispute (a result) | Contestation | Contestazione | Contestação | Reclamació | Contestație | Αμφισβήτηση |
| `prize` | Prize | Prix | Premio | Prêmio | Premi | Premiu | Έπαθλο |
| `save` | Save | Enregistrer | Salva | Salvar | Desa | Salvează | Αποθήκευση |
| `select_all` | Select all | Tout sélectionner | Seleziona tutto | Selecionar tudo | Selecciona-ho tot | Selectează tot | Επιλογή όλων |
| `convert` | Convert (tournament type) | Convertir | Converti | Converter | Converteix | Convertește | Μετατροπή |
| `delete` | Delete | Supprimer | Elimina | Apagar | Elimina | Șterge | Διαγραφή |
| `cancel` | Cancel | Annuler | Annulla | Cancelar | Cancel·la | Anulează | Ακύρωση |
| `actions` | Actions | Actions | Azioni | Ações | Accions | Acțiuni | Ενέργειες |
| `copy` | Copy / Duplicate | Dupliquer | Duplica | Duplicar | Duplica | Duplică | Αντιγραφή |
| `preview` | Preview | Aperçu | Anteprima | Pré-visualização | Previsualització | Previzualizare | Προεπισκόπηση |
| `reopen` | Reopen | Rouvrir | Riapri | Reabrir | Reobre | Redeschide | Επανάνοιγμα |
| `in_progress` | In progress | En cours | In corso | Em andamento | En curs | În desfășurare | Σε εξέλιξη |
| `completed` | Completed / Finished | Terminé | Concluso | Concluído | Finalitzat | Încheiat | Ολοκληρώθηκε |
| `draft` | Draft | Brouillon | Bozza | Rascunho | Esborrany | Ciornă | Πρόχειρο |

## Germanic, Nordic, Baltic, Finnic: nl, da, sv, fi, lt

| id | en | nl | da | sv | fi | lt |
|---|---|---|---|---|---|---|
| `tournament` | Tournament | Toernooi | Turnering | Turnering | Turnaus | Turnyras |
| `event` | Event | Evenement | Arrangement | Evenemang | Tapahtuma | Renginys |
| `round` | Round | Ronde | Runde | Rond | Kierros | ⚠ Turas |
| `board` | Board | Bord | Bræt | Bord | Pöytä | Lenta |
| `game` | Game | Partij | Parti | Parti | Peli | Partija |
| `match` | Match | Match | Match | Match | Ottelu | Mačas |
| `team_match` | Team match | Teammatch | Holdmatch | Lagmatch | Joukkueottelu | Komandų mačas |
| `pairing` | Pairing | Paring | Parring | Lottning | ⚠ Pari / pariutus | Pora |
| `pairings` | Pairings | Paringen | Parringer | Lottning | Parit | Poros |
| `bye` | Bye | ⚠ Bye | Oversidder | Frirond | Vapaakierros | Laisvas turas |
| `draw_result` | Draw | Remise | Remis | Remi | Tasapeli | Lygiosios |
| `draw_lots` | Draw lots / random draw | Loting / loten | Lodtrækning / trække lod | Lottdragning | Arvonta | Burtai |
| `win` | Win | Winst | Gevinst / sejr | Vinst | Voitto | Pergalė |
| `loss` | Loss | Verlies | Tab / nederlag | Förlust | Tappio | Pralaimėjimas |
| `forfeit` | Forfeit | Reglementair (regl.) | Uden kamp | Walkover | ⚠ Luovutus | Pergalė be kovos |
| `white` | White | Wit | Hvid | Vit | Valkoinen | Baltieji |
| `black` | Black | Zwart | Sort | Svart | Musta | Juodieji |
| `colour` | Colour | Kleur | Farve | Färg | Väri | Spalva |
| `result` | Result | Uitslag / Resultaat | Resultat | Resultat | Tulos | Rezultatas |
| `points` | Points | Punten | Point | Poäng | Pisteet | Taškai |
| `match_points` | Match points | Matchpunten | Matchpoint | Matchpoäng | Ottelupisteet | Mačo taškai |
| `board_points` | Board points | Bordpunten | Brætpoint | Bordspoäng | Pöytäpisteet | Lentų taškai |
| `standings` | Standings | Stand | Stilling | Ställning | Sijoitukset | ⚠ Turnyrinė lentelė |
| `rank` | Rank | Rang / Plaats | Placering | Placering | Sija | Vieta |
| `tiebreak` | Tiebreak(s) | ⚠ Tiebreaks | ⚠ Tiebreak(s) | Särskiljning | ⚠ Tasapisteratkaisut | ⚠ Papildomi rodikliai |
| `tiebreak_playoff` | Tiebreak playoff | Barrage | ⚠ Omkamp | Särspel | Ratkaisupelit | ⚠ Pratęsimas |
| `armageddon` | Armageddon | Armageddon | Armageddon | Armageddon | Armageddon | Armagedonas |
| `crosstable` | Crosstable | Kruistabel | Krydstabel | Korstabell | Ristitaulukko | Kryžminė lentelė |
| `starting_rank` | Starting rank | Startnummer | Startnummer | Startnummer | Lähtönumero | Starto numeris |
| `seed` | Seed / seeding | Plaatsing / geplaatst | ⚠ Seedning / seedet | ⚠ Seedning | Sijoitus / sijoitettu | ⚠ Išdėstymas |
| `player` | Player | Speler | Spiller | Spelare | Pelaaja | Žaidėjas |
| `participant` | Participant | Deelnemer | Deltager | Deltagare | Osallistuja | Dalyvis |
| `arbiter` | Arbiter | Arbiter | Dommer | Domare | Tuomari | ⚠ Teisėjas |
| `chief_arbiter` | Chief arbiter | Hoofdarbiter | Overdommer | Huvuddomare | Päätuomari | Vyriausiasis teisėjas |
| `organizer` | Organizer | Organisator | Arrangør | Arrangör | Järjestäjä | Organizatorius |
| `withdraw` | Withdraw (a player) | Terugtrekken | Trække sig | Dra sig ur / dra tillbaka | Vetäytyä / vetää pois | Pasitraukti |
| `withdrawn` | Withdrawn | Teruggetrokken | Trukket sig | Utgått | Vetäytynyt | Pasitraukęs |
| `swiss` | Swiss system | Zwitsers systeem | Schweizersystem | Schweizersystem | Sveitsiläinen järjestelmä | Šveicarijos sistema |
| `round_robin` | Round robin | ⚠ Round-robin | Alle-mod-alle | Alla mot alla | Kaikki kaikkia vastaan | Ratų turnyras |
| `knockout` | Knockout | Knock-out | Knockout | Utslagsturnering | Pudotusturnaus | ⚠ Atkrintamosios varžybos |
| `bracket` | Bracket | ⚠ Schema (knock-outschema) | ⚠ Turneringstræ | Turneringsträd | Kaavio | Atkrintamųjų lentelė |
| `double_elim` | Double elimination | Dubbele eliminatie | Dobbelt eliminering | Dubbel utslagning | Kaksoispudotus | Dviguba eliminacija |
| `grand_final` | Grand final | Grote finale | ⚠ Storfinale | Stora finalen | Suurfinaali | Didysis finalas |
| `third_place` | 3rd place match | Match om de 3e plaats | Kamp om 3. pladsen | Bronsmatch | Pronssiottelu | Mačas dėl 3 vietos |
| `rating` | Rating | Rating | Rating | Rating | Vahvuusluku | Reitingas |
| `rating_list` | Rating list | Ratinglijst | Ratingliste | Ratinglista | Vahvuuslukulista | Reitingų sąrašas |
| `performance` | Performance rating | Toernooiprestatie (TPR) | Ratingpræstation (TPR) | Prestationsrating | Suoritusluku | ⚠ Turnyrinis reitingas |
| `title` | Title (GM, IM, …) | Titel | Titel | Titel | Titteli | Titulas |
| `federation` | Federation | Federatie / bond | Forbund | Förbund | Liitto | Federacija |
| `club` | Club | Club | Klub | Klubb | Seura | Klubas |
| `team` | Team | Team | Hold | Lag | Joukkue | Komanda |
| `captain` | Team captain | Teamcaptain | Holdkaptajn | Lagkapten | Joukkueenjohtaja | Kapitonas |
| `lineup` | Lineup / board order | Opstelling / bordvolgorde | Holdopstilling / brætrækkefølge | Laguppställning | Kokoonpano / pöytäjärjestys | Sudėtis |
| `grade` | Grade level | ⚠ Leerjaar | Klassetrin | Årskurs | Luokka-aste | Klasė |
| `category` | Category | Categorie | Kategori | Kategori | Luokka | Kategorija |
| `age_group` | Age group | Leeftijdsklasse | Aldersgruppe | Åldersgrupp | Ikäluokka | Amžiaus grupė |
| `group` | Group | Groep | Gruppe | Grupp | Ryhmä | Grupė |
| `subgroup` | Subgroup | Subgroep | Undergruppe | Undergrupp | Alaryhmä | Pogrupis |
| `stage` | Stage | Fase | Fase | ⚠ Fas | Vaihe | Etapas |
| `time_control` | Time control | Bedenktijd | Betænkningstid | Betänketid | Peliaika | Laiko kontrolė |
| `rapid` | Rapid | Rapid | ⚠ Rapid | Snabbschack | Pikashakki | Greitieji šachmatai |
| `blitz` | Blitz | Blitz | Lyn | ⚠ Blixt | Blitz | ⚠ Žaibo šachmatai |
| `float` | Float (up/down) | ⚠ Float | ⚠ Float | ⚠ Floater | ⚠ Floater | ⚠ Plūduriavimas |
| `acceleration` | Acceleration | Versnelling | Acceleration | Acceleration | ⚠ Nopeutus | Pagreitinimas |
| `registration` | Registration | Inschrijving | Tilmelding | Anmälan | Ilmoittautuminen | Registracija |
| `late_entry` | Late entry | Late deelnemer / late inschrijving | Efteranmeldelse / sen tilmelding | Efteranmälan | Jälki-ilmoittautuminen | ⚠ Pavėluota registracija |
| `check_in` | Check-in | Inchecken | Check-in / tjekke ind | Incheckning | Paikalle ilmoittautuminen | ⚠ Atvykimo patvirtinimas |
| `kiosk` | Kiosk | Kiosk | Kiosk | Kiosk | Kioski | Kioskas |
| `absent` | Absent | Afwezig | Fraværende | Frånvarande | Poissa | Neatvyko |
| `submission` | Result submission | Doorgegeven uitslag | Indsendelse | Resultatrapport | Tulosilmoitus | Pateikimas |
| `dispute` | Dispute (a result) | Bezwaar / betwisten | Indsigelse / gøre indsigelse | Bestrida | Kiistää | Ginčas |
| `prize` | Prize | Prijs | Præmie | Pris | Palkinto | Prizas |
| `save` | Save | Opslaan | Gem | Spara | Tallenna | Išsaugoti |
| `select_all` | Select all | Alles selecteren | Vælg alle | Välj alla | Valitse kaikki | Pažymėti viską |
| `convert` | Convert (tournament type) | Omzetten | Konverter | Konvertera | Muunna | Konvertuoti |
| `delete` | Delete | Verwijderen | Slet | Radera | Poista | Ištrinti |
| `cancel` | Cancel | Annuleren | Annullér | Avbryt | Peruuta | Atšaukti |
| `actions` | Actions | Acties | Handlinger | Åtgärder | Toiminnot | Veiksmai |
| `copy` | Copy / Duplicate | Kopiëren / Dupliceren | Kopiér / duplikér | Kopiera / Duplicera | Kopioi / Monista | Kopijuoti |
| `preview` | Preview | Voorbeeld | Forhåndsvisning | Förhandsvisning | Esikatselu | Peržiūra |
| `reopen` | Reopen | Heropenen | Genåbn | Öppna igen | Avaa uudelleen | Atidaryti iš naujo |
| `in_progress` | In progress | Bezig / In uitvoering | I gang | Pågår | Käynnissä | Vyksta |
| `completed` | Completed / Finished | Voltooid / Afgerond | Afsluttet | Avslutad | Päättynyt | Baigtas |
| `draft` | Draft | Concept | Kladde | Utkast | Luonnos | Juodraštis |

## Caucasus, Turkic, Arabic: hy, az, tr, ar

| id | en | hy | az | tr | ar |
|---|---|---|---|---|---|
| `tournament` | Tournament | Մրցաշար | Turnir | Turnuva | بطولة |
| `event` | Event | Միջոցառում | Tədbir | Etkinlik | فعالية |
| `round` | Round | Տուր | Tur | Tur | الجولة |
| `board` | Board | Տախտակ | Lövhə | Masa | الرقعة |
| `game` | Game | ⚠ Խաղ / պարտիա | Oyun / Partiya | Oyun | مباراة |
| `match` | Match | Հանդիպում / մրցախաղ | Görüş | Maç | مواجهة |
| `team_match` | Team match | Թիմային հանդիպում | Komanda görüşü | Takım maçı | مواجهة فرق |
| `pairing` | Pairing | ⚠ Զույգ / զույգավորում | Cütləşmə | Eşlendirme | ⚠ اقتران |
| `pairings` | Pairings | Զույգեր | Cütləşmələr | Eşlendirmeler | ⚠ الاقترانات |
| `bye` | Bye | Ազատ տուր | Oyunsuz tur | Bay | استراحة |
| `draw_result` | Draw | Ոչ ոքի | Heç-heçə | Beraberlik | تعادل |
| `draw_lots` | Draw lots / random draw | Վիճակահանություն | Püşkatma / püşk atmaq | Kura | قرعة |
| `win` | Win | Հաղթանակ | Qələbə | Galibiyet | فوز |
| `loss` | Loss | Պարտություն | Məğlubiyyət | Mağlubiyet | خسارة |
| `forfeit` | Forfeit | ⚠ Առանց խաղի (տեխնիկական պարտություն/հաղթանակ) | ⚠ Oyunsuz nəticə (texniki qələbə/məğlubiyyət) | Hükmen | خسارة إدارية |
| `white` | White | Սպիտակ | Ağ | Beyaz | أبيض |
| `black` | Black | Սեւ | Qara | Siyah | أسود |
| `colour` | Colour | Գույն | Rəng | Renk | اللون |
| `result` | Result | Արդյունք | Nəticə | Sonuç | النتيجة |
| `points` | Points | Միավորներ | Xal | Puan | النقاط |
| `match_points` | Match points | Թիմային միավորներ | Komanda xalları | Maç puanı | نقاط المواجهة |
| `board_points` | Board points | ⚠ Տախտակային միավորներ | Lövhə xalları | Masa puanı | نقاط الرقع |
| `standings` | Standings | Մրցաշարային աղյուսակ | Turnir cədvəli | Puan Tablosu | الترتيب |
| `rank` | Rank | Տեղ | Yer | Sıra | المركز |
| `tiebreak` | Tiebreak(s) | ⚠ Թայբրեյքեր | ⚠ Əlavə göstəricilər | Eşitlik Bozma | كسر التعادل |
| `tiebreak_playoff` | Tiebreak playoff | ⚠ Թայբրեյքի փլեյ-օֆֆ | ⚠ Tay-breyk | Baraj | مباراة فاصلة |
| `armageddon` | Armageddon | Արմագեդոն | Armageddon | Armageddon | أرماجدون |
| `crosstable` | Crosstable | Խաչաձև աղյուսակ | Çarpaz cədvəl | Çapraz Tablo | الجدول المتقاطع |
| `starting_rank` | Starting rank | Մեկնարկային համար | Başlanğıc nömrəsi | Başlangıç sırası | ترتيب البداية |
| `seed` | Seed / seeding | ⚠ Դասակարգում | ⚠ Yerləşdirmə | Seri başı | ⚠ المصنف |
| `player` | Player | Խաղացող | Oyunçu | Oyuncu | لاعب |
| `participant` | Participant | Մասնակից | İştirakçı | Katılımcı | مشارك |
| `arbiter` | Arbiter | Արբիտր | Hakim | Hakem | حكم |
| `chief_arbiter` | Chief arbiter | ⚠ Գլխավոր մրցավար | Baş hakim | Başhakem | الحكم الرئيسي |
| `organizer` | Organizer | Կազմակերպիչ | Təşkilatçı | Organizatör | المنظم |
| `withdraw` | Withdraw (a player) | Դուրս հանել | ⚠ Turnirdən çıxarmaq / geri çəkmək | Turnuvadan çekilmek | انسحاب |
| `withdrawn` | Withdrawn | Դուրս եկած | ⚠ Turnirdən çıxmış / geri çəkilmiş | Çekildi | منسحب |
| `swiss` | Swiss system | Շվեյցարական համակարգ | İsveçrə sistemi | İsviçre Sistemi | النظام السويسري |
| `round_robin` | Round robin | Շրջանաձև մրցաշար | Dairəvi sistem | Lig Usulü | نظام الدوري |
| `knockout` | Knockout | Նոկաուտ | ⚠ Uduzan çıxır | Eleme Sistemi | خروج المغلوب |
| `bracket` | Bracket | ⚠ Մրցաշարային ցանց | ⚠ Turnir şəbəkəsi | Eleme tablosu | جدول خروج المغلوب |
| `double_elim` | Double elimination | Կրկնակի նոկաուտ | ⚠ İki məğlubiyyətə qədər uduzan çıxır | Çift eleme | إقصاء مزدوج |
| `grand_final` | Grand final | Մեծ եզրափակիչ | Böyük final | Büyük final | النهائي الكبير |
| `third_place` | 3rd place match | Երրորդ տեղի հանդիպում | Üçüncü yer uğrunda görüş | Üçüncülük maçı | مباراة المركز الثالث |
| `rating` | Rating | Վարկանիշ | Reytinq | ⚠ Kuvvet Puanı | التصنيف |
| `rating_list` | Rating list | Վարկանիշային ցուցակ | Reytinq siyahısı | ⚠ Kuvvet puanı listesi | قائمة التصنيف |
| `performance` | Performance rating | ⚠ Կատարման վարկանիշ | Performans reytinqi | Performans | الأداء |
| `title` | Title (GM, IM, …) | Կոչում | Titul | Unvan | اللقب |
| `federation` | Federation | Ֆեդերացիա | Federasiya | Federasyon | الاتحاد |
| `club` | Club | Ակումբ | Klub | Kulüp | النادي |
| `team` | Team | Թիմ | Komanda | Takım | فريق |
| `captain` | Team captain | Ավագ | Kapitan | Takım kaptanı | قائد الفريق |
| `lineup` | Lineup / board order | Կազմ | Heyət / lövhə sırası | Kadro / masa sırası | التشكيلة |
| `grade` | Grade level | Դասարան | Sinif | Sınıf düzeyi | الصف الدراسي |
| `category` | Category | Կատեգորիա | Kateqoriya | Kategori | الفئة |
| `age_group` | Age group | Տարիքային խումբ | Yaş qrupu | Yaş grubu | الفئة العمرية |
| `group` | Group | Խումբ | Qrup | Grup | مجموعة |
| `subgroup` | Subgroup | Ենթախումբ | Alt qrup | Alt grup | مجموعة فرعية |
| `stage` | Stage | Փուլ | Mərhələ | Aşama | مرحلة |
| `time_control` | Time control | ⚠ Ժամանակի վերահսկում | Vaxt nəzarəti | Düşünme süresi | نظام الوقت |
| `rapid` | Rapid | Արագ | Rapid | Hızlı | سريع |
| `blitz` | Blitz | Բլից | Blits | Blitz | خاطف |
| `float` | Float (up/down) | ⚠ Ֆլոատ | ⚠ Sürüşmə | ⚠ Float | ⚠ تعويم |
| `acceleration` | Acceleration | Արագացում | ⚠ Sürətləndirmə | Hızlandırma | التسريع |
| `registration` | Registration | Գրանցում | Qeydiyyat | Kayıt | التسجيل |
| `late_entry` | Late entry | ⚠ Ուշ գրանցում | Gec qeydiyyat | Geç kayıt | مشارك متأخر |
| `check_in` | Check-in | ⚠ Չեք-ին | ⚠ Gəliş qeydi | Check-in | تسجيل الحضور |
| `kiosk` | Kiosk | Կիոսկ | Kiosk | Kiosk | ⚠ شاشة العرض |
| `absent` | Absent | Բացակա | Gəlməyib | Gelmedi | غائب |
| `submission` | Result submission | Արդյունքի ներկայացում | Nəticə göndərişi | Sonuç bildirimi | إرسال |
| `dispute` | Dispute (a result) | Վիճարկում | Etiraz | İtiraz | اعتراض |
| `prize` | Prize | Մրցանակ | Mükafat | Ödül | جائزة |
| `save` | Save | Պահպանել | Yadda saxla | Kaydet | حفظ |
| `select_all` | Select all | Ընտրել բոլորը | Hamısını seç | Tümünü seç | تحديد الكل |
| `convert` | Convert (tournament type) | Փոխակերպել | Çevir | Türü değiştir | تحويل |
| `delete` | Delete | Ջնջել | Sil | Sil | حذف |
| `cancel` | Cancel | Չեղարկել | Ləğv et | İptal | إلغاء |
| `actions` | Actions | Գործողություններ | Əməliyyatlar | Eylemler | الإجراءات |
| `copy` | Copy / Duplicate | ⚠ Պատճենել / Կրկնօրինակել | Kopyala / Dublikat yarat | Kopyala | نسخ |
| `preview` | Preview | Նախադիտում | Önizləmə | Önizleme | معاينة |
| `reopen` | Reopen | Վերաբացել | Yenidən aç | Yeniden aç | إعادة فتح |
| `in_progress` | In progress | Ընթացքի մեջ | Davam edir | Devam ediyor | جارية |
| `completed` | Completed / Finished | Ավարտված | Tamamlanıb | Tamamlandı | مكتملة |
| `draft` | Draft | Սևագիր | Qaralama | Taslak | مسودة |

## East and Southeast Asian: zh, ja, vi, id

| id | en | zh | ja | vi | id |
|---|---|---|---|---|---|
| `tournament` | Tournament | 比赛 | 大会 | Giải đấu | Turnamen |
| `event` | Event | 活动 | イベント | Sự kiện | Acara |
| `round` | Round | 轮次 | ラウンド | Vòng | Babak |
| `board` | Board | 台次 | ⚠ ボード | Bàn | Papan |
| `game` | Game | 对局 | 対局 | Ván | Partai |
| `match` | Match | 对抗 | 対戦 | Trận | Pertandingan |
| `team_match` | Team match | 团体对抗 | チームマッチ | Trận đấu đồng đội | Pertandingan beregu |
| `pairing` | Pairing | 配对 | ペアリング | Cặp đấu / xếp cặp | ⚠ Pasangan / memasangkan |
| `pairings` | Pairings | 配对 | ペアリング | Cặp đấu | ⚠ Pasangan |
| `bye` | Bye | 轮空 | バイ | Miễn đấu | Bye |
| `draw_result` | Draw | 和棋 | 引き分け | Hòa | Remis |
| `draw_lots` | Draw lots / random draw | 抽签 | 抽選 | Bốc thăm | Undian / diundi |
| `win` | Win | 胜 | 勝ち | Thắng | Menang |
| `loss` | Loss | 负 | 負け | Thua | Kalah |
| `forfeit` | Forfeit | 弃权 | 不戦 | Thắng/thua không đấu (xử thua) | Menang/kalah WO (tanpa bertanding) |
| `white` | White | 白方 | 白 | Trắng | Putih |
| `black` | Black | 黑方 | 黒 | Đen | Hitam |
| `colour` | Colour | 执色 | 手番（色） | Màu quân | Warna |
| `result` | Result | 结果 | 結果 | Kết quả | Hasil |
| `points` | Points | 积分 | 点 | Điểm | Poin |
| `match_points` | Match points | 场分 | マッチポイント | Điểm trận | Poin pertandingan |
| `board_points` | Board points | 局分 | ボードポイント | Điểm ván | Poin papan / poin partai |
| `standings` | Standings | 排名 | 順位表 | Bảng xếp hạng | Klasemen |
| `rank` | Rank | 名次 | 順位 | Hạng | Peringkat |
| `tiebreak` | Tiebreak(s) | ⚠ 破同分 | タイブレーク | Hệ số phụ | ⚠ Tiebreak |
| `tiebreak_playoff` | Tiebreak playoff | 加赛 | プレーオフ | ⚠ Đấu phân định (tiebreak) | Babak penentuan |
| `armageddon` | Armageddon | ⚠ 绝杀局 | アルマゲドン | Armageddon | Armageddon |
| `crosstable` | Crosstable | 交叉表 | クロステーブル | Bảng chéo | Tabel Silang |
| `starting_rank` | Starting rank | 序号 | 開始順位 | Số xuất phát | Urutan awal / nomor awal |
| `seed` | Seed / seeding | 种子 | シード | Hạt giống | Unggulan |
| `player` | Player | 棋手 | プレイヤー | Kỳ thủ | Pemain |
| `participant` | Participant | 参赛者 | 参加者 | Đấu thủ / người tham gia | Peserta |
| `arbiter` | Arbiter | 裁判 | アービター | Trọng tài | Wasit |
| `chief_arbiter` | Chief arbiter | 裁判长 | チーフアービター | Trọng tài chính | Wasit Kepala |
| `organizer` | Organizer | 主办方 | 主催者 | Ban tổ chức | Penyelenggara |
| `withdraw` | Withdraw (a player) | 退赛 | 棄権 | Rút lui | Mundur |
| `withdrawn` | Withdrawn | 已退赛 | 棄権 | Đã rút lui | Mundur / sudah mundur |
| `swiss` | Swiss system | 瑞士制 | スイス式 | Hệ Thụy Sĩ | Sistem Swiss |
| `round_robin` | Round robin | 循环赛 | 総当たり戦 | Vòng tròn | ⚠ Round Robin |
| `knockout` | Knockout | 淘汰赛 | ノックアウト | Loại trực tiếp | Sistem Gugur |
| `bracket` | Bracket | 对阵图 | ブラケット | Nhánh đấu | Bagan |
| `double_elim` | Double elimination | 双败淘汰 | ダブルイリミネーション | Loại kép | Gugur Ganda |
| `grand_final` | Grand final | 总决赛 | グランドファイナル | Chung kết tổng | ⚠ Grand Final |
| `third_place` | 3rd place match | 季军赛 | 3位決定戦 | Tranh hạng ba | Perebutan juara 3 |
| `rating` | Rating | 等级分 | レーティング | Hệ số | Rating |
| `rating_list` | Rating list | 等级分表 | レーティングリスト | Danh sách hệ số | Daftar rating |
| `performance` | Performance rating | 表现分 | パフォーマンス | ⚠ Hệ số thi đấu (performance) | Performa / rating performa |
| `title` | Title (GM, IM, …) | 称号 | タイトル | Danh hiệu | Gelar |
| `federation` | Federation | 协会 | 連盟 | Liên đoàn | Federasi |
| `club` | Club | 俱乐部 | クラブ | Câu lạc bộ | Klub |
| `team` | Team | 队伍 | チーム | Đội | Tim (adj. beregu) |
| `captain` | Team captain | 队长 | キャプテン | Đội trưởng | Kapten |
| `lineup` | Lineup / board order | 阵容 | ⚠ ラインナップ | Đội hình | Susunan pemain |
| `grade` | Grade level | 年级 | 学年 | Khối lớp | Kelas |
| `category` | Category | 类别 | カテゴリー | Hạng mục / loại | Kategori |
| `age_group` | Age group | 年龄组 | 年齢グループ | Nhóm tuổi | Kelompok usia |
| `group` | Group | 组 | グループ | Bảng / nhóm | Grup / kelompok |
| `subgroup` | Subgroup | 子组 | サブグループ | Nhóm phụ | Subgrup |
| `stage` | Stage | 阶段 | ステージ | Giai đoạn | Tahap |
| `time_control` | Time control | 用时 | 持ち時間 | Thời gian thi đấu | Kontrol waktu |
| `rapid` | Rapid | 快棋 | ラピッド | Cờ nhanh | Rapid |
| `blitz` | Blitz | 超快棋 | ブリッツ | Cờ chớp | Blitz |
| `float` | Float (up/down) | 浮动 | フロート | ⚠ Lệch nhóm điểm | ⚠ Float |
| `acceleration` | Acceleration | 加速 | 加速 | Tăng tốc | Percepatan |
| `registration` | Registration | 报名 | 参加登録 | Đăng ký | Pendaftaran |
| `late_entry` | Late entry | 补报名 | ⚠ 途中参加 | Đăng ký muộn | Peserta susulan |
| `check_in` | Check-in | 报到 | チェックイン | Điểm danh | Check-in |
| `kiosk` | Kiosk | ⚠ 大屏 | キオスク | Kiosk | Kiosk |
| `absent` | Absent | 缺席 | 欠席 | Vắng mặt | Absen / tidak hadir |
| `submission` | Result submission | 提交 | 提出 | Báo kết quả | Kiriman (hasil) |
| `dispute` | Dispute (a result) | 申诉 | 異議 | Khiếu nại | Sanggahan |
| `prize` | Prize | 奖项 | 賞 | Giải thưởng / phần thưởng | Hadiah |
| `save` | Save | 保存 | 保存 | Lưu | Simpan |
| `select_all` | Select all | 全选 | すべて選択 | Chọn tất cả | Pilih semua |
| `convert` | Convert (tournament type) | 转换 | 変換 | Chuyển đổi | Ubah / konversi |
| `delete` | Delete | 删除 | 削除 | Xóa | Hapus |
| `cancel` | Cancel | 取消 | キャンセル | Hủy | Batal |
| `actions` | Actions | 操作 | 操作 | Hành động | Aksi |
| `copy` | Copy / Duplicate | 复制 | コピー | Sao chép | Salin |
| `preview` | Preview | 预览 | プレビュー | Xem trước | Pratinjau |
| `reopen` | Reopen | 重新打开 | 再開 | Mở lại | Buka kembali |
| `in_progress` | In progress | 进行中 | 進行中 | Đang diễn ra | Sedang berlangsung |
| `completed` | Completed / Finished | 已完成 | 完了 | Hoàn tất | Selesai |
| `draft` | Draft | 草稿 | 下書き | Bản nháp | Draf |

## Notes per locale

### ru

- `event`: «Событие» only for audit-log events
- `round`: never «раунд»/«круг»
- `pairings`: list of pairs may also be «Пары»
- `bye`: «свободный тур» also used
- `draw_lots`: «жребий» for the act of drawing
- `forfeit`: win by forfeit = «победа без игры»
- `board_points`: «игровые очки» also common
- `tiebreak`: singular «дополнительный показатель»
- `tiebreak_playoff`: «плей-офф» kept in some stage strings
- `crosstable`: «Сводная таблица» is a valid alternative
- `arbiter`: «судья» colloquial
- `knockout`: «олимпийская система» / «на выбывание» are the traditional terms
- `grand_final`: «гранд-финал» also used
- `performance`: «рейтинг-перформанс»
- `lineup`: board order = «порядок досок»
- `grade`: school grade
- `stage`: never «сцена»/«стадия»
- `rapid`: «быстрые шахматы»
- `float`: no settled Russian term
- `late_entry`: «опоздавший участник» for the person
- `check_in`: verb «отметиться»
- `dispute`: verb «оспорить»
- `convert`: «Преобразовать тип турнира» pinned by test
- `preview`: DWZ preview = «прогноз DWZ»
- open: crosstable: «Кросс-таблица» chosen over «Сводная таблица»
- open: knockout: «Нокаут» kept (traditional: «олимпийская система»)
- open: float: «Флоат» has no settled Russian term
- open: Stichkampf/playoff strings in stages.transition.* partly keep «плей-офф» (acceptable, «тай-брейк» possible)
- open: help file: many paragraphs remain stilted machine Russian (e.g. «Я перечисляю» for «/me lists», fixed); only wrong-sense terms, broken paths and titles were fixed — a full retranslation of the help body is advisable
- open: tiebreak short codes (BH, SB, …) left untranslated

### uk

- `event`: «Подія» only for audit-log events (admin.auditColEvent)
- `round`: never «раунд»/«круглий»
- `game`: never «гра» for a single game
- `pairings`: list of pairs may also be «Пари»
- `draw_lots`: «жереб» for the act of drawing lots
- `forfeit`: win by forfeit = «технічна перемога»
- `board_points`: «індивідуальні очки» also common
- `tiebreak`: singular «додатковий показник»
- `tiebreak_playoff`: «плей-оф» survives in a few stage strings
- `crosstable`: «Зведена таблиця» is a valid alternative
- `arbiter`: «суддя» colloquial
- `withdrawn`: status label
- `round_robin`: never «Круглий Робін»
- `knockout`: «на вибування» / «олімпійська система» are the traditional terms
- `bracket`: never «кронштейн»/«дужка»
- `grand_final`: «великий фінал» also seen
- `performance`: «рейтинг-перфоманс»
- `captain`: «капітан команди» in full sentences
- `lineup`: board order = «порядок дошок»
- `grade`: school grade
- `stage`: never «сцена»/«стадія»
- `rapid`: «швидкі шахи»
- `float`: no settled Ukrainian term
- `late_entry`: «учасник, що запізнився» for the person
- `check_in`: verb «відмітитися»
- `dispute`: verb «оскаржити»
- `convert`: «Змінити тип турніру» pinned by test
- `preview`: DWZ preview = «прогноз DWZ»
- open: crosstable: «Крос-таблиця» chosen over «Зведена таблиця»
- open: knockout: «Нокаут» kept (traditional: «на вибування»)
- open: float: «Флоат» has no settled Ukrainian term
- open: playoff: «Тай-брейк» in UI; «плей-оф» left in a few stage strings
- open: help file: the remaining ≈160 paragraphs are still poor machine Ukrainian (no wrong core terms left, but stilted/wrong sense in places) — needs a full retranslation
- open: some untouched ICU plurals may still have only one/other

### bg

- `tiebreak`: BCF usage varies (допълнителни показатели / тайбрек)
- `seed`: поставяне; поставен играч
- `title`: Звание (FIDE title) vs. Титла
- `rapid`: Ускорен шах vs. Рапид both in use
- `float`: transliteration; no settled federation term found
- `check_in`: loanword, common in event software
- open: float = Флоут (transliteration)
- open: Контрол/Контрола на времето both left
- open: Главен арбитър vs Главен съдия mixed in places
- open: tiebreak abbreviations (BlkG etc.) left unchanged
- open: common.save = Запис kept (pinned by existing tests?)

### mk

- `tiebreak`: дополнителни критериуми vs. тајбрек (used for KO playoff)
- `seed`: Носител; поставување носители
- `round_robin`: Кружен систем; „Бергер систем“ also seen
- `team`: Екипа preferred, Тим also common and left in many strings
- `grade`: school grade
- `rapid`: Рапид vs. Брз шах
- `float`: transliteration; no settled federation term
- open: float = Флоут (transliteration)
- open: tiebreaks = Дополнителни критериуми (Macedonian federation usage not verified)
- open: round robin = Кружен систем
- open: Тим/Екипа both remain (Тим in many untouched strings)
- open: Arbiter spelled Арбитер throughout (unified from Арбитар/Судија)

### sr

- `rating`: acronyms FIDE/DWZ/DSB mostly written in Cyrillic (ФИДЕ, ДВЗ, ДСБ) — accepted, both scripts occur
- `federation`: UI uses 'Федерација'; the Serbian body is a 'савез' (Шаховски савез Србије)
- `team`: bundle mixes Тим / Екипа (team.team = Тим); left as is
- `lineup`: 'Распоред табли' — descriptive
- `float`: transliterated 'Флоат' kept — no settled Serbian term
- open: float: transliterated 'Флоат' kept — no settled Serbian term
- open: federation: UI uses 'Федерација'; the Serbian body is a 'савез' (Шаховски савез Србије)
- open: team: bundle mixes Тим / Екипа (team.team = Тим); left as is
- open: rating: acronyms FIDE/DWZ/DSB mostly written in Cyrillic (ФИДЕ, ДВЗ, ДСБ) — accepted, both scripts occur
- open: lineup: 'Распоред табли' — descriptive
- open: help body is a machine translation that also transliterated code/URLs/product names (fixed mechanically) and is literal throughout; 'рунда/круг' used for round, many awkward constructions remain — needs a full retranslation

### hr

- `tiebreak_playoff`: KO tiebreak playoff and stage playoff both 'Doigravanje'
- `federation`: UI uses 'Federacija'; the Croatian body itself is a 'savez' (Hrvatski šahovski savez)
- `team`: bundle mixes Tim / Ekipa / Momčad (team.team = Tim); left as is
- `lineup`: 'Poredak ploča' — descriptive, no fixed term
- `float`: kept the loanword 'Float' — no settled Croatian term ('plutajući' is unidiomatic)
- open: float: kept the loanword 'Float' — no settled Croatian term ('plutajući' is unidiomatic)
- open: team: bundle mixes Tim / Ekipa / Momčad (team.team = Tim); left as is
- open: federation: UI uses 'Federacija'; the Croatian body itself is a 'savez' (Hrvatski šahovski savez)
- open: tiebreak_playoff: KO tiebreak playoff and stage playoff both 'Doigravanje'
- open: lineup: 'Poredak ploča' — descriptive, no fixed term
- open: help body: wrong-sense terms fixed (ocjena→rejting, pozornica/cjevovod/zagrada, arbitar→sudac, playoff→doigravanje); 'runda'/'igra' (~80 hits) left as acceptable synonyms of kolo/partija; style stays literal but readable

### bs

- `double_elim`: bundle uses 'Dupla eliminacija'; help text 'dvostruka eliminacija' — both acceptable
- `performance`: tiebreak label is the short 'Performans'; glossary form 'Rejting performansi'
- `team`: bundle mixes Tim / Ekipa (team.team = Tim); left as is
- `lineup`: 'Raspored tabli' — descriptive
- `float`: kept the loanword 'Float'
- open: float: kept the loanword 'Float'
- open: team: bundle mixes Tim / Ekipa (team.team = Tim); left as is
- open: performance: tiebreak label is the short 'Performans'; glossary form 'Rejting performansi'
- open: double_elim: bundle uses 'Dupla eliminacija'; help text 'dvostruka eliminacija' — both acceptable
- open: lineup: 'Raspored tabli' — descriptive
- open: help body is low-quality machine translation: Serbian-ekavian forms mixed in (mestima, sledeći, zahteva), garbled sentences beyond term level, 'runda/krug' for round throughout; only wrong-sense terms and broken bits were fixed — needs a full retranslation

### cs

- `event`: Událost = umbrella festival; Akce also used in a few strings
- `draw_lots`: losování (random draw), distinct from remíza
- `starting_rank`: Startovní pořadí; Startovní listina for the list
- `rating`: ČŠS uses rating / LOK; hodnocení is the wrong sense
- `team`: Družstvo in chess-federation usage; UI also uses Tým in places
- `float`: no established Czech term; FIDE C.04 term kept
- open: team: Družstvo vs Tým
- open: float: Float kept
- open: event: Událost (Akce in places)
- open: late_entry: Pozdní přihláška

### sk

- `event`: Podujatie (festival); normalized from mixed udalosť/podujatie — udalosť reads as incident
- `starting_rank`: Štartové poradie; Štartová listina for the list
- `rating`: SŠZ uses rating / Elo; hodnotenie is the wrong sense
- `team`: Družstvo per SŠZ; Tím in colloquial UI
- `lineup`: Súpiska for the roster, Zostava for a match line-up
- `float`: no established Slovak term; FIDE C.04 term kept
- open: team: Družstvo vs Tím
- open: float: Float kept
- open: lineup: Súpiska vs Zostava
- open: late_entry: Dodatočná prihláška

### pl

- `performance`: "Ranking turniejowy" (Rp); "performance" also used in press
- `float`: Polish handbooks also use "floater"/"przesunięcie w górę/dół"; label form uncertain
- `submission`: context-dependent ("Zgłoszenie")
- `dispute`: "Sprzeciw"/"zakwestionowanie" both used
- `actions`: "Działania" vs "Akcje" — both seen in Polish UIs
- open: "Gracz" left in ~100 long strings where it is not wrong (glossary/labels use "Zawodnik")
- open: "pary" left in a few long strings (forbiddenPairs etc.) where it means literal pairs
- open: help content: developerSection/adminSection paragraphs still have MT spacing damage in paths (e.g. "src / lib /") and some awkward phrasing; only wrong-sense terms and the worst paragraphs (~150) were rewritten
- open: float term "Przesunięcie" (help + checklist) uncertain
- open: help badges kept byte-identical to en per lead correction (content-parity idBadgeShape)

### fr

- `bye`: pin/labels use 'Exempt'; longer strings keep the common French loanword 'bye'
- `tiebreak_playoff`: KO tiebreak playoff = 'Match de départage'; stage playoff = 'Barrage'
- `rating`: 'Classement' is also the standings term; standard French chess usage ('classement Elo') but ambiguous
- `grade`: school grade = 'Classe'
- `float`: 'Flottant' (FIDE French texts also use 'flotteur')
- open: rating: 'Classement' is also the standings term; standard French chess usage ('classement Elo') but ambiguous
- open: bye: pin/labels use 'Exempt'; longer strings keep the common French loanword 'bye'
- open: float: 'Flottant' (FIDE French texts also use 'flotteur')
- open: tiebreak_playoff: KO tiebreak playoff = 'Match de départage'; stage playoff = 'Barrage'
- open: grade: school grade = 'Classe'

### it

- `round`: 'round'/'giro'/'rotondo' replaced (incl. ICU-safe sweep)
- `board`: was 'Tavola/Consiglio/Bordo'
- `game`: 'gioco/giochi' fixed where it meant a game
- `pairing`: 'accoppiamento' replaced
- `bye`: short forms 'bye'/'riposo' kept; 'Ciao'/'addio' were wrong
- `draw_result`: 'Disegno/Pareggio' fixed
- `standings`: 'In piedi' fixed
- `tiebreak`: 'Tiebreak' leftovers replaced
- `crosstable`: 'Tabellone' reserved for bracket
- `seed`: 'semina' replaced
- `bracket`: 'staffa/parentesi' fixed
- `rating`: 'valutazione' accepted in prose but replaced in labels
- `club`: FSI usage is also 'Circolo'; kept 'Club'
- `stage`: 'scena/tappa/stadio' fixed
- `float`: no settled Italian term
- `registration`: 'Registrazione' also used
- `kiosk`: 'chiosco' replaced
- open: Club kept as 'Club' (FSI also says 'Circolo')
- open: 'Float' and 'Numero di partenza' have no fully settled Italian term
- open: help content.it.ts prose is still machine-translated quality overall: only titles and wrong-sense chess terms were fixed (regex sweep + review); a full rewrite pass is advisable
- open: help badges stay English: content-parity test requires English badges in non-source locales (initial translation was reverted)

### pt

- `match`: 'Confronto' for KO/team matches; 'match' kept in 'Pontos de match'
- `bye`: 'Folga' (pt-BR usage); some texts say 'bye'
- `forfeit`: pt-BR chess usage varies: 'W.O.', 'sem jogo', 'por ausência'; bundle mixes
- `tiebreak_playoff`: bundle label 'Partidas de desempate'
- `rating`: pinned 'Rating' (common in Brazilian chess); 'pontuação' used in a few long strings
- `grade`: school grade = 'Série' (BR) — few occurrences
- `float`: 'Flutuação' (FIDE pt texts)
- open: bye: 'Folga' (pt-BR usage); some texts say 'bye'
- open: forfeit: pt-BR chess usage varies: 'W.O.', 'sem jogo', 'por ausência'; bundle mixes
- open: rating: pinned 'Rating' (common in Brazilian chess); 'pontuação' used in a few long strings
- open: match: 'Confronto' for KO/team matches; 'match' kept in 'Pontos de match'
- open: grade: school grade = 'Série' (BR) — few occurrences
- open: float: 'Flutuação' (FIDE pt texts)
- open: tiebreak_playoff: bundle label 'Partidas de desempate'

### ca

- `bye`: 'Descans'
- `tiebreak_playoff`: KO tiebreak playoff = 'Desempat del matx'; stage playoff = 'Play-off'
- `round_robin`: 'Lliga' (Catalan sports usage); 'tots contra tots' kept in some explanatory sentences
- `rating`: 'Puntuació' kept to match the existing pin; 'valoració'/'Elo' also used in Catalan chess (all 'valoració' unified to 'puntuació'); score moved to 'Punts' to avoid the clash
- `grade`: school grade = 'Curs'
- `check_in`: 'Registre d'arribada' is descriptive; no fixed Catalan chess term
- open: rating: 'Puntuació' kept to match the existing pin; 'valoració'/'Elo' also used in Catalan chess (all 'valoració' unified to 'puntuació'); score moved to 'Punts' to avoid the clash
- open: round_robin: 'Lliga' (Catalan sports usage); 'tots contra tots' kept in some explanatory sentences
- open: check_in: 'Registre d'arribada' is descriptive; no fixed Catalan chess term
- open: bye: 'Descans'
- open: tiebreak_playoff: KO tiebreak playoff = 'Desempat del matx'; stage playoff = 'Play-off'
- open: grade: school grade = 'Curs'

### ro

- `board`: was 'Tablă' in places (board-of-game sense); 'masă' is the usual table/board term
- `game`: 'joc/jocuri' fixed in help
- `bye`: 'bye'/'bye-uri' loanword left in long strings (common usage); 'la revedere' (goodbye) fixed
- `draw_lots`: 'extras/redesenare' fixed
- `tiebreak`: 'tiebreak' leftovers replaced
- `tiebreak_playoff`: 'playoff' replaced
- `seed`: 'semințe/însămânțare/seeding' fixed
- `round_robin`: 'round-robin' leftovers replaced
- `knockout`: 'knockout' leftovers replaced
- `bracket`: 'paranteză/bracket' fixed
- `rating`: 'Evaluare/Cotare/Clasament' in rating sense fixed
- `stage`: 'scenă' fixed
- `time_control`: 'ritm de joc' also used
- `float`: no settled Romanian term
- open: 'Masă' vs 'Tablă' for board: chose 'Masă'
- open: loanword 'bye'/'bye-uri' left in long strings (pin uses 'Liber')
- open: 'Cadență de joc' vs 'ritm de joc'
- open: the stages/stagesApi namespace and later help sections were machine-translated despite resolve-content.ts saying ro is hand-translated; fixed the broken ones

### el

- `bye`: 'Ρεπό' (Greek team-sports usage)
- `tiebreak_playoff`: KO playoff games = 'τάι-μπρέικ'; ranking tiebreak = 'κριτήρια ισοβαθμίας'
- `seed`: 'Σπορά' (sports usage); no fixed Greek chess term
- `round_robin`: 'Κυκλικό σύστημα'; 'πουλ' is colloquial
- `rating`: 'Αξιολόγηση' pinned; Greek players also say 'ΕΛΟ' / 'βαθμολογία' (the latter also means score, so avoided)
- `stage`: both 'Στάδιο' and 'Φάση' remain in the bundle (stage builder vs. UI labels); help uses 'στάδιο'
- `float`: 'Float' kept as English loanword (pairing.float)
- `kiosk`: 'Κιόσκ' unified (was also 'περίπτερο' = newsstand)
- open: rating: 'Αξιολόγηση' pinned; Greek players also say 'ΕΛΟ' / 'βαθμολογία' (the latter also means score, so avoided)
- open: round_robin: 'Κυκλικό σύστημα'; 'πουλ' is colloquial
- open: seed: 'Σπορά' (sports usage); no fixed Greek chess term
- open: bye: 'Ρεπό' (Greek team-sports usage)
- open: stage: both 'Στάδιο' and 'Φάση' remain in the bundle (stage builder vs. UI labels); help uses 'στάδιο'
- open: float: 'Float' kept as English loanword (pairing.float)
- open: kiosk: 'Κιόσκ' unified (was also 'περίπτερο' = newsstand)
- open: tiebreak_playoff: KO playoff games = 'τάι-μπρέικ'; ranking tiebreak = 'κριτήρια ισοβαθμίας'

### nl

- `event`: admin audit-log 'Event' column stays 'Gebeurtenis' (incident sense)
- `round`: plural ronden/rondes both in use
- `match`: teammatch / knock-outmatch
- `pairing`: verb: indelen
- `pairings`: also 'indeling' for the act
- `bye`: KNSB usage; 'vrije ronde' also seen
- `forfeit`: result cells 'x - y regl.'
- `result`: both in use; uitslag preferred in new text
- `tiebreak`: borrowed word; KNSB also names systems (weerstandspunten, SB)
- `seed`: hoogst geplaatsten = top seeds
- `arbiter`: KNSB term; not 'scheidsrechter'
- `round_robin`: 'allen-tegen-allen' is the native alternative
- `bracket`: no fixed KNSB term
- `club`: 'vereniging' for the DSB Verein filter
- `grade`: NL schools say 'groep' (primary) / 'klas' (secondary)
- `float`: borrowed; no established Dutch term
- `registration`: 'registratie' also present
- open: Round-robin vs Allen-tegen-allen
- open: Bye
- open: Tiebreaks (borrowed)
- open: Leerjaar for grade
- open: Float
- open: Schema for bracket
- open: FIDE-gerated for FIDE-rated

### da

- `event`: audit-log 'Event' column stays 'Hændelse' (incident sense)
- `board`: not 'bord'/'bestyrelse'
- `game`: not 'spil'
- `match`: holdmatch / knockoutmatch
- `pairing`: verb: parre; 'danne/generere' for generating a round, both forms in use
- `bye`: DSU usage; 'sidde over'
- `forfeit`: 'tabt uden kamp'
- `tiebreak`: borrowed word; DSU also says 'korrektion'
- `seed`: topseedet = top seed
- `arbiter`: not 'mægler'/'arbiter'
- `swiss`: 'schweizisk' as adjective
- `bracket`: no fixed DSU term; winner/loser bracket = vinderside/taberside
- `rating`: not 'vurdering'/'bedømmelse'
- `team`: not 'team' except proper nouns
- `age_group`: årgang = birth-year cohort
- `stage`: not 'etape'/'scene'/'stadie'/'trin'
- `rapid`: 'hurtigskak' also used by DSU
- `blitz`: lynskak
- `float`: borrowed; no established Danish term
- `registration`: 'registrering' kept for account sign-up
- `convert`: button label 'Konverter turneringstype' pinned by convert-type-label.test.ts
- open: Tiebreak(s) (borrowed)
- open: Omkamp for tiebreak playoff
- open: Turneringstræ for bracket
- open: Rapid vs hurtigskak
- open: Seedning
- open: Storfinale
- open: Float

### sv

- `pairing`: single pairing also 'parti/möte' in context
- `forfeit`: also 'utan spel'
- `seed`: 'seedad' for seeded; random seed = 'frö'
- `stage`: 'steg' also seen in older strings; unified to Fas
- `blitz`: UI keeps 'Blitz' as the FIDE label; Swedish federation also says blixt
- `float`: no settled Swedish term; FIDE English kept
- open: stage = 'Fas' (older strings used 'steg'; unified)
- open: seed = 'Seedning'
- open: float kept as 'Floater'
- open: blitz label kept 'Blitz' (FIDE) though 'blixt' is Swedish

### fi

- `board`: 'pelilauta' = the physical chessboard
- `game`: 'peli' is standard in Finnish chess (also 'ottelu' only for matches)
- `pairing`: process noun pariutus; 'parinmuodostus' also present
- `forfeit`: luovutusvoitto/-tappio; 'pelaamatta' in result labels
- `white`: 'valkea' also traditional; pin keeps Valkoinen
- `tiebreak`: singular 'tasapisteratkaisu'; federation usage varies (also 'vertailupisteet')
- `tiebreak_playoff`: stage-level playoff = 'uusintaottelu'
- `seed`: random seed = 'siemenluku'
- `knockout`: rounds: 'pudotuspelit'
- `blitz`: 'salamashakki' also used in a few long strings
- `float`: no settled Finnish term
- `acceleration`: Baku-nopeutus / 'kiihdytys' also present
- open: tiebreak = 'Tasapisteratkaisut' (federation also uses 'vertailupisteet')
- open: forfeit = 'luovutus'
- open: pairing process = 'pariutus' ('parinmuodostus' also present)
- open: acceleration: 'nopeutus' vs 'kiihdytys' both present
- open: blitz: 'Blitz' in labels, 'salamashakki' in a few long sorting strings

### lt

- `round`: bundle still has ~60 values with "raundas" and some with "ratas" (left: understandable, not wrong sense)
- `standings`: "Turnyrinė lentelė" vs "Įskaita"
- `tiebreak`: "Papildomi rodikliai" vs "papildomi koeficientai" — both used in LT regulations
- `tiebreak_playoff`: "Pratęsimas"/"papildomos varžybos" — bundle uses both
- `seed`: "Išdėstymas" vs "reitingavimas"
- `arbiter`: bundle mixes "teisėjas" and "arbitras" (both acceptable; pins use Teisėjas)
- `knockout`: "Atkrintamosios varžybos" vs "Olimpinė sistema"
- `performance`: "Turnyrinis reitingas" (Rp) — uncertain
- `blitz`: "Žaibo šachmatai" vs bundle "Blicas"/"Blitz"
- `float`: no settled LT term
- `late_entry`: descriptive
- `check_in`: no settled LT term
- open: conservative pass: ~600 values fixed (pins, all short wrong-sense labels, wrong-sense stems in long strings, ~250 untranslated short English labels in clubs/rankings/apiTokens/images)
- open: "raundas" (~60 values) and "ratas" (some newer values) left for round alongside "turas"
- open: "arbitras" left in many values next to "teisėjas" (both acceptable)
- open: long strings still partly poor MT (legal.datenschutz.s14Content, notifications.footerExplain, tournament.sortingDisplayHelp/unratedHandlingHelp, many arbiterHelp texts) — not rewritten
- open: some long English leftovers remain untranslated (≈50, e.g. clubs.resultCount, rankings hints)
- open: help content: only the 17 worst player-facing paragraphs + titles rewritten; arbiter/admin/developer paragraphs still have wrong-sense words (šliužas=slug, nokautas, skliaustas, stovai, lėkštės, vamzdynas)
- open: "Įvykis" kept for audit-log event; tournament event uses "Renginys" in new/fixed strings but older "Įvykis" values remain (event.*)

### hy

- `event`: umbrella of tournaments; 'Իրադարձություն' (occurrence) replaced in event.* keys and help
- `round`: 'Կլոր' (circular shape) was the main wrong sense; 'փուլ' still appears for round in ~120 long strings (acceptable but collides with stage)
- `board`: was 'Վարչություն' (administration board)
- `game`: both used; 'պարտիա' is the chess-specific word
- `pairing`: 'զուգավորում' spelling variant also present in long strings
- `bye`: was 'ցտեսություն'/'հրաժեշտ' (goodbye) and 'բայ' transliteration
- `black`: 'Սև' spelling also used in sentences
- `tiebreak`: loanword; Armenian federation texts also use 'լրացուցիչ ցուցանիշներ'
- `crosstable`: was 'Խաչասեղան' (cross-table furniture)
- `seed`: was 'սերմ/սերմնացան' (plant seed/sowing)
- `player`: was 'նվագարկիչ' (media player) in places
- `arbiter`: 'մրցավար' also used in some strings
- `chief_arbiter`: uses 'մրցավար' while arbiter is 'Արբիտր'; both valid Armenian, left as is
- `round_robin`: was 'Round Robin' / 'Կլոր ռոբին'
- `bracket`: help had 'բրա' (truncated) and 'փակագիծ' (parenthesis)
- `double_elim`: single elimination: 'Մեկ պարտությամբ նոկաուտ' (was broken 'Միակի')
- `performance`: perfGap uses 'Արդյունքի վարկանիշ'
- `stage`: was 'Բեմ' (theatre stage)
- `time_control`: calque; 'ժամանակի հսկողություն' may be more idiomatic
- `float`: transliteration; help uses 'լողացող'
- `check_in`: loanword; help had 'Ստուգում'/'գրանցում'
- `kiosk`: was 'Կրպակ' (street kiosk/booth)
- `copy`: 'Կրկնօրինակում' is also used for Backup — collision left as is
- open: 'փուլ' still used for round in ~120 long strings (collides with stage=Փուլ); not swept
- open: tiebreak loanword 'Թայբրեյքեր' vs native 'լրացուցիչ ցուցանիշներ'
- open: time control 'Ժամանակի վերահսկում' (calque)
- open: float 'Ֆլոատ' vs help 'լողացող'
- open: check-in loanword 'Չեք-ին'
- open: Backup and Duplicate both 'Կրկնօրինակում' in messages and help
- open: arbiter 'Արբիտր' vs chief arbiter 'Գլխավոր մրցավար'
- open: help badges (276) are English in every locale, left untranslated
- open: help long-form content is machine-translated throughout; only wrong chess terms and broken phrases fixed, style left
- open: ~420 previously English strings (clubs, rankings, stats, apiTokens, tournamentImages, talentIndex, perfGap, milestones…) newly translated — worth a native read

### az

- `board`: "taxta" (plank) replaced everywhere
- `game`: both used
- `match`: "matç" also survives in some team strings
- `bye`: "boş tur" swept
- `forfeit`: mixed: "oyunsuz" and "texniki"
- `tiebreak`: native term; "əlavə meyarlar" swept to it
- `tiebreak_playoff`: loanword for KO playoff games
- `seed`: replaces "püşk sıralaması"/"səpələmə"/"əkilmə"; testCopy RNG seed = "başlanğıc dəyəri"
- `participant`: "abituriyent" (university applicant) replaced
- `arbiter`: "arbitr/arbiter" survives in help bodies
- `withdraw`: "geri çəkilmək" kept where used
- `swiss`: was "İsveç" (Sweden)
- `knockout`: "nokaut"/"olimpiya sistemi" swept
- `bracket`: "sxem" still used in ~7 pairing-editor strings
- `title`: "Ad" (name) fixed in IT1 / FIDE-mode strings
- `float`: no settled az term
- `check_in`: was conflated with "Qeydiyyat" (registration)
- `copy`: "Dubay" (Dubai) fixed
- open: az bundle was massively corrupted (nonsense values like Qeydiyyat/Bakı/Qalereya/Yadda saxla/Avtomobil reused for unrelated keys); I rewrote ~2750 values — a native read of the long strings is strongly advised
- open: seeding = "Yerləşdirmə", float = "Sürüşmə", check-in = "Gəliş qeydi", tiebreak = "Əlavə göstəricilər" are my choices, not established az chess usage I could verify
- open: "sxem" for bracket remains in ~7 pairing-editor strings; "geri çəkilmək" for withdraw kept
- open: "Qırıq şüşə" (literal break-glass) in FIDE-mode strings left as is
- open: legal.* (Impressum/Datenschutz) rewritten from scratch because the previous az text was garbage — legal wording should be checked by a native speaker
- open: help titles fixed (239); help bodies NOT touched: they are largely garbage MT and need a full retranslation
- open: help badges left identical to en (content-parity test)

### tr

- `event`: never 'olay' (incident)
- `round`: never 'yuvarlak'
- `board`: never 'yönetim kurulu'/'pano'; physical chessboard = tahta
- `game`: 'parti' also used
- `pairing`: TSF term; 'eşleştirme' tolerated; never 'çiftleşme/çiftlik'
- `bye`: TSF term
- `draw_result`: never 'çizim'
- `forfeit`: hükmen galibiyet/mağlubiyet
- `board_points`: also 'oyun puanı'
- `standings`: never 'ayaklar/ayakta'
- `tiebreak`: plural 'eşitlik bozma kriterleri'; never 'kravat/bağ'
- `tiebreak_playoff`: also 'baraj maçı'
- `seed`: never 'tohum/ekim'
- `player`: never 'oynatıcı'
- `withdraw`: button: 'Turnuvadan çek'
- `round_robin`: never 'Yuvarlak Robin'
- `knockout`: short 'Eleme'; never 'Nakavt'
- `bracket`: never 'braket/parantez/para'
- `rating`: TSF lists use ELO/UKD; 'Kuvvet Puanı' is the generic term; never 'derecelendirme'
- `team`: never 'ekip' for chess teams
- `stage`: never 'sahne'
- `time_control`: never 'zaman kontrolü'
- `float`: FIDE C.04 term kept; 'yukarı/aşağı float'
- `check_in`: English term kept, common in Turkish
- `kiosk`: never 'park'
- `submission`: never 'teslimiyet'
- `dispute`: never 'tartışma'
- `save`: never 'kurtar'
- open: rating: Kuvvet Puanı (TSF lists say ELO/UKD)
- open: float: kept as 'Float'
- open: help file prose (content.tr.ts) is low-quality machine translation; terms and all titles/badges fixed, but the paragraphs need a full retranslation

### ar

- `event`: umbrella of tournaments; never 'حدث/مناسبة' (audit-log 'event' column keeps الحدث = log entry)
- `round`: never 'مستدير'
- `board`: never 'المجلس/اللوحة/الطاولة'
- `game`: never 'لعبة'
- `match`: team/KO encounter; third-place = مباراة المركز الثالث
- `pairing`: no settled Arabic chess term; 'إقران' as verbal noun; never 'تزاوج/أزواج'
- `bye`: never 'وداع/جولة حرة'
- `draw_result`: never 'رسم/سحب'
- `forfeit`: 'بالتخلف' also used
- `standings`: never 'الوقوف'
- `tiebreak`: criteria = معايير كسر التعادل; never 'الشوط الفاصل/الفواصل/ربطات العنق'
- `crosstable`: never 'الطاولة المتقاطعة/العبور'
- `starting_rank`: starting number = رقم البداية
- `seed`: seeding = التصنيف المسبق; RNG seed = القيمة الابتدائية; never 'البذرة/البذر'
- `player`: never 'مشغل'
- `arbiter`: never 'محكم/أربيتر'
- `withdraw`: withdraw a player = سحب
- `round_robin`: never 'روبن/المستديرة'
- `knockout`: never 'الضربة القاضية'
- `bracket`: tree = شجرة; never 'القوس/معقوفتان'
- `rating`: never 'التقدير/الراتب'
- `performance`: performance rating = تصنيف الأداء
- `title`: chess title; never 'العنوان'
- `stage`: pipeline = تسلسل المراحل; never 'خط أنابيب'
- `time_control`: never 'التحكم بالوقت'
- `float`: Swiss floater; no settled term
- `check_in`: never 'تسجيل الدخول/الوصول'
- `kiosk`: never 'كشك/كيوسك'
- `dispute`: never 'منازعة/نزاع' in UI
- open: pairing: اقتران (no settled Arabic chess term)
- open: seed: المصنف / التصنيف المسبق
- open: float: تعويم
- open: kiosk: شاشة العرض
- open: help body prose (content.ar.ts) is low-quality machine translation; all titles retranslated and terms swept, but paragraphs need a full retranslation
- open: many long messages were unusable MT and were retranslated (legal.datenschutz.*, legal.impressum.*, tournament.*Help, stages.suggestion.*); CLDR six-form plurals added where touched, other one/other-only plurals left as is

### zh

- `tournament`: 锦标赛 left where acceptable; 巡回赛/联赛 replaced
- `round`: 第 N 轮
- `tiebreak`: 小分 is common but collides with team game points
- `armageddon`: Chinese press also uses 末日决战/阿马格顿
- `kiosk`: no established term; literal 信息亭 reads oddly
- open: tiebreak 破同分 vs 小分
- open: armageddon 绝杀局
- open: kiosk 大屏
- open: 锦标赛 left in many long strings
- open: long sentences still stylistically weak MT; only wrong-sense terms and untranslated English were fixed

### ja

- `tournament`: トーナメント also used, both acceptable
- `board`: 盤 is the alternative for team boards
- `game`: ゲーム left in some long strings
- `match`: チームマッチ for team matches
- `pairing`: 組み合わせ also present as synonym
- `forfeit`: 不戦勝/不戦敗
- `player`: プレーヤー/選手 also present
- `bracket`: トーナメント表 also used
- `lineup`: オーダー is the club-chess term
- open: board ボード vs 盤
- open: ペアリング and 組み合わせ both remain (synonyms)
- open: ゲーム left in some long help sentences
- open: lineup ラインナップ vs オーダー

### vi

- `event`: umbrella festival; 'sự kiện' is the usual word
- `draw_lots`: Vietnamese chess also says 'bốc thăm' for the pairing draw; kept, distinct from Hòa
- `tiebreak_playoff`: no fixed federation term; 'đấu phụ' also seen
- `player`: 'người chơi' unified to 'kỳ thủ' (81 keys + help)
- `rating`: Elo/DWZ rating = hệ số (Elo)
- `group`: WAM/stage groups = bảng; generic group = nhóm
- `float`: no established Vietnamese term for Swiss float
- open: pairing.float 'Lệch nhóm điểm': no established Vietnamese term
- open: 'bốc thăm' kept for the pairing draw (common in Vietnamese chess) — distinct from Hòa
- open: performance 'hệ số thi đấu': descriptive, not a federation term
- open: help content.vi.ts: body paragraphs remain low-quality machine translation; only titles + wrong-sense terms were fixed — needs a full retranslation
- open: help badges reverted to en per the lead (idBadgeShape)

### id

- `pairing`: no fixed Indonesian chess term; 'pairing' also used colloquially
- `tiebreak`: loan word common in Indonesian chess; 'penentu peringkat' is longer
- `round_robin`: loan term used by PERCASI; 'setengah kompetisi' less common
- `grand_final`: loan term kept
- `rating_list`: 'daftar peringkat' was the wrong sense (= ranking list); fixed
- `time_control`: some keys still say 'Kendali Waktu' (synonym, acceptable)
- `float`: no Indonesian term; loan word kept
- open: pairing(s) 'Pasangan': no fixed Indonesian chess term
- open: tiebreak / Round Robin / Grand Final / Float kept as loan words
- open: common.title 'Judul' left (generic title field); chess-title columns changed to 'Gelar'
- open: time control: mix of 'Kontrol Waktu' / 'Kendali Waktu' (synonyms) left
- open: help content.id.ts: body paragraphs still largely machine translation; titles + wrong-sense terms fixed — needs a full retranslation
- open: help badges untouched (en)
