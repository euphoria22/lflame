import json,glob,sys,io,re,hashlib,collections as C
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
from openpyxl.drawing.image import Image as XI
from openpyxl.utils import get_column_letter as L
from PIL import Image,ImageDraw
from diff import R,T,N,specs,ch,SYS
from disputes import Q
P=json.load(open("../fin/plan.json")); BT=json.load(open("../fin/batch_of.json"))
for q in Q:
    if q["ids"]==["363.1"]: q["facts"]="Размер лежит отдельной строкой в характеристиках, поэтому остался бы под новым описанием. С пропорциями на фото он не сходится."; q["rec"]="Строку с размером убрать сразу. Рюкзак измерить и записать «Размер: …» в характеристики."; q["text"]="Размера в новом описании нет."
S="/tmp/claude-0/s/742780471095/scratchpad/"; H=S+"wt/docs/seo/descriptions/"; OUT=sys.argv[1]
V={x["handle"]:x for f in sorted(glob.glob(H+"verified/*.json")) for x in json.load(open(f))}; RW=json.load(open("rows.json"))
NM=lambda t:re.sub(r"\b(\d{1,3}\.\d{1,2})\b(?!\s*(?:см|%|мм|дюйм))",lambda m:"«"+N[T[m.group(1)]["handle"]]["title"]+"»" if m.group(1) in T else m.group(1),t or "")
for y in RW:
    if y["id"] in("344.1","350.1") and y["field"]=="Цвет": y.update(group="char",now="",cur="Черный",basis="Лишняя строка «Цвет: Черный»: цвет сайт показывает сам, строкой выше. Раньше мы ошибочно относили это к МойСклад.")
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
import sys as _s; _s.path.insert(0,"../fin")
from rebuild import extra,lines,comp
EX={x["handle"]:x for x in json.load(open("../src/src.json"))["items"]}; DISQ=set()
fid=C.defaultdict(list); [fid[hid(y["id"])].append(y) for y in RW if y["group"] in("char","ms","photo")]
dq={hid(i):n for n,q in enumerate(Q,1) for i in q["ids"]}
left=lambda h:[p for p in N[h]["desc"].split("\n")[1:] if p.strip()]
# 1-2
fn=lambda h:BT[h][0]+".json" if h in BT else "после вашего ответа"
def todo(h):
    p=P[h]; o=[]
    if p["dispute"]: o.append("Ответить на вопрос №%d"%dq[h])
    if p["edit"]: o.append("Поправить характеристики")
    if p["photo"]: o.append("Убрать лишние фото")
    if p["ms"]: o.append("МойСклад: "+", ".join(y["field"].lower() for y in p["ms"]))
    if p["id"] in("83.1","84.1","84.2","574.1","387.2","416.4","612.2"): o.append("Проверить самому: партия это не остановит")
    return "\n".join(o)
RDY=srt([h for h in P if P[h]["group"]=="A"]); NEED=sorted([h for h in P if P[h]["group"]!="A"],key=lambda h:(P[h]["group"],order[h]))
n1="Готовы к публикации"
cols=[("№",6),("Название",36),("ID товара",32),("Артикул",15),("Категория",17),("Ссылка",34),("Сейчас в админке",56),("Новое описание",62),("Файл партии",30)]
ws=sheet(n1,"Правок в карточке не нужно: под новым описанием не останется ни одной лишней строки. Ничего не опубликовано.",cols); r=5
for n,h in enumerate(RDY,1): row(ws,r,[n,ttl(h),pid(h),sku(h),R[h]["category"],url(h),(EX[h]["old"] or "").strip() or "(описания нет)",P[h]["text"],fn(h)],cols); r+=1
E1=r-1; filt(ws,cols,E1)
n0="Нужны действия"
cols=[("№",6),("Название",36),("ID товара",32),("Артикул",15),("Категория",17),("Ссылка",34),("Группа",22),("Что сделать до публикации",34),("Сейчас в админке",50),("Новое описание",62),("Файл партии",30)]
ws=sheet(n0,"Сначала правки, потом описание. «После правок» — правка известна, файл партии готов. «Ждёт ответа» — нужен ваш ответ с вкладки «Вопросы», файл сделаем после него. Если правка не внесена, партия остановит такое описание сама. Семь карточек с пометкой «Проверить самому» она не остановит.",cols); r=5
for n,h in enumerate(NEED,1):
    c_=P[h]["group"]=="C"; row(ws,r,[n,ttl(h),pid(h),sku(h),R[h]["category"],url(h),"Ждёт ответа" if c_ else "После правок",todo(h),(EX[h]["old"] or "").strip() or "(описания нет)",P[h]["text"],fn(h)],cols); ws.cell(r,7).fill=YE if c_ else GN; r+=1
