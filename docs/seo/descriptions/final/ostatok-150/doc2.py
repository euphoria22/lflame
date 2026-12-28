import json,hashlib,io,difflib,os
from openpyxl import Workbook
from openpyxl.styles import Font,Alignment,PatternFill,Border,Side
from openpyxl.drawing.image import Image as XI
from PIL import Image
S='/tmp/claude-0/s/742780471095/scratchpad/'; P=json.load(open(S+'final150/plan-final.json')); I={p['id']:h for h,p in P.items()}
F=json.load(open(S+'final150/paket/pravki.json')); CC=json.load(open(S+'final150/Laflamme-C-150.json'))['items']; cat={o['h']:o for o in json.load(open(S+'fin/cat.json'))}; src={i['handle']:i for i in json.load(open(S+'src/src.json'))['items']}
art={h:next((v for k,v in cat[h]['rows'] if k=='Артикул'),'') for h in cat}
import openpyxl; old=openpyxl.load_workbook(S+'otdat/Laflamme-gotovnost-k-publikacii.xlsx')
why={r[3].split('/product/')[1]:r[7] for r in old['Правки характеристик'].iter_rows(min_row=5,values_only=True) if r[3]}
W=Workbook(); f=lambda **k:Font(name='Arial',size=k.pop('size',10),**k); wrap=Alignment(wrap_text=True,vertical='top'); line=Border(bottom=Side(style='thin',color='D9D9D9')); HD=PatternFill('solid',fgColor='1F3D2E'); YE=PatternFill('solid',fgColor='FFF6CC')
def sheet(t,title,note,heads,widths,first=False):
    w=W.active if first else W.create_sheet(); w.title=t; w['A1']=title; w['A1'].font=f(size=14,bold=True); w['A2']=note; w['A2'].font=f(color='555555'); w.merge_cells(start_row=2,start_column=1,end_row=2,end_column=len(heads)); w['A2'].alignment=wrap; w.row_dimensions[2].height=15*(1+len(note)*1.05//sum(widths))+4
    for c,(h,x) in enumerate(zip(heads,widths),1):
        z=w.cell(4,c,h); z.font=f(bold=True,color='FFFFFF'); z.fill=HD; z.alignment=wrap; w.column_dimensions[z.column_letter].width=x
    w.freeze_panes='A5'; w.sheet_view.showGridLines=False; w.page_setup.orientation='landscape'; w.page_setup.fitToWidth=1; w.page_setup.fitToHeight=0; w.sheet_properties.pageSetUpPr=openpyxl.worksheet.properties.PageSetupProperties(fitToPage=True); w.widths=widths; return w
def row(w,v,minh=0,yellow=None):
    r=w.max_row+1 if w.max_row>=4 else 5; h=15
    for c,x in enumerate(v,1):
        z=w.cell(r,c,x); z.font=f(); z.alignment=wrap if c>1 else Alignment(horizontal='center',vertical='top'); z.border=line
        if isinstance(x,str):
            if x.startswith('https://'): z.hyperlink=x; z.value='открыть'; z.font=f(color='0563C1',underline='single')
            else: h=max(h,13.5*sum(1+int(len(l)*1.1//w.widths[c-1]) for l in x.split('\n')))
        if yellow==c: z.fill=YE
    w.row_dimensions[r].height=min(400,max(h+4,minh)); return r
def pic(w,r,c,u,px=100):
    im=Image.open(S+'desc/ph/'+hashlib.md5(u.encode()).hexdigest()[:16]+'.jpg').convert('RGB'); im.thumbnail((px*2,px*2)); b=io.BytesIO(); im.save(b,'JPEG',quality=80); x=XI(b); k=px/max(im.size); x.width,x.height=int(im.width*k),int(im.height*k); w.add_image(x,w.cell(r,c).coordinate)
url=lambda h:'https://laflamme.ru/product/'+h
PH=[('308.1','Прочитать состав на бирке целиком, все волокна до 100%.','59% вискоза, 23% полиэстер, 16% полиамид, 2% эластан','На фото бирки 57 / 26 / 15, последние 2% не видны.'),
('308.2','Прочитать состав на бирке целиком, все волокна до 100%.','59% вискоза, 23% полиэстер, 16% полиамид, 2% эластан','На фото бирки 61 / 24 / 13, последние 2% не видны.'),
('315.1','Прочитать состав на бирке целиком, все волокна до 100%.','53% шерсть, 33% полиэстер, 14% полиамид','На фото бирки шерсти 52%, вместе выходит 99%.'),
('151.1','Прочитать на бирке состав верха, капюшона и подкладки.','Две строки: «100% Кожа» и «кожа, нейлон, полиэстер»','Строки спорят: капюшон у куртки из ткани.'),
('364.1','Прочитать состав верха на бирке целиком, все волокна до 100%.','Верх: 40% переработанный полиэстер, 18% переработанный полиуретан','Вместе только 58%, остальное не названо.'),
('85.1','Прочитать бирку: указан ли переработанный (recycled) полиэстер. Проверить четыре цвета.','53% переработанный полиэстер, 47% акрил','На фото бирки просто polyester, без слова recycled.'),
('550.1','Прочитать состав на бирке.','55% хлопок, 45% полиэстер','Эти цифры — с бирки серого худи. На прежнем фото бирки чёрного было 80% хлопка.'),
('215.1','Прочитать на бирке состав верха (shell).','74% полиэстер, 26% полиуретан (TPU)','У двух таких же пуховиков без капюшона сотрудники исправили верх на 100% полиэстер.'),
('186.1','Прочитать на бирке состав верха (shell).','100% полиэстер','В названии Nylon, то есть нейлон.'),
('202.1','Прочитать на бирке состав верха (shell).','63% переработанный полиэстер, 37% полиэстер','В названии Nylon, то есть нейлон.'),
('346.1','Прочитать состав на бирке внутри. Измерить ширину, высоту и глубину.','100% полиэстер. Размер 11 × 17 × 5 см убираем','В названии Nylon. По фото сумка шире, чем выше, такой размер невозможен.'),
('373.1','Прочитать состав на бирке внутри. Посмотреть, из чего ремень: кожа или ткань.','100% полиэстер; ремень — хлопок с полиэстером','В названии Nylon. На фото ремень гладкий, похож на кожу.'),
('611.1','Прочитать состав на бирке.','Состава в карточке нет','У синего такого же свитшота 58% хлопка и 42% полиэстера. На чёрный без проверки не переносим.'),
('336.1','Измерить ширину, высоту и глубину у дна.','Размер 30 × 43,9 × 35,6 см убираем','Глубина больше ширины, на фото рюкзак намного площе.'),
('340.1','Измерить ширину, высоту и глубину.','Объём 50 л убираем','На модели сумка заметно меньше.'),
('363.1','Измерить ширину, высоту и глубину.','Размер 48 × 45 × 15 см убираем','Не сходится с пропорциями на фото.')]

SHA=open('sha.txt').read().strip(); META=json.load(open('final-meta.json')); ADDED=[P[I[i]] for i in META['add'] if META['add'][i]]
ms=[r for r in old['Изменения в МойСклад'].iter_rows(min_row=5,values_only=True) if r[5]]
PHOTO=json.load(open(S+'wt-old-photos.json'))
nph=sum(len(x['was'])-len(x['now']) for x in PHOTO)
ART85=', '.join(art[I['85.'+k]] for k in '1234'); NV=len(PH)+3
w=sheet('Итог и инструкция','Этап 4 SEO: финальный пакет','853 описания из 1003 уже на сайте и проверены. Этот пакет закрывает оставшиеся 150.',['№','Ваше замечание','Что сделано'],[5,58,112],True)
A=[('Три бейсболки Calvin Klein: лишние абзацы.','Переносы исправлены, текст строк прежний. Раньше сборка не видела разницу, если менялись только переносы. Проверены все 1003 карточки: после пакета лишних абзацев не будет ни у одной.'),
('Не придумывать проценты состава.','«2% другие волокна» убрано. Спорные составы не меняются: три свитера Calvin Klein, куртка C.P. Company Mille, сумка Diesel Rave Crossbody и четыре шапки Calvin Klein. Состав меняется только у двух вещей, где бирка на фото читается целиком: тёмные джинсы Tommy Jeans Mid-Rise Loose (99% хлопок, 1% эластан) и синий свитшот Yeezy Gap High Neck (58% хлопок, 42% полиэстер).'),
('Сохранить полезные характеристики.',f'Возвращены в {len(ADDED)} карточках. Убираем только повторы описания, рекламные фразы и то, что расходится с фото. Четыре невозможных размера сумок и рюкзаков пакет убирает до замера. Манжеты «на сенсорной застежке» у куртки Tommy Hilfiger New York не возвращены: на фото манжеты на резинке.'),
('Не удалять фотографии автоматически.','Фотографии из пакета исключены. Пять карточек для ручной правки на вкладке «Фото». Публикацию описаний они не задерживают.'),
('Резервная копия, параллельные правки, история.','До записи: полный зашифрованный бэкап базы штатной командой и отдельная копия карточек. Не получился бэкап — запись не начнётся. Если сотрудник успел поправить характеристики, карточка пропускается. Запись истории читается из базы по каждой карточке: прежний текст, новый текст, имя.'),
('Без вставки кода в админку.','Правки вносит одна команда на сервере, как при прошлой выкладке. Она вызывает готовые функции магазина. Код сайта не меняется, выкладка не нужна, сайт не останавливается.')]
for n,a in enumerate(A,1): row(w,[n,*a])
def block(t,ls):
    r=w.max_row+2; w.cell(r,2,t).font=f(bold=True,size=11)
    for x in ls:
        r+=1; m=x.startswith('$ '); w.merge_cells(start_row=r,start_column=2,end_row=r,end_column=3); z=w.cell(r,2,x[2:] if m else x); z.font=Font(name='Courier New',size=10) if m else f(); z.alignment=wrap
        if m: z.fill=PatternFill('solid',fgColor='EFEFEF')
        w.row_dimensions[r].height=15*(1+int(len(x)*(1.25 if m else 1.0)//168))+3
block('Инструкция',['1. Сотрудник вносит 17 правок в МойСклад и ждёт, пока они появятся на сайте. Кто-то не успел — остальные товары это не задержит.',
'2. На сервере скачайте пакет:',f'$ cd ~/lflame && git fetch origin docs/seo-descriptions && mkdir -p infra/backups/seo && git archive {SHA} docs/seo/descriptions/final/paket | tar -x -C infra/backups/seo --strip-components=5',
'3. Внесите правки. Команда сама проверит карточки, сделает бэкап и сверит историю:','$ bash infra/backups/seo/paket.sh vnesti',
'4. В админке загрузите партию Laflamme-C-150.json, нажмите «Согласовать» и «Опубликовать».',
'5. Снимите итоговый отчёт и пришлите его текст. Команда ничего не меняет:','$ bash infra/backups/seo/paket.sh itog',
'Если партия показала «Проверить заново», исправьте причину и загрузите тот же файл ещё раз: опубликованные товары она пропустит.',
'Если понадобится вернуть прежние характеристики:','$ bash infra/backups/seo/paket.sh vernut'])
block('Проверено на локальной копии магазина',['Чистый проход: 125 карточек из 125 внесены, 125 записей истории сверены, опубликованы 150 описаний из 150, в итоге 1003 из 1003. Цены, фото и остальные поля не изменились.',
'Сотрудник поправил карточку до запуска и ещё одну во время бэкапа: обе остались с его текстом, остальные 123 внесены.',
'История отключена или бэкап не получился: команда остановилась, ничего не изменено.',
'Бэкап расшифрован и развёрнут, данные до правок на месте. Повторный запуск ничего не дублирует. Возврат вернул 125 карточек из 125.',
'На рабочем сервере пакет ещё не запускался.'])
w=sheet('Проверить вещи',f'Проверить вживую: {NV} вещей','Для сотрудника на складе. Публикацию это не задерживает. Впишите ответ в жёлтую колонку и пришлите файл: правки я подготовлю.',['№','Фото','Товар','Артикул','Что сделать','Сейчас на сайте','Почему сомневаемся','Ответ','Ссылка'],[5,16,38,15,36,34,42,34,10])
for n,(i,do,now,y) in enumerate(PH,1):
    h=I[i]; r=row(w,[n,None,(P[h]['title'] if i!='85.1' else 'Шапки Calvin Klein Embossed Logo Beanie: чёрная, бордовая, тёмно-зелёная, серая'),(ART85 if i=='85.1' else art[h]),do,now,y,None,url(h)],82,8); pic(w,r,2,cat[h]['imgs'][0])
w=sheet('МойСклад','МойСклад: 17 правок','Для сотрудника. Найдите товар по артикулу, исправьте поле и сохраните. На сайт изменения придут сами за несколько минут.',['№','Фото','Артикул','Товар','Поле','Сейчас','Нужно','Почему','Ссылка'],[5,16,16,44,12,36,38,50,10])
for n,x in enumerate(ms,1):
    h=x[5].split('/product/')[1]; r=row(w,[n,None,x[4],x[1],x[6],x[7],x[8],x[9],url(h)],82); w.cell(r,7).fill=YE; pic(w,r,2,cat[h]['imgs'][0])
w=sheet('Фото',f'Фотографии: убрать {nph} снимков в {len(PHOTO)} карточках','Для ручной правки в админке. Показаны снимки, которые убираем. У белой футболки C.P. Company Goggle главным после этого поставьте бывшее третье фото.',['№','Товар','Почему','Было → станет','Ссылка','Убрать','Убрать','Убрать','Убрать'],[5,38,60,14,10,16,16,16,16])
fw={r[5].split('/product/')[1]:(r[3],r[4]) for r in old['Изменения фотографий'].iter_rows(min_row=5,values_only=True) if r[5]}
for n,x in enumerate(PHOTO,1):
    h=x['handle']; r=row(w,[n,P[h]['title'],fw[h][0]+'. '+fw[h][1],f"{len(x['was'])} → {len(x['now'])}",url(h)],82)
    for c,u in enumerate([u for u in x['was'] if u not in x['now']]): pic(w,r,6+c,u)
w=sheet('Характеристики',f"Характеристики: {len(F['specs'])} карточек",'Полный список того, что внесёт пакет. Показаны только строки, которые меняются.',['№','Товар','Убираем','Вписываем','Почему','Ссылка'],[5,40,66,58,48,10])
Y={**{k:'Строка была разорвана переносами, на сайте получались лишние абзацы.' for k in('83.1','84.1','84.2')},**{'85.'+k:'Шапка однотонная, контрастной отделки нет. Логотип выпуклый. Состав не меняем до проверки бирки.' for k in '1234'},'151.1':'Повторяет новое описание. Состав не меняем до проверки бирки.','346.1':'Размер противоречит фото.','336.1':'Размер противоречит фото.','340.1':'Объём противоречит фото.','363.1':'Размер противоречит фото.','38.1':'На фото 2 и 4 сзади два кармана на пуговицах.','621.1':'На фото 2 и 4 сзади два кармана под одной молнией.','621.2':'На фото 4, 5 и 7 сзади два кармана под одной молнией.'}
L=lambda s:[l.strip() for l in s.split('\n') if l.strip()]
import re as _r
for n,x in enumerate(F['specs'],1):
    h=x['handle']; i=P[h]['id']; a,b=L(P[h]['raw']),L(x['now']); y=Y.get(i) or why.get(h) or 'Повторяет новое описание'
    y=_r.sub(r'В основном повторяет новое описание\. Не вошла мелочь:[^\n]*','Повторяет новое описание',y)
    if i in META['add']: y+='\nПолезное из старых строк сохранено'
    row(w,[n,P[h]['title'],'\n'.join(l for l in a if l not in b) or '—','\n'.join(l for l in b if l not in a) or '—',y,url(h)])
W.save('Laflamme-itog-etapa-4.xlsx'); print(os.path.getsize('Laflamme-itog-etapa-4.xlsx')//1024,'КБ; вернули',len(ADDED),'вещей проверить',NV,'фото',nph,'мойсклад',len(ms),'без причины',[P[x['handle']]['id'] for x in F['specs'] if not why.get(x['handle']) and P[x['handle']]['id'] not in Y])
