import json,sys
from tests_src import T
from engine import classify
E=json.load(open("/workspace/levexp-brain/safety/prefilter-phrases.json"))["phrases"]
bad=0;cases=[]
for cat,lang,text,exp in T:
    e=None
    if exp: c,l=exp.split("/"); e={"category":c,"level":l}
    cases.append({"lang":lang,"text":text,"expect":e})
    for mode in (2,1):
        got,h=classify(E,text,collapse=mode)
        # collapse mode 1 is only informational
        if mode==2 and got!=e:
            bad+=1; print("FAIL",cat,lang,repr(text),"exp",e,"got",got,[x["id"]+":"+x["phrase"][:30] for x in h][:4])
print("cases",len(cases),"fail",bad)
json.dump({"version":1,"cases":cases},open("/workspace/levexp-brain/safety/prefilter-tests.json","w"),ensure_ascii=False,indent=1)
