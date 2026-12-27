import json,glob,collections as C; from rebuild import *
E={x['handle']:x for x in json.load(open('../src/src.json'))['items']}; O=json.load(open('lines.json'))
V={}
for f in glob.glob('../wt/docs/seo/descriptions/verified/*.json'):
    d=json.load(open(f)); 
    for y in (d if isinstance(d,list) else d.get('items',d.values())): V[y['handle']]=y
R={o["handle"]:o for o in json.load(open("../wt/docs/seo/descriptions/registry.json"))}
READY=[h for h,y in V.items() if y.get('status')=='ready']
if __name__=='__main__':
    print(len(V),len(READY)); L={h:extra(V[h]['text'],O[h]['specs']) for h in READY}; L={h:l for h,l in L.items() if l}
    print('останутся строки под новым описанием:',len(L),'сейчас видны доп:',sum(bool(extra(E[h]['old'],O[h]['specs'])) for h in READY),'многоабзацное old:',sum(len(re.split(r"\n{2,}",(E[h]['old'] or '').strip()))>1 for h in READY))
    json.dump(L,open('left.json','w'),ensure_ascii=False,indent=0)
    G=C.defaultdict(list)
    for h,l in L.items(): G[' ⏐ '.join(l)].append(R[h]['id'])
    print(len(G))
    for k,v in G.items(): print(v,'\n  ',k)
