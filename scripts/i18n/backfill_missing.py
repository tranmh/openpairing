"""Backfill ONLY missing keys in target locale bundles (delta translation).

Unlike gen_messages.py (full retranslation of a locale), this walks
messages/en.json, finds leaf keys absent from each target bundle, translates
just those strings, and merges them in at the same structural position.
Existing translations are never touched. de/en are authored by hand and
skipped; fr/ro are hand-quality but still get *missing* keys filled (mark
them for human review).

Usage:
    python3 scripts/i18n/backfill_missing.py [locale ...]
With no args, backfills every target locale with gaps.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import translate_lib as L
from gen_messages import SOURCE, TARGETS, collect, is_verbatim

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MESSAGES = os.path.join(ROOT, "messages")


def get_path(node, path):
    cur = node
    for part in path.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def set_path(node, path, value):
    parts = path.split(".")
    cur = node
    for part in parts[:-1]:
        cur = cur.setdefault(part, {})
    cur[parts[-1]] = value


def reorder_like(en_node, loc_node):
    """Return loc_node with keys ordered like en_node (extras keep position at end)."""
    if not isinstance(en_node, dict) or not isinstance(loc_node, dict):
        return loc_node
    out = {}
    for k in en_node:
        if k in loc_node:
            out[k] = reorder_like(en_node[k], loc_node[k])
    for k in loc_node:
        if k not in out:
            out[k] = loc_node[k]
    return out


def main():
    with open(os.path.join(MESSAGES, "en.json"), encoding="utf-8") as f:
        en = json.load(f)
    leaves = collect(en)

    targets = [a for a in sys.argv[1:] if a not in SOURCE] or TARGETS
    for code in targets:
        out_path = os.path.join(MESSAGES, f"{code}.json")
        with open(out_path, encoding="utf-8") as f:
            bundle = json.load(f)

        missing = [(p, v) for p, v in leaves if get_path(bundle, p) is None]
        if not missing:
            print(f"{code}: complete")
            continue
        print(f"{code}: backfilling {len(missing)} keys ...", flush=True)

        to_translate = [(p, v) for p, v in missing if isinstance(v, str) and not is_verbatim(p, v)]
        for p, v in missing:
            if (p, v) not in to_translate:
                set_path(bundle, p, v)
        if to_translate:
            tr = L.make_backend(code)
            outs = L.translate_many([v for _, v in to_translate], tr)
            for (p, _), out in zip(to_translate, outs):
                set_path(bundle, p, out)

        result = reorder_like(en, bundle)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(f"wrote {out_path}", flush=True)


if __name__ == "__main__":
    main()
