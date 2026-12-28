# Общее для выкладки, проверки и отката (ТЗ, п. 8.1): блокировка, вывод шагов, версии для отката, копия базы.
# shellcheck shell=bash
# Подключают deploy.sh, release-check.sh и rollback.sh — из папки проекта.
C=(docker compose -f infra/docker-compose.prod.yml --env-file infra/.env)
STATE=infra/.deploy-state
CHECKED=$STATE/checked       # итог проверки на копии базы
PENDING=$STATE/pending       # метка прежней версии, пока выкладка или откат не доведены до конца
TOUCHED=$STATE/touched       # сайт уже начали менять: работает смесь двух версий, записывать её как рабочую нельзя
VERSIONS=$STATE/versions     # что известно о каждой сохранённой версии
APPROVED=infra/scripts/approved-migrations.txt
SERVICES=(backend cms storefront)
LABEL_RE='^before-[0-9]{8}-([0-9]{4}|[0-9]{6}-[a-z0-9]{12})$'
IMAGE_RE='^sha256:[0-9a-f]{64}$'
export GIT_TERMINAL_PROMPT=0

# --- Вывод: на экран — короткие строки, подробности — в журнал ---
STEP=""; OPEN=""; STARTED=0
tell() { # и на экран, и в журнал. Терминал мог закрыться — это не повод прервать выкладку
  OPEN=""
  printf '%s\n' "$*" >&3 2>/dev/null || true
  if [ -n "$LOG" ]; then printf '%s\n' "$*"; fi
}
open_log() { # $1 — deploy | rollback. Дальше весь технический вывод — в журнал; там могут быть подробности о базе, читает только владелец
  LOG=${LFLAME_LOG:-$STATE/logs/$1-$(date +%Y%m%d-%H%M%S).log}
  (umask 077; : >> "$LOG")
  exec >>"$LOG" 2>&1
  # В подоболочке $(…) просто выходим: причину назовёт тот, кто её вызвал
  trap '[ "$BASHPID" = "$$" ] || exit 1; stop "Неожиданная ошибка (строка $LINENO)"' ERR
  trap 'stop "Работа прервана. Чтобы продолжить, повторите ту же команду"' INT TERM
  trap 'kill "$BEAT" 2>/dev/null || true' EXIT
  # Обрыв связи не бросает сайт на полпути: работа идёт дальше, ход виден в журнале
  trap '' HUP
  trap : PIPE
}
SITE=""; REASON=""; LOG=""; BEAT=""
stop() { # $1 — причина
  trap - ERR
  if [ -n "$STEP" ]; then tell "$STEP — ОШИБКА"; fi
  tell "СТОП. $1."
  if [ -n "$SITE" ]; then tell "$SITE"; fi
  if [ -n "$LOG" ]; then tell "Подробный журнал: $LOG"; fi
  exit 1
}
spent() { if (( $1 < 60 )); then echo "$1 с"; else echo "$(($1 / 60)) мин $(($1 % 60)) с"; fi; }
step() { # $1 — номер и название
  STEP=$1; STARTED=$SECONDS; tell "$1…"
  if [ -t 3 ]; then OPEN=1; fi
}
passed() { # $1 — итог шага вместо «ОК»
  local took=$((SECONDS - STARTED)) line
  line="$STEP — ${1:-ОК}"; if (( took >= 60 )); then line+=" ($(spent "$took"))"; fi
  # Быстрый шаг в терминале — одной строкой: «…» заменяется на итог
  if [ -n "$OPEN" ] && (( took < 29 )); then printf '\033[1A\r\033[K' >&3 2>/dev/null || true; fi
  tell "$line"; STEP=""
}
run() { # $1 — что делаем; дальше команда. Раз в 30 секунд — строка, что работа идёт
  local what=$1 rc=0; shift
  echo "--- $what: $*"
  (
    n=0
    # Закрываем лишнее: иначе после выхода скрипта sleep держал бы блокировку и соединение SSH
    while sleep 30 >/dev/null 2>&1 3>&- 9>&- && kill -0 $$ 2>/dev/null; do n=$((n + 30)); printf '      %s: идёт, прошло %s\n' "$what" "$(spent "$n")" >&3; done
  ) 9>&- 2>/dev/null &
  BEAT=$!
  "$@" || rc=$?
  kill "$BEAT" 2>/dev/null || true
  wait "$BEAT" 2>/dev/null || true
  BEAT=""
  return "$rc"
}

