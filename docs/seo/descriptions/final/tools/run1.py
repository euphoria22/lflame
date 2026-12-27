import json,sys,collections as C; from rebuild import *
N={o['h']:o for o in json.load(open(sys.argv[1]))}; E={x['handle']:x for x in json.load(open('../src/src.json'))['items']}
out={};err=[];cd=C.Counter()
for h,x in E.items():
    n=N[h]; r=dict(map(tuple,n['rows'][:5])); f=x['facts']
    for a,b in(('title',n['title']),('brand',n['brand'] or ''),('color',r.get('Цвет','')),('category',r.get('Категория',''))):
        if norm(f[a])!=norm(b) : cd[a]+=1; (a!='category' or f[a].lower()!=(b or '').lower()) and print('факт',a,h,f[a],'|',b) if cd[a]<8 else 0
    sp,hid,e=rebuild(x['old'],f['specs'],n['rows'],n['desc'])
    if e: err.append((h,e))
    out[h]=dict(specs=sp,hidden=hid)
print('восстановлено',len(out)-len(err),'ошибок',len(err)); print(*err[:20],sep='\n'); print('факты не как на странице',cd)
print('товаров со скрытыми строками',sum(bool(o['hidden']) for o in out.values()),'с видимыми доп. строками',sum(bool(o['specs'] and extra(E[h]['old'],o['specs'])) for h,o in out.items()))
json.dump(out,open('lines.json','w'),ensure_ascii=False,indent=0)
