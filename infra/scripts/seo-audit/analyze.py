import json,gzip,re,collections as C,html
from lxml import html as L
from web import SITE as B
from ld import flatten, product
S=json.load(open("crawl.json")); R={}
def typ(u):
    p=u[len(B):]
    for k in("/product/","/brands","/blog","/new","/outlet","/men","/women"):
        if p.startswith(k): return k
    return "other"
for u,v in S.items():
    r=dict(u=u,c=v["c"],t=v["t"],rd=v["rd"],nloc=v.get("nloc",int(bool(v["rd"]))),page=int((re.search(r"\?page=(\d+)$",u) or [0,1])[1]),len=v["len"],src=v["src"],typ=typ(u),nl=len(set(v["links"])))
    if v["c"]==200:
        raw=gzip.open(f"html/{v['h']}.gz").read().decode("utf8","ignore")
        d=L.fromstring(raw.encode(),parser=L.HTMLParser(encoding="utf8"))
        g=lambda x:(d.xpath(x) or [""])[0]
        r["title"]=(d.findtext(".//title") or "").strip(); r["desc"]=g('//meta[@name="description"]/@content')
        r["canon"]=g('//link[@rel="canonical"]/@href'); r["robots"]=g('//meta[@name="robots"]/@content')
        r["og"]=g('//meta[@property="og:image"]/@content')
        r["h1"]=[" ".join(h.text_content().split()) for h in d.xpath("//h1")]
        ims=d.xpath("//img"); r["img"]=len(ims); r["noalt"]=sum(1 for i in ims if i.get("alt") is None); r["emptyalt"]=sum(1 for i in ims if i.get("alt")=="")
        ld=flatten(d.xpath('//script[@type="application/ld+json"]/text()'))
        r["ld"]=[x.get("@type") for x in ld]; r["prod"]=product(ld)
        lst=next((x for x in ld if x.get("@type")=="ItemList"),None)
        r["n_items"]=lst and lst.get("numberOfItems"); r["items"]=[e.get("url") for e in lst.get("itemListElement",[])] if lst else []
        st=next((x for x in ld if x.get("@type")=="ClothingStore"),None); r["store"]=st and {"geo":"geo" in st,"shipping":"hasShippingService" in st}
        for e in d.xpath("//script|//style|//header|//footer|//nav|//template|//noscript"): 
            if e.getparent() is not None: e.drop_tree()
        r["words"]=len(re.findall(r"[А-Яа-яA-Za-zёЁ]{2,}",d.text_content()))
        r["paras"]=[t for t in (" ".join(p.text_content().split()) for p in d.xpath("//main//p|//p")) if len(t)>120]
    R[u]=r
json.dump(R,open("an.json","w"),ensure_ascii=False)