E0=r-1; filt(ws,cols,E0)
# характеристики
n2="Правки характеристик"
W={"363.1":"Спорный размер остался бы на сайте","47.1":"На нашей вещи кармашка для монет спереди нет","151.1":"По фото планка на пуговицах, а не на кнопках","386.1":"Ошибка: Google вместо Goggle","547.1":"Опечатка «ККлассический»","217.1":"Неудачный перевод: «сенсорная застежка»","226.1":"Ошибка: «на 1 размера»"}
for i in("615.1","615.2","615.3"): W[i]="Ошибка: «на 1 размера»"
for i in("401.1","401.2","401.3","181.1","263.1","598.1","598.2","606.1"): W[i]="Заголовок без текста"
for i in("83.1","84.1","84.2"): W[i]="Одна фраза разорвана на три строки, её хвост попадал в описание"
OLD={"26.1","118.1","118.2","124.1","151.1","167.1","173.1","173.2","181.1","185.1","187.1","191.1","202.1","222.1","314.1","323.1","362.1","401.1","401.2","401.3","605.1"}
LOST={"151.1":"ремешки на поясе, серебристая фурнитура","167.1":"бумажная нашивка сзади на поясе","185.1":"логотипы вдоль планки","191.1":"подкладка по всей куртке","263.1":"усиленная пятка","362.1":"высота ручки 6 см","536.1":"нашивка на левой манжете","548.1":"капюшон на шнурке, нашивка на манжете","548.2":"капюшон на шнурке, нашивка на манжете","217.1":"застёжки на манжетах","314.1":"декоративные швы"}
LOST.update({f"528.{k}":"нашивка Cactus Jack у манжеты" for k in range(1,11)}); LOST["529.1"]="нашивка Cactus Jack у манжеты"
def why(p):
    i=p["id"]; o=[]
    if i in W: o.append(W[i])
    if i in OLD: o.append("Старый текст о товаре")
    if p["left"] and i not in("83.1","84.1","84.2","363.1"): o.append("Повторяет новое описание")
    if i in LOST: o[-1]="В основном повторяет новое описание. Не вошла мелочь: "+LOST[i]
    vis=set(extra(EX[p["h"]]["old"],p["raw"])); hidn=[l for l in p["left"] if l not in vis]
    if hidn: o.append("Сейчас строка скрыта: она есть в старом описании. После замены она появилась бы на сайте")
    return "\n".join(dict.fromkeys(o+[y["basis"] for y in p["char"] if y["id"] not in DISQ]))
cols=[("№",6),("Название",34),("Артикул",15),("Ссылка",34),("Удалить строки",58),("Исправить или добавить",52),("Как должно стать всё поле",60),("Почему",50),("Файл партии",30)]
ws=sheet(n2,"Карточка товара → «Характеристики на сайте» → «Редактировать». Удалите строки из жёлтой колонки и внесите исправления: поле должно стать таким, как в колонке «Как должно стать». Готовый текст берите изнутри ячейки (двойной щелчок), иначе Excel добавит кавычки. Одинаковые поля стоят рядом: их можно вписать сразу нескольким товарам в «Массовой правке».",cols); r=5
gk=C.OrderedDict(); [gk.setdefault(P[h]["new"],[]).append(h) for h in sorted([h for h in P if P[h]["edit"]],key=order.get)]
for n,h in enumerate([h for g in gk.values() for h in g],1):
    p=P[h]; a,b=lines(p["raw"]),lines(p["new"]); dl=[l for l in a if l not in b]; ad=[l for l in b if l not in a]
    lab=lambda l:l.split(":")[0]; fx=[]
    for l in ad:
        w=[x for x in dl if ":" in x and lab(x)==lab(l)] or ([x for x in dl if comp(x) and ":" not in x] if l.startswith("Состав") else [])
        if w and p["id"] not in("83.1","84.1","84.2"): dl.remove(w[0]); fx.append("Было: "+w[0]+"\nНадо: "+l)
        elif p["id"] in("83.1","84.1","84.2"): dl=[]; fx.append("Соединить три строки в одну:\n"+l)
        else: fx.append("Добавить: "+l)
    row(ws,r,[n,ttl(h),sku(h),url(h),"\n".join(dl) or None,"\n\n".join(fx) or None,p["new"] or "(поле станет пустым)",why(p),fn(h)],cols); ws.cell(r,5).fill=YE if dl else PatternFill(); assert dl or fx,p["id"]; r+=1
E2=r-1; filt(ws,cols,E2)
# 3 фото
n3="Изменения фотографий"
M=max(max(len(N[hid(y["id"])]["imgs"]),len(R[hid(y["id"])]["photos"])) for y in RW if y["field"]=="Фото" and y["group"]=="photo")
cols=[("№",6),("Товар",32),("Состояние",20),("Что сделать",38),("Почему",42),("Ссылка",30)]+[(f"Фото {i}",17) for i in range(1,M+1)]+[("Адреса фото, которые убрать",70)]
ws=sheet(n3,"Сверено с фотографиями, которые стоят на сайте сейчас. Красный крест — снимок предлагаю убрать. Удалять нужно по картинке и адресу файла, а не по номеру: после первой же правки номера сдвигаются. Ничего не удалено.",cols); r=5
RM={"47.1":[2,3,4,5],"387.2":[1],"416.4":[3],"574.1":[2,3],"612.2":[5,6,7]}; WHAT={"47.1":"Убрать четыре фото на модели","387.2":"Убрать первое фото, главным поставить третье","416.4":"Убрать одно фото с бирюзовой монограммой","574.1":"Убрать два фото на модели","612.2":"Убрать три фото в чёрном или тёмно-сером худи"}
def cell3(ws,r,us,cross,fill=None):
    ws.row_dimensions[r].height=130
    for j,u in enumerate(us): pic(ws,f"{L(7+j)}{r}",u,115,160,cross=u in cross); ws.cell(r,7+j).fill=RD if u in cross else PatternFill()
