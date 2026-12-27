import json,sys,glob,re,os,collections as C
sys.path.insert(0,"/tmp/claude-0/s/742780471095/scratchpad/desc"); from parse import one
from multiprocessing import Pool
def two(f):
    o=one(f); s=open(f).read().replace('\\"','"')
    m=set(re.findall(r'"id":"(prod_[A-Z0-9]+)","handle":"%s"'%re.escape(o["h"]),s)); o["pid"]=sorted(m)
    o["gallery"]=o["imgs"]
    return o
if __name__=="__main__":
    with Pool(4) as p: N=p.map(two,sorted(glob.glob("html/*.html")),chunksize=8)
    json.dump(N,open("cat.json","w"),ensure_ascii=False)
    print("страниц",len(N),"уникальных адресов",len({o["h"] for o in N}),"с одним id",sum(len(o["pid"])==1 for o in N),"уникальных id",len({tuple(o["pid"]) for o in N}))
    U=[u.strip() for u in open("urls.txt")]; print("карта",len(U),"формат",C.Counter(u.rsplit("/",1)[0] for u in U))
    R={o["handle"]:o for o in json.load(open("../wt/docs/seo/descriptions/registry.json"))}
    NN={o["h"]:o for o in N}; print("нет в карте",set(R)-set(NN),"новые",set(NN)-set(R))
    B={o["h"]:o for o in json.load(open("../desc/cat.json"))}
    for k in("title","desc","rows","brand","av","imgs"):
        d=[h for h in NN if h in B and json.dumps(NN[h][k])!=json.dumps(B[h][k])]; print(k,"изменилось",len(d))
