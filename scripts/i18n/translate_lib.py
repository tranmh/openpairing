import os
"""Translation backends + ICU/placeholder-safe string translation.

Two backends:
  * argos   - offline NMT (argostranslate), no rate limits, used for the bulk.
  * google  - unofficial translate_a endpoint, throttled, used only for the
              handful of languages argos has no model for.

The public entry point is `translate_string(en, target, backend)`, which
preserves ICU plural/select structure and {placeholder} tokens, and validates
that the translated string keeps the exact same top-level placeholders as the
source (falling back to the English source if not).
"""
import html
import json
import re
import time
import urllib.parse
import urllib.request

# ── sentinel protection for simple {var} placeholders ───────────────────────
# A token NMT/Google leave intact. We restore case-insensitively with optional
# surrounding spaces, then validate placeholders and fall back on mismatch.
_SENT = "QQ{}QQ"
_SENT_RE = re.compile(r"[Qq]{2}\s*(\d+)\s*[Qq]{2}")


def _protect(s):
    mapping = []

    def repl(m):
        mapping.append(m.group(0))
        return " " + _SENT.format(len(mapping) - 1) + " "

    # Protect {var} placeholders (single-level braces) AND literal ampersands —
    # both NMT and the Google endpoint mangle a bare "&" into "&quot;".
    protected = re.sub(r"\{[^{}]+\}|&", repl, s)
    return protected, mapping


def _restore(s, mapping):
    def repl(m):
        idx = int(m.group(1))
        return mapping[idx] if idx < len(mapping) else m.group(0)

    out = _SENT_RE.sub(repl, s)
    # collapse the padding spaces we injected
    out = re.sub(r"\s+([,.;:!?)\]])", r"\1", out)
    out = re.sub(r"\s{2,}", " ", out).strip()
    return out


def top_placeholders(s):
    """Top-level {var} names (depth 0), sorted — mirrors the vitest parity test."""
    out = []
    depth = 0
    i = 0
    while i < len(s):
        c = s[i]
        if c == "{":
            if depth == 0:
                j = i + 1
                while j < len(s) and (s[j].isalnum() or s[j] == "_"):
                    j += 1
                name = s[i + 1 : j]
                if name:
                    out.append(name)
            depth += 1
        elif c == "}":
            depth -= 1
        i += 1
    return sorted(out)


def is_icu(s):
    return bool(re.search(r"\{[^{}]*,\s*(plural|select|selectordinal)\b", s))


# ── ICU-aware translation ───────────────────────────────────────────────────
def _match_brace(text, i):
    depth = 0
    while i < len(text):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return len(text) - 1


def _translate_literal(lit, tr):
    if not lit.strip():
        return lit
    # Preserve the source's edge whitespace explicitly: translators trim it,
    # which used to glue the literal around a plural/select argument to the
    # braces ("…}}word", "word{…").
    lead = lit[: len(lit) - len(lit.lstrip())]
    trail = lit[len(lit.rstrip()) :]
    core = lit.strip()
    # protect the ICU '#' number token; remember the source's spacing around
    # each '#' (start/end of the literal counts as delimited) so the restore
    # reproduces it instead of gluing "#" to the neighboring word.
    has_hash = "#" in core
    spacing = [
        (
            m.start() == 0 or core[m.start() - 1].isspace(),
            m.end() == len(core) or core[m.end()].isspace(),
        )
        for m in re.finditer("#", core)
    ]
    work = core.replace("#", " QHASHQ ")
    out = tr(work)
    if has_hash:
        spaced = iter(spacing)

        def _restore_hash(m):
            left, right = next(spaced, (True, True))
            return (" " if left else "") + "#" + (" " if right else "")

        out = re.sub(r"\s*QHASHQ\s*", _restore_hash, out, flags=re.I)
        if "#" not in out:  # translator dropped it — keep original literal
            return lit
    out = re.sub(r"\s{2,}", " ", out).strip()
    return lead + out + trail


def _translate_msg(text, tr):
    """Translate literal runs inside an ICU message, preserving structure."""
    out = []
    i = 0
    buf = ""
    while i < len(text):
        c = text[i]
        if c == "{":
            if buf:
                out.append(_translate_literal(buf, tr))
                buf = ""
            j = _match_brace(text, i)
            out.append(_translate_arg(text[i + 1 : j], tr))
            i = j + 1
        else:
            buf += c
            i += 1
    if buf:
        out.append(_translate_literal(buf, tr))
    return "".join(out)


