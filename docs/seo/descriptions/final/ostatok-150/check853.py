"""Общая проверка: 853 карточки. до = снимок после пробной (pilot/all, pilot/after) и до пробной (fin/cat.json)"""
import json,re,sys,os,collections as C
from multiprocessing import Pool
from xml.etree import ElementTree as X
from lxml import html as L
S='/tmp/claude-0/s/742780471095/scratchpad/'; os.chdir(S+'desc'); sys.path[:0]=[S+'desc']
from parse import one
U='/root/.claude/uploads/db0f71ed-c22c-5c55-b700-e25f946e3e5f/'; PIL={i['handle'] for i in json.load(open(S+'otdat/1-gotovo-probnaya-20.json'))['items']}
HB={i['handle']:i for f in(S+'otdat/1-gotovo-probnaya-20.json',U+'76f9ed43-Laflamme-A-356.json',U+'3f21b378-Laflamme-B-477.json') for i in json.load(open(f))['items']}
M=json.load(open(S+'pilot/meta.json')); n=lambda s:re.sub(r'\s+',' ',s or '').strip()
b4=lambda h:S+(f'pilot/before/{h}.html' if h in PIL else f'pilot/all/html/{h}.html'); af=lambda h:S+f'final150/after/html/{h}.html'
def strip(o): return {k:strip(v) for k,v in o.items() if k!='description'} if isinstance(o,dict) else [strip(v) for v in o] if isinstance(o,list) else o
def lds(t): return [y for x in t.xpath('//script[@type="application/ld+json"]') for y in (lambda d:d if isinstance(d,list) else [d])(json.loads(x.text))]
def card(h):
    r=[]; i=HB.get(h); A,Z=one(b4(h)),one(af(h)); ta,tb=[L.fromstring(open(f,encoding='utf8').read().encode(),parser=L.HTMLParser(encoding='utf8')) for f in(b4(h),af(h))]
    eq=lambda k,a,b:r.append((k,a==b,str(a)[:200],str(b)[:200])); m=lambda t,q:[str(x) if isinstance(x,str) else n(x.text_content()) for x in t.xpath(q)]
    for k,q in dict(title='//title',h1='//h1',canonical='//link[@rel="canonical"]/@href',robots='//meta[@name="robots"]/@content',og_title='//meta[@property="og:title"]/@content',og_image='//meta[@property="og:image"]/@content').items(): eq('прежнее: '+k,m(ta,q),m(tb,q))
    for k in('rows','imgs','av','brand','title'): eq('прежнее: '+k,A[k],Z[k])
    la,lb=lds(ta),lds(tb); eq('микроразметка кроме описания прежняя',strip(la),strip(lb))
    if not i:
        for k in('desc','ld','meta'): eq('неопубликованный: '+k,A[k],Z[k])
        return h,r
    d=[x for x in tb.xpath('//details') if x.xpath('string(summary)').strip().startswith('Описание')]
    ps=[n(e.text_content()) for e in d[0].xpath('./div/*')] if d else []; w=n(i['next'])
    eq('на странице один абзац = согласованный текст',ps,[w]); eq('описание раскрыто','open' in d[0].attrib if d else False,True); eq('SEO description как рассчитан',n(Z['meta']),n(M[h]['now']))
    eq('og:description = SEO description',n((tb.xpath('//meta[@property="og:description"]/@content') or [''])[0]),n(Z['meta'])); eq('один H1 = название',m(tb,'//h1'),[n(i['facts']['title'])])
    p=[x for x in lb if x.get('@type') in('Product','ProductGroup')]; D=[n(x.get('description')) for q in p for x in [q]+q.get('hasVariant',[])]
    eq('описание в микроразметке',bool(D) and all(x==w or (len(w)>500 and w.startswith(x.rstrip('…').strip())) for x in D),True)
    sa=[s.lower().strip() for s in re.split(r'(?<=[.!?])\s+',w)]; eq('нет повторов предложений',len(sa),len(set(sa)))
    return h,r
def items(f):
    r=X.parse(f).getroot(); G='{http://base.google.com/ns/1.0}'; y=r.tag=='yml_catalog'
    return {(e.get('id') if y else e.findtext(G+'id')):((e.findtext('url') if y else e.findtext('link')).split('/product/')[1].split('?')[0],n(e.findtext('description')),re.sub(r'<description>.*?</description>','',X.tostring(e,encoding='unicode'),flags=re.S).strip()) for e in r.iter('offer' if y else 'item')}
if __name__=='__main__':
    H=[f[:-5] for f in os.listdir(S+'final150/after/html') if f.endswith('.html')]; ok=C.Counter(); bad=[]
    with Pool(4) as p:
        for h,r in p.imap_unordered(card,H,8):
            for k,s,a,b in r:
                if s: ok[k]+=1
                else: bad.append((h,k,a,b))
    json.dump(sorted({x[0] for x in bad}),open(S+"final150/bad.json","w")); print("страниц",len(H),'опубликованных',len(HB)); [print('  ',v,k) for k,v in ok.items()]; print('НЕ СОВПАЛО',len(bad),C.Counter(x[1] for x in bad)); [print('  ',x) for x in bad[:25]]
    dd=C.Counter(n(i['next']) for i in HB.values()); print('одинаковых описаний у разных товаров',[k[:80] for k,v in dd.items() if v>1])
    for f in('google','meta','yandex'):
        a,b=items(S+f'pilot/after/{f}.xml'),items(S+f'final150/after/{f}.xml'); g=[k for k in b if b[k][0] in HB]; w=[b[k][0] for k in g if b[k][1]!=n(HB[b[k][0]]['next'])]
        print(f,'предложений',len(a),'→',len(b),'| опубликованных товаров в выгрузке',len({b[k][0] for k in g}),'предложений',len(g),'| описание не то',len(w),w[:5],'| чужие описания',len([k for k in b if k in a and b[k][0] not in HB and a[k][1]!=b[k][1]]),'| другие поля',[b[k][0] for k in b if k in a and a[k][2]!=b[k][2]][:8],'| ушли',set(a)-set(b),'новые',set(b)-set(a))
