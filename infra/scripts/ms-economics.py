#!/usr/bin/env python3
"""
Экономика продаж из МоегоСклада за последние 12 месяцев — только чтение, ничего не меняет.
Считает по месяцам: выручку, себестоимость, прибыль, наценку, число чеков и средний чек,
плюс разбивку по каналам продаж. Персональных данных не выводит.

Запуск на сервере из папки проекта:  python3 infra/scripts/ms-economics.py
Токен берётся из infra/.env.backend (MOYSKLAD_TOKEN) и никуда не печатается.
"""
import datetime as dt
import gzip
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.moysklad.ru/api/remap/1.2"


def token() -> str:
    path = os.path.join(os.getcwd(), "infra", ".env.backend")
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                k, _, v = line.strip().partition("=")
                if k == "MOYSKLAD_TOKEN":
                    return v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    sys.exit("Не нашёл MOYSKLAD_TOKEN в infra/.env.backend — запускайте из ~/lflame на сервере")


TOKEN = token()


def get(path: str, params: dict) -> dict:
    url = f"{API}/{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {TOKEN}", "Accept-Encoding": "gzip"})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                time.sleep(0.15)
                return json.loads(raw)
        except urllib.error.HTTPError as e:
            if (e.code == 429 or e.code >= 500) and attempt < 5:
                time.sleep(5 + attempt * 10)
                continue
            body = e.read()
            try:
                body = gzip.decompress(body)
            except OSError:
                pass
            sys.exit(f"МойСклад ответил {e.code} на {path}: {body[:300].decode('utf-8', 'replace')}")
        except (TimeoutError, ConnectionError, urllib.error.URLError, OSError):
            # МойСклад иногда долго считает отчёт — ждём и пробуем ещё раз
            if attempt < 5:
                time.sleep(5 + attempt * 5)
                continue
            raise
    sys.exit("МойСклад не отвечает")


def rows(path: str, params: dict):
    offset = 0
    while True:
        data = get(path, {**params, "limit": 500, "offset": offset})
        items = data.get("rows", [])
        yield from items
        if len(items) < 500:
            return
        offset += 500


def fmt(t: dt.date) -> str:
    return t.strftime("%Y-%m-%d 00:00:00")


def months(n=12):
    first = dt.date.today().replace(day=1)
    out = []
    for _ in range(n):
        prev = (first - dt.timedelta(days=1)).replace(day=1)
        out.append((prev, first))
        first = prev
    out = list(reversed(out))
    # Можно продолжить с нужного месяца: python3 - 2026-05
    if len(sys.argv) > 1:
        start = dt.date.fromisoformat(sys.argv[1] + "-01")
        out = [m for m in out if m[0] >= start] or out
    return out


rub = lambda kop: kop / 100
money = lambda v: f"{v:,.0f}".replace(",", " ")
pct = lambda a, b: f"{a / b * 100:.0f}%" if b else "—"

print("Считаю… это займёт 1–3 минуты\n")

hdr = f"{'Месяц':<8} {'Выручка':>12} {'Себест.':>12} {'Прибыль':>12} {'Доля приб.':>10} {'Возвр.':>10} {'Чеков':>6} {'Ср. чек':>9} {'Отгр.':>6} {'Ср. отгр.':>9}"
print(hdr)
print("-" * len(hdr))
tot = dict(sell=0, cost=0, ret=0, retcost=0, checks=0, checksum=0, dem=0, demsum=0)
for a, b in months():
    period = {"momentFrom": fmt(a), "momentTo": fmt(b)}
    sell = cost = ret = retcost = 0
    for r in rows("report/profit/byproduct", period):
        sell += r.get("sellSum", 0)
        cost += r.get("sellCostSum", 0)
        ret += r.get("returnSum", 0)
        retcost += r.get("returnCostSum", 0)
    flt = {"filter": f"moment>={fmt(a)};moment<{fmt(b)};applicable=true"}
    checks = [d.get("sum", 0) for d in rows("entity/retaildemand", flt)]
    dems = [d.get("sum", 0) for d in rows("entity/demand", flt)]
    revenue, profit = rub(sell - ret), rub((sell - ret) - (cost - retcost))
    print(f"{a.strftime('%m.%Y'):<8} {money(revenue):>12} {money(rub(cost - retcost)):>12} {money(profit):>12} "
          f"{pct(profit, revenue):>10} {money(rub(ret)):>10} {len(checks):>6} "
          f"{money(rub(sum(checks)) / len(checks)) if checks else '—':>9} {len(dems):>6} "
          f"{money(rub(sum(dems)) / len(dems)) if dems else '—':>9}")
    for k, v in dict(sell=sell, cost=cost, ret=ret, retcost=retcost, checks=len(checks), checksum=sum(checks), dem=len(dems), demsum=sum(dems)).items():
        tot[k] += v

revenue = rub(tot["sell"] - tot["ret"])
profit = revenue - rub(tot["cost"] - tot["retcost"])
print("-" * len(hdr))
print(f"\nЗа 12 месяцев: выручка {money(revenue)} ₽, прибыль до расходов {money(profit)} ₽ ({pct(profit, revenue)} от выручки)")
print(f"Возвраты: {money(rub(tot['ret']))} ₽ ({pct(rub(tot['ret']), rub(tot['sell']))} от продаж)")
if tot["checks"]:
    print(f"Розница (чеки): {tot['checks']} шт., средний чек {money(rub(tot['checksum']) / tot['checks'])} ₽")
if tot["dem"]:
    print(f"Отгрузки (сайт/опт): {tot['dem']} шт., средняя {money(rub(tot['demsum']) / tot['dem'])} ₽")

a, b = months()[0][0], months()[-1][1]
print("\nПо каналам продаж за 12 месяцев:")
try:
    ch = list(rows("report/profit/bysaleschannel", {"momentFrom": fmt(a), "momentTo": fmt(b)}))
except SystemExit as e:
    print(f"  не получилось: {e}")
    ch = []
for r in sorted(ch, key=lambda r: -r.get("sellSum", 0)):
    name = (r.get("salesChannel") or {}).get("name") or "без канала"
    s = rub(r.get("sellSum", 0) - r.get("returnSum", 0))
    p = s - rub(r.get("sellCostSum", 0) - r.get("returnCostSum", 0))
    print(f"  {name:<28} выручка {money(s):>12} ₽   прибыль {money(p):>12} ₽   доля прибыли {pct(p, s)}")
print("\nГотово. Скопируйте весь вывод в чат.")
