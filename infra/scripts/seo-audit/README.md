# SEO-аудит снаружи

Обходит живой сайт как поисковик (5 запросов одновременно, ~10 минут). Запускать в отдельной пустой папке, результаты не коммитить.

1. Скачать `pages.xml`, `landings.xml`, `blog.xml`, `products-1.xml` из `https://laflamme.ru/sitemaps/`; для `duplicates.py` ещё `/feed/google.xml` как `feed-google.xml`.
2. `python3 crawl.py 6000` → `python3 analyze.py` → `python3 report.py`; затем `products.py` и `duplicates.py`.
3. Скорость на телефоне: `node perf.js <адрес> …`

Показатели «до» — `docs/seo-plan.md`.
