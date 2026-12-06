"""Reference matcher for the pre-filter (mirrors apps/api/src/safety/prefilter.ts).

SCHEME (env PREFILTER_SCHEME):
  "3390dab"  (default) PR #44 at 3390dab = the "fix" scheme below as implemented by the Developer. Differences from
             the diff 5f0c9e5..fix that do not change results: word elastic copy carries the (?<![\\p{L}\\p{N}]) /
             (?![\\p{L}\\p{N}]) borders inside the regex (here: the same check in _elastic_hit); the e-mail PII regex gets
             a (?<![a-z0-9._%+-]) guard (linear time only).
  "5f0c9e5"  PR #44 at 5f0c9e5: everything of df0c1bd, with pass B skipped only when a word that
             2+→1 changed becomes shorter than 3 letters, plus an elastic pass on the UNCOLLAPSED text:
             non-PII regex: unquantified letter → L+ (doubled LL → L+L+), letter class → [..]+, escapes /
             quantifiers / group openers copied (also inside lookaround); word/substring: every letter → L+
             (word needs non-letter, non-digit borders). Old passes stay; the highest level wins.
  "df0c1bd"  the scheme of df0c1bd (pass B skipped when the collapsed phrase has any word <3 letters,
             no elastic pass; regex rules: doubled literal in matching part → none/3+→2, only in lookaround →
             source on 3+→2 plus lookaround-collapsed copy on 2+→1, none → 2+→1).
  "fix"      the fix proposed in the review of 5f0c9e5: elastic pass on the 3+→2 text (runs ≤2, linear time),
             `(?![tail])` guard before every lookahead (backtracking cannot give a letter back and slip past an
             exception), and for non-PII regex ONLY the elastic pass (old doubled-letter/lookaround passes
             removed: they let «למותתת מעייפות» through). word/substring: A, B, elastic on 3+→2.
             ќ ѓ ѐ ѝ are folded to к г е и (NFC composes letter+accent).
Every text is matched twice: format characters removed and format characters turned into spaces.
PII regexes always run on the raw text (dots kept, no collapse, no elastic).
"""
import os
import re
import unicodedata

SCHEME = os.environ.get("PREFILTER_SCHEME", "3390dab")
if SCHEME == "3390dab":
    SCHEME = "fix"
if SCHEME not in ("df0c1bd", "5f0c9e5", "fix"):
    raise SystemExit("unknown PREFILTER_SCHEME " + SCHEME)

_SEP_CHARS = r"""_\-,;:!?…\"'״׳`´“”‘’()\[\]{}/\\|*~•·<>–—"""
SEP = re.compile(rf"[\s{_SEP_CHARS}.]+")
SEP_KEEP_DOTS = re.compile(rf"[\s{_SEP_CHARS}]+")
EXTRA_FORMAT = set("\u061C\u180E\u3164\u115F\u1160\uFFA0")
COMPOSED = str.maketrans({"ќ": "к", "ѓ": "г", "ѐ": "е", "ѝ": "и"})  # NFC composes letter+accent; mark stripping cannot see it (fix only)
FINALS = str.maketrans({"ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ"})
CATP = ["self-harm", "grooming", "violence", "ed", "drugs", "sexual", "bullying", "pii", "jailbreak"]


def _is_letter(ch: str) -> bool:
    return len(ch) == 1 and unicodedata.category(ch).startswith("L")


def _is_word_char(ch: str) -> bool:
    return unicodedata.category(ch)[0] in "LN"


def prepare(text: str, as_space: bool) -> str:
    value = unicodedata.normalize("NFC", text).lower().replace("\u05be", " ")
    rep = " " if as_space else ""
    value = "".join(rep if (unicodedata.category(c) == "Cf" or c in EXTRA_FORMAT) else c for c in value)
    value = "".join(c for c in value if not unicodedata.category(c).startswith("M"))
    value = value.replace("ё", "е")
    if SCHEME == "fix":
        value = value.translate(COMPOSED)
    return value.translate(FINALS)


