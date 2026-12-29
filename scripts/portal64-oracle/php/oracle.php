<?php
/**
 * Portal64 oracle driver (docs/plans/team-leagues-diff-findings.md,
 * "Portal64 oracle"). OpenPairing's own code: it loads Portal64's classes
 * read-only from $PORTAL64_INCLUDES at run time (no Portal64 source is
 * copied into OpenPairing), feeds them the cases of a JSON document on stdin
 * and writes their answers as JSON on stdout.
 *
 *   php oracle.php pairing   < {"cases":[{"id","teams","mode"}]}
 *   php oracle.php marker    < {"cases":[{"id","groups":[sizes],"up","down"}]}
 *   php oracle.php standings < {"seasons":[season], "configs":[config]}
 *   php oracle.php lineup    < {"cases":[lineup case]}
 *   php oracle.php squad     < {"cases":[{"id","boards","kader":[person|null]}]}
 *   php oracle.php window    < {"cases":[{"id","rounds":[{"round","offsetHours"|null}]}]}
 *   php oracle.php relegation < {"cases":[{"id","maxDown","leagues":[{"id","teams","extra"}]}]}
 *
 * `standings`, `lineup`, `squad`, `window` and `relegation` need a MariaDB reachable as $ORACLE_DB_HOST
 * (scripts/portal64-oracle/run.ts starts one); `pairing` and `marker` do not.
 * The shapes are documented in ../README.md.
 */

define('_portal64', 1);
error_reporting(E_ALL);
ini_set('display_errors', 'stderr');

$P64 = rtrim(getenv('PORTAL64_INCLUDES') ?: '/p/portal64/includes', '/');
$HERE = __DIR__;

// Portal64 code is PHP 5 era and raises notices (undefined index, …) on its
// normal path. They are counted and reported on stderr, never fatal; a
// failed SQL query is (see debuggerLog in stubs.php).
$GLOBALS['oracleNotices'] = array();
set_error_handler(function ($no, $msg, $file, $line) {
  $key = basename($file) . ':' . $line . ' ' . $msg;
  $GLOBALS['oracleNotices'][$key] = (isset($GLOBALS['oracleNotices'][$key]) ? $GLOBALS['oracleNotices'][$key] : 0) + 1;
  return true;
});

$command = isset($argv[1]) ? $argv[1] : '';
$input = json_decode(stream_get_contents(STDIN), true);
if (!is_array($input)) {
  fwrite(STDERR, "oracle: stdin is not a JSON object\n");
  exit(2);
}

// The relegation oracle runs Portal64's own `turnier` class (stubs.php then defines no stub).
if ($command === 'relegation') define('ORACLE_REAL_TURNIER', 1);
require $HERE . '/stubs.php';

function p64($path) {
  global $P64;
  require_once $P64 . '/' . $path;
}

/** The pairing / marker oracles never touch a database: a database that is never connected. */
function useNoDatabase() {
  eval('class database { private static $i = null; public static function getInstance() { if (self::$i === null) self::$i = new database(); return self::$i; } }');
}

/** Portal64's own database class, connected to the oracle's MariaDB through the configuration stub. */
function useRealDatabase() {
  global $HERE;
  $cfg = configuration::getInstance();
  $cfg->values = array(
    'db_host' => getenv('ORACLE_DB_HOST') ?: 'p64db',
    'db_user' => 'root',
    'db_password' => '',
    'db_database' => 'portal64',
    // readQuotes() reads basedir/config/<kunde>/dbstructure.xml (an empty
    // field list) instead of scanning five production databases.
    'basedir' => $HERE . '/basedir',
    'kunde' => 'oracle',
    'startMarkierungAufsteiger' => 2000,
  );
  p64('database.php');
}

/** Our own connection for loading the case data (Portal64's class only reads). */
function oracleLink() {
  static $link = null;
  if ($link !== null) return $link;
  $host = getenv('ORACLE_DB_HOST') ?: 'p64db';
  $link = mysqli_connect($host, 'root', '', 'portal64');
  if (!$link) {
    fwrite(STDERR, "oracle: cannot connect to $host\n");
    exit(3);
  }
  mysqli_set_charset($link, 'latin1');
  global $HERE;
  $schema = preg_replace('/^--.*$/m', '', file_get_contents($HERE . '/schema.sql'));
  foreach (explode(';', $schema) as $stmt) {
    if (trim($stmt) !== '') q(trim($stmt));
  }
  return $link;
}

