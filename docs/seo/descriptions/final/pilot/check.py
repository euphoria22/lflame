"""python3 check.py [fetch] — сравнение 20 карточек и выгрузок «до» и «после»"""
import json,re,sys,os,urllib.request,collections as C,html,time
from concurrent.futures import ThreadPoolExecutor
from xml.etree import ElementTree as X
from lxml import html as L
sys.path[:0]=['../desc','../fin']
from parse import one; from rebuild import product_text,spec_rows
UA={'User-Agent':'Mozilla/5.0 check'}; n=lambda s:re.sub(r'\s+',' ',s or '').strip()
B=json.load(open('../otdat/1-gotovo-probnaya-20.json'))['items']; HB={i['handle']:i for i in B}; M=json.load(open('meta.json')); RAW=json.load(open('../fin/lines.json')); P=json.load(open('../fin/plan.json'))
D=sys.argv[2] if len(sys.argv)>2 else 'after'
if 'fetch' in sys.argv[1:2]:
    os.makedirs(D,exist_ok=True)
    def g(a): open(a[1],'wb').write(urllib.request.urlopen(urllib.request.Request(a[0],headers=UA),timeout=60).read())
    A=[(f'https://laflamme.ru/product/{h}',f'{D}/{h}.html') for h in HB]+[(f'https://laflamme.ru/feed/{f}.xml',f'{D}/{f}.xml') for f in('google','meta','yandex')]
    with ThreadPoolExecutor(6) as ex: list(ex.map(g,A))
bad=[]; ok=C.Counter()
def eq(k,a,b,h):
    if a==b: ok[k]+=1
    else: bad.append((h[:50],k,str(a)[:160],str(b)[:160]))
def head(t):
    q=lambda x:(lambda r:r if isinstance(r,str) else (r or [None])[0])(t.xpath(x))
    return dict(title=q('string(//head/title|//title)'),h1=n(q('string(//h1)')),h1n=len(t.xpath('//h1')),canonical=q('//link[@rel="canonical"]/@href'),robots=q('//meta[@name="robots"]/@content'),ogt=q('//meta[@property="og:title"]/@content'),ogi=q('//meta[@property="og:image"]/@content'))
def lds(t): return [y for x in t.xpath('//script[@type="application/ld+json"]') for y in (lambda d:d if isinstance(d,list) else [d])(json.loads(x.text))]
clip=lambda s:s if len(s)<=500 else None
for h,i in HB.items():
    a,b=f'before/{h}.html',f'{D}/{h}.html'; A,Z=one(a),one(b); ta,tb=[L.fromstring(open(f).read().encode(),parser=L.HTMLParser(encoding='utf8')) for f in(a,b)]
    d=[x for x in tb.xpath('//details') if x.xpath('string(summary)').strip().startswith('Описание')][0]; ps=[n(e.text_content()) for e in d.xpath('./div/*')]
    eq('описание = согласованный текст',ps,[i['next']],h); eq('описание открыто сразу','open' in d.attrib,True,h)
    eq('SEO description как рассчитан',n(Z['meta']),M[h]['now'],h)
    ogd=n((tb.xpath('//meta[@property="og:description"]/@content') or [''])[0]); eq('og:description = SEO description',ogd,n(Z['meta']),h)
    HA,HZ=head(ta),head(tb)
    for k in HA: eq('без изменений: '+k,HA[k],HZ[k],h)
    eq('один H1 = название',(HZ['h1n'],HZ['h1']),(1,n(i['facts']['title'])),h)
    for k in('rows','imgs','av','brand','title'): eq('без изменений: '+k,A[k],Z[k],h)
    def strip(o): return {k:strip(v) for k,v in o.items() if k!='description'} if isinstance(o,dict) else [strip(v) for v in o] if isinstance(o,list) else o
    la,lb=lds(ta),lds(tb); eq('микроразметка без описания та же',strip(la),strip(lb),h)
    p=[x for x in lb if x.get('@type') in('Product','ProductGroup')][0]; want=i['next']
    for x in [p]+p.get('hasVariant',[]): eq('описание в микроразметке',n(x['description']),want if len(want)<=500 else n(x['description']) if want.startswith(n(x['description']).rstrip('…').strip()) else want,h)
    sa=[s.lower().strip() for s in re.split(r'(?<=[.!?])\s+',want)]; eq('нет повтора предложений',len(sa),len(set(sa)),h)
ids={}
def items(f):
    r=X.parse(f).getroot(); o={}
    if r.tag=='yml_catalog':
        for e in r.iter('offer'): o[e.get('id')]=(e.findtext('url'),e.findtext('description'),re.sub(r'<description>.*?</description>','',X.tostring(e,encoding='unicode'),flags=re.S).strip())
    else:
        for e in r.iter('item'): o[e.findtext('{http://base.google.com/ns/1.0}id')]=(e.findtext('link'),e.findtext('description'),re.sub(r'<description>.*?</description>','',X.tostring(e,encoding='unicode'),flags=re.S).strip())
    return o
for f in('google','meta','yandex'):
    a,b=items(f'before/{f}.xml'),items(f'{D}/{f}.xml'); hd=lambda u:u.split('/product/')[1].split('?')[0]; pil=set(); oth=[]
    for k in b:
        h=hd(b[k][0])
        if h in HB: pil.add(h); eq(f'{f}: описание = новый текст',n(b[k][1]),HB[h]['next'],h)
        elif k in a and a[k][1]!=b[k][1]: oth.append(h)
    diff=[(hd(b[k][0])) for k in b if k in a and a[k][2]!=b[k][2]]
    print(f, 'предложений',len(a),'→',len(b),'| товаров пробной партии в выгрузке',len(pil),'| нет в выгрузке',[P[h]['id'] for h in HB if h not in pil],'| описания у чужих товаров изменились',sorted(set(oth)),'| другие поля изменились у предложений',len(diff),sorted(set(diff))[:6],'| ушли',len(set(a)-set(b)),'новые',len(set(b)-set(a)))
print('СОВПАЛО'); [print('  ',v,k) for k,v in ok.items()]
print('НЕ СОВПАЛО',len(bad)); c=C.Counter(x[1] for x in bad); print(c); [print('  ',x) for x in bad[:25]]
