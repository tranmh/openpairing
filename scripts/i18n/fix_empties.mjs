// Post-processing safety net: replace any empty leaf in a generated locale
// file with the English source value. NMT occasionally drops punctuation-only
// strings ("—") to "", which would fail the no-empty parity gate. Run after
// generation, before committing.
import { readFileSync, writeFileSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MSG = join(ROOT, "messages");
const HELP = join(ROOT, "src", "app", "help");

const LOCALES = [
  "ar", "hy", "az", "bs", "bg", "ca", "zh", "hr", "cs", "da", "fi",
  "el", "id", "it", "ja", "mk", "lt", "nl", "pl", "pt", "ru", "sr", "sk",
  "sv", "tr", "uk", "vi",
];

let fixed = 0;

function fillEmpty(node, ref) {
  if (typeof node === "string") {
    return node.trim() === "" && typeof ref === "string" ? (fixed++, ref) : node;
  }
  if (Array.isArray(node)) return node.map((v, i) => fillEmpty(v, ref?.[i]));
  if (node && typeof node === "object") {
    const out = {};
    for (const k of Object.keys(node)) out[k] = fillEmpty(node[k], ref?.[k]);
    return out;
  }
  return node;
}

// messages
const enMsg = JSON.parse(readFileSync(join(MSG, "en.json"), "utf8"));
for (const loc of LOCALES) {
  const f = join(MSG, `${loc}.json`);
  if (!existsSync(f)) continue;
  const before = fixed;
  const out = fillEmpty(JSON.parse(readFileSync(f, "utf8")), enMsg);
  if (fixed > before) writeFileSync(f, JSON.stringify(out, null, 2) + "\n");
}

// help (content.<locale>.ts — strip the TS wrapper, fix, re-emit)
const enHelp = JSON.parse(readFileSync("/tmp/help-en.json", "utf8"));
for (const loc of LOCALES) {
  const f = join(HELP, `content.${loc}.ts`);
  if (!existsSync(f)) continue;
  const src = readFileSync(f, "utf8");
  const m = src.match(/HelpContent = ([\s\S]*);\s*$/);
  if (!m) continue;
  const before = fixed;
  const obj = fillEmpty(JSON.parse(m[1]), enHelp);
  if (fixed > before) {
    const head = src.slice(0, src.indexOf("export const"));
    const varName = "content" + loc[0].toUpperCase() + loc.slice(1);
    writeFileSync(
      f,
      `${head}export const ${varName}: HelpContent = ${JSON.stringify(obj, null, 2)};\n`
    );
  }
}

console.log(`fix_empties: filled ${fixed} empty value(s) from English source`);
