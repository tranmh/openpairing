import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  parse,
  TYPE,
  type MessageFormatElement,
} from "@formatjs/icu-messageformat-parser";
import { locales, type Locale } from "../config";
import { flattenBundle } from "./helpers/translation-corruption";

/**
 * Chess terms in the right sense (docs/i18n-glossary.md). Machine translation
 * rendered `common.round` as the shape ("Круглый", "圆"), "Board" as a
 * committee, "Draw" as drawing a picture, "Standings" as parking lots — the
 * parity tests compare keys and placeholders only, so all of it passed.
 *
 * For every locale, each pinned single-term label must equal the glossary's
 * term, and no label with the same English source may contain a known
 * wrong-sense word. Change the glossary, the bundle and this table together.
 */

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "messages");

function load(locale: string): Map<string, string> {
  return new Map(
    flattenBundle(
      JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8")),
    ).map((e) => [e.key, e.value]),
  );
}

const PINNED_KEYS = [
  "common.round",
  "common.board",
  "common.white",
  "common.black",
  "player.draw",
  "pairing.pairings",
  "standings.standings",
  "common.club",
  "common.rating",
  "tabs.tiebreaks",
  "tournamentType.ROUND_ROBIN",
  "tournamentType.KNOCKOUT",
  "pairing.teamEditor.bye",
  "online.chat.arbiter",
  "reports.crosstable",
] as const;
type PinnedKey = (typeof PINNED_KEYS)[number];

/** [glossary term, wrong-sense words that must not appear]. */
type Pin = readonly [term: string, wrong?: readonly string[]];