function q($sql) {
  $link = oracleLink();
  if (!mysqli_query($link, $sql)) {
    fwrite(STDERR, "oracle: setup query failed: " . mysqli_error($link) . "\n$sql\n");
    exit(4);
  }
}

function insertRows($table, $columns, $rows) {
  if (count($rows) === 0) return;
  foreach (array_chunk($rows, 500) as $chunk) {
    $values = array();
    foreach ($chunk as $row) {
      $values[] = '(' . implode(',', array_map(function ($v) {
        if ($v === null) return 'NULL';
        if (is_int($v) || is_float($v)) return (string) $v;
        return "'" . mysqli_real_escape_string(oracleLink(), $v) . "'";
      }, $row)) . ')';
    }
    q("INSERT INTO $table (" . implode(',', $columns) . ") VALUES " . implode(',', $values));
  }
}

function failOnBrokenQueries($context) {
  if (count(debuggerLog::$failedQueries) > 0) {
    fwrite(STDERR, "oracle: Portal64 query failed in $context:\n" . implode("\n", debuggerLog::$failedQueries) . "\n");
    exit(5);
  }
}

function emit($out) {
  $notices = $GLOBALS['oracleNotices'];
  if (count($notices) > 0) {
    fwrite(STDERR, "oracle: " . array_sum($notices) . " PHP notices/warnings from Portal64 code (" . count($notices) . " distinct)\n");
    if (getenv('ORACLE_VERBOSE')) foreach ($notices as $k => $n) fwrite(STDERR, "  $n× $k\n");
  }
  echo json_encode($out, JSON_PRESERVE_ZERO_FRACTION | JSON_UNESCAPED_SLASHES), "\n";
}

// ------------------------------------------------------------------ pairing

/**
 * pairing.php: the pairing table of `teams` draw numbers ("Los") under the
 * mode bit flags `mode`, read back through getRound(1..getNumberOfRounds()).
 */
function runPairing($input) {
  useNoDatabase();
  p64('pairing.php');
  $out = array();
  foreach ($input['cases'] as $case) {
    $t = new turnier(array('teamCount' => $case['teams'], 'mode' => $case['mode']));
    $p = new pairing($t);
    $n = $p->getNumberOfRounds();
    $rounds = array();
    for ($r = 1; $r <= $n; $r++) {
      $round = $p->getRound($r);
      $rounds[] = is_array($round) ? array_values($round) : null;
    }
    $out[] = array('id' => $case['id'], 'numberOfRounds' => $n, 'doubleRound' => $p->isDoppelrundig(), 'rounds' => $rounds);
  }
  return array('cases' => $out);
}

// ------------------------------------------------------------------- marker

/**
 * tabellenmarker::mark: promotion / relegation marks of a final table. The
 * table's `rang` / `wdh` (shared place, position inside it) are written the
 * way platzvergabe() of svw/Tabelle.php writes them, from the sizes of the
 * groups of teams level on every sort key.
 */
function runMarker($input) {
  useNoDatabase();
  p64('tabellenmarker.php');
  $out = array();
  foreach ($input['cases'] as $case) {
    $tab = array();
    $pos = 0;
    foreach ($case['groups'] as $size) {
      $rang = $pos + 1;
      for ($w = 0; $w < $size; $w++) {
        $tab[] = array('rang' => $rang, 'wdh' => $w, 'css' => '');
        $pos++;
      }
    }
    $marked = tabellenmarker::mark($tab, $case['up'], $case['down']);
    $rows = array();
    foreach ($marked as $row) {
      $rows[] = array('rang' => $row['rang'], 'marks' => array_values(array_filter(explode(' ', trim($row['css'])))));
    }
    $out[] = array('id' => $case['id'], 'rows' => $rows);
  }
  return array('cases' => $out);
}

// ---------------------------------------------------------------- standings

/**
 * ErgebnisAnzeige (the board outcomes) as Portal64's result entry reads it:
 * id → board points home / away, the DWZ code ("Elobase") per side, and
 * whether the outcome is a forfeit. The ids are the ones meldung.php's
 * switch statements name (1 = ½:½, 2 = 1:0, 3 = 0:1, 4 = +:-, 5 = -:+,
 * 6 = -:-); the table's rows are not shipped with Portal64 and are
 * reconstructed from those statements (README, "Stubs").
 */
