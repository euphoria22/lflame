#!/usr/bin/env python3
"""Проверка ответов сайта: редиректы по сырым заголовкам, пагинация, несуществующие адреса.

python3 check.py [адрес сайта]            — по умолчанию https://laflamme.ru
python3 check.py http://localhost:8000    — локальная сборка

Редиректы проверяются дважды подряд: первый запрос — страницы ещё нет в кэше (MISS), второй — из кэша (HIT).
Смотрим именно строки Location: их должно быть ровно одна. curl -L и %{redirect_url} берут первую строку
и скрывают ошибку, а браузеры и роботы склеивают две в «/a,/a» и попадают на 404.
Чтобы запрос был холодным и на живом сайте, адрес товара каждый раз новый; страницы цвета холодные только
один раз после выкладки — результат MISS/HIT печатается.
"""
import random, re, string, sys
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

from web import get, target

BASE = (sys.argv[1] if len(sys.argv) > 1 else "https://laflamme.ru").rstrip("/")
# Одна часть проверки: redirects, pages или www
ONLY = sys.argv[2] if len(sys.argv) > 2 else ""
GENDERS = ("men", "women")
COLORS = ("chernye", "belye", "serye", "sinie", "golubye", "zelenye", "haki", "bezhevye", "korichnevye",
          "krasnye", "bordovye", "rozovye", "oranzhevye", "zheltye", "fioletovye", "raznocvetnye")


def head(path, body=False):
    r = get(path if path.startswith("http") else BASE + path, body)
    return r["code"], r["loc"], r["cache"], r["body"].decode("utf8", "ignore")


def redirect(path):
    out = []
    for _ in range(2):
        code, loc, cache, _b = head(path)
        end = None
        if 300 <= code < 400:
            to = target(BASE + path, loc)
            parts = urlsplit(to)
            # Локальная сборка может отвечать публичным адресом — проверяем на том же стенде
            end = head(BASE + parts.path + (f"?{parts.query}" if parts.query else ""))[0]
        out.append((code, loc, cache, end))
    return path, out


def main():
    bad = []
    if not head("/men")[0]: sys.exit(f"{BASE} не отвечает — проверка не выполнена")
    if ONLY in ("", "redirects"): redirects(bad)
    if ONLY in ("", "pages"): pagination(bad)
    if ONLY in ("", "www"): www(bad)
    print(f"\nВсего ошибок: {len(bad)}")
    for b in bad[:60]: print(" -", b)
    if len(bad) > 60: print(f" … и ещё {len(bad) - 60}")
    return 1 if bad else 0


def redirects(bad):
    rnd = "".join(random.choices(string.ascii_lowercase, k=8))
    cats = sorted(set(re.findall(r'href="/men/([a-z-]+)"', head("/men", True)[3])) | {"obuv", "shorty", "bryuki", "dzhinsy", "kurtki"})
    paths = [f"/{g}/{c}/color/{col}" for g in GENDERS for c in cats for col in COLORS]
    paths += [f"/product/dzhinsy-diesel-{rnd}", f"/product/hudi-stone-island-{rnd}", f"/product/shapka-{rnd}", f"/product/{rnd}"]
    paths += ["/women/obuv/diesel", "/women/shorty/salomon", "/women/rubashki-i-polo/polo", f"/men/obuv/{rnd}", f"/men/{rnd}", f"/men/obuv/color/{rnd}"]
    with ThreadPoolExecutor(5) as ex:
        res = list(ex.map(redirect, paths))
    red = [(p, i, r) for p, two in res for i, r in enumerate(two) if 300 <= r[0] < 400]
    cold = [x for x in red if x[2][2] == "MISS" or x[1] == 0]
    for p, i, (code, loc, cache, end) in red:
        if len(loc) != 1 or end != 200:
            bad.append(f"редирект {p} (запрос {i + 1}, кэш {cache}): {code}, Location ×{len(loc)}: {','.join(loc)} → {end}")
    print(f"Редиректы: адресов {len(paths)}, с редиректом {len({p for p, _, _ in red})}, из них первым запросом MISS {sum(r[2] == 'MISS' for _, i, r in cold)}; ошибок {len(bad)}")
    print("  коды:", {c: sum(two[0][0] == c for _, two in res) for c in sorted({two[0][0] for _, two in res})})
    for p, two in res:
        if rnd in p and "/product/" not in p and two[0][0] != 404:
            bad.append(f"выдуманный адрес {p}: {two[0][0]}, нужен 404")


def pagination(bad):
    # Пагинация (ТЗ, п. 7.4): страницы до последней — 200 и canonical на себя; дальше — 404; ?page=1 — 301
    n0 = len(bad)
    lists = ["/men", "/women", "/new", "/outlet", "/men/futbolki-i-longslivy", "/men/kurtki", "/women/obuv", "/men/hudi-i-svitshoty/hudi",
             "/brands/calvin-klein", "/brands/calvin-klein/men", "/men/hudi-i-svitshoty/color/chernye", "/men/futbolki-i-longslivy/calvin-klein"]

    def pages(path):
        errs, code, _l, _c, b = [], *head(path, True)
        last = max([1] + [int(x) for x in re.findall(re.escape(path) + r'\?page=(\d+)"', b)])
        titles = set()
        for n in range(1, last + 1):
            u = path + (f"?page={n}" if n > 1 else "")
            c, _x, _y, b = head(u, True)
            canon = (re.search(r'<link rel="canonical" href="([^"]*)"', b) or [0, ""])[1]
            title = (re.search(r"<title>([^<]*)", b) or [0, ""])[1]
            if c != 200: errs.append(f"{u}: {c}, нужен 200")
            if not canon.endswith(u): errs.append(f"{u}: canonical {canon}")
            if "noindex" in (re.search(r'<meta name="robots" content="([^"]*)"', b) or [0, ""])[1]: errs.append(f"{u}: noindex")
            if "…" in title: errs.append(f"{u}: заголовок обрезан — {title}")
            if title in titles: errs.append(f"{u}: заголовок повторяется — {title}")
            titles.add(title)
        for x in (last + 1, 999, 0, -1, "abc", "1.5", "02"):
            c = head(f"{path}?page={x}")[0]
            if c != 404: errs.append(f"{path}?page={x}: {c}, нужен 404")
        c, loc, *_ = head(f"{path}?page=1")
        if c != 301 or len(loc) != 1 or not loc[0].endswith(path): errs.append(f"{path}?page=1: {c} {loc}, нужен 301")
        return path, last, errs
    with ThreadPoolExecutor(5) as ex:
        for path, last, errs in ex.map(pages, lists):
            print(f"  {path}: страниц {last}, ошибок {len(errs)}", flush=True)
            bad += errs
    print(f"Пагинация: ошибок {len(bad) - n0}")


def www(bad):
    if BASE.startswith("https://") and "localhost" not in BASE:
        host = BASE.split("//")[1]
        for u in (f"http://www.{host}/men/", f"https://www.{host}/men/", f"http://{host}/men"):
            hops, x = 0, u
            while hops < 6:
                c, loc, *_ = head(x)
                if not 300 <= c < 400: break
                x, hops = target(x, loc), hops + 1
            print(f"  {u}: переходов {hops} → {c}")
            if hops > 1 or c != 200: bad.append(f"{u}: переходов {hops}, код {c}")


if __name__ == "__main__":
    sys.exit(main())