const GLOSSARY: Record<Locale, Record<PinnedKey, Pin>> = {
  de: {
    "common.round": ["Runde"],
    "common.board": ["Brett"],
    "common.white": ["Weiß"],
    "common.black": ["Schwarz"],
    "player.draw": ["Remis"],
    "pairing.pairings": ["Paarungen"],
    "standings.standings": ["Rangliste"],
    "common.club": ["Verein"],
    "common.rating": ["Wertung"],
    "tabs.tiebreaks": ["Feinwertung"],
    "tournamentType.ROUND_ROBIN": ["Rundenturnier"],
    "tournamentType.KNOCKOUT": ["K.O.-System"],
    "pairing.teamEditor.bye": ["Spielfrei"],
    "online.chat.arbiter": ["Schiedsrichter"],
    "reports.crosstable": ["Kreuztabelle"],
  },
  en: {
    "common.round": ["Round"],
    "common.board": ["Board"],
    "common.white": ["White"],
    "common.black": ["Black"],
    "player.draw": ["Draw"],
    "pairing.pairings": ["Pairings"],
    "standings.standings": ["Standings"],
    "common.club": ["Club"],
    "common.rating": ["Rating"],
    "tabs.tiebreaks": ["Tiebreaks"],
    "tournamentType.ROUND_ROBIN": ["Round Robin"],
    "tournamentType.KNOCKOUT": ["Knockout"],
    "pairing.teamEditor.bye": ["Bye"],
    "online.chat.arbiter": ["Arbiter"],
    "reports.crosstable": ["Crosstable"],
  },
  fr: {
    "common.round": ["Ronde", ["Tour", "Rond-point"]],
    "common.board": ["Échiquier", ["Planche", "Plateau"]],
    "common.white": ["Blancs", ["Blanche"]],
    "common.black": ["Noirs", ["Noire"]],
    "player.draw": ["Nulle", ["Tirage", "Dessiner"]],
    "pairing.pairings": ["Appariements", ["Jumelages", "Paires"]],
    "standings.standings": ["Classement", ["Debout", "Positions"]],
    "common.club": ["Club", ["Massue"]],
    "common.rating": ["Classement", ["Note", "Évaluation"]],
    "tabs.tiebreaks": ["Départages", ["Tie-breaks", "Bris d'égalité"]],
    "tournamentType.ROUND_ROBIN": ["Toutes rondes", ["Round Robin", "Tournoi à la ronde"]],
    "tournamentType.KNOCKOUT": ["Élimination directe", ["KO", "Knockout"]],
    "pairing.teamEditor.bye": ["Exempt", ["Au revoir"]],
    "online.chat.arbiter": ["Arbitre", ["Juge"]],
    "reports.crosstable": ["Tableau croisé", ["Table de croisement", "Crosstable"]],
  },
  ro: {
    "common.round": ["Rundă", ["Rotund", "Tur"]],
    "common.board": ["Masă", ["Consiliu", "Bord", "Tablă"]],
    "common.white": ["Alb", ["White"]],
    "common.black": ["Negru", ["Black"]],
    "player.draw": ["Remiză", ["Desen", "Egal"]],
    "pairing.pairings": ["Împerecheri", ["Perechi", "Asocieri"]],
    "standings.standings": ["Clasament", ["Standings", "Poziții"]],
    "common.club": ["Club", ["Asociație"]],
    "common.rating": ["Rating", ["Evaluare", "Cotare", "Clasament"]],
    "tabs.tiebreaks": ["Departajări", ["Tiebreak", "Spargere"]],
    "tournamentType.ROUND_ROBIN": ["Turneu fiecare-cu-fiecare", ["Round robin", "Rotund"]],
    "tournamentType.KNOCKOUT": ["Eliminare directă", ["Knockout", "Eliminatoriu"]],
    "pairing.teamEditor.bye": ["Liber", ["La revedere", "Bye"]],
    "online.chat.arbiter": ["Arbitru", ["Arbiter", "Judecător"]],
    "reports.crosstable": ["Tabel încrucișat", ["Crosstable", "Tabel de cruce"]],
  },
  ar: {
    "common.round": ["الجولة", ["مستدير", "دائري"]],
    "common.board": ["الرقعة", ["المجلس", "اللوحة", "الطاولة"]],
    "common.white": ["أبيض", ["الأبيض اللون"]],
    "common.black": ["أسود", ["بلاك"]],
    "player.draw": ["تعادل", ["رسم", "سحب"]],
    "pairing.pairings": ["الاقترانات", ["الأزواج", "التزاوج", "المزاوجات"]],
    "standings.standings": ["الترتيب", ["الوقوف", "المواقف"]],
    "common.club": ["النادي", ["الملهى"]],
    "common.rating": ["التصنيف", ["التقدير", "الراتب"]],
    "tabs.tiebreaks": ["كسر التعادل", ["الشوط الفاصل", "الفواصل", "ربطات العنق"]],
    "tournamentType.ROUND_ROBIN": ["نظام الدوري", ["روبن", "المستديرة"]],
    "tournamentType.KNOCKOUT": ["خروج المغلوب", ["الضربة القاضية"]],
    "pairing.teamEditor.bye": ["استراحة", ["وداع", "جولة حرة"]],
    "online.chat.arbiter": ["حكم", ["محكم", "أربيتر"]],
    "reports.crosstable": ["الجدول المتقاطع", ["العبور", "الطاولة المتقاطعة"]],
  },
  hy: {
    "common.round": ["Տուր", ["Կլոր", "Ռաունդ"]],
    "common.board": ["Տախտակ", ["Վարչություն", "Խորհուրդ"]],
    "common.white": ["Սպիտակ", ["Ճերմակ"]],
    "common.black": ["Սեւ", ["Մութ"]],
    "player.draw": ["Ոչ ոքի", ["Նկարել", "Գծել"]],
    "pairing.pairings": ["Զույգեր", ["Զուգավորում", "Կապակցումներ"]],
    "standings.standings": ["Մրցաշարային աղյուսակ", ["Կանգառներ", "Դիրքեր"]],
    "common.club": ["Ակումբ", ["Մահակ"]],
    "common.rating": ["Վարկանիշ", ["Գնահատական"]],
    "tabs.tiebreaks": ["Թայբրեյքեր", ["Tiebreaks", "Կապեր"]],
    "tournamentType.ROUND_ROBIN": ["Շրջանաձև մրցաշար", ["Round Robin", "Կլոր ռոբին"]],
    "tournamentType.KNOCKOUT": ["Նոկաուտ", ["Նոկաուտի հարված"]],
    "pairing.teamEditor.bye": ["Ազատ տուր", ["Ցտեսություն", "Հրաժեշտ"]],
    "online.chat.arbiter": ["Արբիտր", ["Դատավոր"]],
    "reports.crosstable": ["Խաչաձև աղյուսակ", ["Խաչասեղան"]],
  },
  az: {
    "common.round": ["Tur", ["Qeydiyyat", "Dəyirmi", "Raund"]],
    "common.board": ["Lövhə", ["Şura", "Taxta"]],
    "common.white": ["Ağ", ["Axtar"]],
    "common.black": ["Qara", ["Qızıl"]],
    "player.draw": ["Heç-heçə", ["Draw", "Çəkmək"]],
    "pairing.pairings": ["Cütləşmələr", ["Qeydiyyat", "Cütlüklər"]],
    "standings.standings": ["Turnir cədvəli", ["Daxil ol", "Dayanıqlar"]],
    "common.club": ["Klub", ["Bakı"]],
    "common.rating": ["Reytinq", ["Rating", "Qiymət"]],
    "tabs.tiebreaks": ["Əlavə göstəricilər", ["Qalereya", "Tiebreaks"]],
    "tournamentType.ROUND_ROBIN": ["Dairəvi sistem", ["Qalereya", "Round Robin"]],
    "tournamentType.KNOCKOUT": ["Uduzan çıxır", ["Axtarış", "Nokaut"]],
    "pairing.teamEditor.bye": ["Oyunsuz tur", ["Sağol", "Əlvida", "Boş tur"]],
    "online.chat.arbiter": ["Hakim", ["Arbitraj", "Arbiter"]],
    "reports.crosstable": ["Çarpaz cədvəl", ["Qara", "Crosstable"]],
  },
  bs: {
    "common.round": ["Kolo", ["Okrugli", "Runda"]],
    "common.board": ["Tabla", ["Odbor"]],
    "common.white": ["Bijeli", ["Bijela"]],
    "common.black": ["Crni", ["Crna"]],
    "player.draw": ["Remi", ["Crtanje", "Izvlačenje"]],
    "pairing.pairings": ["Parovi", ["Uparivanja"]],
    "standings.standings": ["Tabela", ["Stajanje", "Pozicije"]],
    "common.club": ["Klub", ["Palica"]],
    "common.rating": ["Rejting", ["Ocjena"]],
    "tabs.tiebreaks": ["Dodatni kriteriji", ["Tiebreak", "Taj-brejk"]],
    "tournamentType.ROUND_ROBIN": ["Kružni sistem", ["Round Robin", "Okrugli"]],
    "tournamentType.KNOCKOUT": ["Nokaut", ["Knockout"]],
    "pairing.teamEditor.bye": ["Slobodan", ["Zbogom", "Ćao", "Pozdrav"]],
    "online.chat.arbiter": ["Sudija", ["Arbitar", "Arbiter"]],
    "reports.crosstable": ["Ukrštena tabela", ["Crosstable", "Unakrsna"]],
  },
  bg: {
    "common.round": ["Кръг", ["Кръгъл", "Кръгла", "Рунд"]],
    "common.board": ["Дъска", ["Борд", "Съвет"]],
    "common.white": ["Бели", ["Бял", "Бяло"]],
    "common.black": ["Черни", ["Черен", "Черно"]],
    "player.draw": ["Реми", ["Изчертаване", "Рисуване", "Теглене"]],
    "pairing.pairings": ["Двойки", ["Чифтосване", "Чифтове"]],
    "standings.standings": ["Класиране", ["Стоянки", "Позиции"]],
    "common.club": ["Клуб", ["Бухалка", "Тояга"]],
    "common.rating": ["Рейтинг", ["Оценка", "Класация"]],
    "tabs.tiebreaks": ["Допълнителни показатели", ["Вратовръзки", "Тайбрекове"]],
    "tournamentType.ROUND_ROBIN": ["Кръгова система", ["Робин", "Кръгла"]],
    "tournamentType.KNOCKOUT": ["Нокаут", ["Елиминация", "Нокдаун"]],
    "pairing.teamEditor.bye": ["Почивка", ["Чао", "Довиждане", "Сбогом"]],
    "online.chat.arbiter": ["Арбитър", ["Съдия", "Рефер"]],
    "reports.crosstable": ["Кръстосана таблица", ["Кръстосана маса", "маса"]],
  },
  ca: {
    "common.round": ["Ronda", ["Rodó", "Arrodoniment"]],
    "common.board": ["Tauler", ["Junta", "Placa"]],
    "common.white": ["Blanques", ["Blanc"]],
    "common.black": ["Negres", ["Negra"]],
    "player.draw": ["Taules", ["Dibuixa", "Empat"]],
    "pairing.pairings": ["Aparellaments", ["Parelles", "Emparellaments"]],
    "standings.standings": ["Classificació", ["Peus", "Rànquing"]],
    "common.club": ["Club", ["Bastó"]],
    "common.rating": ["Puntuació", ["Valoració", "Qualificació"]],
    "tabs.tiebreaks": ["Desempats", ["Corbata", "Llaços"]],
    "tournamentType.ROUND_ROBIN": ["Lliga", ["Round Robin", "Robin"]],
    "tournamentType.KNOCKOUT": ["Eliminatòria", ["Tocout", "Nocaut"]],
    "pairing.teamEditor.bye": ["Descans", ["Adéu"]],
    "online.chat.arbiter": ["Àrbitre", ["Arbitador", "Arbiter"]],
    "reports.crosstable": ["Taula creuada", ["Crosstable", "Taula de creus"]],
  },
  zh: {
    "common.round": ["轮次", ["圆", "回合"]],
    "common.board": ["台次", ["董事会", "委员会"]],
    "common.white": ["白方", ["白色"]],
    "common.black": ["黑方", ["黑色"]],
    "player.draw": ["和棋", ["绘制", "画"]],
    "pairing.pairings": ["配对", ["对齐", "交配"]],
    "standings.standings": ["排名", ["常务", "站立"]],
    "common.club": ["俱乐部", ["夜总会"]],
    "common.rating": ["等级分", ["评级", "评分"]],
    "tabs.tiebreaks": ["破同分", ["解锁", "断线"]],
    "tournamentType.ROUND_ROBIN": ["循环赛", ["罗宾", "圆形"]],
    "tournamentType.KNOCKOUT": ["淘汰赛", ["击倒"]],
    "pairing.teamEditor.bye": ["轮空", ["再见", "告别"]],
    "online.chat.arbiter": ["裁判", ["仲裁员", "仲裁"]],
    "reports.crosstable": ["交叉表", ["交叉桌", "十字"]],
  },
  hr: {
    "common.round": ["Kolo", ["Okrugli", "Krug"]],
    "common.board": ["Ploča", ["Odbor", "Daska"]],
    "common.white": ["Bijeli", ["Bijela"]],
    "common.black": ["Crni", ["Crna"]],
    "player.draw": ["Remi", ["Crtanje", "Izvlačenje"]],
    "pairing.pairings": ["Parovi", ["Uparivanja", "Sparivanja"]],
    "standings.standings": ["Poredak", ["Stajanje", "Položaji"]],
    "common.club": ["Klub", ["Palica"]],
    "common.rating": ["Rejting", ["Ocjena"]],
    "tabs.tiebreaks": ["Dodatni kriteriji", ["Tiebreak", "Izjednačenje"]],
    "tournamentType.ROUND_ROBIN": ["Kružni sustav", ["Round Robin", "Okrugli"]],
    "tournamentType.KNOCKOUT": ["Nokaut", ["Knockout"]],
    "pairing.teamEditor.bye": ["Slobodan", ["Zbogom", "Doviđenja", "Pozdrav"]],
    "online.chat.arbiter": ["Sudac", ["Arbitar", "Arbiter"]],
    "reports.crosstable": ["Križna tablica", ["Crosstable", "Unakrsna"]],
  },
  cs: {
    "common.round": ["Kolo", ["Kulaté", "Kruh"]],
    "common.board": ["Šachovnice", ["Rada", "Deska"]],
    "common.white": ["Bílý", ["Bílá barva", "White"]],
    "common.black": ["Černý", ["Černá barva", "Black"]],
    "player.draw": ["Remíza", ["Kreslit", "Kresba"]],
    "pairing.pairings": ["Párování", ["Páry", "Dvojice"]],
    "standings.standings": ["Pořadí", ["Postavení", "Stání"]],
    "common.club": ["Klub", ["Club", "Spolek"]],
    "common.rating": ["Rating", ["Hodnocení"]],
    "tabs.tiebreaks": ["Pomocné hodnocení", ["přestávky", "Tiebreak"]],
    "tournamentType.ROUND_ROBIN": ["Každý s každým", ["Round Robin", "Kulatý"]],
    "tournamentType.KNOCKOUT": ["Vyřazovací systém", ["Knockout", "K.O."]],
    "pairing.teamEditor.bye": ["Volno", ["Ahoj", "Sbohem"]],
    "online.chat.arbiter": ["Rozhodčí", ["Arbitr", "Soudce"]],
    "reports.crosstable": ["Křížová tabulka", ["Crosstable", "Kříženec"]],
  },
  da: {
    "common.round": ["Runde", ["Rundt"]],
    "common.board": ["Bræt", ["Bestyrelse", "Bord"]],
    "common.white": ["Hvid"],
    "common.black": ["Sort"],
    "player.draw": ["Remis", ["Tegne", "Uafgjort", "Lodtrækning"]],
    "pairing.pairings": ["Parringer", ["Dele", "Pladser", "Bairings"]],
    "standings.standings": ["Stilling", ["Standings", "Standarder"]],
    "common.club": ["Klub", ["Club"]],
    "common.rating": ["Rating", ["Vurdering", "Bedømmelse"]],
    "tabs.tiebreaks": ["Tiebreaks", ["Tiepauser", "Særskillelse"]],
    "tournamentType.ROUND_ROBIN": ["Alle-mod-alle", ["Round Robin"]],
    "tournamentType.KNOCKOUT": ["Knockout"],
    "pairing.teamEditor.bye": ["Oversidder", ["Farvel"]],
    "online.chat.arbiter": ["Dommer", ["Arbiter", "Mægler"]],
    "reports.crosstable": ["Krydstabel", ["Crossstable"]],
  },
  fi: {
    "common.round": ["Kierros", ["Pyöreä"]],
    "common.board": ["Pöytä", ["Hallitus", "Lauta"]],
    "common.white": ["Valkoinen"],
    "common.black": ["Musta", ["Mustat"]],
    "player.draw": ["Tasapeli", ["Piirrä"]],
    "pairing.pairings": ["Parit", ["Paritus", "Parittelu"]],
    "standings.standings": ["Sijoitukset", ["Seisokit"]],
    "common.club": ["Seura", ["Klubi"]],
    "common.rating": ["Vahvuusluku", ["Arvostelu", "Luokitus"]],
    "tabs.tiebreaks": ["Tasapisteratkaisut", ["Solmiot"]],
    "tournamentType.ROUND_ROBIN": ["Kaikki kaikkia vastaan", ["Round Robin", "Pyöreä"]],
    "tournamentType.KNOCKOUT": ["Pudotusturnaus", ["Tyrmäys"]],
    "pairing.teamEditor.bye": ["Vapaakierros", ["Heippa", "Hyvästi"]],
    "online.chat.arbiter": ["Tuomari", ["Sovittelija", "Välimies"]],
    "reports.crosstable": ["Ristitaulukko", ["Ristikkäistaulukko"]],
  },
  el: {
    "common.round": ["Γύρος", ["Στρόγγυλο", "Στρογγυλό"]],
    "common.board": ["Σκακιέρα", ["Πίνακας", "Σανίδα", "Διοικητικό Συμβούλιο"]],
    "common.white": ["Λευκά", ["Λευκό", "Άσπρο"]],
    "common.black": ["Μαύρα", ["Μαύρο"]],
    "player.draw": ["Ισοπαλία", ["Σχεδίαση", "Κλήρωση"]],
    "pairing.pairings": ["Ζευγαρώματα", ["Ζυγοί", "Ζευγάρια"]],
    "standings.standings": ["Κατάταξη", ["Διαστάσεις", "Θέσεις"]],
    "common.club": ["Σύλλογος", ["Κλαμπ", "Ρόπαλο"]],
    "common.rating": ["Αξιολόγηση", ["Βαθμολογία", "Ρέιτινγκ"]],
    "tabs.tiebreaks": ["Κριτήρια ισοβαθμίας", ["Ραπάνια", "Τάι μπρέικ"]],
    "tournamentType.ROUND_ROBIN": ["Κυκλικό σύστημα", ["Γύρος Robin", "Round Robin"]],
    "tournamentType.KNOCKOUT": ["Νοκ-άουτ", ["Knockout", "Νοκ άουτ"]],
    "pairing.teamEditor.bye": ["Ρεπό", ["Αντίο"]],
    "online.chat.arbiter": ["Διαιτητής", ["Κριτής"]],
    "reports.crosstable": ["Σταυρωτός πίνακας", ["Crosstable", "Σταυρωτό τραπέζι"]],
  },
  id: {
    "common.round": ["Babak", ["Bulat", "Putaran", "Ronde"]],
    "common.board": ["Papan", ["Dewan", "Papan tulis"]],
    "common.white": ["Putih", ["Kulit putih"]],
    "common.black": ["Hitam", ["Kulit hitam"]],
    "player.draw": ["Remis", ["Gambar", "Menggambar", "Seri"]],
    "pairing.pairings": ["Pasangan", ["Pairings", "Perkawinan"]],
    "standings.standings": ["Klasemen", ["Standing", "Berdiri"]],
    "common.club": ["Klub", ["Tongkat", "Pemukul"]],
    "common.rating": ["Rating", ["Peringkat", "Penilaian"]],
    "tabs.tiebreaks": ["Tiebreak", ["Tiebreaks", "Pemecah"]],
    "tournamentType.ROUND_ROBIN": ["Round Robin", ["Bulat", "Putaran"]],
    "tournamentType.KNOCKOUT": ["Sistem Gugur", ["Knockout", "KO"]],
    "pairing.teamEditor.bye": ["Bye", ["Selamat tinggal", "Sampai jumpa"]],
    "online.chat.arbiter": ["Wasit", ["Arbiter", "Penengah", "Hakim"]],
    "reports.crosstable": ["Tabel Silang", ["Crosstable", "Salib"]],
  },
  it: {
    "common.round": ["Turno", ["Round", "Rotondo", "Giro"]],
    "common.board": ["Scacchiera", ["Tavola", "Consiglio", "Bordo"]],
    "common.white": ["Bianco", ["White"]],
    "common.black": ["Nero", ["Black"]],
    "player.draw": ["Patta", ["Disegno", "Pareggio"]],
    "pairing.pairings": ["Abbinamenti", ["Accoppiamenti", "Coppie"]],
    "standings.standings": ["Classifica", ["In piedi", "Standings"]],
    "common.club": ["Club"],
    "common.rating": ["Rating", ["Valutazione"]],
    "tabs.tiebreaks": ["Spareggi", ["Tiebreak", "Spareggio dei pareggi"]],
    "tournamentType.ROUND_ROBIN": ["Girone all'italiana", ["Round Robin", "Robin tondo"]],
    "tournamentType.KNOCKOUT": ["Eliminazione diretta", ["Knockout", "Ad eliminazione"]],
    "pairing.teamEditor.bye": ["Turno di riposo", ["Ciao", "Addio"]],
    "online.chat.arbiter": ["Arbitro", ["Arbiter"]],
    "reports.crosstable": ["Tabella incrociata", ["Crosstable", "Tavolo incrociato"]],
  },
  ja: {
    "common.round": ["ラウンド", ["円形", "丸"]],
    "common.board": ["ボード", ["理事会", "取締役会"]],
    "common.white": ["白", ["ホワイト"]],
    "common.black": ["黒", ["ブラック"]],
    "player.draw": ["引き分け", ["描画", "ドロー"]],
    "pairing.pairings": ["ペアリング", ["交配"]],
    "standings.standings": ["順位表", ["スタンディング", "立ち"]],
    "common.club": ["クラブ", ["ナイトクラブ"]],
    "common.rating": ["レーティング", ["評価", "格付け"]],
    "tabs.tiebreaks": ["タイブレーク", ["ティブレイクス", "潮流"]],
    "tournamentType.ROUND_ROBIN": ["総当たり戦", ["ラウンドロビン"]],
    "tournamentType.KNOCKOUT": ["ノックアウト", ["撃退"]],
    "pairing.teamEditor.bye": ["バイ", ["さようなら", "バイエ"]],
    "online.chat.arbiter": ["アービター", ["仲裁人", "仲裁"]],
    "reports.crosstable": ["クロステーブル", ["十字テーブル", "交差表"]],
  },
  mk: {
    "common.round": ["Коло", ["Тркалезна", "Круг", "Рунда"]],
    "common.board": ["Табла", ["Одбор", "Даска"]],
    "common.white": ["Бели", ["Бело", "Белото"]],
    "common.black": ["Црни", ["Црното", "Црно"]],
    "player.draw": ["Реми", ["Нацртај", "Цртање"]],
    "pairing.pairings": ["Парови", ["Спарување", "Спарувања"]],
    "standings.standings": ["Пласман", ["Позиции", "Табела на стоење"]],
    "common.club": ["Клуб", ["Палка", "Стап"]],
    "common.rating": ["Рејтинг", ["Оцена", "Оценка"]],
    "tabs.tiebreaks": ["Дополнителни критериуми", ["Тајбрејкови", "Вратоврски"]],
    "tournamentType.ROUND_ROBIN": ["Кружен систем", ["Круг Робин", "Робин"]],
    "tournamentType.KNOCKOUT": ["Нокаут", ["Нокдаун", "Елиминација"]],
    "pairing.teamEditor.bye": ["Слободен", ["Чао", "Збогум"]],
    "online.chat.arbiter": ["Арбитер", ["Судија", "Арбитар"]],
    "reports.crosstable": ["Вкрстена табела", ["Вкрстена маса", "маса"]],
  },
  lt: {
    "common.round": ["Turas", ["Apskritimas", "Apvalus"]],
    "common.board": ["Lenta", ["Valdyba", "Lentelė"]],
    "common.white": ["Baltieji", ["Balta", "Baltas"]],
    "common.black": ["Juodieji", ["Juoda", "Juodas"]],
    "player.draw": ["Lygiosios", ["Lygiuoti", "Piešti", "Traukti"]],
    "pairing.pairings": ["Poros", ["Porai", "Porūšiai"]],
    "standings.standings": ["Turnyrinė lentelė", ["Nustatymai", "Stovai", "Stovėjimas"]],
    "common.club": ["Klubas", ["Lazda", "Kuoka"]],
    "common.rating": ["Reitingas", ["Įvertinimas"]],
    "tabs.tiebreaks": ["Papildomi rodikliai", ["Tietrūkimai", "Tiebreak"]],
    "tournamentType.ROUND_ROBIN": ["Ratų turnyras", ["Round Robin", "Apvalus"]],
    "tournamentType.KNOCKOUT": ["Atkrintamosios varžybos", ["Nokautas", "Knockout"]],
    "pairing.teamEditor.bye": ["Laisvas turas", ["Iki", "Sudie", "Viso gero"]],
    "online.chat.arbiter": ["Teisėjas", ["Arbiter", "Arbitražas"]],
    "reports.crosstable": ["Kryžminė lentelė", ["Kryžminis"]],
  },
  nl: {
    "common.round": ["Ronde", ["Rondje"]],
    "common.board": ["Bord", ["Bestuur"]],
    "common.white": ["Wit"],
    "common.black": ["Zwart"],
    "player.draw": ["Remise", ["Tekenen", "Gelijkspel"]],
    "pairing.pairings": ["Paringen", ["Koppelingen", "Paar"]],
    "standings.standings": ["Stand", ["Statieven", "Standings"]],
    "common.club": ["Club"],
    "common.rating": ["Rating", ["Waardering", "Beoordeling"]],
    "tabs.tiebreaks": ["Tiebreaks"],
    "tournamentType.ROUND_ROBIN": ["Round-robin", ["Ronde Robin"]],
    "tournamentType.KNOCKOUT": ["Knock-out", ["Knockout"]],
    "pairing.teamEditor.bye": ["Bye", ["Tot ziens", "Dag"]],
    "online.chat.arbiter": ["Arbiter", ["Scheidsrechter"]],
    "reports.crosstable": ["Kruistabel", ["Kruisbaar", "Kruistafel"]],
  },
  pl: {
    "common.round": ["Runda", ["Okrągły", "Okrągłe"]],
    "common.board": ["Szachownica", ["Zarząd", "Deska"]],
    "common.white": ["Białe", ["Biały", "Biel"]],
    "common.black": ["Czarne", ["Czarny", "Czerń"]],
    "player.draw": ["Remis", ["Rysuj", "Rysunek", "Losowanie"]],
    "pairing.pairings": ["Kojarzenia", ["Parowanie", "Parowania"]],
    "standings.standings": ["Klasyfikacja", ["Stoisko", "Stojaki", "Opisy"]],
    "common.club": ["Klub", ["Pałka", "Kij"]],
    "common.rating": ["Ranking", ["Ocena", "Oceny"]],
    "tabs.tiebreaks": ["Punktacja pomocnicza", ["Pęcherzyki", "Tiebreaks"]],
    "tournamentType.ROUND_ROBIN": ["Turniej kołowy", ["Round Robin", "Okrągły"]],
    "tournamentType.KNOCKOUT": ["System pucharowy", ["Nokaut", "Knockout"]],
    "pairing.teamEditor.bye": ["Pauza", ["Cześć", "Do widzenia"]],
    "online.chat.arbiter": ["Sędzia", ["Arbiter", "Arbitr"]],
    "reports.crosstable": ["Tabela krzyżowa", ["Krzyżówka", "Crosstable"]],
  },
  pt: {
    "common.round": ["Rodada", ["Redondo", "Ronda"]],
    "common.board": ["Tabuleiro", ["Conselho", "Placa"]],
    "common.white": ["Brancas", ["Branco"]],
    "common.black": ["Pretas", ["Preto", "Negras"]],
    "player.draw": ["Empate", ["Desenhar", "Sorteio"]],
    "pairing.pairings": ["Emparelhamentos", ["Pareamentos", "Acasalamentos"]],
    "standings.standings": ["Classificação", ["Posições", "Em pé"]],
    "common.club": ["Clube", ["Taco", "Bastão"]],
    "common.rating": ["Rating", ["Avaliação", "Classificação"]],
    "tabs.tiebreaks": ["Desempates", ["Tie-breaks", "Gravatas"]],
    "tournamentType.ROUND_ROBIN": ["Todos contra todos", ["Round Robin", "Rodízio"]],
    "tournamentType.KNOCKOUT": ["Eliminatório", ["Nocaute", "Knockout"]],
    "pairing.teamEditor.bye": ["Folga", ["Adeus", "Tchau"]],
    "online.chat.arbiter": ["Árbitro", ["Juiz", "Arbitrador"]],
    "reports.crosstable": ["Tabela cruzada", ["Tabela cruzada de cruz", "Crosstable"]],
  },
  ru: {
    "common.round": ["Тур", ["Круглый", "Раунд"]],
    "common.board": ["Доска", ["Совет"]],
    "common.white": ["Белые", ["Белый"]],
    "common.black": ["Чёрные", ["Черный"]],
    "player.draw": ["Ничья", ["рисовать", "Рисовать"]],
    "pairing.pairings": ["Жеребьёвка", ["Спаривание", "Пары"]],
    "standings.standings": ["Турнирная таблица", ["Стоянки", "Позиции"]],
    "common.club": ["Клуб", ["Клубы"]],
    "common.rating": ["Рейтинг", ["Оценка"]],
    "tabs.tiebreaks": ["Дополнительные показатели", ["Разломы", "Тай-брейки"]],
    "tournamentType.ROUND_ROBIN": ["Круговая система", ["Круглый Робин", "Робин"]],
    "tournamentType.KNOCKOUT": ["Нокаут", ["Выбивание", "Ликвидация"]],
    "pairing.teamEditor.bye": ["Пропуск тура", ["Пока", "Прощай"]],
    "online.chat.arbiter": ["Арбитр", ["Арбитор", "Судья"]],
    "reports.crosstable": ["Кросс-таблица", ["Перекрестный", "Перекрёстная"]],
  },
  sr: {
    "common.round": ["Коло", ["Роунд", "Круг"]],
    "common.board": ["Табла", ["Одбор", "Боард"]],
    "common.white": ["Бели", ["Бела"]],
    "common.black": ["Црни", ["Црна"]],
    "player.draw": ["Реми", ["Драв", "Цртање", "Извлачење"]],
    "pairing.pairings": ["Парови", ["Паирингс", "Упаривања"]],
    "standings.standings": ["Табела", ["Стандингс", "Стајање"]],
    "common.club": ["Клуб", ["Цлуб", "Палица"]],
    "common.rating": ["Рејтинг", ["Ратинг", "Оцена"]],
    "tabs.tiebreaks": ["Додатни критеријуми", ["Тиебреак", "Тајбрејк"]],
    "tournamentType.ROUND_ROBIN": ["Кружни систем", ["Роунд Робин"]],
    "tournamentType.KNOCKOUT": ["Нокаут", ["Кноцкоут"]],
    "pairing.teamEditor.bye": ["Слободан", ["Збогом", "Ћао", "Бие"]],
    "online.chat.arbiter": ["Судија", ["Арбитар", "Арбитер"]],
    "reports.crosstable": ["Укрштена табела", ["Цросстабле", "Унакрсна"]],
  },
  sk: {
    "common.round": ["Kolo", ["Okrúhle", "Kruh"]],
    "common.board": ["Šachovnica", ["Doska", "Rada"]],
    "common.white": ["Biely", ["Biela", "White"]],
    "common.black": ["Čierny", ["Čierna", "Black"]],
    "player.draw": ["Remíza", ["Kresliť", "Kresba"]],
    "pairing.pairings": ["Párovanie", ["Páry", "Dvojice"]],
    "standings.standings": ["Poradie", ["Stojany", "Postavenie"]],
    "common.club": ["Klub", ["Club", "Spolok"]],
    "common.rating": ["Rating", ["Hodnotenie"]],
    "tabs.tiebreaks": ["Pomocné hodnotenie", ["Priečne rezy", "kravaty"]],
    "tournamentType.ROUND_ROBIN": ["Každý s každým", ["Round Robin", "Okrúhly"]],
    "tournamentType.KNOCKOUT": ["Vyraďovací systém", ["Knockout", "K.O."]],
    "pairing.teamEditor.bye": ["Voľno", ["Zbohom", "Dovidenia"]],
    "online.chat.arbiter": ["Rozhodca", ["Arbiter", "Sudca"]],
    "reports.crosstable": ["Krížová tabuľka", ["Crosstable", "Kríženec"]],
  },
  sv: {
    "common.round": ["Rond", ["Runda", "Omgång"]],
    "common.board": ["Bord", ["Styrelse", "Bräde"]],
    "common.white": ["Vit", ["Vitt"]],
    "common.black": ["Svart", ["Svarta"]],
    "player.draw": ["Remi", ["Rita", "Oavgjort"]],
    "pairing.pairings": ["Lottning", ["Parningar", "Parning"]],
    "standings.standings": ["Ställning", ["Stående"]],
    "common.club": ["Klubb", ["Klubba"]],
    "common.rating": ["Rating", ["Betyg"]],
    "tabs.tiebreaks": ["Särskiljning", ["Tiebreaks", "Oavgjorda"]],
    "tournamentType.ROUND_ROBIN": ["Alla mot alla", ["Round Robin", "Rundrobin"]],
    "tournamentType.KNOCKOUT": ["Utslagsturnering", ["Knockout"]],
    "pairing.teamEditor.bye": ["Frirond", ["Hejdå", "Köpa"]],
    "online.chat.arbiter": ["Domare", ["Arbiter", "Skiljedomare"]],
    "reports.crosstable": ["Korstabell", ["Korsbord", "Tvärbord"]],
  },
  tr: {
    "common.round": ["Tur", ["Yuvarlak"]],
    "common.board": ["Masa", ["Yönetim Kurulu", "Pano"]],
    "common.white": ["Beyaz", ["Ak"]],
    "common.black": ["Siyah", ["Kara"]],
    "player.draw": ["Beraberlik", ["Çizim", "Çizmek"]],
    "pairing.pairings": ["Eşlendirmeler", ["Çiftlikler", "Çiftleşmeler"]],
    "standings.standings": ["Puan Tablosu", ["Ayaklar", "Ayakta"]],
    "common.club": ["Kulüp", ["Gece kulübü"]],
    "common.rating": ["Kuvvet Puanı", ["Derecelendirme", "Değerlendirme"]],
    "tabs.tiebreaks": ["Eşitlik Bozma", ["Kravatlar", "Bağlar"]],
    "tournamentType.ROUND_ROBIN": ["Lig Usulü", ["Yuvarlak Robin"]],
    "tournamentType.KNOCKOUT": ["Eleme Sistemi", ["Nakavt"]],
    "pairing.teamEditor.bye": ["Bay", ["Hoşça kal", "Güle güle"]],
    "online.chat.arbiter": ["Hakem", ["Arbiter", "Hakemlik"]],
    "reports.crosstable": ["Çapraz Tablo", ["Haçlı", "Çapraz Masa"]],
  },
  uk: {
    "common.round": ["Тур", ["Круглий", "Раунд"]],
    "common.board": ["Дошка", ["Рада", "Плата"]],
    "common.white": ["Білі", ["Білий"]],
    "common.black": ["Чорні", ["Чорний"]],
    "player.draw": ["Нічия", ["Малювати", "Мапа"]],
    "pairing.pairings": ["Жеребкування", ["Пірсінги", "Спарювання"]],
    "standings.standings": ["Турнірна таблиця", ["Підставки", "Стенди"]],
    "common.club": ["Клуб", ["Клуби"]],
    "common.rating": ["Рейтинг", ["Оцінка"]],
    "tabs.tiebreaks": ["Додаткові показники", ["Плеймейт", "Стяжки"]],
    "tournamentType.ROUND_ROBIN": ["Колова система", ["Круглий Робін", "Робін"]],
    "tournamentType.KNOCKOUT": ["Нокаут", ["Кнокаут", "Вибивання"]],
    "pairing.teamEditor.bye": ["Пропуск туру", ["До побачення", "Прощання"]],
    "online.chat.arbiter": ["Арбітр", ["Арбітор", "Суддя"]],
    "reports.crosstable": ["Крос-таблиця", ["Розклад", "Перехресний"]],
  },
  vi: {
    "common.round": ["Vòng", ["Tròn", "Hiệp"]],
    "common.board": ["Bàn", ["Hội đồng", "Ban"]],
    "common.white": ["Trắng", ["Trắng tinh"]],
    "common.black": ["Đen", ["Màu đen"]],
    "player.draw": ["Hòa", ["Vẽ", "Rút"]],
    "pairing.pairings": ["Cặp đấu", ["Ghép đôi", "Giao phối"]],
    "standings.standings": ["Bảng xếp hạng", ["Đứng", "Thứ hạng đứng"]],
    "common.club": ["Câu lạc bộ", ["Gậy", "Câu lạc bộ đêm"]],
    "common.rating": ["Hệ số", ["Đánh giá", "Xếp hạng"]],
    "tabs.tiebreaks": ["Hệ số phụ", ["Hòa vỡ", "Phá vỡ"]],
    "tournamentType.ROUND_ROBIN": ["Vòng tròn", ["Robin"]],
    "tournamentType.KNOCKOUT": ["Loại trực tiếp", ["Nốc ao", "Hạ gục"]],
    "pairing.teamEditor.bye": ["Miễn đấu", ["Tạm biệt", "Chào"]],
    "online.chat.arbiter": ["Trọng tài", ["Arbiter", "Quan tòa", "Luật sư"]],
    "reports.crosstable": ["Bảng chéo", ["Chữ thập", "Bảng chữ thập"]],
  },
};