function ergebnisAnzeige() {
  return array(
    1 => array('ErgAnzID' => '1', 'Anzeige' => '½:½', 'PunkteHeim' => '0.5', 'PunkteGast' => '0.5', 'ElobaseHeim' => 'R', 'ElobaseGast' => 'R', 'kampflos' => '0'),
    2 => array('ErgAnzID' => '2', 'Anzeige' => '1:0', 'PunkteHeim' => '1.0', 'PunkteGast' => '0.0', 'ElobaseHeim' => '1', 'ElobaseGast' => '0', 'kampflos' => '0'),
    3 => array('ErgAnzID' => '3', 'Anzeige' => '0:1', 'PunkteHeim' => '0.0', 'PunkteGast' => '1.0', 'ElobaseHeim' => '0', 'ElobaseGast' => '1', 'kampflos' => '0'),
    4 => array('ErgAnzID' => '4', 'Anzeige' => '+:-', 'PunkteHeim' => '1.0', 'PunkteGast' => '0.0', 'ElobaseHeim' => '+', 'ElobaseGast' => '-', 'kampflos' => '1'),
    5 => array('ErgAnzID' => '5', 'Anzeige' => '-:+', 'PunkteHeim' => '0.0', 'PunkteGast' => '1.0', 'ElobaseHeim' => '-', 'ElobaseGast' => '+', 'kampflos' => '1'),
    6 => array('ErgAnzID' => '6', 'Anzeige' => '-:-', 'PunkteHeim' => '0.0', 'PunkteGast' => '0.0', 'ElobaseHeim' => '-', 'ElobaseGast' => '-', 'kampflos' => '1'),
  );
}

/**
 * One board code of the season JSON → the ErgAnzID and which seats are
 * staffed: 1 / 0 / = played; + / - forfeit with both players named; x both
 * forfeited; > / < the away / home seat left empty (the present player wins);
 * _ both seats empty (-:-).
 */
function boardCode($c) {
  switch ($c) {
    case '1': return array(2, true, true);
    case '0': return array(3, true, true);
    case '=': return array(1, true, true);
    case '+': return array(4, true, true);
    case '-': return array(5, true, true);
    case 'x': return array(6, true, true);
    case '>': return array(4, true, false);
    case '<': return array(5, false, true);
    case '_': return array(6, false, false);
  }
  fwrite(STDERR, "oracle: unknown board code '$c'\n");
  exit(6);
}

/** A report object without its constructor (which reads a whole match from the database). */
function bareMeldung() {
  $ref = new ReflectionClass('ergebnis_meldung');
  return $ref->newInstanceWithoutConstructor();
}

function mftid($team) { return 100 + $team; }

/**
 * Writes the season into the oracle's tables the way Portal64's result entry
 * (ergebnis_meldung::speichernErgebnis, default branch) stores a match: one
 * Begegnung, two Gegner rows with the summed board points, one Spiel and two
 * Einzelergebnis rows per board; Begegnung.isKampflos is Portal64's own
 * isSpielKampflos() of the boards.
 */
function loadSeason($season) {
  foreach (array('Mannschaft', 'Spieltag', 'Begegnung', 'Gegner', 'Spiel', 'Einzelergebnis', 'Kader', 'Gastspieler') as $t) q("TRUNCATE TABLE $t");
  $erg = ergebnisAnzeige();
  $withdrawn = isset($season['withdrawn']) ? $season['withdrawn'] : array();
  $teams = array();
  for ($i = 1; $i <= $season['teams']; $i++) {
    $teams[] = array(mftid($i), 1, 'T', (string) $i, $i, in_array($i, $withdrawn) ? '2024-01-01' : null, 'C' . $i, '1');
  }
  insertRows('Mannschaft', array('MFTID', 'TID', 'MName', 'MNr', 'Los', 'bis', 'VKZ', 'Pfad'), $teams);
  $spieltage = array();
  $begegnungen = array();
  $gegner = array();
  $spiele = array();
  $einzel = array();
  $bid = 0;
  $spid = 0;
  foreach ($season['rounds'] as $round) {
    $spieltage[] = array($round['round'], 1, $round['round'], null);
    foreach ($round['matches'] as $m) {
      if ($m['away'] === null || $m['boards'] === null) continue;
      $bid++;
      $boards = str_split($m['boards']);
      $meldung = bareMeldung();
      $meldung->einzelergebnisse = array();
      $sumH = 0.0;
      $sumG = 0.0;
      foreach ($boards as $k => $c) {
        list($id, $homeSeat, $awaySeat) = boardCode($c);
        $meldung->einzelergebnisse[] = array('ErgAnzID' => $id);
        $spid++;
        $spiele[] = array($spid, $bid, $id, null);
        $sumH += (float) $erg[$id]['PunkteHeim'];
        $sumG += (float) $erg[$id]['PunkteGast'];
        $einzel[] = array(2 * $spid - 1, $spid, mftid($m['home']), $homeSeat ? mftid($m['home']) * 100 + $k + 1 : null, $k + 1, $erg[$id]['PunkteHeim'], $erg[$id]['ElobaseHeim']);
        $einzel[] = array(2 * $spid, $spid, mftid($m['away']), $awaySeat ? mftid($m['away']) * 100 + $k + 1 : null, $k + 1, $erg[$id]['PunkteGast'], $erg[$id]['ElobaseGast']);
      }
      $begegnungen[] = array($bid, $round['round'], $meldung->isSpielKampflos(), $sumH . ':' . $sumG);
      $gegner[] = array(2 * $bid - 1, $bid, mftid($m['home']), $sumH, 'H');
      $gegner[] = array(2 * $bid, $bid, mftid($m['away']), $sumG, 'G');
    }
  }
  insertRows('Spieltag', array('STID', 'TID', 'Rundennr', 'Spieltag'), $spieltage);
  insertRows('Begegnung', array('BID', 'STID', 'isKampflos', 'ErgAnzeige'), $begegnungen);
  insertRows('Gegner', array('GID', 'BID', 'MFTID', 'Punkte', 'Heim'), $gegner);
  insertRows('Spiel', array('SPID', 'BID', 'ErgAnzID', 'WertAnzID'), $spiele);
  insertRows('Einzelergebnis', array('EEID', 'SPID', 'MFTID', 'person', 'Brettnr', 'EErg', 'Elobase'), $einzel);
}

