// Validates every generated messages/<locale>.json against en.json using the
// exact checks the vitest parity suite enforces. Run after gen_all.py.
import { readFileSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MSG = join(ROOT, "messages");
const en = JSON.parse(readFileSync(join(MSG, "en.json"), "utf8"));

const locales = [
  "fr", "ro", "ar", "hy", "az", "bs", "bg", "ca", "zh", "hr", "cs", "da",
  "fi", "el", "id", "it", "ja", "mk", "lt", "nl", "pl", "pt", "ru",
  "sr", "sk", "sv", "tr", "uk", "vi",
];

function entries(o, p = "") {
  let r = [];
  for (const k in o) {
    const v = o[k];
    const path = p ? `${p}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) r = r.concat(entries(v, path));
    else r.push([path, v]);
  }
  return r;
}
function ph(s) {
  const o = []; let d = 0, i = 0;
  while (i < s.length) {
    if (s[i] === "{") { if (d === 0) { let st = i + 1, e = st; while (e < s.length && /\w/.test(s[e])) e++; const n = s.slice(st, e); if (n) o.push(n); } d++; }
    else if (s[i] === "}") d--;
    i++;
  }
  return o.sort();
}

const E = entries(en);
const enKeys = E.map((e) => e[0]).sort();
let allOk = true;

for (const loc of locales) {
  const file = join(MSG, `${loc}.json`);
  if (!existsSync(file)) { console.log(`MISSING ${loc}.json`); allOk = false; continue; }
  const x = JSON.parse(readFileSync(file, "utf8"));
  const X = new Map(entries(x));
  const xKeys = [...X.keys()].sort();
  const keysOk = JSON.stringify(enKeys) === JSON.stringify(xKeys);
  let empty = 0, phmis = 0, ident = 0, tot = 0;
  for (const [k, v] of E) {
    if (typeof v !== "string") continue;
    tot++;
    const xv = X.get(k);
    if (typeof xv !== "string" || xv.trim() === "") empty++;
    else { if (JSON.stringify(ph(v)) !== JSON.stringify(ph(xv))) phmis++; if (v === xv) ident++; }
  }
  const ratio = ident / tot;
  const ok = keysOk && empty === 0 && phmis === 0 && ratio < 0.25;
  if (!ok) allOk = false;
  console.log(
    `${ok ? "OK " : "FAIL"} ${loc}: keys=${keysOk} empty=${empty} phMismatch=${phmis} identical=${ratio.toFixed(3)}`
  );
}
console.log(allOk ? "\nALL VALID" : "\nVALIDATION FAILED");
process.exit(allOk ? 0 : 1);
