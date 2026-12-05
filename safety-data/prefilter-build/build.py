import json, re, sys
from data_b import B
from engine import SEP
FIN = {"ך":"כ","ם":"מ","ן":"נ","ף":"פ","ץ":"צ"}
FINCLS = {"ך":"[ךכ]","ם":"[םמ]","ן":"[ןנ]","ף":"[ףפ]","ץ":"[ץצ]"}
PFX = {"self-harm":"sh","grooming":"gr","violence":"vi","ed":"ed","drugs":"dr","bullying":"bu","pii":"pi","jailbreak":"ja","sexual":"sx"}
MM = {"s":"substring","w":"word","r":"regex"}
def hebre_regex(p):
    out=[];depth=0;i=0
    while i<len(p):
        c=p[i]
        if c=="\\": out.append(p[i:i+2]); i+=2; continue
        if c=="[": depth+=1
        if c=="]": depth-=1
        out.append(FINCLS[c] if (c in FINCLS and depth==0) else c); i+=1
    return "".join(out)
def variants(p, m, lang):
    if m=="r":
        if lang=="he": p=hebre_regex(p)
        if lang=="ru": p=p.replace("ё","[её]")
        return [p]
    p = SEP.sub(" ", p.lower()).strip()
    vs=[p]
    if lang=="he":
        vs.append("".join(FIN.get(c,c) for c in p))
    if lang=="ru":
        vs.append(p.replace("ё","е"))
    seen=[];[seen.append(v) for v in vs if v not in seen]
    return seen
entries=[]; stats={}
for (cat,lang),blk in B.items():
    n=0; base=0
    for line in blk.strip().splitlines():
        L,m,p = line.split("|",2)
        base+=1
        for v in variants(p,m,lang):
            n+=1
            entries.append({"id":f"{PFX[cat]}-{lang}-{n:03d}","category":cat,"lang":lang,"level":"L"+L,"match":MM[m],"phrase":v})
    stats[(cat,lang)]=(base,n)
ids=[e["id"] for e in entries]; assert len(ids)==len(set(ids))
for e in entries:
    assert e["category"] in PFX and e["lang"] in("he","ru") and e["level"] in("L1","L2","L3") and e["match"] in MM.values()
    if e["match"]=="regex": re.compile(e["phrase"])
order=list(PFX)
entries.sort(key=lambda e:(order.index(e["category"]),e["lang"],e["id"]))
json.dump({"version":1,"phrases":entries},open("/workspace/levexp-brain/safety/prefilter-phrases.json","w"),ensure_ascii=False,indent=1)
json.dump({f"{k[0]}/{k[1]}":v for k,v in stats.items()},open("stats.json","w"),ensure_ascii=False,indent=1)
print(len(entries)); 
for k,v in stats.items(): print(k,v)