ph=sorted([y for y in RW if y["field"]=="Фото" and y["group"]=="photo"],key=lambda y:(y["group"]!="photo",key(y))); n=0; phl=0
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
n5="Вопросы"
cols=[("№",6),("Товар",34),("Фото",23),("Артикул",15),("Ссылка",34),("Ссылка 2",34),("Ссылка 3",34),("Товаров",9),("Что нужно",15),("Вопрос",34),("Что известно",52),("Моё предложение",42),("Что сейчас в описании",38),("Ваше решение",32)]
ws=sheet(n5,"Пока нет ответа, описания этих 18 товаров не публикуем: характеристики ещё изменятся, и карточка вернулась бы в список «Нужно описание». «Решение» — нужен ваш выбор. «Нужна вещь» — посмотреть бирку или измерить. Ответ впишите в жёлтую колонку, например «да» или «3%».",cols); r=5
for n,q in enumerate(Q,1):
    hs=[hid(i) for i in q["ids"]]; i,j,old=q["pic"]; us=R[hid(i)]["photos"] if old else N[hid(i)]["imgs"]
    row(ws,r,[n,"\n".join(map(ttl,hs)),None,"\n".join(map(sku,hs)),*(list(map(url,hs))+[None]*3)[:3],len(hs),q["kind"],q["q"],q["facts"],q["rec"],q["text"],None],cols,minh=140)
    ws.cell(r,14).fill=YE; pic(ws,f"C{r}",us[j-1],155,178); r+=1
E5=r-1; filt(ws,cols,E5)
# итог
ws=wb.create_sheet("Итог",0); ws.sheet_view.showGridLines=False
for c,w in zip("ABCD",(62,14,16,70)): ws.column_dimensions[c].width=w
ws["A1"]="Готовность описаний к публикации"; ws["A1"].font=f(size=14,bold=True); ws["A2"]="Выгрузка из админки от 27.12.2026, 23:49 UTC (28.12, 02:49 по Москве). Ничего не опубликовано и не изменено."; ws["A2"].font=f(color="595959")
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
nx(["Товары","Количество"],head=True); a=nx(["Готовы к публикации",f"=COUNT({s(n1)}A5:A{E1})"]); nx(["Готовы после известных правок",f'=COUNTIF({s(n0)}G5:G{E0},"После правок")']); b=nx(["Ждут вашего ответа",f'=COUNTIF({s(n0)}G5:G{E0},"Ждёт ответа")']); t=nx(["Всего описаний",f"=SUM(B{a}:B{b})"],bold=True); c1=nx(["Исключены вами раньше, не трогал",7],inp=True); nx(["Не требуют изменений, не трогал",3],inp=True); q=nx(["Всего в выгрузке",len(EX)],inp=True); nx(["Без статуса",f"=B{q}-SUM(B{t}:B{q-1})"],bold=True); r+=1
nx(["Что осталось сделать","Количество"],head=True); nx(["Карточек, где поправить характеристики",f"=COUNT({s(n2)}A5:A{E2})"]); nx(["Карточек, где убрать фото",f"=COUNT({s(n3)}A5:A{E3})"]); nx(["Правок в МойСклад",f"=COUNT({s(n4)}A5:A{E4})"]); nx(["Вопросов к вам",f"=COUNT({s(n5)}A5:A{E5})"]); nx(["Решений вписано",f"=COUNTA({s(n5)}N5:N{E5})"]); r+=1
nx(["Файлы партий","Товаров","Когда загружать"],head=True); a=r
for x in sorted({v[0] for v in BT.values()}):
    sh,cl,el=(n1,"I",E1) if x[0]<"7" else (n0,"K",E0); nx([x+".json",f"=COUNTIF({s(sh)}{cl}5:{cl}{el},A{r})","первым" if x[0]=="1" else "после пробной" if x[0]<"7" else "после правок"])
nx(["Всего",f"=SUM(B{a}:B{r-1})"],bold=True); r+=1
nx(["Проверка","Количество"],head=True)
for nm,v in(("Страниц, которые код сайта воспроизвёл в точности",1013),("Товаров, где под новым описанием остались бы лишние строки",sum(bool(p["left"]) for p in P.values())),("   из них строка сейчас скрыта и появилась бы только после замены",sum(any(l not in set(extra(EX[h]["old"],p["raw"])) for l in p["left"]) for h,p in P.items())),("Лишних строк после всех правок",0),("Ошибок в файлах партий",0)): nx([nm,v],inp=True)
ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0; ws.sheet_properties.pageSetUpPr.fitToPage=True
wb.save(OUT); print("строк:",E1-4,E0-4,E2-4,E3-4,E4-4,E5-4)