/** getTeams() of the stub tournament: the rows Portal64 reads from Mannschaft, Extra = the penalties. */
function seasonTeams($season) {
  $penalties = array();
  foreach (isset($season['penalties']) ? $season['penalties'] : array() as $p) $penalties[$p['team']] = $p;
  $rows = array();
  for ($i = 1; $i <= $season['teams']; $i++) {
    $extra = array();
    if (isset($penalties[$i])) {
      if (!empty($penalties[$i]['mp'])) $extra['strafenMP'] = (string) $penalties[$i]['mp'];
      if (!empty($penalties[$i]['bp'])) $extra['strafenBP'] = (string) $penalties[$i]['bp'];
    }
    $rows[$i] = array(
      'MFTID' => (string) mftid($i), 'VKZ' => 'C' . $i, 'MName' => 'T', 'MNr' => (string) $i,
      'MName_full' => 'T ' . $i, 'Los' => (string) $i, 'Pfad' => '1', 'Extra' => serialize($extra),
      'zurueckgezogen' => in_array($i, isset($season['withdrawn']) ? $season['withdrawn'] : array()) ? '1' : '0',
    );
  }
  return $rows;
}

function num($s) {
  if ($s === null || $s === '') return null;
  return (float) str_replace(',', '.', (string) $s);
}

/**
 * svw/Tabelle.php → execute(): the final table of the season under one sort
 * configuration (`config.extra`: Portal64's Turnier.Extra — tabellenberechnung
 * "andere" with sort1..5, or a preset such as "svw1"). `extra` = 99 (the
 * table after round 99) so the stored table is neither read nor written.
 * Wettbewerb 0 with up / down set runs the promotion / relegation marks and
 * the board-point deduction for won-by-forfeit matches (checkByes /
 * subtractPoints) exactly as a finished season does.
 */
