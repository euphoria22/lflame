"""Обход сайта как поисковик: карта сайта + все внутренние ссылки, включая страницы списков ?page=N.
python3 crawl.py [сколько адресов]. SITE и FETCH — см. web.py. Пишет crawl.json, params.json, probes.json, html/, *.xml"""
import re, sys, hashlib, gzip, json, os, collections as C, urllib.parse as U
from concurrent.futures import ThreadPoolExecutor
from web import SITE as B, get, target

D = "html"; os.makedirs(D, exist_ok=True)
MAX = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
THREADS = int(os.environ.get("THREADS", 5))
SKIP = ("/cart", "/checkout", "/account", "/search", "/favorites", "/order/", "/unsubscribe", "/api/")
PAGE = re.compile(r"^[^?]+\?page=\d+$")


def norm(h, base):
    u = U.urljoin(base, h).split("#")[0]
    return u if u == B or u.startswith(B + "/") else None


def sitemaps():
    idx = get(B + "/sitemap.xml")["body"].decode("utf8", "ignore")
    out = []
    for f in re.findall(r"<loc>([^<]+)", idx):
        x = get(f)["body"].decode("utf8", "ignore")
        open(f.rsplit("/", 1)[-1], "w").write(x)
        out += [l.replace("&amp;", "&") for l in re.findall(r"<loc>([^<]+)", x)]
    return list(dict.fromkeys(out))


def work(u):
    r = get(u)
    return u, r if r["code"] else get(u)


q = sitemaps(); assert q, "карта сайта не прочитана"
src = {u: "sitemap" for u in q}; known = set(q); seen = {}; n = 0
with ThreadPoolExecutor(THREADS) as ex:
    while q and n < MAX:
        batch, q = q[:200], q[200:]
        for u, r in ex.map(work, batch):
            n += 1; b = r["body"]; h = hashlib.md5(u.encode()).hexdigest(); links = []
            if r["code"] == 200:
                gzip.open(f"{D}/{h}.gz", "wb", 3).write(b)
                s = re.sub(r"<script.*?</script>", "", b.decode("utf8", "ignore"), flags=re.S)
                links = [a for a in (norm(a.replace("&amp;", "&"), u) for a in re.findall(r"<a\b[^>]*?\bhref=\"([^\"]*)\"", s)) if a]
            seen[u] = {"c": r["code"], "t": r["t"], "rd": target(u, r["loc"]), "nloc": len(r["loc"]), "len": len(b), "h": h, "links": links, "src": src.get(u, "link")}
            for a in set(links):
                p = a[len(B):]
                if a in known or p.startswith(SKIP) or re.search(r"\.(png|jpg|svg|pdf|xml|webp)$", p): continue
                known.add(a)
                if "?" not in a: q.append(a)
                elif PAGE.match(a): q.append(a); src[a] = "page"
        json.dump(seen, open("crawl.json", "w")); print(n, len(q), flush=True)
    # Страница сразу после последней: у каждого списка из нескольких страниц и у 60 одностраничных — должен быть 404
    last = C.defaultdict(lambda: 1)
    for u in seen:
        if PAGE.match(u): a, p = u.split("?page="); last[a] = max(last[a], int(p))
    single = [u for u in seen if re.match(re.escape(B) + r"/(men|women|brands)/", u) and "?" not in u and u not in last and seen[u]["c"] == 200][:60]
    probe = [f"{a}?page={p + 1}" for a, p in last.items()] + [f"{a}?page=2" for a in single]
    json.dump({u: r["code"] for u, r in ex.map(work, probe)}, open("probes.json", "w"))
json.dump(sorted(k for k in known if "?" in k and not PAGE.match(k)), open("params.json", "w"))
print("Готово: адресов", n, "проб пагинации", len(probe))