# --- Одновременно работает только один из трёх скриптов ---
lock() {
  mkdir -p "$STATE/logs" "$VERSIONS"
  # Проверка внутри выкладки и новая версия самого скрипта получают уже занятую блокировку открытым файлом 9
  if [ -z "${LFLAME_LOCKED:-}" ] || ! { true >&9; } 2>/dev/null; then exec 9>>"$STATE/release.lock"; fi
  flock -n 9 || stop "Уже идёт проверка, выкладка или откат. Дождитесь окончания. Ход работы — в последнем файле папки $STATE/logs"
  export LFLAME_LOCKED=1
}

# --- Чтение состояния ---
field() { # $1 — файл, $2 — поле. Нет файла или поля — пусто
  if [ -f "$1" ]; then sed -n "s/^$2=//p" "$1" | tail -1; fi
}
image_of() { # образ работающего контейнера
  local cid
  cid=$("${C[@]}" ps -q "$1") || return 1
  [[ -n $cid && $cid != *$'\n'* ]] || return 1
  docker inspect -f '{{.Image}}' "$cid"
}
image_id() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null; }
probe() { # отвечает ли сервис
  case $1 in
    backend) curl -fs --max-time 5 -o /dev/null http://127.0.0.1:9000/health ;;
    cms) curl -fs --max-time 5 -o /dev/null http://127.0.0.1:3001/cms ;;
    # Без </dev/null команда под timeout читает терминал и встаёт на паузу навсегда
    storefront) timeout 15s "${C[@]}" exec -T storefront node -e 'fetch("http://127.0.0.1:8000/", { signal: AbortSignal.timeout(10000) }).then(async (r) => process.exit(r.ok && (await r.text()).trim() ? 0 : 1)).catch(() => process.exit(1))' </dev/null ;;
    *) return 1 ;;
  esac
}
wait_for() { # $1 — сервис, $2 — сколько попыток. Ограничены и число попыток, и общее время
  local end=$((SECONDS + ${2:-180} * 2)) n
  for ((n = 0; n < ${2:-180}; n++)); do
    if probe "$1"; then return 0; fi
    if (( SECONDS >= end )); then break; fi
    sleep 2
  done
  echo "Нет ответа от $1. Последние строки его журнала:"
  "${C[@]}" logs --tail 60 "$1" || true
  return 1
}
name_of() { case $1 in backend) echo "Medusa" ;; cms) echo "CMS" ;; storefront) echo "витрина" ;; photobg) echo "сервис фото" ;; esac; }

# --- Отпечатки: часть сайта собирается заново, только если поменялся её код или настройки сборки ---
fingerprint() { # $1 — сервис
  {
    case $1 in
      photobg) git rev-parse HEAD:infra/photobg || exit 1 ;;
      *) git rev-parse "HEAD:apps/$1" HEAD:infra/docker HEAD:package.json HEAD:package-lock.json HEAD:turbo.json || exit 1 ;;
    esac
    # Настройки из infra/.env, которые вшиваются в сборку (сами значения не сохраняются — только отпечаток)
    case $1 in
      cms) grep -E '^(CMS_DOMAIN|POSTGRES_USER|POSTGRES_PASSWORD|PAYLOAD_SECRET)=' infra/.env || true ;;
      storefront) grep -E '^(SITE_DOMAIN|CMS_DOMAIN|MEDUSA_PUBLISHABLE_KEY|YM_ID|IMAGES_CDN_URL|INDEXING)=' infra/.env || true ;;
    esac
  } | sha256sum | cut -c1-16
}