function runStandings($input) {
  useRealDatabase();
  foreach (array('dataInterface.php', 'pairing.php', 'tabellensortierung.php', 'tabellenmarker.php', 'ergebnis/meldung.php', 'ergebnis/anzeigeCommandInterface.php', 'ergebnis/anzeigeCommand/svw/Tabelle.php') as $f) p64($f);
  oracleLink();
  $out = array();
  foreach ($input['seasons'] as $season) {
    loadSeason($season);
    $tables = array();
    foreach ($input['configs'] as $config) {
      $t = new turnier(array(
        'useDatabase' => true,
        'id' => 1,
        'teamCount' => $season['teams'],
        'boards' => $season['boards'],
        'mode' => $season['cycles'] == 2 ? 4 : 0,
        'extra' => $config['extra'],
        'teams' => seasonTeams($season),
        'wettbewerb' => 0,
        'up' => isset($season['up']) ? $season['up'] : 0,
        'down' => isset($season['down']) ? $season['down'] : 0,
      ));
      $p = new pairing($t);
      $cmd = new ergebnis_anzeigeCommand_svw_Tabelle();
      $tab = $cmd->execute($t, $p, 99);
      failOnBrokenQueries('season ' . $season['id'] . ' / ' . $config['name']);
      $rows = array();
      foreach ($tab as $row) {
        $rows[] = array(
          'team' => (int) $row['Los'],
          'rank' => (int) $row['rang'],
          'mp' => num($row['MP']),
          'bp' => num($row['BP']),
          'bu' => isset($row['Bu']) ? num($row['Bu']) : null,
          'buS' => isset($row['BuS']) ? num($row['BuS']) : null,
          'so' => isset($row['So']) ? num($row['So']) : null,
          'wins' => (int) $row['SI'],
          'played' => (int) $row['Spiele'],
          'withdrawn' => $row['zurueckgezogen'] == 1,
          'marks' => array_values(array_filter(explode(' ', trim($row['css'])), function ($c) { return $c !== '' && $c !== 'zurueckgezogen'; })),
          'deduction' => num($row['subtractPoints']),
        );
      }
      $tables[$config['name']] = $rows;
    }
    $out[] = array('id' => $season['id'], 'tables' => $tables);
  }
  return array('seasons' => $out);
}

// ------------------------------------------------------------------- lineup

/**
 * The result-report observers (ergebnis/observer/*.php) on one reported
 * match. The report (ergebnis_meldung) is built without its constructor —
 * which would read the match, both squads and the outcome table from the
 * database — and given those directly: the boards (person1 / person2 =
 * home / away player, null = seat left empty, ErgAnzID), both squads
 * (kaderHeim / kaderGast: person + squad rank "Brettnr"; the case's `kader`
 * when it carries one, a club list made per-team) and the outcome
 * table. Guest players and earlier forfeits are rows in the oracle's
 * Kader / Gastspieler / Einzelergebnis tables, which the two observers that
 * count them query. Each observer runs alone, so its violations are its own.
 */
