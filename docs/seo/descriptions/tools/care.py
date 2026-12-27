import json,glob,re,collections as C,sys
B='/tmp/claude-0/s/742780471095/scratchpad/wt/docs/seo/descriptions/'
R={o['handle']:o for o in json.load(open(B+'registry.json'))}
CARE=re.compile(r'стир|химчист|гладить|глаж|сушить|сушк|отбелив|вручную|чистк|утюг',re.I)
NOT=re.compile(r'stonewash|stone|кислотн|выстиран|постирали|прошёл|осветл|бирок|станет|окрашивать|следы|каждой стирк|начинается',re.I)
LIM=re.compile(r'запрещ|нельзя|химчистк|вручную|ручная|точечн|не гладить|не сушить|не отбеливать|без машинной|горизонтальн|в тени|на воздухе|подвешен',re.I)
split=lambda t:re.split(r'(?<=[.!?])\s+(?=[А-ЯЁA-Z«\d])',t)
def facts(s):
    s=s.lower(); f=set()
    if re.search(r'30',s): f.add('30')
    if re.search(r'холодн',s): f.add('холодная')
    if re.search(r'деликатн|бережн',s): f.add('деликатно')
    if re.search(r'наизнанк|вывер',s): f.add('наизнанку')
    if re.search(r'отдельно',s): f.add('отдельно')
    if re.search(r'стирк|стира',s): f.add('стирка')
    return f
TAIL=re.compile(r'[,;]\s*(?:можно стирать в машине|стирать можно в машине|машинная стирка|стирка в машине|стирка деликатная, не выше 30 °C|стирать в деликатном режиме при температуре не выше 30 °C)(?=[.;])')
def run(text,specs):
    care=' ; '.join(k+' '+v for k,v in specs if CARE.search(k+' '+v) and not re.search(r'stonewash|acid wash|garment',v.lower()) or k.lower()=='уход')
    out=[];cut=[];keep=[]
    for s in split(text):
        if not CARE.search(s) or NOT.search(s): out.append(s);continue
        if not care: out.append(s);continue
        if LIM.search(s): out.append(s);keep.append(('ограничение',s));continue
        if not facts(s)<=facts(care): out.append(s);keep.append(('подробнее, чем в характеристиках: '+care,s));continue
        t=TAIL.sub('',s)
        if t!=s and not CARE.search(t): out.append(t);cut.append((s,t))
        elif re.match(r'^(Стир|Можно стир|Машинная стирка|Стирка)',s) and 'рост' not in s: cut.append((s,''))
        else: out.append(s);keep.append(('разобрать',s))
    return ' '.join(out),cut,keep
if __name__=='__main__':
    V={x['handle']:x for f in glob.glob(B+'verified/*.json') for x in json.load(open(f))}
    n=0;K=C.Counter();T=C.Counter();short=[]
    for h,x in V.items():
        if x['status'] not in('ready','question'): continue
        t,c,k=run(x['text'],R[h]['specs'])
        for q in k: K[q]+=1
        if c:
            n+=1
            for a,b in c: T[a,b]+=1
            if len(t)<130: short.append((R[h]['id'],len(t),t))
    print('меняется',n)
    for (a,b),v in T.most_common(): print(v,a,'=>',b)
    print('ОСТАВЛЕНО'); 
    for (a,b),v in K.most_common(): print(v,a[:150],'|',b)
    print('КОРОТКИЕ',len(short)); [print(*s) for s in short]
