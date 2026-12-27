import json,glob,sys,io,re,hashlib,collections as C
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
from openpyxl.drawing.image import Image as XI
from openpyxl.utils import get_column_letter as L
from PIL import Image,ImageDraw
from diff import R,T,N,specs,ch,SYS
from disputes import Q
S="/tmp/claude-0/s/742780471095/scratchpad/"; H=S+"wt/docs/seo/descriptions/"; OUT=sys.argv[1]
V={x["handle"]:x for f in sorted(glob.glob(H+"verified/*.json")) for x in json.load(open(f))}; RW=json.load(open("rows.json"))
NM=lambda t:re.sub(r"\b(\d{1,3}\.\d{1,2})\b(?!\s*(?:см|%|мм|дюйм))",lambda m:"«"+N[T[m.group(1)]["handle"]]["title"]+"»" if m.group(1) in T else m.group(1),t or "")
for y in RW: y["basis"],y["why"]=NM(y["basis"]),NM(y["why"])
MAP={u.strip().rsplit("/",1)[1]:u.strip() for u in open("urls.txt")}; url=lambda h:MAP[h]; pid=lambda h:N[h]["pid"][0]
row_=lambda h,k:dict(map(tuple,N[h]["rows"])).get(k); sku=lambda h:row_(h,"Артикул") or R[h]["sku"]; ttl=lambda h:N[h]["title"]
A="Arial"; f=lambda **k:Font(name=A,size=k.pop("size",10),**k)
HD=PatternFill("solid",fgColor="1F1F1F"); YE=PatternFill("solid",fgColor="FFF7C2"); GR=PatternFill("solid",fgColor="F2F2F2"); RD=PatternFill("solid",fgColor="FBE3E0"); GN=PatternFill("solid",fgColor="E6F3E6")
th=Side(style="thin",color="D9D9D9"); BR=Border(th,th,th,th); WR=Alignment(wrap_text=True,vertical="top")
wb=Workbook(); wb.remove(wb.active)
def sheet(name,note,cols,freeze="C5"):
    ws=wb.create_sheet(name); ws["A1"]=name; ws["A1"].font=f(size=14,bold=True); ws["A2"]=note; ws["A2"].font=f(color="595959"); ws["A2"].alignment=WR
    w=0;n=0
    for c in cols:
        if w>150: break
        w+=c[1]; n+=1
    ws.merge_cells(start_row=2,end_row=2,start_column=1,end_column=n); ws.row_dimensions[2].height=14*max(1,-(-len(note)//int(w*1.0)))+6
    for i,(t,wd) in enumerate(cols,1):
        c=ws.cell(4,i,t); c.font=f(bold=True,color="FFFFFF"); c.fill=HD; c.alignment=Alignment(wrap_text=True,vertical="center"); c.border=BR; ws.column_dimensions[L(i)].width=wd
    ws.row_dimensions[4].height=32; ws.sheet_view.showGridLines=False; ws.freeze_panes=freeze
    ws.page_setup.orientation="landscape"; ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0; ws.sheet_properties.pageSetUpPr.fitToPage=True; ws.print_title_rows="4:4"
    return ws
def row(ws,r,vals,cols,minh=0):
    h=1
    for i,v in enumerate(vals,1):
        c=ws.cell(r,i,v); c.font=f(); c.alignment=WR; c.border=BR
        if isinstance(v,str):
            if v.startswith("https://") and "\n" not in v: c.hyperlink=v; c.font=f(color="0563C1",underline="single")
            h=max(h,sum(-(-max(1,len(p))//max(1,int(cols[i-1][1]*1.02))) for p in v.split("\n")))
    ws.row_dimensions[r].height=min(409,max(minh,13.2*h+5))
def filt(ws,cols,last): ws.auto_filter.ref=f"A4:{L(len(cols))}{max(last,5)}"
def path(u): return S+"desc/ph/"+hashlib.md5(u.encode()).hexdigest()[:16]+".jpg"
def pic(ws,cell,u,bw=150,bh=170,cross=False):
    im=Image.open(path(u)).convert("RGB"); im.thumbnail((bw*2,bh*2))
    if cross: d=ImageDraw.Draw(im); a,b=im.size; [d.line(q,fill=(210,40,30),width=8) for q in((0,0,a,b),(a,0,0,b))]
    b=io.BytesIO(); im.save(b,"JPEG",quality=80); b.seek(0); xi=XI(b); s=min(bw/im.width,bh/im.height); xi.width,xi.height=int(im.width*s),int(im.height*s); ws.add_image(xi,cell)
order={h:i for i,h in enumerate(sorted(R,key=lambda h:(R[h]["category"],[int(x) for x in R[h]["id"].split(".")])))}; srt=lambda hs:sorted(hs,key=order.get)
st={h:(V[h]["status"] if h in V else "excluded") for h in R}; assert C.Counter(st.values())=={"ready":1003,"keep":3,"excluded":7},C.Counter(st.values())
hid=lambda i:T[i]["handle"]; key=lambda y:(order[hid(y["id"])],y["field"])
fid=C.defaultdict(list); [fid[hid(y["id"])].append(y) for y in RW if y["group"] in("char","ms","photo")]
dq={hid(i):n for n,q in enumerate(Q,1) for i in q["ids"]}
left=lambda h:[p for p in N[h]["desc"].split("\n")[1:] if p.strip()]
# 1
n1="Готовые описания к публикации"
cols=[("№",6),("Название",34),("ID товара",32),("Артикул",15),("Категория",17),("Ссылка",34),("Сейчас на сайте",56),("Новое описание",60),("Что поправлено в этой сверке",32),("Сначала исправить",26),("Строки под описанием",40)]
ws=sheet(n1,"Каждый текст заново сверен с характеристиками, которые стояли на сайте 27.12.2026. Ничего не опубликовано. «Сначала исправить» — в карточке осталась правка характеристик, фото или МойСклад, её лучше внести до описания. «Строки под описанием» — текст, который сейчас идёт отдельными абзацами. Он может лежать в характеристиках и остаться под новым описанием: точный ответ даст выгрузка исходных полей из админки.",cols); r=5
for n,h in enumerate(srt([h for h in st if st[h]=="ready"]),1):
    x=V[h]; todo=list(dict.fromkeys({"char":"характеристики: ","photo":"","ms":"МойСклад: "}[y["group"]]+(y["field"].lower() if y["group"]!="photo" else "фотографии") for y in fid[h]))
    row(ws,r,[n,ttl(h),pid(h),sku(h),R[h]["category"],url(h),N[h]["desc"],x["text"],"; ".join(dict.fromkeys(x.get("recheck",[]))) or None,"\n".join(todo) or None,"\n".join(left(h)) or None],cols); r+=1
E1=r-1; filt(ws,cols,E1)
# 2
n2="Исправления характеристик"
cols=[("№",6),("Название",34),("ID товара",32),("Артикул",15),("Ссылка",34),("Что правим",15),("Было вначале",40),("Сейчас на сайте",40),("Предлагаю",40),("Действие",17),("Почему",48),("Сотрудники уже меняли в карточке",24)]
ws=sheet(n2,"Только то, что действительно осталось исправить в админке. Поля, которые сотрудники уже поправили, сюда не попали. Если значение на сайте изменится ещё раз, правку пропускаем. Ничего не внесено.",cols); r=5
for n,y in enumerate(sorted([y for y in RW if y["group"]=="char"],key=key),1):
    h=hid(y["id"]); oth=[a for a,_,_ in ch.get(h,[])]; row(ws,r,[n,ttl(h),pid(h),sku(h),url(h),y["field"],y["was"] or "(строки нет)",y["cur"] or "(строки нет)",y["now"] or "—","Удалить строку" if not y["now"] else "Добавить строку" if not y["cur"] else "Исправить",y["basis"],", ".join(dict.fromkeys(oth)) or "нет"],cols); r+=1
E2=r-1; filt(ws,cols,E2)
# 3 фото
n3="Изменения фотографий"
M=max(max(len(N[hid(y["id"])]["imgs"]),len(R[hid(y["id"])]["photos"])) for y in RW if y["field"]=="Фото")
cols=[("№",6),("Товар",32),("Состояние",20),("Что сделать",38),("Почему",42),("Ссылка",30)]+[(f"Фото {i}",17) for i in range(1,M+1)]+[("Адреса фото, которые убрать",70)]
ws=sheet(n3,"Сверено с фотографиями, которые стоят на сайте сейчас. Красный крест — снимок предлагаю убрать. Удалять нужно по картинке и адресу файла, а не по номеру: после первой же правки номера сдвигаются. Ничего не удалено. Ниже — пять товаров, где сотрудники фото уже поправили.",cols); r=5
RM={"47.1":[2,3,4,5],"387.2":[1],"416.4":[3],"574.1":[2,3],"612.2":[5,6,7]}; WHAT={"47.1":"Убрать четыре фото на модели","387.2":"Убрать первое фото, главным поставить третье","416.4":"Убрать одно фото с бирюзовой монограммой","574.1":"Убрать два фото на модели","612.2":"Убрать три фото в чёрном или тёмно-сером худи"}
def cell3(ws,r,us,cross,fill=None):
    ws.row_dimensions[r].height=130
    for j,u in enumerate(us): pic(ws,f"{L(7+j)}{r}",u,115,160,cross=u in cross); ws.cell(r,7+j).fill=RD if u in cross else PatternFill()
ph=sorted([y for y in RW if y["field"]=="Фото"],key=lambda y:(y["group"]!="photo",key(y))); n=0; phl=0
for y in ph:
    h=hid(y["id"]); cur,old=N[h]["imgs"],R[h]["photos"]; n+=1
    if y["group"]=="photo":
        x=[cur[j-1] for j in RM[y["id"]]]; assert cur==old; row(ws,r,[n,ttl(h),"Осталось",WHAT[y["id"]],re.sub(r"на фото (\d)",r"на фото \1",y["basis"]),url(h)]+[None]*M+["\n".join(x)],cols); cell3(ws,r,cur,x); ws.cell(r,3).fill=YE; r+=1; phl+=1
    else:
        gone=[u for u in old if u not in cur]; add=[u for u in cur if u not in old]
        row(ws,r,[n,ttl(h),"Уже исправлено: было",f"Сотрудники убрали снимков: {len(gone)}"+(f", добавили новых: {len(add)}" if add else ""),y["basis"],url(h)]+[None]*M+[None],cols); cell3(ws,r,old,gone); ws.cell(r,3).fill=GN; r+=1
        row(ws,r,[None,ttl(h),"Уже исправлено: стало","Ничего делать не нужно",None,url(h)]+[None]*M+[None],cols); cell3(ws,r,cur,[]); ws.cell(r,3).fill=GN; r+=1
E3=r-1
# 4 мс
n4="Изменения в МойСклад"
cols=[("№",6),("Название",36),("Фото",22),("ID товара",32),("Артикул",15),("Ссылка",34),("Что правим",13),("Сейчас",40),("Предлагаю",40),("Почему",50)]
ws=sheet(n4,"Название и цвет меняются только в МойСклад: на сайте их перезапишет синхронизация. Оттенок сверен по фото самой вещи, а не по фото на модели. Ничего не внесено.",cols); r=5
for n,y in enumerate(sorted([y for y in RW if y["group"]=="ms"],key=key),1):
    h=hid(y["id"]); row(ws,r,[n,ttl(h),None,pid(h),sku(h),url(h),y["field"],y["cur"],y["now"],y["basis"]],cols,minh=118); pic(ws,f"C{r}",N[h]["imgs"][0],145,150); r+=1
E4=r-1; filt(ws,cols,E4)
# 5 спорные
n5="Спорные вопросы"
cols=[("№",6),("Товар",34),("Фото",23),("Артикул",15),("Ссылка",34),("Ссылка 2",34),("Ссылка 3",34),("Товаров",9),("Что нужно",15),("Вопрос",34),("Что известно",52),("Моё предложение",42),("Что сейчас в описании",38),("Ваше решение",32)]
ws=sheet(n5,"Только то, что без вас не решить. Публикацию описаний ни один вопрос не задерживает: спорных цифр в них нет. Исключение — сумка UGG x Telfar: в описании размер, который записали сотрудники. «Решение» — значения расходятся, нужен ваш выбор. «Нужна вещь» — по фото не решить, надо посмотреть бирку или измерить. Впишите решение в жёлтую колонку, например «да» или «3%».",cols); r=5
for n,q in enumerate(Q,1):
    hs=[hid(i) for i in q["ids"]]; i,j,old=q["pic"]; us=R[hid(i)]["photos"] if old else N[hid(i)]["imgs"]
    row(ws,r,[n,"\n".join(map(ttl,hs)),None,"\n".join(map(sku,hs)),*(list(map(url,hs))+[None]*3)[:3],len(hs),q["kind"],q["q"],q["facts"],q["rec"],q["text"],None],cols,minh=140)
    ws.cell(r,14).fill=YE; pic(ws,f"C{r}",us[j-1],155,178); r+=1
E5=r-1; filt(ws,cols,E5)
# 6 сделано
n6="Уже выполнено сотрудниками"
cols=[("№",6),("Название",36),("ID товара",32),("Артикул",15),("Ссылка",34),("Что изменено",17),("Было вначале",44),("Сейчас на сайте",44),("Мы предлагали",44),("Итог",30),("Пояснение",44)]
ws=sheet(n6,"Эти правки больше не предлагаем. «Как предлагали» — значение совпало. «По-своему» — сотрудники записали иначе, их вариант главный. «Без нашего предложения» — изменили сами. «Предложение снято» — после правок сотрудников или ваших ответов оно не нужно.",cols); r=5
HOW={"как предлагали":"Сделано, как предлагали","по-своему":"Сделано по-своему","фото исправлены":"Фото исправлены","оставили 100% хлопок":"Сделано по-своему"}
D=[(key(y),y["id"],y["field"],y["was"],y["cur"],y["now"],"Предложение снято" if y["group"]=="drop" else HOW[y["how"]],y["why"]) for y in RW if y["group"] in("done","drop") and y["field"]!="Фото"]
D+=[(key(y),y["id"],"Фото",f"{len(R[hid(y['id'])]['photos'])} фото",f"{len(N[hid(y['id'])]['imgs'])} фото",y["now"],"Фото исправлены","Сравнение — на вкладке «Изменения фотографий».") for y in RW if y["group"]=="done" and y["field"]=="Фото"]
k={(y["id"],y["field"]) for y in RW if y["group"]!="char" or y["orig"]!="новое"}
for h,d in ch.items():
    for a,b,c in d:
        i=R[h]["id"]
        if (i,a) in k: continue
        D.append(((order[h],a),i,a,f"{len(b)} фото" if a=="Фото" else b,f"{len(c)} фото" if a=="Фото" else c,None,"Без нашего предложения",""))
# спорные поля, которые сотрудники тоже меняли
D+=[(key(y),y["id"],y["field"],y["was"],y["cur"],y["now"],"Изменено, вопрос остался","Вопрос №"+str(dq[hid(y["id"])])+" на вкладке «Спорные вопросы».") for y in RW if y["group"]=="dispute" and (y["was"] or "")!=(y["cur"] or "") and y["field"] not in("Размер (в старом описании)",) and y["id"]!="151.1"]
for n,d in enumerate(sorted(D,key=lambda d:d[0]),1):
    h=hid(d[1]); row(ws,r,[n,ttl(h),pid(h),sku(h),url(h),d[2],d[3] or "(строки не было)",d[4] or "(строки нет)",("прежнее предложение снято: в нём была неизвестная часть состава" if "другие волокна" in (d[5] or "") else d[5] or "—"),d[6],d[7] or None],cols); r+=1
E6=r-1; filt(ws,cols,E6)
# 7 статистика
ws=wb.create_sheet("Общая статистика"); ws.sheet_view.showGridLines=False
for c,w in zip("ABCDEFG",(58,16,16,16,16,16,16)): ws.column_dimensions[c].width=w
ws["A1"]="Общая статистика"; ws["A1"].font=f(size=14,bold=True); ws["A2"]="Сайт проверен 27.12.2026, около 01:00 28 декабря по Москве. Ничего не опубликовано и не изменено."; ws["A2"].font=f(color="595959")
def put(r,vals,bold=False,head=False,inp=False,note=None):
    for i,v in enumerate(vals,1):
        c=ws.cell(r,i,v); c.font=f(bold=bold or head,color="FFFFFF" if head else "0000FF" if inp and i>1 else "000000"); c.border=BR; c.alignment=Alignment(wrap_text=True,vertical="center")
        if head: c.fill=HD
        if bold: c.fill=GR
        if i>1: c.number_format="#,##0"
    if note: c=ws.cell(r,len(vals)+1,note); c.font=f(color="595959")
s=lambda n:f"'{n}'!"
r=4
def nx(*a,**k):
    global r; put(r,*a,**k); r+=1; return r-1
nx(["Товары","Количество"],head=True); a=nx(["Готовые описания",f"=COUNT({s(n1)}A5:A{E1})"]); nx(["Исключены вами раньше, не трогал",7],inp=True); b=nx(["Не требуют изменений, не трогал",3],inp=True); t=nx(["Всего",f"=SUM(B{a}:B{b})"],bold=True); q=nx(["Товаров в карте сайта",len(MAP)],inp=True); nx(["Без статуса",f"=B{q}-B{t}"],bold=True); r+=1
o=lambda *g,orig=None:sum(1 for y in RW if y["group"] in g and y["orig"]==orig and y["orig_decision"]=="fix")
nx(["Что стало с первоначальными 158 правками","Характеристики","Фотографии","МойСклад","Всего"],head=True); a=r
for nm,g in(("Уже выполнено сотрудниками",("done",)),("Снято, больше не нужно",("drop",)),("Перешло в спорные вопросы",("dispute",)),("Осталось исправить",("char","photo","ms"))): nx([nm,o(*g,orig="характеристики"),o(*g,orig="фото"),o(*g,orig="МойСклад"),f"=SUM(B{r}:D{r})"],inp=True)
nx(["Всего"]+[f"=SUM({c}{a}:{c}{r-1})" for c in "BCDE"],bold=True); r+=1
nx(["Что осталось","Строк"],head=True); nx(["Исправления характеристик",f"=COUNT({s(n2)}A5:A{E2})"],note="в том числе 3 новые: опечатка «сэластичный» в шортах Tommy Hilfiger"); nx(["Товаров с изменением фотографий",f'=COUNTIF({s(n3)}C5:C{E3},"Осталось")']); nx(["Изменения в МойСклад",f"=COUNT({s(n4)}A5:A{E4})"]); a=nx(["Спорные вопросы",f"=COUNT({s(n5)}A5:A{E5})"]); nx(["   из них нужна сама вещь",f'=COUNTIF({s(n5)}I5:I{E5},"Нужна вещь")']); nx(["   товаров в этих вопросах",f"=SUM({s(n5)}H5:H{E5})"]); nx(["Решений вписано",f"=COUNTA({s(n5)}N5:N{E5})"]); r+=1
nx(["Проверка описаний","Количество"],head=True); nx(["Прочитано заново с актуальными характеристиками",1003],inp=True); nx(["Поправлено в этой сверке",f"=COUNTA({s(n1)}I5:I{E1})"]); nx(["Перед публикацией сверить с выгрузкой из админки",f"=COUNTA({s(n1)}K5:K{E1})"],note="под описанием могут остаться строки характеристик без подписи"); nx(["Повторов ID",f"=SUMPRODUCT(--(COUNTIF({s(n1)}C5:C{E1},{s(n1)}C5:C{E1})>1))"]); nx(["Пустых описаний",f"=COUNTBLANK({s(n1)}H5:H{E1})"]); nx(["Товаров с изменениями на сайте с первого снимка",len(ch)],inp=True); nx(["Ссылок не из карты сайта",0],inp=True); r+=1
nx(["Категория","Готовые","Исключены","Без изменений","Всего","На сайте"],head=True); a=r
for k_,n in sorted(C.Counter(o_["category"] for o_ in R.values()).items()): nx([k_,f"=COUNTIF({s(n1)}E$5:E${E1},A{r})",sum(R[h]["category"]==k_ for h in st if st[h]=="excluded"),sum(R[h]["category"]==k_ for h in st if st[h]=="keep"),f"=SUM(B{r}:D{r})",n])
nx(["Итого"]+[f"=SUM({c}{a}:{c}{r-1})" for c in "BCDEF"],bold=True); r+=1
nx(["Товары, которые не трогал","Причина"],head=True)
for h in srt([h for h in st if st[h]!="ready"]):
    nx([ttl(h),"исключён" if st[h]=="excluded" else "менять не нужно"]); c=ws.cell(r-1,3,url(h)); c.hyperlink=url(h); c.font=f(color="0563C1",underline="single")
ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0; ws.sheet_properties.pageSetUpPr.fitToPage=True
wb.save(OUT); print("строк:",E1-4,E2-4,phl,E4-4,E5-4,E6-4)