function runLineup($input) {
  useRealDatabase();
  p64('dataInterface.php');
  p64('ergebnis/meldung.php');
  $observers = array(
    'boardOrder' => 'isReihenfolgeKorrekt',
    'tooHigh' => 'isNiemandZuHoch',
    'emptyNotLast' => 'isEntfaelltZuletzt',
    'emptyNotForfeit' => 'isEntfaelltKampflos',
    'duplicate' => 'isSpielerDoppelt',
    'duplicateBoards' => 'breakOnDoppeleinsatz',
    'guestQuota' => 'anzahlGastspieler',
    'forfeitCap' => 'anzahlKampflose',
  );
  foreach ($observers as $file) p64("ergebnis/observer/$file.php");
  oracleLink();
  $erg = ergebnisAnzeige();
  $out = array();
  foreach ($input['cases'] as $case) {
    foreach (array('Kader', 'Gastspieler', 'Einzelergebnis', 'Spiel') as $t) q("TRUNCATE TABLE $t");
    $home = 1001;
    $away = 1002;
    $kader = array('home' => array(), 'away' => array());
    $kaderRows = array();
    $guests = array();
    foreach (array('home' => $home, 'away' => $away) as $side => $mftid) {
      // The team's Kader: the case's `kader` (a club list made per-team by
      // the generator), else the squad itself with Brettnr = rank.
      $rows = array();
      if (isset($case['kader'])) {
        foreach ($case['kader'][$side] as $k) $rows[] = array($k['person'], $k['brettnr']);
      } else {
        foreach ($case['squads'][$side] as $s) $rows[] = array($s['person'], $s['rank']);
      }
      foreach ($rows as $r) {
        $kader[$side][] = array('person' => (string) $r[0], 'Brettnr' => (string) $r[1], 'Vorname' => 'P', 'Nachname' => (string) $r[0]);
        $kaderRows[] = array($mftid, $r[0], $r[1]);
      }
      // The Gastspieler rows: from the guest flags, or — `guestRows` — given
      // row by row (another club's or last season's row, a row stored twice).
      if (isset($case['guestRows'])) {
        foreach ($case['guestRows'] as $g) {
          if ($g['side'] !== $side) continue;
          $guests[] = array($g['person'], $g['club'] === 'own' ? ($side === 'home' ? 'H1' : 'G1') : 'X9', $g['season'] === 'current' ? 2024 : 2023);
        }
      } else {
        foreach ($case['squads'][$side] as $s) {
          if (!empty($s['guest'])) $guests[] = array($s['person'], $side === 'home' ? 'H1' : 'G1', 2024);
        }
      }
    }
    insertRows('Kader', array('MFTID', 'person', 'Brettnr'), $kaderRows);
    insertRows('Gastspieler', array('person', 'VKZ', 'Saison'), $guests);
    // Earlier results of a player for the team, the rows anzahlKampflose
    // counts: by default forfeit losses ("-") against a third team (MFTID
    // 2000 + n); `elobase` another outcome ("+", "1", "0", "R"), `opponent`
    // "current" a game against today's opponent (the first leg).
    $spid = 0;
    $eeid = 0;
    $history = array();
    $other = array('-' => array('+', '1.0', '0.0'), '+' => array('-', '0.0', '1.0'), '1' => array('0', '0.0', '1.0'), '0' => array('1', '1.0', '0.0'), 'R' => array('R', '0.5', '0.5'));
    foreach (isset($case['earlierForfeits']) ? $case['earlierForfeits'] : array() as $f) {
      $elobase = isset($f['elobase']) ? $f['elobase'] : '-';
      for ($n = 0; $n < $f['count']; $n++) {
        $spid++;
        $mftid = $f['side'] === 'home' ? $home : $away;
        $opponent = isset($f['opponent']) && $f['opponent'] === 'current' ? ($f['side'] === 'home' ? $away : $home) : 2000 + $n;
        $history[] = array(++$eeid, $spid, $mftid, $f['person'], 1, $other[$elobase][2], $elobase);
        $history[] = array(++$eeid, $spid, $opponent, null, 1, $other[$elobase][1], $other[$elobase][0]);
      }
    }
    insertRows('Einzelergebnis', array('EEID', 'SPID', 'MFTID', 'person', 'Brettnr', 'EErg', 'Elobase'), $history);

    $t = new turnier(array(
      'useDatabase' => true,
      'boards' => count($case['boards']),
      'gastspieler' => isset($case['guestQuota']) ? $case['guestQuota'] : 0,
      'extra' => array('maxByes' => isset($case['forfeitCap']) ? $case['forfeitCap'] : 99),
      'wettbewerb' => 0,
      'tSaison' => 2024,
    ));
    $violations = array();
    foreach ($observers as $key => $file) {
      $m = bareMeldung();
      $m->db = database::getInstance();
      $m->turnier = $t;
      $m->team1 = new oracle_team($home, 'H1');
      $m->team2 = new oracle_team($away, 'G1');
      $m->kaderHeim = $kader['home'];
      $m->kaderGast = $kader['away'];
      $m->spielAusgang = array_values($erg);
      $m->spielAusgangCopy = $erg;
      $m->setKonsistenz(true);
      $m->einzelergebnisse = array();
      foreach ($case['boards'] as $i => $b) {
        $m->einzelergebnisse[$i] = array(
          'Brettnr' => $i + 1,
          'person1' => $b['home'] === null ? null : (string) $b['home'],
          'person2' => $b['away'] === null ? null : (string) $b['away'],
          'ErgAnzID' => (string) $b['result'],
          'WertAnzID' => '',
        );
      }
      $class = "ergebnis_observer_$file";
      $observer = new $class();
      $observer->update($m);
      failOnBrokenQueries('lineup ' . $case['id'] . ' / ' . $file);
      $ref = new ReflectionProperty('dataInterface', 'problemFeld');
      $ref->setAccessible(true);
      $problems = $ref->getValue($m);
      $consistent = $m->isKonsistent();
      foreach (is_array($problems) ? $problems : array() as $msg) {
        $violations[] = describeViolation($key, $msg);
      }
      if (!$consistent && (!is_array($problems) || count($problems) === 0)) $violations[] = array('rule' => $key, 'side' => null, 'board' => null);
    }
    $out[] = array('id' => $case['id'], 'violations' => $violations);
  }
  return array('cases' => $out);
}

/**
 * An observer's message as structured data (rule, side, board): the side
 * from its "Heim…" / "Gast…" prefix, the board from "Brett N" / "Brettern:
 * N,M"; for tooHigh the rank it names ("gemeldet an: N", empty = none →
 * null), for guestQuota and forfeitCap the count it names ("(N)"). The
 * message text itself is not kept.
 */
