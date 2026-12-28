import json,hashlib,io,difflib,os
from openpyxl import Workbook
from openpyxl.styles import Font,Alignment,PatternFill,Border,Side
from openpyxl.drawing.image import Image as XI
from PIL import Image
S='/tmp/claude-0/s/742780471095/scratchpad/'; P=json.load(open(S+'final150/plan150.json')); I={p['id']:h for h,p in P.items()}
F=json.load(open(S+'final150/Laflamme-pravki.json')); CC=json.load(open(S+'final150/Laflamme-C-150.json'))['items']; cat={o['h']:o for o in json.load(open(S+'fin/cat.json'))}; src={i['handle']:i for i in json.load(open(S+'src/src.json'))['items']}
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
PH=[('550.1','Прочитать состав на бирке.','55% хлопок, 45% полиэстер','Эти цифры — с бирки серого худи. На прежнем фото бирки чёрного было 80% хлопка.'),
('215.1','Прочитать на бирке состав верха (shell).','74% полиэстер, 26% полиуретан (TPU)','У двух таких же пуховиков без капюшона сотрудники исправили верх на 100% полиэстер.'),
('186.1','Прочитать на бирке состав верха (shell).','100% полиэстер','В названии Nylon, то есть нейлон.'),
('202.1','Прочитать на бирке состав верха (shell).','63% переработанный полиэстер, 37% полиэстер','В названии Nylon, то есть нейлон.'),
('346.1','Прочитать состав на бирке внутри. Измерить ширину, высоту и глубину.','100% полиэстер. Размер 11 × 17 × 5 см убираем','В названии Nylon. По фото сумка шире, чем выше, такой размер невозможен.'),
('373.1','Прочитать состав на бирке внутри. Посмотреть, из чего ремень: кожа или ткань.','100% полиэстер; ремень — хлопок с полиэстером','В названии Nylon. На фото ремень гладкий, похож на кожу.'),
('611.1','Прочитать состав на бирке.','Состава в карточке нет','У синего такого же свитшота 58% хлопка и 42% полиэстера. На чёрный без проверки не переносим.'),
('336.1','Измерить ширину, высоту и глубину у дна.','Размер 30 × 43,9 × 35,6 см убираем','Глубина больше ширины, на фото рюкзак намного площе.'),
('340.1','Измерить ширину, высоту и глубину.','Объём 50 л убираем','На модели сумка заметно меньше.'),
('363.1','Измерить ширину, высоту и глубину.','Размер 48 × 45 × 15 см убираем','Не сходится с пропорциями на фото.')]
ms=[r for r in old['Изменения в МойСклад'].iter_rows(min_row=5,values_only=True) if r[5]]
nph=sum(len(x['was'])-len(x['now']) for x in F['photos'])
w=sheet('Согласование','Закрытие этапа 4: оставшиеся 150 товаров','Опубликовано 853 описания из 1003. Если со всем согласны, ответьте одним словом: «Согласовываю». Если нет, впишите замечание в жёлтую колонку: остальное пойдёт без него.',['№','Что согласовываете','Сколько','Почему можно без проверки вещи','Кто делает','Ваше замечание, если есть'],[5,52,14,58,30,34],True)
A=[('Исправить характеристики: убрать строки, которые повторяют описание, и ошибки, видные по фото и биркам. Вкладка «Характеристики».',f"{len(F['specs'])} карточек",'Каждая правка сверена с фотографиями. В 124 карточках из 150 и у двух шорт C.P. Company, которые уже опубликованы: там два задних кармана, а не один.','Вы запускаете готовый пакет, вносится сам'),
(f'Убрать фотографии, на которых другая вещь или другой цвет. Вкладка «Фото».',f"{len(F['photos'])} карточек, {nph} фото",'На этих снимках видны другие пуговицы, нашивки, швы или цвет. Остальные фото не меняются.','Тот же пакет, вносится сам'),
('Исправить цвет или название в МойСклад. Вкладка «МойСклад».',f'{len(ms)} карточек','Цвет сверен по фото самой вещи. Опечатки две: Corduroy и Mille. Комплект из трёх пар вы уже подтвердили.','Сотрудник: доступ сайта к МойСклад только для чтения'),
('Состав трёх свитеров Calvin Klein записать по их биркам: Tech Knit чёрный 57 / 26 / 15, светло-серый 61 / 24 / 13, Wool Blend чёрный 52 / 33 / 14.','3 карточки','Цифры читаются на фото бирок. У Tech Knit не видны последние 2%: пишем «2% другие волокна». У Wool Blend пишем ровно то, что напечатано, в сумме 99%.','Тот же пакет'),
('Оставить как записали сотрудники: 3% кашемира у трёх свитеров Calvin Klein Monogram и размер 17,5 × 12 × 9 см у сумки UGG x Telfar Small Fleece.','4 карточки','У свитеров состав сходится в 100%. Размер сумки согласуется с фото.','Ничего делать не нужно'),
('Убрать четыре неверных размера: сумка CK Nylon Reporter, рюкзак CK Structured Round, сумка CK Drawstring Tote, рюкзак Diesel Rave.','4 карточки','Размеры противоречат фото. Лучше без размера, чем с неверным. Новые впишем после замера.','Тот же пакет'),
('Опубликовать оставшиеся описания.',f'{len(CC)} товаров','Тексты верны при любом ответе на вкладке «Проверить вещи», поэтому ждать замеров не нужно.','Вы: загрузить партию и нажать две кнопки')]
for n,a in enumerate(A,1): row(w,[n,*a,None],yellow=6)
w.append([]); r=w.max_row+2
for t in ['Порядок после ответа «Согласовываю»','1. Сотрудник вносит 17 правок в МойСклад.','2. Вы вносите пакет правок. Откройте админку в Chrome и нажмите F12, вкладка Console.','    Вставьте туда весь текст из Laflamme-kod.txt и нажмите Enter. Если Chrome попросит, сначала напечатайте: allow pasting','    Вверху страницы появится зелёная кнопка: выберите файл Laflamme-pravki.json и подтвердите.','    Код меняет только карточки из файла. Если карточку успели изменить, он её пропустит. В конце скачает отчёт.','3. Вы загружаете партию Laflamme-C-150.json: «Согласовать», «Опубликовать».','4. Присылаете отчёт laflamme-otchet.json. Я проверяю все 1003 описания, и этап 4 закрыт.','Проверка десяти вещей идёт отдельно и публикацию не задерживает.']:
    w.cell(r,2,t).font=f(bold=t.startswith('Порядок')); w.cell(r,2).alignment=Alignment(wrap_text=False); r+=1
