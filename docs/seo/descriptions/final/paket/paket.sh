#!/usr/bin/env bash
# Пакет правок характеристик, этап 4 SEO. Сайт не останавливается, код и образы не меняются.
#   vnesti   — проверка, полный бэкап, копия карточек, запись, сверка истории
#   itog     — сверка всех 1003 описаний и истории, ничего не меняет
#   proverka — только посмотреть, что будет внесено, ничего не меняет
#   vernut   — вернуть прежние характеристики из истории
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"; cd "$D/../../.."
[ -f infra/docker-compose.prod.yml ] && [ -f infra/.env ] || { echo "СТОП: запустите из папки сайта на сервере"; exit 1; }
MODE="${1:-}"; case "$MODE" in vnesti|itog|proverka|vernut) ;; *) echo "Команды: vnesti, itog, proverka, vernut"; exit 1 ;; esac
C=(docker compose -f infra/docker-compose.prod.yml --env-file infra/.env)
T=/tmp/seo-paket
put() { "${C[@]}" exec -T backend sh -c "mkdir -p $T && cat > $T/$1" < "$D/$1"; }
get() { "${C[@]}" exec -T backend cat "$T/$1" < /dev/null; }
run() {
  "${C[@]}" exec -T backend rm -f "$T/otchet.txt" < /dev/null
  if "${C[@]}" exec -T backend /repo/node_modules/.bin/medusa exec "$T/paket.js" "$1" < /dev/null > "$D/log-$1.txt" 2>&1; then get otchet.txt | tee "$D/otchet-$1.txt"
  else get otchet.txt 2>/dev/null || tail -n 20 "$D/log-$1.txt"; echo "СТОП: пришлите этот текст"; exit 1; fi
}
put pravki.json; put paket.js
if [ "$MODE" != vnesti ]; then run "$MODE"; exit 0; fi

echo "1. Проверка"; run proverka
echo "2. Полный бэкап базы"
bash infra/scripts/backup.sh pravki-seo < /dev/null
echo "3. Копия карточек до правок"
K="$D/do-pravok-$(date +%Y%m%d-%H%M%S).json"; get do-pravok.json > "$K"
[ -s "$K" ] && tail -c 2 "$K" | grep -q ']}' || { echo "СТОП: копия не сохранилась, ничего не изменено"; exit 1; }
echo "$K"
echo "4. Запись и сверка"; run vnesti
echo "Готово. Теперь загрузите в админке партию Laflamme-C-150.json"
