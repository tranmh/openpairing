"""Add the help sections that only exist in `contentEn` to every other locale.

`gen_help.py` regenerates a locale file from scratch, which throws away the
hand-translated fr/ro bundles and re-churns 27 machine-translated ones for the
sake of a handful of new sections. This script is the incremental sibling: it
diffs each locale against the English source BY SECTION ID and only translates
what is missing, inserting it at the English position so the cross-locale parity
test (`src/app/help/__tests__/content-parity.test.ts`) keeps holding.

Two file shapes are handled:
  * machine-translated bundles — a JSON object literal after `= `; re-emitted
    with `json.dumps(indent=2)`, exactly as `gen_help.py` writes them;
  * the hand-authored fr/ro modules — prettier-style TypeScript; only the new
    section blocks are rendered as TS text and spliced in before their anchor,
    leaving every existing translated line byte-identical.

Usage:
    npx tsx scripts/i18n/dump_help_en.mts > /tmp/help-en.json
    python3 scripts/i18n/sync_help_locales.py [locale ...]
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
import translate_lib as L

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HELP_DIR = os.path.join(ROOT, "src", "app", "help")
EN_JSON = "/tmp/help-en.json"

TARGETS = [
    "fr", "ro", "ar", "hy", "az", "bs", "bg", "ca", "zh", "hr", "cs", "da",
    "fi", "el", "id", "it", "ja", "mk", "lt", "nl", "pl", "pt", "ru", "sr",
    "sk", "sv", "tr", "uk", "vi",
]

SECTION_GROUPS = ["playerSection", "arbiterSection", "adminSection", "developerSection"]


# ── locale file IO ──────────────────────────────────────────────────────────

def read_file(code):
    path = os.path.join(HELP_DIR, f"content.{code}.ts")
    with open(path, encoding="utf-8") as f:
        return path, f.read()


def is_json_style(src):
    """MT bundles quote their keys; the hand-authored fr/ro modules do not."""
    return '"pageTitle":' in src


def parse_json_style(src):
    start = src.index("= {") + 2
    end = src.rindex("};")
    return json.loads(src[start : end + 1])


def section_ids_in_ts(src, group):
    """Section ids of one group, in file order (hand-authored TS bundles)."""
    body = src.index(f"  {group}: [")
    # The next group header (or the closing `};`) bounds this group.
    rest = [src.index(f"  {g}: [") for g in SECTION_GROUPS if src.index(f"  {g}: [") > body]
    end = min(rest) if rest else src.rindex("};")
    return re.findall(r'^      id: "([^"]+)",$', src[body:end], re.M)


# ── TS rendering (fr/ro) ────────────────────────────────────────────────────

def ts_string(value):
    return json.dumps(value, ensure_ascii=False)


def render_section_ts(section):
    out = ["    {"]
    out.append(f'      id: {ts_string(section["id"])},')
    out.append(f'      title: {ts_string(section["title"])},')
    out.append(f'      icon: {ts_string(section["icon"])},')
    out.append("      items: [")
    for item in section["items"]:
        out.append("        {")
        out.append(f'          title: {ts_string(item["title"])},')
        out.append("          content:")
        out.append(f'            {ts_string(item["content"])},')
        if item.get("badges"):
            badges = ", ".join(ts_string(b) for b in item["badges"])
            out.append(f"          badges: [{badges}],")
        out.append("        },")
    out.append("      ],")
    out.append("    },")
    return "\n".join(out) + "\n"


def insert_ts_sections(src, anchor_id, sections, group):
    """Splice rendered sections before `anchor_id` (or at the group's end)."""
    block = "".join(render_section_ts(s) for s in sections)
    if anchor_id is not None:
        marker = f'      id: "{anchor_id}",\n'
        at = src.index(marker)
        open_brace = src.rindex("    {\n", 0, at)
        return src[:open_brace] + block + src[open_brace:]
    # Append at the end of the group: the last "    },\n" before "  ],\n".
    group_at = src.index(f"  {group}: [")
    close = src.index("\n  ],\n", group_at) + 1
    return src[:close] + block + src[close:]


# ── diffing + translation ───────────────────────────────────────────────────

def collect_strings(sections):
    out = []
    for section in sections:
        out.append(section["title"])
        for item in section["items"]:
            out.append(item["title"])
            out.append(item["content"])
    return out


def rebuild_sections(sections, translated):
    it = iter(translated)
    result = []
    for section in sections:
        title = next(it)
        items = []
        for item in section["items"]:
            new_item = {"title": next(it), "content": next(it)}
            if item.get("badges") is not None:
                new_item["badges"] = item["badges"]
            items.append(new_item)
        result.append(
            {"id": section["id"], "title": title, "icon": section["icon"], "items": items}
        )
    return result


def missing_plan(en, existing_ids_by_group):
    """[(group, anchor_id_or_None, [en_section, ...])] for everything absent."""
    plan = []
    for group in SECTION_GROUPS:
        present = set(existing_ids_by_group[group])
        pending = []
        for section in en[group]:
            if section["id"] in present:
                if pending:
                    plan.append((group, section["id"], pending))
                    pending = []
                continue
            pending.append(section)
        if pending:
            plan.append((group, None, pending))
    return plan


def sync_locale(code, en):
    path, src = read_file(code)
    json_style = is_json_style(src)

    if json_style:
        content = parse_json_style(src)
        ids_by_group = {g: [s["id"] for s in content[g]] for g in SECTION_GROUPS}
    else:
        ids_by_group = {g: section_ids_in_ts(src, g) for g in SECTION_GROUPS}

    plan = missing_plan(en, ids_by_group)
    if not plan:
        print(f"help: {code} already complete", flush=True)
        return

    to_translate = []
    for _, _, sections in plan:
        to_translate.extend(collect_strings(sections))
    total = sum(len(s) for s in to_translate)
    print(
        f"help: translating {code} — {len(to_translate)} strings / {total} chars",
        flush=True,
    )
    tr = L.make_backend(code)
    translated = iter(L.translate_many(to_translate, tr))

    localized_plan = []
    for group, anchor, sections in plan:
        chunk = [next(translated) for _ in range(len(collect_strings(sections)))]
        localized_plan.append((group, anchor, rebuild_sections(sections, chunk)))

    if json_style:
        for group, anchor, sections in localized_plan:
            target = content[group]
            index = (
                next(i for i, s in enumerate(target) if s["id"] == anchor)
                if anchor is not None
                else len(target)
            )
            content[group][index:index] = sections
        header = src[: src.index("export const")]
        var = "content" + code.capitalize()
        body = json.dumps(content, ensure_ascii=False, indent=2)
        out = f"{header}export const {var}: HelpContent = {body};\n"
    else:
        out = src
        for group, anchor, sections in localized_plan:
            out = insert_ts_sections(out, anchor, sections, group)

    with open(path, "w", encoding="utf-8") as f:
        f.write(out)
    print(f"wrote {path}", flush=True)


def main():
    with open(EN_JSON, encoding="utf-8") as f:
        en = json.load(f)
    for code in sys.argv[1:] or TARGETS:
        sync_locale(code, en)


if __name__ == "__main__":
    main()
