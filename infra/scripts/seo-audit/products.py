import json,gzip,re,collections as C
from lxml import html as L
R=json.load(open("an.json"));S=json.load(open("crawl.json"));O={}
for u,r in R.items():
    if not r.get("prod"): continue
    d=L.fromstring(gzip.open(f"html/{S[u]['h']}.gz").read(),parser=L.HTMLParser(encoding="utf8"))
    T=lambda e:" ".join(e.text_content().split())
    x={}
    for dl in d.xpath("//dl"):
        for a,b in zip(dl.xpath("./dt"),dl.xpath("./dd")): x[T(a)]=T(b)
    acc={T(s.xpath("./summary")[0]):s for s in d.xpath("//details[summary]")}
    desc=[T(p) for p in acc["Описание"].xpath(".//p")] if "Описание" in acc else []
    main=T(d.xpath("//main")[0]) if d.xpath("//main") else ""
    pre=re.search(r"[^.]{0,60}[Пп]редзаказ[^.]{0,120}",main)
    O[u]=dict(name=r["prod"]["name"],desc=" ".join(desc),specs=x,offers=r["prod"]["offers"],pre=pre and pre[0],title=r["title"],meta=r["desc"])
json.dump(O,open("prod.json","w"),ensure_ascii=False)
E=lambda f:sum(1 for v in O.values() if f(v))
print(len(O),C.Counter(k for v in O.values() for k in v["specs"]).most_common(25))
print("состав",E(lambda v:any("%" in t for t in v["specs"].values())),"состав в тексте",E(lambda v:"%" in v["desc"]))
sh=[v for v in O.values() if len(v["desc"])<150]; print("short<150",len(sh),"из них с составом",sum(any("%" in t for t in v["specs"].values()) for v in sh))
print("fit in text",E(lambda v:re.search(r"fit|посадк|крой|силуэт|оверсайз|свободн",v["desc"],re.I)))
q=C.Counter(v["desc"] for v in O.values()); g=C.defaultdict(list)
for v in O.values():
    if q[v["desc"]]>1: g[v["desc"]].append(v["name"])
sameModel=0
for n in g.values():
    k={" ".join(x.split()[:-2]) for x in n}; sameModel+= len(n) if len(k)<=2 else 0
print("dup products",sum(map(len,g.values())),"~colour variants",sameModel)
pr=[(u.split("/")[-1],v["offers"].get("availabilityStarts"),v["pre"]) for u,v in O.items() if "PreOrder" in v["offers"]["availability"]]
print("pre",len(pr),C.Counter(p[1] for p in pr)); print(pr[:3])
print("size-level preorder pages",E(lambda v:v["pre"] and "PreOrder" not in v["offers"]["availability"]))
print("price differs by size",E(lambda v:v["offers"]["lowPrice"]!=v["offers"]["highPrice"]))
print("name lens >50",E(lambda v:len(v["name"])>50),">70",E(lambda v:len(v["name"])>70),max(len(v["name"]) for v in O.values()))
for t in ("quater","greeen","beenie","sweatshit","t-shrit","jaket","hooide","pertext","jogers"): print(t,E(lambda v:t in v["name"].lower()),end="; ")
w=C.Counter(x for v in O.values() for x in re.findall(r"[A-Za-z]{4,}",v["name"])); print("\nrare",[a for a,n in w.items() if n==1][:400])