const en = load("en");

describe("glossary terms in the right sense", () => {
  for (const locale of locales) {
    describe(`${locale}.json`, () => {
      const bundle = load(locale);

      it("pinned labels equal the glossary term", () => {
        const off = PINNED_KEYS.filter((key) => bundle.get(key) !== GLOSSARY[locale][key][0]).map(
          (key) => `${key}: "${bundle.get(key)}" (glossary: "${GLOSSARY[locale][key][0]}")`,
        );
        expect(off).toEqual([]);
      });

      it("labels with the same English source avoid the wrong-sense words", () => {
        const bad: string[] = [];
        for (const pinned of PINNED_KEYS) {
          const wrong = GLOSSARY[locale][pinned][1] ?? [];
          if (wrong.length === 0) continue;
          const source = en.get(pinned);
          for (const [key, value] of en) {
            if (value !== source) continue;
            const translated = (bundle.get(key) ?? "").toLocaleLowerCase(locale);
            for (const word of wrong) {
              if (translated.includes(word.toLocaleLowerCase(locale))) bad.push(`${key}: "${bundle.get(key)}" contains "${word}"`);
            }
          }
        }
        expect(bad).toEqual([]);
      });
    });
  }

  it("no wrong-sense word is part of its own glossary term", () => {
    const clash: string[] = [];
    for (const locale of locales) {
      for (const key of PINNED_KEYS) {
        const [term, wrong = []] = GLOSSARY[locale][key];
        for (const word of wrong) {
          if (term.toLocaleLowerCase(locale).includes(word.toLocaleLowerCase(locale))) clash.push(`${locale} ${key}: ${word}`);
        }
      }
    }
    expect(clash).toEqual([]);
  });
});

