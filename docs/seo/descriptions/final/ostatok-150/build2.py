# Окончательная сборка: пакет правок характеристик, партия C, эталон для проверки 1003 описаний
import json,re,sys,hashlib,copy
S='/tmp/claude-0/s/742780471095/scratchpad/'; sys.path[:0]=[S+'fin',S+'desc',S+'now']
import os; os.chdir(S+'fin')
from left import E,R
from rebuild import norm,product_text,extra,lines,spec_rows
os.chdir(S+'final150')
P=json.load(open('plan150.json')); I={p['id']:h for h,p in P.items()}
C=[i['handle'] for i in json.load(open('Laflamme-C-150.json'))['items']]
UP='/root/.claude/uploads/db0f71ed-c22c-5c55-b700-e25f946e3e5f/'
pub={}
for f in(S+'otdat/1-gotovo-probnaya-20.json',UP+'76f9ed43-Laflamme-A-356.json',UP+'3f21b378-Laflamme-B-477.json'):
    for i in json.load(open(f))['items']: pub[i['handle']]=i
assert len(pub)==853 and not set(pub)&set(C)
def sub(i,a,b):
    p=P[I[i]]; assert p['new'].count(a)==1,(i,a); p['new']='\n'.join(l.strip() for l in p['new'].replace(a,b).split('\n') if l.strip())
# 1. Спорные составы остаются как в карточке — до проверки бирок
SPOR={}
def back(i,now,was):
    sub(i,now,was); SPOR[i]=was
el='Состав: 59% вискоза, 23% полиэстер, 16% полиамид, 2% эластан'
back('308.1','Состав: 57% вискоза, 26% полиэстер, 15% полиамид, 2% другие волокна',el)
back('308.2','Состав: 61% вискоза, 24% полиэстер, 13% полиамид, 2% другие волокна',el)
back('315.1','Состав: 52% шерсть, 33% полиэстер, 14% полиамид','Состав: 53% шерсть, 33% полиэстер, 14% полиамид')
back('364.1','Состав: верх: искусственная кожа (PU); подкладка: 100% переработанный полиэстер','Состав: основной материал: PU; верх: 40% переработанный полиэстер, 18% переработанный полиуретан; подкладка: 100% переработанный полиэстер')
for k in'1234': back('85.'+k,'Состав: 53% полиэстер, 47% акрил','Состав: 53% переработанный полиэстер, 47% акрил'); P[I['85.'+k]]['new']+='\nЭкологичность: переработанный полиэстер'
back('151.1','Состав: кожа, нейлон, полиэстер.','Состав: 100% Кожа.\nСостав: кожа, нейлон, полиэстер.')
for i,w in SPOR.items(): assert all(l in lines(P[I[i]]['raw']) for l in w.split('\n')),i
# 2. Возвращаем полезное, чего нет в новом описании: одна подписанная строка, иначе сайт показал бы её отдельным абзацем
ADD={
'151.1':'Детали: классический воротник, двусторонняя молния, капюшон с регулируемым шнурком, регулируемые ремешки на поясе, фурнитура серебристого цвета',
'167.1':'Детали: бумажная нашивка с логотипом сзади на поясе, манжеты на пуговицах, фирменная металлическая фурнитура',
'173.1':'Застёжка: молния по всей длине','173.2':'Застёжка: молния по всей длине',
'222.1':'Особенности: ткань устойчива к зацепам и разрывам',
'185.1':'Крой: классический\nДетали: логотипы Calvin Klein вдоль планки молнии, полностью на подкладке',
'191.1':'Детали: полностью на подкладке',
'200.1':'Детали: круглый вырез, молния по всей длине, внутренний и накладной карманы, отделка в рубчик',
'200.2':'Детали: круглый вырез, молния по всей длине, внутренний и накладной карманы, отделка в рубчик',
'202.1':'Детали: застёжка-молния спереди, внутренний воротник в стиле бомбер, полностью на подкладке',
'217.1':'Посадка: обычная','220.1':'Посадка: обычная','221.1':'Посадка: обычная',
'263.1':'Крой: стандартная посадка, удобная шнуровка\nДетали: усиленная пятка для стабильности, лёгкая и гибкая подошва\nТехнологии: ABZORB снижает ударную нагрузку, N-ergy улучшает амортизацию и отдачу при ходьбе',
'314.1':'Детали: декоративные швы','362.1':'Ручка: несъёмная, нерегулируемая, высота 6 см',
'441.1':'Детали: круглый вырез, короткие рукава',
'529.1':'Детали: нашивка Cactus Jack на кармане',
'536.1':'Детали: длинные рукава, нашивка с вышитым логотипом на левой манжете',
'547.1':'Детали: трикотажная резинка',
'548.1':'Детали: капюшон на шнурке, нашивка с вышитым логотипом на левой манжете, вышивка логотипа на кармане',
'548.2':'Детали: капюшон на шнурке, нашивка с вышитым логотипом на левой манжете, вышивка логотипа на кармане',
'610.1':'Детали: вышитый логотип на груди и манжете'}
for k in range(1,11):
    if 'нашивк' not in P[I[f'528.{k}']]['text']: ADD[f'528.{k}']='Детали: нашивка Cactus Jack внизу спереди'
