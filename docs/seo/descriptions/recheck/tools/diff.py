import json,re,collections as C
D='../wt/docs/seo/descriptions/'
R={o["handle"]:o for o in json.load(open(D+"registry.json"))}; N={o["h"]:o for o in json.load(open("cat.json"))}
CF=json.load(open(D+"card-fixes.json")); T={o["id"]:o for o in R.values()}
SYS=("Бренд","Категория","Цвет","Для кого","Артикул")
def specs(o): return [list(r) for r in o["rows"] if r[0] not in SYS]
def sysv(o,k): return dict(map(tuple,o["rows"])).get(k)
ch={}
for h,o in R.items():
    n=N[h]; d=[]
    a,b=[list(x) for x in o["specs"]],specs(n)
    if a!=b:
        ka,kb={},{}
        for k,v in a: ka.setdefault(k,[]).append(v)
        for k,v in b: kb.setdefault(k,[]).append(v)
        for k in dict.fromkeys([*ka,*kb]):
            if ka.get(k)!=kb.get(k): d.append((k," ⏐ ".join(ka.get(k,[])) or None," ⏐ ".join(kb.get(k,[])) or None))
        if not d: d.append(("порядок строк","",""))
    for k,f in(("Цвет","color"),("Для кого","gender"),("Категория","category"),("Артикул","sku")):
        if (o[f] or "")!=(sysv(n,k) or ""): d.append((k,o[f],sysv(n,k)))
    if o["title"]!=n["title"]: d.append(("Название",o["title"],n["title"]))
    if (o["description"] or "")!=(n["desc"] or ""): d.append(("Описание",o["description"],n["desc"]))
    if o["photos"]!=n["imgs"]: d.append(("Фото",o["photos"],n["imgs"]))
    if d: ch[h]=d
json.dump(ch,open("changes.json","w"),ensure_ascii=False,indent=1)
if __name__=="__main__":
    print("товаров изменилось",len(ch),C.Counter(x[0] for d in ch.values() for x in d))
    fx={T[x["id"]]["handle"] for x in CF["fixes"]}; print("карточек с нашими правками",len(fx),"из них изменились",len(fx&set(ch)),"изменились без наших правок",len(set(ch)-fx))
    norm=lambda s:re.sub(r"\s+"," ",(s or "")).strip().rstrip(".").lower().replace("ё","е")
    st=C.Counter(); out=[]
    for x in CF["fixes"]:
        h=T[x["id"]]["handle"]; n=N[h]; f=x["field"]
        if f=="Название": cur=n["title"]
        elif f=="Фото": cur="|".join(n["imgs"])
        elif f in SYS: cur=sysv(n,f)
        else: cur=" ⏐ ".join(v for k,v in specs(n) if k==f) or None
        if f=="Фото": s="фото изменились" if n["imgs"]!=R[h]["photos"] else "фото прежние"
        elif norm(cur)==norm(x["was"]): s="не тронуто"
        elif norm(cur)==norm(x["now"]): s="уже сделано"
        else: s="изменено иначе"
        x["cur"]=cur; x["state"]=s; st[x["decision"],s]+=1
    print(st); json.dump(CF["fixes"],open("fixstate.json","w"),ensure_ascii=False,indent=1)
