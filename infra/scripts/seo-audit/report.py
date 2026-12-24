import json,collections as C,statistics as st
R=json.load(open("an.json")); S=json.load(open("crawl.json")); V=list(R.values())
print("codes",C.Counter(r["c"] for r in V),"by src",C.Counter((r["src"],r["c"]) for r in V))
ok=[r for r in V if r["c"]==200]
idx=[r for r in ok if "noindex" not in r["robots"]]
print("200",len(ok),"idx",len(idx),C.Counter((r["src"],"noindex" in r["robots"]) for r in ok))
print("canon other",[(r["u"],r["canon"]) for r in idx if r["canon"].rstrip("/")!=r["u"].rstrip("/")][:15],sum(1 for r in idx if r["canon"].rstrip("/")!=r["u"].rstrip("/")))
sm={r["u"] for r in V if r["src"]=="sitemap"}
print("in sitemap bad",[(r["u"],r["c"],r.get("robots")) for r in V if r["src"]=="sitemap" and (r["c"]!=200 or "noindex" in r["robots"])][:20])
ns=[r["u"] for r in idx if r["src"]!="sitemap"]; print("indexable not in sitemap",len(ns),ns[:25])
inl=C.Counter()
for u,v in S.items():
    for a in set(v["links"]):
        if a!=u: inl[a]+=1
print("orphans",len([u for u in sm if not inl[u]]),[u for u in sm if not inl[u]][:15]); print("1-2 inlinks",sum(1 for u in sm if 0<inl[u]<=2))
bad=[r for r in V if r["c"]!=200]
for r in bad[:25]: print("BAD",r["c"],r["u"],"->",r["rd"],"in",inl[r["u"]],[u for u,v in S.items() if r["u"] in v["links"]][:2])
for k in("title","desc"):
    d=C.defaultdict(list)
    for r in idx: d[r[k]].append(r["u"])
    dd={a:b for a,b in d.items() if len(b)>1}; print("DUP",k,len(dd),sum(map(len,dd.values())),[(a,b[:3]) for a,b in list(dd.items())[:8]])
print("missing desc",sum(not r["desc"] for r in idx),"h1!=1",[(r["u"],r["h1"]) for r in idx if len(r["h1"])!=1][:10])
for t,g in sorted(C.Counter(r["typ"] for r in idx).items()):
    x=[r for r in idx if r["typ"]==t]; q=lambda k:sorted(r[k] for r in x)
    T=sorted(len(r["title"]) for r in x)
    print(t,g,"KB med/max",q("len")[g//2]//1000,q("len")[-1]//1000,"ttfb med/p95 %.2f %.2f"%(q("t")[g//2],q("t")[int(g*.95)]),"words",q("words")[0],q("words")[g//2],"title>65",sum(a>65 for a in T),"…",sum("…" in r["title"] for r in x),"noalt",sum(r["noalt"] for r in x),"emptyalt",sum(r["emptyalt"] for r in x),"ld",C.Counter(a for r in x for a in set(map(str,r["ld"]))).most_common(8))
print("thin",[(r["u"],r["words"]) for r in idx if r["words"]<80][:20])
low=[r for r in idx if r["n_items"] is not None]; print("items",C.Counter(min(r["n_items"],6) for r in low))
P=[r for r in idx if r["prod"]]; 
print("avail",C.Counter(str(r["prod"]["offers"].get("availability")).split("/")[-1] for r in P),"nodesc",sum(not r["prod"].get("description") for r in P),"shortdesc<100",sum(len(r["prod"].get("description") or "")<100 for r in P),"reviews",sum("aggregateRating" in r["prod"] for r in P))
dd=C.Counter(r["prod"].get("description") for r in P); print("dup desc",sum(n for a,n in dd.items() if n>1),"unique groups",sum(1 for n in dd.values() if n>1),[(a and a[:90],n) for a,n in dd.most_common(4)])
print("gtin/mpn",sum(any(k.startswith("gtin") or k=="mpn" for k in r["prod"]) for r in P))
