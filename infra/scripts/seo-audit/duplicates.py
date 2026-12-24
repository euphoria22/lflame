"""Страницы с одинаковым набором товаров и страницы с 1–2 товарами. Ничего не решает: canonical и индексация — по данным Вебмастера и GSC.

В каждой группе ровно одна основная страница — самая общая по области (KINDS), при равенстве мужская, затем короче адрес.
Набор берётся из ItemList всех страниц списка (?page=N), а не только первых 80 товаров."""
import json, collections as C
from web import SITE as B

R = json.load(open("an.json"))
KINDS = ["gender", "brand", "category", "brandGender", "subtype", "categoryBrand", "color", "new", "outlet"]
NAMES = dict(zip(KINDS, ["раздел", "бренд", "категория", "бренд + пол", "подраздел", "категория + бренд", "цвет", "новинки", "outlet"]))
brands = {u[len(B):].split("/")[2] for u in R if u.startswith(B + "/brands/")}


def kind(p):
    s = p.strip("/").split("/")
    if s[0] in ("new", "outlet"): return s[0]
    if s[0] == "brands": return "brand" if len(s) == 2 else "brandGender"
    if "color" in s: return "color"
    if len(s) == 3: return "categoryBrand" if s[2] in brands else "subtype"
    return "gender" if len(s) == 1 else "category"


def main_of(paths):
    return min(paths, key=lambda p: (KINDS.index(kind(p)), p.startswith("/women") or p.endswith("/women"), len(p), p))


def why(p, main, group):
    k = kind(p)
    if p.startswith("/women") and p.replace("/women", "/men", 1) in group: return "женская = мужская (унисекс)"
    if k == "brandGender" and p.rsplit("/", 1)[0] in group: return "бренд + пол = бренд"
    if k == "color": return "цвет = другая страница"
    if k == "categoryBrand" and kind(main) in ("brand", "brandGender"): return "категория + бренд = весь бренд"
    return f"{NAMES[k]} = {NAMES[kind(main)]}"


def groups(R):
    sets = C.defaultdict(set)
    for r in R.values():
        if r["c"] == 200 and r.get("n_items"): sets[r["u"].split("?")[0]] |= set(r["items"])
    pages = [r for r in R.values() if r["c"] == 200 and r.get("page", 1) == 1 and r.get("n_items") and "noindex" not in r["robots"]]
    short = [r["u"] for r in pages if len(sets[r["u"]]) != r["n_items"]]
    g = C.defaultdict(list)
    for r in pages: g[frozenset(sets[r["u"]])].append(r["u"][len(B):])
    return pages, short, [sorted(x) for x in g.values() if len(x) > 1]


if __name__ == "__main__":
    pages, short, G = groups(R)
    if short: print("ВНИМАНИЕ: собраны не все товары (нет обхода ?page=N?), наборы неточные:", len(short), short[:5])
    out, cl, mains = [], C.Counter(), C.Counter()
    for g in sorted(G, key=len, reverse=True):
        m = main_of(g); mains[NAMES[kind(m)]] += 1
        rep = {p: why(p, m, g) for p in g if p != m}; cl.update(rep.values())
        out.append({"main": m, "repeats": rep})
    total = sum(map(len, G))
    assert len(out) + sum(cl.values()) == total and all(x["main"] not in x["repeats"] for x in out)
    print(f"Страниц списков {len(pages)}; с одинаковым набором {total} в {len(G)} группах: основных {len(out)}, повторов {sum(cl.values())}")
    print("  основные:", dict(mains.most_common())); print("  повторы:", dict(cl.most_common()))
    thin = [r for r in pages if r["n_items"] < 3]
    print("с 1–2 товарами", len(thin), dict(C.Counter(NAMES[kind(r["u"][len(B):])] for r in thin).most_common()))
    json.dump(out, open("duplicates.json", "w"), ensure_ascii=False, indent=1)
    for x in out[:3]: print(" ", x["main"], "←", x["repeats"])
