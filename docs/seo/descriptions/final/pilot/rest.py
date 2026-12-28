import sys,json,re,collections as C
sys.path.insert(0,'../desc'); from parse import one
A={o['h']:o for o in json.load(open('../fin/cat.json'))}; HB={i['handle'] for i in json.load(open('../otdat/1-gotovo-probnaya-20.json'))['items']}
import os; F={f[:-5] for f in os.listdir('all/html') if f.endswith('.html')}
print('до',len(A),'после',len(F),'пропали',A.keys()-F,'новые',F-A.keys())
D=C.defaultdict(list); pil=C.Counter()
for h in sorted(F&A.keys()):
    z=one(f'all/html/{h}.html')
    for k in z:
        if k in A[h] and json.dumps(z[k],ensure_ascii=False)!=json.dumps(A[h][k],ensure_ascii=False):
            if h in HB: pil[k]+=1
            else: D[k].append((h,A[h][k],z[k]))
print('поля сравнения',[k for k in z if k in A[h]]); print('пробная партия, изменились поля:',dict(pil)); print('остальные товары:',{k:len(v) for k,v in D.items()})
for k,v in D.items():
    for x in v[:6]: print(k,str(x)[:400])
