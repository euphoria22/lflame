import json,os,collections as C; from left import E,R
P=json.load(open('plan.json')); os.makedirs('partii',exist_ok=True); [os.remove('partii/'+f) for f in os.listdir('partii')]
key=lambda h:(R[h]['category'],[int(x) for x in R[h]['id'].split('.')])
A=sorted([h for h in P if P[h]['group']=='A'],key=key); B=sorted([h for h in P if P[h]['group']=='B'],key=key)
# пробная: разные категории и бренды, пустое старое описание, несколько абзацев, один артикул у двух товаров
pil=[h for h in A if R[h]['id'] in('621.1','621.2')]; cat=C.Counter(R[h]['category'] for h in pil)
def add(c):
    for h in c:
        if len(pil)>=20: return
        if h not in pil and cat[R[h]['category']]<2: pil.append(h); cat[R[h]['category']]+=1
add([h for h in A if not (E[h]['old'] or '').strip()][:60:20]); add([h for h in A if '\n\n' in (E[h]['old'] or '').strip()][:3])
br={R[h]['brand'] for h in pil}
for h in A:
    if E[h]['facts']['brand'] not in br and len(pil)<17: br.add(E[h]['facts']['brand']); add([h])
import random; r=random.Random(1); X=A[:]; r.shuffle(X); 
for lim in (1,2):
    for h in X:
        if cat[R[h]['category']]<lim: add([h])
rest=[h for h in A if h not in pil]; G=[('Футболки и лонгсливы',),('Худи и свитшоты',),('Куртки','Джинсы','Брюки'),('Сумки и рюкзаки','Головные уборы','Аксессуары','Обувь'),('Рубашки и поло','Свитеры и кардиганы','Шорты','Нижнее белье и носки')]
assert {R[h]['category'] for h in rest}<={c for g in G for c in g}
sets=[('1-gotovo-probnaya-20','SEO 1: пробная, 20 товаров',pil)]
for n,g in enumerate(G,2): sets.append((f"{n}-gotovo-"+('futbolki','hudi','kurtki-dzhinsy-bryuki','sumki-shapki-aksessuary-obuv','rubashki-svitery-shorty-belyo')[n-2],f"SEO {n}: "+', '.join(x.lower() for x in g),[h for h in rest if R[h]['category'] in g]))
sets.append(('7-posle-pravok-v-adminke','SEO 7: после правок характеристик и фото',[h for h in B if not P[h]['ms']])); sets.append(('8-posle-pravok-v-moysklad','SEO 8: после правок в МойСклад',[h for h in B if P[h]['ms']]))
from rebuild import norm
idx={}
for fn,name,hs in sets:
    it=[]
    for h in hs:
        f=dict(E[h]['facts']); p=P[h]
        if p['group']=='B': f.update(title=p['title'],color=p['color'],specs=norm(p['new']))
        it.append(dict(handle=h,old=E[h]['old'],next=p['text'],facts=f)); assert h not in idx; idx[h]=[fn,name]
    json.dump(dict(name=name,items=it),open(f'partii/{fn}.json','w'),ensure_ascii=False,indent=1); print(fn,len(it),os.path.getsize(f'partii/{fn}.json')//1024,'КБ')
json.dump(idx,open('batch_of.json','w'),ensure_ascii=False); print('всего',len(idx),'пробная:',[(R[h]['id'],R[h]['category'],R[h]['brand']) for h in pil])
