import re,sys,time,hashlib,gzip,json,os,subprocess,urllib.parse as U
from concurrent.futures import ThreadPoolExecutor
import http.client,ssl
D="html";os.makedirs(D,exist_ok=True)
B="https://laflamme.ru"
def get(u):
    t=time.time()
    p=subprocess.run(["curl","-s","-m","40","-A","Mozilla/5.0 (compatible; SeoAuditBot/1.0)","-w","\n@@%{http_code} %{time_starttransfer} %{redirect_url} %{content_type}",u],capture_output=True)
    body,_,m=p.stdout.rpartition(b"\n@@")
    m=m.decode().split(" ");return int(m[0] or 0),float(m[1]),m[2],body
seen={};src={}
dis=("/cart","/checkout","/account","/search","/favorites","/order/","/unsubscribe","/api/")
def norm(h,base):
    u=U.urljoin(base,h).split("#")[0]
    return u if u.startswith(B) else None
q=[]
for f in ("pages","landings","blog","products-1"):
    for l in re.findall(r"<loc>([^<]+)",open(f+".xml").read()): q.append(l.replace("&amp;","&"));src[l]="sitemap"
q=list(dict.fromkeys(q)); known=set(q); MAX=int(sys.argv[1])
def work(u):
    for i in range(2):
        try: r=get(u)
        except Exception as e: r=(0,0,"",b"")
        if r[0]: break
    return u,r
with ThreadPoolExecutor(5) as ex:
    n=0
    while q and n<MAX:
        batch,q=q[:200],q[200:]
        for u,(c,t,rd,b) in ex.map(work,batch):
            n+=1; h=hashlib.md5(u.encode()).hexdigest()
            links=[]
            if c==200:
                gzip.open(f"{D}/{h}.gz","wb",3).write(b)
                s=b.decode("utf8","ignore"); s2=re.sub(r"<script.*?</script>","",s,flags=re.S)
                for a in re.findall(r"<a\b[^>]*?\bhref=\"([^\"]*)\"",s2):
                    a=norm(a.replace("&amp;","&"),u)
                    if a: links.append(a)
            seen[u]={"c":c,"t":t,"rd":rd,"len":len(b),"h":h,"links":links,"src":src.get(u,"link")}
            for a in set(links):
                p=a[len(B):]
                if a not in known and not p.startswith(dis) and not re.search(r"\.(png|jpg|svg|pdf|xml|webp)$",p):
                    known.add(a)
                    if "?" not in a: q.append(a)
        json.dump(seen,open("crawl.json","w")); print(n,len(q),flush=True)
json.dump(sorted(k for k in known if "?" in k),open("params.json","w"))
print("DONE")