for i,l in ADD.items(): p=P[I[i]]; assert not re.search(r'^Детали:',p['new'],re.M) or not re.search(r'^Детали:',l,re.M),i; p['new']='\n'.join(x for x in (p['new'],l) if x)
# правка есть, если отличается сам текст: переносы строк тоже считаются
key=lambda h:(R[h]['category'],[int(x) for x in R[h]['id'].split('.')]); clean=lambda s:'\n'.join(lines(s))
specs=[dict(handle=h,was=norm(P[h]['raw']),now=clean(P[h]['new'])) for h in sorted(P,key=key) if clean(P[h]['raw'])!=clean(P[h]['new'])]
N={x['handle']:x['now'] for x in specs}
def facts(h):
    f=dict(E[h]['facts']); p=P[h]; f.update(title=p['title'],color=p['color'] or f['color'],specs=norm(N.get(h,p['raw']))); return f
C.sort(key=key)
items=[dict(handle=h,old=E[h]['old'],next=P[h]['text'],facts=facts(h)) for h in C]
conf=[dict(handle=h,text=P[h]['text'],facts=facts(h)) for h in N if h in pub]
json.dump(dict(name='SEO C: итоговая, 150 товаров',items=items),open('Laflamme-C-150.json','w'),ensure_ascii=False,indent=1)
sha=lambda s:hashlib.sha256(re.sub(r'\r\n?','\n',s or '').strip().encode()).hexdigest()[:20]
exp=[[h,sha(pub[h]['next'] if h in pub else P[h]['text']),sha(pub[h]['old'] if h in pub else E[h]['old'])] for h in [*pub,*C]]
json.dump(dict(specs=specs,confirm=conf,expect=exp),open('paket/pravki.json','w'),ensure_ascii=False,indent=0)
json.dump(P,open('plan-final.json','w'),ensure_ascii=False); json.dump(dict(spor=SPOR,add=ADD),open('final-meta.json','w'),ensure_ascii=False)
bad=[(P[h]['id'],extra(P[h]['text'],N.get(h,P[h]['raw']))) for h in P if extra(P[h]['text'],N.get(h,P[h]['raw']))]
print('правок',len(specs),'у опубликованных',[P[c['handle']]['id'] for c in conf],'в партии',len(items),'эталон',len(exp),'лишние абзацы по всем 1003:',bad,'пустых',[P[h]['id'] for h in N if not N[h]])
print('бейсболки в правках',[i for i in('83.1','84.1','84.2') if I[i] in N])
# какие проценты меняются
pc=lambda s:sorted(re.findall(r'\d+\s*%[^,;.\n]*',s.lower()))
for x in specs:
    a,b=pc(P[x['handle']]['raw']),pc(x['now'])
    if a!=b: print('СОСТАВ',P[x['handle']]['id'],a,'→',b)
# что из удалённого не осталось ни в описании, ни в характеристиках
stop=set('этот эта эти который которая благодаря также идеально выбор любой одежды стиль стильный комфорт'.split())
st=lambda s:{w[:5] for w in re.findall(r'[a-zа-яё]{4,}|\d+',s.lower().replace('ё','е')) if w not in stop}
for x in specs:
    p=P[x['handle']]; have=st(p['text']+' '+x['now']); w=[(l,sorted(st(l)-have)) for l in lines(p['raw']) if l not in lines(x['now'])]
    w=[(l,m) for l,m in w if m]
    if w: print(p['id'],' ‖ '.join(f'{l[:110]} → {",".join(m)}' for l,m in w))