def _translate_arg(arg, tr):
    # split "argName, type, rest"
    m = re.match(r"\s*([A-Za-z0-9_]+)\s*,\s*(plural|select|selectordinal)\s*,\s*(.*)$", arg, re.S)
    if not m:
        return "{" + arg + "}"  # simple placeholder, keep verbatim
    name, typ, rest = m.group(1), m.group(2), m.group(3)
    pieces = []
    i = 0
    while i < len(rest):
        if rest[i].isspace():
            i += 1
            continue
        if rest[i] == "{":
            j = _match_brace(rest, i)
            sub = rest[i + 1 : j]
            pieces.append("{" + _translate_msg(sub, tr) + "}")
            i = j + 1
        else:
            j = i
            while j < len(rest) and not rest[j].isspace() and rest[j] != "{":
                j += 1
            pieces.append(rest[i:j])  # selector keyword (=1, other, KEY…)
            i = j
    # rebuild: selectors and {submessages} separated by spaces
    rebuilt = []
    for p in pieces:
        if p.startswith("{"):
            rebuilt.append(p)
        else:
            rebuilt.append((" " if rebuilt else "") + p)
    body = ""
    for k, p in enumerate(pieces):
        if p.startswith("{"):
            body += " " + p
        else:
            body += (" " if body else "") + p
    return "{" + name + ", " + typ + ", " + body.strip() + "}"


def translate_many(strings, tr, batch_chars=4000):
    """Dedup identical strings, then translate the unique set (see _translate_unique)."""
    uniq = []
    index = {}
    for s in strings:
        if s not in index:
            index[s] = len(uniq)
            uniq.append(s)
    translated = _translate_unique(uniq, tr, batch_chars)
    out_map = {s: translated[i] for s, i in index.items()}
    return [out_map[s] for s in strings]


def _xlate_aligned(texts, tr):
    """Translate a list of single-line protected texts, keeping 1:1 alignment.

    Sends them as one newline-joined request. If the backend reflows line
    boundaries (common for RTL/CJK), the batch is split in half and retried
    recursively — so a misalignment costs a few extra requests, not a per-string
    storm. This keeps the total request count (and thus 429 risk) low.
    """
    if not texts:
        return []
    if len(texts) == 1:
        return [tr(texts[0])]
    out = tr("\n".join(texts)).split("\n")
    if len(out) == len(texts):
        return out
    mid = len(texts) // 2
    return _xlate_aligned(texts[:mid], tr) + _xlate_aligned(texts[mid:], tr)


def _translate_unique(strings, tr, batch_chars=4000):
    """Translate a list of leaf strings, batching non-ICU ones for throughput.

    ICU strings are translated individually (structure-aware). Everything else
    is placeholder-protected and translated in large newline-batched groups
    (see _xlate_aligned), then restored and placeholder-validated.
    """
    results = [None] * len(strings)
    pending = []  # (result_index, protected_text, mapping)

    for i, s in enumerate(strings):
        if not s.strip():
            results[i] = ("__VERBATIM__", s)
            continue
        if is_icu(s):
            results[i] = ("__ICU__", translate_string(s, tr))
            continue
        protected, mapping = _protect(s)
        if not re.sub(_SENT_RE, "", protected).strip():
            results[i] = ("__VERBATIM__", s)  # only placeholders / punctuation
            continue
        pending.append((i, protected, mapping))

    # group pending into char-bounded chunks, translate each chunk aligned
    chunk = []
    chunk_len = 0

    def run_chunk(c):
        if not c:
            return
        outs = _xlate_aligned([t for _, t, _ in c], tr)
        for (idx, _, mp), o in zip(c, outs):
            results[idx] = (o, mp)

    for item in pending:
        plen = len(item[1])
        if chunk and chunk_len + plen > batch_chars:
            run_chunk(chunk)
            chunk, chunk_len = [], 0
        chunk.append(item)
        chunk_len += plen + 1
    run_chunk(chunk)

    out = []
    for i, s in enumerate(strings):
        tag, payload = results[i]
        if tag == "__VERBATIM__" or tag == "__ICU__":
            out.append(payload)
        else:
            restored = _restore(tag, payload)
            cand = restored if top_placeholders(restored) == top_placeholders(s) else s
            # Never emit empty for a non-empty source (NMT drops punctuation-only
            # strings like "—" to ""). Fall back to the source in that case.
            out.append(cand if cand.strip() else s)
    return out


