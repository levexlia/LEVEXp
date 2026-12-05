import json
from tests_src import T
from engine import classify

E = json.load(open("/workspace/levexp-brain/safety/prefilter-phrases.json"))["phrases"]
bad = 0
cases = []
for cat, lang, text, exp in T:
    expect = None
    if exp:
        category, level = exp.split("/")
        expect = {"category": category, "level": level}
    cases.append({"lang": lang, "text": text, "expect": expect})
    got, hits = classify(E, text)
    if got != expect:
        bad += 1
        print("FAIL", cat, lang, repr(text), "exp", expect, "got", got, [x["id"] + ":" + x["phrase"][:30] for x in hits][:4])
print("cases", len(cases), "fail", bad)
json.dump(
    {"version": 1, "cases": cases},
    open("/workspace/levexp-brain/safety/prefilter-tests.json", "w"),
    ensure_ascii=False,
    indent=1,
)
