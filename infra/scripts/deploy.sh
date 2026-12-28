#!/usr/bin/env bash
# Обновление сайта одной командой (ТЗ, п. 8.1):
#   cd ~/lflame && bash infra/scripts/deploy.sh
# Всё остальное — само: новая версия main, бэкап, сохранение прежней версии для отката, при изменении Medusa или CMS —
# проверка миграций на копии базы (release-check.sh), сборка только изменившихся частей, запуск, проверка сайта.
# Прервалась — повторите ту же команду, она продолжит. Не прошла проверка — остановка с причиной, обхода нет.
# Вернуть прежнюю версию: bash infra/scripts/rollback.sh
#
# Редкие случаи:
#   --bootstrap — первая установка на пустом сервере
#   --again     — повторить версию, с которой уже откатились
# Порядок важен: витрина при сборке берёт данные у Medusa и CMS, поэтому они поднимаются первыми.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
. infra/scripts/lib-env.sh
. infra/scripts/lib-release.sh
ROLLBACK_CMD="bash infra/scripts/rollback.sh"

# --- Шаг 1 ---
clean_code() { local c; c=$(git status --porcelain --untracked-files=no) && [ -z "$c" ]; }
check_server() {
  local f
  [ -f infra/.env ] || stop "Нет infra/.env — скопируйте infra/prod.env.template и заполните"
  [ -f infra/.env.backend ] || stop "Нет infra/.env.backend — скопируйте infra/backend.env.template и заполните"
  load_env infra/.env
  for f in docker git flock timeout curl gpg; do command -v "$f" >/dev/null || stop "На сервере нет программы $f"; done
  [ "$(git branch --show-current)" = main ] || stop "На сервере открыта не ветка main"
  clean_code || stop "На сервере есть правки файлов мимо GitHub (git status)"
  "${C[@]}" config -q || stop "Ошибка в настройках: infra/docker-compose.prod.yml или infra/.env"
  [ -n "$BOOTSTRAP" ] || postgres || stop "Не работает PostgreSQL, бэкап сделать нельзя"
}