w=sheet('Проверить вещи','Проверить вживую: 10 вещей','Для сотрудника на складе. Публикацию это не задерживает. Впишите ответ в жёлтую колонку и пришлите файл: правки я подготовлю.',['№','Фото','Товар','Артикул','Что сделать','Сейчас на сайте','Почему сомневаемся','Ответ','Ссылка'],[5,16,38,15,36,34,42,34,10])
for n,(i,do,now,y) in enumerate(PH,1):
    h=I[i]; r=row(w,[n,None,P[h]['title'],art[h],do,now,y,None,url(h)],82,8); pic(w,r,2,cat[h]['imgs'][0])
w=sheet('МойСклад','МойСклад: 17 правок','Для сотрудника. Найдите товар по артикулу, исправьте поле и сохраните. На сайт изменения придут сами за несколько минут.',['№','Фото','Артикул','Товар','Поле','Сейчас','Нужно','Почему','Ссылка'],[5,16,16,44,12,36,38,50,10])
for n,x in enumerate(ms,1):
    h=x[5].split('/product/')[1]; r=row(w,[n,None,x[4],x[1],x[6],x[7],x[8],x[9],url(h)],82); w.cell(r,7).fill=YE; pic(w,r,2,cat[h]['imgs'][0])
w=sheet('Фото',f'Фотографии: убрать {nph} снимков в {len(F["photos"])} карточках','Показаны только снимки, которые убираем. Вносится пакетом, руками ничего делать не нужно.',['№','Товар','Почему','Было → станет','Ссылка','Убрать','Убрать','Убрать','Убрать'],[5,38,60,14,10,16,16,16,16])
fw={r[5].split('/product/')[1]:(r[3],r[4]) for r in old['Изменения фотографий'].iter_rows(min_row=5,values_only=True) if r[5]}
for n,x in enumerate(F['photos'],1):
    h=x['handle']; r=row(w,[n,P[h]['title'],fw[h][0]+'. '+fw[h][1],f"{len(x['was'])} → {len(x['now'])}",url(h)],82)
    for c,u in enumerate([u for u in x['was'] if u not in x['now']]): pic(w,r,6+c,u)
w=sheet('Характеристики',f"Характеристики: {len(F['specs'])} карточек",'Полный список того, что внесёт пакет. Показаны только строки, которые меняются. Руками ничего делать не нужно.',['№','Товар','Убираем','Вписываем','Почему','Ссылка'],[5,40,66,58,48,10])
Y={'308.1':'Цифры с бирки чёрного свитера, фото 10.','308.2':'Цифры с бирки светло-серого свитера, фото 10.','315.1':'На бирке напечатано 52%, фото 9.','151.1':'Куртка не целиком из кожи: капюшон и подкладка из ткани. Строка про кожу, нейлон и полиэстер остаётся.\nПовторяет новое описание','346.1':'Размер противоречит фото.','336.1':'Размер противоречит фото.','340.1':'Объём противоречит фото.','363.1':'Размер противоречит фото.','38.1':'На фото 2 и 4 сзади два кармана на пуговицах.','621.1':'На фото 2 и 4 сзади два кармана под одной молнией.','621.2':'На фото 4, 5 и 7 сзади два кармана под одной молнией.'}
L=lambda s:[l.strip() for l in s.split('\n') if l.strip()]
for n,x in enumerate(F['specs'],1):
    h=x['handle']; a,b=L(P[h]['raw']),L(P[h]['new']); row(w,[n,P[h]['title'],'\n'.join(l for l in a if l not in b) or '—','\n'.join(l for l in b if l not in a) or '—',Y.get(P[h]['id']) or why.get(h) or 'Повторяет новое описание',url(h)])
W.save('Laflamme-itogovoe-soglasovanie-150.xlsx'); print(os.path.getsize('Laflamme-itogovoe-soglasovanie-150.xlsx')//1024,'КБ',nph,len(ms),len([x for x in F['specs'] if x['handle'] in {c['handle'] for c in CC}]),[P[x['handle']]['id'] for x in F['specs'] if not why.get(x['handle']) and P[x['handle']]['id'] not in Y])
M=json.load(open(S+'pilot/meta.json')); print('SEO desc изменилось у опубликованных',sum(M[h]['was']!=M[h]['now'] for h in M if h not in {c['handle'] for c in CC}))
