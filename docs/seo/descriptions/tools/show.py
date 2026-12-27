# python3 tools/show.py НОМЕР_ПАРТИИ  -> данные карточек и листы со всеми фото партии
import json,sys,os,hashlib
from PIL import Image,ImageOps,ImageDraw,ImageFont,ImageChops
from multiprocessing import Pool
H=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PH=os.environ.get("PHOTOS","/tmp/claude-0/s/742780471095/scratchpad/desc/ph"); SH=os.path.join(os.path.dirname(PH),"sh"); os.makedirs(SH,exist_ok=True)
R=json.load(open(H+"/registry.json")); b=int(sys.argv[1])
nm=lambda u:PH+"/"+hashlib.md5(u.encode()).hexdigest()[:16]+".jpg"
F=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",17)
CW,CH,N,RR=312,416,5,3
def trim(im):
    w,h=im.size; c=[im.getpixel(p) for p in((3,3),(w-4,3),(3,h-4),(w-4,h-4))]
    if max(max(abs(x-y) for x,y in zip(c[0],d)) for d in c)>14: return im
    bb=ImageChops.difference(im,Image.new("RGB",im.size,c[0])).convert("L").point(lambda v:255 if v>16 else 0).getbbox()
    if not bb: return im
    p=int(.03*w); return im.crop((max(0,bb[0]-p),max(0,bb[1]-p),min(w,bb[2]+p),min(h,bb[3]+p)))
def page(a):
    i,cells=a; r=(len(cells)+N-1)//N; W=Image.new("RGB",(CW*N,CH*r),"white"); D=ImageDraw.Draw(W)
    for t,(l,u) in enumerate(cells):
        x,y=(t%N)*CW,(t//N)*CH
        try: im=ImageOps.contain(trim(Image.open(nm(u)).convert("RGB")),(CW-4,CH-4),Image.LANCZOS); W.paste(im,(x+(CW-im.width)//2,y+(CH-im.height)//2))
        except Exception: D.text((x+9,y+60),"НЕТ ФАЙЛА ФОТО",font=F,fill="red")
        D.rectangle((x+2,y+2,x+10+D.textlength(l,font=F),y+24),fill="#ffe100"); D.text((x+6,y+3),l,font=F,fill="black"); D.rectangle((x,y,x+CW-1,y+CH-1),outline="#999")
    f=f"{SH}/b{b:02}-{i:02}.jpg"; W.save(f,quality=86); return f
if __name__=="__main__":
    cells=[]; last=None; ld=lx=None
    for o in R:
        if o["ctx"]!=b: continue
        n=o["id"].split(".")[0]
        if n!=last: print(f"\n== модель {n} | {o['brand']} | {o['category']}"); last=n; ld=lx=None
        if o["batch"] is None:
            print(f" {o['id']} {o['title']} — НЕ ОБРАБАТЫВАТЬ ({o['group']})"+(f". Согласованный текст: {o['approved']}" if o["approved"] else "")); continue
        print(f" {o['id']} {o['title']} | цвет: {o['color']} | {o['gender']} | {o['group']} | фото: {len(o['photos'])}\n    handle: {o['handle']}")
        d=o["description"].replace("\n"," / "); x=" ; ".join(f"{k}: {v}" for k,v in o["specs"])
        print("    ТЕКСТ:","(как выше)" if d==ld else d or "(нет)"); print("    ХАР-КИ:","(как выше)" if x==lx else x or "(нет)"); ld,lx=d,x
        cells+=[(f"{o['id']}.{j}",u) for j,u in enumerate(o["photos"],1)]
    P=[(i,cells[i*N*RR:(i+1)*N*RR]) for i in range((len(cells)+N*RR-1)//(N*RR))]
    with Pool(2) as p: print("\nЛИСТЫ (прочитать все):",*p.map(page,P),sep="\n"); print("всего фото",len(cells))