function describeViolation($rule, $msg) {
  $side = null;
  if (stripos($msg, 'Heimmannschaft') !== false) $side = 'home';
  elseif (stripos($msg, 'Gastmannschaft') !== false) $side = 'away';
  $board = null;
  if (preg_match('/Brett (\d+)/', $msg, $mm)) $board = (int) $mm[1];
  elseif (preg_match('/Brettern: ([\d,]+)/', $msg, $mm)) $board = array_map('intval', explode(',', $mm[1]));
  $v = array('rule' => $rule, 'side' => $side, 'board' => $board);
  if ($rule === 'tooHigh' && preg_match('/gemeldet an: (\d*)\)/', $msg, $mm)) $v['rank'] = $mm[1] === '' ? null : (int) $mm[1];
  if (($rule === 'guestQuota' || $rule === 'forfeitCap') && preg_match('/\((\d+)\)/', $msg, $mm)) $v['count'] = (int) $mm[1];
  return $v;
}


// -------------------------------------------------------------------- squad

/** Set a protected property of a Portal64 object made without its constructor. */
function setDataProperty($obj, $name, $value) {
  $p = new ReflectionProperty('dataInterface', $name);
  $p->setAccessible(true);
  $p->setValue($obj, $value);
}

/** A mannschaftFactory without its constructor (which reads the team from the database). */
function bareMannschaft($tid) {
  $m = (new ReflectionClass('mannschaftFactory'))->newInstanceWithoutConstructor();
  setDataProperty($m, 'daten', array('TID' => $tid));
  $m->db = database::getInstance();
  return $m;
}

/**
 * mannschaftFactory::isKaderKonsistent: a team's squad (Kader) as the club's
 * form posts it — one person per place in board order, null = an empty
 * place — against Turnier.AnzStammspieler (the league's boards, read from
 * the Turnier table by Portal64's own query). The problems it names are
 * reduced to codes: `duplicate` ("gleicher Spieler mehrfach aufgestellt"),
 * `short` ("zu wenig Stammspieler").
 */
function runSquad($input) {
  useRealDatabase();
  p64('dataInterface.php');
  p64('mannschaftFactory.php');
  oracleLink();
  $out = array();
  foreach ($input['cases'] as $case) {
    q('TRUNCATE TABLE Turnier');
    insertRows('Turnier', array('TID', 'AnzStammspieler'), array(array(1, $case['boards'])));
    $m = bareMannschaft(1);
    $kader = array();
    foreach ($case['kader'] as $i => $person) $kader[] = array('KID' => '', 'person' => $person === null ? '' : (string) $person, 'Brettnr' => $i + 1);
    $m->kader = $kader;
    $ok = $m->isKaderKonsistent();
    failOnBrokenQueries('squad ' . $case['id']);
    $ref = new ReflectionProperty('dataInterface', 'problemFeld');
    $ref->setAccessible(true);
    $problems = array();
    if (!$ok) {
      $text = (string) $ref->getValue($m);
      if (strpos($text, 'mehrfach') !== false) $problems[] = 'duplicate';
      if (strpos($text, 'zu wenig') !== false) $problems[] = 'short';
    }
    $out[] = array('id' => $case['id'], 'ok' => (bool) $ok, 'problems' => $problems);
  }
  return array('cases' => $out);
}

// ------------------------------------------------------------------- window

/**
 * mannschaftFactory::isNachmeldungInTime: may a club still enter a player
 * (Nachmeldung)? Portal64 counts the league's match days (Spieltag rows)
 * after NOW() and refuses with fewer than three — by `header()` + `exit`,
 * which ends the process. So each case runs in its own PHP process
 * (`window-case`), and its match days are written relative to the database's
 * clock (`offsetHours` after NOW(); null = a round without a match day, no
 * Spieltag row), the clock Portal64's query reads.
 */
function runWindow($input) {
  global $HERE;
  $out = array();
  foreach ($input['cases'] as $case) {
    $proc = proc_open(
      PHP_BINARY . ' ' . escapeshellarg($HERE . '/oracle.php') . ' window-case',
      array(0 => array('pipe', 'r'), 1 => array('pipe', 'w'), 2 => array('pipe', 'w')),
      $pipes
    );
    fwrite($pipes[0], json_encode($case));
    fclose($pipes[0]);
    $stdout = stream_get_contents($pipes[1]);
    $stderr = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    $code = proc_close($proc);
    $line = json_decode(trim($stdout), true);
    if ($code !== 0 || !is_array($line)) {
      fwrite(STDERR, "oracle: window case {$case['id']} failed ($code): $stdout $stderr\n");
      exit(7);
    }
    $out[] = array('id' => $case['id'], 'open' => $line['open'], 'future' => $line['future']);
  }
  return array('cases' => $out);
}

