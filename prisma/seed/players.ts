/**
 * Pool of realistic chess player data for seeding.
 * Deterministic — no randomness. Fixed array indexed by position.
 */

export interface SeedPlayer {
  name: string;
  title?: string;
  ratingNational: number;
  ratingInternational: number;
  federation: string;
  sex: string;
  club: string;
  birthYear: number;
  fideId?: string;
  nationalId?: string;
  email?: string;
}

export const PLAYER_POOL: SeedPlayer[] = [
  // Top GMs
  { name: "Maximilian Fischer", title: "GM", ratingNational: 2620, ratingInternational: 2645, federation: "GER", sex: "m", club: "SK Berlin", birthYear: 1990, fideId: "12345001", nationalId: "N001" },
  { name: "Stefan Gruber", title: "GM", ratingNational: 2580, ratingInternational: 2600, federation: "AUT", sex: "m", club: "SV Wien", birthYear: 1988, fideId: "12345002", nationalId: "N002" },
  { name: "Lucas Meier", title: "GM", ratingNational: 2550, ratingInternational: 2570, federation: "SUI", sex: "m", club: "SC Zürich", birthYear: 1992, fideId: "12345003", nationalId: "N003" },
  { name: "Antoine Dupont", title: "GM", ratingNational: 2530, ratingInternational: 2555, federation: "FRA", sex: "m", club: "CE Paris", birthYear: 1985, fideId: "12345004", nationalId: "N004" },

  // Strong IMs
  { name: "Thomas Bauer", title: "IM", ratingNational: 2480, ratingInternational: 2490, federation: "GER", sex: "m", club: "SC München", birthYear: 1995, fideId: "12345005", nationalId: "N005" },
  { name: "Jan Novák", title: "IM", ratingNational: 2460, ratingInternational: 2475, federation: "CZE", sex: "m", club: "SK Praha", birthYear: 1993, fideId: "12345006", nationalId: "N006" },
  { name: "Piotr Kowalski", title: "IM", ratingNational: 2440, ratingInternational: 2455, federation: "POL", sex: "m", club: "KS Kraków", birthYear: 1991, fideId: "12345007", nationalId: "N007" },
  { name: "Anna Kovács", title: "WGM", ratingNational: 2420, ratingInternational: 2430, federation: "HUN", sex: "w", club: "SE Budapest", birthYear: 1996, fideId: "12345008", nationalId: "N008" },

  // FMs
  { name: "David Schneider", title: "FM", ratingNational: 2380, ratingInternational: 2390, federation: "GER", sex: "m", club: "SK Hamburg", birthYear: 1998, fideId: "12345009", nationalId: "N009" },
  { name: "Erik van Dijk", title: "FM", ratingNational: 2360, ratingInternational: 2370, federation: "NED", sex: "m", club: "SC Amsterdam", birthYear: 1994, fideId: "12345010", nationalId: "N010" },
  { name: "Maria Petrova", title: "WIM", ratingNational: 2340, ratingInternational: 2350, federation: "BUL", sex: "w", club: "SK Sofia", birthYear: 1997, fideId: "12345011", nationalId: "N011" },
  { name: "Franz Huber", title: "FM", ratingNational: 2320, ratingInternational: 2330, federation: "AUT", sex: "m", club: "SV Graz", birthYear: 2000, fideId: "12345012", nationalId: "N012" },

  // CMs and strong club players
  { name: "Pierre Moreau", title: "CM", ratingNational: 2280, ratingInternational: 2290, federation: "FRA", sex: "m", club: "CE Lyon", birthYear: 1999, fideId: "12345013", nationalId: "N013" },
  { name: "Klaus Werner", title: "CM", ratingNational: 2260, ratingInternational: 2270, federation: "GER", sex: "m", club: "SK Köln", birthYear: 1987, fideId: "12345014", nationalId: "N014" },
  { name: "Sophie Lambert", title: "WFM", ratingNational: 2240, ratingInternational: 2250, federation: "FRA", sex: "w", club: "CE Marseille", birthYear: 2001, fideId: "12345015", nationalId: "N015" },
  { name: "Martin Hofer", title: "CM", ratingNational: 2220, ratingInternational: 2230, federation: "SUI", sex: "m", club: "SC Bern", birthYear: 1986, fideId: "12345016", nationalId: "N016" },

  // Strong club players (2100–2200)
  { name: "Robert Müller", ratingNational: 2200, ratingInternational: 2210, federation: "GER", sex: "m", club: "SK Frankfurt", birthYear: 2002, fideId: "12345017", nationalId: "N017" },
  { name: "Karel Procházka", ratingNational: 2180, ratingInternational: 2190, federation: "CZE", sex: "m", club: "SK Brno", birthYear: 1984, fideId: "12345018", nationalId: "N018" },
  { name: "Luisa Fernández", title: "WCM", ratingNational: 2160, ratingInternational: 2170, federation: "ESP", sex: "w", club: "CA Madrid", birthYear: 2003, fideId: "12345019", nationalId: "N019" },
  { name: "Hans Berger", ratingNational: 2140, ratingInternational: 2150, federation: "AUT", sex: "m", club: "SV Linz", birthYear: 1983, fideId: "12345020", nationalId: "N020" },

  // Mid-range players (1900–2100)
  { name: "Wolfgang Schmidt", ratingNational: 2100, ratingInternational: 2110, federation: "GER", sex: "m", club: "SK Dresden", birthYear: 2005, nationalId: "N021" },
  { name: "Christoph Lehner", ratingNational: 2080, ratingInternational: 2090, federation: "AUT", sex: "m", club: "SV Salzburg", birthYear: 1980, nationalId: "N022" },
  { name: "Elena Popescu", ratingNational: 2060, ratingInternational: 2070, federation: "ROU", sex: "w", club: "CS Bukarest", birthYear: 2004, nationalId: "N023" },
  { name: "Andreas Keller", ratingNational: 2040, ratingInternational: 2050, federation: "SUI", sex: "m", club: "SC Basel", birthYear: 1978, nationalId: "N024" },
  { name: "Tomáš Dvořák", ratingNational: 2020, ratingInternational: 2030, federation: "CZE", sex: "m", club: "SK Ostrava", birthYear: 2006, nationalId: "N025" },
  { name: "Günter Braun", ratingNational: 2000, ratingInternational: 2010, federation: "GER", sex: "m", club: "SK Leipzig", birthYear: 1975, nationalId: "N026" },
  { name: "Marco Rossi", ratingNational: 1980, ratingInternational: 1990, federation: "ITA", sex: "m", club: "SC Milano", birthYear: 2007, nationalId: "N027" },
  { name: "Philippe Blanc", ratingNational: 1960, ratingInternational: 1970, federation: "FRA", sex: "m", club: "CE Toulouse", birthYear: 1982, nationalId: "N028" },
  { name: "Viktor Szabó", ratingNational: 1940, ratingInternational: 1950, federation: "HUN", sex: "m", club: "SE Debrecen", birthYear: 2008, nationalId: "N029" },
  { name: "Michael Hoffmann", ratingNational: 1920, ratingInternational: 1930, federation: "GER", sex: "m", club: "SK Nürnberg", birthYear: 1976, nationalId: "N030" },

  // Club players (1700–1900)
  { name: "Peter Zimmermann", ratingNational: 1900, ratingInternational: 1910, federation: "GER", sex: "m", club: "SK Stuttgart", birthYear: 2009, nationalId: "N031" },
  { name: "Eva Weiss", ratingNational: 1880, ratingInternational: 1890, federation: "AUT", sex: "w", club: "SV Innsbruck", birthYear: 2003, nationalId: "N032" },
  { name: "Jakub Zieliński", ratingNational: 1860, ratingInternational: 1870, federation: "POL", sex: "m", club: "KS Wrocław", birthYear: 2010, nationalId: "N033" },
  { name: "Dieter Lang", ratingNational: 1840, ratingInternational: 1850, federation: "GER", sex: "m", club: "SK Dortmund", birthYear: 1970, nationalId: "N034" },
  { name: "Rainer Koch", ratingNational: 1820, ratingInternational: 1830, federation: "GER", sex: "m", club: "SK Bremen", birthYear: 2011, nationalId: "N035" },
  { name: "Sarah Weber", ratingNational: 1800, ratingInternational: 1810, federation: "SUI", sex: "w", club: "SC Luzern", birthYear: 2005, nationalId: "N036" },
  { name: "Ondřej Černý", ratingNational: 1780, ratingInternational: 1790, federation: "CZE", sex: "m", club: "SK Plzeň", birthYear: 1968, nationalId: "N037" },
  { name: "Jürgen Fuchs", ratingNational: 1760, ratingInternational: 1770, federation: "GER", sex: "m", club: "SK Essen", birthYear: 2012, nationalId: "N038" },
  { name: "Katharina Schwarz", ratingNational: 1740, ratingInternational: 1750, federation: "AUT", sex: "w", club: "SV Klagenfurt", birthYear: 2006, nationalId: "N039" },
  { name: "Henrik Larsen", ratingNational: 1720, ratingInternational: 1730, federation: "DEN", sex: "m", club: "SK København", birthYear: 1965, nationalId: "N040" },

  // Developing players (1400–1700)
  { name: "Felix Wagner", ratingNational: 1700, ratingInternational: 1710, federation: "GER", sex: "m", club: "SK Hannover", birthYear: 2013, nationalId: "N041" },
  { name: "Nadia Kouri", ratingNational: 1680, ratingInternational: 1690, federation: "FRA", sex: "w", club: "CE Nice", birthYear: 2007, nationalId: "N042" },
  { name: "Alexander Becker", ratingNational: 1660, ratingInternational: 1670, federation: "GER", sex: "m", club: "SK Augsburg", birthYear: 2014, nationalId: "N043" },
  { name: "Lena Steiner", ratingNational: 1640, ratingInternational: 1650, federation: "AUT", sex: "w", club: "SV Villach", birthYear: 2008, nationalId: "N044" },
  { name: "Simon Brandt", ratingNational: 1620, ratingInternational: 1630, federation: "GER", sex: "m", club: "SK Mainz", birthYear: 2010, nationalId: "N045" },
  { name: "Clara Richter", ratingNational: 1600, ratingInternational: 1610, federation: "GER", sex: "w", club: "SK Bonn", birthYear: 2009, nationalId: "N046" },
  { name: "Marek Horák", ratingNational: 1580, ratingInternational: 1590, federation: "CZE", sex: "m", club: "SK Liberec", birthYear: 2015, nationalId: "N047" },
  { name: "Florian Eder", ratingNational: 1560, ratingInternational: 1570, federation: "AUT", sex: "m", club: "SV St. Pölten", birthYear: 2011, nationalId: "N048" },
  { name: "Julia Krause", ratingNational: 1540, ratingInternational: 1550, federation: "GER", sex: "w", club: "SK Karlsruhe", birthYear: 2012, nationalId: "N049" },
  { name: "Tobias Roth", ratingNational: 1520, ratingInternational: 1530, federation: "SUI", sex: "m", club: "SC Winterthur", birthYear: 2013, nationalId: "N050" },

  // Beginners/Youth (1200–1500)
  { name: "Moritz Engel", ratingNational: 1500, ratingInternational: 1510, federation: "GER", sex: "m", club: "SK Freiburg", birthYear: 2014, nationalId: "N051" },
  { name: "Lisa Hartmann", ratingNational: 1480, ratingInternational: 1490, federation: "GER", sex: "w", club: "SK Wiesbaden", birthYear: 2015, nationalId: "N052" },
  { name: "Daniel Vogt", ratingNational: 1460, ratingInternational: 1470, federation: "GER", sex: "m", club: "SK Mannheim", birthYear: 2016, nationalId: "N053" },
  { name: "Emma Haas", ratingNational: 1440, ratingInternational: 1450, federation: "AUT", sex: "w", club: "SV Wels", birthYear: 2014, nationalId: "N054" },
  { name: "Niklas Seidl", ratingNational: 1420, ratingInternational: 1430, federation: "GER", sex: "m", club: "SK Aachen", birthYear: 2015, nationalId: "N055" },
  { name: "Laura Pfeiffer", ratingNational: 1400, ratingInternational: 1410, federation: "GER", sex: "w", club: "SK Ulm", birthYear: 2016, nationalId: "N056" },
  { name: "Tim Schuster", ratingNational: 1380, ratingInternational: 1390, federation: "SUI", sex: "m", club: "SC Thun", birthYear: 2017, nationalId: "N057" },
  { name: "Jonas Hahn", ratingNational: 1360, ratingInternational: 1370, federation: "GER", sex: "m", club: "SK Rostock", birthYear: 2016, nationalId: "N058" },
  { name: "Amelie Vogel", ratingNational: 1340, ratingInternational: 1350, federation: "AUT", sex: "w", club: "SV Leoben", birthYear: 2017, nationalId: "N059" },
  { name: "Paul Friedrich", ratingNational: 1320, ratingInternational: 1330, federation: "GER", sex: "m", club: "SK Kiel", birthYear: 2015, nationalId: "N060" },

  // Extra low-rated (1200–1320)
  { name: "Ben Scholz", ratingNational: 1300, ratingInternational: 1310, federation: "GER", sex: "m", club: "SK Lübeck", birthYear: 2018, nationalId: "N061" },
  { name: "Mia König", ratingNational: 1280, ratingInternational: 1290, federation: "GER", sex: "w", club: "SK Münster", birthYear: 2017, nationalId: "N062" },
  { name: "Leon Maier", ratingNational: 1260, ratingInternational: 1270, federation: "AUT", sex: "m", club: "SV Bregenz", birthYear: 2018, nationalId: "N063" },
  { name: "Hannah Wolff", ratingNational: 1240, ratingInternational: 1250, federation: "GER", sex: "w", club: "SK Bielefeld", birthYear: 2019, nationalId: "N064" },
  { name: "Finn Neumann", ratingNational: 1220, ratingInternational: 1230, federation: "GER", sex: "m", club: "SK Erfurt", birthYear: 2019, nationalId: "N065" },
  { name: "Emilia Schäfer", ratingNational: 1200, ratingInternational: 1210, federation: "SUI", sex: "w", club: "SC Aarau", birthYear: 2020, nationalId: "N066" },

  // Extra players for large tournaments
  { name: "Oscar Nilsson", ratingNational: 2300, ratingInternational: 2310, federation: "SWE", sex: "m", club: "SK Stockholm", birthYear: 1997, fideId: "12345067", nationalId: "N067" },
  { name: "Ingrid Hansen", title: "WIM", ratingNational: 2250, ratingInternational: 2260, federation: "NOR", sex: "w", club: "SK Oslo", birthYear: 1999, fideId: "12345068", nationalId: "N068" },
  { name: "Aleksander Wiśniewski", title: "FM", ratingNational: 2350, ratingInternational: 2360, federation: "POL", sex: "m", club: "KS Warszawa", birthYear: 1996, fideId: "12345069", nationalId: "N069" },
  { name: "Dimitri Papadopoulos", ratingNational: 2150, ratingInternational: 2160, federation: "GRE", sex: "m", club: "SO Athens", birthYear: 2001, fideId: "12345070", nationalId: "N070" },
  { name: "Katrin Möller", ratingNational: 1950, ratingInternational: 1960, federation: "GER", sex: "w", club: "SK Potsdam", birthYear: 2004, nationalId: "N071" },
  { name: "Ralf Dietrich", ratingNational: 1850, ratingInternational: 1860, federation: "GER", sex: "m", club: "SK Magdeburg", birthYear: 1973, nationalId: "N072" },
  { name: "Yves Girard", ratingNational: 2050, ratingInternational: 2060, federation: "FRA", sex: "m", club: "CE Bordeaux", birthYear: 2002, nationalId: "N073" },
  { name: "Martina Gruber", ratingNational: 1750, ratingInternational: 1760, federation: "AUT", sex: "w", club: "SV Dornbirn", birthYear: 2007, nationalId: "N074" },
  { name: "Sven Johansson", ratingNational: 2190, ratingInternational: 2200, federation: "SWE", sex: "m", club: "SK Göteborg", birthYear: 1994, fideId: "12345075", nationalId: "N075" },
  { name: "Carla Mancini", ratingNational: 1900, ratingInternational: 1910, federation: "ITA", sex: "w", club: "SC Roma", birthYear: 2006, nationalId: "N076" },
  { name: "Werner Stadler", ratingNational: 1650, ratingInternational: 1660, federation: "AUT", sex: "m", club: "SV Steyr", birthYear: 1969, nationalId: "N077" },
  { name: "Otto Brückner", ratingNational: 1550, ratingInternational: 1560, federation: "GER", sex: "m", club: "SK Regensburg", birthYear: 2013, nationalId: "N078" },
  { name: "Hana Veselá", ratingNational: 1450, ratingInternational: 1460, federation: "CZE", sex: "w", club: "SK Olomouc", birthYear: 2012, nationalId: "N079" },
  { name: "Georg Wimmer", ratingNational: 1350, ratingInternational: 1360, federation: "AUT", sex: "m", club: "SV Wiener Neustadt", birthYear: 2016, nationalId: "N080" },
];

/** Team names for team tournaments */
export const TEAM_NAMES = [
  { name: "SK Berlin 1903", shortName: "BER" },
  { name: "SV Wien Schach", shortName: "WIE" },
  { name: "SC Zürich", shortName: "ZÜR" },
  { name: "CE Paris Échecs", shortName: "PAR" },
  { name: "SC München Kaisers", shortName: "MÜN" },
  { name: "SK Praha Masters", shortName: "PRA" },
  { name: "KS Kraków Wawel", shortName: "KRA" },
  { name: "SE Budapest Royal", shortName: "BUD" },
  { name: "SK Hamburg Nord", shortName: "HAM" },
  { name: "SC Amsterdam Open", shortName: "AMS" },
];
