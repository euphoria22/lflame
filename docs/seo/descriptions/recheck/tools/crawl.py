import re,os,urllib.request,time
from concurrent.futures import ThreadPoolExecutor
def get(u):
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0 check"}),timeout=60) as r: return r.read().decode("utf8")
        except Exception as e: err=e; time.sleep(2*k+1)
    return None
idx=get("https://laflamme.ru/sitemap.xml"); U=[]
for s in re.findall(r"<loc>(.*?)</loc>",idx):
    if "products" in s: U+=re.findall(r"<loc>(.*?)</loc>",get(s))
open("urls.txt","w").write("\n".join(U)); print("товаров в карте",len(U),flush=True)
def one(u):
    f="html/"+u.split("/")[-1]+".html"
    if os.path.exists(f) and os.path.getsize(f)>20000: return 1
    t=get(u)
    if not t: return u
    open(f+".t","w").write(t); os.replace(f+".t",f); return 1
with ThreadPoolExecutor(6) as ex: r=list(ex.map(one,U))
print("готово",sum(x==1 for x in r),[x for x in r if x!=1],flush=True)
