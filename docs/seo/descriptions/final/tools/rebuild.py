"""Точное восстановление строк характеристик: выгрузка (S сплошным текстом) + страница (строки таблицы и абзацы)"""
import json,re,sys
SYS=("Бренд","Категория","Цвет","Для кого","Артикул")
norm=lambda s:re.sub(r"\s+"," ",s or "").strip()
SPEC=re.compile(r"^([^:]{1,40}):\s*(.+)$"); comp=lambda l:bool(re.search(r"\d\s*%",l))
lines=lambda s:[l.strip() for l in re.split(r"\n+",s or "") if l.strip()]
def extra(text,sp):
    al=" ".join(p.strip() for p in re.split(r"\n{2,}",text or "") if p.strip()); return [l for l in lines(sp) if not SPEC.match(l) and not comp(l) and l not in al]
def product_text(d,sp): return [p.strip() for p in re.split(r"\n{2,}",d or "") if p.strip()]+extra(d,sp)
def spec_rows(sp):
    o=[]
    for l in lines(sp):
        m=SPEC.match(l)
        if m: o.append([m[1].strip(),m[2].strip()])
        elif comp(l): o.append(["Состав",l])
    return o
def own(rows):
    """Первые строки таблицы ставит сам сайт (бренд, категория, цвет, для кого, артикул)"""
    i=0
    for k in SYS:
        if i<len(rows) and rows[i][0]==k: i+=1
    return [list(r) for r in rows[i:]]
def rebuild(old,S,rows,desc):
    """→ (строки, скрытые строки, ошибка)"""
    par=[norm(p) for p in re.split(r"\n{2,}",old or "") if p.strip()]; vis=[norm(x) for x in (desc or "").split("\n") if norm(x)]
    if par:
        if vis[:len(par)]!=par: return None,None,"описание на странице не то, что в выгрузке"
        ex=vis[len(par):]
    else: ex=[] if len(vis)==1 and "Оригинальный товар" in vis[0] and vis[0] not in S else vis
    pat=[]
    for k,v in own(rows):
        p=re.escape(k)+r"\s*:\s*"+re.escape(v)
        pat.append((f"(?:{p}|{re.escape(v)})" if k=="Состав" else p))
    # строки таблицы и абзацы идут каждый в своём порядке; между ними могут остаться скрытые
    def walk(pos,i,j,out):
        while pos<len(S) and S[pos]==" ": pos+=1
        if pos>=len(S): return out if i==len(pat) and j==len(ex) else None
        c=[]
        if i<len(pat):
            m=re.compile(pat[i]).match(S,pos)
            if m and (m.end()==len(S) or S[m.end()]==" "): c.append((m.end(),i+1,j,("row",m[0])))
        if j<len(ex) and S.startswith(ex[j],pos) and (pos+len(ex[j])==len(S) or S[pos+len(ex[j])]==" "): c.append((pos+len(ex[j]),i,j+1,("text",ex[j])))
        for a in c:
            r=walk(a[0],a[1],a[2],out+[a[3]])
            if r is not None: return r
        # скрытая строка: её текст уже есть в старом описании
        al=" ".join(par); ends=[m.start() for m in re.finditer(" ",S[pos:])]; ends=[pos+e for e in ends]+[len(S)]
        for e in reversed(ends):
            if S[pos:e] in al and not comp(S[pos:e]):
                r=walk(e,i,j,out+[("hidden",S[pos:e])])
                if r is not None: return r
        return None
    sys.setrecursionlimit(5000); r=walk(0,0,0,[])
    if r is None: return None,None,"не сошлось"
    sp="\n".join(x[1] for x in r)
    if norm(sp)!=S: return None,None,"склейка не равна выгрузке"
    if [[norm(a),norm(b)] for a,b in spec_rows(sp)]!=own(rows): return sp,None,"таблица не совпала"
    return sp,[x[1] for x in r if x[0]=="hidden"],None
