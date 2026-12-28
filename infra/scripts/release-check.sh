#!/usr/bin/env bash
# Проверка новой версии на копии базы (ТЗ, п. 8.1). Сайт не останавливает, рабочие базы не меняет.
# Отдельно запускать не нужно: при изменении Medusa или CMS её сама вызывает deploy.sh. Вручную — для разбора:
#   bash infra/scripts/release-check.sh [имена разовых скриптов, которые должны выполниться]
# Бэкап → бэкап разворачивается в отдельную базу → на ней идут миграции новой версии → сверка → на ней же прежняя версия → копия удаляется.
# Разовые скрипты выполняются только согласованные: infra/scripts/approved-migrations.txt. Любой другой — остановка.
# Итог — в infra/.deploy-state/checked: deploy.sh выложит только этот коммит и эти образы, без пересборки.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
. infra/scripts/lib-env.sh; load_env infra/.env
. infra/scripts/lib-release.sh
if ! { true >&3; } 2>/dev/null; then exec 3>/dev/null; fi
stop() { echo "СТОП. $1. Выкладку не запускайте" >&2; exit 1; }
say() { echo "== $1"; printf '      %s\n' "$1" >&3 2>/dev/null || true; }
PARTS=" ${CHECK_PARTS:-backend} "   # что проверяем: backend, cms
wants() { [[ $PARTS == *" $1 "* ]]; }
lock