/** Every argument name of a message, at any depth (inside plural / select branches and tags too). */
function argumentNames(elements: MessageFormatElement[], names = new Set<string>()): Set<string> {
  for (const el of elements) {
    if (el.type === TYPE.argument || el.type === TYPE.number || el.type === TYPE.date || el.type === TYPE.time) {
      names.add(el.value);
    } else if (el.type === TYPE.select || el.type === TYPE.plural) {
      names.add(el.value);
      for (const option of Object.values(el.options)) argumentNames(option.value, names);
    } else if (el.type === TYPE.tag) {
      argumentNames(el.children, names);
    }
  }
  return names;
}

describe("ICU arguments match en.json at every depth", () => {
  // translations.test.ts compares top-level placeholders only; an argument
  // inside a plural branch, or one a stray apostrophe turned into literal
  // text ('{name}' is an ICU escape), slipped through.
  const enArgs = new Map(
    [...en].map(([key, value]) => [key, [...argumentNames(parse(value))].sort().join(",")]),
  );
  for (const locale of locales.filter((l) => l !== "en")) {
    it(`${locale}.json`, () => {
      const bundle = load(locale);
      const off: string[] = [];
      for (const [key, value] of bundle) {
        const args = [...argumentNames(parse(value))].sort().join(",");
        if (args !== enArgs.get(key)) off.push(`${key}: en {${enArgs.get(key)}}, ${locale} {${args}}`);
      }
      expect(off).toEqual([]);
    });
  }
});
