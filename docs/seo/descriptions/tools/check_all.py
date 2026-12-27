import json,glob,re,collections as C,sys
H="/tmp/claude-0/s/742780471095/scratchpad/wt/docs/seo/descriptions/"
R=json.load(open(H+"registry.json")); by={o["handle"]:o for o in R}
V=[(int(f[-7:-5]),x) for f in sorted(glob.glob(H+"verified/*.json")) for x in json.load(open(f))]
print("записей",len(V),"уникальных",len({x["handle"] for _,x in V}),"чужих",[x["handle"] for _,x in V if x["handle"] not in by])
print("статусы",C.Counter(x["status"] for _,x in V),"без check",[x["handle"] for _,x in V if x.get("check") not in("ok","fixed")])
T=[(by[x["handle"]],x["text"].strip(),x) for _,x in V if x["status"] in("ready","question") and x.get("text")]
def rep(name,rx,fl=0):
    print("\n##",name)
    for o,t,x in T:
        m=re.search(rx,t,fl)
        if m: print(" ",o["id"],"…"+t[max(0,m.start()-40):m.end()+40]+"…")
rep("процент в скобках или запятых",r"\(\s*\d+%|[а-яё], \d+%\s*[,.]")
rep("обещания и оценки",r"согре|дыш|прослуж|сковыва|держит форму|сохраняет форму|приятн|удобн|красив|модн|легко|отличн|прекрасн|тепл[оы]|надёжн|высок\w+ качеств|в тренд|дополн",re.I)
rep("кальки",r"фронтальн|вельт|терри\b|лонгслив-|слим|оверсайз|дизайн|бэк|патч\b|лейбл|брендинг|деталь\b|детали\b|элемент",re.I)
rep("«это» и тире-связка",r"\bявляется|представляет собой|обладает|оснащ|имеет|присутств|расположен",re.I)
rep("прямые кавычки, дефис-тире, нет ё",r"\"| - |\bеще\b|\bчерн|\bжелт|\bзелен\w*|\bтемн|\bтепл|\bмолниеи",re.I)
print("\n## без бренда")
for o,t,x in T:
    b=(o["brand"] or "").split()
    if b and b[0].lower().rstrip("*") not in t.lower(): print(" ",o["id"],o["title"],"|",t[:90])
print("\n## длина"); 
for o,t,x in T:
    if len(t)<100 or len(t)>430: print(" ",o["id"],len(t),t[:120])
print("\n## полные совпадения у разных моделей / цвет")
d=C.defaultdict(list)
for o,t,x in T: d[t].append(o)
for t,v in d.items():
    if len(v)>1: print(" ",[o["id"] for o in v],[o["title"][-40:] for o in v],t[:80])
print("\n## частые начала (4 слова), >3 моделей")
f=C.defaultdict(set)
for o,t,x in T: f[" ".join(re.findall(r"\w+",t)[:4]).lower()].add(o["id"].split(".")[0])
for k,v in sorted(f.items(),key=lambda a:-len(a[1])):
    if len(v)>3: print(" ",len(v),k)
sh=lambda s:{tuple(w[i:i+5]) for w in [re.findall(r"\w+",s.lower())] for i in range(len(w)-4)}
S=[sh(t) for o,t,x in T]; print("\n## очень похожие тексты разных моделей (>50%)")
for i in range(len(T)):
    for j in range(i+1,len(T)):
        if T[i][0]["id"].split(".")[0]!=T[j][0]["id"].split(".")[0] and S[i] and S[j] and len(S[i]&S[j])/min(len(S[i]),len(S[j]))>.5: print(" ",T[i][0]["id"],T[j][0]["id"],T[i][1][:70],"|",T[j][1][:70])
