#!/usr/bin/env bash
# Проверка перед выкладкой с миграциями (docs/deploy-history-2026-12.md). Сайт не останавливает, рабочие базы не меняет:
#   bash infra/scripts/release-check.sh product-text-history-2026-12
# Аргументы — разовые скрипты базы, которые должны выполниться. Любой другой — остановка.
# Бэкап → бэкап разворачивается в отдельную базу → на ней идут миграции новой версии → сверка → копия удаляется.
# Работающие версии сайта получают метку: по ней откатывает infra/scripts/rollback.sh.
# Итог — в infra/.deploy-state/checked: deploy.sh выложит только этот коммит и этот образ Medusa, без git pull и без пересборки.
set -euo pipefail
cd "$(dirname "$0")/../.."
. infra/scripts/lib-env.sh; load_env infra/.env
C=(docker compose -f infra/docker-compose.prod.yml --env-file infra/.env)
mkdir -p infra/.deploy-state
exec 9>>infra/.deploy-state/release.lock
flock -n 9 || { echo "СТОП. Уже идёт проверка, выкладка или откат" >&2; exit 1; }
TMP=$(mktemp -d --tmpdir 'lflame-check.XXXXXXXXXXXX')
RUN=${TMP##*.}; RUN=${RUN,,}
COPY="lflame_check_$RUN"; NET="$COPY"; LABEL="before-$(date +%Y%m%d-%H%M%S)-$RUN"
CANDIDATE="lflame-backend:check-$RUN"
PG=""; own_db=0; own_net=0; connected=0; built=0; passed=0
CHECKED=infra/.deploy-state/checked
OLD=$(sed -n 's/^CANDIDATE=//p' "$CHECKED" 2>/dev/null || true)
# До успешного конца проверки выкладка закрыта; образ прошлой проверки больше не нужен
echo "RESULT=failed" > "$CHECKED"
if [ -n "$OLD" ]; then docker image rm --no-prune "$OLD" >/dev/null 2>&1 || true; fi
stop() { echo "СТОП. $1. Выкладку не запускайте" >&2; exit 1; }
sql() { docker exec -i "$PG" psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1" -Atc "$2"; }
count_rows() {
  local n
  n=$(sql "$1" "select count(*) from $2") || return 1
  [[ $n =~ ^(0|[1-9][0-9]*)$ ]] || return 1
  printf '%s\n' "$n"
}
finish() {
  if (( own_db )); then
    docker exec "$PG" dropdb -U "$POSTGRES_USER" --if-exists --force "$COPY" >/dev/null 2>&1 || echo "ВНИМАНИЕ. Не удалена копия $COPY" >&2
  fi
  if (( connected )); then docker network disconnect "$NET" "$PG" || echo "ВНИМАНИЕ. Не отключена сеть $NET" >&2; fi
  if (( own_net )); then docker network rm "$NET" >/dev/null || echo "ВНИМАНИЕ. Не удалена сеть $NET" >&2; fi
  if (( built && ! passed )); then docker image rm --no-prune "$CANDIDATE" >/dev/null || echo "ВНИМАНИЕ. Остался образ $CANDIDATE" >&2; fi
  rm -rf -- "$TMP"
}
trap finish EXIT
trap 'echo "СТОП. Проверка прервалась на строке $LINENO. Выкладку не запускайте" >&2' ERR

echo "== 1. Состояние сервера"
BRANCH=$(git branch --show-current) || stop "не удалось прочитать ветку"
[ "$BRANCH" = main ] || stop "открыта не ветка main"
REV=$(git rev-parse --verify HEAD) || stop "не удалось прочитать коммит"
[[ $REV =~ ^[a-f0-9]{40,64}$ ]] || stop "неверный идентификатор коммита"
CHANGES=$(git status --porcelain --untracked-files=no) || stop "не удалось проверить состояние Git"
[ -z "$CHANGES" ] || stop "на сервере есть правки файлов мимо GitHub: git status"
FREE=$(df --output=avail -BG . | tail -1 | tr -dc 0-9)
# Проверка и выкладка вместе заняли на стенде около 11 ГБ
[ "$FREE" -ge 15 ] || stop "свободно ${FREE} ГБ, нужно не меньше 15"
for s in postgres redis backend cms storefront; do [ -n "$("${C[@]}" ps "$s" --status running -q)" ] || stop "не работает $s"; done
PG="$("${C[@]}" ps -q postgres)"
[ -n "$PG" ] || stop "не найден контейнер PostgreSQL"
existing=$(sql postgres "select 1 from pg_database where datname = '$COPY'") || stop "не удалось проверить имя базы"
[ -z "$existing" ] || stop "база $COPY уже существует"
echo "   коммит $REV, свободно ${FREE} ГБ"

echo "== 2. Метка работающих версий: $LABEL"
declare -A previous
for s in backend cms storefront; do
  cid=$("${C[@]}" ps -q "$s") || stop "не найден контейнер $s"
  previous[$s]=$(docker inspect -f '{{.Image}}' "$cid") || stop "неизвестен образ $s"
  [[ ${previous[$s]} =~ ^sha256:[0-9a-f]{64}$ ]] || stop "неверный идентификатор образа $s"
  docker tag "${previous[$s]}" "lflame-$s:$LABEL"
done

echo "== 3. Бэкап"
# До выгрузки и после восстановления. Новые строки при работающем сайте допустимы.
tables=(product customer '"order"' payment promotion)
for t in "${tables[@]}"; do
  count_rows lflame_medusa "$t" > "$TMP/start-$t" || stop "не удалось прочитать $t до бэкапа"
done
bash infra/scripts/backup.sh "$LABEL" | tee "$TMP/backup.log"
FILE="$(sed -n 's/^Бэкап: \(.*\) (.*/\1/p' "$TMP/backup.log")"
[ -s "$FILE" ] || stop "файл бэкапа не найден"
grep -q '^Отправлен в' "$TMP/backup.log" || stop "бэкап остался только на этом сервере, в хранилище не ушёл"

echo "== 4. Бэкап открывается и разворачивается"
gpg --batch --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" -d "$FILE" 2>/dev/null | tar -C "$TMP" -xzf -
docker exec -i "$PG" pg_restore --list < "$TMP/payload.dump" > "$TMP/payload.list" || stop "не удалось прочитать список объектов CMS"
grep -q 'TABLE DATA' "$TMP/payload.list" || stop "база CMS в бэкапе не читается"
tar -tf "$TMP/cms-media.tar" >/dev/null || stop "файлы CMS в бэкапе не читаются"
docker exec "$PG" createdb -U "$POSTGRES_USER" "$COPY" || stop "не удалось создать копию $COPY"
own_db=1
docker exec -i "$PG" pg_restore -U "$POSTGRES_USER" --exit-on-error -d "$COPY" < "$TMP/medusa.dump"
for t in "${tables[@]}"; do
  start=$(<"$TMP/start-$t")
  copy=$(count_rows "$COPY" "$t") || stop "не удалось прочитать $t в копии"
  live=$(count_rows lflame_medusa "$t") || stop "не удалось повторно прочитать $t на сайте"
  echo "   $t — до бэкапа $start, в бэкапе $copy, сейчас $live"
  if (( start > copy || copy > live )); then stop "перепроверьте число строк $t"; fi
  if [[ $t == product && $copy == 0 ]]; then stop "в бэкапе нет товаров"; fi
done

echo "== 5. Сборка новой версии (сайт работает на прежней)"
# Пробная сборка не должна менять тег latest, даже если миграции не пройдут.
printf 'services:\n  backend:\n    image: "%s"\n' "$CANDIDATE" > "$TMP/candidate.yml"
"${C[@]}" -f "$TMP/candidate.yml" build backend
built=1
IMAGE=$(docker image inspect -f '{{.Id}}' "$CANDIDATE") || stop "нет проверяемого образа"
[[ $IMAGE =~ ^sha256:[0-9a-f]{64}$ ]] || stop "не удалось определить образ"

echo "== 6. Миграции новой версии на копии"
# Внутренняя сеть. Копия находится в том же PostgreSQL, что и рабочая база.
docker network create --internal "$NET" >/dev/null
own_net=1
docker network connect --alias check-db "$NET" "$PG"
connected=1
export DATABASE_URL="postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@check-db:5432/$COPY"
migrate() { docker run --rm --network "$NET" -e DATABASE_URL -e JWT_SECRET=check -e COOKIE_SECRET=check "$1" /repo/node_modules/.bin/medusa db:migrate; }
sums() {
  local t row
  for t in product product_variant price inventory_level '"order"' order_item payment customer promotion; do
    row=$(sql "$COPY" "select count(*), md5(coalesce(string_agg(md5(x::text), '' order by id), '')) from $t x") || stop "ошибка чтения $t"
    [[ $row =~ ^[0-9]+[|][0-9a-f]{32}$ ]] || stop "неполный результат сверки $t"
    printf '%s %s\n' "$t" "$row"
  done
}
sums > "$TMP/before"
migrate "$IMAGE" > "$TMP/migrate.log" 2>&1 || { tail -30 "$TMP/migrate.log"; stop "миграции не прошли"; }
sums > "$TMP/after"
diff "$TMP/before" "$TMP/after" >/dev/null || { diff "$TMP/before" "$TMP/after" || true; stop "миграции изменили существующие данные"; }
echo "   товары, цены, остатки, заказы, оплаты, клиенты: без изменений"
awk '{
  while (match($0, /Running migration script [^" ]+/)) {
    print substr($0, RSTART, RLENGTH)
    $0=substr($0, RSTART+RLENGTH)
  }
}' "$TMP/migrate.log" | sed 's#.*/##; s#\.[jt]s$##' | sort > "$TMP/ran"
printf '%s\n' "$@" | sed '/^$/d' | sort > "$TMP/expected"
echo "   разовые скрипты: $(paste -sd' ' "$TMP/ran")"
diff "$TMP/expected" "$TMP/ran" >/dev/null || stop "выполнились не те скрипты. Ожидались: $(paste -sd' ' "$TMP/expected")"
if grep -q product-text-history "$TMP/ran"; then
  triggers=$(count_rows "$COPY" "pg_trigger where tgname = 'lf_product_text_history' and tgrelid = 'product'::regclass and tgenabled in ('O', 'A')") || stop "не удалось проверить триггер"
  [ "$triggers" = 1 ] || stop "запись истории не включилась"
  missing=$(count_rows "$COPY" "product p where deleted_at is null and not exists (select 1 from product_text_version v where v.product_id = p.id)") || stop "не удалось проверить снимок"
  [ "$missing" = 0 ] || stop "снимок сделан не для всех товаров"
  versions=$(count_rows "$COPY" product_text_version) || stop "не удалось прочитать историю"
  echo "   история включена, записей $versions"
fi

echo "== 7. Миграции прежнего образа на обновлённой копии"
migrate "lflame-backend:$LABEL" > "$TMP/old.log" 2>&1 || { tail -30 "$TMP/old.log"; stop "не прошли миграции прежней версии"; }
sums > "$TMP/old"
diff "$TMP/before" "$TMP/old" >/dev/null || stop "миграции прежней версии изменили данные"
HEAD_NOW=$(git rev-parse --verify HEAD) || stop "не удалось проверить коммит"
CHANGES=$(git status --porcelain --untracked-files=no) || stop "не удалось проверить состояние Git"
[[ $HEAD_NOW == "$REV" && -z $CHANGES ]] || stop "код изменился во время проверки"

[ "$(docker image inspect -f '{{.Id}}' "$CANDIDATE")" = "$IMAGE" ] || stop "проверенный образ подменили"
printf '%s\n' "RESULT=ok" "REV=$REV" "IMAGE=$IMAGE" "CANDIDATE=$CANDIDATE" "LABEL=$LABEL" "TIME=$(date +%s)" \
  "PREV_BACKEND=${previous[backend]}" "PREV_CMS=${previous[cms]}" "PREV_STOREFRONT=${previous[storefront]}" > "$TMP/checked"
cp "$TMP/checked" "$CHECKED.new"; mv -f "$CHECKED.new" "$CHECKED"
passed=1

echo
echo "ГОТОВО. Проверены только миграции и данные на копии. Запуск приложения не проверен"
echo "   проверенный коммит $REV"
echo "   проверенный образ $IMAGE"
echo "   метка для отката: $LABEL"
echo "   бэкап: $FILE"
echo "deploy.sh в течение суток выложит именно этот коммит и этот образ"