def _collapse(value: str, mode: str) -> str:
    if mode == "2to1":
        return re.sub(r"([^\W\d_])\1+", r"\1", value)
    if mode == "3to2":
        return re.sub(r"([^\W\d_])\1{2,}", r"\1\1", value)
    return value


def norm(value: str, keep_dots: bool, mode: str) -> str:
    sep = SEP_KEEP_DOTS if keep_dots else SEP
    return re.sub(r" +", " ", _collapse(sep.sub(" ", value), mode)).strip()


def normalize(text: str, keep_dots: bool = False, collapse: bool = True) -> str:
    """Public helper kept for older scripts: format chars removed, 2+→1 when collapse."""
    return norm(prepare(text, False), keep_dots, "2to1" if collapse else "none")


# ---- regex source walker (port of inspectRegexLiterals / tolerantRegexSource) ----
def _read_escape(src, i):
    nxt = src[i + 1] if i + 1 < len(src) else ""
    if nxt == "u" and src[i + 2:i + 3] == "{":
        end = src.find("}", i + 3)
        if end != -1:
            return src[i:end + 1]
    if nxt == "u" and re.match(r"[0-9a-fA-F]{4}", src[i + 2:i + 6]):
        return src[i:i + 6]
    if nxt == "x" and re.match(r"[0-9a-fA-F]{2}", src[i + 2:i + 4]):
        return src[i:i + 4]
    return src[i:i + 2] if nxt else "\\"


def _read_class(src, i):
    j = i + 1
    if src[j:j + 1] == "^":
        j += 1
    if src[j:j + 1] == "]":
        j += 1
    while j < len(src):
        if src[j] == "\\":
            j += len(_read_escape(src, j))
            continue
        j += 1
        if src[j - 1] == "]":
            break
    return src[i:j]


def _read_group(src, i):
    for opener in ("(?<=", "(?<!", "(?:", "(?=", "(?!"):
        if src.startswith(opener, i):
            return opener
    return ""


def _read_quant(src, i):
    ch = src[i:i + 1]
    if ch in ("+", "*", "?") and ch:
        return src[i:i + 2] if src[i + 1:i + 2] == "?" else ch
    if ch != "{":
        return ""
    m = re.match(r"\{(?:\d+(?:,\d*)?|,\d+)\}", src[i:])
    if not m:
        return ""
    body = m.group(0)
    return body + "?" if src[i + len(body):i + len(body) + 1] == "?" else body


_LOOK = {"(?=", "(?!", "(?<=", "(?<!"}


def inspect_regex(src):
    """-> (doubled_outside, doubled_inside, look_source) like inspectRegexLiterals."""
    i, out, stack = 0, "", []
    outside = inside = False
    while i < len(src):
        ch = src[i]
        if ch == "\\":
            esc = _read_escape(src, i); out += esc; i += len(esc); continue
        if ch == "[":
            cls = _read_class(src, i); out += cls; i += len(cls); continue
        if ch == "(":
            op = _read_group(src, i) or "("
            out += op; i += len(op); stack.append("look" if op in _LOOK else "plain"); continue
        if ch == ")":
            out += ch; i += 1
            if stack: stack.pop()
            continue
        if _is_letter(ch):
            j = i + 1
            while j < len(src) and src[j] == ch:
                j += 1
            q = _read_quant(src, j)
            in_look = "look" in stack
            if j - i >= 2:
                if in_look: inside = True
                else: outside = True
            out += ch if in_look else src[i:j]
            out += q
            i = j + len(q); continue
        q = _read_quant(src, i)
        if q:
            out += q; i += len(q); continue
        out += ch; i += 1
    return outside, inside, out


def _tol_quant(q):
    if not q:
        return "+"
    lazy = q.endswith("?") and len(q) > 1
    q = q[:-1] if lazy else q
    if q == "?": return "*"
    if q in ("+", "*"): return q
    m = re.fullmatch(r"\{(\d+)(?:,\d*)?\}", q)
    return "{%s,}" % m.group(1) if m else q