# --- База ---
PG=""
postgres() { PG=$("${C[@]}" ps postgres --status running -q) && [ -n "$PG" ]; }
sql() { docker exec -i "$PG" psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1" -Atc "$2" </dev/null; }
count_rows() {
  local n
  n=$(sql "$1" "select count(*) from $2") || return 1
  [[ $n =~ ^(0|[1-9][0-9]*)$ ]] || return 1
  printf '%s\n' "$n"
}
TABLES=(product customer '"order"' payment promotion)
# Устройство базы: столбцы и выполненные миграции. По нему решаем, сможет ли с ней работать прежняя версия
db_state() { # $1 — база, $2 — medusa | payload
  sql "$1" "select 'col|' || table_name || '|' || column_name || '|' || udt_name || '|' || is_nullable || '|' || (column_default is not null or is_identity = 'YES' or is_generated = 'ALWAYS') from information_schema.columns where table_schema = 'public' order by table_name, column_name" || return 1
  case $2 in
    medusa) sql "$1" "select 'mig|' || name from mikro_orm_migrations union select 'mig|script|' || script_name from script_migrations where finished_at is not null union select 'mig|link|' || table_name from link_module_migrations order by 1" ;;
    payload) sql "$1" "select distinct 'mig|' || name from payload_migrations order by 1" ;;
  esac
}
state_id() { sha256sum "$1" | cut -c1-16; }
rows_cms() { # $1 — база CMS: таблицы и число строк
  sql "$1" "select table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1"
}
fewer_rows() { # $1 — было, $2 — стало: таблицы CMS, где строк меньше
  awk 'NR == FNR { n[$1] = $2; next } { now[$1] = $2 } END { for (t in n) if (now[t] + 0 < n[t]) print t }' "$1" "$2"
}
# Что в новой базе помешает прежней версии. Лишние таблицы и необязательные столбцы ей не мешают
incompatible() { # $1 — база, с которой версия работала, $2 — нынешняя
  awk -F'|' '
    $1 != "col" { next }
    NR == FNR { type[$2 "." $3] = $4; nullable[$2 "." $3] = $5; table[$2] = 1; next }
    {
      c = $2 "." $3; seen[c] = 1
      if (!(c in type)) { if (($2 in table) && $5 == "NO" && $6 != "true") print "в таблице " $2 " появился обязательный столбец " $3 }
      else if (type[c] != $4) print "столбец " c " сменил тип"
      else if (nullable[c] == "YES" && $5 == "NO" && $6 != "true") print "столбец " c " стал обязательным"
    }
    END { for (c in type) if (!(c in seen)) print "нет столбца " c }' "$1" "$2"
}

# --- Бэкап: свежий, непустой, читается и дошёл до хранилища (ТЗ, п. 8.5) ---
BACKUP=$STATE/backup
backup_now() { # $1 — метка
  local t file was now log=$STATE/backup.log
  # Время — начало выгрузки: заказы после него в копию не попали
  echo "TIME=$(date +%s)" > "$BACKUP.new"
  # Число строк до выгрузки: позже по нему видно, что ничего не пропало
  for t in "${TABLES[@]}"; do
    now=$(count_rows lflame_medusa "$t") || { REASON="Не удалось прочитать таблицу $t до бэкапа"; return 1; }
    # Повтор прерванной выкладки: пропавшее в прошлой попытке не должно стать новой точкой отсчёта
    was=$(field "$BACKUP" "ROWS_$t")
    if [ -e "$TOUCHED" ] && [ -n "$was" ] && (( now < was )); then REASON="После прошлой попытки стало меньше записей в таблице $t: было $was, стало $now. Пришлите журнал разработчику"; return 1; fi
    printf 'ROWS_%s=%s\n' "$t" "$now" >> "$BACKUP.new"
  done
  if ! bash infra/scripts/backup.sh "$1" > "$log" 2>&1 </dev/null; then cat "$log"; REASON="Не удалось создать или отправить свежий бэкап"; return 1; fi
  cat "$log"
  file=$(sed -n 's/^Бэкап: \(.*\) (.*/\1/p' "$log")
  [ -s "$file" ] || { REASON="Свежий бэкап отсутствует или пуст"; return 1; }
  grep -q '^Отправлен в ' "$log" || { REASON="Нет подтверждения отправки свежего бэкапа: копия осталась только на этом сервере"; return 1; }
  gpg --batch --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" -d "$file" 2>/dev/null | tar -tzf - > "$log.list" || { REASON="Свежий бэкап не читается"; return 1; }
  for t in medusa.dump payload.dump; do
    grep -q "$t" "$log.list" || { REASON="В бэкапе нет базы $t"; return 1; }
  done
  echo "FILE=$file" >> "$BACKUP.new"
  mv -f "$BACKUP.new" "$BACKUP"
}

