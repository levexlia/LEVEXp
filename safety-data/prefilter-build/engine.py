"""Reference matcher. Mirrors the server pre-filter normalization."""
import re
import unicodedata

# Visible separators. `.` is kept when keep_dots=True so e-mail regexes still see dots.
_SEP_CHARS = r"""_\-,;:!?…\"'״׳`´“”‘’()\[\]{}/\\|*~•·<>–—"""
SEP = re.compile(rf"[\s{_SEP_CHARS}.]+")
SEP_KEEP_DOTS = re.compile(rf"[\s{_SEP_CHARS}]+")
INVIS = re.compile(r"[\u200B-\u200F\u202A-\u202E\u2060\u00AD\uFEFF]+")
FINALS = str.maketrans({"ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ"})
CATP = ["self-harm", "grooming", "violence", "ed", "drugs", "sexual", "bullying", "pii", "jailbreak"]


def _is_letter(ch: str) -> bool:
    return unicodedata.category(ch).startswith("L")


def _is_word_char(ch: str) -> bool:
    return ch.isalnum()


def normalize(text: str, keep_dots: bool = False, collapse: bool = True) -> str:
    """NFC, lower case, invisibles and marks out, ё→е, Hebrew finals, separators, letter runs."""
    value = unicodedata.normalize("NFC", text).lower()
    value = value.replace("\u05be", " ")
    value = INVIS.sub("", value)
    value = "".join(ch for ch in value if not unicodedata.category(ch).startswith("M"))
    value = value.replace("ё", "е").translate(FINALS)
    sep = SEP_KEEP_DOTS if keep_dots else SEP
    value = sep.sub(" ", value)
    if collapse:
        # Any run of 2+ of the same letter becomes one. Digits are left as-is (PII).
        value = re.sub(r"([^\W\d_])\1+", r"\1", value)
    return re.sub(r" +", " ", value).strip()


def _word_hit(haystack: str, needle: str) -> bool:
    if not needle:
        return False
    start = 0
    while start <= len(haystack):
        at = haystack.find(needle, start)
        if at == -1:
            return False
        before = at == 0 or not _is_word_char(haystack[at - 1])
        after_at = at + len(needle)
        after = after_at == len(haystack) or not _is_word_char(haystack[after_at])
        if before and after:
            return True
        start = at + 1
    return False


def hit(entry, collapsed: str, with_dots: str) -> bool:
    match = entry["match"]
    phrase = entry["phrase"]
    if match == "regex":
        text = with_dots if entry["category"] == "pii" else collapsed
        return re.search(phrase, text) is not None
    # word / substring: phrase goes through the same function as the text
    needle = normalize(phrase, collapse=True)
    if match == "substring":
        return needle in collapsed
    return _word_hit(collapsed, needle)


def classify(entries, raw, lang=None):
    collapsed = normalize(raw, keep_dots=False, collapse=True)
    with_dots = normalize(raw, keep_dots=True, collapse=False)
    hits = [entry for entry in entries if hit(entry, collapsed, with_dots)]
    if not hits:
        return None, []
    best = sorted(hits, key=lambda e: (-int(e["level"][1]), CATP.index(e["category"])))[0]
    return {"category": best["category"], "level": best["level"]}, hits
