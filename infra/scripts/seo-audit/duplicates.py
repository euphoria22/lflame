import json,re,collections as C
O=json.load(open("prod.json"));R=json.load(open("an.json"));S=json.load(open("crawl.json"));B="https://laflamme.ru"
print("просрочен:",[(u.split("/")[-1],v["pre"]) for u,v in O.items() if v["offers"].get("availabilityStarts")=="2026-12-22"])
feed=open("feed-google.xml").read(); g=C.defaultdict(list)
for it in feed.split("<item>")[1:]:
    f=lambda t:(re.search(f"<{t}>([^<]*)",it) or [0,""])[1]
    g[f("link")].append((f("g:size"),f("g:availability")))
mix=[u for u,v in g.items() if len({a for _,a in v})>1]; print("смешанный предзаказ",len(mix),[ (u.split('/')[-1],g[u],O[u]["offers"]["availability"][-10:]) for u in mix[:3] if u in O])
allpre=sum(all(a=="preorder" for _,a in v) for v in g.values());print("все предзаказ",allpre,"offercount",sum(O[u]["offers"]["offerCount"]>1 for u in O),"всего размеров",sum(v["offers"]["offerCount"] for v in O.values()))
M={"green":"зел|хаки","black":"чёр|чер","navy":"син","blue":"син|голуб","white":"бел|беж","red":"крас|борд","grey":"сер","gray":"сер","brown":"корич","pink":"роз","beige":"беж","yellow":"жёл|жел","orange":"оран","purple":"фиол"}
bad=[]
for u,v in O.items():
    c=v["specs"].get("Цвет","").lower();w=v["name"].lower().split()[-3:]
    h=[x for x in w if x in M]
    if h and not any(re.search(M[x],c) for x in h) and not re.search("мульт|разноц",c): bad.append((v["name"],c))
print("цвет не совпадает",len(bad),bad[:9])
L=[r for r in R.values() if r.get("n_items") is not None and "noindex" not in r["robots"]]
G=C.defaultdict(list)
for r in L: G[frozenset(a for a in S[r["u"]]["links"] if "/product/" in a)].append((r["u"][len(B):],r["n_items"]))
def kd(p):
    s=p.split("/")[1:]
    if s[0]=="brands": return "brand" if len(s)==2 else "brandGender"
    if "color" in s: return "color"
    return {1:"gender",2:"cat"}.get(len(s),"catX")
cl=C.Counter();N=0
for k,x in G.items():
    if len(x)<2 or not k: continue
    ps=[p for p,_ in x];N+=len(x)
    for p in ps:
        if kd(p)=="brandGender" and p.rsplit("/",1)[0] in ps: cl["бренд/пол = бренд"]+=1
        elif p.startswith("/women") and p.replace("/women","/men",1) in ps: cl["женская = мужская (унисекс)"]+=1
        elif kd(p)=="color": cl["цвет = другая страница"]+=1
        elif kd(p)=="catX" and any(kd(q) in("brand","brandGender") for q in ps): cl["категория+бренд = весь бренд"]+=1
        else: cl["основная в группе: "+kd(p)]+=1
print(N,cl); print("1-2 товара по типам",C.Counter(kd(r["u"][len(B):]) for r in L if r["n_items"]<3))
print("catX/brand combos", sum(kd(r["u"][len(B):])=="catX" for r in L),"из них >=5:",sum(kd(r["u"][len(B):])=="catX" and r["n_items"]>=5 for r in L),">=10",sum(kd(r["u"][len(B):])=="catX" and r["n_items"]>=10 for r in L))
print(sorted([(r["n_items"],r["u"][len(B)+0:]) for r in L if kd(r["u"][len(B):])=="catX"],reverse=True)[:25])
pick=["svitshot-cp-company-diagonal-raised-fleece-lens-half-zip-sweatshirt-ivy-green","polo-cp-company-stretch-piquet-blue","hudi-stone-island-organic-cotton-fleece-black"]
def show(u,v): print("\n#",u.split("/")[-1],"|",v["name"],"|",v["offers"]["lowPrice"],v["offers"]["availability"].split("/")[-1],v["offers"].get("availabilityStarts"),"\nT:",v["title"],"\nM:",v["meta"],"\nD:",v["desc"][:420],"\nS:",{k:x for k,x in v["specs"].items() if k not in("Бренд","Категория","Артикул")})
seen=C.Counter()
for u,v in O.items():
    h=u.split("/")[-1]
    if h in pick: show(u,v)
for rx in (r"^Пуховик C\.P\.",r"^Джинсы Diesel",r"^Мужские трусы Calvin",r"^Футболка MISBHV",r"^Кроссовки|^Ботинки|^Кеды",r"^Сумка",r"^Куртка Carhartt",r"^Свитер Stone",r"^Платье|^Топ",r"^Шапка C\.P\.",r"^Брюки Carhartt",r"^Рубашка"):
    c=[(u,v) for u,v in O.items() if re.search(rx,v["name"]) and "InStock" in v["offers"]["availability"]]
    c.sort(key=lambda t:-len(t[1]["specs"]))
    if c: show(*c[0])
