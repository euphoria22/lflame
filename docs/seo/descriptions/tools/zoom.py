# python3 tools/zoom.py ИМЯ 12.1.3 12.2.4@.2,.0,.8,.4  -> крупный план (id.номер_фото, после @ — рамка x0,y0,x1,y1 в долях)
import sys,json,hashlib,os
from PIL import Image,ImageOps,ImageDraw,ImageFont
H=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PH=os.environ.get("PHOTOS","/tmp/claude-0/s/742780471095/scratchpad/desc/ph")
R={o["id"]:o for o in json.load(open(H+"/registry.json"))}; F=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",20)
A=sys.argv[2:]; n=len(A); C=1 if n==1 else 2 if n<=4 else 3; w=1560//C; h=w; W=Image.new("RGB",(1560,h*((n+C-1)//C)),"white"); D=ImageDraw.Draw(W)
for t,s in enumerate(A):
    p,_,c=s.partition("@"); i,j=p.rsplit(".",1); im=Image.open(PH+"/"+hashlib.md5(R[i]["photos"][int(j)-1].encode()).hexdigest()[:16]+".jpg").convert("RGB")
    if c: x0,y0,x1,y1=map(float,c.split(",")); a,b=im.size; im=im.crop((int(x0*a),int(y0*b),int(x1*a),int(y1*b)))
    im=ImageOps.contain(im,(w-4,h-4),Image.LANCZOS); x,y=(t%C)*w,(t//C)*h; W.paste(im,(x+(w-im.width)//2,y+(h-im.height)//2)); D.rectangle((x,y,x+100,y+24),fill="#ffe100"); D.text((x+4,y+1),p,font=F,fill="black")
f=os.path.join(os.path.dirname(PH),"sh",f"z-{sys.argv[1]}.jpg"); W.save(f,quality=88); print(f)
