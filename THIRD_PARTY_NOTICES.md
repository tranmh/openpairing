# Third-party notices

OpenPairing itself is licensed under `AGPL-3.0-only` (see [LICENSE](LICENSE)). This file lists components and data that are under other terms or that need attribution. It states the licences as their authors declare them and is not legal advice.

## Pairing engines

Neither engine's program is part of this repository. Install scripts download them into `bin/`; the Docker image and the offline edition include both.

- **bbpPairings** 6.0.0, Copyright 2016-2026 Jeremy Bierema: Apache-2.0. Downloaded by `scripts/install-bbp.mjs` from <https://github.com/BieremaBoyzProgramming/bbpPairings>. `bin/LICENSE.txt`, `bin/Apache-2.0.txt` and `bin/README.txt` belong to it.
- **JaVaFo** 2.2, by Roberto Ricca: freeware, not open source. Downloaded by `scripts/install-javafo.mjs` from rrweb.org. The [author's page](https://www.rrweb.org/javafo/JaVaFo.htm) states that it is free of charge, and asks anyone using it in a commercial product to mention rrweb.org/javafo and to notify the author. The jar contains the One-JAR licence (`doc/one-jar-license.txt`).

## Libraries

| Component | Licence | Use |
|---|---|---|
| [chessops](https://github.com/niklasf/chessops) | GPL-3.0-or-later | Chess rules for online play and broadcasts |
| [sharp](https://github.com/lovell/sharp) | Apache-2.0 | Image processing |
| [libvips](https://github.com/lovell/sharp-libvips), as packaged for sharp | LGPL-3.0-or-later | Image processing |
| [react-leaflet](https://github.com/PaulLeCam/react-leaflet), `@react-leaflet/core` | Hippocratic-2.1 | Maps |
| [Leaflet](https://github.com/Leaflet/Leaflet) | BSD-2-Clause | Maps |
| [react-leaflet-cluster](https://github.com/akursat/react-leaflet-cluster) | MIT, Copyright (c) 2021 A. Kürşat Uzun | Marker clusters on maps |
| [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster) | MIT | Marker clusters on maps |

The Hippocratic License 2.1 of react-leaflet restricts how the software may be used. Replacing this dependency is planned.

Development tools under MPL-2.0: axe-core, `@axe-core/playwright` and lightningcss.

The offline edition also contains Node.js and an Eclipse Temurin Java runtime (GPL-2.0 with the Classpath Exception). Their licence texts ship with the program.

## Artwork and fonts

- **Chess pieces**, `src/components/chess960/piece-paths.ts`: the "cburnett" set by Colin M.L. Burnett, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), taken from [lichess-org/lila](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett).
- **Geist and Geist Mono**: SIL Open Font License 1.1. Not part of this repository; `next/font` downloads them from Google Fonts at build time.

## Data

- **Place coordinates**, `src/lib/clubs/data/german-places.json`: this product uses data from [GeoNames](https://www.geonames.org/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The data is a filtered and reduced extract made by `scripts/build-german-gazetteer.mjs`.
- **Map tiles**: loaded at run time from the OpenStreetMap tile servers, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). No tiles are part of this repository.

## Test fixtures

Fixtures from other producers are in `__tests__/fixtures/real/<producer>/`. The `README.md` in each directory gives the source and the date.

| Directory | Source |
|---|---|
| `src/lib/trf/…/bbppairings` | [bbpPairings](https://github.com/BieremaBoyzProgramming/bbpPairings) test suite, Apache-2.0 |
| `src/lib/trf/…/echecs-trf`, `src/lib/trf/…/javafo` | Test suite of [`@echecs/trf`](https://github.com/echecsjs/trf); the npm package declares MIT |
| `src/lib/trf/…/lichess` | Swiss tournament exports from [lichess.org](https://lichess.org) |
| `src/lib/broadcast/…/lichess-broadcast` | Broadcast PGN exports from [lichess.org](https://lichess.org) |
| `src/lib/trf/…/swisschess`, `src/lib/parsers/swt/…/swisschess` | Tournament files written by SwissChess, pseudonymized |
| `src/lib/rating-lists/…/fide` | Extract of the [FIDE](https://ratings.fide.com) blitz rating list |
| `src/lib/fide/…/fide-calculator` | Responses of the [FIDE](https://ratings.fide.com) rating change calculator |
| `src/lib/tiebreak/…/schachbundesliga` | Results from [schachbundesliga.de](https://schachbundesliga.de), player names pseudonymized |
| `src/lib/tiebreak/…/nuliga` | Results from the [nuLiga portal of the Schachverband Württemberg](https://svw-schach.liga.nu), player names pseudonymized |
| `portal64` (league, pairing, team, tiebreak) | Computed outputs of Portal64, the former league portal of the Schachverband Württemberg; none of its code is included |
| `src/lib/parsers/…/portal64godwz` | Test data of the predecessor project `portal64godwz` |

## npm dependencies

The full list of npm dependencies and their licences is in `package-lock.json`.
