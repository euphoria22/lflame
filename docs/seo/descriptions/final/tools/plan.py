import json,collections as C; from left import *
RW=json.load(open('../now/rows.json')); T={o['id']:h for h,o in R.items()}
act=C.defaultdict(lambda:C.defaultdict(list)); 
for y in RW:
    if y['id'] in('344.1','350.1') and y['field']=='Цвет': y.update(group='char',now='',cur='Черный',basis='Строка «Цвет: Черный» лежит в характеристиках и повторяет «Цвет: Чёрный», который сайт ставит сам. Лишнюю строку убрать; в МойСклад менять нечего.')
    if y['group'] in('char','ms','photo','dispute'): act[T[y['id']]][y['group']].append(y)
import runpy
Q=runpy.run_path('../now/disputes.py')['Q']; DIS={T[i]:q for q in Q for i in q['ids']}
JOIN={'83.1':1,'84.1':1,'84.2':1}
P={}
for h in READY:
    i=R[h]['id']; raw=O[h]['specs'] or ''; ls=lines(raw); txt=V[h]['text']; un=[l for l in ls if not SPEC.match(l) and not comp(l)]
    if i in JOIN:   # одна фраза разорвана переносами: склеиваем обратно
        k=[n for n,l in enumerate(ls) if l.startswith('Детали:')][0]; assert un==ls[k+1:k+3],i; new=ls[:k]+[' '.join(ls[k:k+3])]+ls[k+3:]
    else: new=[l for l in ls if l not in un] if extra(txt,raw) else list(ls)
    title,color=E[h]['facts']['title'],E[h]['facts']['color']; ed=[]
    if h not in DIS:
        for y in act[h]['char']:
            f=y['field']; m=[n for n,l in enumerate(new) if (SPEC.match(l) and SPEC.match(l)[1].strip()==f) or (f=='Состав' and not SPEC.match(l) and comp(l))]
            if y['now'] in(None,''): assert len(m)==1,(i,f); new.pop(m[0])
            elif not m: new.insert(0,f+': '+y['now'])
            else:
                assert len(m)==1 and norm(new[m[0]].split(':',1)[-1])==norm(y['cur']),(i,f,new[m[0]],y['cur']); new[m[0]]=f+': '+y['now']
            ed.append(y)
        for y in act[h]['ms']:
            if y['field']=='Название': assert norm(title)==norm(y['cur']); title=y['now']
            else: assert color==y['cur'],(i,color,y['cur']); color=y['now']
    ns='\n'.join(new); assert product_text(txt,ns)==[txt],i
    hid=[l for l in un if l in txt]
    P[h]=dict(id=i,h=h,un=un,hid=hid,left=extra(txt,raw),raw=raw,new=ns,title=title,color=color,char=ed,ms=act[h]['ms'],photo=act[h]['photo'],dispute=DIS[h]['q'] if h in DIS else None,text=txt)
    p=P[h]; p['edit']=ls!=new; p['group']='C' if p['dispute'] else 'B' if p['edit'] or p['ms'] or p['photo'] else 'A'
json.dump(P,open('plan.json','w'),ensure_ascii=False,indent=0)
if __name__=='__main__':
    print(C.Counter(p['group'] for p in P.values())); B=[p for p in P.values() if p['group']=='B']
    print('доп. строки',sum(bool(p['left']) for p in P.values()),'из них B',sum(bool(p['left']) for p in B),'строки, скрытые и новым текстом',[(p['id'],p['hid']) for p in P.values() if p['hid']][:8])
    print('правка поля',sum(p['edit'] for p in P.values()),'char',sum(bool(p['char']) for p in P.values()),'ms',sum(bool(p['ms']) for p in P.values()),'photo',sum(bool(p['photo']) for p in P.values()),'dispute',sum(bool(p['dispute']) for p in P.values()))
    print('правка char у спорных',[p['id'] for p in P.values() if p['dispute'] and act[p['h']]['char']+act[p['h']]['ms']])
    print('B только фото',[p['id'] for p in B if not p['edit'] and not p['ms']],'только МС',[p['id'] for p in B if not p['edit'] and p['ms']])
    G=C.defaultdict(list)
    for p in P.values():
        if p['edit']: G[p['new']].append(p['id'])
    print('разных итоговых полей',len(G)); print(*[(len(v),v[:4],k[:80]) for k,v in sorted(G.items(),key=lambda x:-len(x[1]))[:12]],sep='\n')
    print('new==old',[p['id'] for p in P.values() if norm(p['text'])==norm(E[p['h']]['old'])])