def translate_string(en, tr):
    """Translate one leaf string; guarantee placeholder parity or fall back."""
    if not en.strip():
        return en
    if is_icu(en):
        out = _translate_msg(en, tr)
    else:
        protected, mapping = _protect(en)
        if not re.sub(_SENT_RE, "", protected).strip():
            return en  # only placeholders, nothing to translate
        out = _restore(tr(protected), mapping)
    if top_placeholders(out) != top_placeholders(en):
        return en  # safety net: keep source rather than break interpolation
    return out if out.strip() else en  # never emit empty for a non-empty source


# ── backends ────────────────────────────────────────────────────────────────
class ArgosBackend:
    def __init__(self, code):
        import argostranslate.translate as t

        langs = t.get_installed_languages()
        en = next(l for l in langs if l.code == "en")
        tgt = next(l for l in langs if l.code == code)
        self._tr = en.get_translation(tgt)

    def __call__(self, text):
        return self._tr.translate(text)


import random

# Google language tags differ from our locale codes in a couple of cases.
_GOOGLE_TL = {"zh": "zh-CN"}


class GoogleBackend:
    """Unofficial translate_a endpoint. Single serial caller, gentle pacing."""

    def __init__(self, code, max_attempts=5):
        self.tl = _GOOGLE_TL.get(code, code)
        self.max_attempts = max_attempts

    def __call__(self, text):
        params = urllib.parse.urlencode(
            {"client": "gtx", "sl": "en", "tl": self.tl, "dt": "t", "q": text}
        )
        url = "https://translate.googleapis.com/translate_a/single?" + params
        delay = 10
        for attempt in range(self.max_attempts):
            try:
                req = urllib.request.Request(
                    url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}
                )
                with urllib.request.urlopen(req, timeout=30) as r:
                    body = r.read().decode("utf-8")
                data = json.loads(body)  # "sorry" HTML / 429 pages raise here
                out = "".join(seg[0] for seg in data[0] if seg[0])
                # Generous, jittered pacing — large batches mean few requests,
                # so we can afford to be slow per request to dodge 429s.
                time.sleep(5.0 + random.random() * 2.0)
                return out
            except Exception:
                time.sleep(delay + random.random() * 5)
                delay = min(delay * 2, 90)
        raise RuntimeError("google translate exhausted retries")


# Process-wide circuit breaker. When Google rate-limits us, we stop hammering
# it: argos-backed locales route straight to the offline model until the
# cooldown lapses, at which point one request re-probes Google.
_GOOGLE_DOWN_UNTIL = 0.0
_GOOGLE_COOLDOWN = 240.0


def _google_is_down():
    return time.time() < _GOOGLE_DOWN_UNTIL


def _trip_google():
    global _GOOGLE_DOWN_UNTIL
    _GOOGLE_DOWN_UNTIL = time.time() + _GOOGLE_COOLDOWN


def _clear_google():
    global _GOOGLE_DOWN_UNTIL
    _GOOGLE_DOWN_UNTIL = 0.0


class HybridBackend:
    """Google fast-path with an offline argos safety net + circuit breaker.

    When an argos model exists, a Google failure trips a process-wide cooldown
    during which we use argos directly — so a rate-limit costs one short probe,
    not a multi-minute backoff on every batch. Languages without an argos model
    have no fallback, so they retry Google patiently (waiting blocks out).
    """

    def __init__(self, code):
        self.code = code
        try:
            self.argos = ArgosBackend(code)  # argos uses plain "zh"
        except Exception:
            self.argos = None
        # Few attempts when argos can cover us (fail fast → trip breaker);
        # many when Google is the only option.
        self.google = GoogleBackend(code, max_attempts=2 if self.argos else 12)

    def __call__(self, text):
        # Force-argos mode: skip Google entirely for argos-capable locales
        # (used by the parallel offline runner to avoid 429 overhead).
        if self.argos is not None and os.environ.get("I18N_FORCE_ARGOS"):
            return html.unescape(self.argos(text))
        if self.argos is not None and _google_is_down():
            return html.unescape(self.argos(text))
        try:
            out = self.google(text)
            if self.argos is not None:
                _clear_google()  # probe succeeded
        except Exception:
            if self.argos is None:
                raise
            _trip_google()
            out = self.argos(text)
        # Translators HTML-escape quotes/apostrophes (&#39;, &quot;); undo that.
        # Our sentinels (QQnQQ) contain no entities, so they survive.
        return html.unescape(out)


def make_backend(code):
    return HybridBackend(code)