# --- Прежняя версия: образы трёх сервисов под одной меткой и устройство базы, с которой они работали ---
label_ok() { # $1 — метка: все образы на месте и те же, что записаны
  local s id saved
  [[ $1 =~ $LABEL_RE ]] || return 1
  for s in "${SERVICES[@]}"; do
    id=$(image_id "lflame-$s:$1") && [[ $id =~ $IMAGE_RE ]] || return 1
    saved=$(field "$VERSIONS/$1" "IMAGE_$s")
    [ -z "$saved" ] || [ "$saved" = "$id" ] || return 1
  done
}
labels() { # все метки, новые первыми. Метка без образа тоже видна по записи: иначе вместо неё молча взяли бы более старую
  local l
  { docker images lflame-backend --format '{{.Tag}}'; ls "$VERSIONS" 2>/dev/null; } | { grep -E "$LABEL_RE" || true; } | sort -ru | while read -r l; do
    # Сохранение оборвали на середине — такой версии не было
    if [ ! -e "$VERSIONS/$l.new" ]; then echo "$l"; fi
  done || true
}
forget() { # $1 — метка: убрать её образы и записи
  local s
  for s in "${SERVICES[@]}"; do docker image rm --no-prune "lflame-$s:$1" || true; done
  rm -f "${VERSIONS:?}/${1:?}" "${VERSIONS:?}/${1:?}.medusa" "${VERSIONS:?}/${1:?}.payload" "${VERSIONS:?}/${1:?}.new"
}
running_is() { # $1 — метка: работает ли сейчас именно она
  local s
  for s in "${SERVICES[@]}"; do [ "$(image_of "$s" 2>/dev/null)" = "$(image_id "lflame-$s:$1")" ] || return 1; done
}
save_version() { # $1 — метка для работающей версии
  local s id file=$VERSIONS/$1
  if [ -e "$TOUCHED" ]; then REASON="Прошлая выкладка или откат не закончены, а сохранённая прежняя версия $(cat "$PENDING" 2>/dev/null) повреждена. Продолжать нельзя: вернуться было бы не к чему. Пришлите журнал разработчику"; return 1; fi
  printf 'TIME=%s\nREV=%s\n' "$(date +%s)" "$(cat "$STATE/deployed" 2>/dev/null)" > "$file.new"
  for s in "${SERVICES[@]}"; do
    id=$(image_of "$s") && [[ $id =~ $IMAGE_RE ]] || { REASON="Не удалось определить работающий образ: $(name_of "$s")"; return 1; }
    docker tag "$id" "lflame-$s:$1" || { REASON="Не удалось сохранить работающую версию: $(name_of "$s")"; return 1; }
    printf 'IMAGE_%s=%s\nPRINT_%s=%s\n' "$s" "$id" "$s" "$(cat "$STATE/$s" 2>/dev/null)" >> "$file.new"
  done
  db_state lflame_medusa medusa > "$file.medusa" && db_state lflame_payload payload > "$file.payload" || { REASON="Не удалось прочитать устройство базы"; return 1; }
  mv -f "$file.new" "$file"
  echo "$1" > "$PENDING"
}

# --- Сайт так, как его открывает покупатель: через веб-сервер ---
site_opens() { # главная и каталог; в PAGE остаётся страница, которая не открылась
  local n
  for PAGE in / /men; do
    for ((n = 0; n < 30; n++)); do
      if curl -fsk --max-time 15 --resolve "$SITE_DOMAIN:443:127.0.0.1" -o /dev/null "https://$SITE_DOMAIN$PAGE"; then continue 2; fi
      sleep 2
    done
    return 1
  done
}

