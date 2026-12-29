"""Generate messages/<locale>.json for every non-source locale.

Reads messages/en.json as the structural source of truth and writes a
key-parity translation for each target locale. German/English are authored by
hand and never overwritten.

Usage:
    python3 scripts/i18n/gen_messages.py [locale ...]
With no args, regenerates every target locale.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import translate_lib as L

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MESSAGES = os.path.join(ROOT, "messages")

# Source-authored locales we never machine-translate.
SOURCE = {"de", "en"}

TARGETS = [
    "fr", "ro", "ar", "hy", "az", "bs", "bg", "ca", "zh", "hr", "cs", "da",
    "fi", "el", "id", "it", "ja", "mk", "lt", "nl", "pl", "pt", "ru",
    "sr", "sk", "sv", "tr", "uk", "vi",
]

# Keys whose values are product/proper nouns or code identifiers that must stay
# verbatim across all locales (also keeps placeholder/identical-ratio sane).
def is_verbatim(path, value):
    if value.strip() == "":
        return True
    low = path.lower()
    if "manifest" in low or "poweredby" in low:
        return True
    # bare product name / very short tokens with no letters to translate
    if value in ("OpenPairing",):
        return True
    return False


def collect(node, path="", acc=None):
    """Flatten to ordered (path, value) leaves."""
    if acc is None:
        acc = []
    if isinstance(node, dict):
        for k, v in node.items():
            collect(v, f"{path}.{k}" if path else k, acc)
    else:
        acc.append((path, node))
    return acc


def rebuild(node, mapping, path=""):
    if isinstance(node, dict):
        return {k: rebuild(v, mapping, f"{path}.{k}" if path else k) for k, v in node.items()}
    return mapping.get(path, node)


def main():
    with open(os.path.join(MESSAGES, "en.json"), encoding="utf-8") as f:
        en = json.load(f)

    leaves = collect(en)
    targets = [a for a in sys.argv[1:] if a not in SOURCE] or TARGETS
    for code in targets:
        out_path = os.path.join(MESSAGES, f"{code}.json")
        # fr/ro already ship hand-quality translations — skip unless named.
        if code in ("fr", "ro") and os.path.exists(out_path) and code not in sys.argv[1:]:
            print(f"skip {code} (already translated)")
            continue
        print(f"translating {code} ...", flush=True)
        tr = L.make_backend(code)

        to_translate = []  # (path, value)
        verbatim = {}
        for path, value in leaves:
            if isinstance(value, str) and not is_verbatim(path, value):
                to_translate.append((path, value))
            else:
                verbatim[path] = value

        translated = L.translate_many([v for _, v in to_translate], tr)
        mapping = dict(verbatim)
        for (path, _), out in zip(to_translate, translated):
            mapping[path] = out

        result = rebuild(en, mapping)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(f"wrote {out_path}", flush=True)


if __name__ == "__main__":
    main()