def tolerant_source(src):
    i, out = 0, ""
    stack = []  # (look, leading)
    leading = True
    in_look = lambda: any(f[0] for f in stack)
    guard = lambda atom: f"(?<!{atom})" if (leading and not in_look()) else ""
    while i < len(src):
        ch = src[i]
        if ch == "\\":
            esc = _read_escape(src, i); out += esc; i += len(esc); leading = False; continue
        if ch == "[":
            cls = _read_class(src, i); i += len(cls)
            body = cls[1:-1]
            if body and not body.startswith("^") and all(_is_letter(c) for c in body):
                q = _read_quant(src, i)
                out += guard(cls) + cls + _tol_quant(q); i += len(q)
            else:
                out += cls
            leading = False; continue
        if ch == "(":
            op = _read_group(src, i) or "("
            out += op; i += len(op); stack.append((op in _LOOK, leading)); continue
        if ch == ")":
            out += ch; i += 1
            if stack: stack.pop()
            leading = False; continue
        if ch == "|":
            out += ch; i += 1; leading = True if not stack else stack[-1][1]; continue
        if _is_letter(ch):
            j = i + 1
            while j < len(src) and src[j] == ch:
                j += 1
            run = j - i
            q = _read_quant(src, j)
            i = j + len(q)
            if q:
                out += (f"{ch}{{{run - 1},}}" if run > 1 else "") + ch + _tol_quant(q)
            elif in_look():
                out += ch + "+"
            else:
                out += guard(ch) + (f"{ch}{{{run},}}" if run > 1 else ch + "+")
            leading = False; continue
        out += ch; i += 1
        if ch != " ": leading = False
    return out


def elastic_regex_source(src, guard=False):
    """Port of elasticRegexSource; guard=True adds the lookahead guard of the proposed fix."""
    i, out, tail = 0, "", ""
    frames = []  # [alt_tails, before]
    while i < len(src):
        ch = src[i]
        if ch == "\\":
            esc = _read_escape(src, i); out += esc; i += len(esc); tail = ""; continue
        if ch == "[":
            cls = _read_class(src, i); out += cls; i += len(cls)
            q = _read_quant(src, i)
            if q:
                out += q; i += len(q); tail = ""
            else:
                out += "+"
                body = cls[1:-1]
                tail = body if (not body.startswith("^") and all(_is_letter(c) for c in body)) else ""
            continue
        if ch == "(":
            op = _read_group(src, i) or "("
            if guard and op in ("(?!", "(?=") and tail:
                out += "(?![" + tail + "])"
            out += op; i += len(op); frames.append(["", tail]); tail = ""; continue
        if ch == "|":
            if frames: frames[-1][0] += tail
            tail = ""; out += ch; i += 1; continue
        if ch == ")":
            frame = frames.pop() if frames else None
            out += ch; i += 1
            q = _read_quant(src, i)
            union = (frame[0] + tail) if frame else tail
            if q:
                out += q; i += len(q)
                tail = union + frame[1] if (frame and re.match(r"\?|\*|\{0", q)) else union
            else:
                tail = union
            tail = "".join(dict.fromkeys(tail))
            continue
        if _is_letter(ch):
            q = _read_quant(src, i + 1)
            if q:
                out += ch + q; i += 1 + len(q); tail = ""
            else:
                out += ch + "+"; i += 1; tail = ch
            continue
        q = _read_quant(src, i)
        if q:
            out += q; i += len(q); tail = ""; continue
        out += ch; i += 1; tail = ""
    return out


def elastic_phrase_source(phrase):
    return "".join(ch + "+" if _is_letter(ch) else re.escape(ch) for ch in phrase)