# --- Шаг 2 ---
get_code() {
  local before
  before=$(git rev-parse --verify HEAD) || stop "Не удалось прочитать версию кода"
  timeout 180 git pull --ff-only origin main || stop "Не удалось получить новую версию из GitHub"
  REV=$(git rev-parse --verify HEAD) || stop "Не удалось прочитать версию кода"
  # Обновились сами скрипты: дальше работает уже новая версия, с той же блокировкой и тем же журналом
  if [ -z "${LFLAME_RESTARTED:-}" ] && ! git diff --quiet "$before" "$REV" -- infra/scripts; then
    tell "      Обновился скрипт выкладки, продолжаем его новой версией"
    export LFLAME_RESTARTED=1 LFLAME_LOG=$LOG LFLAME_BEGAN=$BEGAN
    exec bash infra/scripts/deploy.sh "${ARGS[@]}"
  fi
}
rolled_back() { # от этой версии уже отказались, и с тех пор код сайта не менялся
  local bad
  bad=$(cat "$STATE/rolledback" 2>/dev/null) || return 1
  git diff --quiet "$bad" "$REV" -- apps infra/docker infra/photobg infra/docker-compose.prod.yml infra/caddy package.json package-lock.json turbo.json
}
free_gb() { df --output=avail -BG . | tail -1 | tr -dc 0-9; }
need_space() { # $1 — сколько ГБ нужно. Мало — удаляем кэш сборки: это не данные, он создаётся заново
  if (( $(free_gb) < $1 )); then
    tell "      Мало места на диске — очищаем кэш сборки"
    run "Очистка кэша" docker builder prune -f --filter until=24h || true
    if (( $(free_gb) < $1 )); then run "Очистка кэша" docker builder prune -af || true; fi # следующая сборка будет дольше на пару минут
  fi
  if (( $(free_gb) < $1 )); then stop "Свободно $(free_gb) ГБ, нужно не меньше $1. Освободите место на диске"; fi
}
changed() { # $1 — сервис: нужна ли новая сборка
  [ "${FORCE:-}" != 1 ] || return 0
  [ "$(cat "$STATE/$1" 2>/dev/null)" = "$(fingerprint "$1")" ] || return 0
  # Работает не тот образ, что лежит на сервере последним, — доверять отпечатку нельзя
  [ "$(image_of "$1" 2>/dev/null)" = "$(image_id "lflame-$1:latest")" ] || return 0
  return 1
}
has() { [[ " ${CHANGED[*]} " == *" $1 "* ]]; }
find_changes() {
  local s names=""
  for s in "${SERVICES[@]}"; do
    if changed "$s"; then CHANGED+=("$s"); names+="${names:+, }$(name_of "$s")"; fi
  done
  tell "      Версия ${REV:0:7}. Собираем заново: ${names:-ничего, код сайта не менялся}"
  if has backend || has cms; then need_space 15; elif has storefront; then need_space 8; else need_space 2; fi
}
keep_previous() { # прежняя рабочая версия — под меткой, до любых изменений
  local s dead=""
  LABEL=$(cat "$PENDING" 2>/dev/null || true)
  if [ -n "$LABEL" ] && label_ok "$LABEL"; then
    if ! running_is "$LABEL"; then
      tell "      Прошлая выкладка или откат не закончены — доводим сайт до новой версии"
      SITE="Прошлая выкладка или откат остались незаконченными. Устраните причину и повторите команду или верните прежнюю версию: $ROLLBACK_CMD"
      return 0
    fi
    # Прошлая попытка остановилась раньше, чем изменила сайт: метка годится и для этой
    if (( ${#CHANGED[@]} )); then return 0; fi
  fi
  if [ -e "$TOUCHED" ]; then
    SITE="Прошлая выкладка или откат остались незаконченными, этот запуск ничего не менял."
    save_version "$LABEL" || stop "$REASON"
  fi
  LABEL=""; rm -f "$PENDING"
  (( ${#CHANGED[@]} )) || return 0
  for s in "${SERVICES[@]}"; do wait_for "$s" 5 || dead+="${dead:+, }$(name_of "$s")"; done
  if [ -n "$dead" ]; then
    # Сломанную версию «рабочей» не записываем: возвращаться нужно будет к последней, которая отвечала
    SITE="Сайт не изменён."
    LABEL=$(labels | sed -n 1p)
    if [ -z "$LABEL" ] || ! label_ok "$LABEL"; then stop "Сейчас не отвечает: $dead, а последней сохранённой версии нет или она повреждена — возвращаться будет не к чему"; fi
    tell "      ВНИМАНИЕ: сейчас не отвечает: $dead. Для отката остаётся последняя рабочая версия"
    echo "$LABEL" > "$PENDING"
    return 0
  fi
  LABEL="before-$(date +%Y%m%d-%H%M%S)-$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')"
  save_version "$LABEL" || stop "$REASON"
}

# --- Шаг 3 ---
# Каждый запуск делает свой бэкап: с прошлой попытки могли появиться заказы
backup() { run "Бэкап" backup_now "pre-deploy-$(date +%s%N)" || stop "$REASON"; }
backup_again() { # миграции сейчас изменят рабочую базу, а с начала выкладки прошло время — ещё один бэкап прямо перед ними
  if [ "$(field "$CHECKED" DB_CHANGES)" != 1 ] || (( $(date +%s) - $(field "$BACKUP" TIME) < 120 )); then return 0; fi
  tell "      База изменится — делаем свежий бэкап"
  backup
}

# --- Шаг 4 ---
# Итог проверки подходит, только если он свежий, про этот код и эти образы, и сайт с тех пор не меняли
same_base() { # $1 — BASE_…, $2 — база, $3 — medusa | payload: устройство базы то же, что проверяли
  local id
  id=$(db_state "$2" "$3" | sha256sum | cut -c1-16) && [ "$(field "$CHECKED" "$1")" = "$id" ]
}
check_is_valid() {
  local time now s
  WHY="проверки ещё не было"; [ -e "$CHECKED" ] || return 1
  WHY="прошлая проверка не прошла или был откат"; [ "$(field "$CHECKED" RESULT)" = ok ] || return 1
  WHY="код изменился после проверки"; [ "$(field "$CHECKED" REV)" = "$REV" ] || return 1
  time=$(field "$CHECKED" TIME); now=$(date +%s)
  WHY="неверное время проверки"; [[ $time =~ ^[1-9][0-9]{9,10}$ ]] || return 1
  WHY="проверка старше суток или датирована будущим"; (( time <= now && now - time <= 86400 )) || return 1
  WHY="проверка сделана для другой прежней версии"; [ "$(field "$CHECKED" LABEL)" = "$LABEL" ] || return 1
  for s in "${SERVICES[@]}"; do
    WHY="образ для отката изменился: $(name_of "$s")"; [ "$(field "$CHECKED" "PREV_${s^^}")" = "$(image_id "lflame-$s:$LABEL")" ] || return 1
  done
  if has backend; then
    IMAGE=$(field "$CHECKED" IMAGE)
    WHY="Medusa не проверена"; [[ $IMAGE =~ $IMAGE_RE ]] || return 1
    WHY="проверенный образ Medusa не найден"; [ "$(image_id "$(field "$CHECKED" CANDIDATE)")" = "$IMAGE" ] || return 1
    s=$(image_of backend 2>/dev/null) || s=""
    WHY="Medusa сменилась после проверки"
    [ -z "$s" ] || [ "$s" = "$IMAGE" ] || [ "$s" = "$(field "$CHECKED" RUNNING)" ] || [ "$s" = "$(field "$CHECKED" PREV_BACKEND)" ] || return 1
    WHY="база Medusa изменилась после проверки"; same_base BASE_BACKEND lflame_medusa medusa || return 1
  fi
  if has cms; then
    IMAGE_CMS=$(field "$CHECKED" IMAGE_CMS)
    WHY="CMS не проверена"; [[ $IMAGE_CMS =~ $IMAGE_RE ]] || return 1
    WHY="проверенный образ CMS не найден"; [ "$(image_id "$(field "$CHECKED" CANDIDATE_CMS)")" = "$IMAGE_CMS" ] || return 1
    WHY="база CMS изменилась после проверки"; same_base BASE_CMS lflame_payload payload || return 1
  fi
}
check_database() {
  local reason
  if check_is_valid; then echo "Проверка уже пройдена, повторять не нужно"; return 0; fi
  echo "Нужна проверка: $WHY"
  if ! CHECK_BACKUP=1 CHECK_PARTS="${CHANGED[*]}" run "Проверка на копии базы" bash infra/scripts/release-check.sh; then
    reason=$(grep '^СТОП\. ' "$LOG" | tail -1 | sed 's/^СТОП\. //; s/\. Выкладку не запускайте$//') || reason="Проверка на копии базы не прошла"
    stop "$reason"
  fi
  check_is_valid || stop "Проверка пройдена, но выложить её итог нельзя: $WHY"
}

# --- Шаг 5 ---
same_code() { # код на диске — тот, что проверяли; иначе в сборку попадёт другая версия
  [ "$(git rev-parse --verify HEAD)" = "$REV" ] && clean_code || stop "Код на сервере изменился во время выкладки"
}
photobg() { # не влияет на работу сайта: при ошибке выкладка продолжается
  local model=infra/photobg/models/isnet-general-use.onnx cid
  # Нейросеть (~180 МБ) хранится на сервере и при сборке не скачивается. Нет файла — забираем из работающего сервиса
  if [ ! -s "$model" ]; then
    cid=$("${C[@]}" ps -aq photobg | head -1) || cid=""
    [ -z "$cid" ] || docker cp "$cid:/models/isnet-general-use.onnx" "$model" || true
  fi
  if [ "${FORCE:-}" = 1 ] || [ -z "$("${C[@]}" images -q photobg)" ] || [ "$(cat "$STATE/photobg" 2>/dev/null)" != "$(fingerprint photobg)" ]; then
    if run "Сборка сервиса фото" "${C[@]}" build photobg; then fingerprint photobg > "$STATE/photobg"
    else tell "      ВНИМАНИЕ: сервис фона фото не собрался — сайт работает, новые фото не обрабатываются"; return 0; fi
  fi
  "${C[@]}" up -d --no-build photobg || tell "      ВНИМАНИЕ: сервис фона фото не запустился — сайт работает, новые фото не обрабатываются"
}
certificates() {
  [ -s infra/certs/russian-trusted-ca.pem ] || bash infra/scripts/ru-ca.sh || tell "      ВНИМАНИЕ: нет сертификатов Минцифры — оплата Т-Банка может не работать"
}
start_service() { # $1 — сервис, $2 — проверенный образ
  local with=()
  same_code
  if [ "$1" = backend ]; then with=(postgres redis); fi
  touch "$TOUCHED"
  docker tag "$2" "lflame-$1:latest" || stop "Не удалось подготовить образ: $(name_of "$1")"
  # С этой строки сайт меняется
  SITE="Обновление выполнено частично. Устраните причину и повторите эту же команду, а если сайт работает неправильно — верните прежнюю версию: $ROLLBACK_CMD"
  "${C[@]}" up -d --no-build "${with[@]}" "$1" || stop "Не запустилась новая версия: $(name_of "$1")"
  run "Запуск: $(name_of "$1")" wait_for "$1" || stop "Новая версия не отвечает: $(name_of "$1")"
  [ "$(image_of "$1")" = "$2" ] || stop "Запущена не та версия, что проверена: $(name_of "$1")"
  fingerprint "$1" > "$STATE/$1"
  tell "      $(name_of "$1"): работает новая версия"
}
build_parts() {
  certificates
  # Ошибка в файле настроек положила бы сайт при перезапуске веб-сервера — проверяем до любых изменений
  "${C[@]}" exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile || stop "Веб-сервер не запущен или не принимает настройки infra/caddy/Caddyfile"
  photobg
  if has backend || has cms; then backup_again; fi
  if has backend; then start_service backend "$IMAGE"; fi
  if has cms; then start_service cms "$IMAGE_CMS"; fi
  if has storefront; then
    # Сборка берёт каталог у Medusa и CMS — обе должны отвечать
    wait_for backend 60 || stop "Не отвечает Medusa, витрину собрать нельзя"
    wait_for cms 60 || stop "Не отвечает CMS, витрину собрать нельзя"
    run "Сборка витрины" "${C[@]}" build --build-arg BUILD_ID="$(date +%s)" storefront || stop "Витрина не собралась: ошибка в новой версии. Пришлите журнал разработчику"
  fi
}

# --- Шаг 6 ---
start_site() {
  same_code
  if [ -n "$LABEL" ]; then touch "$TOUCHED"; fi
  if has storefront; then
    SITE="Обновление выполнено частично. Устраните причину и повторите эту же команду, а если сайт работает неправильно — верните прежнюю версию: $ROLLBACK_CMD"
  elif [ -z "$LABEL" ]; then
    SITE="Код сайта не менялся, применялись только настройки. Откат здесь не поможет: пришлите журнал разработчику."
  fi
  # Новые настройки из infra/.env и infra/.env.backend применяются здесь; новых образов Medusa и CMS на этом шаге нет
  "${C[@]}" up -d --no-build postgres redis backend cms || stop "Не запустились Medusa или CMS"
  run "Запуск: Medusa" wait_for backend || stop "Не отвечает Medusa"
  run "Запуск: CMS" wait_for cms || stop "Не отвечает CMS"
  "${C[@]}" up -d --no-build storefront caddy || stop "Не запустилась витрина"
  run "Запуск: витрина" wait_for storefront 90 || stop "Витрина не отвечает"
  if has storefront; then fingerprint storefront > "$STATE/storefront"; fi
  # Правки Caddyfile (заголовки безопасности, домены) — без перезапуска Caddy не применяются
  "${C[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile || "${C[@]}" restart caddy || stop "Не перезапустился веб-сервер"
}

# --- Шаг 7 ---
check_site() {
  local s t was now
  for s in "${SERVICES[@]}"; do
    wait_for "$s" 30 || stop "После обновления не отвечает: $(name_of "$s")"
    [ "$(image_of "$s")" = "$(image_id "lflame-$s:latest")" ] || stop "Работает не та версия: $(name_of "$s")"
  done
  site_opens || stop "Сайт не открывается через веб-сервер: страница $PAGE"
  postgres || stop "Не работает PostgreSQL" # контейнер базы мог пересоздаться вместе с настройками
  for t in "${TABLES[@]}"; do
    was=$(field "$BACKUP" "ROWS_$t"); now=$(count_rows lflame_medusa "$t") || stop "Не удалось прочитать таблицу $t"
    (( now >= was )) || stop "После обновления стало меньше записей в таблице $t: было $was, стало $now"
  done
}
finish_release() {
  local old kept=0 no
  echo "$REV" > "$STATE/deployed"
  for old in $(field "$CHECKED" CANDIDATE) $(field "$CHECKED" CANDIDATE_CMS); do docker image rm --no-prune "$old" || true; done
  rm -f "$STATE/rolledback" "$CHECKED" "$PENDING" "$TOUCHED" "$BACKUP"
  # Для отката храним три последние прежние версии, остальные занимают место
  for old in $(labels); do
    kept=$((kept + 1))
    if (( kept <= 3 )) || [ "$old" = "$LABEL" ]; then continue; fi
    forget "$old"
  done
  for old in "$VERSIONS"/before-*.new; do # сохранение версии оборвали на середине
    if [ -e "$old" ]; then old=${old##*/}; forget "${old%.new}"; fi
  done
  docker image prune -f || true
  find "$STATE/logs" -name '*.log' -mtime +30 -delete
  tell ""
  if (( ${#CHANGED[@]} )) || [ -n "$LABEL" ]; then tell "Сайт успешно обновлён: https://$SITE_DOMAIN"
  else tell "Новых изменений сайта нет, работает последняя версия: https://$SITE_DOMAIN"; fi
  if [ -n "$LABEL" ]; then
    label_ok "$LABEL" || stop "Прежняя версия не сохранилась, откат невозможен"
    tell "Предыдущая версия сохранена."
    no=$(field "$VERSIONS/$LABEL" NO_ROLLBACK)
    if [ -n "$no" ]; then tell "ВНИМАНИЕ: вернуть её нельзя, это согласовано при разработке. $no"
    else tell "Возможность отката подтверждена."; fi
  fi
  tell "Время обновления — $(spent $(($(date +%s) - BEGAN)))."
}

# --- Первая установка: на сервере ещё нет ни базы, ни сайта ---
bootstrap() {
  local existing volumes key
  [ ! -e "$CHECKED" ] && [ ! -e "$STATE/backend" ] || stop "Найдены данные предыдущей установки"
  existing=$("${C[@]}" ps --all -q) || stop "Не удалось проверить контейнеры"
  volumes=$(docker volume ls -q) || stop "Не удалось проверить тома"
  if [ -n "$existing" ] || grep -Fxq lflame_pgdata <<< "$volumes"; then stop "На сервере уже есть контейнеры или данные магазина"; fi
  SITE="Первая установка не закончена."
  certificates; photobg
  run "Сборка Medusa" "${C[@]}" build backend || stop "Medusa не собралась"
  "${C[@]}" up -d --no-build postgres redis backend || stop "Medusa не запустилась"
  run "Запуск: Medusa" wait_for backend || stop "Medusa не отвечает"
  fingerprint backend > "$STATE/backend"
  # Ключ витрины (публичный, не секрет) создаётся при первом запуске Medusa — подставляем сами
  if ! grep -q '^MEDUSA_PUBLISHABLE_KEY=.' infra/.env; then
    postgres || stop "Не работает PostgreSQL"
    key=$(sql lflame_medusa "select token from api_key where type = 'publishable' and revoked_at is null and deleted_at is null order by created_at limit 1") || key=""
    [ -n "$key" ] || stop "Нет ключа витрины в базе — создайте его в админке (Настройки → Publishable API keys)"
    sed -i "s|^MEDUSA_PUBLISHABLE_KEY=.*|MEDUSA_PUBLISHABLE_KEY=$key|" infra/.env
  fi
  run "Сборка CMS" "${C[@]}" build cms || stop "CMS не собралась"
  "${C[@]}" up -d --no-build cms || stop "CMS не запустилась"
  run "Запуск: CMS" wait_for cms || stop "CMS не отвечает"
  fingerprint cms > "$STATE/cms"
  run "Сборка витрины" "${C[@]}" build --build-arg BUILD_ID="$(date +%s)" storefront || stop "Витрина не собралась"
  "${C[@]}" up -d --no-build storefront caddy || stop "Витрина не запустилась"
  run "Запуск: витрина" wait_for storefront 90 || stop "Витрина не отвечает"
  fingerprint storefront > "$STATE/storefront"
  git rev-parse HEAD > "$STATE/deployed"
}

main() {
  local a
  ARGS=("$@"); BOOTSTRAP=""; AGAIN=""; CHANGED=(); IMAGE=""; IMAGE_CMS=""; LABEL=""
  BEGAN=${LFLAME_BEGAN:-$(date +%s)}
  # 3 — экран, 1 и 2 — журнал. Ввода нет совсем: программа, читающая терминал, повесила бы выкладку
  if [ -z "${LFLAME_RESTARTED:-}" ]; then exec 3>&1; fi
  exec </dev/null
  lock
  open_log deploy
  for a in "$@"; do
    case $a in
      --bootstrap) BOOTSTRAP=1 ;;
      --again) AGAIN=1 ;;
      *) stop "Неизвестный параметр $a. Для обновления параметры не нужны" ;;
    esac
  done
  SITE="Сайт не изменён и работает на прежней версии."

  if [ -n "$BOOTSTRAP" ]; then
    step "Первая установка"; check_server; bootstrap; passed
    tell "Сайт установлен: https://$SITE_DOMAIN"
    return 0
  fi

  if [ -z "${LFLAME_RESTARTED:-}" ]; then
    step "[1/7] Проверка сервера"; check_server; passed
    step "[2/7] Получение новой версии"
  else
    STEP="[2/7] Получение новой версии"; STARTED=$SECONDS; check_server
  fi
  get_code
  if [ -z "$AGAIN" ] && rolled_back; then
    stop "С этой версии (${REV:0:7}) вы уже откатились, а исправленной в GitHub ещё нет. Дождитесь исправления. Если нужна именно она: bash infra/scripts/deploy.sh --again"
  fi
  find_changes; keep_previous; passed
  step "[3/7] Резервное копирование"; backup; passed
  step "[4/7] Проверка миграций"
  if has backend || has cms; then check_database; passed; else passed "не нужна, Medusa и CMS не менялись"; fi
  step "[5/7] Сборка компонентов"; build_parts; passed
  step "[6/7] Обновление сайта"; start_site; passed
  step "[7/7] Проверка работоспособности"; check_site; passed
  finish_release
}
# Скрипт читается целиком до запуска: обновление файла во время работы ему не мешает
main "$@"; exit
