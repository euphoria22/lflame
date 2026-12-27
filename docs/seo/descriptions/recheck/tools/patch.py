import json,glob,sys
D='/tmp/claude-0/s/742780471095/scratchpad/wt/docs/seo/descriptions/'
def apply(P,tag):
    T={o['id']:o['handle'] for o in json.load(open(D+'registry.json'))}; by={}
    for i,a,b,why in P: by.setdefault(T[i],[]).append((i,a,b,why))
    n=0;err=[]
    for f in sorted(glob.glob(D+'verified/*.json')):
        L=json.load(open(f));ch=False
        for x in L:
            for i,a,b,why in by.get(x['handle'],[]):
                if x['status']!='ready': err.append((i,'статус '+x['status'])); continue
                if x['text'].count(a)!=1: err.append((i,'не найдено: '+a[:60])); continue
                x.setdefault('before_recheck',x['text']); x['text']=' '.join(x['text'].replace(a,b).split()); x.setdefault('recheck',[]).append(why); n+=1; ch=True
        if ch: json.dump(L,open(f,'w'),ensure_ascii=False,indent=1)
    print(tag,'применено',n,'ошибок',err)
if __name__=='__main__': apply(json.load(open(sys.argv[1])),sys.argv[1])
