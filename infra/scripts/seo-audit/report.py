import json,collections as C,statistics as st
R=json.load(open("an.json")); S=json.load(open("crawl.json")); B="https://laflamme.ru"
# Страницы списков 2+ (?page=N) считаются отдельно: основные цифры сравнимы с прошлыми замерами
ALL=list(R.values()); V=[r for r in ALL if r.get("page",1)==1]; PG=[r for r in ALL if r.get("page",1)>1]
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
print("Location не один",[(r["u"],r["nloc"],r["rd"]) for r in ALL if 300<=r["c"]<400 and r.get("nloc",1)!=1][:10])
nx=[r["u"] for r in ok if "noindex" in r["robots"]]; print("внутренние адреса noindex",len([u for u in nx if inl[u]]),nx[:10])
print("title с …",sum("…" in r["title"] for r in idx),"у списков",[r["title"] for r in idx if "…" in r["title"] and r["n_items"] is not None])
if PG:
    good=[r for r in PG if r["c"]==200]; t=C.Counter(r["title"] for r in ok+good)
    print("ПАГИНАЦИЯ страниц",len(PG),C.Counter(r["c"] for r in PG),"canonical не на себя",[r["u"] for r in good if r["canon"]!=r["u"]],"noindex",sum("noindex" in r["robots"] for r in good),"title с …",[r["title"] for r in good if "…" in r["title"]],"title повторяется",[r["u"] for r in good if t[r["title"]]>1])
    lists=C.defaultdict(list)
    for r in good: lists[r["u"].split("?")[0]].append(r)
    miss=[]
    for u,x in lists.items():
        a=[i for r in [R[u],*x] for i in r["items"]]
        if len(set(a))!=R[u]["n_items"]: miss.append((u,R[u]["n_items"],len(a),len(set(a))))
    print("  товаров на всех страницах ≠ заявленному:",miss)
try:
    pr=json.load(open("probes.json")); print("  после последней страницы не 404:",{u:c for u,c in pr.items() if c!=404} or "нет",f"(проверено {len(pr)})")
except FileNotFoundError: pass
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
P=[r for r in idx if r["prod"]]; pp=[r["prod"] for r in P]
print("разметка товаров",C.Counter(p["kind"] for p in pp),"наличие",C.Counter(p["offers"]["availability"] for p in pp),"вариантов",sum(p["offers"]["offerCount"] or 0 for p in pp),"из них отдельными Offer",sum(len(p["offers"]["by_size"]) for p in pp),"наличие по размерам",C.Counter(v["availability"] for p in pp for v in p["offers"]["by_size"]))
print("ошибки разметки",C.Counter(e for p in pp for e in p["errors"]),"доставка",sum(p["shipping"] for p in pp),"отзывы",sum(p["reviews"] for p in pp),"gtin/mpn",sum(bool(p["gtin"] or p["mpn"]) for p in pp))
print("магазин: координаты",sum(bool(r["store"] and r["store"]["geo"]) for r in ok),"доставка",sum(bool(r["store"] and r["store"]["shipping"]) for r in ok),"из",len(ok))
print("описаний нет",sum(not p["description"] for p in pp),"короче 100",sum(len(p["description"] or "")<100 for p in pp))
dd=C.Counter(p["description"] for p in pp); print("повторы описаний",sum(n for a,n in dd.items() if n>1),"групп",sum(1 for n in dd.values() if n>1))
