import sys,json,re,os,collections as C
S='/tmp/claude-0/s/742780471095/scratchpad/'; os.chdir(S+'fin'); sys.path[:0]=[S+'fin',S+'desc',S+'now']
from left import E,R
from rebuild import norm,product_text,spec_rows
P=json.load(open('plan.json')); I={p['id']:h for h,p in P.items()}
def sub(i,a,b):
    p=P[I[i]]; assert p['new'].count(a)==1,(i,a,p['new'].count(a)); p['new']='\n'.join(l.strip() for l in p['new'].replace(a,b).split('\n') if l.strip())
P[I['151.1']]['title']='Куртка C.P. Company Leather Mille Black'
sub('308.1','59% вискоза, 23% полиэстер, 16% полиамид, 2% эластан','57% вискоза, 26% полиэстер, 15% полиамид, 2% другие волокна')
sub('308.2','59% вискоза, 23% полиэстер, 16% полиамид, 2% эластан','61% вискоза, 24% полиэстер, 13% полиамид, 2% другие волокна')
sub('315.1','53% шерсть','52% шерсть')
sub('151.1','Состав: 100% Кожа.','')
sub('346.1','Размер: 11 × 17 × 5 см.','')
sub('336.1','Параметры: 30 × 43,9 × 35,6 см','')
sub('340.1','Параметры: объем 50 л (One Size)','')
sub('38.1','задний карман с логотипом','два задних кармана на пуговицах, логотип над правым')
for i in('621.1','621.2'): sub(i,'задний карман на молнии','два задних кармана под общей молнией')
pub={i['handle'] for i in json.load(open(S+'otdat/1-gotovo-probnaya-20.json'))['items']}
for f in('76f9ed43-Laflamme-A-356.json','3f21b378-Laflamme-B-477.json'): pub|={i['handle'] for i in json.load(open('/root/.claude/uploads/db0f71ed-c22c-5c55-b700-e25f946e3e5f/'+f))['items']}
rest=[h for h in P if h not in pub]; print('опубликовано/публикуется',len(pub),'осталось',len(rest),C.Counter(P[h]['group'] for h in rest))
key=lambda h:(R[h]['category'],[int(x) for x in R[h]['id'].split('.')]); rest.sort(key=key)
specs=[dict(handle=h,was=norm(P[h]['raw']),now=P[h]['new']) for h in sorted(P,key=key) if norm(P[h]['raw'])!=norm(P[h]['new'])]
print('правок характеристик',len(specs),'из них у опубликованных',[P[s['handle']]['id'] for s in specs if s['handle'] in pub])
# фото: что убрать и новый порядок — по адресам
import openpyxl
ph=[]; cat={o['h']:o for o in json.load(open('cat.json'))}
for r in openpyxl.load_workbook(S+'otdat/Laflamme-gotovnost-k-publikacii.xlsx')['Изменения фотографий'].iter_rows(min_row=5,values_only=True):
    if not r[5]: continue
    h=r[5].split('/product/')[1]; U=cat[h]['imgs']; rm=[u for u in r[16].split('\n') if u.strip()]; assert all(u in U for u in rm),h
    keep=[u for u in U if u not in rm]
    if P[h]['id'].startswith('387') : keep=[U[2]]+[u for u in keep if u!=U[2]]
    ph.append(dict(handle=h,was=U,now=keep)); print('фото',P[h]['id'],P[h]['title'],len(U),'→',len(keep))
def facts(h):
    f=dict(E[h]['facts']); p=P[h]; f.update(title=p['title'],color=p['color'] or f['color'],specs=norm(p['new'])); return f
conf=[dict(handle=h,text=P[h]['text'],facts=facts(h)) for h in sorted(pub,key=key) if any(s['handle']==h for s in specs)]
json.dump(dict(kind='laflamme-pravki',name='Правки 28.12.2026',specs=specs,photos=ph,confirm=conf),open(S+'final150/Laflamme-pravki.json','w'),ensure_ascii=False,indent=1)
it=[dict(handle=h,old=E[h]['old'],next=P[h]['text'],facts=facts(h)) for h in rest]
json.dump(dict(name='SEO C: итоговая, 150 товаров',items=it),open(S+'final150/Laflamme-C-150.json','w'),ensure_ascii=False,indent=1)
bad=0
for h in rest:
    left=[x for x in (product_text(P[h]['text'],P[h]['new']) if True else []) ]
    t=product_text(P[h]['text'],P[h]['new']); t=t if isinstance(t,str) else '\n'.join(t)
    if norm(t)!=norm(P[h]['text']): bad+=1; print('лишняя строка',P[h]['id'],t[-200:])
print('в партии',len(it),'лишних строк',bad)
MS=[(P[h]['id'],E[h]['facts']['title'],P[h]['title'],E[h]['facts']['color'],P[h]['color']) for h in rest if P[h]['title']!=E[h]['facts']['title'] or (P[h]['color'] or '')!=(E[h]['facts']['color'] or '')]
print('МойСклад',len(MS)); [print(' ',m) for m in MS]
json.dump(P,open(S+'final150/plan150.json','w'),ensure_ascii=False)
