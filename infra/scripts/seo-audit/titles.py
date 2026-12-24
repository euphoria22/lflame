#!/usr/bin/env python3
"""Метатеги товаров после обхода (ТЗ, п. 7.5): читает prod.json от products.py. Код 1 — есть ошибки."""
import collections, json, re, sys

P = json.load(open("prod.json"))
bad = collections.defaultdict(list)
titles, metas = collections.defaultdict(list), collections.defaultdict(list)
for url, p in P.items():
    h, t, d = url.split("/")[-1], p["title"], p["meta"]
    titles[t].append(h); metas[d].append(h)
    if p["name"] not in t: bad["название модели не целиком (или заголовок задан вручную)"].append(h)
    if re.search("нет в наличии", d, re.I) and re.search("купить|предзаказ", t, re.I): bad["распродан, но в title «купить»"].append(h)
    if "…" in t or "..." in t: bad["многоточие в title"].append(h)
    if "…" in d: bad["description обрезан"].append(h)
    if len(d) > 160: bad["description длиннее 160"].append(h)
    if not d or re.search(r"undefined|null|NaN|,,|\s,|:\s*\.|\.\.", d + t): bad["сбой в тексте"].append(h)
for hs in titles.values():
    if len(hs) > 1: bad["повтор title"].append(" = ".join(hs))
n = lambda f: sum(1 for p in P.values() if f(len(p["title"])))
print(f"Товаров {len(P)}; title до 70: {n(lambda x: x <= 70)}, 71–90: {n(lambda x: 70 < x <= 90)}, длиннее 90: {n(lambda x: x > 90)}")
rep = [hs for hs in metas.values() if len(hs) > 1]
print(f"Повторы description (для сведения): групп {len(rep)}, товаров {sum(map(len, rep))}")
for k, v in bad.items(): print(f"ОШИБКА {k}: {len(v)}", v[:5])
print("Ошибок:", sum(map(len, bad.values())))
sys.exit(1 if bad else 0)
