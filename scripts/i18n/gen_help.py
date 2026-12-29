"""Generate src/app/help/content.<locale>.ts for every target locale.

Reads the English help content (dumped to /tmp/help-en.json by
dump_help_en.mts), translates the human-readable fields while preserving
structural fields (id, icon, badges), and emits a TypeScript module mirroring
content.fr.ts / content.ro.ts.

Usage:
    npx tsx scripts/i18n/dump_help_en.mts > /tmp/help-en.json
    python3 scripts/i18n/gen_help.py [locale ...]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import translate_lib as L

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HELP_DIR = os.path.join(ROOT, "src", "app", "help")
EN_JSON = "/tmp/help-en.json"

TARGETS = [
    "ar", "hy", "az", "bs", "bg", "ca", "zh", "hr", "cs", "da", "fi",
    "el", "id", "it", "ja", "mk", "lt", "nl", "pl", "pt", "ru", "sr", "sk",
    "sv", "tr", "uk", "vi",
]

TOP_STRINGS = [
    "pageTitle", "pageSubtitle", "tocTitle",
    "playerSectionTitle", "arbiterSectionTitle",
    "adminSectionTitle", "developerSectionTitle",
]
SECTION_GROUPS = ["playerSection", "arbiterSection", "adminSection", "developerSection"]


def collect(content):
    """Ordered list of every translatable string in the help content."""
    out = []
    for k in TOP_STRINGS:
        out.append(content[k])
    for g in SECTION_GROUPS:
        for section in content[g]:
            out.append(section["title"])
            for item in section["items"]:
                out.append(item["title"])
                out.append(item["content"])
    return out


def rebuild(content, it):
    """Pop translated strings back in the same order, keeping structure."""
    it = iter(it)
    res = {k: next(it) for k in TOP_STRINGS}
    for g in SECTION_GROUPS:
        sections = []
        for section in content[g]:
            new_items = []
            title = next(it)  # placeholder pop order: section title first
            # NOTE: order must match collect() — title popped above
            for item in section["items"]:
                t = next(it)
                c = next(it)
                new_item = {"title": t, "content": c}
                if item.get("badges") is not None:
                    new_item["badges"] = item["badges"]
                new_items.append(new_item)
            sections.append({
                "id": section["id"],
                "title": title,
                "icon": section["icon"],
                "items": new_items,
            })
        res[g] = sections
    return res


def main():
    with open(EN_JSON, encoding="utf-8") as f:
        en = json.load(f)
    strings = collect(en)

    targets = sys.argv[1:] or TARGETS
    for code in targets:
        print(f"help: translating {code} ...", flush=True)
        tr = L.make_backend(code)
        translated = L.translate_many(strings, tr)
        obj = rebuild(en, translated)
        var = "content" + code.capitalize()
        body = json.dumps(obj, ensure_ascii=False, indent=2)
        ts = (
            'import type { HelpContent } from "./content";\n\n'
            f"// Machine-translated help content ({code}); structure mirrors content.ts.\n"
            f"export const {var}: HelpContent = {body};\n"
        )
        out_path = os.path.join(HELP_DIR, f"content.{code}.ts")
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(ts)
        print(f"wrote {out_path}", flush=True)


if __name__ == "__main__":
    main()
