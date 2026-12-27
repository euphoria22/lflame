# python3 tools/view.py results|verified NN -> тексты партии для чтения
import json,sys,os
H=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); R={o["handle"]:o for o in json.load(open(H+"/registry.json"))}
for x in json.load(open(f"{H}/{sys.argv[1]}/{int(sys.argv[2]):02}.json")):
    o=R[x["handle"]]; print(f"{o['id']} {o['title']} [{x['status']}] {x.get('text') or ''}"); print("   <",x["facts"][:260])
    for c in x.get("card") or []: print("   CARD",c["key"],"|",c["issue"],"|",c["proposal"])
    if x.get("question"): print("   Q",x["question"])
    if x.get("fix"): print("   FIX",x["fix"])