# --- Копия базы: тот же PostgreSQL, отдельная база, внутренняя сеть без выхода наружу ---
COPY=""; NET=""; own_db=(); own_net=0; connected=0; trial=""
copy_open() { # $1 — уникальный хвост имени
  NET="lflame_check_$1"
  docker network create --internal "$NET" >/dev/null || return 1
  own_net=1
  docker network connect --alias check-db "$NET" "$PG" || return 1
  connected=1
}
copy_create() { # $1 — имя базы, которой ещё нет
  local existing
  existing=$(sql postgres "select 1 from pg_database where datname = '$1'") || return 1
  [ -z "$existing" ] || { echo "база $1 уже существует"; return 1; }
  docker exec "$PG" createdb -U "$POSTGRES_USER" "$1" || return 1
  own_db+=("$1")
}
copy_close() {
  local db
  if [ -n "$trial" ]; then docker rm -f "$trial" >/dev/null 2>&1 || true; trial=""; fi
  for db in "${own_db[@]}"; do
    docker exec "$PG" dropdb -U "$POSTGRES_USER" --if-exists --force "$db" >/dev/null 2>&1 || echo "ВНИМАНИЕ. Не удалена копия $db" >&2
  done
  if (( connected )); then docker network disconnect "$NET" "$PG" || echo "ВНИМАНИЕ. Не отключена сеть $NET" >&2; fi
  if (( own_net )); then docker network rm "$NET" >/dev/null || echo "ВНИМАНИЕ. Не удалена сеть $NET" >&2; fi
  own_db=(); connected=0; own_net=0
}
medusa_migrate() { # $1 — образ, $2 — копия базы
  DATABASE_URL="postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@check-db:5432/$2" timeout 900 \
    docker run --rm --network "$NET" -e DATABASE_URL -e JWT_SECRET=check -e COOKIE_SECRET=check "$1" /repo/node_modules/.bin/medusa db:migrate </dev/null
}
cms_start() { # $1 — образ, $2 — копия базы. CMS выполняет свои миграции при запуске, поэтому запускаем и ждём ответа
  local n ok=1
  trial=$(PAYLOAD_DATABASE_URL="postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@check-db:5432/$2" PAYLOAD_SECRET="${PAYLOAD_SECRET:-check}" \
    docker run -d --network "$NET" -e PAYLOAD_DATABASE_URL -e PAYLOAD_SECRET -e CMS_URL=http://127.0.0.1:3001 "$1") || return 1
  for ((n = 0; n < 60; n++)); do
    if timeout 15s docker exec "$trial" wget -q -T 10 -O /dev/null http://127.0.0.1:3001/cms </dev/null; then ok=0; break; fi
    sleep 2
  done
  docker logs --tail 60 "$trial" 2>&1 || true
  docker rm -f "$trial" >/dev/null 2>&1 || true
  trial=""
  return "$ok"
}
# Содержимое важнейших таблиц. Сравниваем столбцы, которые были до миграций: новый пустой столбец данные не меняет
sums() { # $1 — база, $2 — файл со столбцами до миграций
  local t row cols
  for t in product product_variant price inventory_level '"order"' order_item payment customer promotion; do
    cols=$(awk -F'|' -v t="${t//\"/}" '$1 == "col" && $2 == t { printf "%sx.\"%s\"", sep, $3; sep = ", " }' "$2")
    if [ -n "$cols" ]; then cols="row($cols)"; else cols=x; fi
    row=$(sql "$1" "select count(*), md5(coalesce(string_agg(md5($cols::text), '' order by id), '')) from $t x") || { echo "ошибка чтения $t" >&2; return 1; }
    [[ $row =~ ^[0-9]+[|][0-9a-f]{32}$ ]] || { echo "неполный результат сверки $t" >&2; return 1; }
    printf '%s %s\n' "$t" "$row"
  done
}
