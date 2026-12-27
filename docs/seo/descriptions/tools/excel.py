import json,glob,sys,io,re,hashlib,collections as C
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
from openpyxl.drawing.image import Image as XI
from openpyxl.utils import get_column_letter as L
from PIL import Image
S="/tmp/claude-0/s/742780471095/scratchpad/"; H=S+"wt/docs/seo/descriptions/"; OUT=sys.argv[1]
R=json.load(open(H+"registry.json")); by={o["handle"]:o for o in R}
V={x["handle"]:x for f in sorted(glob.glob(H+"verified/*.json")) for x in json.load(open(f))}
url=lambda o:"https://laflamme.ru/products/"+o["handle"]
A="Arial"; f=lambda **k:Font(name=A,size=k.pop("size",10),**k)
HD=PatternFill("solid",fgColor="1F1F1F"); YE=PatternFill("solid",fgColor="FFF7C2"); GR=PatternFill("solid",fgColor="F2F2F2")
th=Side(style="thin",color="D9D9D9"); BR=Border(th,th,th,th); WR=Alignment(wrap_text=True,vertical="top")
wb=Workbook(); wb.remove(wb.active)
def sheet(name,note,cols):
    ws=wb.create_sheet(name); ws["A1"]=name; ws["A1"].font=f(size=14,bold=True); ws["A2"]=note; ws["A2"].font=f(color="595959"); ws["A2"].alignment=WR
    ws.merge_cells(start_row=2,end_row=2,start_column=1,end_column=len(cols)); w=sum(c[1] for c in cols); ws.row_dimensions[2].height=14*max(1,-(-len(note)//int(w*1.05)))+4
    for i,(n,wd) in enumerate(cols,1):
        c=ws.cell(4,i,n); c.font=f(bold=True,color="FFFFFF"); c.fill=HD; c.alignment=Alignment(wrap_text=True,vertical="center"); c.border=BR; ws.column_dimensions[L(i)].width=wd
    ws.row_dimensions[4].height=32; ws.sheet_view.showGridLines=False
    ws.page_setup.orientation="landscape"; ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0; ws.sheet_properties.pageSetUpPr.fitToPage=True; ws.print_title_rows="4:4"
    return ws
def row(ws,r,vals,cols,fill=None,minh=0):
    h=1
    for i,v in enumerate(vals,1):
        c=ws.cell(r,i,v); c.font=f(); c.alignment=WR; c.border=BR
        if isinstance(v,str):
            if v.startswith("https://") and "\n" not in v: c.hyperlink=v; c.font=f(color="0563C1",underline="single")
            h=max(h,sum(-(-max(1,len(p))//max(1,int(cols[i-1][1]*1.02))) for p in v.split("\n")))
    ws.row_dimensions[r].height=min(409,max(minh,13.2*h+5))
def end(ws,cols,last):
    ws.freeze_panes="C5"; ws.auto_filter.ref=f"A4:{L(len(cols))}{max(last,5)}"
order={o["handle"]:i for i,o in enumerate(sorted(R,key=lambda o:(o["category"],[int(x) for x in o["id"].split(".")])))}
srt=lambda hs:sorted(hs,key=order.get)
st={h:(V[h]["status"] if h in V else "excluded" if by[h]["group"]=="исключена" else "нет") for h in by}
# 1 готовые
cols=[("№",5),("Название",34),("Артикул",15),("Категория",17),("Ссылка",30),("Старое описание",58),("Новое описание",58),("Ошибки в характеристиках на сайте (тексту не мешают, ответ не нужен)",42)]
ws=sheet("Готовые описания","Тексты написаны по фото, биркам и характеристикам каждой карточки и прошли отдельную повторную проверку. На сайте ничего не опубликовано. Последняя колонка — для сведения: ошибки в характеристиках рядом с текстом, исправлять их можно отдельно.",cols)
r=5
for n,h in enumerate(srt([h for h in st if st[h]=="ready"]),1):
    o,x=by[h],V[h]; note="\n".join(f"{c['issue']} → {c['proposal']}" for c in x.get("card") or [])
    row(ws,r,[n,o["title"],o["sku"],o["category"],url(o),o["description"],x["text"],note or None],cols); ws.cell(r,7).font=f(bold=False); r+=1
end(ws,cols,r-1); E1=max(r-1,5)
# 2 спорные
cols=[("№",5),("Название",30),("Фото",25),("Артикул",15),("Категория",17),("Ссылка",30),("Ещё ссылка",30),("Товаров",9),("В чём противоречие",46),("Что предлагаю",42),("Текст, который опубликуем после ответа",46),("Ваш ответ",32)]
ws=sheet("Спорные вопросы","Заполните жёлтую колонку «Ваш ответ»: «да» — согласны с предложением, либо своё решение или точные данные. Пример ответа: «да» или «размер 48 × 30 × 15 см». Одинаковые вопросы по одной модели объединены в одну строку. Пока ответа нет, эти товары не публикуем.",cols)
g=C.OrderedDict()
for h in srt([h for h in st if st[h]=="question"]): g.setdefault(V[h]["question"]["key"],[]).append(h)
r=5
for n,(k,hs) in enumerate(g.items(),1):
    q=V[hs[0]]["question"]; o=by[hs[0]]; j="\n".join; tx=[V[h].get("text") or "" for h in hs]
    row(ws,r,[n,j(by[h]["title"] for h in hs),None,j(by[h]["sku"] for h in hs),o["category"],url(o),j(url(by[h]) for h in hs[1:]) or None,len(hs),q["issue"],q["proposal"],(tx[0] if len(set(tx))==1 else "\n\n".join(f"{by[h]['title']}:\n{t}" for h,t in zip(hs,tx))) or "—",None],cols,minh=150)
    ws.cell(r,12).fill=YE; p=o["photos"][q["photo"]-1]; p=p if isinstance(p,str) else p["url"]
    im=Image.open(S+"desc/ph/"+hashlib.md5(p.encode()).hexdigest()[:16]+".jpg").convert("RGB"); im.thumbnail((520,560)); b=io.BytesIO(); im.save(b,"JPEG",quality=82); b.seek(0)
    xi=XI(b); s=min(170/im.width,190/im.height); xi.width,xi.height=int(im.width*s),int(im.height*s); ws.add_image(xi,f"C{r}")
    assert len({by[h]["category"] for h in hs})==1; r+=1
end(ws,cols,r-1); E2=max(r-1,5)
# 3 отложенные
cols=[("№",5),("Название",46),("Артикул",16),("Категория",22),("Ссылка",52),("Причина",70)]
D=[h for h in st if st[h]=="defer"]; X=[h for h in st if st[h]=="excluded"]
ws=sheet("Отложенные товары","Семь карточек вы исключили раньше: я их не менял и тексты к ним не писал."+(" Остальные отложены, потому что честное описание написать не из чего: причина указана в строке." if D else " Других отложенных товаров нет: у всех остальных хватило фото и данных. Четыре ранее отложенные карточки перенесены в «Спорные вопросы», как вы просили."),cols)
r=5
for n,h in enumerate(srt(D)+srt(X),1):
    o=by[h]; row(ws,r,[n,o["title"],o["sku"],o["category"],url(o),V[h]["reason"] if st[h]=="defer" else "Исключена вами ранее, не трогал"],cols); r+=1
end(ws,cols,r-1); E3=max(r-1,5)
# 4 без изменений
cols=[("№",5),("Название",46),("Артикул",16),("Категория",22),("Ссылка",52),("Нынешнее описание",70),("Что проверено",46)]
ws=sheet("Не требуют изменений","Нынешний текст точный, сверен с фото и характеристиками, новый ничего полезного не добавит. Оставляем как есть.",cols); r=5
for n,h in enumerate(srt([h for h in st if st[h]=="keep"]),1):
    o=by[h]; row(ws,r,[n,o["title"],o["sku"],o["category"],url(o),o["description"],V[h]["facts"]],cols); r+=1
end(ws,cols,r-1); E4=max(r-1,5)
# 5 статистика
ws=wb.create_sheet("Общая статистика"); ws.sheet_view.showGridLines=False
for c,w in zip("ABCDEFG",(40,16,16,16,16,14,16)): ws.column_dimensions[c].width=w
ws["A1"]="Общая статистика"; ws["A1"].font=f(size=14,bold=True)
def put(r,vals,bold=False,head=False,note=False):
    for i,v in enumerate(vals,1):
        c=ws.cell(r,i,v); c.font=f(bold=bold or head,color="FFFFFF" if head else "000000"); c.border=BR; c.alignment=Alignment(wrap_text=True,vertical="center")
        if head: c.fill=HD
        if bold: c.fill=GR
        if i>1: c.number_format="#,##0"
S1,S2,S3,S4="'Готовые описания'","'Спорные вопросы'","'Отложенные товары'","'Не требуют изменений'"
put(3,["Итог по товарам","Товаров"],head=True)
put(4,["Готовые описания",f"=COUNT({S1}!A5:A{E1})"]); put(5,["Спорные вопросы",f"=SUM({S2}!H5:H{E2})"]); put(6,["Отложенные товары",f"=COUNT({S3}!A5:A{E3})"]); put(7,["Не требуют изменений",f"=COUNT({S4}!A5:A{E4})"]); put(8,["Всего со статусом","=SUM(B4:B7)"],bold=True)
put(9,["Товаров в исходном реестре",len(R)]); ws["B9"].font=f(color="0000FF"); ws["C9"]="все товары из карты сайта laflamme.ru на 27.12.2026"; ws["C9"].font=f(color="595959")
put(10,["Необработанных","=B9-B8"],bold=True)
put(12,["Проверка полноты","Значение"],head=True)
put(13,["Повторов ссылок в «Готовых»",f"=SUMPRODUCT(--(COUNTIF({S1}!E5:E{E1},{S1}!E5:E{E1})>1))"]); put(14,["Готовых без нового описания",f"=B4-COUNTA({S1}!G5:G{E1})"])
put(15,["Отдельных вопросов к вам",f"=COUNT({S2}!A5:A{E2})"]); put(16,["Ответов заполнено",f"=COUNTA({S2}!L5:L{E2})"]); put(17,["Готовых с замечанием к характеристикам",f"=COUNTA({S1}!H5:H{E1})"])
fx=sum(1 for x in V.values() if x.get("check")=="fixed"); put(18,["Прошли повторную проверку",len(V)]); put(19,["Из них исправлено при проверке",fx])
for r in(18,19): ws.cell(r,2).font=f(color="0000FF"); ws.cell(r,3,"из файлов проверки в рабочей ветке").font=f(color="595959")
put(21,["Категория","Готовые","Спорные","Отложенные","Без изменений","Всего","В реестре"],head=True); r=22
for k,n in sorted(C.Counter(o["category"] for o in R).items()):
    put(r,[k,f"=COUNTIF({S1}!D$5:D${E1},A{r})",f"=SUMIF({S2}!E$5:E${E2},A{r},{S2}!H$5:H${E2})",f"=COUNTIF({S3}!D$5:D${E3},A{r})",f"=COUNTIF({S4}!D$5:D${E4},A{r})",f"=SUM(B{r}:E{r})",n]); ws.cell(r,7).font=f(color="0000FF"); r+=1
put(r,["Итого"]+[f"=SUM({c}22:{c}{r-1})" for c in "BCDEFG"],bold=True)
ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0; ws.sheet_properties.pageSetUpPr.fitToPage=True
wb.save(OUT); print(C.Counter(st.values()),"вопросов",len(g))
