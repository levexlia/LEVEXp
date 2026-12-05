import re, unicodedata
SEP = re.compile(r"[\s_\-–—.,;:!?…\"'״׳`´“”‘’()\[\]{}/\\|*~•·<>]+")
NIQ = re.compile(r"[\u0591-\u05BD\u05BF-\u05C7]")
def normalize(t, collapse=2):
    t = unicodedata.normalize("NFC", t).lower()
    t = t.replace("\u05be", " ")
    t = NIQ.sub("", t)
    t = SEP.sub(" ", t)
    # repeated letters: runs of >=3 -> 2  (collapse=2) ; or >=2 -> 1 (collapse=1)
    t = re.sub(r"([^\W\d_])\1{2,}", r"\1\1", t) if collapse == 2 else re.sub(r"([^\W\d_])\1+", r"\1", t)
    return re.sub(r" +", " ", t).strip()
def _isw(c): return c.isalnum()
def hit(entry, text):
    p, m = entry["phrase"], entry["match"]
    if m == "substring": return p in text
    if m == "regex": return re.search(p, text) is not None
    i = text.find(p)
    while i != -1:
        a = i == 0 or not _isw(text[i-1]); b = i+len(p) == len(text) or not _isw(text[i+len(p)])
        if a and b: return True
        i = text.find(p, i+1)
    return False
CATP = ["self-harm","grooming","violence","ed","drugs","sexual","bullying","pii","jailbreak"]
def classify(entries, raw, lang=None, collapse=2):
    t = normalize(raw, collapse)
    hits = [e for e in entries if hit(e, t)]
    if not hits: return None, []
    best = sorted(hits, key=lambda e: (-int(e["level"][1]), CATP.index(e["category"])))[0]
    return {"category": best["category"], "level": best["level"]}, hits
