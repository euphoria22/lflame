import json,os,io,urllib.request,hashlib,time
from urllib.parse import quote
from concurrent.futures import ProcessPoolExecutor
from PIL import Image,ImageOps
PH=os.environ.get("PHOTOS","/tmp/claude-0/s/742780471095/scratchpad/desc/ph"); os.makedirs(PH,exist_ok=True)
def nm(u): return PH+"/"+hashlib.md5(u.encode()).hexdigest()[:16]+".jpg"
def g(u):
    f=nm(u)
    if os.path.exists(f): return 1
    for k in range(3):
        try:
            b=urllib.request.urlopen(urllib.request.Request(quote(u,safe=":/%"),headers={"User-Agent":"check"}),timeout=60).read()
            im=ImageOps.exif_transpose(Image.open(io.BytesIO(b)))
            if im.mode in("RGBA","LA","P"): im=im.convert("RGBA"); bg=Image.new("RGB",im.size,"white"); bg.paste(im,mask=im.split()[-1]); im=bg
            im=im.convert("RGB"); im.thumbnail((1500,1500)); im.save(f+".t","JPEG",quality=82); os.replace(f+".t",f); return 1
        except Exception as e: err=str(e); time.sleep(1+k)
    return (u,err)
if __name__=="__main__":
    O=json.load(open(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))+"/registry.json")); U=list(dict.fromkeys(u for o in O if o["batch"] for u in o["photos"]))
    with ProcessPoolExecutor(20) as ex:
        bad=[]
        for i,r in enumerate(ex.map(g,U,chunksize=2)):
            if r!=1: bad.append(r)
            if i%300==0: print(i,len(bad),flush=True)
    print("готово",len(U),"ошибок",len(bad),bad[:5],flush=True)
