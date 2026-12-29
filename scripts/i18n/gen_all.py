"""Single-process, serial generator for every target locale.

Runs messages + help translation for all 28 target locales through ONE
process (a single Google request stream is least likely to be rate-limited).
Resumable: skips message bundles that already exist at full key-parity and
help files that already exist, so re-running only fills the gaps.

Usage:
    npx tsx scripts/i18n/dump_help_en.mts > /tmp/help-en.json
    python3 scripts/i18n/gen_all.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import translate_lib as L
import gen_messages as M
import gen_help as H

ROOT = M.ROOT
MESSAGES = M.MESSAGES

# argos-backed locales first (they complete offline even while Google is
# rate-limited, via the circuit breaker); Google-only locales last so they get
# the best chance of Google having recovered.
TARGETS = [
    # argos models installed
    "ar", "az", "bg", "ca", "zh", "cs", "da", "fi", "el", "id", "it", "ja",
    "lt", "nl", "pl", "pt", "ru", "sk", "sv", "tr", "uk", "vi",
    # Google-only (no argos model)
    "hy", "bs", "hr", "mk", "sr",
]
# fr/ro are hand-translated and already complete — never machine-overwrite.
SKIP_ALWAYS = {"fr", "ro"}


def msg_complete(code, en_leaf_count):
    path = os.path.join(MESSAGES, f"{code}.json")
    if not os.path.exists(path):
        return False
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return False
    return len(M.collect(data)) == en_leaf_count


def main():
    with open(os.path.join(MESSAGES, "en.json"), encoding="utf-8") as f:
        en_msgs = json.load(f)
    en_leaves = M.collect(en_msgs)
    en_leaf_count = len(en_leaves)

    with open(H.EN_JSON, encoding="utf-8") as f:
        en_help = json.load(f)
    help_strings = H.collect(en_help)

    # Optional locale args restrict the run (used by the parallel runner).
    requested = [a for a in sys.argv[1:] if not a.startswith("-")]
    codes = requested or TARGETS

    for code in codes:
        if code in SKIP_ALWAYS:
            print(f"== {code}: skip (hand-translated)", flush=True)
            continue
        try:
            _translate_locale(code, en_msgs, en_leaves, en_leaf_count, en_help, help_strings)
        except Exception as e:  # keep going; re-run resumes the failed locale
            print(f"== {code}: FAILED ({e!r}) — continuing", flush=True)

    print("ALL DONE", flush=True)


def _translate_locale(code, en_msgs, en_leaves, en_leaf_count, en_help, help_strings):
    if True:
        print(f"== {code}: start", flush=True)
        tr = L.make_backend(code)

        # messages
        if msg_complete(code, en_leaf_count):
            print(f"   {code}: messages already complete, skip", flush=True)
        else:
            to_translate, verbatim = [], {}
            for path, value in en_leaves:
                if isinstance(value, str) and not M.is_verbatim(path, value):
                    to_translate.append((path, value))
                else:
                    verbatim[path] = value
            out = L.translate_many([v for _, v in to_translate], tr)
            mapping = dict(verbatim)
            for (path, _), o in zip(to_translate, out):
                mapping[path] = o
            result = M.rebuild(en_msgs, mapping)
            with open(os.path.join(MESSAGES, f"{code}.json"), "w", encoding="utf-8") as f:
                json.dump(result, f, ensure_ascii=False, indent=2)
                f.write("\n")
            print(f"   {code}: wrote messages", flush=True)

        # help
        help_path = os.path.join(H.HELP_DIR, f"content.{code}.ts")
        if os.path.exists(help_path):
            print(f"   {code}: help already exists, skip", flush=True)
        else:
            translated = L.translate_many(help_strings, tr)
            obj = H.rebuild(en_help, translated)
            var = "content" + code.capitalize()
            body = json.dumps(obj, ensure_ascii=False, indent=2)
            ts = (
                'import type { HelpContent } from "./content";\n\n'
                f"// Machine-translated help content ({code}); structure mirrors content.ts.\n"
                f"export const {var}: HelpContent = {body};\n"
            )
            with open(help_path, "w", encoding="utf-8") as f:
                f.write(ts)
            print(f"   {code}: wrote help", flush=True)
        print(f"== {code}: done", flush=True)


if __name__ == "__main__":
    main()
