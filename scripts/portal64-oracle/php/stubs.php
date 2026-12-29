<?php
/**
 * Stand-ins for the Portal64 classes the oracle does NOT load (OpenPairing's
 * own code, written for the oracle; see ../README.md, "Stubs").
 *
 * Portal64 reads everything through a `turnier` object (a row of its
 * `Turnier` table plus derived counts), a `configuration` singleton (its
 * configuration.ini, which holds live credentials and is never read here) and
 * a `debuggerLog`. Each stub returns exactly the value the real class would
 * return for the tournament described by the oracle's JSON input; every
 * method below is one the loaded Portal64 code calls on the code paths the
 * oracle drives.
 */

/** configuration::getInstance()->getConfigValue($key): the keys the driven code reads. */
class configuration {
  private static $instance = null;
  public $values = array();

  public static function getInstance($file = null) {
    if (self::$instance === null) self::$instance = new configuration();
    return self::$instance;
  }

  public function getConfigValue($key) {
    return array_key_exists($key, $this->values) ? $this->values[$key] : false;
  }
}

/**
 * debuggerLog::getInstance($file)->debug($level, $message). Portal64's
 * database class logs a failed query at 'debugLevelDBfailedQuery'; the oracle
 * turns that into a hard failure so a golden is never recorded from a query
 * the stub schema could not answer.
 */
class debuggerLog {
  private static $instance = null;
  public static $failedQueries = array();

  public static function getInstance($file = null) {
    if (self::$instance === null) self::$instance = new debuggerLog();
    return self::$instance;
  }

  public function debug($level, $message) {
    if ($level === 'debugLevelDBfailedQuery') self::$failedQueries[] = $message;
  }
}

/**
 * The tournament ("Staffel"). In Portal64 it is loaded from the `Turnier`
 * table; here its fields come from the oracle input:
 *   id, boards (AnzStammspieler), teamCount, extra (the serialized `Extra`
 *   column: tabellenberechnung, sort1..5, sortOrder1..5, mpSieg, …),
 *   teams (getTeams(): one row per team with Los, MFTID, VKZ, Pfad, Extra),
 *   up / down (getAnzAufsteiger / getAnzAbsteiger, which Portal64 derives
 *   from the league tree), wettbewerb, tSaison, gastspieler, brettertausch.
 * Not defined for the `relegation` oracle, which loads Portal64's own
 * `turnier` class (`turnier::getAnzAbsteiger`): the driver defines
 * ORACLE_REAL_TURNIER before it requires this file.
 */
if (!defined('ORACLE_REAL_TURNIER')) {
class turnier {
  public $db;
  public $extra = 0;
  public $_arrSort;
  public $_schweizerSystem = false;
  public $_BPFreilos = 0;
  public $cfg = array();

  public function __construct($cfg = array()) {
    $this->cfg = $cfg;
    if (isset($cfg['useDatabase']) && $cfg['useDatabase']) $this->db = database::getInstance();
  }

  private function v($key, $default = null) {
    return array_key_exists($key, $this->cfg) ? $this->cfg[$key] : $default;
  }

  public function getID() { return $this->v('id', 1); }
  /** Pairing mode (Turnier.MID): the bit flags of pairing.php. */
  public function getMID() { return $this->v('mode', 0); }
  /** COUNT(*) FROM Mannschaft WHERE TID = id (a string, as mysqli returns it). */
  public function getCountAllTeams() { return (string) $this->v('teamCount', 0); }
  /** Turnier.AnzStammspieler (a string, as mysqli returns it). */
  public function getAnzStammspieler() { return (string) $this->v('boards', 8); }
  public function getAnzErsatzspieler() { return (string) $this->v('substitutes', 0); }
  public function getAnzGastspieler() { return $this->v('gastspieler', 0); }
  public function getBrettertausch() { return $this->v('brettertausch', 0); }
  public function getWettbewerb() { return $this->v('wettbewerb', 0); }
  public function getTSaison() { return $this->v('tSaison', 2024); }
  public function getSaison() { return $this->v('tSaison', 2024); }
  public function isStichkampf() { return 0; }
  public function getStichkampfstaffel() { return null; }
  public function getOrganisation() { return '1'; }
  public function getAnzAufsteiger($pfad) { return $this->v('up', 0); }
  public function getAnzAbsteiger($pfad) { return $this->v('down', 0); }
  /** The last match day lies in the past: the season is over (subtractPoints runs). */
  public function getLastMatchday() { return '2000-01-01'; }
  public function getTeams() { return $this->v('teams', array()); }

  /** Turnier.Extra is a serialized array; getExtra() returns false for a missing key. */
  public function getExtra($key = null) {
    $extra = $this->v('extra', array());
    if (is_null($key)) return $extra;
    return isset($extra[$key]) ? $extra[$key] : false;
  }

  /** extra > 0 (a table "after round N") never reads or writes the stored table. */
  public function checkIfTableExists() { return false; }
  public function loadTable() { return array(); }
  public function saveTabelle($tabelle) { }
}
}

/**
 * `global $auth` of mannschaftFactory::isNachmeldungInTime: the signed-in
 * role, read only to pick the page a refusal redirects to.
 */
class oracle_auth {
  public function getRole() { return 'verein'; }
}

/** A team of a result report (team1 / team2 of ergebnis_meldung): its MFTID and club key. */
class oracle_team {
  private $id;
  private $vkz;
  public function __construct($id, $vkz) { $this->id = $id; $this->vkz = $vkz; }
  public function getID() { return $this->id; }
  public function getVKZ() { return $this->vkz; }
}
