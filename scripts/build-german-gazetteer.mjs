#!/usr/bin/env node
/**
 * One-off build script: downloads the GeoNames Germany place dump and emits
 * a compact, OFFLINE gazetteer JSON consumed by src/lib/clubs/gazetteer.ts.
 *
 * Network is used ONLY here, at build time. The runtime module reads the
 * committed JSON and never hits the network.
 *
 * Source: https://download.geonames.org/export/dump/DE.zip  (CC BY 4.0)
 * DE.txt is tab-separated, no header. Relevant columns:
 *   0 geonameid  1 name  2 asciiname  3 alternatenames  4 latitude
 *   5 longitude  6 feature_class  7 feature_code  8 country_code
 *   9 cc2  10 admin1_code  ...  14 population
 *
 * Usage: node scripts/build-german-gazetteer.mjs
 */
import { writeFileSync, mkdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import JSZip from "jszip";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "src", "lib", "clubs", "data");
const OUT_JSON = join(DATA_DIR, "german-places.json");
const OUT_LICENSE = join(DATA_DIR, "GEONAMES_LICENSE.txt");
const DUMP_URL = "https://download.geonames.org/export/dump/DE.zip";

// Population floor. GeoNames lists ~63k unique German place names, but ~51k of
// them carry population=0 — almost entirely sub-municipal localities, hamlets
// and farms a chess club is never named after. Dropping them shrinks the
// bundle ~6x (7.1 MB -> ~1.1 MB) while keeping every place that has a recorded
// population (i.e. every actual town/municipality). Set to 0 to keep everything.
const MIN_POPULATION = 1;

// GeoNames DE admin1_code → Bundesland name. Unknown/empty → null.
const ADMIN1_TO_STATE = {
  "01": "Baden-Württemberg",
  "02": "Bayern",
  "03": "Bremen",
  "04": "Hamburg",
  "05": "Hessen",
  "06": "Niedersachsen",
  "07": "Nordrhein-Westfalen",
  "08": "Rheinland-Pfalz",
  "09": "Saarland",
  "10": "Schleswig-Holstein",
  "11": "Brandenburg",
  "12": "Mecklenburg-Vorpommern",
  "13": "Sachsen",
  "14": "Sachsen-Anhalt",
  "15": "Thüringen",
  "16": "Berlin",
};

const LICENSE_TEXT =
  "This product uses data from GeoNames (https://www.geonames.org/), " +
  "licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).\n";

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

async function main() {
  console.log(`Downloading ${DUMP_URL} ...`);
  const res = await fetch(DUMP_URL);
  if (!res.ok) {
    throw new Error(`Download failed: HTTP ${res.status} ${res.statusText} for ${DUMP_URL}`);
  }
  const zipBuf = Buffer.from(await res.arrayBuffer());
  console.log(`Downloaded ${(zipBuf.length / 1e6).toFixed(1)} MB zip; unzipping in memory ...`);

  const zip = await JSZip.loadAsync(zipBuf);
  const entry = zip.file("DE.txt");
  if (!entry) {
    throw new Error("DE.txt not found inside DE.zip");
  }
  const text = await entry.async("string");

  const records = [];
  let lineNo = 0;
  for (const line of text.split("\n")) {
    lineNo++;
    if (!line) continue;
    const cols = line.split("\t");
    if (cols.length < 15) continue;
    if (cols[6] !== "P") continue; // populated places only

    const lat = parseFloat(cols[4]);
    const lng = parseFloat(cols[5]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const admin1 = cols[10];
    const state = ADMIN1_TO_STATE[admin1] ?? null;
    const population = parseInt(cols[14], 10);
    const pop = Number.isFinite(population) ? population : 0;
    if (pop < MIN_POPULATION) continue; // drop population-less localities

    records.push({
      name: cols[1],
      lat: round5(lat),
      lng: round5(lng),
      state,
      population: pop,
    });
  }

  // Sort by population desc for deterministic output.
  records.sort((a, b) => b.population - a.population);

  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(OUT_JSON, JSON.stringify(records));
  writeFileSync(OUT_LICENSE, LICENSE_TEXT);

  const size = statSync(OUT_JSON).size;
  console.log(`\nProcessed ${lineNo} lines.`);
  console.log(`Wrote ${records.length} populated-place records (population >= ${MIN_POPULATION}).`);
  console.log(`JSON size: ${(size / 1e6).toFixed(2)} MB (${size} bytes) -> ${OUT_JSON}`);
  console.log(`License -> ${OUT_LICENSE}`);
}

main().catch((err) => {
  console.error("\nBUILD FAILED:", err.message);
  process.exit(1);
});
