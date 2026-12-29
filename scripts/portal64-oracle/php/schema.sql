-- The part of Portal64's league schema the driven code reads (OpenPairing's
-- own reconstruction from the queries in pairing.php, tabellensortierung.php,
-- ergebnis/anzeigeCommand/svw/Tabelle.php, the result observers and
-- mannschaftFactory.php / turnier.php (squad, late-entry window, relegation); Portal64
-- ships no schema). Only the columns those queries name; types chosen so
-- mysqli returns the strings the PHP code compares ("1.0", "0.5", "H").
CREATE TABLE IF NOT EXISTS Mannschaft (
  MFTID INT PRIMARY KEY,
  TID INT NOT NULL,
  MName VARCHAR(80) NOT NULL,
  MNr VARCHAR(10) NOT NULL,
  Los INT NOT NULL,
  bis DATE NULL,
  VKZ VARCHAR(10) NOT NULL,
  Pfad VARCHAR(80) NULL
);
CREATE TABLE IF NOT EXISTS Spieltag (
  STID INT PRIMARY KEY,
  TID INT NOT NULL,
  Rundennr INT NOT NULL,
  Spieltag DATETIME NULL
);
CREATE TABLE IF NOT EXISTS Turnier (
  TID INT PRIMARY KEY,
  AnzStammspieler INT NOT NULL
);
CREATE TABLE IF NOT EXISTS Begegnung (
  BID INT PRIMARY KEY,
  STID INT NOT NULL,
  isKampflos TINYINT NOT NULL DEFAULT 0,
  ErgAnzeige VARCHAR(20) NULL,
  BemerkungStaffel TEXT NULL
);
CREATE TABLE IF NOT EXISTS Gegner (
  GID INT PRIMARY KEY,
  BID INT NOT NULL,
  MFTID INT NOT NULL,
  Punkte DECIMAL(4,1) NULL,
  Heim CHAR(1) NOT NULL
);
CREATE TABLE IF NOT EXISTS Spiel (
  SPID INT PRIMARY KEY,
  BID INT NOT NULL,
  ErgAnzID INT NOT NULL,
  WertAnzID INT NULL
);
CREATE TABLE IF NOT EXISTS Einzelergebnis (
  EEID INT PRIMARY KEY,
  SPID INT NOT NULL,
  MFTID INT NOT NULL,
  person INT NULL,
  Brettnr INT NOT NULL,
  EErg DECIMAL(2,1) NULL,
  Elobase CHAR(1) NULL
);
CREATE TABLE IF NOT EXISTS Kader (
  MFTID INT NOT NULL,
  person INT NOT NULL,
  Brettnr INT NOT NULL
);
CREATE TABLE IF NOT EXISTS Gastspieler (
  person INT NOT NULL,
  VKZ VARCHAR(10) NOT NULL,
  Saison INT NOT NULL
);