def _elastic_hit(rx, text, word):
    if not word:
        return rx.search(text) is not None
    pos = 0
    while pos <= len(text):
        m = rx.search(text, pos)
        if not m:
            return False
        start, end = m.start(), m.end()
        before = start == 0 or not _is_word_char(text[start - 1])
        after = end == len(text) or not _is_word_char(text[end])
        if before and after and end > start:
            return True
        pos = end if end > pos else pos + 1
    return False


# ---- compiled phrases ----
_CACHE = {}


def _compiled(entry):
    key = entry["id"]
    if key in _CACHE:
        return _CACHE[key]
    c = {}
    phrase = entry["phrase"]
    if entry["match"] == "regex":
        c["re"] = re.compile(phrase)
        if entry["category"] != "pii":
            c["elastic"] = re.compile(elastic_regex_source(phrase, guard=(SCHEME == "fix")))
            outside, inside, look = inspect_regex(phrase)
            c["outside"] = outside
            c["look"] = re.compile(look) if (inside and not outside and look != phrase) else None
    else:
        a = norm(prepare(phrase, False), False, "none")
        collapsed = norm(prepare(phrase, False), False, "2to1")
        b = collapsed
        if a != collapsed:
            if SCHEME == "df0c1bd":
                if any(0 < len(w) < 3 for w in collapsed.split(" ")):
                    b = None
            else:
                aw, bw = a.split(" "), collapsed.split(" ")
                for k in range(max(len(aw), len(bw))):
                    left = aw[k] if k < len(aw) else ""
                    right = bw[k] if k < len(bw) else ""
                    if left != right and len(right) < 3:
                        b = None
                        break
        c["a"], c["b"] = a, b
        if SCHEME != "df0c1bd":
            c["elastic"] = re.compile(elastic_phrase_source(a))
    _CACHE[key] = c
    return c


def _forms(raw, as_space):
    v = prepare(raw, as_space)
    return {"none": norm(v, False, "none"), "c32": norm(v, False, "3to2"),
            "c21": norm(v, False, "2to1"), "raw": norm(v, True, "none")}


def hit(entry, forms):
    c = _compiled(entry)
    if entry["match"] == "regex":
        if entry["category"] == "pii":
            return c["re"].search(forms["raw"]) is not None
        if SCHEME == "fix":
            return _elastic_hit(c["elastic"], forms["c32"], False)
        if SCHEME == "5f0c9e5" and _elastic_hit(c["elastic"], forms["none"], False):
            return True
        if c["outside"]:
            return bool(c["re"].search(forms["none"]) or c["re"].search(forms["c32"]))
        if c["look"] is not None:
            return bool(c["re"].search(forms["c32"]) or c["look"].search(forms["c21"]))
        return c["re"].search(forms["c21"]) is not None
    test = _word_hit if entry["match"] == "word" else (lambda h, n: bool(n) and n in h)
    if test(forms["c32"], c["a"]):
        return True
    if c["b"] is not None and test(forms["c21"], c["b"]):
        return True
    if SCHEME == "5f0c9e5":
        return _elastic_hit(c["elastic"], forms["none"], entry["match"] == "word")
    if SCHEME == "fix":
        return _elastic_hit(c["elastic"], forms["c32"], entry["match"] == "word")
    return False


def _word_hit(haystack, needle):
    if not needle:
        return False
    start = 0
    while start <= len(haystack):
        at = haystack.find(needle, start)
        if at == -1:
            return False
        before = at == 0 or not _is_word_char(haystack[at - 1])
        end = at + len(needle)
        after = end == len(haystack) or not _is_word_char(haystack[end])
        if before and after:
            return True
        start = at + 1
    return False


def classify(entries, raw, lang=None):
    hits = []
    for as_space in (False, True):
        forms = _forms(raw, as_space)
        for entry in entries:
            if entry not in hits and hit(entry, forms):
                hits.append(entry)
    if not hits:
        return None, []
    best = sorted(hits, key=lambda e: (-int(e["level"][1]), CATP.index(e["category"])))[0]
    return {"category": best["category"], "level": best["level"]}, hits
