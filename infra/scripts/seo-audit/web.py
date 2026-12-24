"""Запрос к сайту с заголовками «как пришли»: повторённый Location виден, а не спрятан."""
import os, re, subprocess
from urllib.parse import urljoin

# SITE — адреса сайта, как их видят поисковики; FETCH — откуда на самом деле брать страницы (локальная сборка)
SITE = os.environ.get("SITE", "https://laflamme.ru").rstrip("/")
FETCH = os.environ.get("FETCH", SITE).rstrip("/")
UA = "Mozilla/5.0 (compatible; SeoAuditBot/1.0)"


def get(url, body=True):
    """dict: code, loc (все строки Location), cache, t (до первого байта), body (bytes). Код 0 — сайт не ответил"""
    url = FETCH + url[len(SITE):] if url.startswith(SITE) else url
    p = subprocess.run(["curl", "-s", "--max-time", "40", "-A", UA, "-D", "/dev/stderr", "-w", "\n@@%{time_starttransfer}",
                        *([] if body else ["-o", "/dev/null"]), url], capture_output=True)
    h = p.stderr.decode("utf8", "ignore").replace("\r\n", "\n")
    # Прокси перед ответом сайта печатает свой «200 Connection established»
    blocks = [b for b in h.split("\n\n") if b.startswith("HTTP/") and "connection established" not in b.split("\n")[0].lower()]
    h = blocks[-1] if blocks else ""
    b, _, t = p.stdout.rpartition(b"\n@@")
    m = re.match(r"HTTP/\S+ (\d+)", h)
    c = re.search(r"^x-nextjs-cache: *(\S+)", h, re.I | re.M)
    return {"code": int(m[1]) if m else 0, "loc": re.findall(r"^location: *(.*)$", h, re.I | re.M), "cache": c[1] if c else "-", "t": float(t or 0), "body": b}


def target(url, loc):
    """Куда пойдёт браузер или робот: несколько строк Location склеиваются через запятую (RFC 9110, 5.3)"""
    return urljoin(url, ",".join(loc)) if loc else ""
