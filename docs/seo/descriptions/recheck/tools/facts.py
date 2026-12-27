import json,glob,re,collections as C
from diff import R,T,N,specs
V={x['handle']:x for f in sorted(glob.glob('../wt/docs/seo/descriptions/verified/*.json')) for x in json.load(open(f))}
READY=[h for h,x in V.items() if x['status']=='ready']
num=lambda s:[float(a.replace(',','.')) for a in s]
FIB=dict(хлоп='cot',cotton='cot',полиэстер='pes',полиамид='pa',нейлон='pa',эласт='el',спандекс='el',шерст='wo',мерино='wo',кашемир='cash',вискоз='vis',акрил='acr',льн='lin',лён='lin',лиоцел='lyo',модал='mod',полиуретан='pu',кож='lea',ацетат='ace',конопл='hemp',пух='down',перо='fea',пера='fea',альпак='alp',мохер='moh',полипропилен='pp',вереск='x')
def pct(s):
    s=s.lower().replace('\xa0',' ').replace(' %','%').replace('ё','е'); out=[]
    for m in re.finditer(r'(\d+(?:[.,]\d+)?)%',s):
        tail=re.split(r'\d+(?:[.,]\d+)?%',s[m.end():m.end()+55])[0]
        k=[(tail.find(w),c) for w,c in FIB.items() if tail.find(w)>=0]; out.append((float(m.group(1).replace(',','.')),min(k)[1] if k else '?'))
    return out
def cm(s): 
    o=set()
    for m in re.finditer(r'((?:\d+(?:[.,]\d+)?(?:\s*[×xх*–-]\s*)?)+)\s*(?:см|cm)',s): o|=set(num(re.findall(r'\d+(?:[.,]\d+)?',m.group(1))))
    return o
FIT=re.compile(r'\b((?:Relaxed|Regular|Classic|Slim|Boxy|Easy|Loose|Oversized?|Straight|Tapered|Standard|Muscle|Skinny|Baggy|Custom|Modern|Athletic|Cropped|Wide|90s|Original|Comfort)(?: Boxy| Straight| Tapered| Slim)?)\s?(?:Fit|fit)\b')
if __name__=='__main__':
    P=C.defaultdict(list)
    for h in READY:
        x=V[h]; t=x['text']; n=N[h]; sp=' ; '.join(f'{k}: {v}' for k,v in specs(n)); i=R[h]['id']
        a,b=set(pct(t)),set(pct(sp))
        miss={p for p in a if p not in b and not(p[1]=='?' and p[0] in {q[0] for q in b})}
        if miss: P['проценты'].append((i,sorted(miss),sorted(b),x['facts'][:150]))
        c=cm(t)-cm(sp)-{y/10 for y in cm(sp)}
        if c: P['см'].append((i,sorted(c),sorted(cm(sp)),x['facts'][:170]))
        f={m.group(1).lower() for m in FIT.finditer(t)}; g={m.group(1).lower() for m in FIT.finditer(sp+' '+n['title'])}
        if f-g: P['посадка'].append((i,f-g,g,x['facts'][:170]))
        if 'других волок' in t or 'другие волок' in t or 'остальн' in t.lower() or 'в основном' in t.lower(): P['остаток'].append((i,t[:400],[v for k,v in specs(n) if k.startswith('Сост')]))
        if re.search(r'расцветк|соседн|такой же|того же|другого цвета|у чёрн|у син|у бел|у сер',x['facts']): P['по другой расцветке?'].append((i,x['facts']))
    for k,v in P.items():
        print('\n##',k,len(v)); [print(*r,sep=' | ') for r in v]
