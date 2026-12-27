# python3 tools/save.py write|verify НОМЕР_ПАРТИИ  -> проверка файла партии, обновление progress.json, коммит и push рабочей ветки
import json,sys,os,re,fcntl,subprocess,collections as C,datetime
H=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); mode,b=sys.argv[1],int(sys.argv[2])
R=json.load(open(H+"/registry.json")); B={o["handle"]:o for o in R if o["batch"]==b}
d={"write":"results","verify":"verified"}[mode]; f=f"{H}/{d}/{b:02}.json"; L=json.load(open(f)); E=[];Wn=[]
hs=[x.get("handle") for x in L]
for h in B:
    if hs.count(h)!=1: E.append(f"{h}: записей {hs.count(h)}, нужна 1")
E+=[f"{h}: не из этой партии" for h in hs if h not in B]
BAD=r"идеальн|комфорт|(?<!тек)стильн|универсальн|культов|эстетик|сдержанн|подч[её]ркива|гардероб|\bобраз(?:а|у|ы|ов|ом|ах)?\b|повседневн|безупречн|роскош|премиальн|актуальн|созда[нё]н|незаменим|изысканн|лаконичн|непринужд|современн|выполнен[аоы]? из|изготовлен[аоы]? из|на каждый день|оригинальн(?:ый|ая) товар|таблица размеров|уникальн|трендов|эффектн|must|характерн"
sh=lambda s:{tuple(w[i:i+5]) for w in [re.findall(r"\w+",s.lower())] for i in range(len(w)-4)}
T=[]
for x in L:
    o=B.get(x.get("handle")); 
    if not o: continue
    h=o["id"]+" "+x["handle"]; s=x.get("status"); t=(x.get("text") or "").strip()
    if s not in("ready","keep","question","defer"): E.append(h+": status"); continue
    if len(x.get("facts") or "")<15: E.append(h+": facts — откуда факты (фото, бирка, карточка)")
    if s=="ready":
        if not t: E.append(h+": нет text")
        if len(t)<90 or len(t)>450: Wn.append(f"{h}: длина {len(t)}")
        for m in re.findall(BAD,t,re.I): E.append(f"{h}: запрещённый оборот «{m}»")
        if re.search(r"\s{2,}|\s[,.;:]|\.\.|\"|[A-Za-z][а-яё]|[а-яё][A-Za-z]",t): E.append(h+": пробелы, кавычки или смесь алфавитов")
        if not re.search(r"[.!]$",t): E.append(h+": нет точки в конце")
        if t==o["description"].strip(): E.append(h+": текст не изменился, нужен keep")
        if len(o["title"].split())>4 and " ".join(o["title"].split()[1:]).lower() in t.lower(): Wn.append(h+": полное название из заголовка повторено")
        card=" ".join(" ".join(r) for r in o["specs"])+" "+o["description"]+" "+o["title"]; cn=set(re.findall(r"\d+(?:[.,]\d+)?",card.replace(".",",")))
        for n in re.findall(r"\d+(?:,\d+)?",t):
            if n not in cn and n not in (x.get("facts") or "").replace(".",","): E.append(f"{h}: число {n} не из карточки; источник указать в facts")
        if re.search(r"[а-яё], 100%\s*(?:,|\.)",t): Wn.append(h+": процент приклеен запятой — «…, 100%,»; перестроить фразу")
        if o["brand"] and o["brand"].split()[0].lower().rstrip("*") not in t.lower(): Wn.append(h+": в тексте нет бренда")
        T.append((o,t))
    if s=="keep" and t: E.append(h+": у keep нет text")
    if s=="question":
        q=x.get("question") or {}
        for k in("key","issue","proposal"):
            if not q.get(k): E.append(h+": question."+k)
        if not isinstance(q.get("photo"),int) or not 1<=q["photo"]<=max(1,len(o["photos"])): E.append(h+": question.photo — номер фото")
    if s=="defer" and not x.get("reason"): E.append(h+": reason")
    for c in x.get("card") or []:
        for k in("key","issue","proposal"):
            if not c.get(k): E.append(h+": card."+k)
    if mode=="verify" and x.get("check") not in("ok","fixed"): E.append(h+": check — ok или fixed")
    if mode=="verify" and x.get("check")=="fixed" and not x.get("fix"): E.append(h+": fix — что исправлено")
fi=C.defaultdict(list)
for o,t in T: fi[" ".join(re.findall(r"\w+",t)[:3]).lower()].append(o)
for k,v in fi.items():
    if len({o["id"].split(".")[0] for o in v})>1: Wn.append(f"одинаковое начало «{k}» у разных моделей: "+", ".join(o["id"] for o in v))
for i,(o,t) in enumerate(T):
    for p,u in T[i+1:]:
        if t==u: Wn.append(f"{o['id']} и {p['id']}: тексты совпадают полностью")
        elif o["id"].split(".")[0]!=p["id"].split(".")[0]:
            a,c=sh(t),sh(u)
            if a and c and len(a&c)/min(len(a),len(c))>.3: Wn.append(f"{o['id']} и {p['id']}: разные модели, сильно похожие тексты")
print("ОШИБКИ:",*(E or ["нет"]),sep="\n - "); print("ПРЕДУПРЕЖДЕНИЯ (посмотреть, исправить по делу):",*(Wn or ["нет"]),sep="\n - ")
if E: sys.exit(1)
with open("/tmp/claude-0/s/742780471095/scratchpad/desc/lock","w") as lk:
    fcntl.flock(lk,fcntl.LOCK_EX); pf=H+"/progress.json"; P=json.load(open(pf)) if os.path.exists(pf) else {"batches":{}}
    P["batches"].setdefault(str(b),{})[mode]=dict(at=datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),**C.Counter(x["status"] for x in L))
    tot=max(o["batch"] or 0 for o in R); P["total_batches"]=tot; w=[n for n in range(1,tot+1) if "write" not in P["batches"].get(str(n),{})]; v=[n for n in range(1,tot+1) if "verify" not in P["batches"].get(str(n),{})]
    P["next_to_write"]=w[:1]; P["not_written"]=w; P["not_verified"]=v; P["batches"]=dict(sorted(P["batches"].items(),key=lambda a:int(a[0]))); json.dump(P,open(pf,"w"),ensure_ascii=False,indent=1)
    g=lambda *a:subprocess.run(["git","-C",H,*a],capture_output=True,text=True)
    g("add","results","verified","progress.json"); r=g("commit","-q","-m",f"Описания: партия {b}, {'тексты' if mode=='write' else 'повторная проверка'}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_01PhfHXFzk68pgE1cMJmxPhc","--",".")
    for k in range(3):
        p=g("push","-q","-u","origin","docs/seo-descriptions")
        if p.returncode==0: break
    print("СОХРАНЕНО, отправлено в ветку" if p.returncode==0 else "СОХРАНЕНО локально, push не прошёл: "+p.stderr[-200:])