TMP=$(mktemp -d --tmpdir 'lflame-check.XXXXXXXXXXXX')
RUN=${TMP##*.}; RUN=${RUN,,}
COPY="lflame_check_$RUN"; COPY_CMS="lflame_check_cms_$RUN"
declare -A candidate=([backend]="lflame-backend:check-$RUN" [cms]="lflame-cms:check-$RUN") image=()
built=(); passed=0
OLD="$(field "$CHECKED" CANDIDATE) $(field "$CHECKED" CANDIDATE_CMS)"
OLD_DB="$(field "$CHECKED" COPY) $(field "$CHECKED" COPY_CMS)"; OLD_NET=$(field "$CHECKED" NET)
# До успешного конца проверки выкладка закрыта. Имена своих временных образов, баз и сети записываем сразу:
# если проверку оборвут (выключился сервер), следующая уберёт за ней именно их
printf '%s\n' "RESULT=failed" "CANDIDATE=${candidate[backend]}" "CANDIDATE_CMS=${candidate[cms]}" "COPY=$COPY" "COPY_CMS=$COPY_CMS" "NET=lflame_check_$RUN" > "$CHECKED"
for old in $OLD; do docker image rm --no-prune "$old" >/dev/null 2>&1 || true; done
finish() {
  copy_close
  if (( ! passed )); then
    for old in "${built[@]}"; do docker image rm --no-prune "$old" >/dev/null || echo "ВНИМАНИЕ. Остался образ $old" >&2; done
  fi
  rm -rf -- "$TMP"
}
trap finish EXIT
trap 'echo "СТОП. Проверка прервалась на строке $LINENO. Выкладку не запускайте" >&2' ERR

echo "== Состояние сервера"
BRANCH=$(git branch --show-current) || stop "Не удалось прочитать ветку"
[ "$BRANCH" = main ] || stop "Открыта не ветка main"
REV=$(git rev-parse --verify HEAD) || stop "Не удалось прочитать коммит"
[[ $REV =~ ^[a-f0-9]{40,64}$ ]] || stop "Неверный идентификатор коммита"
CHANGES=$(git status --porcelain --untracked-files=no) || stop "Не удалось проверить состояние Git"
[ -z "$CHANGES" ] || stop "На сервере есть правки файлов мимо GitHub: git status"
FREE=$(df --output=avail -BG . | tail -1 | tr -dc 0-9)
# Проверка и выкладка вместе заняли на стенде около 11 ГБ
[ -n "${CHECK_BACKUP:-}" ] || [ "$FREE" -ge 15 ] || stop "Свободно ${FREE} ГБ, нужно не меньше 15"
postgres || stop "Не работает PostgreSQL"
if [ -n "$OLD_NET" ]; then
  docker network disconnect "$OLD_NET" "$PG" >/dev/null 2>&1 || true
  docker network rm "$OLD_NET" >/dev/null 2>&1 || true
fi
for old in $OLD_DB; do
  if [[ $old =~ ^lflame_check_[a-z0-9_]+$ ]]; then docker exec "$PG" dropdb -U "$POSTGRES_USER" --if-exists --force "$old" >/dev/null 2>&1 || true; fi
done
for name in "$COPY" "$COPY_CMS"; do
  existing=$(sql postgres "select 1 from pg_database where datname = '$name'") || stop "Не удалось проверить имя базы"
  [ -z "$existing" ] || stop "База $name уже существует"
done
echo "   коммит $REV, свободно ${FREE} ГБ"

REASON=""
LABEL=$(cat "$PENDING" 2>/dev/null || true)
if [ -n "$LABEL" ] && label_ok "$LABEL"; then
  echo "== Прежняя версия уже сохранена: $LABEL"
else
  LABEL="before-$(date +%Y%m%d-%H%M%S)-$RUN"
  echo "== Метка работающих версий: $LABEL"
  for s in backend cms storefront; do [ -n "$("${C[@]}" ps "$s" --status running -q)" ] || stop "Не работает $s"; done
  save_version "$LABEL" || stop "$REASON"
fi
declare -A previous
for s in "${SERVICES[@]}"; do
  previous[$s]=$(image_id "lflame-$s:$LABEL") || stop "Нет сохранённого образа $s"
  [[ ${previous[$s]} =~ $IMAGE_RE ]] || stop "Неверный идентификатор образа $s"
done
NOW_RUNNING=$(image_of backend 2>/dev/null) || NOW_RUNNING=${previous[backend]}

# Из выкладки бэкап уже есть и только что проверен
if [ -z "${CHECK_BACKUP:-}" ]; then
  echo "== Бэкап"
  backup_now "$LABEL" || stop "$REASON"
fi
FILE=$(field "$BACKUP" FILE)
[ -s "$FILE" ] || stop "Файл бэкапа не найден"

say "Разворачиваем бэкап в отдельную базу"
gpg --batch --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" -d "$FILE" 2>/dev/null | tar -C "$TMP" -xzf -
docker exec -i "$PG" pg_restore --list < "$TMP/payload.dump" > "$TMP/payload.list" || stop "Не удалось прочитать список объектов CMS"
grep -q 'TABLE DATA' "$TMP/payload.list" || stop "База CMS в бэкапе не читается"
tar -tf "$TMP/cms-media.tar" >/dev/null || stop "Файлы CMS в бэкапе не читаются"
if wants backend; then
  copy_create "$COPY" || stop "Не удалось создать копию $COPY"
  docker exec -i "$PG" pg_restore -U "$POSTGRES_USER" --exit-on-error -d "$COPY" < "$TMP/medusa.dump"
  for t in "${TABLES[@]}"; do
    start=$(field "$BACKUP" "ROWS_$t")
    copy=$(count_rows "$COPY" "$t") || stop "Не удалось прочитать $t в копии"
    live=$(count_rows lflame_medusa "$t") || stop "Не удалось повторно прочитать $t на сайте"
    echo "   $t — до бэкапа $start, в бэкапе $copy, сейчас $live"
    # Новые строки при работающем сайте допустимы
    if (( start > copy || copy > live )); then stop "Перепроверьте число строк $t"; fi
    if [[ $t == product && $copy == 0 ]]; then stop "В бэкапе нет товаров"; fi
  done
fi
if wants cms; then
  copy_create "$COPY_CMS" || stop "Не удалось создать копию $COPY_CMS"
  docker exec -i "$PG" pg_restore -U "$POSTGRES_USER" --exit-on-error -d "$COPY_CMS" < "$TMP/payload.dump"
fi

# Пробная сборка не должна менять тег latest, даже если миграции не пройдут.
printf 'services:\n  backend:\n    image: "%s"\n  cms:\n    image: "%s"\n' "${candidate[backend]}" "${candidate[cms]}" > "$TMP/candidate.yml"
for s in backend cms; do
  wants "$s" || continue
  say "Собираем: $(name_of "$s"). Сайт работает на прежней версии"
  "${C[@]}" -f "$TMP/candidate.yml" build "$s" </dev/null || stop "Не собралась новая версия: $(name_of "$s"). Пришлите журнал разработчику"
  built+=("${candidate[$s]}")
  image[$s]=$(image_id "${candidate[$s]}") || stop "Нет проверяемого образа $s"
  [[ ${image[$s]} =~ $IMAGE_RE ]] || stop "Не удалось определить образ $s"
done

# Внутренняя сеть. Копия находится в том же PostgreSQL, что и рабочая база.
copy_open "$RUN" || stop "Не удалось создать сеть для проверки"
rollback_note=""   # почему после этой версии нельзя вернуться на прежнюю
if [ -f "$VERSIONS/$LABEL" ]; then sed -i '/^NO_ROLLBACK=/d' "$VERSIONS/$LABEL"; fi
# Сравниваем с базой, на которой прежняя версия работала, а не с нынешней: прошлая выкладка могла оборваться после миграций
origin() { if [ -s "$VERSIONS/$LABEL.$1" ]; then echo "$VERSIONS/$LABEL.$1"; else echo "$2"; fi; }
refuse_rollback() { # $1 — причина
  local tree
  tree=$(git rev-parse --verify "HEAD:apps/$2") || stop "Не удалось прочитать версию кода"
  # Необратимое изменение базы — только с отдельным согласованием в коде, именно для этой версии
  if grep -Fxq "без-отката $tree" "$APPROVED"; then rollback_note+="${rollback_note:+; }$1"; echo "   согласовано без возможности отката: $1"; return 0; fi
  stop "После обновления нельзя будет вернуть прежнюю версию: $1. Нужна доработка миграции. Для разработчика: строка согласования — «без-отката $tree» в $APPROVED"
}
DB_CHANGES=0

if wants backend; then
  say "Миграции новой Medusa на копии базы"
  db_state "$COPY" medusa > "$TMP/state0" || stop "Не удалось прочитать устройство копии"
  sums "$COPY" "$TMP/state0" > "$TMP/before" || stop "Не удалось сверить данные до миграций"
  medusa_migrate "${image[backend]}" "$COPY" > "$TMP/migrate.log" 2>&1 || { cat "$TMP/migrate.log"; stop "Миграции не прошли: новая версия не смогла изменить копию базы. Пришлите журнал разработчику"; }
  cat "$TMP/migrate.log"
  db_state "$COPY" medusa > "$TMP/state1" || stop "Не удалось прочитать устройство копии"
  sums "$COPY" "$TMP/state0" > "$TMP/after" || stop "Не удалось сверить данные после миграций"
  diff "$TMP/before" "$TMP/after" || stop "Миграции изменили существующие данные: товары, заказы или оплаты стали другими. Пришлите журнал разработчику"
  echo "   товары, цены, остатки, заказы, оплаты, клиенты: без изменений"
  awk '{
    while (match($0, /Running migration script [^" ]+/)) {
      print substr($0, RSTART + 25, RLENGTH - 25)
      $0=substr($0, RSTART+RLENGTH)
    }
  }' "$TMP/migrate.log" > "$TMP/ran-log"
  # Журнал может промолчать, поэтому сверяемся и с таблицей выполненных скриптов
  awk -F'|' 'NR == FNR { old[$0] = 1; next } $1 == "mig" && $2 == "script" && !($0 in old) { print $3 }' "$TMP/state0" "$TMP/state1" > "$TMP/ran-base"
  sed 's#.*/##; s#\.[jt]s$##' "$TMP/ran-log" "$TMP/ran-base" | sort -u > "$TMP/ran"
  echo "   разовые скрипты: $(paste -sd' ' "$TMP/ran")"
  while read -r script; do
    # Нашего файла с таким именем нет — скрипт пришёл с пакетом Medusa, и согласован он тоже по имени
    mark=medusa
    if [ -e "apps/backend/src/migration-scripts/$script.ts" ]; then mark=$(sha256sum "apps/backend/src/migration-scripts/$script.ts" | cut -d' ' -f1) || stop "Не удалось прочитать скрипт $script"; fi
    grep -Fxq "$script $mark" "$APPROVED" || stop "Разовый скрипт базы «$script» не согласован. Для разработчика: строка согласования — «$script $mark» в $APPROVED"
  done < "$TMP/ran"
  if (( $# )); then
    printf '%s\n' "$@" | sort > "$TMP/expected"
    diff "$TMP/expected" "$TMP/ran" >/dev/null || stop "Выполнились не те скрипты. Ожидались: $(paste -sd' ' "$TMP/expected")"
  fi
  if grep -q product-text-history "$TMP/ran"; then
    triggers=$(count_rows "$COPY" "pg_trigger where tgname = 'lf_product_text_history' and tgrelid = 'product'::regclass and tgenabled in ('O', 'A')") || stop "Не удалось проверить триггер"
    [ "$triggers" = 1 ] || stop "Запись истории не включилась"
    missing=$(count_rows "$COPY" "product p where deleted_at is null and not exists (select 1 from product_text_version v where v.product_id = p.id)") || stop "Не удалось проверить снимок"
    [ "$missing" = 0 ] || stop "Снимок сделан не для всех товаров"
    versions=$(count_rows "$COPY" product_text_version) || stop "Не удалось прочитать историю"
    echo "   история включена, записей $versions"
  fi
  cmp -s "$TMP/state0" "$TMP/state1" || DB_CHANGES=1

  say "Прежняя Medusa на обновлённой копии: проверяем откат"
  problem=$(incompatible "$(origin medusa "$TMP/state0")" "$TMP/state1") || stop "Не удалось сравнить устройство базы"
  if [ -n "$problem" ]; then
    refuse_rollback "$(paste -sd';' <<< "$problem")" backend
  elif ! medusa_migrate "lflame-backend:$LABEL" "$COPY" > "$TMP/old.log" 2>&1; then
    cat "$TMP/old.log"
    refuse_rollback "Не прошли миграции прежней версии" backend
  else
    sums "$COPY" "$TMP/state0" > "$TMP/old" || stop "Не удалось сверить данные после прежней версии"
    diff "$TMP/before" "$TMP/old" || stop "Миграции прежней версии изменили данные"
    db_state "$COPY" medusa > "$TMP/state2" || stop "Не удалось прочитать устройство копии"
    problem=$(incompatible "$TMP/state1" "$TMP/state2") && [ -z "$problem" ] || stop "Прежняя версия испортила обновлённую базу: $problem"
    echo "DB_OK=$(state_id "$TMP/state1")" >> "$VERSIONS/$LABEL"
  fi
fi

if wants cms; then
  say "Новая CMS на копии базы"
  db_state "$COPY_CMS" payload > "$TMP/cms0" || stop "Не удалось прочитать устройство базы CMS"
  rows_cms "$COPY_CMS" > "$TMP/rows0" || stop "Не удалось прочитать таблицы CMS"
  cms_start "${image[cms]}" "$COPY_CMS" || stop "Новая CMS не запустилась на копии базы"
  db_state "$COPY_CMS" payload > "$TMP/cms1" || stop "Не удалось прочитать устройство базы CMS"
  rows_cms "$COPY_CMS" > "$TMP/rows1" || stop "Не удалось прочитать таблицы CMS"
  lost=$(fewer_rows "$TMP/rows0" "$TMP/rows1")
  [ -z "$lost" ] || stop "Миграции CMS удалили данные: $(paste -sd' ' <<< "$lost")"
  cmp -s "$TMP/cms0" "$TMP/cms1" || DB_CHANGES=1
  if ! cmp -s "$(origin payload "$TMP/cms0")" "$TMP/cms1"; then
    say "Прежняя CMS на обновлённой копии: проверяем откат"
    problem=$(incompatible "$(origin payload "$TMP/cms0")" "$TMP/cms1") || stop "Не удалось сравнить устройство базы CMS"
    if [ -n "$problem" ]; then refuse_rollback "CMS: $(paste -sd';' <<< "$problem")" cms
    elif cms_start "lflame-cms:$LABEL" "$COPY_CMS"; then echo "CMS_OK=$(state_id "$TMP/cms1")" >> "$VERSIONS/$LABEL"
    else refuse_rollback "Прежняя CMS не запускается на обновлённой базе" cms; fi
  fi
fi

HEAD_NOW=$(git rev-parse --verify HEAD) || stop "Не удалось проверить коммит"
CHANGES=$(git status --porcelain --untracked-files=no) || stop "Не удалось проверить состояние Git"
[[ $HEAD_NOW == "$REV" && -z $CHANGES ]] || stop "Код изменился во время проверки"
for s in "${!image[@]}"; do
  [ "$(image_id "${candidate[$s]}")" = "${image[$s]}" ] || stop "Проверенный образ $s подменили"
done
[ -z "$rollback_note" ] || echo "NO_ROLLBACK=$rollback_note" >> "$VERSIONS/$LABEL"
{
  printf '%s\n' "RESULT=ok" "REV=$REV" "LABEL=$LABEL" "TIME=$(date +%s)" "DB_CHANGES=$DB_CHANGES" "RUNNING=$NOW_RUNNING" \
    "PREV_BACKEND=${previous[backend]}" "PREV_CMS=${previous[cms]}" "PREV_STOREFRONT=${previous[storefront]}"
  if wants backend; then printf '%s\n' "IMAGE=${image[backend]}" "CANDIDATE=${candidate[backend]}" "BASE_BACKEND=$(state_id "$TMP/state0")"; fi
  if wants cms; then printf '%s\n' "IMAGE_CMS=${image[cms]}" "CANDIDATE_CMS=${candidate[cms]}" "BASE_CMS=$(state_id "$TMP/cms0")"; fi
} > "$TMP/checked"
cp "$TMP/checked" "$CHECKED.new"; mv -f "$CHECKED.new" "$CHECKED"
passed=1

echo
echo "ГОТОВО. Проверены миграции и данные на копии"
echo "   проверенный коммит $REV"
echo "   метка для отката: $LABEL"
echo "   бэкап: $FILE"
echo "deploy.sh в течение суток выложит именно этот коммит и эти образы"