function runWindowCase($case) {
  global $auth;
  useRealDatabase();
  p64('dataInterface.php');
  p64('mannschaftFactory.php');
  oracleLink();
  q('TRUNCATE TABLE Spieltag');
  $stid = 0;
  foreach ($case['rounds'] as $r) {
    if ($r['offsetHours'] === null) continue;
    $stid++;
    q('INSERT INTO Spieltag (STID, TID, Rundennr, Spieltag) VALUES (' . $stid . ', 1, ' . intval($r['round']) . ', DATE_ADD(NOW(), INTERVAL ' . intval($r['offsetHours']) . ' HOUR))');
  }
  $auth = new oracle_auth();
  $_SESSION = array();
  $GLOBALS['windowDone'] = false;
  $count = function () {
    $r = database::getInstance()->qa('SELECT COUNT(STID) as Anz from Spieltag where Spieltag>NOW() AND TID=1');
    return intval($r['Anz']);
  };
  // A refusal ends the process inside Portal64 (header() + exit): answer from the shutdown hook.
  register_shutdown_function(function () use ($count) {
    if ($GLOBALS['windowDone']) return;
    if (!isset($_SESSION['error']['error_msg'])) {
      fwrite(STDERR, "oracle: window case ended without a refusal\n");
      exit(8);
    }
    echo json_encode(array('open' => false, 'future' => $count())), "\n";
  });
  $m = bareMannschaft(1);
  $m->isNachmeldungInTime();
  failOnBrokenQueries('window ' . $case['id']);
  $GLOBALS['windowDone'] = true;
  echo json_encode(array('open' => true, 'future' => $count())), "\n";
}

// --------------------------------------------------------------- relegation

/**
 * turnier::getAnzAbsteiger (Portal64's own `turnier` class, not the stub): how
 * many teams go down from a league. Its inputs are the league's `Extra`
 * (cntUp, cntUpFirm, cntDown, cntDownFirm, cntSize — written by the case),
 * the number of teams (its own query on Mannschaft, withdrawn teams
 * included: rows written here) and downFromUpper() — the teams coming down
 * from the league above, which Portal64 computes from the organisation tree
 * and the upper league's table. That method keeps its result in
 * `_downFromUpper`; the oracle sets it to each value 0..maxDown in turn, so the
 * golden holds the answer for every number of teams coming down and the test
 * reads it at the number OpenPairing's planner relegates from above.
 */
function runRelegation($input) {
  useRealDatabase();
  p64('dataInterface.php');
  p64('turnier.php');
  oracleLink();
  $out = array();
  foreach ($input['cases'] as $case) {
    $leagues = array();
    foreach ($case['leagues'] as $league) {
      q('TRUNCATE TABLE Mannschaft');
      $rows = array();
      for ($i = 1; $i <= $league['teams']; $i++) $rows[] = array(100 + $i, 1, 'T', (string) $i, $i, null, 'C' . $i, '1');
      insertRows('Mannschaft', array('MFTID', 'TID', 'MName', 'MNr', 'Los', 'bis', 'VKZ', 'Pfad'), $rows);
      $values = array();
      for ($down = 0; $down <= $case['maxDown']; $down++) {
        $t = (new ReflectionClass('turnier'))->newInstanceWithoutConstructor();
        $t->id = 1;
        setDataProperty($t, 'idFeld', 'TID');
        setDataProperty($t, 'schonInDB', true);
        setDataProperty($t, 'daten', array('TID' => 1, 'Extra' => serialize($league['extra'])));
        $t->db = database::getInstance();
        $t->_downFromUpper = $down;
        $values[] = (float) $t->getAnzAbsteiger(array('1'));
        failOnBrokenQueries('relegation ' . $case['id'] . ' / ' . $league['id']);
      }
      $leagues[$league['id']] = $values;
    }
    $out[] = array('id' => $case['id'], 'leagues' => $leagues);
  }
  return array('cases' => $out);
}

switch ($command) {
  case 'pairing': emit(runPairing($input)); break;
  case 'marker': emit(runMarker($input)); break;
  case 'standings': emit(runStandings($input)); break;
  case 'lineup': emit(runLineup($input)); break;
  case 'squad': emit(runSquad($input)); break;
  case 'window': emit(runWindow($input)); break;
  case 'window-case': runWindowCase($input); break;
  case 'relegation': emit(runRelegation($input)); break;
  default:
    fwrite(STDERR, "usage: php oracle.php <pairing|marker|standings|lineup|squad|window|relegation> < input.json\n");
    exit(2);
}
