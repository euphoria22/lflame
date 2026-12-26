#!/usr/bin/env bash
# Проверка перед выкладкой с миграциями (docs/deploy-history-2026-12.md). Сайт не останавливает, рабочие базы не меняет:
#   bash infra/scripts/release-check.sh product-text-history-2026-12
# Аргументы — разовые скрипты базы, которые должны выполниться. Любой другой — остановка.
# Бэкап → бэкап разворачивается в отдельную базу → на ней идут миграции новой версии → сверка → копия удаляется.
# Работающие версии сайта получают метку: по ней откатывает infra/scripts/rollback.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."
. infra/scripts/lib-env.sh; load_env infra/.env
C="docker compose -f infra/docker-compose.prod.yml --env-file infra/.env"
COPY=lflame_check; NET=lflame_check; LABEL="before-$(date +%Y%m%d-%H%M)"
TMP="$(mktemp -d)"; chmod 700 "$TMP"; PG=""
stop() { echo; echo "СТОП: $1"; echo "Сайт работает как раньше. Выкладку не запускайте."; exit 1; }
sql() { docker exec -i "$PG" psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1" -Atc "$2"; }
finish() {
  rm -rf "$TMP"
  [ -n "$PG" ] || return 0
  docker exec "$PG" dropdb -U "$POSTGRES_USER" --if-exists --force "$COPY" >/dev/null 2>&1 || echo "ВНИМАНИЕ: копия базы $COPY не удалена"
  docker network disconnect "$NET" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap finish EXIT
trap 'echo; echo "СТОП: проверка прервалась на строке $LINENO. Сайт работает как раньше. Выкладку не запускайте."' ERR

echo "== 1. Состояние сервера"
[ "$(git branch --show-current)" = main ] || stop "открыта не ветка main"
[ -z "$(git status --porcelain --untracked-files=no)" ] || stop "на сервере есть правки файлов мимо GitHub: git status"
FREE=$(df --output=avail -BG . | tail -1 | tr -dc 0-9)
[ "$FREE" -ge 12 ] || stop "свободно ${FREE} ГБ, нужно не меньше 12"
for s in postgres redis backend cms storefront; do [ -n "$($C ps "$s" --status running -q)" ] || stop "не работает $s"; done
PG="$($C ps -q postgres)"
[ -z "$(sql postgres "select 1 from pg_database where datname = '$COPY'")" ] || { P="$PG"; PG=""; stop "база $COPY уже есть: идёт другая проверка или осталась прошлая (контейнер ${P:0:12})"; }
echo "   код: $(git log -1 --format='%h %s'); свободно ${FREE} ГБ"

echo "== 2. Метка работающих версий: $LABEL"
for s in backend cms storefront; do docker tag "$(docker inspect -f '{{.Image}}' "$($C ps -q "$s")")" "lflame-$s:$LABEL"; done

echo "== 3. Бэкап"
bash infra/scripts/backup.sh "$LABEL" | tee "$TMP/backup.log"
FILE="$(sed -n 's/^Бэкап: \(.*\) (.*/\1/p' "$TMP/backup.log")"
[ -s "$FILE" ] || stop "файл бэкапа не найден"
grep -q '^Отправлен в' "$TMP/backup.log" || stop "бэкап остался только на этом сервере, в хранилище не ушёл"

echo "== 4. Бэкап открывается и разворачивается"
gpg --batch --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" -d "$FILE" 2>/dev/null | tar -C "$TMP" -xzf -
docker exec -i "$PG" pg_restore --list < "$TMP/payload.dump" | grep -q 'TABLE DATA' || stop "база CMS в бэкапе не читается"
tar -tf "$TMP/cms-media.tar" >/dev/null || stop "файлы CMS в бэкапе не читаются"
docker exec "$PG" createdb -U "$POSTGRES_USER" "$COPY"
docker exec -i "$PG" pg_restore -U "$POSTGRES_USER" --exit-on-error -d "$COPY" < "$TMP/medusa.dump"
for t in product customer '"order"' payment promotion; do
  live=$(sql lflame_medusa "select count(*) from $t"); copy=$(sql "$COPY" "select count(*) from $t")
  echo "   $t: на сайте $live, в бэкапе $copy"
  d=$((live - copy)); [ "${d#-}" -le 20 ] || stop "в бэкапе не те данные: $t"
done
[ "$(sql "$COPY" 'select count(*) from product')" -gt 0 ] || stop "в бэкапе нет товаров"

echo "== 5. Сборка новой версии (сайт работает на прежней)"
$C build backend

echo "== 6. Миграции новой версии на копии"
# Отдельная сеть без интернета и ни одного ключа сервисов: ни Redis, ни МойСклад, ни касса, ни почта недоступны
docker network create --internal "$NET" >/dev/null
docker network connect --alias check-db "$NET" "$PG"
export DATABASE_URL="postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@check-db:5432/$COPY"
migrate() { docker run --rm --network "$NET" -e DATABASE_URL -e JWT_SECRET=check -e COOKIE_SECRET=check "$1" /repo/node_modules/.bin/medusa db:migrate; }
sums() { for t in product product_variant price inventory_level '"order"' order_item payment customer promotion; do echo "$t $(sql "$COPY" "select count(*), md5(coalesce(string_agg(md5(x::text), '' order by id), '')) from $t x")"; done; }
sums > "$TMP/before"
migrate lflame-backend:latest > "$TMP/migrate.log" 2>&1 || { tail -30 "$TMP/migrate.log"; stop "миграции не прошли"; }
sums > "$TMP/after"
diff "$TMP/before" "$TMP/after" >/dev/null || { diff "$TMP/before" "$TMP/after" || true; stop "миграции изменили существующие данные"; }
echo "   товары, цены, остатки, заказы, оплаты, клиенты: без изменений"
grep -oE 'Running migration script [^" ]+' "$TMP/migrate.log" | sed 's#.*/##; s#\.[jt]s$##' | sort > "$TMP/ran" || true
printf '%s\n' "$@" | sed '/^$/d' | sort > "$TMP/expected"
echo "   разовые скрипты: $(paste -sd' ' "$TMP/ran")"
diff "$TMP/expected" "$TMP/ran" >/dev/null || stop "выполнились не те скрипты. Ожидались: $(paste -sd' ' "$TMP/expected")"
if grep -q product-text-history "$TMP/ran"; then
  [ "$(sql "$COPY" "select count(*) from pg_trigger where tgname = 'lf_product_text_history' and tgenabled = 'O'")" = 1 ] || stop "запись истории не включилась"
  [ "$(sql "$COPY" "select count(*) from product p where deleted_at is null and not exists (select 1 from product_text_version v where v.product_id = p.id)")" = 0 ] || stop "снимок сделан не для всех товаров"
  echo "   история: включена, исходный снимок — $(sql "$COPY" "select count(*) from product_text_version") товаров"
fi

echo "== 7. Прежняя версия работает с обновлённой базой (нужно для отката)"
migrate "lflame-backend:$LABEL" > "$TMP/old.log" 2>&1 || { tail -30 "$TMP/old.log"; stop "прежняя версия не запускается на обновлённой базе"; }
sums | diff "$TMP/before" - >/dev/null || stop "прежняя версия изменила данные"
echo "   да"

echo
echo "ГОТОВО: можно выкладывать. Запишите:"
echo "   метка для отката: $LABEL"
echo "   бэкап: $FILE"
